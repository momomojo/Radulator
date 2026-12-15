#!/usr/bin/env node
import assert from "node:assert/strict";

import * as rollback from "./select-rollback-deployment.mjs";

const {
  dispatchRollbackDeployment,
  dispatchRollbackRequest,
  handleRollbackRequest,
  loadDeploymentRuns,
  loadRunJobs,
  waitForCompletedDeploymentRun,
} = rollback;

const FAILED_SHA = "a".repeat(40);
const OLD_SHA = "b".repeat(40);
const NEWER_SHA = "c".repeat(40);
const DEPLOY_WORKFLOW_ID = 177436018;
const DEPLOY_WORKFLOW_PATH = ".github/workflows/deploy.yml";
const autoTitle = (sha) => `Deploy radulator-auto-merge-deploy:${sha}`;
const rollbackTitle = (sha) => `Deploy radulator-verified-rollback-deploy:${sha}`;
const pushTitle = (sha) => `Deploy main-push:${sha}`;

assert.equal(typeof dispatchRollbackRequest, "function", "the failed deploy can emit an explicit rollback request");
assert.equal(typeof waitForCompletedDeploymentRun, "function", "rollback handling waits for source-run finalization");
assert.equal(typeof handleRollbackRequest, "function", "the request handler re-reads and selects rollback evidence");
assert.equal(typeof loadRunJobs, "function", "the handler reads every source-run job page");

function failedRun(overrides = {}) {
  return {
    id: 900,
    run_attempt: 1,
    name: pushTitle(FAILED_SHA),
    display_title: pushTitle(FAILED_SHA),
    workflow_id: DEPLOY_WORKFLOW_ID,
    path: DEPLOY_WORKFLOW_PATH,
    event: "push",
    head_branch: "main",
    head_sha: FAILED_SHA,
    status: "completed",
    conclusion: "failure",
    created_at: "2026-08-23T21:00:00Z",
    ...overrides,
  };
}

function successRun(id, sha, createdAt, overrides = {}) {
  return {
    id,
    name: pushTitle(sha),
    display_title: pushTitle(sha),
    workflow_id: DEPLOY_WORKFLOW_ID,
    path: DEPLOY_WORKFLOW_PATH,
    event: "push",
    head_branch: "main",
    head_sha: sha,
    status: "completed",
    conclusion: "success",
    created_at: createdAt,
    updated_at: createdAt,
    run_attempt: 1,
    ...overrides,
  };
}

function pagesJobs(at, smoke = "success") {
  return [{ steps: [
    { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: at },
    { name: "Verify deployed site", conclusion: smoke },
  ] }];
}

const smokeFailureJobs = pagesJobs("2026-08-23T21:00:00Z", "failure");

function select(failed, runs, jobs, workflowId) {
  const getJobs = id => id === failed.id ? jobs ?? smokeFailureJobs : pagesJobs(runs.find(run => run.id === id).updated_at);
  return rollback.selectLastGoodDeployment(failed, runs, { getRunJobs: getJobs }, workflowId);
}

