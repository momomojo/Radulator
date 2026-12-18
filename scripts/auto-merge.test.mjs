#!/usr/bin/env node
import assert from "node:assert/strict";

import {
  evaluateAutoMerge,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  runAutoMerge,
} from "./auto-merge.mjs";
import { checkCompletionPayload, createPendingCheck, listHeadChecks, REQUIRED_CONTEXT, runGateForPullRequest } from "./independent-review-gate.mjs";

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
  const open = evaluateProductionSingleFlight(productionLaneFixture());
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

// A successful publication can become stale immediately after the write.
// Both attempts to revoke that PASS are lost, leaving its success status
// visible. Feed the replacement check to the real merge decision.
for (const replacement of [5000, 5002]) {
  const pr = prFixture({ baseRef: "main" });
  const checks = [];
  const statuses = [];
  const ids = [5001, replacement];
  let reads = 0;
  const outcome = await runGateForPullRequest({
    prNumber: pr.number, initial: pr, runId: 54, runUrl: "https://github.com/test/run/54",
    evaluateGateImpl: () => gateFixture(), fingerprintImpl: state => state.epoch,
    api: {
      loadState: async () => ({ pr, epoch: ++reads < 3 ? "stable" : "changed" }),
      createCheck: async () => ({ id: ids.shift(), head_sha: HEAD }),
      async completeAndVerify({ id }, result) {
        if (id === 5001 && !result.eligible) throw new Error("original check revocation failed");
        const check = checkFixture({ ...checkCompletionPayload(result), id,
          html_url: `https://github.com/momomojo/Radulator/runs/${id}` });
        checks.push(check);
        return check;
      },
      async publishStatus(_head, payload) {
        if (payload.state === "failure") throw new Error("status revocation failed");
        const receipt = statusFixture({ ...payload, id: 6000 + statuses.length });
        statuses.unshift(receipt);
        return receipt;
      },
    },
  });
  assert.equal(outcome.result.eligible, false);
  assert.deepEqual(checks.map(check => check.conclusion), ["success", "failure"]);
  assert.equal(statuses[0].state, "success");
  const decide = checkRuns => evaluateAutoMerge(decisionFixture({ pr, checkRuns, commitStatuses: statuses }));
  assert.equal(decide([checks[0]]).ok, true, "the stale PASS alone would have allowed merging");
  for (const rows of [checks, [...checks].reverse()]) {
    assert.equal(decide(rows).ok, false, "a simultaneous blocker must prevent a merge for either ID ordering");
  }
}

{
  const pass = checkFixture();
  const uncertain = [
    { completed_at: "2026-08-23T20:10:00.000Z", conclusion: "neutral" },
    { completed_at: null, status: "in_progress", conclusion: null },
    { completed_at: "not-a-time" }, { completed_at: "2026-02-30T20:10:00Z" },
    { id: pass.id, completed_at: "2026-08-23T20:09:59Z" },
  ];
  for (const override of uncertain) {
    const row = checkFixture({ id: 5000, ...override });
    for (const checkRuns of [[pass, row], [row, pass]]) {
      assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns })).reasonCode, "GATE_CHECK_ORDER_UNRESOLVED");
    }
  }
  const olderSuccess = checkFixture({ id: 5000, completed_at: "2026-08-23T20:09:00Z" });
  const newerFailure = checkFixture({ id: 5002, conclusion: "failure", completed_at: "2026-08-23T20:11:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [olderSuccess, newerFailure] })).reasonCode, "GATE_CHECK_NOT_SUCCESS");
  const newestSuccess = checkFixture({ id: 5003, completed_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns: [newerFailure, newestSuccess] })).ok, true);
  const sameTimeFailure = checkFixture({ id: 5004, conclusion: "failure", completed_at: olderSuccess.completed_at });
  for (const checkRuns of [[olderSuccess, sameTimeFailure, pass], [pass, olderSuccess, sameTimeFailure]]) {
    assert.equal(evaluateAutoMerge(decisionFixture({ checkRuns })).ok, true, "a strictly later receipt resolves an old tie");
  }
}

