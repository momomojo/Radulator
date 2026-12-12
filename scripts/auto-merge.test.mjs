#!/usr/bin/env node
import assert from "node:assert/strict";

import {
  evaluateAutoMerge,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  runAutoMerge,
} from "./auto-merge.mjs";
import { checkCompletionPayload, REQUIRED_CONTEXT } from "./independent-review-gate.mjs";
import { probeMainDeployment, productionLaneApi } from "./auto-merge-production-lane.mjs";
import { AUTO_DEPLOY_EVENT, deploymentSourceRef, ROLLBACK_DEPLOY_EVENT } from "./deployment-run-identity.mjs";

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
const pages = (run = 8001, id = 90, job = 71) => ({
  deployment: { id, environment: "github-pages", creator, task: "deploy", sha: MAIN, ref: "main" },
  status: { creator, environment: "github-pages", state: "success", environment_url: "https://radulator.com/",
    deployment_url: `https://api.github.com/repos/${prFixture().repositoryFullName}/deployments/${id}`,
    log_url: `https://github.com/${prFixture().repositoryFullName}/actions/runs/${run}/job/${job}` },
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
  return productionLaneFixture({
    pr,
    comparison: { status: "behind", ahead_by: 0, total_commits: 0, behind_by: 1, commits: [],
      base_commit: { sha: BASE }, merge_base_commit: { sha: MAIN } },
  });
}

function productionLaneStub() {
  return {
    async loadProductionSingleFlightEvidence() {
      return productionLaneFixture();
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
  const tree = { sha: "c".repeat(40) };
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    comparison: { status: "diverged", ahead_by: 1, total_commits: 1, behind_by: 2, commits: [{ sha: MAIN }],
      base_commit: { sha: BASE, commit: { tree } }, merge_base_commit: { sha: HEAD, commit: { tree } } },
  })).reasonCode, "UNRELEASED_DEVELOP_HEAD", "matching trees do not prove develop is contained in main");
  assert.equal(evaluateProductionSingleFlight(productionLaneFixture({
    developRef: { object: { sha: MAIN } },
    pr: prFixture({ baseSha: MAIN }),
    comparison: { status: "identical", ahead_by: 0, total_commits: 0, behind_by: 0,
      base_commit: { sha: MAIN }, merge_base_commit: { sha: MAIN } },
  })).reasonCode, "PRODUCTION_LANE_OPEN");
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

// The read-only rehearsal uses the same live Pages evidence as the merger.
{
  const fixture = productionLaneFixture();
  const repo = fixture.pr.repositoryFullName;
  const root = `/repos/${repo}`;
  const activeStatuses = new Set();
  const api = productionLaneApi("momomojo", "Radulator", async path => {
    if (path === `${root}/git/ref/heads/main`) return fixture.mainRef;
    if (path === `${root}/actions/workflows/deploy.yml`) return fixture.deployWorkflow;
    if (path === `${root}/deployments?environment=github-pages&per_page=1`) return [fixture.pages.deployment];
    if (path === `${root}/deployments/90/statuses?per_page=1`) return [fixture.pages.status];
    if (path === `${root}/actions/workflows/deploy.yml/runs?per_page=10`) return { total_count: 1, workflow_runs: [fixture.latestDeploy] };
    const url = new URL(path, "https://api.github.com");
    assert.equal(url.pathname, `${root}/actions/workflows/deploy.yml/runs`);
    assert.equal(url.searchParams.get("per_page"), "1");
    activeStatuses.add(url.searchParams.get("status"));
    return { total_count: 0, workflow_runs: [] };
  }, async (path, key) => {
    if (key === "workflow_runs") {
      assert.equal(path, `${root}/actions/workflows/deploy.yml/runs?head_sha=${MAIN}`);
      return [fixture.deployRun];
    }
    assert.equal(path, `${root}/actions/runs/8001/attempts/1/jobs`);
    assert.equal(key, "jobs");
    return fixture.deployJobs;
  }, async (url, options) => {
    assert.equal(url.origin, "https://radulator.com");
    assert.equal(url.pathname, `/releases/${MAIN}.json`);
    assert.ok(url.searchParams.get("check"));
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(JSON.stringify(fixture.marker.data));
  });
  assert.deepEqual(await probeMainDeployment(api, repo), {
    ok: true, mainSha: MAIN, deployRunId: 8001, deploymentId: 90, attempt: 1, logUrl: fixture.pages.status.log_url,
  });
  assert.deepEqual([...activeStatuses].sort(), ["in_progress", "pending", "queued", "requested", "waiting"]);
  const olderRetry = productionLaneApi("momomojo", "Radulator", async path => path.includes("status=in_progress")
    ? { total_count: 1, workflow_runs: [{ id: 7999, run_attempt: 2 }] } : { total_count: 0, workflow_runs: [] });
  for (const [change, reason] of [
    [{ noActiveDeployments: olderRetry.noActiveDeployments }, "MAIN_DEPLOYMENT_SUPERSEDED"],
    [{ getLatestDeployment: async () => ({ ...fixture.deployRun, run_attempt: 2 }) }, "MAIN_DEPLOYMENT_SUPERSEDED"],
    [{ getRunJobs: async () => [{ ...fixture.deployJobs[0], run_attempt: 2 }] }, "DEPLOYMENT_ATTEMPT_MISMATCH"],
    [{ getPagesWrite: async () => pages(7999) }, "PAGES_WRITE_UNVERIFIED"],
    [{ getPagesWrite: async () => null }, "PAGES_WRITE_UNVERIFIED"],
    [{ getReleaseMarker: async () => null }, "CURRENT_MAIN_MARKER_MISMATCH"],
  ]) {
    assert.equal((await probeMainDeployment({ ...api, ...change }, repo)).reasonCode, reason);
  }
}

