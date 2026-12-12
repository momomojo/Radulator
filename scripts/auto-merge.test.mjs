#!/usr/bin/env node
import assert from "node:assert/strict";

import {
  evaluateAutoMerge,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  runAutoMerge,
} from "./auto-merge.mjs";
import { checkCompletionPayload, gateStateFingerprint, REQUIRED_CONTEXT } from "./independent-review-gate.mjs";
import { alignmentBinding } from "./promotion-chain.mjs";

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const FINGERPRINT = "c".repeat(64);
const ACTIONS_APP_ID = 15368;
const ACTIONS_BOT_ID = 41898282;
const ENFORCEMENT_CONTEXT = "Radulator Clinical Release Authorization";
const MAIN = "d".repeat(40);
const DEPLOY_WORKFLOW_ID = 7001;
const publication = { pr: 123, check: 5001, status: 6001 };
const handoff = { run: "123", attempt: "1", receipts: [publication] };
const mergeEnv = {
  RADULATOR_AUTO_MERGE_ENABLED: "true",
  GITHUB_RUN_ID: "123",
  GITHUB_RUN_ATTEMPT: "1",
  PUBLISHED_RECEIPTS: JSON.stringify(handoff),
};

function prFixture(overrides = {}) {
  return {
    number: 123,
    repositoryFullName: "momomojo/Radulator",
    state: "open",
    draft: false,
    merged: false,
    headSha: HEAD,
    baseSha: BASE,
    baseRef: "develop",
    ...overrides,
  };
}

function gateFixture(overrides = {}) {
  return {
    context: REQUIRED_CONTEXT,
    conclusion: "success",
    eligible: true,
    reasonCode: "PASS",
    headSha: HEAD,
    baseSha: BASE,
    fingerprint: FINGERPRINT,
    ...overrides,
  };
}

function checkFixture(overrides = {}) {
  const id = overrides.id ?? 5001;
  const url = `https://github.com/momomojo/Radulator/runs/${id}`;
  return {
    id,
    name: REQUIRED_CONTEXT,
    head_sha: HEAD,
    app: { id: ACTIONS_APP_ID, slug: "github-actions" },
    status: "completed",
    conclusion: "success",
    completed_at: "2026-08-23T20:10:00Z",
    details_url: url,
    output: checkCompletionPayload(gateFixture(), 123, "momomojo/Radulator").output,
    external_id: `radulator-clinical-gate/v2/123/${FINGERPRINT}`,
    html_url: url,
    ...overrides,
  };
}

function statusFixture(overrides = {}) {
  return {
    id: 6001,
    context: ENFORCEMENT_CONTEXT,
    state: "success",
    created_at: "2026-08-23T20:10:01Z",
    creator: { id: ACTIONS_BOT_ID, login: "github-actions[bot]" },
    description: `PASS ${FINGERPRINT}`,
    target_url: "https://github.com/momomojo/Radulator/runs/5001",
    ...overrides,
  };
}

function decisionFixture(overrides = {}) {
  return {
    publication: overrides.publication ?? publication,
    pr: prFixture(overrides.pr),
    gateResult: gateFixture(overrides.gateResult),
    checkRuns: overrides.checkRuns || [checkFixture()],
    commitStatuses: overrides.commitStatuses || [statusFixture()],
    branchRules: overrides.branchRules || [{
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [{ context: ENFORCEMENT_CONTEXT, integration_id: ACTIONS_APP_ID }],
      },
    }],
    expectedGateAppId: ACTIONS_APP_ID,
  };
}

const creator = { id: ACTIONS_BOT_ID, login: "github-actions[bot]" };
const pages = (run = 8001, id = 90) => ({
  deployment: { id, environment: "github-pages", creator, task: "deploy", sha: MAIN, ref: "main" },
  status: { creator, environment: "github-pages", state: "success", environment_url: "https://radulator.com/",
    deployment_url: `https://api.github.com/repos/${prFixture().repositoryFullName}/deployments/${id}`,
    log_url: `https://github.com/${prFixture().repositoryFullName}/actions/runs/${run}/job/71` },
});

function productionLaneFixture(overrides = {}) {
  const deployRun = {
    id: 8001, run_attempt: 1,
    workflow_id: DEPLOY_WORKFLOW_ID,
    path: ".github/workflows/deploy.yml",
    event: "push",
    head_branch: "main",
    head_sha: MAIN,
    status: "completed",
    conclusion: "success",
  };
  return {
    pr: prFixture(),
    mainRef: { object: { sha: MAIN } },
    developRef: { object: { sha: BASE } },
    comparison: {
      status: "ahead",
      ahead_by: 4, total_commits: 4, base_commit: { sha: BASE }, commits: [{ sha: MAIN }],
      behind_by: 0,
      merge_base_commit: { sha: BASE },
    },
    deployWorkflow: {
      id: DEPLOY_WORKFLOW_ID,
      path: ".github/workflows/deploy.yml",
      state: "active",
    },
    deployRun, latestDeploy: deployRun, deploymentIdle: true, pages: pages(),
    deployJobs: [{
      id: 71, name: "deploy", run_id: 8001, run_attempt: 1, head_sha: MAIN,
      status: "completed", conclusion: "success", html_url: pages().status.log_url,
      steps: [
        { name: "Authorize immutable deployment source", conclusion: "success" },
        { name: "Deploy to GitHub Pages", conclusion: "success" },
        { name: "Verify deployed site", conclusion: "success" },
      ],
    }],
    marker: {
      ok: true,
      status: 200,
      data: { schema: "radulator-release/v1", sha: MAIN },
    },
    ...overrides,
  };
}