function rollbackApi({ failed = failedRun(), jobs = smokeFailureJobs } = {}) {
  const dispatches = [];
  const states = [{ ...failed, status: "in_progress", conclusion: null }, failed];
  return {
    dispatches,
    async getDeployWorkflow() { return { id: DEPLOY_WORKFLOW_ID, path: DEPLOY_WORKFLOW_PATH }; },
    async getRun() { return states.shift() || failed; },
    async getRunJobs(id) { return id === failed.id ? jobs : pagesJobs("2026-08-23T20:00:00Z"); },
    async listDeployRuns() {
      return [failed, successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z")];
    },
    async dispatchRollback(selected) { dispatches.push(selected); return { accepted: true }; },
  };
}

{
  const api = rollbackApi();
  const selected = await handleRollbackRequest({
    api,
    failedRunId: 900, failedAttempt: 1,
    dispatch: true,
    completionOptions: { attempts: 2, delayMs: 0, wait: async () => {} },
  });
  assert.equal(selected.ref, NEWER_SHA);
  assert.deepEqual(api.dispatches, [selected], "only the independently selected rollback is dispatched");
}

{
  const api = rollbackApi();
  const selected = await handleRollbackRequest({
    api,
    failedRunId: 900, failedAttempt: 1,
    completionOptions: { attempts: 2, delayMs: 0, wait: async () => {} },
  });
  assert.equal(selected.ref, NEWER_SHA);
  assert.equal(api.dispatches.length, 0, "selection-only mode preserves the existing no-dispatch CLI behavior");
}

for (const [label, failed, jobs] of [
  ["pre-Pages failure", failedRun(), [{ steps: [{ name: "Deploy to GitHub Pages", conclusion: "failure" }] }]],
  ["post-smoke ancillary failure", failedRun(), [{ steps: [
    { name: "Deploy to GitHub Pages", conclusion: "success" },
    { name: "Verify deployed site", conclusion: "success" },
    { name: "Ping search indexes", conclusion: "failure" },
  ] }]],
  ["failed rollback deployment", failedRun({
    event: "repository_dispatch",
    name: rollbackTitle(FAILED_SHA),
    display_title: rollbackTitle(FAILED_SHA),
  }), smokeFailureJobs],
]) {
  const api = rollbackApi({ failed, jobs });
  await assert.rejects(() => handleRollbackRequest({
    api,
    failedRunId: 900, failedAttempt: 1,
    dispatch: true,
    completionOptions: { attempts: 2, delayMs: 0, wait: async () => {} },
  }), /No prior successful main deployment/, `${label} fails closed`);
  assert.equal(api.dispatches.length, 0, `${label} never dispatches rollback`);
}

assert.deepEqual(await select(failedRun(), [
  successRun(800, OLD_SHA, "2026-08-23T19:00:00Z"),
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], null, DEPLOY_WORKFLOW_ID), {
  ref: NEWER_SHA,
  sourceRunId: 850, sourceAttempt: 1, failedAttempt: 1,
  failedRunId: 900,
  failedSha: FAILED_SHA,
});

assert.equal(await select(failedRun(), [
  successRun(850, FAILED_SHA, "2026-08-23T20:00:00Z"),
], null, DEPLOY_WORKFLOW_ID), null, "the failed SHA is never selected as rollback");

assert.equal(await select(failedRun({ event: "workflow_dispatch" }), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], null, DEPLOY_WORKFLOW_ID), null, "a rollback/manual deployment failure cannot recurse");

assert.equal((await select(failedRun({
  event: "repository_dispatch", name: autoTitle(FAILED_SHA), display_title: autoTitle(FAILED_SHA),
}), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], smokeFailureJobs, DEPLOY_WORKFLOW_ID)).ref, NEWER_SHA, "an automatic-merge deployment smoke failure is rollback eligible");

assert.deepEqual(await select(failedRun(), [
  successRun(850, NEWER_SHA, "2026-08-23T22:00:00Z"),
], null, DEPLOY_WORKFLOW_ID), { superseded: true }, "a run after the failure is not last-known-good evidence");

assert.equal(await select(failedRun(), [
  successRun(800, OLD_SHA, "2026-08-23T19:00:00Z"),
  successRun(850, FAILED_SHA, "2026-08-23T20:00:00Z", {
    event: "repository_dispatch", display_title: rollbackTitle(NEWER_SHA),
  }),
], null, DEPLOY_WORKFLOW_ID), null,
"a prior rollback without its actual deployed identity cannot be skipped or inferred from the workflow head");

assert.deepEqual(await select(failedRun({
  event: "repository_dispatch", name: autoTitle(FAILED_SHA), display_title: autoTitle(FAILED_SHA),
}), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z", {
    event: "repository_dispatch",
    name: autoTitle(NEWER_SHA),
    display_title: autoTitle(NEWER_SHA),
  }),
], null, DEPLOY_WORKFLOW_ID), {
  ref: NEWER_SHA,
  sourceRunId: 850, sourceAttempt: 1, failedAttempt: 1,
  failedRunId: 900,
  failedSha: FAILED_SHA,
}, "a successful trusted automatic-merge deployment is valid last-known-good evidence");