{
  // A rejected rollback has no Pages effect only when every attempt is
  // accounted for. Both the probe and the protected lane read the same jobs.
  const f = productionLaneFixture();
  const denied = { ...f.deployRun, id: 8002, event: "repository_dispatch", conclusion: "failure",
    display_title: `Deploy radulator-verified-rollback-deploy:${BASE}` };
  const jobs = (attempt) => ["authorize", "build", "deploy", "request-rollback"].map((name, i) => ({
    id: 100 * attempt + i, name, run_id: denied.id, head_sha: MAIN, run_attempt: attempt, status: "completed",
    conclusion: i ? "skipped" : "failure",
    steps: i ? [] : [{ name: "Authorize immutable deployment source", conclusion: "failure" }],
  }));
  async function accepted(change = {}) {
    const latest = { ...denied, ...change.latest };
    const list = [latest, f.deployRun];
    const api = productionLaneApi("momomojo", "Radulator", async path => {
      assert.ok(path.endsWith("/actions/workflows/deploy.yml/runs?per_page=10"));
      return { total_count: list.length, workflow_runs: list };
    }, async (path, key) => {
      assert.equal(key, "jobs");
      const [, attempt] = path.match(/runs\/8002\/attempts\/(\d+)\/jobs$/);
      const rows = jobs(Number(attempt));
      change.edit?.(rows, Number(attempt));
      return rows;
    });
    Object.assign(api, {
      getRef: async branch => branch === "main" ? f.mainRef : f.developRef,
      compare: async () => f.comparison, getDeployWorkflow: async () => f.deployWorkflow,
      listDeployRuns: async () => list, getReleaseMarker: async () => f.marker,
      getRunJobs: async id => { assert.equal(id, f.deployRun.id); return f.deployJobs; },
      noActiveDeployments: async () => !change.active, getPagesWrite: async () => change.pages || f.pages,
    });
    const probe = await probeMainDeployment(api, f.pr.repositoryFullName);
    const lane = evaluateProductionSingleFlight(await loadProductionSingleFlightEvidence(api, f.pr));
    assert.equal(lane.ok, probe.ok);
    if (probe.ok) assert.deepEqual([probe.deployRunId, lane.deployRunId], [f.deployRun.id, f.deployRun.id]);
    return probe.ok;
  }

  // Both dispatches can name the same SHA. Only the automatic deployment
  // title can supply the trusted run, even when the rollback is newer.
  const sameMain = { ...denied, display_title: `Deploy ${ROLLBACK_DEPLOY_EVENT}:${MAIN}` };
  assert.equal(deploymentSourceRef(sameMain), null);
  assert.equal(deploymentSourceRef({ ...sameMain, display_title: `Deploy ${AUTO_DEPLOY_EVENT}:${MAIN}` }), MAIN);
  assert.equal(await accepted({ latest: sameMain }), true);
  assert.equal(await accepted({ latest: sameMain, pages: pages(sameMain.id, 91, 102) }), false);
  assert.equal(await accepted({ latest: sameMain, edit: ([authorize, build, deploy]) => {
    authorize.conclusion = "success";
    authorize.steps[0].conclusion = "success";
    build.conclusion = "success";
    deploy.conclusion = "failure";
    deploy.steps = [
      { name: "Deploy to GitHub Pages", conclusion: "success" },
      { name: "Verify deployed site", conclusion: "failure" },
    ];
  } }), false, "a rollback that wrote before its smoke failed cannot be ignored");

  assert.equal(await accepted(), true);
  assert.equal(await accepted({ latest: { run_attempt: 2 } }), true);
  for (const change of [
    { active: true }, { pages: pages(denied.id) }, { latest: { head_sha: BASE } },
    { latest: { workflow_id: 7 } }, { latest: { conclusion: "success" } },
    { latest: { status: "in_progress" } }, { latest: { run_attempt: 2 },
      edit: (rows, attempt) => { if (attempt === 1) rows[2].conclusion = "success"; } },
    { edit: rows => rows.pop() }, { edit: rows => { rows[2].status = "in_progress"; } },
    { edit: rows => { rows[0].steps[0].conclusion = "success"; } },
    { edit: rows => { rows[2].steps = [{ name: "Deploy to GitHub Pages", conclusion: "success" }]; } },
    { edit: rows => { rows[2].run_id = 1; } }, { edit: rows => { rows[2].run_attempt++; } },
    { edit: rows => { rows[2].head_sha = BASE; } }, { edit: rows => { rows[2].name = "build"; } },
  ]) assert.equal(await accepted(change), false);
}

