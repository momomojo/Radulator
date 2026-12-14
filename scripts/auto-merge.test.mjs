#!/usr/bin/env node
import assert from "node:assert/strict";

import {
  evaluateAutoMerge,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  readGateChecks,
  runAutoMerge,
} from "./auto-merge.mjs";
import { closeRecovery, relevantLabelsDigest, REQUIRED_CONTEXT } from "./independent-review-gate.mjs";

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const FINGERPRINT = "c".repeat(64);
const ACTIONS_APP_ID = 15368;
const ACTIONS_BOT_ID = 41898282;
const ENFORCEMENT_CONTEXT = "Radulator Clinical Release Authorization";
const MAIN = "d".repeat(40);
const DEPLOY_WORKFLOW_ID = 7001;

function prFixture(overrides = {}) {
  return {
    number: 123,
    title: "Reviewed change",
    body: "",
    repositoryId: 1027532341,
    repositoryFullName: "momomojo/Radulator",
    headRepoFullName: "momomojo/Radulator",
    headRef: "codex/change",
    labelsDigest: relevantLabelsDigest(["ready-for-gate"]).sha256,
    state: "open",
    draft: false,
    merged: false,
    headSha: HEAD,
    baseSha: BASE,
    baseRef: "develop",
    ...overrides,
  };
}