assert.equal(await select(failedRun({
  event: "repository_dispatch",
  display_title: rollbackTitle(OLD_SHA),
}), [successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z")], smokeFailureJobs, DEPLOY_WORKFLOW_ID), null,
"a failed rollback deployment cannot recursively dispatch another rollback");

assert.equal(await select(failedRun(), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z", { head_branch: "feature" }),
  successRun(851, "not-a-sha", "2026-08-23T20:30:00Z"),
], null, DEPLOY_WORKFLOW_ID), null);

assert.equal((await select(failedRun(), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], smokeFailureJobs, DEPLOY_WORKFLOW_ID)).ref, NEWER_SHA);
assert.equal(await select(failedRun(), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], [{ name: "build", steps: [{ name: "Build", status: "completed", conclusion: "failure" }] }], DEPLOY_WORKFLOW_ID), null,
"build failures do not roll back an unchanged live site");

assert.equal(await select(failedRun({ workflow_id: 999 }), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], smokeFailureJobs, DEPLOY_WORKFLOW_ID), null, "a failed run from another workflow is never rollback evidence");

assert.equal(await select(failedRun({ path: ".github/workflows/other.yml" }), [
  successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z"),
], smokeFailureJobs, DEPLOY_WORKFLOW_ID), null, "a failed run with the wrong workflow path is never rollback evidence");

{
  const earlier = successRun(800, OLD_SHA, "2026-08-23T18:00:00Z", {
    updated_at: "2026-08-23T22:00:00Z", run_attempt: 3, conclusion: "failure",
  });
  const runs = [earlier, successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z")];
  let retry = [{ name: "build", status: "completed", conclusion: "failure" }];
  const choose = (at, override = {}) => rollback.selectLastGoodDeployment(failedRun(), runs, {
    getRunJobs(id, attempt) {
      if (id === 900) return smokeFailureJobs;
      if (id === 800) return attempt === 2 ? pagesJobs(at) : retry;
      return pagesJobs("2026-08-23T20:00:00Z");
    },
    getRun(id, attempt) {
      assert.equal(id, 800);
      assert.equal(attempt, 2);
      return { ...earlier, run_attempt: attempt, status: "completed", conclusion: "success", ...override };
    },
  }, DEPLOY_WORKFLOW_ID);
  assert.equal((await choose("2026-08-23T18:04:00Z")).sourceRunId, 850);
  assert.equal((await choose("2026-08-23T20:45:00Z")).sourceRunId, 800,
    "newer proven publication survives a failed partial retry");
  assert.deepEqual(await choose("2026-08-23T21:02:00Z"), { superseded: true });
  assert.deepEqual(await choose("2026-08-23T21:00:00Z"), { superseded: true });
  assert.equal(await choose(undefined), null, "no publication time, no rollback");
  const recent = "2026-08-23T20:45:00Z";
  for (const mismatch of [{ run_attempt: 3 }, { id: 999 }, { workflow_id: 1 }, { head_sha: NEWER_SHA }]) {
    assert.equal(await choose(recent, mismatch), null);
  }
  assert.equal((await choose(recent, { conclusion: "failure" })).sourceRunId, 850);
  for (const incomplete of [[], [{ steps: [] }], [{ name: "deploy", status: "completed", conclusion: "failure", steps: [] }]]) {
    retry = incomplete;
    assert.equal(await choose(recent), null, "incomplete later attempt cannot prove no write");
  }
  retry = [{ name: "deploy", status: "completed", conclusion: "skipped" }];
  for (const status of ["queued", "in_progress", "waiting"]) {
    Object.assign(earlier, { status, conclusion: null });
    assert.equal((await choose(recent)).sourceAttempt, 2);
    assert.deepEqual(await choose("2026-08-23T21:02:00Z"), { superseded: true });
  }
}

{
  // Real history includes an August deployment updated in December after
  // its step details expired. Its completed job bounds any possible write.
  const archived = successRun(700, OLD_SHA, "2026-08-01T12:00:00Z", { updated_at: "2026-08-23T22:00:00Z" });
  const recent = successRun(850, NEWER_SHA, "2026-08-23T20:00:00Z");
  const job = { name: "deploy", status: "completed", conclusion: "success", steps: [],
    run_id: archived.id, run_attempt: 1, head_sha: OLD_SHA, completed_at: "2026-08-01T12:01:00Z" };
  const choose = override => rollback.selectLastGoodDeployment(failedRun(), [archived, recent], {
    getRunJobs(id) {
      if (id === 900) return smokeFailureJobs;
      return id === archived.id ? [{ ...job, ...override }] : pagesJobs(recent.updated_at);
    },
  }, DEPLOY_WORKFLOW_ID);
  assert.equal((await choose({})).sourceRunId, recent.id);
  for (const change of [{ completed_at: recent.updated_at }, { completed_at: archived.updated_at },
    { completed_at: null }, { conclusion: "failure" }, { run_id: 701 }, { run_attempt: 2 }, { head_sha: FAILED_SHA }]) {
    assert.equal(await choose(change), null);
  }
}

{
  const pages = [];
  const firstPage = Array.from({ length: 100 }, (_, index) => successRun(
    1000 + index,
    `${(index + 1).toString(16).padStart(40, "0")}`,
    "2026-08-23T18:00:00Z",
  ));
  const secondPage = [successRun(2000, NEWER_SHA, "2026-08-23T20:00:00Z")];
  const runs = await loadDeploymentRuns("token", "momomojo/Radulator", async (_token, path) => {
    const page = Number(new URL(`https://api.github.test${path}`).searchParams.get("page"));
    pages.push(page);
    return { total_count: 101, workflow_runs: page === 1 ? firstPage : secondPage };
  });
  assert.deepEqual(pages, [1, 2]);
  assert.equal(runs.length, 101);
  assert.equal((await select(failedRun(), runs, null, DEPLOY_WORKFLOW_ID)).ref, NEWER_SHA);
}

{
  const pages = [];
  const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: 3000 + index, name: `job-${index}` }));
  const secondPage = [{ id: 4000, name: "deploy" }];
  const jobs = await loadRunJobs("token", "momomojo/Radulator", 900, 2, async (_token, path) => {
    assert.ok(path.includes("/runs/900/attempts/2/jobs"));
    const page = Number(new URL(`https://api.github.test${path}`).searchParams.get("page"));
    pages.push(page);
    return { total_count: 101, jobs: (page === 1 ? firstPage : secondPage)
      .map(job => ({ ...job, run_id: 900, run_attempt: 2 })) };
  });
  assert.deepEqual(pages, [1, 2]);
  assert.equal(jobs.length, 101);
  await assert.rejects(loadRunJobs("token", "momomojo/Radulator", 900, 2, async () => ({
    total_count: 1, jobs: [{ id: 1, run_id: 900, run_attempt: 1 }],
  })), /attempt mismatch/);
}

