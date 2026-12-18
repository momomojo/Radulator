#!/usr/bin/env node
import assert from "node:assert/strict";
import { handleRollbackRequest } from "./select-rollback-deployment.mjs";
import { authorizeDeployment } from "./authorize-deployment.mjs";
import { reconcileCurrentMainDeployment } from "./reconcile-deployment.mjs";
import * as merger from "./auto-merge.mjs";

import {
  evaluateAutoMerge,
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  readGateChecks,
  runAutoMerge,
} from "./auto-merge.mjs";
import { relevantLabelsDigest, REQUIRED_CONTEXT } from "./independent-review-gate.mjs";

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
    updatedAt: "2026-08-23T20:00:00Z",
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
    number: pr.number, updated_at: pr.updatedAt, state: pr.state, draft: pr.draft, title: pr.title, body: pr.body, labels: [{ name: "ready-for-gate" }],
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
      id: 8001, run_attempt: 1,
      workflow_id: DEPLOY_WORKFLOW_ID,
      path: ".github/workflows/deploy.yml",
      event: "push",
      head_branch: "main",
      head_sha: MAIN,
      status: "completed",
      conclusion: "success",
    },
    deployJobs: [
      { name: "authorize", steps: [{ name: "Authorize immutable deployment source", conclusion: "success" }] },
      { name: "deploy", steps: [
        { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T20:00:00Z" },
        { name: "Verify deployed site", conclusion: "success" },
        { name: `Record production smoke ${MAIN}/8001/1`, conclusion: "success" },
      ] },
    ].map(job => ({ ...job, run_id: 8001, run_attempt: 1, head_sha: MAIN, status: "completed", conclusion: "success" })),
    serving: { ok: true, status: 200, data: { schema: "radulator-pages/v1", sha: MAIN, runId: 8001, attempt: 1 } },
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
    async getReleaseMarker(name) { return name === "deployment" ? lane.serving : lane.marker; },
    async getRunJobs(id, attempt) { assert.equal(id, 8001); assert.equal(attempt, 1); return lane.deployJobs; },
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

  // A previous run can finish republishing the same SHA and fail smoke.
  // Creation ordering still reports the other run and all its successful jobs.
  for (const change of [{ runId: 8000, attempt: 2 }, { attempt: 2 }, { sha: BASE }]) {
    assert.equal(result({ serving: { ...lane.serving, data: { ...lane.serving.data, ...change } } }), "SERVING_ATTEMPT_MISMATCH");
  }
  assert.equal(result({ serving: null }), "SERVING_ATTEMPT_MISMATCH");
  for (const receipt of [null, `${MAIN}/8000/1`, `${MAIN}/8001/2`, `${BASE}/8001/1`, "failure"]) {
    const jobs = structuredClone(lane.deployJobs);
    const steps = jobs[1].steps;
    if (receipt) steps.at(-1).name = "Record production smoke " + receipt;
    else steps.pop();
    assert.equal(result({ deployJobs: jobs }), "SMOKE_RECEIPT_MISMATCH");
  }
  assert.equal(result({ deployJobs: lane.deployJobs.map(job => ({ ...job, run_attempt: 2 })) }), "DEPLOYMENT_ATTEMPT_MISMATCH");
  assert.equal(result({ deployJobs: [...lane.deployJobs, lane.deployJobs[1]] }), "CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING");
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
    deployJobs: productionLaneFixture().deployJobs.map(job => ({
      ...job, steps: job.steps.map(step => step.name === "Verify deployed site" ? { ...step, conclusion: "failure" } : step),
    })),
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
  const lane = productionLaneFixture();
  const served = { ...lane.deployRun, created_at: "2026-08-23T19:00:00Z",
    updated_at: "2026-08-23T20:00:00Z", run_attempt: 2 };
  const other = { ...lane.deployRun, id: 8002, created_at: "2026-08-23T19:05:00Z",
    updated_at: "2026-08-23T19:15:00Z" };
  const load = (competing = other, selected = served, marker = { runId: 8001, attempt: 2 }) =>
    loadProductionSingleFlightEvidence({
      async getRef(name) { return name === "main" ? lane.mainRef : lane.developRef; },
      async getDeployWorkflow() { return lane.deployWorkflow; },
      async compare() { return lane.comparison; },
      async listDeployRuns() { return [competing, selected]; },
      async getReleaseMarker(name) {
        return name === "deployment" ? { ...lane.serving, data: { ...lane.serving.data, ...marker } } : lane.marker;
      },
      async getRunJobs(id, attempt) {
        return lane.deployJobs.map(job => ({ ...job, run_id: id, run_attempt: attempt,
          steps: job.steps.map(step => ({ ...step, completed_at: id === competing.id ? competing.updated_at : selected.updated_at,
            name: step.name.replace("8001/1", `${id}/${attempt}`) })) }));
      },
    }, lane.pr);
  const evidence = await load();
  assert.equal(evidence.deployRun.id, 8001, "a completed rerun can publish after a newer-created run");
  assert.equal(evaluateProductionSingleFlight(evidence).ok, true);
  for (const change of [
    { status: "in_progress", conclusion: null }, { status: "waiting", conclusion: null },
    { conclusion: "failure", updated_at: "2026-08-23T20:10:00Z" },
    { updated_at: "2026-08-23T20:10:00Z" }, { updated_at: null },
  ]) assert.equal(evaluateProductionSingleFlight(await load({ ...other, ...change })).ok, false);
  assert.equal(evaluateProductionSingleFlight(await load({ ...other, conclusion: "failure" })).ok, true);
  assert.equal(evaluateProductionSingleFlight(await load(other, { ...served, conclusion: "failure" })).ok, false);
  assert.equal(evaluateProductionSingleFlight(await load(other, served, { attempt: 1 })).ok, false);
  assert.equal(evaluateProductionSingleFlight(await load(other, served, { runId: 8999 })).ok, false);
}
// Use the same GitHub history for admission and reconciliation. A failed
// retry cannot remove a good publication or hide a later Pages write.
for (const reverse of [true, false]) {
  const lane = productionLaneFixture();
  const retried = { ...lane.deployRun, run_attempt: 3, conclusion: "failure" };
  const other = { ...retried, id: 8002, run_attempt: 1 };
  const runs = reverse ? [other, retried] : [retried, other];
  const buildFailure = [{ name: "build", conclusion: "failure", steps: [] }];
  let competitor = buildFailure;
  let retry = buildFailure;
  let original = lane.deployRun;
  const api = {
    getRef: name => name === "main" ? lane.mainRef : lane.developRef,
    getDeployWorkflow: () => lane.deployWorkflow,
    compare: () => lane.comparison,
    listDeployRuns: () => runs,
    getReleaseMarker: name => name === "deployment" ? lane.serving : lane.marker,
    getMainRef: () => lane.mainRef,
    listPullsForCommit: () => [{ number: 42 }],
    getPr: () => ({ number: 42, merged: true, state: "closed", base: { ref: "main" },
      head: { sha: HEAD }, merge_commit_sha: MAIN }),
    listDeployRunsForHead: () => runs,
    dispatchDeployment: () => assert.fail("must not redispatch over a prior publication"),
    getRun(id, attempt) {
      assert.equal(id, 8001);
      if (attempt === 2) return { ...retried, run_attempt: 2 };
      assert.equal(attempt, 1);
      return original;
    },
    getRunJobs(id, attempt) {
      if (id === 8001 && attempt === 1) return lane.deployJobs;
      const jobs = id === other.id ? competitor : attempt === 2 ? retry : buildFailure;
      return jobs.map(job => ({ run_id: id, run_attempt: attempt, head_sha: MAIN, status: "completed", ...job }));
    },
  };
  const admitted = async () => evaluateProductionSingleFlight(await loadProductionSingleFlightEvidence(api, lane.pr)).ok;
  const check = async (open, status) => {
    const result = await reconcileCurrentMainDeployment({ api });
    assert.equal(result.status, status);
    if (open) assert.deepEqual([result.runId, result.attempt], [8001, 1]);
    assert.equal(await admitted(), open);
  };
  await check(true, "already-satisfied");
  original = { ...lane.deployRun, conclusion: "failure" };
  const deploy = lane.deployJobs[1];
  deploy.conclusion = "failure";
  deploy.steps.push({ name: "Ping search indexes", conclusion: "failure" });
  await check(true, "already-satisfied");
  deploy.steps[2].conclusion = "failure";
  await check(false, "publication-uncertain");
  deploy.steps[1].conclusion = "failure";
  await check(false, "rollback-required");
  deploy.steps[1].conclusion = "success";
  deploy.steps[2].conclusion = "success";
  deploy.steps.pop();
  deploy.conclusion = "success";
  original = lane.deployRun;
  // A terminal failure before a separate, verified publication must not
  // close the lane forever. Test time bounds in both inventory orders.
  const pages = lane.deployJobs[1].steps[0];
  pages.started_at = "2026-08-23T19:59:00Z";
  const failure = { name: "deploy", conclusion: "failure", completed_at: "2026-08-23T19:58:00Z",
    steps: [{ name: "Deploy to GitHub Pages", conclusion: "failure", completed_at: "2026-08-23T19:57:59Z" }] };
  competitor = [failure];
  const servingBeforeOverlap = lane.serving;
  lane.serving = { ...lane.serving, data: { ...lane.serving.data, runId: 8999, attempt: 4 } };
  for (const time of ["20:08:00", "20:08:01"]) {
    const result = await reconcileCurrentMainDeployment({ api, now: Date.parse(`2026-08-23T${time}Z`) });
    assert.equal(result.status, "publication-uncertain",
      "a later Pages write cannot close the lane until the earlier failed write uncertainty is resolved");
  }
  assert.equal(await admitted(), false);
  lane.serving = servingBeforeOverlap;
  for (const [time, status] of [["20:08:00", "publication-uncertain"], ["20:08:01", "already-satisfied"]]) {
    const result = await reconcileCurrentMainDeployment({ api, now: Date.parse(`2026-08-23T${time}Z`) });
    assert.equal(result.status, status, "a current marker cannot resolve a still-pending write");
  }
  await check(true, "already-satisfied");
  const receipt = lane.deployJobs[1].steps.pop();
  assert.equal(await admitted(), false);
  lane.deployJobs[1].steps.push(receipt);
  for (const override of [{ completed_at: null }, { completed_at: pages.started_at },
    { completed_at: "2026-08-23T21:00:00Z" }, { steps: [] }, { status: "in_progress" }]) {
    competitor = [{ ...failure, ...override }];
    await check(false, "publication-uncertain");
  }
  competitor = buildFailure;
  other.status = "queued";
  await check(false, "deployment-pending");
  other.status = "completed";
  for (const override of [{ id: 99 }, { run_attempt: 3 }, { head_sha: HEAD }, { conclusion: "failure" }]) {
    original = { ...lane.deployRun, ...override };
    assert.equal(await admitted(), false);
  }
  original = lane.deployRun;
  for (const bad of [[], [{ name: "deploy" }], [{ ...buildFailure[0], run_id: 99 }]]) {
    retry = bad;
    await check(false, "publication-uncertain");
  }
  for (const conclusion of ["skipped", "success", "failure", "cancelled", null]) {
    retry = [{ name: "deploy", conclusion: "failure", steps: [
      { name: "Deploy to GitHub Pages", completed_at: "2026-08-23T21:00:00Z", conclusion },
      { name: "Verify deployed site", conclusion: "failure" },
    ] }];
    await check(conclusion === "skipped", conclusion === "skipped" ? "already-satisfied" : "publication-uncertain");
    if (conclusion === "success") {
      retry.unshift({ name: "authorize", conclusion: "success", steps: lane.deployJobs[0].steps });
      await check(false, "publication-uncertain");
      lane.serving.data.attempt = 2;
      await check(false, "rollback-required");
      lane.serving.data.attempt = 1;
    }
  }
}