function currentPr(pr, overrides = {}) {
  const repo = { id: pr.repositoryId, full_name: pr.repositoryFullName };
  return {
    number: pr.number, state: pr.state, draft: pr.draft, title: pr.title, body: pr.body, labels: [{ name: "ready-for-gate" }],
    mergeable: true, mergeable_state: "clean", head: { ref: pr.headRef, sha: pr.headSha, repo },
    base: { ref: pr.baseRef, sha: pr.baseSha, repo },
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
  return {
    id: 5001,
    name: REQUIRED_CONTEXT,
    head_sha: HEAD,
    app: { id: ACTIONS_APP_ID, slug: "github-actions" },
    status: "completed",
    conclusion: "success",
    completed_at: "2026-08-23T20:10:00Z",
    external_id: `radulator-clinical-gate/v1/${FINGERPRINT}`,
    html_url: "https://github.com/momomojo/Radulator/runs/5001",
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

function productionLaneFixture(overrides = {}) {
  return {
    pr: prFixture(),
    mainRef: { object: { sha: MAIN } },
    developRef: { object: { sha: BASE } },
    comparison: {
      status: "ahead",
      ahead_by: 4,
      behind_by: 0,
      merge_base_commit: { sha: BASE },
    },
    deployWorkflow: {
      id: DEPLOY_WORKFLOW_ID,
      path: ".github/workflows/deploy.yml",
      state: "active",
    },
    deployRun: {
      id: 8001,
      workflow_id: DEPLOY_WORKFLOW_ID,
      path: ".github/workflows/deploy.yml",
      event: "push",
      head_branch: "main",
      head_sha: MAIN,
      status: "completed",
      conclusion: "success",
    },
    deployJobs: [{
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
  // A protected develop commit can contain exactly the deployed bytes without
  // being an ancestor of main, for example after backporting a production fix.
  const lane = productionLaneFixture();
  const comparison = { status: "diverged", behind_by: 1, ahead_by: 1 };
  const tree = "d".repeat(40);
  const commitReads = [];
  const api = {
    async getRef(branch) {
      return { ref: "refs/heads/" + branch, object: { type: "commit", sha: branch === "main" ? MAIN : BASE } };
    },
    async compare() { return comparison; },
    async getCommit(sha) {
      commitReads.push(sha);
      return { sha, tree: { sha: tree } };
    },
    async getDeployWorkflow() { return lane.deployWorkflow; },
    async listDeployRuns() { return [lane.deployRun]; },
    async getReleaseMarker() { return lane.marker; },
    async getRunJobs() { return lane.deployJobs; },
  };
  const sameTree = await loadProductionSingleFlightEvidence(api, lane.pr);
  const remediation = await loadProductionSingleFlightEvidence({
    ...api,
    async getCommit() { assert.fail("remediation does not depend on tree equality"); },
  }, prFixture({ labels: ["ready-for-gate", "release-remediation"] }));
  assert.equal(evaluateProductionSingleFlight(remediation).reasonCode, "PRODUCTION_REMEDIATION_LANE_OPEN");
  assert.equal(evaluateProductionSingleFlight({ ...remediation, marker: null }).reasonCode, "CURRENT_MAIN_MARKER_MISMATCH");
  const result = overrides => evaluateProductionSingleFlight({ ...sameTree, ...overrides }).reasonCode;
  assert.equal(result({}), "PRODUCTION_LANE_OPEN");
  assert.deepEqual(commitReads.sort(), [MAIN, BASE].sort());
  assert.equal(result({ comparison: { ...comparison, status: "behind" } }), "PRODUCTION_LANE_OPEN");
  for (const invalid of [
    { developCommit: null },
    { developCommit: { sha: BASE, tree: { sha: "9".repeat(40) } } },
    { mainCommit: { sha: BASE, tree: { sha: tree } } },
    { mainCommit: { sha: MAIN }, developCommit: { sha: BASE } },
    { comparison: null },
    { mainRef: { ...sameTree.mainRef, ref: "refs/heads/other" } },
  ]) assert.equal(result(invalid), "UNRELEASED_DEVELOP_HEAD");
  // A later main-only hotfix cannot reuse an earlier tree match, even after
  // its own deployment succeeds. A genuinely empty merge then needs remediation.
  const hotfix = "7".repeat(40);
  assert.equal(result({
    mainRef: { ref: "refs/heads/main", object: { type: "commit", sha: hotfix } },
    mainCommit: { sha: hotfix, tree: { sha: "e".repeat(40) } },
    deployRun: { ...lane.deployRun, head_sha: hotfix },
    marker: { ...lane.marker, data: { ...lane.marker.data, sha: hotfix } },
  }), "UNRELEASED_DEVELOP_HEAD");
  assert.equal(result({ deployJobs: [] }), "CURRENT_MAIN_DEPLOYMENT_NOT_AUTHORIZED");
  assert.equal(result({ marker: null }), "CURRENT_MAIN_MARKER_MISMATCH");
  assert.equal(result({ deployRun: null }), "CURRENT_MAIN_DEPLOYMENT_MISSING");
  assert.equal(result({ pr: prFixture({ baseSha: MAIN }) }), "DEVELOP_BASE_DRIFT");

  const open = evaluateProductionSingleFlight(productionLaneFixture());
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
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    comparison: {
      status: "behind",
      ahead_by: 0,
      behind_by: 1,
      merge_base_commit: { sha: "f".repeat(40) },
    },
  })).reasonCode, "UNRELEASED_DEVELOP_HEAD");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    pr: prFixture({ labels: ["ready-for-gate", "release-remediation"] }),
    comparison: {
      status: "behind",
      ahead_by: 0,
      behind_by: 1,
      merge_base_commit: { sha: "f".repeat(40) },
    },
  })).reasonCode, "PRODUCTION_REMEDIATION_LANE_OPEN");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    deployRun: {
      ...productionLaneFixture().deployRun,
      status: "in_progress",
      conclusion: null,
    },
  })).reasonCode, "CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    deployJobs: [{ steps: [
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
  checkRuns: [checkFixture({ external_id: "wrong" })],
})).reasonCode, "GATE_CHECK_FINGERPRINT_MISMATCH");

{
  const read = (count, checks = [checkFixture()]) => readGateChecks(null, "momomojo", "Radulator", HEAD, async (_, path) => {
    if (path.endsWith("/check-suites?per_page=1")) return { total_count: count, check_suites: [{ head_sha: HEAD }] };
    assert.ok(path.includes("filter=all&check_name=" + encodeURIComponent(REQUIRED_CONTEXT)));
    return { total_count: checks.length, check_runs: checks };
  });
  assert.deepEqual(await read(1000), [checkFixture()]);
  for (const invalid of [null, 0, 1001]) await assert.rejects(read(invalid), /inventory/);
  await assert.rejects(read(2, [checkFixture(), checkFixture()]), /inventory/);
  await assert.rejects(read(2, [checkFixture({ head_sha: MAIN })]), /inventory/);
}