function remediationEvidence(pr) {
  const tree = { sha: "e".repeat(40) };
  const common = { sha: "f".repeat(40) };
  return productionLaneFixture({
    pr, developCommit: { sha: BASE, tree }, commonCommit: { sha: MAIN, tree: common },
    comparison: { status: "behind", ahead_by: 0, total_commits: 0, behind_by: 1, commits: [],
      base_commit: { sha: BASE, commit: { tree } }, merge_base_commit: { sha: MAIN, commit: { tree: common } } },
  });
}

function productionLaneApi(overrides = {}) {
  return {
    async loadProductionSingleFlightEvidence() {
      return productionLaneFixture(overrides);
    },
  };
}

{
  const result = evaluateAutoMerge(decisionFixture());
  assert.deepEqual(result, {
    ok: true,
    reasonCode: "MERGE_AUTHORIZED",
    payload: {
      sha: HEAD,
      merge_method: "squash",
      commit_title: "PR #123: exact-head clinical gate passed",
    },
  });
}

{
  const production = evaluateAutoMerge(decisionFixture({ pr: { baseRef: "main" } }));
  assert.equal(production.ok, true);
  assert.equal(
    production.payload.merge_method,
    "merge",
    "production promotions must preserve the exact develop head as a main parent",
  );
}

{
  const open = evaluateProductionSingleFlight(productionLaneFixture());
  const tree = "c".repeat(40);
  const afterAlignment = productionLaneFixture({
    comparison: { status: "diverged", ahead_by: 1, total_commits: 1, behind_by: 2, commits: [{ sha: MAIN }],
      base_commit: { sha: BASE, commit: { tree: { sha: tree } } },
      merge_base_commit: { sha: HEAD, commit: { tree: { sha: tree } } } },
    commonCommit: { sha: HEAD, tree: { sha: tree } },
    developCommit: { sha: BASE, tree: { sha: tree } },
  });
  assert.equal(evaluateProductionSingleFlight(afterAlignment).reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
  assert.equal(evaluateProductionSingleFlight({ ...afterAlignment,
    comparison: { ...afterAlignment.comparison, status: "behind", ahead_by: 0, total_commits: 0, commits: [],
      merge_base_commit: { ...afterAlignment.comparison.merge_base_commit, sha: MAIN } },
    commonCommit: { sha: MAIN, tree: { sha: tree } },
  }).reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
  assert.equal(evaluateProductionSingleFlight({ ...afterAlignment, developCommit: { sha: BASE, tree: { sha: HEAD } } }).reasonCode, "DEVELOP_COMPARISON_UNVERIFIED");
  assert.equal(evaluateProductionSingleFlight({ ...afterAlignment, marker: null }).reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
  assert.equal(evaluateAutoMerge(decisionFixture({ gateResult: { risk: { alignment: { tree } } } })).payload.merge_method, "merge");
  assert.deepEqual(open, {
    ok: true,
    reasonCode: "PRODUCTION_LANE_OPEN",
    mainSha: MAIN,
    developSha: BASE,
    deployRunId: 8001,
  });
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    pr: prFixture({ baseSha: "e".repeat(40) }),
  })).reasonCode, "DEVELOP_BASE_DRIFT");
  assert.equal(evaluateProductionSingleFlight(remediationEvidence(prFixture())).reasonCode, "UNRELEASED_DEVELOP_HEAD");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    deployRun: {
      ...productionLaneFixture().deployRun,
      status: "in_progress",
      conclusion: null,
    },
  })).reasonCode, "CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    deployJobs: [{ ...productionLaneFixture().deployJobs[0], steps: [
      { name: "Authorize immutable deployment source", conclusion: "success" },
      { name: "Deploy to GitHub Pages", conclusion: "success" },
      { name: "Verify deployed site", conclusion: "failure" },
    ] }],
  })).reasonCode, "CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    marker: {
      ok: true,
      status: 200,
      data: { schema: "radulator-release/v1", sha: "0".repeat(40) },
    },
  })).reasonCode, "CURRENT_MAIN_MARKER_MISMATCH");
}

