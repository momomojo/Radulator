#!/usr/bin/env node
import { fileURLToPath } from "node:url";

import {
  DEPLOY_WORKFLOW_PATH,
  deploymentSourceRef,
  isTrustedDeploymentRun,
} from "./deployment-run-identity.mjs";
import {
  assertReleaseTarget,
  checkRunsPath,
  configuredPublicKeys,
  configuredReleasePublisher,
  configuredReleaseTarget,
  evaluateGate,
  findPullNumbers,
  gateStateFingerprint,
  githubRequest,
  loadGateState,
  paged,
  verifyRecoveryApprovalHistory,
} from "./independent-review-gate.mjs";
import { recoveryApprovalStillMatches } from "./release-recovery-composition.mjs";
import {
  deploymentAuthorizationSucceeded,
  liveSmokePassed,
} from "./select-rollback-deployment.mjs";

const ALLOWED_BASE_REFS = new Set(["develop", "main"]);
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const RELEASE_MARKER_SCHEMA = "radulator-release/v1";
const PRODUCTION_BASE_URL = "https://radulator.com";

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

function checkSort(left, right) {
  const time = Date.parse(right.completed_at || right.started_at) - Date.parse(left.completed_at || left.started_at);
  return time || (right.id || 0) - (left.id || 0);
}

function statusSort(left, right) {
  const time = Date.parse(right.created_at || 0) - Date.parse(left.created_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

function deploymentRunSort(left, right) {
  const time = Date.parse(right.created_at || 0) - Date.parse(left.created_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

export function evaluateProductionSingleFlight({
  pr,
  mainRef,
  developRef,
  comparison,
  deployWorkflow,
  deployRun,
  deployJobs,
  marker,
}) {
  const mainSha = mainRef?.object?.sha;
  const developSha = developRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "") || !SHA_PATTERN.test(developSha || "")) {
    return blocked("PRODUCTION_REF_MALFORMED", "Current main/develop refs are unavailable or malformed.");
  }
  if (pr?.baseRef !== "develop" || pr.baseSha !== developSha) {
    return blocked("DEVELOP_BASE_DRIFT", "Feature PR is not based on the exact current develop head.");
  }
  const developReleased = !(
    comparison?.status !== "ahead" && comparison?.status !== "identical" ||
    comparison?.behind_by !== 0 ||
    comparison?.merge_base_commit?.sha !== developSha
  );
  const releaseRemediation = (pr.labels || []).includes("release-remediation");
  if (!developReleased && !releaseRemediation) {
    return blocked(
      "UNRELEASED_DEVELOP_HEAD",
      "Current develop is not contained in current main; finish the active production release first.",
    );
  }
  if (
    !Number.isSafeInteger(deployWorkflow?.id) || deployWorkflow.id <= 0 ||
    deployWorkflow.path !== DEPLOY_WORKFLOW_PATH ||
    deployWorkflow.state !== "active"
  ) {
    return blocked("DEPLOY_WORKFLOW_IDENTITY_MISMATCH", "Trusted deployment workflow identity is unavailable.");
  }
  if (
    !deployRun ||
    !isTrustedDeploymentRun(deployRun, deployWorkflow.id) ||
    deploymentSourceRef(deployRun) !== mainSha
  ) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_MISSING", "No trusted deployment attempt binds the exact current main SHA.");
  }
  if (deployRun.status !== "completed") {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE", "The newest exact-main deployment attempt is not complete.");
  }
  if (!deploymentAuthorizationSucceeded(deployJobs)) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_AUTHORIZED", "The newest exact-main deployment lacks successful authorization.");
  }
  if (!liveSmokePassed(deployJobs)) {
    return blocked("CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING", "The newest exact-main deployment lacks successful Pages and live smoke proof.");
  }
  if (
    marker?.ok !== true || marker.status !== 200 ||
    marker.data?.schema !== RELEASE_MARKER_SCHEMA || marker.data?.sha !== mainSha
  ) {
    return blocked("CURRENT_MAIN_MARKER_MISMATCH", "Production does not serve the exact current-main release marker.");
  }
  return {
    ok: true,
    reasonCode: developReleased
      ? "PRODUCTION_LANE_OPEN"
      : "PRODUCTION_REMEDIATION_LANE_OPEN",
    mainSha,
    developSha,
    deployRunId: deployRun.id,
  };
}