{
  const olderSuccess = checkFixture({ id: 5000, completed_at: "2026-08-23T20:09:00Z" });
  const newerFailure = checkFixture({ id: 5002, conclusion: "failure", completed_at: "2026-08-23T20:11:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [olderSuccess, newerFailure] })).reasonCode, "GATE_CHECK_NOT_SUCCESS");
  const newestSuccess = checkFixture({ id: 5003, completed_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [newerFailure, newestSuccess] })).ok, true);
  for (const id of [4999, 5004]) {
    const unfinished = checkFixture({ id, status: "in_progress", conclusion: null, completed_at: null });
    assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [unfinished, checkFixture()] })).ok, false);
  }
}

{
  const olderSuccess = statusFixture({ id: 6000, created_at: "2026-08-23T20:09:00Z" });
  const newerPending = statusFixture({ id: 6002, state: "pending", created_at: "2026-08-23T20:11:00Z" });
  assert.equal(
    evaluateAutoMerge(decisionFixture({ commitStatuses: [olderSuccess, newerPending] })).reasonCode,
    "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS",
  );
  const newestSuccess = statusFixture({ id: 6003, created_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ commitStatuses: [newerPending, newestSuccess] })).ok, true);
}

{
  let snapshots = 0;
  const [waiting] = await runAutoMerge({
    api: {
      findPullNumbers: async () => [123],
      loadGateState: async () => { snapshots++; return { pr: prFixture() }; },
    },
    evaluateGateImpl: () => gateFixture({ eligible: false, conclusion: "neutral", reasonCode: "MISSING_JUDGE_ROLE" }),
  });
  assert.equal(waiting.reasonCode, "LIVE_GATE_NOT_PASSING");
  assert.equal(snapshots, 1);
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
    async findPullNumbers() { return [123]; },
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
    async getMergeability() { return currentPr(state.pr); },
    async getPr() { return { merged: true, state: "closed", merge_commit_sha: "e".repeat(40) }; },
  };
  const evaluateGateImpl = () => gateFixture();
  const fingerprintImpl = () => "stable";
  const dry = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "false" },
    api,
    evaluateGateImpl,
    fingerprintImpl,
  });
  assert.equal(dry[0].dryRun, true);
  assert.equal(calls.length, 0);

  const live = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api,
    evaluateGateImpl,
    fingerprintImpl,
  });
  assert.equal(live[0].merged, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.sha, HEAD);
  assert.ok(statusHeadShas.length >= 3);
  assert.ok(statusHeadShas.every((headSha) => headSha === HEAD), "every status query must be scoped to the exact current head");

  const tree = "f".repeat(40);
  const mergeSha = "e".repeat(40);
  const repo = { id: 1027532341, full_name: "momomojo/Radulator" };
  const alignedPr = {
    ...state.pr, headRef: `release/align-develop-${MAIN}`, repositoryId: repo.id, repositoryFullName: repo.full_name,
    labelsDigest: relevantLabelsDigest(["ready-for-gate"]).sha256, title: "Align develop", body: "",
  };
  const latest = currentPr(alignedPr);
  for (const changed of [
    { draft: true }, { body: "New scope" }, { labels: [{ name: "gate-hold" }] },
    { base: { ref: "main", sha: BASE, repo } },
  ]) {
    const [result] = await runAutoMerge({
      env: { RADULATOR_AUTO_MERGE_ENABLED: "true" }, evaluateGateImpl, fingerprintImpl,
      api: { ...api, getMergeability: async () => currentPr(state.pr, changed) },
    });
    assert.equal(result.reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  }
  assert.equal(calls.length, 1, "late changes must prevent ordinary merges too");
  const deployRun = { ...productionLaneFixture().deployRun, run_attempt: 1 };
  const receipt = { sha: mergeSha, tree: { sha: tree }, parents: [{ sha: BASE }, { sha: HEAD }] };
  const alignment = { repository: repo.full_name, pr: alignedPr.number, head: HEAD, main: MAIN, tree,
    deploymentRun: deployRun.id, deploymentAttempt: 1 };
  const owner = {
    GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: repo.full_name,
    GITHUB_ACTOR_ID: "35302851", GITHUB_TRIGGERING_ACTOR: "momomojo", GITHUB_RUN_ATTEMPT: "1", PR_NUMBER: "123",
    RADULATOR_ALIGNMENT_GUARD: HEAD + ":11:1796083200000:22:1796083200000",
  };
  const guard = id => ({
    id: Number(id), updated_at: new Date(1796083200000).toISOString(), source_type: "Repository", source: repo.full_name,
    target: "branch", enforcement: "active", bypass_actors: [], current_user_can_bypass: "never",
    conditions: { ref_name: { include: [id === "11" ? "refs/heads/main" : "refs/heads/develop"], exclude: [] } },
    rules: id === "11" ? [{ type: "update" }, { type: "deletion" }] : [
      { type: "pull_request" }, { type: "non_fast_forward" }, { type: "deletion" },
      ...decisionFixture().branchRules,
    ],
  });
  const runAlignment = (overrides = {}, environment = {}) => runAutoMerge({
    env: { ...owner, RADULATOR_AUTO_MERGE_ENABLED: "true", ...environment }, fingerprintImpl,
    evaluateGateImpl: () => gateFixture({ risk: { alignment } }),
    api: {
      ...api, loadGateState: async () => ({ ...state, pr: alignedPr }),
      getRef: async name => ({ ref: "refs/heads/" + name, object: { type: "commit", sha: name === "main" ? MAIN : BASE } }),
      getLatestDeployment: async () => deployRun,
      getReleaseMarker: async name => {
        assert.equal(name, "deployment");
        return { ok: true, status: 200, data: { schema: "radulator-pages/v1", sha: MAIN, runId: deployRun.id, attempt: 1 } };
      },
      getRuleset: async id => guard(id),
      noActiveDeployments: async () => true,
      getMergeability: async () => latest,
      getCommit: async () => receipt, ...overrides,
    },
  });
  const [aligned] = await runAlignment();
  assert.equal(aligned.merged, true);
  assert.equal(aligned.deploymentDispatched, false);
  assert.equal(calls.at(-1).payload.merge_method, "merge");
  const priorMerges = calls.length;
  const pending = [];
  const withdraw = pr => closeRecovery({ ...owner, GITHUB_RUN_ID: "88" }, async () => pr,
    async (head, payload) => pending.push([head, payload.state]));
  await withdraw({ ...latest, merged: true });
  assert.equal(pending.length, 0);
  await withdraw(latest);
  await withdraw({ ...latest, head: { sha: MAIN } });
  assert.deepEqual(pending, [[HEAD, "pending"], [HEAD, "pending"]]);
  for (const drift of [
    { GITHUB_EVENT_NAME: "issue_comment" }, { GITHUB_REF: "refs/heads/develop" }, { GITHUB_ACTOR_ID: "1" },
    { GITHUB_TRIGGERING_ACTOR: "other" }, { PR_NUMBER: "456" }, { GITHUB_RUN_ATTEMPT: "2" },
    { RADULATOR_ALIGNMENT_GUARD: "" }, { RADULATOR_ALIGNMENT_GUARD: owner.RADULATOR_ALIGNMENT_GUARD.replace(HEAD, BASE) },
  ]) assert.equal((await runAlignment({}, drift))[0].reasonCode, "ALIGNMENT_NOT_GUARDED");
  for (const change of [
    { updated_at: new Date(1796083200001).toISOString() }, { enforcement: "disabled" }, { bypass_actors: [{}] },
    { current_user_can_bypass: "always" }, { source: "fork/Radulator" }, { conditions: {} },
  ]) assert.equal((await runAlignment({ getRuleset: async id => ({ ...guard(id), ...change }) }))[0].reasonCode,
    "ALIGNMENT_NOT_GUARDED");
  // The ordinary effective rules still report strict checks. They cannot
  // substitute for the exact no-bypass rule the owner pinned for develop.
  for (const missing of ["update", "deletion", "non_fast_forward", "pull_request", "required_status_checks"]) {
    const [result] = await runAlignment({ getRuleset: async id => {
      const rule = guard(id);
      rule.rules = rule.rules.filter(row => row.type !== missing);
      return rule;
    } });
    assert.equal(result.reasonCode, "ALIGNMENT_NOT_GUARDED");
  }
  for (const mutate of [
    rule => { delete rule.current_user_can_bypass; },
    rule => { rule.current_user_can_bypass = "pull_requests_only"; },
    rule => { rule.bypass_actors = [{ actor_type: "Integration", actor_id: ACTIONS_APP_ID }]; },
    (_, params) => { params.strict_required_status_checks_policy = false; },
    (_, params) => { delete params.strict_required_status_checks_policy; },
    (_, params) => { params.required_status_checks = []; },
    (_, params) => { params.required_status_checks[0].context = "Smoke Tests"; },
    (_, params) => { params.required_status_checks[0].integration_id = 123; },
    (_, params) => { delete params.required_status_checks[0].integration_id; },
  ]) {
    const [result] = await runAlignment({ getRuleset: async id => {
      const rule = guard(id);
      if (id === "22") mutate(rule, rule.rules.at(-1).parameters);
      return rule;
    } });
    assert.equal(result.reasonCode, "ALIGNMENT_NOT_GUARDED");
    assert.equal(calls.length, priorMerges, "no merge request without pinned strict protection");
  }
  let protectedWrites = 0;
  await assert.rejects(runAlignment({ merge: async () => {
    // Simulate GitHub's strict check during the actual write, after all GETs.
    throw Object.assign(new Error("Branch is no longer up to date"), { status: 405 });
  }, updateBranch: async () => { protectedWrites++; } }), /up to date/);
  assert.equal(protectedWrites, 0, "alignment must never refresh or retry a refused protected merge");
  for (const change of ["new check", "status revoked"]) {
    let reads = 0;
    let revoked = false;
    const [result] = await runAlignment({
      async listCheckRuns() {
        const checks = [checkFixture()];
        if (++reads === 2) {
          await Promise.resolve();
          if (change === "new check") checks.push(checkFixture({ id: 5002, status: "queued", completed_at: null }));
          else revoked = true;
        }
        return checks;
      },
      async listCommitStatuses() { return [statusFixture({ state: revoked ? "failure" : "success" })]; },
    });
    assert.equal(result.ok, false, change);
  }
  for (const change of [
    { mergeable_state: "behind" }, { base: { ...latest.base, sha: MAIN } }, { base: { ...latest.base, ref: "main" } },
    { draft: true }, { state: "closed" }, { body: "Changed scope" }, { head: { ...latest.head, ref: "unrelated" } },
    { head: { ...latest.head, repo: { ...repo, id: 200 } } }, { labels: [] },
    { labels: [...latest.labels, { name: "gate-hold" }] },
  ]) {
    const [result] = await runAlignment({ getMergeability: async () => ({ ...latest, ...change }) });
    assert.equal(result.reasonCode, "ALIGNMENT_BASE_DRIFT", JSON.stringify(change));
  }
  for (const drift of [
    { getRef: async () => ({ object: { sha: HEAD } }) },
    { getLatestDeployment: async () => ({ ...deployRun, run_attempt: 2 }) },
    { getReleaseMarker: async () => null },
    { getReleaseMarker: async () => ({ ok: true, status: 200, data: {
      schema: "radulator-pages/v1", sha: MAIN, runId: deployRun.id - 1, attempt: 2,
    } }) },
    { noActiveDeployments: async () => false },
  ]) assert.equal((await runAlignment(drift))[0].reasonCode, "ALIGNMENT_BASE_DRIFT");
  assert.equal(calls.length, priorMerges, "a late hold or stale production proof must stop before merge");
  await assert.rejects(runAlignment({ getCommit: async () => ({ ...receipt, parents: [{ sha: BASE }] }) }), /exact parents/);
  await assert.rejects(runAlignment({ getCommit: async () => ({ ...receipt, tree: { sha: BASE } }) }), /deployed tree/);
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
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...productionLaneApi(),
      async findPullNumbers() { return [123]; },
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async merge() { return { merged: true, sha: mergeSha }; },
      async getMergeability() { return currentPr(state.pr); },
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
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...productionLaneApi(),
      async findPullNumbers() { return [123]; },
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
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...productionLaneApi(),
      async findPullNumbers() { return [123]; },
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async getMergeability() {
        return currentPr(state.pr, { mergeable_state: "behind" });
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
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...productionLaneApi(),
      async findPullNumbers() { return [123]; },
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async getMergeability() {
        mergeabilityReads += 1;
        return currentPr(state.pr, { mergeable_state: mergeabilityReads === 1 ? "clean" : "behind" });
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
