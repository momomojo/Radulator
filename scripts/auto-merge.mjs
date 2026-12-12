#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { alignmentBinding, currentAuthorizationStatus, temporaryReadError } from "./promotion-chain.mjs";

import {
  assertWriterRevision,
  currentGateCheck,
  listGateChecks,
  configuredPublicKeys,
  ENFORCEMENT_CONTEXT,
  evaluateGate,
  readPublications,
  gateStateFingerprint,
  githubRequest,
  loadGateState,
  paged,
  passOutputMatches,
} from "./independent-review-gate.mjs";
import {
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  productionLaneApi,
} from "./auto-merge-production-lane.mjs";
export { evaluateProductionSingleFlight, loadProductionSingleFlightEvidence } from "./auto-merge-production-lane.mjs";

const ALLOWED_BASE_REFS = new Set(["develop", "main"]);
const ACTIONS_BOT_ID = 41898282;

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

async function requestBaseRefresh(client, prNumber, headSha, extras = {}) {
  const refresh = await client.updateBranch(prNumber, { expected_head_sha: headSha });
  if (!refresh?.accepted) {
    throw new Error(`GitHub refused base refresh for PR #${prNumber}.`);
  }
  return {
    ok: true,
    reasonCode: "BASE_REFRESH_REQUESTED",
    pr: prNumber,
    headSha,
    baseRefreshRequested: true,
    ...extras,
  };
}

export function evaluateAutoMerge({ pr, gateResult, checkRuns, commitStatuses, branchRules, expectedGateAppId, publication }) {
  if (pr?.merged) return blocked("ALREADY_MERGED", "Pull request is already merged.");
  if (!pr || pr.state !== "open" || pr.draft) return blocked("PR_NOT_OPEN_READY", "Pull request is not open and ready.");
  if (!ALLOWED_BASE_REFS.has(pr.baseRef)) return blocked("UNSUPPORTED_BASE", "Pull request base is outside develop/main.");
  if (!gateResult?.eligible || gateResult.conclusion !== "success" || gateResult.reasonCode !== "PASS") {
    return blocked("LIVE_GATE_NOT_PASSING", "Fresh in-process clinical gate evaluation did not pass.");
  }
  if (gateResult.headSha !== pr.headSha || gateResult.baseSha !== pr.baseSha) {
    return blocked("GATE_STATE_MISMATCH", "Gate result does not bind the current pull request head/base.");
  }
  const strictGateRule = (branchRules || []).find((rule) =>
    rule?.type === "required_status_checks" &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    (rule.parameters?.required_status_checks || []).some((check) =>
      check?.context === ENFORCEMENT_CONTEXT &&
      check.integration_id === expectedGateAppId));
  if (!strictGateRule) {
    return blocked(
      "BASE_UPDATE_NOT_SERVER_ENFORCED",
      "Base branch protection must strictly require the exact-head clinical gate before automatic merge.",
    );
  }

  const current = currentGateCheck(checkRuns, pr.headSha);
  if (!current) return blocked("MISSING_GATE_CHECK", "No published clinical gate check exists on the exact head.");
  if (current.app?.id !== expectedGateAppId || current.app?.slug !== "github-actions") {
    return blocked("GATE_CHECK_IDENTITY_MISMATCH", "Current gate check has the wrong publisher identity.");
  }
  if (current.status !== "completed" || current.conclusion !== "success") {
    return blocked("GATE_CHECK_NOT_SUCCESS", "Current exact-head gate check is not a completed success.");
  }
  if (!passOutputMatches(current, pr.repositoryFullName, pr.number, gateResult)) {
    return blocked("GATE_CHECK_FINGERPRINT_MISMATCH", "Published check does not match the PR and fresh gate evaluation fingerprint.");
  }
  const authorization = currentAuthorizationStatus(commitStatuses || []);
  if (!authorization) {
    return blocked("MISSING_GATE_AUTHORIZATION_STATUS", "No server-enforced clinical authorization status exists on the exact head.");
  }
  if (authorization.context !== ENFORCEMENT_CONTEXT || !Number.isSafeInteger(authorization.id) || authorization.id <= 0 ||
      authorization.creator?.id !== ACTIONS_BOT_ID || authorization.creator?.login !== "github-actions[bot]") {
    return blocked("GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH", "Clinical authorization status has the wrong identity or publisher.");
  }
  if (authorization.state !== "success") {
    return blocked("GATE_AUTHORIZATION_STATUS_NOT_SUCCESS", "Current clinical authorization status is not successful.");
  }
  if (authorization.description !== `PASS ${gateResult.fingerprint}`) {
    return blocked("GATE_AUTHORIZATION_STATUS_FINGERPRINT_MISMATCH", "Clinical authorization status does not bind the fresh gate fingerprint.");
  }
  if (authorization.target_url !== current.html_url) {
    return blocked("GATE_AUTHORIZATION_STATUS_CHECK_LINK_MISMATCH", "Clinical authorization status does not link to the verified exact-head gate check.");
  }

  if (publication?.pr !== pr.number || publication.check !== current.id || publication.status !== authorization.id) {
    return blocked("PUBLICATION_NOT_CONFIRMED", "The publisher did not finish verifying this exact check and status pair.");
  }

  return {
    ok: true,
    reasonCode: "MERGE_AUTHORIZED",
    payload: {
      sha: pr.headSha,
      // A production promotion must retain the exact develop head as a parent
      // of main. Squashing disconnects the branch histories and makes every
      // later promotion appear to require an unsafe back-merge.
      merge_method: pr.baseRef === "main" || gateResult.risk?.alignment ? "merge" : "squash",
      commit_title: `PR #${pr.number}: exact-head clinical gate passed`,
    },
  };
}