// Indexing follows the authenticated receipt. A later failure must recover
// this publication, including when an older green fallback is available.
{
  const lane = productionLaneFixture();
  const source = { ...lane.deployRun, conclusion: "failure", updated_at: "2026-08-23T20:05:00Z" };
  const failed = { ...source, id: 8002, head_sha: HEAD, updated_at: "2026-08-23T21:05:00Z" };
  const old = { ...lane.deployRun, id: 8000, head_sha: BASE, updated_at: "2026-08-23T19:05:00Z" };
  const deploy = lane.deployJobs[1];
  deploy.conclusion = "failure";
  const ping = { name: "Ping search indexes", conclusion: "failure" };
  deploy.steps.push(ping);
  const api = {
    getDeployWorkflow: () => lane.deployWorkflow,
    getRun: () => failed,
    listDeployRuns: () => [failed, old, source],
    getRunJobs(id) {
      if (id === source.id) return lane.deployJobs;
      return [{ steps: [
        { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: id === old.id ? old.updated_at : failed.updated_at },
        { name: "Verify deployed site", conclusion: id === old.id ? "success" : "failure" },
      ] }];
    },
  };
  const event = { action: "radulator-verified-rollback-deploy", client_payload: {
    ref: MAIN, sourceRunId: source.id, sourceAttempt: 1, failedRunId: failed.id, failedAttempt: 1,
  } };
  const check = async expected => {
    const selected = await handleRollbackRequest({ api, failedRunId: failed.id, failedAttempt: 1 });
    assert.equal(selected.sourceRunId, expected ? source.id : old.id);
    assert.equal((await authorizeDeployment({ api, eventName: "repository_dispatch", event })).ok, expected);
    assert.equal(evaluateProductionSingleFlight({ ...lane, deployRun: source }).ok, expected);
  };
  await check(true);
  for (const [target, field, value] of [
    [ping, "name", "Classify rollback requirement"], [deploy.steps[2], "conclusion", "failure"],
    [deploy.steps[2], "name", `Record production smoke ${MAIN}/8001/2`],
    [lane.deployJobs[0], "conclusion", "failure"], [deploy, "head_sha", BASE],
  ]) {
    const before = target[field];
    target[field] = value;
    await check(false);
    target[field] = before;
  }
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
    async getMergeSnapshot() { return currentPr(state.pr); },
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

  const repo = { id: 1027532341, full_name: "momomojo/Radulator" };
  const abandoned = checkFixture({ id: 4999, status: "in_progress", conclusion: null, completed_at: null,
    external_id: "radulator-clinical-gate/v1/pending/901/123", started_at: "2026-08-23T19:55:02Z" });
  const pending = statusFixture({ id: 5999, state: "pending", description: "Evaluating exact state for PR #123 in run 901",
    target_url: "https://github.com/momomojo/Radulator/actions/runs/901", created_at: "2026-08-23T19:55:01Z" });
  const cancelled = { id: 901, workflow_id: 325360961, path: ".github/workflows/independent-review-gate.yml",
    repository: { id: 1027532341, full_name: "momomojo/Radulator" }, run_attempt: 1,
    status: "completed", conclusion: "cancelled", created_at: "2026-08-23T19:55:00Z", updated_at: "2026-08-23T20:01:00Z" };
  const replay = async (run = cancelled, oldCheck = abandoned, prior = pending, extras = []) => {
    const [result] = await runAutoMerge({
      env: { RADULATOR_AUTO_MERGE_ENABLED: "false" }, evaluateGateImpl, fingerprintImpl,
      api: { ...api, listCheckRuns: async () => [oldCheck, checkFixture()],
        listCommitStatuses: async () => [prior, statusFixture(), ...extras], getGateRun: async id => {
          assert.equal(id, 901); return run;
        } },
    });
    return result;
  };
  assert.equal((await replay()).dryRun, true, "a later authenticated PASS supersedes a proven canceled legacy run");
  for (const change of [
    { status: "in_progress" }, { conclusion: "success" }, { run_attempt: 2 }, { id: 902 }, { workflow_id: 11 },
    { repository: { ...cancelled.repository, id: 4 } }, { updated_at: "2026-08-23T20:10:01Z" },
  ]) assert.equal((await replay({ ...cancelled, ...change })).ok, false);
  assert.equal((await replay(cancelled, { ...abandoned, app: { id: 123 } })).ok, false);
  assert.equal((await replay(cancelled, abandoned, { ...pending, description: "unexpected" })).ok, false);
  assert.equal((await replay(cancelled, abandoned, { ...pending, creator: { id: 1 } })).ok, false);
  assert.equal((await replay(cancelled, abandoned, pending, [{ ...pending, id: 5998 }])).ok, false);
  assert.equal((await replay(cancelled, { ...abandoned, external_id: "radulator-clinical-gate/v1/pending/901/124" })).ok, false);
  assert.equal((await replay(cancelled, { ...abandoned, started_at: null })).ok, false);
  for (const state of ["pending", "failure"]) {
    const newer = statusFixture({ state, id: 6002, created_at: "2026-08-23T20:10:02Z" });
    assert.equal((await replay(cancelled, abandoned, pending, [newer])).ok, false, "later revocation wins");
  }
  let cancellations = 0;
  const [legacyRace] = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    evaluateGateImpl: snapshot => snapshot.bothSigned ? gateFixture() : gateFixture({ eligible: false }),
    fingerprintImpl: snapshot => String(snapshot.bothSigned),
    api: {
      ...api, listCheckRuns: async () => [abandoned, checkFixture()],
      listCommitStatuses: async () => [pending, statusFixture()],
      getGateRun: async () => { cancellations++; return cancelled; },
      loadGateState: async () => ({ ...state, bothSigned: cancellations < 2 }),
    },
  });
  assert.equal(cancellations, 2);
  assert.equal(legacyRace.reasonCode, "CONCURRENT_GATE_STATE_CHANGE",
    "signature withdrawal during the last canceled-run lookup prevents the merge");
  assert.equal(calls.length, 1);
  let proofs = 0;
  for (const withdrawal of ["signature", "readiness"]) {
    let lookups = 0;
    let withdrawn = false;
    const [interrupted] = await runAutoMerge({
      env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
      evaluateGateImpl: snapshot => gateFixture({ eligible: snapshot.signed }),
      fingerprintImpl: snapshot => String(snapshot.signed),
      api: {
        ...api,
        loadGateState: async () => ({ ...state, signed: !(withdrawn && withdrawal === "signature") }),
        getMergeSnapshot: async () => currentPr(state.pr, withdrawn && withdrawal === "readiness" ? { labels: [] } : {}),
        listCommitStatuses: async () => {
          if (++lookups === 2) {
            await Promise.resolve();
            withdrawn = true;
          }
          return [statusFixture()];
        },
      },
    });
    assert.equal(interrupted.reasonCode, "CONCURRENT_GATE_STATE_CHANGE",
      `withdrawal of ${withdrawal} during status pagination must stop the merge`);
    assert.equal(calls.length, 1);
  }
  let approvals = "both";
  const [revoked] = await runAutoMerge({
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    evaluateGateImpl: snapshot => snapshot.approvals === "both" ? gateFixture() :
      gateFixture({ eligible: false, reasonCode: "MISSING_JUDGE_ROLE" }),
    fingerprintImpl: snapshot => snapshot.approvals,
    api: {
      ...api, loadGateState: async () => ({ ...state, approvals }),
      loadProductionSingleFlightEvidence: async () => {
        proofs += 1;
        approvals = "withdrawn";
        return productionLaneFixture();
      },
    },
  });
  assert.equal(revoked.reasonCode, "CONCURRENT_GATE_STATE_CHANGE", "withdrawal during live checks prevents merge");
  assert.equal(proofs, 1);
  assert.equal(calls.length, 1, "no second protected write on a stale approval");
  for (const changed of [
    { updated_at: "2026-08-23T20:03:00Z" }, { draft: true }, { body: "New scope" }, { labels: [{ name: "gate-hold" }] },
    { base: { ref: "main", sha: BASE, repo } },
  ]) {
    const [result] = await runAutoMerge({
      env: { RADULATOR_AUTO_MERGE_ENABLED: "true" }, evaluateGateImpl, fingerprintImpl,
      api: { ...api, getMergeSnapshot: async () => currentPr(state.pr, changed) },
    });
    assert.equal(result.reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  }
  assert.equal(calls.length, 1, "late changes must prevent ordinary merges too");

  // A comment can change during the last slow CI/page read even when GitHub
  // returns the exact same PR metadata and the published status is green.
  const reviews = Array.from({ length: 101 }, (_, i) => ({
    id: 7000000000 + i, nodeId: `IC_${i}`, updatedAt: state.pr.updatedAt, body: i ? "note" : "approval",
  }));
  for (const fault of ["new-epoch", "missing-epoch", "partial-timeline", "edited", "deleted", "added",
    "duplicate", "partial", "error", "hold", "old-controller", null]) {
    const events = [];
    let loads = 0;
    const latest = structuredClone(reviews);
    const request = async ({ query, variables }) => {
      events.push("snapshot");
      assert.match(query, /comments\(first: 1\)/);
      assert.equal(variables.ids0.length, 100);
      assert.equal(variables.ids1.length, 1);
      const { pr } = state;
      const epoch = { __typename: "LabeledEvent", id: "LE_ready", label: { name: "ready-for-gate" } };
      const timeline = fault === "missing-epoch" ? [] : [epoch];
      if (fault === "new-epoch") {
        timeline.push({ ...epoch, __typename: "UnlabeledEvent", id: "UNLE_removed" },
          { ...epoch, id: "LE_reapplied" });
      }
      timeline.push({ ...epoch, id: "LE_note", label: { name: "documentation" } });
      const nodes = latest.map(r => r && ({ id: r.nodeId, updatedAt: r.updatedAt, body: r.body, issue: { number: 123 } }));
      if (fault === "duplicate") nodes[0] = nodes[1];
      if (fault === "partial") nodes.pop();
      return {
        ...(fault === "error" && { errors: [{ message: "partial" }] }),
        data: {
          c0: nodes.slice(0, 100), c1: nodes.slice(100),
          repository: {
            databaseId: pr.repositoryId, nameWithOwner: pr.repositoryFullName,
            defaultBranchRef: { name: "main", target: { oid: fault === "old-controller" ? HEAD : MAIN } },
            pullRequest: {
              number: 123, updatedAt: pr.updatedAt, state: "OPEN", isDraft: false,
              title: pr.title, body: pr.body, headRefOid: pr.headSha, baseRefOid: pr.baseSha,
              headRefName: pr.headRef, baseRefName: pr.baseRef, headRepository: { nameWithOwner: pr.headRepoFullName },
              mergeStateStatus: "CLEAN", comments: { totalCount: fault === "added" ? 102 : 101 },
              timelineItems: { nodes: timeline, pageInfo: { hasNextPage: fault === "partial-timeline" } },
              labels: { totalCount: 1, nodes: [{ name: fault === "hold" ? "gate-hold" : "ready-for-gate" }] },
            },
          },
        },
      };
    };
    const [result] = await runAutoMerge({
      env: { RADULATOR_AUTO_MERGE_ENABLED: "true" }, evaluateGateImpl, fingerprintImpl,
      api: {
        ...api,
        async loadGateState() {
          const snapshot = structuredClone({ ...state, reviews: latest, pr: { ...state.pr,
            stateEpoch: { eventId: 42, eventCreatedAt: state.pr.updatedAt }, epochNodeId: "LE_ready" } });
          if (++loads === 2) {
            await Promise.resolve();
            if (fault === "edited") latest[0].body = "withdrawn";
            if (fault === "deleted") latest[0] = null;
          }
          return snapshot;
        },
        getMergeSnapshot: snapshot => merger.readMergeSnapshot(snapshot, MAIN, request),
        async merge() { events.push("merge"); return { merged: true, sha: "e".repeat(40) }; },
      },
    });
    assert.equal(result.reasonCode, fault ? "CONCURRENT_GATE_STATE_CHANGE" : "MERGED", String(fault));
    assert.deepEqual(events, fault ? ["snapshot"] : ["snapshot", "merge"]);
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
    env: { RADULATOR_AUTO_MERGE_ENABLED: "true" },
    api: {
      ...productionLaneApi(),
      async findPullNumbers() { return [123]; },
      async loadGateState() { return structuredClone(state); },
      async getBranchRules() { return decisionFixture().branchRules; },
      async listCheckRuns() { return [checkFixture()]; },
      async listCommitStatuses() { return [statusFixture()]; },
      async merge() { return { merged: true, sha: mergeSha }; },
      async getMergeSnapshot() { return currentPr(state.pr); },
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
      async getMergeSnapshot() {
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
      async getMergeSnapshot() {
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