{
  const olderSuccess = statusFixture({ id: 6000, created_at: "2026-08-23T20:09:00Z" });
  const newerPending = statusFixture({ id: 6002, state: "pending", created_at: "2026-08-23T20:11:00Z" });
  assert.equal(
    evaluateAutoMerge(decisionFixture({ commitStatuses: [newerPending, olderSuccess] })).reasonCode,
    "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS",
  );
  const newestSuccess = statusFixture({ id: 6003, created_at: "2026-08-23T20:12:00Z" });
  assert.equal(evaluateAutoMerge(decisionFixture({ commitStatuses: [newestSuccess, newerPending] })).ok, true);

  // GitHub returns the newest status first, including ties within a second.
  const current = statusFixture();
  const previous = statusFixture({ id: 6002 });
  const decide = (...commitStatuses) => evaluateAutoMerge(decisionFixture({ commitStatuses }));
  assert.equal(decide({ ...current, state: "failure" }, previous).reasonCode, "GATE_AUTHORIZATION_STATUS_NOT_SUCCESS");
  assert.equal(decide(current, { ...previous, state: "failure" }).ok, true);
  const variant = { ...current, context: ENFORCEMENT_CONTEXT.toLowerCase() };
  assert.equal(decide(variant, previous).reasonCode, "GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH");
  assert.equal(decide({ ...variant, state: "pending" }, previous).ok, false);
  assert.equal(decide(current, newestSuccess).ok, false, "timestamps contradict newest-first order");
  assert.equal(decide(current, variant).ok, false, "duplicate IDs across case variants are ambiguous");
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
    async getMergeability() { return { mergeable: true, mergeable_state: "clean", head: { sha: HEAD } }; },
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

  // A rejected gate cannot authorize a merge. Avoid a per-suite scan for
  // every held PR when a repository-wide event wakes the controller.
  const [held] = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: { ...api, async listCheckRuns() { assert.fail("must not scan history for an ineligible PR"); } },
    evaluateGateImpl: () => gateFixture({ eligible: false, reasonCode: "MISSING_JUDGE_ROLE" }),
    fingerprintImpl,
  });
  assert.equal(held.reasonCode, "LIVE_GATE_NOT_PASSING");
  assert.equal(calls.length, 0);

  let mergeabilityRead = false;
  let checkReads = 0;
  const changed = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...api,
      async getMergeability() {
        mergeabilityRead = true;
        return api.getMergeability();
      },
      async listCheckRuns() {
        const pass = checkFixture();
        checkReads++;
        if (!mergeabilityRead) return [pass];
        return [pass, checkFixture({ id: 5000, conclusion: "failure" })];
      },
    },
    evaluateGateImpl,
    fingerprintImpl,
  });
  assert.equal(checkReads, 2);
  assert.equal(changed[0].reasonCode, "GATE_CHECK_ORDER_UNRESOLVED");
  assert.equal(calls.length, 0, "a blocker first seen at the final read prevents the merge");

  const repo = "momomojo/Radulator";
  const pass = checkFixture({ started_at: "2026-08-23T20:09:50Z" });
  const orphan = await createPendingCheck("", "momomojo", "Radulator", HEAD, 123, 71, 1, async (_token, _path, options) => ({
    ...JSON.parse(options.body), id: 4900, app: pass.app, started_at: "2026-08-23T20:08:30Z",
    html_url: `https://github.com/${repo}/runs/4900`, url: `https://api.github.com/repos/${repo}/check-runs/4900`,
    conclusion: null, completed_at: null,
  }));
  const cancelled = {
    id: 71, run_attempt: 1, repository: { full_name: repo }, path: ".github/workflows/independent-review-gate.yml",
    run_started_at: "2026-08-23T20:08:00Z", updated_at: "2026-08-23T20:09:00Z",
    status: "completed", conclusion: "cancelled",
  };
  // The workflow's terminal state cannot attest to the exact check that it
  // published. Even a matching run ID and attempt leave the pending check live.
  const rerun = async (checks, attempt = cancelled) => {
    const [decision] = await runAutoMerge({
      env: { GITHUB_REPOSITORY: repo, RADULATOR_AUTO_MERGE_ENABLED: "true" },
      api: { ...api, async getGateRunAttempt() { return attempt; }, listCheckRuns: checks },
      evaluateGateImpl, fingerprintImpl,
    });
    return decision;
  };
  for (const proof of [
    {}, { check_id: 4901 }, { pr_number: 999 }, { target_head: BASE },
    { run_attempt: 2, conclusion: "success" }, { updated_at: pass.started_at },
  ]) {
    const result = await rerun(async () => [pass, orphan], { ...cancelled, ...proof });
    assert.equal(result.reasonCode, "GATE_CHECK_ORDER_UNRESOLVED",
      "a terminal workflow attempt cannot clear an unresolved check");
  }
  for (const pending of [
    orphan, { ...orphan, external_id: "radulator-clinical-gate/v1/pending/71/123" },
    { ...orphan, status: "queued" }, { ...orphan, completed_at: pass.completed_at },
  ]) {
    let read = 0;
    const result = await rerun(async () => ++read === 1 ? [pass] : [pending, pass]);
    assert.equal(result.reasonCode, "GATE_CHECK_ORDER_UNRESOLVED", "a pending check at the final read blocks merge");
  }
  assert.equal(calls.length, 0);

  // The ref response may be internally consistent while omitting an old
  // suite that contains a pending gate. Exercise both real preflight reads.
  const suiteCheck = { ...pass, check_suite: { id: 1 },
    url: `https://api.github.com/repos/${repo}/check-runs/${pass.id}` };
  const coverage = (suiteTotals, bySuite = []) => {
    let read = 0;
    return () => {
      const total = suiteTotals[read++];
      return listHeadChecks("test", "momomojo", "Radulator", HEAD, async (_auth, path) => {
        const { pathname, searchParams } = new URL(path, "https://api.github.com");
        if (pathname.includes("/check-suites/")) {
          assert.equal(searchParams.get("filter"), "all");
          assert.equal(searchParams.get("check_name"), REQUIRED_CONTEXT);
          const scoped = pathname.endsWith("/1/check-runs") ? bySuite[read - 1] ?? [suiteCheck] : [];
          return { total_count: scoped.length, check_runs: scoped };
        }
        if (pathname.endsWith("/check-runs")) return { total_count: 1, check_runs: [suiteCheck] };
        assert.equal(pathname, `/repos/momomojo/Radulator/commits/${HEAD}/check-suites`);
        const offset = (Number(searchParams.get("page")) - 1) * 100;
        const suites = Array.from({ length: Math.min(100, total - offset) }, (_, i) => ({
          id: offset + i + 1, head_sha: HEAD, latest_check_runs_count: offset + i === 0 ? 1 : 0,
        }));
        return { total_count: total, check_suites: suites };
      });
    };
  };
  for (const counts of [[1001], [1, 1001], [1, 1000]]) {
    await assert.rejects(rerun(coverage(counts)), /suite coverage/);
    assert.equal(calls.length, 0);
  }
  for (const rows of [
    [suiteCheck, { ...orphan, check_suite: { id: 1 } }], [], [suiteCheck, suiteCheck],
    [{ ...suiteCheck, id: 99 }], [{ ...suiteCheck, check_suite: { id: 2 } }],
    [{ ...suiteCheck, head_sha: BASE }], [{ ...suiteCheck, conclusion: "failure" }],
    [{ ...suiteCheck, url: `https://api.github.com/repos/${repo}/check-runs/5002` }],
    [{ ...suiteCheck, html_url: `https://github.com/${repo}/runs/5002` }],
    [{ ...suiteCheck, status: "in_progress", conclusion: null, completed_at: null }],
  ]) {
    for (const bySuite of [[rows], [[suiteCheck], rows]]) {
      await assert.rejects(rerun(coverage([1, 1], bySuite)), /gate history/i);
      assert.equal(calls.length, 0);
    }
  }
  assert.equal((await rerun(coverage([999, 999]))).merged, true);
  assert.equal(calls.length, 1);
  calls.length = 0;

  // Here the check itself is terminal on the same head. A newer, separately
  // authorized publication can succeed in either list order after a rerun.
  const terminal = { ...orphan, status: "completed", conclusion: "cancelled", completed_at: "2026-08-23T20:09:00Z" };
  for (const conclusion of [undefined, null, "", "pending", "SUCCESS", "unknown"]) {
    for (const failAt of [1, 2]) {
      let read = 0;
      const malformed = { ...terminal, conclusion };
      const result = await rerun(async () => ++read === failAt ? [malformed, pass] : [pass, terminal]);
      assert.equal(result.reasonCode, "GATE_CHECK_ORDER_UNRESOLVED");
      assert.equal(calls.length, 0, "a newer PASS cannot hide a malformed terminal gate");
    }
  }
  let reads = 0;
  const recovered = await rerun(async () => ++reads === 1 ? [pass, terminal] : [terminal, pass]);
  assert.equal(recovered.merged, true);
  assert.equal(reads, 2);
  assert.equal(calls.length, 1);
  calls.length = 0;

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