function defaultApi(env) {
  assertWriterRevision("merge", env);
  const token = env.GITHUB_TOKEN || "";
  const repository = env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  const [owner, repo] = repository.split("/");
  const config = {
    expectedWorkflowId: Number(env.RADULATOR_E2E_WORKFLOW_ID || 0),
    expectedCiAppId: Number(env.RADULATOR_CI_APP_ID || 0),
    publicKeys: configuredPublicKeys(env),
  };
  const api = {
    loadGateState: (prNumber) => loadGateState(token, owner, repo, prNumber, config),
    listCheckRuns: (headSha) => listGateChecks(token, owner, repo, headSha),
    listCommitStatuses: (headSha) => paged(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`),
    getBranchRules: (baseRef) => paged(token, `/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(baseRef)}`),
    merge: (prNumber, payload, signal) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}/merge`, {
      method: "PUT",
      signal,
      body: JSON.stringify(payload),
    }),
    getMergeability: (prNumber) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`),
    updateBranch: async (prNumber, payload) => {
      const response = await githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}/update-branch`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      return { accepted: true, response };
    },
    getPr: (prNumber, signal) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`, { signal }),
    ...productionLaneApi(owner, repo, (path) => githubRequest(token, path), (path, key) => paged(token, path, key), fetch, config.publicKeys),
    getCommit: (sha, signal) => githubRequest(token, `/repos/${owner}/${repo}/git/commits/${sha}`, { signal }),
    dispatchDeployment: async (payload) => {
      await githubRequest(token, `/repos/${owner}/${repo}/dispatches`, {
        method: "POST",
        body: JSON.stringify({ event_type: "radulator-auto-merge-deploy", client_payload: payload }),
      });
      return { accepted: true, eventType: "radulator-auto-merge-deploy" };
    },
  };
  api.loadProductionSingleFlightEvidence = (pr) => loadProductionSingleFlightEvidence(api, pr);
  return api;
}

// The Actions job holds both the repository merge queue and the Pages
// deployment queue through the PUT. Neither the reads nor the PR head
// precondition alone can serialize a concurrent main or rollback write.
async function alignmentWriteReady(client, env, alignment, evidence) {
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_JOB !== "merge" ||
      env.RADULATOR_WRITE_GROUP !== "pages" || env.GITHUB_WORKFLOW_SHA !== alignment.main) return false;

  const [mainRef, developRef, latestDeploy, deploymentIdle, marker, pages] = await Promise.all([
    client.getRef("main"), client.getRef("develop"), client.getLatestDeployment(),
    client.noActiveDeployments(), client.getReleaseMarker(alignment.main), client.getPagesWrite(),
  ]);
  const lane = evaluateProductionSingleFlight({
    ...evidence, mainRef, developRef, latestDeploy, deploymentIdle, marker, pages,
  });
  return lane.ok && lane.mainSha === alignment.main && pages.deployment.id === alignment.deploymentId &&
    latestDeploy?.id === alignment.deploymentRun && latestDeploy.run_attempt === alignment.deploymentAttempt;
}

function transientAlignmentError(error) {
  if (error?.rateLimited) return false;
  return temporaryReadError(error) || (error?.status >= 500 && error.status < 600) ||
    (!error?.status && (error?.name === "TimeoutError" || error?.name === "AbortError" ||
      error instanceof SyntaxError || ["ETIMEDOUT", "ECONNRESET"].includes(error?.code)));
}

// The PUT may have advanced develop even if its response was lost. Retry
// only reads, never a conflicting record or an explicit merge refusal.
async function readAlignmentReceipt(read, label, wait) {
  for (const delay of [0, 500, 1500, 3000]) {
    if (delay) await wait(delay);
    try {
      const record = await read(AbortSignal.timeout(5000));
      if (record != null) return record;
    } catch (error) {
      if (error?.status !== 404 && !transientAlignmentError(error)) throw error;
    }
  }
  throw new Error(`Could not confirm ${label} after the alignment merge request. Verify the original attempt before proceeding.`);
}

async function reconcileAlignment(client, pr, alignment, payload, response, wait) {
  const label = `Develop alignment PR #${pr.number}`;
  if (response != null && response.merged !== true) {
    throw new Error(`GitHub refused exact-head merge for PR #${pr.number}: ${response.message || "unknown response"}`);
  }
  const sha = await readAlignmentReceipt(async signal => {
    const row = await client.getPr(pr.number, signal);
    if (row == null) return null;
    if (row.number !== pr.number || row.head?.sha !== pr.headSha || row.head.ref !== pr.headRef ||
        row.base?.sha !== pr.baseSha || row.base.ref !== "develop" ||
        [row.head.repo, row.base.repo].some(repo => repo?.full_name !== pr.repositoryFullName || repo.id !== pr.repositoryId)) {
      throw new Error(`${label} failed authoritative head and base readback verification.`);
    }
    if (row.state === "open" && row.merged === false && !row.merged_at && !row.merged_by) return null;
    if (row.state !== "closed" || row.merged !== true || typeof row.merged_at !== "string" || !Number.isFinite(Date.parse(row.merged_at)) ||
        row.merged_by?.id !== ACTIONS_BOT_ID || row.merged_by.login !== "github-actions[bot]" ||
        typeof row.merge_commit_sha !== "string" || !/^[0-9a-f]{40}$/.test(row.merge_commit_sha) ||
        (response?.sha != null && row.merge_commit_sha !== response.sha)) {
      throw new Error(`${label} failed authoritative merge readback verification.`);
    }
    return row.merge_commit_sha;
  }, label, wait);
  const receipt = await readAlignmentReceipt(signal => client.getCommit(sha, signal), `${label} commit ${sha}`, wait);
  if (receipt.sha !== sha || receipt.tree?.sha !== alignment.tree || !Array.isArray(receipt.parents) || receipt.parents.length !== 2 ||
      receipt.parents[0]?.sha !== pr.baseSha || receipt.parents[1]?.sha !== pr.headSha) {
    throw new Error(`${label} did not return the exact parents and deployed tree.`);
  }
  if (typeof receipt.message !== "string" || receipt.message.trimEnd() !== `${payload.commit_title}\n\n${payload.commit_message}`) {
    throw new Error(`${label} did not preserve the publication receipt in the merge commit.`);
  }
  return { merged: true, sha };
}

