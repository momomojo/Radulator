#!/usr/bin/env node
import { fileURLToPath } from "node:url";

import {
  checkRunsPath,
  countedPaged,
  configuredPublicKeys,
  ENFORCEMENT_CONTEXT,
  evaluateGate,
  findPullNumbers,
  gateStateFingerprint,
  githubRequest,
  loadGateState,
  paged,
  relevantLabelsDigest,
  REQUIRED_CONTEXT,
} from "./independent-review-gate.mjs";
import {
  alignmentGuarded,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  productionLaneApi,
  requiresStrictAuthorization,
  servingAttemptMatches,
} from "./auto-merge-production-lane.mjs";
export { evaluateProductionSingleFlight, loadProductionSingleFlightEvidence } from "./auto-merge-production-lane.mjs";

const ALLOWED_BASE_REFS = new Set(["develop", "main"]);
const ACTIONS_BOT_ID = 41898282;

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

function checkSort(left, right) {
  const time = Date.parse(right.completed_at || 0) - Date.parse(left.completed_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

function statusSort(left, right) {
  const time = Date.parse(right.created_at || 0) - Date.parse(left.created_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

export async function readGateChecks(token, owner, repo, head, request = githubRequest) {
  const path = checkRunsPath(owner, repo, head) + "&check_name=" + encodeURIComponent(REQUIRED_CONTEXT);
  const checks = await countedPaged(token, path, "check_runs", request);
  // GitHub only returns runs from the most recent 1,000 suites for a ref.
  // Reject an incomplete view instead of scanning or modifying old suites.
  const suites = await request(token, `/repos/${owner}/${repo}/commits/${head}/check-suites?per_page=1`);
  if (!Number.isSafeInteger(suites?.total_count) || suites.total_count < 1 || suites.total_count > 1000 ||
      suites.check_suites?.[0]?.head_sha !== head || new Set(checks.map(c => c.id)).size !== checks.length ||
      checks.some(c => c.name !== REQUIRED_CONTEXT || c.head_sha !== head || !Number.isSafeInteger(c.id) || c.id <= 0)) {
    throw new Error("Clinical gate check inventory is incomplete or inconsistent.");
  }
  return checks;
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

export function evaluateAutoMerge({ pr, gateResult, checkRuns, commitStatuses, branchRules, expectedGateAppId }) {
  if (pr?.merged) return blocked("ALREADY_MERGED", "Pull request is already merged.");
  if (!pr || pr.state !== "open" || pr.draft) return blocked("PR_NOT_OPEN_READY", "Pull request is not open and ready.");
  if (!ALLOWED_BASE_REFS.has(pr.baseRef)) return blocked("UNSUPPORTED_BASE", "Pull request base is outside develop/main.");
  if (!gateResult?.eligible || gateResult.conclusion !== "success" || gateResult.reasonCode !== "PASS") {
    return blocked("LIVE_GATE_NOT_PASSING", "Fresh in-process clinical gate evaluation did not pass.");
  }
  if (gateResult.headSha !== pr.headSha || gateResult.baseSha !== pr.baseSha) {
    return blocked("GATE_STATE_MISMATCH", "Gate result does not bind the current pull request head/base.");
  }
  if (!requiresStrictAuthorization(branchRules, expectedGateAppId)) {
    return blocked(
      "BASE_UPDATE_NOT_SERVER_ENFORCED",
      "Base branch protection must strictly require the exact-head clinical gate before automatic merge.",
    );
  }

  const exactChecks = (checkRuns || [])
    .filter((check) => check.name === REQUIRED_CONTEXT && check.head_sha === pr.headSha)
    .sort(checkSort);
  const current = exactChecks[0];
  if (!current) return blocked("MISSING_GATE_CHECK", "No published clinical gate check exists on the exact head.");
  if (exactChecks.some(check => check.status !== "completed")) {
    return blocked("GATE_CHECK_UNFINISHED", "An unfinished clinical gate check prevents automatic merge.");
  }
  if (current.app?.id !== expectedGateAppId || current.app?.slug !== "github-actions") {
    return blocked("GATE_CHECK_IDENTITY_MISMATCH", "Current gate check has the wrong publisher identity.");
  }
  if (current.conclusion !== "success") {
    return blocked("GATE_CHECK_NOT_SUCCESS", "Current exact-head gate check is not a completed success.");
  }
  if (current.external_id !== `radulator-clinical-gate/v1/${gateResult.fingerprint}`) {
    return blocked("GATE_CHECK_FINGERPRINT_MISMATCH", "Published check does not match the fresh gate evaluation fingerprint.");
  }
  const authorization = (commitStatuses || [])
    .filter((status) => status.context === ENFORCEMENT_CONTEXT)
    .sort(statusSort)[0];
  if (!authorization) {
    return blocked("MISSING_GATE_AUTHORIZATION_STATUS", "No server-enforced clinical authorization status exists on the exact head.");
  }
  if (authorization.creator?.id !== ACTIONS_BOT_ID || authorization.creator?.login !== "github-actions[bot]") {
    return blocked("GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH", "Clinical authorization status has the wrong publisher identity.");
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
    findPullNumbers: () => findPullNumbers(token, owner, repo, env),
    loadGateState: (prNumber) => loadGateState(token, owner, repo, prNumber, config),
    listCheckRuns: (headSha) => readGateChecks(token, owner, repo, headSha),
    listCommitStatuses: (headSha) => paged(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`),
    getBranchRules: (baseRef) => paged(token, `/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(baseRef)}`),
    merge: (prNumber, payload) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}/merge`, {
      method: "PUT",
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
    getPr: (prNumber) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`),
    ...productionLaneApi(owner, repo, (path) => githubRequest(token, path), (path, key) => paged(token, path, key)),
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

// The full proof is reloaded in each gate snapshot. Recheck mutable inputs at
// the last read with the required authorization, without another history scan.
async function alignmentStillCurrent(client, pr, proof) {
  const [main, develop, run, idle, serving] = await Promise.all([
    client.getRef("main"), client.getRef("develop"), client.getLatestDeployment(), client.noActiveDeployments(),
    client.getReleaseMarker("deployment"),
  ]);
  return main?.ref === "refs/heads/main" && main.object?.type === "commit" && main.object.sha === proof.main &&
    develop?.ref === "refs/heads/develop" && develop.object?.type === "commit" && develop.object.sha === pr.baseSha &&
    servingAttemptMatches(serving, proof.main, proof.deploymentRun, proof.deploymentAttempt) &&
    idle === true && run?.id === proof.deploymentRun && run.run_attempt === proof.deploymentAttempt &&
    run.head_sha === proof.main && run.status === "completed" && run.conclusion === "success";
}

function sameReviewedPr(pr, fresh, alignment) {
  const sameRepo = ref => ref?.repo?.id === pr.repositoryId && ref.repo.full_name === pr.repositoryFullName;
  return fresh?.number === pr.number && fresh.state === "open" && fresh.draft === false &&
    (!alignment || (fresh.mergeable === true && fresh.mergeable_state !== "behind" && sameRepo(fresh.head))) &&
    fresh.title === pr.title && (fresh.body || "") === pr.body &&
    fresh.head?.repo?.full_name === pr.headRepoFullName && sameRepo(fresh.base) &&
    fresh.head.ref === pr.headRef && fresh.head.sha === pr.headSha &&
    fresh.base.ref === pr.baseRef && fresh.base.sha === pr.baseSha &&
    Array.isArray(fresh.labels) && relevantLabelsDigest(fresh.labels.map(label => label.name)).sha256 === pr.labelsDigest;
}

export async function runAutoMerge({
  env = process.env,
  api = null,
  evaluateGateImpl = evaluateGate,
  fingerprintImpl = gateStateFingerprint,
} = {}) {
  const client = api || defaultApi(env);
  const prNumbers = await client.findPullNumbers();
  const results = [];

  for (const prNumber of prNumbers) {
    const before = await client.loadGateState(prNumber);
    // A later event can reconsider an ineligible PR. Do no merge-side API
    // work for drafts, holds, incomplete CI or a missing signature.
    const initial = evaluateGateImpl(before);
    if (!initial.eligible) {
      results.push(evaluateAutoMerge({ pr: before.pr, gateResult: initial }));
      continue;
    }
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
    if (current.pr.baseRef === "develop" && !gateResult.risk?.alignment) {
      const lane = evaluateProductionSingleFlight(
        await client.loadProductionSingleFlightEvidence(current.pr),
      );
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }
    if (env.RADULATOR_AUTO_MERGE_ENABLED !== "true") {
      results.push({ ...decision, dryRun: true });
      continue;
    }

    const finalState = await client.loadGateState(prNumber);
    if (fingerprintImpl(finalState) !== currentFingerprint) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Gate state changed immediately before merge."));
      continue;
    }
    const finalGate = evaluateGateImpl(finalState);
    const alignment = finalGate.risk?.alignment;
    if (finalState.pr.baseRef === "develop" && !alignment) {
      const lane = evaluateProductionSingleFlight(await client.loadProductionSingleFlightEvidence(finalState.pr));
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }
    const [finalBranchRules, productionCurrent, finalChecks, guarded] = await Promise.all([
      client.getBranchRules(finalState.pr.baseRef),
      alignment ? alignmentStillCurrent(client, finalState.pr, alignment) : true,
      client.listCheckRuns(finalState.pr.headSha),
      alignment ? alignmentGuarded(client, env, alignment) : true,
    ]);
    if (!guarded) {
      results.push(blocked("ALIGNMENT_NOT_GUARDED", "Automatic alignment is disabled outside protected owner recovery."));
      continue;
    }
    // The sole publisher marks this status pending before writing any
    // check. Read it last. GitHub also enforces it on the merge request.
    const [mergeability, finalStatuses] = await Promise.all([
      client.getMergeability(prNumber), client.listCommitStatuses(finalState.pr.headSha),
    ]);
    decision = evaluateAutoMerge({
      pr: finalState.pr,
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
    if (!productionCurrent || !sameReviewedPr(finalState.pr, mergeability, alignment)) {
      results.push(blocked(alignment ? "ALIGNMENT_BASE_DRIFT" : "CONCURRENT_GATE_STATE_CHANGE",
        "Pull request or deployment changed during mergeability preflight."));
      continue;
    }
    if (mergeability.mergeable_state === "behind") {
      results.push(await requestBaseRefresh(client, prNumber, finalState.pr.headSha));
      continue;
    }

    let merged;
    try {
      merged = await client.merge(prNumber, decision.payload);
    } catch (error) {
      if (error?.status !== 405) throw error;
      const afterRefusal = await client.getMergeability(prNumber);
      if (!sameReviewedPr(finalState.pr, afterRefusal, false)) {
        results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request changed after protected merge refusal."));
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
    if (!merged?.merged || typeof merged.sha !== "string" || !merged.sha) {
      throw new Error(`GitHub refused exact-head merge for PR #${prNumber}: ${merged?.message || "unknown response"}`);
    }
    const readback = await client.getPr(prNumber);
    if (!readback?.merged || readback.state !== "closed" || readback.merge_commit_sha !== merged.sha) {
      throw new Error(`Merged PR #${prNumber} failed authoritative readback verification.`);
    }
    if (alignment) {
      const receipt = await client.getCommit(merged.sha);
      if (receipt?.sha !== merged.sha || receipt.tree?.sha !== alignment.tree ||
          receipt.parents?.length !== 2 || receipt.parents[0]?.sha !== finalState.pr.baseSha ||
          receipt.parents[1]?.sha !== finalState.pr.headSha) {
        throw new Error(`Develop alignment PR #${prNumber} did not return the exact parents and deployed tree.`);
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
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runAutoMerge().then((results) => {
    for (const result of results) console.log(JSON.stringify(result));
  }).catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