{
  const older = {
    ...productionLaneFixture().deployRun,
    id: 8000,
    created_at: "2026-08-23T20:00:00Z",
  };
  const newer = {
    ...productionLaneFixture().deployRun,
    id: 8002,
    created_at: "2026-08-23T20:05:00Z",
    status: "in_progress",
    conclusion: null,
  };
  const jobReads = [];
  const evidence = await loadProductionSingleFlightEvidence({
    async getRef(branch) {
      return branch === "main" ? { object: { sha: MAIN } } : { object: { sha: BASE } };
    },
    async getDeployWorkflow() { return productionLaneFixture().deployWorkflow; },
    async compare() { return productionLaneFixture().comparison; },
    async listDeployRuns() { return [older, newer]; },
    getLatestDeployment: async () => newer, noActiveDeployments: async () => false, getPagesWrite: async () => null,
    async getReleaseMarker() { return productionLaneFixture().marker; },
    async getRunJobs(runId) {
      jobReads.push(runId);
      return productionLaneFixture().deployJobs;
    },
  }, prFixture());
  assert.equal(evidence.deployRun.id, 8002, "the newest exact-main attempt owns the lane state");
  assert.deepEqual(jobReads, [8002]);
  assert.equal(
    evaluateProductionSingleFlight(evidence).reasonCode,
    "CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE",
    "an older success cannot hide a newer incomplete deployment",
  );
}
assert.equal(evaluateAutoMerge(decisionFixture({ pr: { merged: true, state: "closed" } })).reasonCode, "ALREADY_MERGED");
assert.equal(evaluateAutoMerge(decisionFixture({ pr: { state: "closed" } })).reasonCode, "PR_NOT_OPEN_READY");
assert.equal(evaluateAutoMerge(decisionFixture({ pr: { draft: true } })).reasonCode, "PR_NOT_OPEN_READY");
assert.equal(evaluateAutoMerge(decisionFixture({ pr: { baseRef: "feature" } })).reasonCode, "UNSUPPORTED_BASE");
assert.equal(evaluateAutoMerge(decisionFixture({ gateResult: { conclusion: "failure", eligible: false } })).reasonCode, "LIVE_GATE_NOT_PASSING");
assert.equal(evaluateAutoMerge(decisionFixture({ gateResult: { headSha: "d".repeat(40) } })).reasonCode, "GATE_STATE_MISMATCH");
assert.equal(evaluateAutoMerge(decisionFixture({ gateResult: { baseSha: "d".repeat(40) } })).reasonCode, "GATE_STATE_MISMATCH");
assert.equal(evaluateAutoMerge(decisionFixture({
  branchRules: [{
    type: "required_status_checks",
    parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: REQUIRED_CONTEXT }] },
  }],
})).reasonCode, "BASE_UPDATE_NOT_SERVER_ENFORCED");
assert.equal(evaluateAutoMerge(decisionFixture({
  branchRules: [{
    type: "required_status_checks",
    parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: REQUIRED_CONTEXT }],
    },
  }],
})).reasonCode, "BASE_UPDATE_NOT_SERVER_ENFORCED");
assert.equal(evaluateAutoMerge(decisionFixture({
  branchRules: [{
    type: "required_status_checks",
    parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: REQUIRED_CONTEXT, integration_id: 9999 }],
    },
  }],
})).reasonCode, "BASE_UPDATE_NOT_SERVER_ENFORCED");
assert.equal(evaluateAutoMerge(decisionFixture({
  branchRules: [{
    type: "required_status_checks",
    parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: "Other" }] },
  }],
})).reasonCode, "BASE_UPDATE_NOT_SERVER_ENFORCED");
assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [] })).reasonCode, "MISSING_GATE_CHECK");
assert.equal(
  evaluateAutoMerge(decisionFixture({ commitStatuses: [] })).reasonCode,
  "MISSING_GATE_AUTHORIZATION_STATUS",
);
assert.equal(
  evaluateAutoMerge(decisionFixture({
    commitStatuses: [statusFixture({ creator: { id: 1, login: "momomojo" } })],
  })).reasonCode,
  "GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH",
);
assert.equal(
  evaluateAutoMerge(decisionFixture({ commitStatuses: [statusFixture({ state: "pending" })] })).reasonCode,
  "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS",
);
assert.equal(
  evaluateAutoMerge(decisionFixture({
    commitStatuses: [statusFixture({ description: `PASS ${"d".repeat(64)}` })],
  })).reasonCode,
  "GATE_AUTHORIZATION_STATUS_FINGERPRINT_MISMATCH",
);
assert.equal(
  evaluateAutoMerge(decisionFixture({
    commitStatuses: [statusFixture({ target_url: "https://example.org/not-the-gate" })],
  })).reasonCode,
  "GATE_AUTHORIZATION_STATUS_CHECK_LINK_MISMATCH",
);
assert.equal(evaluateAutoMerge(decisionFixture({
  checkRuns: [checkFixture({ app: { id: 9999, slug: "other" } })],
})).reasonCode, "GATE_CHECK_IDENTITY_MISMATCH");
assert.equal(evaluateAutoMerge(decisionFixture({
  checkRuns: [checkFixture({ head_sha: "d".repeat(40) })],
})).reasonCode, "MISSING_GATE_CHECK");
assert.equal(evaluateAutoMerge(decisionFixture({
  checkRuns: [checkFixture({ details_url: "https://github.com/momomojo/Radulator/pull/124" })],
})).reasonCode, "GATE_CHECK_FINGERPRINT_MISMATCH");
assert.equal(evaluateAutoMerge(decisionFixture({
  checkRuns: [checkFixture({ external_id: "wrong" })],
})).reasonCode, "GATE_CHECK_FINGERPRINT_MISMATCH");

// A publisher can stop after GitHub records both successes but before
// confirming the publication. Neither those successes nor a sibling's
// handoff can authorize a merge.
for (const receipt of [
  undefined, { ...publication, pr: 124 }, { ...publication, check: 5002 }, { ...publication, status: 6002 },
]) {
  assert.equal(evaluateAutoMerge({ ...decisionFixture(), publication: receipt }).reasonCode, "PUBLICATION_NOT_CONFIRMED");
}