{
  const states = [
    { id: 900, status: "in_progress", conclusion: null },
    { id: 900, status: "in_progress", conclusion: null },
    { id: 900, status: "completed", conclusion: "failure" },
  ];
  const waits = [];
  const completed = await waitForCompletedDeploymentRun(
    async () => states.shift(),
    900,
    { attempts: 3, delayMs: 25, wait: async (delayMs) => waits.push(delayMs) },
  );
  assert.deepEqual(completed, { id: 900, status: "completed", conclusion: "failure" });
  assert.deepEqual(waits, [25, 25], "the handler waits only between incomplete readbacks");

  await assert.rejects(() => waitForCompletedDeploymentRun(
    async () => ({ id: 901, status: "in_progress", conclusion: null }),
    901,
    { attempts: 2, delayMs: 0, wait: async () => {} },
  ), /did not complete/, "a source run that never finalizes cannot authorize rollback");
}

{
  const calls = [];
  await dispatchRollbackRequest("token", "momomojo/Radulator", 900, 2, async (_token, path, options) => {
    calls.push({ path, options });
    return null;
  });
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    event_type: "radulator-live-smoke-rollback-request",
    client_payload: { failedRunId: 900, failedAttempt: 2 },
  });
}

{
  const calls = [];
  const selection = {
    ref: NEWER_SHA,
    sourceRunId: 850, sourceAttempt: 1, failedAttempt: 1,
    failedRunId: 900,
    failedSha: FAILED_SHA,
  };
  await dispatchRollbackDeployment("token", "momomojo/Radulator", selection, async (_token, path, options) => {
    calls.push({ path, options });
    return null;
  });
  assert.equal(calls[0].path, "/repos/momomojo/Radulator/dispatches");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    event_type: "radulator-verified-rollback-deploy",
    client_payload: { ref: NEWER_SHA, sourceRunId: 850, sourceAttempt: 1, failedAttempt: 1, failedRunId: 900 },
  });
}

console.log("rollback deployment selection tests passed");