export async function loadProductionSingleFlightEvidence(api, pr) {
  const [mainRef, developRef, deployWorkflow] = await Promise.all([
    api.getRef("main"),
    api.getRef("develop"),
    api.getDeployWorkflow(),
  ]);
  const mainSha = mainRef?.object?.sha;
  const developSha = developRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "") || !SHA_PATTERN.test(developSha || "")) {
    return {
      pr, mainRef, developRef, deployWorkflow,
      comparison: null, deployRun: null, deployJobs: [], marker: null,
    };
  }
  const [comparison, deployRuns, marker] = await Promise.all([
    api.compare(developSha, mainSha),
    api.listDeployRuns(mainSha),
    api.getReleaseMarker(mainSha),
  ]);
  const trustedRuns = (deployRuns || []).filter((run) =>
    isTrustedDeploymentRun(run, deployWorkflow?.id) &&
    deploymentSourceRef(run) === mainSha).sort(deploymentRunSort);
  const deployRun = trustedRuns[0] || null;
  const deployJobs = deployRun ? await api.getRunJobs(deployRun.id) : [];
  return {
    pr,
    mainRef,
    developRef,
    comparison,
    deployWorkflow,
    deployRun,
    deployJobs,
    marker,
  };
}

function assertLiveReleaseTarget(pr, target) {
  assertReleaseTarget({
    number: pr?.number, baseRef: pr?.base?.ref, baseSha: pr?.base?.sha, headSha: pr?.head?.sha,
  }, target);
}

async function handleBehindBranch(client, prNumber, headSha, target, extras = {}) {
  if (target) return blocked("RELEASE_TARGET_BEHIND", "The pinned production release is behind its base.");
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

export function evaluateAutoMerge({
  pr, gateResult, checkRuns, commitStatuses, branchRules,
  releasePublisher = configuredReleasePublisher({}), expectedGateAppId = releasePublisher.appId,
}) {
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
      check?.context === releasePublisher.statusContext &&
      check.integration_id === expectedGateAppId));
  if (!strictGateRule || expectedGateAppId !== releasePublisher.appId) {
    return blocked(
      "BASE_UPDATE_NOT_SERVER_ENFORCED",
      "Base branch protection must strictly require the exact-head clinical gate before automatic merge.",
    );
  }

  // The latest signal in each configured context must come from its configured publisher.
  const exactChecks = (checkRuns || [])
    .filter((check) => check.name === releasePublisher.checkName && check.head_sha === pr.headSha)
    .sort(checkSort);
  const current = exactChecks[0];
  if (!current) return blocked("MISSING_GATE_CHECK", "No published clinical gate check exists on the exact head.");
  if (current.app?.id !== releasePublisher.appId || current.app?.slug !== releasePublisher.appSlug) {
    return blocked("GATE_CHECK_IDENTITY_MISMATCH", "Current gate check has the wrong publisher identity.");
  }
  if (current.status !== "completed" || current.conclusion !== "success") {
    return blocked("GATE_CHECK_NOT_SUCCESS", "Current exact-head gate check is not a completed success.");
  }
  if (current.external_id !== `radulator-clinical-gate/v1/${gateResult.fingerprint}`) {
    return blocked("GATE_CHECK_FINGERPRINT_MISMATCH", "Published check does not match the fresh gate evaluation fingerprint.");
  }
  const authorization = (commitStatuses || [])
    .filter((status) => status.context === releasePublisher.statusContext)
    .sort(statusSort)[0];
  if (!authorization) {
    return blocked("MISSING_GATE_AUTHORIZATION_STATUS", "No server-enforced clinical authorization status exists on the exact head.");
  }
  if (authorization.creator?.id !== releasePublisher.botId || authorization.creator?.login !== releasePublisher.botLogin) {
    return blocked("GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH", "Clinical authorization status has the wrong publisher identity.");
  }
  if (authorization.state !== "success") {
    return blocked("GATE_AUTHORIZATION_STATUS_NOT_SUCCESS", "Current clinical authorization status is not successful.");
  }
  if (authorization.description !== `PASS ${gateResult.fingerprint}`) {
    return blocked("GATE_AUTHORIZATION_STATUS_FINGERPRINT_MISMATCH", "Clinical authorization status does not bind the fresh gate fingerprint.");
  }
  if (!current.html_url || authorization.target_url !== current.html_url) {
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
      merge_method: pr.baseRef === "main" ? "merge" : "squash",
      commit_title: `PR #${pr.number}: exact-head clinical gate passed`,
    },
  };
}