{
  const valid = JSON.parse(checkFixture().output.text);
  for (const change of [
    { schema: "unknown" }, { policy_mode: "report" }, { eligible: false }, { reason_code: "NEEDS_FIX" },
    { head_sha: BASE }, { base_sha: HEAD }, { evaluation_fingerprint: "d".repeat(64) },
    { pull_request_url: "https://github.com/momomojo/Radulator/pull/124" },
  ]) {
    const name = Object.keys(change)[0];
    for (const value of [undefined, change[name]]) {
      const output = { text: JSON.stringify({ ...valid, [name]: value }) };
      assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [checkFixture({ output })] })).reasonCode,
        "GATE_CHECK_FINGERPRINT_MISMATCH", name);
    }
  }
  const olderSuccess = checkFixture({ id: 5000, completed_at: "2026-08-23T20:09:00Z" });
  const newerFailure = checkFixture({ id: 5002, conclusion: "failure", completed_at: "2026-08-23T20:11:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [olderSuccess, newerFailure] })).reasonCode, "GATE_CHECK_NOT_SUCCESS");
  const newestSuccess = checkFixture({ id: 5003, completed_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({
    publication: { ...publication, check: newestSuccess.id },
    checkRuns: [newerFailure, newestSuccess], commitStatuses: [statusFixture({ target_url: newestSuccess.html_url })],
  })).ok, true);
}

{
  const competing = statusFixture({ id: 6020, context: ENFORCEMENT_CONTEXT.toUpperCase(), state: "failure" });
  assert.equal(evaluateAutoMerge(decisionFixture({ commitStatuses: [statusFixture(), competing] })).reasonCode,
    "GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH");
  for (const id of [6000, 6001]) {
    const conflicting = { ...competing, id, created_at: "2026-08-23T20:15:00Z" };
    assert.throws(() => evaluateAutoMerge(decisionFixture({ commitStatuses: [statusFixture(), conflicting] })),
      /Ambiguous authorization status history/);
  }
  const olderSuccess = statusFixture({ id: 6000, created_at: "2026-08-23T20:09:00Z" });
  const newerPending = statusFixture({ id: 6002, state: "pending", created_at: "2026-08-23T20:11:00Z" });
  assert.equal(
    evaluateAutoMerge(decisionFixture({ commitStatuses: [olderSuccess, newerPending] })).reasonCode,
    "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS",
  );
  const newestSuccess = statusFixture({ id: 6003, created_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({
    publication: { ...publication, status: newestSuccess.id }, commitStatuses: [newerPending, newestSuccess],
  })).ok, true);
}

console.log("approval-bound automatic merge tests passed");

{
  const state = {
    pr: prFixture(),
    requiredCi: ["Smoke Tests", "Targeted Calculator Tests"],
    ci: { ok: true, evidence: [] },
    files: [{ filename: "README.md", status: "modified", patch: "@@ -1 +1 @@\n-old\n+new" }],
    reviews: [],
    publicKeys: {},
  };
  const calls = [];
  const statusHeadShas = [];
  const api = {
    ...productionLaneApi(),
    async loadGateState() { return structuredClone(state); },
    async getBranchRules() { return decisionFixture().branchRules; },
    async listCheckRuns() { return [checkFixture()]; },
    async listCommitStatuses(headSha) {
      statusHeadShas.push(headSha);
      return [statusFixture()];
    },
    async merge(number, payload) {
      calls.push({ number, payload });
      return { merged: true, sha: "e".repeat(40), message: "merged" };
    },
    async getMergeability() { return { mergeable: true, mergeable_state: "clean", head: { sha: HEAD } }; },
    async getPr() { return { merged: true, state: "closed", merge_commit_sha: "e".repeat(40) }; },
  };
  const evaluateGateImpl = () => gateFixture();
  const fingerprintImpl = () => "stable";
  const withOutput = output => runAutoMerge({
    env: { ...mergeEnv, PUBLISHED_RECEIPTS: output }, api, evaluateGateImpl, fingerprintImpl,
  });
  const sibling = { pr: 124, check: 5002, status: 6002 };
  for (const output of [
    undefined, "", "{", JSON.stringify([]),
    JSON.stringify({ ...handoff, run: "122" }),
    JSON.stringify({ ...handoff, receipts: null }),
    ...[{ pr: 0 }, { check: "5002" }, { status: -1 },
      { pr: publication.pr }, { check: publication.check }, { status: publication.status }].map(invalid =>
      JSON.stringify({ ...handoff, receipts: [publication, { ...sibling, ...invalid }] })),
  ]) {
    await assert.rejects(withOutput(output), /publication/i);
  }
  await assert.rejects(runAutoMerge({
    env: { ...mergeEnv, GITHUB_RUN_ATTEMPT: "2" }, api, evaluateGateImpl, fingerprintImpl,
  }), /publication/i);
  assert.deepEqual(await withOutput(JSON.stringify({ ...handoff, receipts: [] })), []);
  assert.equal(calls.length, 0, "missing, stale or malformed publication must never merge a green PR");

  const dry = await runAutoMerge({
    env: { ...mergeEnv, RADULATOR_AUTO_MERGE_ENABLED: "false" },
    api,
    evaluateGateImpl,
    fingerprintImpl,
  });
  assert.equal(dry[0].dryRun, true);
  assert.equal(calls.length, 0);

  const live = await runAutoMerge({
    env: mergeEnv,
    api,
    evaluateGateImpl,
    fingerprintImpl,
  });
  assert.equal(live[0].merged, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.sha, HEAD);
  assert.equal(Object.hasOwn(calls[0].payload, "commit_message"), false);
  assert.ok(statusHeadShas.length >= 3);
  assert.ok(statusHeadShas.every((headSha) => headSha === HEAD), "every status query must be scoped to the exact current head");

  // An invalid timestamp on the apparent winner or an older case variant
  // must stop the write, even when the first snapshot was fully verified.
  const competitor = statusFixture({ id: 6000, context: ENFORCEMENT_CONTEXT.toLowerCase(), state: "failure" });
  for (const atRead of [1, 2]) {
    for (const history of [
      [statusFixture({ created_at: undefined }), competitor],
      [statusFixture(), { ...competitor, created_at: "invalid" }],
    ]) {
      let reads = 0;
      await assert.rejects(runAutoMerge({
        env: mergeEnv, evaluateGateImpl, fingerprintImpl,
        api: { ...api, listCommitStatuses: async () => ++reads === atRead ? history : [statusFixture()] },
      }), /Ambiguous authorization status history/);
      assert.equal(reads, atRead);
      assert.equal(calls.length, 1, "ambiguous history must prevent any further merge request");
    }
  }

  const repair = prFixture({ labels: ["ready-for-gate", "release-remediation"] });
  // Healthy deployment and unchanged head, but the PR's own authorization
  // changes during the final production read, after both preflight snapshots.
  for (const pr of [prFixture(), repair]) {
    for (const [change, reason] of [
      [{ pr: { ...pr, labels: ["hold"] } }, "CONCURRENT_GATE_STATE_CHANGE"],
      [{ reviews: [] }, "CONCURRENT_GATE_STATE_CHANGE"],
      [{ ci: { ok: false, evidence: [] } }, "CONCURRENT_GATE_STATE_CHANGE"],
      [{ checks: [] }, "MISSING_GATE_CHECK"],
      [{ statuses: [statusFixture({ state: "failure" })] }, "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS"],
      [{ statuses: [statusFixture({ id: 6002 })] }, "PUBLICATION_NOT_CONFIRMED"],
      [{ statuses: [statusFixture(), statusFixture({ id: 6002, context: ENFORCEMENT_CONTEXT.toLowerCase() })] },
        "GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH"],
      [{ checks: [checkFixture({ id: 5002 })],
        statuses: [statusFixture({ id: 6002, target_url: checkFixture({ id: 5002 }).html_url })] }, "PUBLICATION_NOT_CONFIRMED"],
      [{ rules: [] }, "BASE_UPDATE_NOT_SERVER_ENFORCED"],
    ]) {
      let reads = 0;
      const count = calls.length;
      const [result] = await runAutoMerge({
        env: mergeEnv, evaluateGateImpl,
        api: { ...api,
          loadProductionSingleFlightEvidence: async () => {
            reads++;
            return pr === repair ? remediationEvidence(pr) : productionLaneFixture({ pr });
          },
          loadGateState: async () => ({ ...state, pr, reviews: [{ id: 1, body: "primary" }, { id: 2, body: "verification" }],
            ...(reads === 2 && change) }),
          listCheckRuns: async () => (reads === 2 && change.checks) || [checkFixture()],
          listCommitStatuses: async () => (reads === 2 && change.statuses) || [statusFixture()],
          getBranchRules: async () => (reads === 2 && change.rules) || decisionFixture().branchRules,
        },
      });
      assert.equal(reads, 2);
      assert.equal(result.reasonCode, reason);
      assert.equal(calls.length, count, "no merge after current-PR authorization drift");
    }
  }
  for (const change of [
    data => { data.developCommit = null; },
    data => { data.developCommit.sha = HEAD; },
    data => { data.developCommit.tree = {}; },
    data => { data.commonCommit.sha = BASE; },
    data => { data.commonCommit.tree = { sha: HEAD }; },
    data => { data.comparison.merge_base_commit.commit = null; },
    data => { data.comparison.merge_base_commit.commit.tree = { sha: "bad" }; },
    data => { data.comparison.base_commit.sha = MAIN; },
    data => { data.comparison.base_commit.commit.tree = { sha: HEAD }; },
    data => { data.comparison.status = "diverged"; },
    null,
  ]) {
    const count = calls.length;
    const [result] = await runAutoMerge({
      env: mergeEnv, evaluateGateImpl, fingerprintImpl,
      api: { ...api, loadGateState: async () => ({ ...state, pr: repair }),
        loadProductionSingleFlightEvidence: async pr => {
          const evidence = remediationEvidence(pr);
          change?.(evidence);
          return evidence;
        } },
    });
    if (change) assert.equal(result.reasonCode, "DEVELOP_COMPARISON_UNVERIFIED");
    else assert.equal(result.merged, true);
    assert.equal(calls.length, count + Number(!change));
  }

  const tree = "f".repeat(40);
  const mergeSha = "e".repeat(40);
  const repositoryFullName = "momomojo/Radulator";
  const repo = { id: 1027532341, full_name: repositoryFullName };
  const alignedPr = { ...state.pr, repositoryFullName, repositoryId: repo.id, headRef: `release/align-develop-${MAIN}` };
  const landed = {
    number: alignedPr.number, state: "closed", merged: true, merge_commit_sha: mergeSha,
    head: { repo, ref: alignedPr.headRef, sha: HEAD }, base: { repo, ref: "develop", sha: BASE },
    merged_at: "2026-08-23T20:12:00Z", merged_by: { id: ACTIONS_BOT_ID, login: "github-actions[bot]" },
  };
  const deployRun = { ...productionLaneFixture().deployRun, run_attempt: 1 };
  const alignment = {
    repository: repositoryFullName, pr: alignedPr.number, head: HEAD, base: BASE,
    main: MAIN, tree, deploymentRun: deployRun.id, deploymentAttempt: 1, deploymentId: 90,
  };
  const run = "9265";
  const attempt = "2";
  const binding = alignmentBinding(alignment, FINGERPRINT, publication, run, attempt);
  const alignedHandoff = { ...handoff, run, attempt, binding };
  const issued = Date.parse(landed.merged_at) - 1000;
  const body = `Radulator-Alignment-v1: 9265 2 5001 6001 ${issued / 1000} ${binding}`;
  const receipt = {
    sha: mergeSha, tree: { sha: tree }, parents: [{ sha: BASE }, { sha: HEAD }],
    message: `PR #123: exact-head clinical gate passed\n\n${body}\n`,
  };
  const runAlignment = (overrides = {}, environment = {}, verifyAlignment = false) => runAutoMerge({
    verifyAlignment,
    now: () => issued,
    wait: async () => {},
    env: {
      ...mergeEnv, RADULATOR_WRITE_GROUP: "pages",
      GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt, PUBLISHED_RECEIPTS: JSON.stringify(alignedHandoff),
      GITHUB_ACTIONS: "true", GITHUB_JOB: "merge", GITHUB_WORKFLOW_SHA: MAIN, ...environment,
    }, fingerprintImpl: gateStateFingerprint,
    evaluateGateImpl: () => gateFixture({ risk: { alignment } }),
    api: {
      ...api, loadGateState: async () => ({ ...state, pr: alignedPr }),
      loadProductionSingleFlightEvidence: async () => productionLaneFixture({ pr: alignedPr, deployRun, latestDeploy: deployRun, deploymentIdle: true,
        pages: pages(),
        deployJobs: productionLaneFixture().deployJobs.map(job => ({ ...job, run_id: deployRun.id, run_attempt: 1, head_sha: MAIN,
          id: 71, name: "deploy", html_url: pages().status.log_url, status: "completed", conclusion: "success" })),
      }),
      getMergeability: async () => ({ mergeable_state: "clean", head: { sha: HEAD }, base: { sha: BASE } }),
      getRef: async name => ({ object: { sha: name === "main" ? MAIN : BASE } }),
      getLatestDeployment: async () => deployRun,
      getPagesWrite: async () => pages(),
      noActiveDeployments: async () => true,
      getReleaseMarker: async () => productionLaneFixture().marker,
      getPr: async () => landed, getCommit: async () => receipt, ...overrides,
    },
  });
  const initialWrites = calls.length;
  assert.deepEqual(await runAlignment({}, {}, true), [{ ok: true, reasonCode: "ALIGNMENT_HANDOFF_VERIFIED", binding }]);
  await assert.rejects(runAlignment({ listCommitStatuses: async () => [] }, {}, true), /MISSING_GATE_AUTHORIZATION/);
  await assert.rejects(runAlignment({}, { PUBLISHED_RECEIPTS: JSON.stringify({ ...alignedHandoff, receipts: [] }) }, true),
    /NO_RECEIPT/);
  await assert.rejects(runAlignment({}, { GITHUB_WORKFLOW_SHA: HEAD }, true), /No active alignment/);
  await assert.rejects(runAlignment({}, { RADULATOR_AUTO_MERGE_ENABLED: "false" }, true), /No active alignment/);
  assert.equal(calls.length, initialWrites, "the separate handoff step cannot issue a merge");
  const [aligned] = await runAlignment();
  assert.equal(aligned.merged, true);
  assert.equal(aligned.deploymentDispatched, false);
  assert.equal(calls.at(-1).payload.merge_method, "merge");
  assert.equal(calls.at(-1).payload.commit_message, body);
  assert.equal((await runAlignment({ getMergeability: async () => ({ mergeable_state: "behind", head: { sha: HEAD } }) }))[0].reasonCode, "ALIGNMENT_BASE_DRIFT");
  assert.equal((await runAlignment({ getMergeability: async () => ({ mergeable_state: "clean", head: { sha: HEAD }, base: { sha: MAIN } }) }))[0].reasonCode, "ALIGNMENT_BASE_DRIFT");
  // The snapshots above stay green. Drift only becomes visible at the write boundary.
  const writes = calls.length;
  for (const stale of [
    undefined,
    alignmentBinding(alignment, FINGERPRINT, publication, run, "1"),
    alignmentBinding(alignment, "a".repeat(64), publication, run, attempt),
    alignmentBinding({ ...alignment, deploymentId: 91 }, FINGERPRINT, publication, run, attempt),
  ]) {
    const [result] = await runAlignment({}, { PUBLISHED_RECEIPTS: JSON.stringify({ ...alignedHandoff, binding: stale }) });
    assert.equal(result.reasonCode, "ALIGNMENT_WRITE_PRECONDITION_FAILED");
    assert.equal(calls.length, writes, "an unconfirmed alignment must stop before the merge request");
  }
  for (const [overrides, env] of [
    [{ getRef: async () => ({ object: { sha: HEAD } }) }],
    [{ getLatestDeployment: async () => ({ ...deployRun, id: deployRun.id + 1 }) }],
    [{ getLatestDeployment: async () => ({ ...deployRun, run_attempt: 2 }) }],
    [{ noActiveDeployments: async () => false }],
    // Only the active Pages job changed. The latest-created run and marker
    // still match even after this completed rerun of an older workflow.
    [{ getPagesWrite: async () => pages(deployRun.id - 1, 91) }],
    [{ getPagesWrite: async () => pages(deployRun.id, 91) }],
    [{ getPagesWrite: async () => null }],
    [{ getReleaseMarker: async () => ({ ok: false, status: 404 }) }],
    [{}, { GITHUB_WORKFLOW_SHA: BASE }],
    [{}, { RADULATOR_WRITE_GROUP: undefined }],
    [{}, { GITHUB_ACTIONS: undefined }],
  ]) {
    const [result] = await runAlignment(overrides, env);
    assert.equal(result.reasonCode, "ALIGNMENT_WRITE_PRECONDITION_FAILED");
    assert.equal(calls.length, writes, "production drift must prevent the merge request");
  }
  // Same head and live deployment. Change an authorization input only
  // while the merger reads the active Pages job, after the first PASS.
  for (const [change, reason] of [
    [{ pr: { ...alignedPr, labels: ["hold"] } }, "CONCURRENT_GATE_STATE_CHANGE"],
    [{ pr: { ...alignedPr, stateEpoch: { eventId: 51 } } }, "CONCURRENT_GATE_STATE_CHANGE"],
    [{ reviews: [] }, "CONCURRENT_GATE_STATE_CHANGE"],
    [{ ci: { ok: false, evidence: [] } }, "CONCURRENT_GATE_STATE_CHANGE"],
    [{ checks: [checkFixture({ conclusion: "failure" })] }, "GATE_CHECK_NOT_SUCCESS"],
    [{ statuses: [statusFixture({ state: "failure" })] }, "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS"],
    [{ rules: [] }, "BASE_UPDATE_NOT_SERVER_ENFORCED"],
  ]) {
    let refreshed = false;
    const [result] = await runAlignment({
      getPagesWrite: async () => { refreshed = true; return pages(); },
      loadGateState: async () => ({
        ...state, pr: alignedPr, reviews: [{ id: 1, body: "primary" }, { id: 2, body: "verification" }],
        ...(refreshed && change),
      }),
      listCheckRuns: async () => (refreshed && change.checks) || [checkFixture()],
      listCommitStatuses: async () => (refreshed && change.statuses) || [statusFixture()],
      getBranchRules: async () => (refreshed && change.rules) || decisionFixture().branchRules,
    });
    assert.equal(refreshed, true);
    assert.equal(result.reasonCode, reason);
    assert.equal(calls.length, writes, "same-head authorization drift must prevent the merge request");
  }
  await assert.rejects(runAlignment({ getCommit: async () => ({ ...receipt, parents: [{ sha: BASE }] }) }), /exact parents/);
  await assert.rejects(runAlignment({ getCommit: async () => ({ ...receipt, tree: { sha: BASE } }) }), /deployed tree/);
  for (const message of [undefined, body, receipt.message.replace("9265 2", "9265 1"), receipt.message + "extra"]) {
    await assert.rejects(runAlignment({ getCommit: async () => ({ ...receipt, message }) }), /publication receipt/);
  }

  const httpError = status => Object.assign(new Error(`HTTP ${status}`), { status });
  const open = { ...landed, state: "open", merged: false, merged_at: null, merged_by: null, merge_commit_sha: null };
  for (const lost of [null, httpError(503), Object.assign(new Error("lost response"), { cause: { code: "ECONNRESET" } })]) {
    let puts = 0, prReads = 0, gitReads = 0;
    const [result] = await runAlignment({
      async merge() {
        puts++;
        if (lost) throw lost;
        return { merged: true, sha: mergeSha };
      },
      async getPr(number) {
        assert.equal(number, alignedPr.number);
        if (++prReads === 1) throw httpError(502);
        return prReads === 2 ? open : landed;
      },
      async getCommit(sha) {
        assert.equal(sha, mergeSha);
        if (++gitReads === 1) throw httpError(404);
        return receipt;
      },
    });
    assert.equal(result.mergeSha, mergeSha);
    assert.deepEqual([puts, prReads, gitReads], [1, 3, 2]);
  }
  for (const method of ["getPr", "getCommit"]) {
    for (const status of [403, 429, 503, 404]) {
      const count = calls.length;
      let reads = 0;
      const transient = status === 503 || status === 404;
      await assert.rejects(runAlignment({
        async [method]() { reads++; throw httpError(status); },
      }), transient ? /Could not confirm/ : /HTTP/);
      assert.equal(reads, transient ? 4 : 1);
      assert.equal(calls.length, count + 1, "exhausted or forbidden reads must never repeat the PUT");
    }
  }
  for (const conflict of [
    { number: 124 }, { head: { ...landed.head, sha: MAIN } }, { base: { ...landed.base, sha: MAIN } },
    { base: { ...landed.base, ref: "main" } }, { head: { ...landed.head, repo: { ...repo, id: 999 } } },
    { merged_by: { ...landed.merged_by, id: 99 } }, { merged_by: { ...landed.merged_by, login: "other" } },
    { merged: false }, { merge_commit_sha: MAIN }, { merged_at: null },
  ]) {
    const count = calls.length;
    let reads = 0;
    await assert.rejects(runAlignment({
      async getPr() { return ++reads === 1 ? { ...landed, ...conflict } : landed; },
    }), /readback verification/);
    assert.equal(reads, 1, "do not poll past contradictory evidence");
    assert.equal(calls.length, count + 1);
  }
  let lostPuts = 0;
  await assert.rejects(runAlignment({
    async merge() { lostPuts++; throw httpError(504); },
    getCommit: async () => ({ ...receipt, sha: MAIN }),
  }), /exact parents/);
  assert.equal(lostPuts, 1);
  for (const status of [401, 403, 405, 409, 429]) {
    await assert.rejects(runAlignment({
      async merge() { throw httpError(status); },
      getPr: async () => assert.fail("a definite refusal cannot be reconciled as success"),
    }), new RegExp(`HTTP ${status}`));
  }
}

{
  const mergeSha = "e".repeat(40);
  const state = {
    pr: prFixture({ baseRef: "main" }),
    requiredCi: ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"],
    ci: { ok: true, evidence: [] },
    files: [{ filename: "README.md", status: "modified", patch: "@@ -1 +1 @@\n-old\n+new" }],
    reviews: [],
    publicKeys: {},
  };
  const deploymentDispatches = [];
  const result = await runAutoMerge({
    env: mergeEnv,
    api: {
      ...productionLaneApi(),
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async merge(_, payload) {
        assert.equal(Object.hasOwn(payload, "commit_message"), false);
        return { merged: true, sha: mergeSha };
      },
      async getMergeability() { return { mergeable: true, mergeable_state: "clean", head: { sha: HEAD } }; },
      async getPr() { return { merged: true, state: "closed", merge_commit_sha: mergeSha }; },
      async dispatchDeployment(payload) {
        deploymentDispatches.push(payload);
        return { accepted: true, eventType: "radulator-auto-merge-deploy" };
      },
    },
    evaluateGateImpl: () => gateFixture(),
    fingerprintImpl: () => "stable",
  });
  assert.deepEqual(deploymentDispatches, [{ ref: mergeSha, prNumber: 123, sourceHeadSha: HEAD }]);
  assert.equal(result[0].deploymentDispatched, true);
}

{
  const state = { pr: prFixture() };
  let loads = 0;
  let merged = false;
  const result = await runAutoMerge({
    env: mergeEnv,
    api: {
      ...productionLaneApi(),
      async loadGateState() { loads += 1; return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async merge() { merged = true; return { merged: true, sha: "e".repeat(40) }; },
      async getPr() { return { merged: true, state: "closed", merge_commit_sha: "e".repeat(40) }; },
    },
    evaluateGateImpl: () => gateFixture(),
    fingerprintImpl: () => loads === 1 ? "before" : "after",
  });
  assert.equal(result[0].reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  assert.equal(merged, false);
}

{
  const state = {
    pr: prFixture(),
    requiredCi: ["Smoke Tests", "Targeted Calculator Tests"],
    ci: { ok: true, evidence: [] },
    files: [{ filename: "README.md", status: "modified", patch: "@@ -1 +1 @@\n-old\n+new" }],
    reviews: [],
    publicKeys: {},
  };
  const updates = [];
  let merged = false;
  const result = await runAutoMerge({
    env: mergeEnv,
    api: {
      ...productionLaneApi(),
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async getMergeability() {
        return { mergeable: true, mergeable_state: "behind", head: { sha: HEAD } };
      },
      async updateBranch(number, payload) {
        updates.push({ number, payload });
        return { accepted: true };
      },
      async merge() { merged = true; return { merged: true, sha: "e".repeat(40) }; },
      async getPr() { return { merged: true, state: "closed", merge_commit_sha: "e".repeat(40) }; },
    },
    evaluateGateImpl: () => gateFixture(),
    fingerprintImpl: () => "stable",
  });
  assert.equal(merged, false, "a behind pull request must not attempt a stale-base merge");
  assert.deepEqual(updates, [{ number: 123, payload: { expected_head_sha: HEAD } }]);
  assert.equal(result[0].reasonCode, "BASE_REFRESH_REQUESTED");
  assert.equal(result[0].baseRefreshRequested, true);
}

{
  const state = {
    pr: prFixture(),
    requiredCi: ["Smoke Tests", "Targeted Calculator Tests"],
    ci: { ok: true, evidence: [] },
    files: [{ filename: "README.md", status: "modified", patch: "@@ -1 +1 @@\n-old\n+new" }],
    reviews: [],
    publicKeys: {},
  };
  const updates = [];
  let mergeabilityReads = 0;
  const mergeRefusal = Object.assign(new Error("strict required checks are expected"), { status: 405 });
  const result = await runAutoMerge({
    env: mergeEnv,
    api: {
      ...productionLaneApi(),
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async getMergeability() {
        mergeabilityReads += 1;
        return {
          mergeable: true,
          mergeable_state: mergeabilityReads === 1 ? "clean" : "behind",
          head: { sha: HEAD },
        };
      },
      async updateBranch(number, payload) {
        updates.push({ number, payload });
        return { accepted: true };
      },
      async merge() { throw mergeRefusal; },
      async getPr() { throw new Error("merge readback must not run after a refused merge"); },
    },
    evaluateGateImpl: () => gateFixture(),
    fingerprintImpl: () => "stable",
  });
  assert.equal(mergeabilityReads, 2, "a protected merge refusal must re-read authoritative mergeability");
  assert.deepEqual(updates, [{ number: 123, payload: { expected_head_sha: HEAD } }]);
  assert.equal(result[0].reasonCode, "BASE_REFRESH_REQUESTED");
  assert.equal(result[0].mergeRefusalRecovered, true);
}

console.log("automatic merge runtime orchestration tests passed");