function confirmedAlignment(gate, publication, env) {
  const alignment = gate.risk?.alignment;
  if (!alignment || env.GITHUB_WORKFLOW_SHA !== alignment.main) return null;
  const binding = alignmentBinding(alignment, gate.fingerprint, publication, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT);
  return JSON.parse(env.PUBLISHED_RECEIPTS).binding === binding ? binding : null;
}

export async function runAutoMerge({
  env = process.env,
  api = null,
  evaluateGateImpl = evaluateGate,
  fingerprintImpl = gateStateFingerprint,
  wait = sleep,
  now = Date.now,
  verifyAlignment = false,
} = {}) {
  const client = api || defaultApi(env);
  const results = [];

  const publications = readPublications(env);
  // An alignment is always the final receipt. The dedicated read-only
  // handoff step must finish before the separate write step can start.
  for (const publication of verifyAlignment ? publications.slice(-1) : publications) {
    const prNumber = publication.pr;
    const before = await client.loadGateState(prNumber);
    const beforeFingerprint = fingerprintImpl(before);
    const current = await client.loadGateState(prNumber);
    const currentFingerprint = fingerprintImpl(current);
    if (beforeFingerprint !== currentFingerprint) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "PR, CI, files, or judge state changed during merge preflight."));
      continue;
    }

    const gateResult = evaluateGateImpl(current);
    const [checks, statuses, branchRules] = await Promise.all([
      client.listCheckRuns(current.pr.headSha),
      client.listCommitStatuses(current.pr.headSha),
      client.getBranchRules(current.pr.baseRef),
    ]);
    let decision = evaluateAutoMerge({
      pr: current.pr,
      publication,
      gateResult,
      checkRuns: checks,
      commitStatuses: statuses,
      branchRules,
      expectedGateAppId: Number(env.RADULATOR_CI_APP_ID || 15368),
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    const ordinaryDevelop = current.pr.baseRef === "develop" && !gateResult.risk?.alignment;
    let preflight;
    if (current.pr.baseRef === "develop") {
      const evidence = await client.loadProductionSingleFlightEvidence(current.pr);
      const lane = evaluateProductionSingleFlight(evidence);
      preflight = evidence;
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }
    if (verifyAlignment) {
      const binding = confirmedAlignment(gateResult, publication, env);
      if (current.pr.baseRef !== "develop" || !binding || env.RADULATOR_AUTO_MERGE_ENABLED !== "true") {
        throw new Error("No active alignment authorization matches the handoff.");
      }
      return [{ ok: true, reasonCode: "ALIGNMENT_HANDOFF_VERIFIED", binding }];
    }
    if (env.RADULATOR_AUTO_MERGE_ENABLED !== "true") {
      results.push({ ...decision, dryRun: true });
      continue;
    }

    const mergeability = await client.getMergeability(prNumber);
    if (mergeability?.head?.sha !== current.pr.headSha) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request head changed during mergeability preflight."));
      continue;
    }
    if (current.pr.baseRef === "develop" && gateResult.risk?.alignment) {
      const evidence = await client.loadProductionSingleFlightEvidence(current.pr);
      const lane = evaluateProductionSingleFlight(evidence);
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
      const { alignment } = gateResult.risk;
      if (lane.mainSha !== alignment.main || lane.deployRunId !== alignment.deploymentRun ||
          evidence.deployRun.run_attempt !== alignment.deploymentAttempt || evidence.pages?.deployment?.id !== alignment.deploymentId ||
          mergeability.base?.sha !== current.pr.baseSha) {
        results.push(blocked("ALIGNMENT_BASE_DRIFT", "Protected branch evidence changed before alignment."));
        continue;
      }
      if (!await alignmentWriteReady(client, env, alignment, evidence)) {
        results.push(blocked("ALIGNMENT_WRITE_PRECONDITION_FAILED", "The coordinated write requires the signed production revision and live deployment."));
        continue;
      }
    }

    if (ordinaryDevelop) {
      // Bracket potentially slow historical and live evidence reads with
      // current-PR snapshots. A change on either side invalidates preflight.
      const bound = await client.loadGateState(prNumber);
      if (fingerprintImpl(bound) !== currentFingerprint) {
        results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Gate state changed before production revalidation."));
        continue;
      }
      const admission = await client.loadProductionSingleFlightEvidence(bound.pr);
      const lane = evaluateProductionSingleFlight(admission);
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
      if (admission.mainRef.object.sha !== preflight.mainRef.object.sha ||
          admission.deployRun.id !== preflight.deployRun.id || admission.deployRun.run_attempt !== preflight.deployRun.run_attempt ||
          admission.pages.deployment.id !== preflight.pages.deployment.id) {
        results.push(blocked("MAIN_DEPLOYMENT_SUPERSEDED", "The active production deployment changed before merge."));
        continue;
      }
      const { history } = preflight;
      if ((history || admission.history) && (!history?.digest || history.digest !== admission.history?.digest)) {
        results.push(blocked("DEVELOP_ALIGNMENT_UNVERIFIED", "Signed develop history changed before merge."));
        continue;
      }
    }

    // Under the Pages lock, bind the final PR state, publication receipts,
    // branch policy and any signed history to one merge decision.
    const finalState = await client.loadGateState(prNumber);
    if (fingerprintImpl(finalState) !== currentFingerprint) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Gate state changed immediately before merge."));
      continue;
    }
    const finalGate = evaluateGateImpl(finalState);
    const [finalChecks, finalStatuses, finalBranchRules] = await Promise.all([
      client.listCheckRuns(finalState.pr.headSha),
      client.listCommitStatuses(finalState.pr.headSha),
      client.getBranchRules(finalState.pr.baseRef),
    ]);
    decision = evaluateAutoMerge({
      pr: finalState.pr,
      publication,
      gateResult: finalGate,
      checkRuns: finalChecks,
      commitStatuses: finalStatuses,
      branchRules: finalBranchRules,
      expectedGateAppId: Number(env.RADULATOR_CI_APP_ID || 15368),
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    const alignment = finalGate.risk?.alignment;
    if (mergeability.mergeable_state === "behind") {
      if (alignment) {
        results.push(blocked("ALIGNMENT_BASE_DRIFT", "A new protected base requires a new alignment and fresh review."));
        continue;
      }
      results.push(await requestBaseRefresh(client, prNumber, finalState.pr.headSha));
      continue;
    }

    if (alignment) {
      const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = env;
      const binding = confirmedAlignment(finalGate, publication, env);
      if (!binding) {
        results.push(blocked("ALIGNMENT_WRITE_PRECONDITION_FAILED", "The publisher did not confirm this alignment on the current main revision."));
        continue;
      }
      const issued = Math.floor(now() / 1000);
      decision.payload.commit_message = `Radulator-Alignment-v1: ${run} ${attempt} ${publication.check} ${publication.status} ${issued} ${binding}`;
    }

    let merged;
    try {
      merged = await client.merge(prNumber, decision.payload, alignment ? AbortSignal.timeout(15000) : undefined);
    } catch (error) {
      if (error?.status !== 405) {
        if (!alignment || !transientAlignmentError(error)) throw error;
      } else {
        const afterRefusal = await client.getMergeability(prNumber);
        if (afterRefusal?.head?.sha !== finalState.pr.headSha) {
          results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request head changed after protected merge refusal."));
          continue;
        }
        if (afterRefusal.mergeable_state !== "behind") throw error;
        if (alignment) {
          results.push(blocked("ALIGNMENT_BASE_DRIFT", "A new protected base requires a new alignment and fresh review."));
          continue;
        }
        results.push(await requestBaseRefresh(client, prNumber, finalState.pr.headSha, {
          mergeRefusalRecovered: true,
        }));
        continue;
      }
    }
    if (alignment) {
      merged = await reconcileAlignment(client, finalState.pr, alignment, decision.payload, merged, wait);
    } else {
      if (!merged?.merged || typeof merged.sha !== "string" || !merged.sha) {
        throw new Error(`GitHub refused exact-head merge for PR #${prNumber}: ${merged?.message || "unknown response"}`);
      }
      const readback = await client.getPr(prNumber);
      if (!readback?.merged || readback.state !== "closed" || readback.merge_commit_sha !== merged.sha) {
        throw new Error(`Merged PR #${prNumber} failed authoritative readback verification.`);
      }
    }
    let deploymentDispatched = false;
    if (finalState.pr.baseRef === "main") {
      const dispatch = await client.dispatchDeployment({
        ref: merged.sha,
        prNumber,
        sourceHeadSha: finalState.pr.headSha,
      });
      if (!dispatch?.accepted || dispatch.eventType !== "radulator-auto-merge-deploy") {
        throw new Error(`Production deployment dispatch for merged PR #${prNumber} was not accepted.`);
      }
      deploymentDispatched = true;
    }
    results.push({
      ok: true,
      reasonCode: "MERGED",
      merged: true,
      pr: prNumber,
      mergeSha: merged.sha,
      headSha: finalState.pr.headSha,
      deploymentDispatched,
    });
  }
  if (verifyAlignment) {
    throw new Error(`Alignment handoff denied: ${results[0]?.reasonCode || "NO_RECEIPT"}`);
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runAutoMerge({ verifyAlignment: process.argv.includes("--verify-alignment") }).then((results) => {
    for (const result of results) console.log(JSON.stringify(result));
  }).catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