function defaultApi(env, releaseTarget) {
  const token = env.GITHUB_TOKEN || "";
  const repository = env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  const [owner, repo] = repository.split("/");
  const config = {
    expectedWorkflowId: Number(env.RADULATOR_E2E_WORKFLOW_ID || 0),
    expectedCiAppId: Number(env.RADULATOR_CI_APP_ID || 0),
    publicKeys: configuredPublicKeys(env),
    recoveryAuthorization: env.RADULATOR_RELEASE_RECOVERY_JSON,
    releaseTarget,
  };
  const api = {
    findPullNumbers: () => findPullNumbers(token, owner, repo, env),
    loadGateState: (prNumber) => loadGateState(token, owner, repo, prNumber, config),
    listCheckRuns: (headSha) => paged(token, checkRunsPath(owner, repo, headSha), "check_runs"),
    listCommitStatuses: (headSha) => paged(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`),
    getBranchRules: (baseRef) => paged(token, `/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(baseRef)}`),
    async getRecoveryApproval(id) {
      try {
        const comment = await githubRequest(token, `/repos/${owner}/${repo}/issues/comments/${id}`);
        return await verifyRecoveryApprovalHistory(token, comment);
      } catch (error) {
        if (error?.status !== 404) throw error;
        return null;
      }
    },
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
    getGitCommit: (sha) => githubRequest(token, `/repos/${owner}/${repo}/git/commits/${sha}`),
    getRef: (branch) => githubRequest(token, `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`),
    compare: (baseSha, headSha) => githubRequest(token, `/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`),
    getDeployWorkflow: () => githubRequest(token, `/repos/${owner}/${repo}/actions/workflows/deploy.yml`),
    listDeployRuns: (headSha) => paged(
      token,
      `/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?head_sha=${headSha}`,
      "workflow_runs",
    ),
    getRunJobs: (runId) => paged(token, `/repos/${owner}/${repo}/actions/runs/${runId}/jobs`, "jobs"),
    getReleaseMarker: async (sha) => {
      try {
        const response = await fetch(new URL(`/releases/${sha}.json`, `${PRODUCTION_BASE_URL}/`), {
          redirect: "follow",
          headers: {
            "cache-control": "no-cache",
            "user-agent": "radulator-production-single-flight/v1",
          },
        });
        const body = await response.text();
        let data = null;
        try {
          data = JSON.parse(body);
        } catch {
          data = null;
        }
        return { ok: response.ok, status: response.status, data };
      } catch (error) {
        return { ok: false, status: null, data: null, error: error.message };
      }
    },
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

export async function runAutoMerge({
  env = process.env,
  api = null,
  evaluateGateImpl = evaluateGate,
  fingerprintImpl = gateStateFingerprint,
} = {}) {
  const releasePublisher = configuredReleasePublisher(env);
  const target = configuredReleaseTarget(env, releasePublisher);
  const client = api || defaultApi(env, target);
  const prNumbers = target ? [target.prNumber] : await client.findPullNumbers();
  async function loadState(prNumber) {
    const state = await client.loadGateState(prNumber);
    assertReleaseTarget(state.pr, target);
    return state;
  }
  const results = [];

  for (const prNumber of prNumbers) {
    const before = await loadState(prNumber);
    const beforeFingerprint = fingerprintImpl(before);
    const current = await loadState(prNumber);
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
      releasePublisher,
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    if (current.pr.baseRef === "develop") {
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

    const finalState = await loadState(prNumber);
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
      gateResult: finalGate,
      checkRuns: finalChecks,
      commitStatuses: finalStatuses,
      branchRules: finalBranchRules,
      releasePublisher,
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    const mergeability = await client.getMergeability(prNumber);
    assertLiveReleaseTarget(mergeability, target);
    if (mergeability?.head?.sha !== finalState.pr.headSha) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request head changed during mergeability preflight."));
      continue;
    }
    if (mergeability.mergeable_state === "behind") {
      results.push(await handleBehindBranch(client, prNumber, finalState.pr.headSha, target));
      continue;
    }
    if (finalState.pr.baseRef === "develop") {
      const lane = evaluateProductionSingleFlight(
        await client.loadProductionSingleFlightEvidence(finalState.pr),
      );
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }

    if (finalGate.risk?.recovery) {
      const proof = finalState.recovery;
      const approval = proof && await client.getRecoveryApproval(proof.authorization.approvalCommentId);
      if (!recoveryApprovalStillMatches(proof, finalState.pr, approval)) {
        results.push(blocked("RECOVERY_AUTHORIZATION_REVOKED", "Recovery authorization expired or changed before merge."));
        continue;
      }
    }

    if (target) {
      const live = await client.getMergeability(prNumber);
      assertLiveReleaseTarget(live, target);
      if (live.mergeable_state === "behind") {
        results.push(await handleBehindBranch(client, prNumber, finalState.pr.headSha, target));
        continue;
      }
    }

    let merged;
    try {
      merged = await client.merge(prNumber, decision.payload);
    } catch (error) {
      if (error?.status !== 405) throw error;
      const afterRefusal = await client.getMergeability(prNumber);
      assertLiveReleaseTarget(afterRefusal, target);
      if (afterRefusal?.head?.sha !== finalState.pr.headSha) {
        results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request head changed after protected merge refusal."));
        continue;
      }
      if (afterRefusal.mergeable_state !== "behind") throw error;
      results.push(await handleBehindBranch(client, prNumber, finalState.pr.headSha, target, {
        mergeRefusalRecovered: true,
      }));
      continue;
    }
    if (!merged?.merged || typeof merged.sha !== "string" || !merged.sha || (target && !SHA_PATTERN.test(merged.sha))) {
      throw new Error(`GitHub refused exact-head merge for PR #${prNumber}: ${merged?.message || "unknown response"}`);
    }
    const readback = await client.getPr(prNumber);
    assertLiveReleaseTarget(readback, target);
    if (!readback?.merged || readback.state !== "closed" || readback.merge_commit_sha !== merged.sha) {
      throw new Error(`Merged PR #${prNumber} failed authoritative readback verification.`);
    }
    let mergeReceipt;
    if (target) {
      if (readback.merged_by?.id !== releasePublisher.botId || readback.merged_by?.login !== releasePublisher.botLogin) {
        throw new Error(`Merged PR #${prNumber} did not identify the configured release App as its merger.`);
      }
      const [landed, reviewed] = await Promise.all([client.getGitCommit(merged.sha), client.getGitCommit(target.headSha)]);
      const parents = landed?.parents;
      if (landed?.sha !== merged.sha || reviewed?.sha !== target.headSha ||
        !Array.isArray(parents) || parents.length !== 2 || parents[0]?.sha !== target.baseSha || parents[1]?.sha !== target.headSha ||
        !SHA_PATTERN.test(reviewed?.tree?.sha || "") || landed.tree?.sha !== reviewed.tree.sha) {
        throw new Error(`Merged PR #${prNumber} did not verify the pinned parents and tree on the resulting Git commit.`);
      }
      mergeReceipt = { parents: parents.map((parent) => parent.sha), treeSha: landed.tree.sha };
    }
    let deploymentDispatched = false;
    // App installation-token pushes trigger deploy.yml directly. GITHUB_TOKEN pushes need a dispatch.
    if (finalState.pr.baseRef === "main" && !target) {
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
      ...(mergeReceipt && { mergeReceipt }),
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