{
  // The most recently created workflow and the active Pages job must
  // agree. Replaying an older run never changes its original creation date.
  const f = productionLaneFixture();
  const dispatch = { ...f.deployRun, event: "repository_dispatch", display_title: `Deploy radulator-auto-merge-deploy:${MAIN}` };
  const older = { ...dispatch, id: 7999, run_attempt: 2, created_at: "2026-08-23T19:00:00Z",
    run_started_at: "2026-08-23T21:00:00Z" };
  const newest = { ...dispatch, created_at: "2026-08-23T20:00:00Z", run_started_at: "2026-08-23T20:00:00Z" };
  const retry = { ...newest, run_attempt: 2, run_started_at: "2026-08-23T22:00:00Z" };
  const olderPages = pages(older.id, 91, 72);
  const restored = pages(retry.id, 92, 73);
  async function verify(run, active, idle = true) {
    const api = {
      getRef: async branch => branch === "main" ? f.mainRef : f.developRef,
      compare: async () => f.comparison,
      getDeployWorkflow: async () => f.deployWorkflow,
      listDeployRuns: async () => [older, run],
      getLatestDeployment: async () => run,
      getPagesWrite: async () => active,
      noActiveDeployments: async () => idle,
      getReleaseMarker: async () => f.marker,
      async getRunJobs(id, attempt) {
        assert.deepEqual([id, attempt], [newest.id, run.run_attempt]);
        const job = { ...f.deployJobs[0], run_attempt: attempt };
        return [
          { ...job, id: attempt === 1 ? 60 : 61, name: "authorize", steps: job.steps.slice(0, 1) },
          { ...job, id: attempt === 1 ? 71 : 73, steps: job.steps.slice(1),
            html_url: attempt === 1 ? f.pages.status.log_url : restored.status.log_url },
        ];
      },
    };
    const probe = await probeMainDeployment(api, f.pr.repositoryFullName);
    const result = evaluateProductionSingleFlight(await loadProductionSingleFlightEvidence(api, f.pr));
    assert.equal(result.ok, probe.ok);
    if (!result.ok) assert.equal(result.reasonCode, probe.reasonCode);
    return probe;
  }
  assert.equal((await verify(newest, f.pages)).ok, true);
  assert.equal((await verify(newest, olderPages)).reasonCode, "PAGES_WRITE_UNVERIFIED");
  assert.equal((await verify(retry, restored, false)).reasonCode, "MAIN_DEPLOYMENT_SUPERSEDED");
  for (const stale of [olderPages, f.pages, pages(9000, 92, 73),
    { ...restored, deployment: { ...restored.deployment, sha: BASE } },
    { ...restored, status: { ...restored.status, creator: { ...creator, id: 1 } } }]) {
    assert.equal((await verify(retry, stale)).reasonCode, "PAGES_WRITE_UNVERIFIED");
  }
  assert.deepEqual(await verify(retry, restored), {
    ok: true, mainSha: MAIN, deployRunId: newest.id, deploymentId: 92, attempt: 2, logUrl: restored.status.log_url,
  });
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
    ...productionLaneStub(),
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
    JSON.stringify({ ...handoff, extra: true }),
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
    data => { data.comparison = null; },
    data => { data.comparison.merge_base_commit = null; },
    data => { data.comparison.base_commit.sha = MAIN; },
    data => { data.comparison.total_commits = 2; },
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

  // The second production read must catch a replacement even when both
  // snapshots individually describe a live, healthy deployment.
  for (const [change, reason] of [
    [{ pages: pages(8001, 91) }, "MAIN_DEPLOYMENT_SUPERSEDED"],
    [{ pages: null }, "PAGES_WRITE_UNVERIFIED"],
    [{ deploymentIdle: false }, "MAIN_DEPLOYMENT_SUPERSEDED"],
    [{ marker: null }, "CURRENT_MAIN_MARKER_MISMATCH"],
    [{ comparison: remediationEvidence(prFixture()).comparison }, "UNRELEASED_DEVELOP_HEAD"],
  ]) {
    let reads = 0;
    const count = calls.length;
    const [decision] = await runAutoMerge({
      env: mergeEnv, evaluateGateImpl, fingerprintImpl,
      api: { ...api, loadProductionSingleFlightEvidence: async () => productionLaneFixture(++reads === 2 ? change : {}) },
    });
    assert.equal(reads, 2);
    assert.equal(decision.reasonCode, reason);
    assert.equal(calls.length, count);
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
      ...productionLaneStub(),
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
      ...productionLaneStub(),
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
      ...productionLaneStub(),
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
      ...productionLaneStub(),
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
