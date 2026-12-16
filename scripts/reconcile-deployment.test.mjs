#!/usr/bin/env node
import assert from "node:assert/strict";

import { reconcileCurrentMainDeployment } from "./reconcile-deployment.mjs";

const MAIN_SHA = "a".repeat(40);
const HEAD_SHA = "b".repeat(40);
const autoTitle = `Deploy radulator-auto-merge-deploy:${MAIN_SHA}`;
const AUTHORIZED_JOBS = [{
  name: "authorize",
  steps: [{ name: "Authorize immutable deployment source", conclusion: "success" }],
}, { name: "build", conclusion: "failure" }];

function api(overrides = {}) {
  const dispatches = [];
  const { getRunJobs = () => [], ...rest } = overrides;
  return {
    dispatches,
    async getMainRef() { return { object: { sha: MAIN_SHA } }; },
    async listPullsForCommit() { return [{ number: 123 }]; },
    async getPr() {
      return {
        number: 123,
        state: "closed",
        merged: true,
        base: { ref: "main" },
        head: { sha: HEAD_SHA },
        merge_commit_sha: MAIN_SHA,
      };
    },
    async listDeployRunsForHead() { return []; },
    async getRunJobs(id, attempt) {
      return (await getRunJobs(id, attempt)).map(job => ({
        run_id: id, run_attempt: attempt, head_sha: MAIN_SHA, ...job,
      }));
    },
    async dispatchDeployment(payload) { dispatches.push(payload); return { accepted: true }; },
    ...rest,
  };
}

{
  const client = api();
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.deepEqual(client.dispatches, [{ ref: MAIN_SHA, prNumber: 123, sourceHeadSha: HEAD_SHA }]);
  assert.equal(result.status, "dispatched");
}

{
  const client = api({
    async listDeployRunsForHead() {
      return [{
        id: 500, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "in_progress", conclusion: null,
      }];
    },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, "deployment-pending");
  assert.equal(client.dispatches.length, 0);
}

{
  const client = api({
    async listDeployRunsForHead() {
      return [{
        id: 5001, run_attempt: 1,
        head_branch: null,
        head_sha: MAIN_SHA,
        event: "repository_dispatch",
        display_title: autoTitle,
        status: "completed",
        conclusion: "success",
      }];
    },
    async getRunJobs() { return publication("2026-08-23T21:00:00Z", "success"); },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(
    result.status,
    "already-satisfied",
    "a workflow-scoped successful repository dispatch remains authoritative when optional name/branch metadata is absent",
  );
  assert.equal(client.dispatches.length, 0, "a successful exact-SHA deployment is never dispatched twice");
}

{
  const client = api({
    async listDeployRunsForHead() {
      return [{
        id: 501, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
      }];
    },
    async getRunJobs() { return AUTHORIZED_JOBS; },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, "dispatched", "a pre-deploy failure remains a retryable obligation");
  assert.equal(client.dispatches.length, 1);
}

{
  const client = api({
    async listDeployRunsForHead() {
      return Array.from({ length: 3 }, (_, index) => ({
        id: 510 + index, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
        created_at: "2026-08-23T20:00:00Z",
      }));
    },
    async getRunJobs() { return AUTHORIZED_JOBS; },
  });
  const result = await reconcileCurrentMainDeployment({ api: client, now: Date.parse("2026-08-23T20:05:00Z") });
  assert.equal(result.status, "retry-cooldown");
  assert.equal(client.dispatches.length, 0, "a permanently broken build is not dispatched forever");
}

{
  const client = api({
    async listDeployRunsForHead() {
      return Array.from({ length: 3 }, (_, index) => ({
        id: 515 + index, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
        created_at: "2026-08-23T19:00:00Z",
      }));
    },
    async getRunJobs() { return AUTHORIZED_JOBS; },
  });
  const result = await reconcileCurrentMainDeployment({ api: client, now: Date.parse("2026-08-23T20:05:00Z") });
  assert.equal(result.status, "dispatched", "pre-deploy failures resume automatically after a cooldown");
  assert.equal(client.dispatches.length, 1);
}

{
  const client = api({
    async listDeployRunsForHead() {
      return Array.from({ length: 3 }, (_, index) => ({
        id: 518 + index, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
        created_at: "2026-08-23T20:00:00Z",
      }));
    },
    async getRunJobs() {
      return [{ name: "authorize", conclusion: "failure", steps: [{ name: "Authorize immutable deployment source", conclusion: "failure" }] }];
    },
  });
  const result = await reconcileCurrentMainDeployment({ api: client, now: Date.parse("2026-08-23T20:05:00Z") });
  assert.equal(result.status, "dispatched", "unauthorized dispatch failures cannot consume the retry budget");
  assert.equal(client.dispatches.length, 1);
}

{
  const client = api({
    async listDeployRunsForHead() {
      return [{
        id: 520, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
      }];
    },
    async getRunJobs() {
      return [{ steps: [
        { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T21:00:00Z" },
        { name: "Verify deployed site", conclusion: "failure" },
     ] }];
    },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, "rollback-required");
  assert.equal(client.dispatches.length, 0, "live smoke failure is owned by rollback, not redeployment retry");
}

{
  const client = api({
    async listDeployRunsForHead() {
      return [{
        id: 521, name: "Deploy to GitHub Pages", head_branch: "main", head_sha: MAIN_SHA,
        event: "repository_dispatch", display_title: autoTitle, run_attempt: 1, status: "completed", conclusion: "failure",
      }];
    },
    async getRunJobs() {
      return [{ name: "authorize", status: "completed", conclusion: "success", steps: [
        { name: "Authorize immutable deployment source", conclusion: "success" },
      ] }, { name: "deploy", status: "completed", conclusion: "failure", steps: [
        { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T21:00:00Z" },
        { name: "Verify deployed site", conclusion: "success" },
        { name: `Record production smoke ${MAIN_SHA}/521/1`, conclusion: "success" },
        { name: "Ping search indexes", conclusion: "failure" },
      ] }];
    },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, "already-satisfied", "post-smoke ancillary failure does not redeploy a healthy site");
  assert.equal(result.ancillaryFailure, true);
  const jobs = await client.getRunJobs(521, 1);
  jobs[1].steps.splice(2, 1);
  client.getRunJobs = () => jobs;
  assert.equal((await reconcileCurrentMainDeployment({ api: client })).status, "publication-uncertain");
  assert.equal(client.dispatches.length, 0);
}

{
  const client = api({ async getPr() { return { number: 123, merged: false, base: { ref: "main" } }; } });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, "not-auto-merge-main");
  assert.equal(client.dispatches.length, 0);
}

{
  const client = api({ async dispatchDeployment() { throw new Error("transient API failure"); } });
  await assert.rejects(() => reconcileCurrentMainDeployment({ api: client }), /transient API failure/);
}

for (const conclusion of ["success", "failure", "cancelled"]) {
  const client = api({
    async listDeployRunsForHead() {
      const common = { event: "repository_dispatch", head_branch: "main", head_sha: MAIN_SHA, status: "completed" };
      return [
        { ...common, id: 600, display_title: autoTitle, run_attempt: 2, conclusion: "failure" },
        { ...common, id: 601, display_title: `Deploy radulator-verified-rollback-deploy:${HEAD_SHA}`,
          run_attempt: 1, conclusion: "success" },
      ];
    },
    async getRunJobs(id, attempt) {
      assert.equal(id, 600);
      return attempt === 1 ? [{ steps: [
        { name: "Deploy to GitHub Pages", conclusion, completed_at: "2026-08-23T21:00:00Z" },
        { name: "Verify deployed site", conclusion: "failure" },
      ] }] : [{ name: "build", conclusion: "failure", steps: [{ name: "Build", conclusion: "failure" }] }];
    },
  });
  const result = await reconcileCurrentMainDeployment({ api: client });
  assert.equal(result.status, conclusion === "success" ? "rollback-required" : "publication-uncertain");
  if (conclusion === "success") assert.equal(result.failedAttempt, 1);
  assert.equal(client.dispatches.length, 0, "no retry over a rollback or unresolved earlier Pages write");
}

function publication(at, smoke) {
  return [{ steps: [
    { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: at },
    { name: "Verify deployed site", conclusion: smoke },
  ] }];
}

// A rerun of the older workflow published after the newer workflow. Its
// next build-only retry must not change which attempt actually failed.
for (const reverse of [true, false]) {
  const common = { head_branch: "main", event: "push", head_sha: MAIN_SHA, status: "completed" };
  const failed = { ...common, id: 700, run_attempt: 3, conclusion: "failure" };
  const green = { ...common, id: 701, run_attempt: 1, conclusion: "success" };
  let greenAt = "2026-08-23T20:00:00Z";
  const client = api({
    async listDeployRunsForHead() { return reverse ? [green, failed] : [failed, green]; },
    async getRunJobs(id, attempt) {
      if (id === green.id) return publication(greenAt, "success");
      if (attempt === 3) return [{ name: "build", conclusion: "failure", steps: [{ name: "Build", conclusion: "failure" }] }];
      if (attempt === 2) return publication("2026-08-23T21:00:00Z", "failure");
      return publication("2026-08-23T18:00:00Z", "success");
    },
  });
  const check = () => reconcileCurrentMainDeployment({ api: client });
  for (const status of ["completed", "queued", "in_progress"]) {
    failed.status = status;
    const decision = await check();
    assert.equal(decision.status, "rollback-required");
    assert.equal(decision.failedRunId, 700);
    assert.equal(decision.failedAttempt, 2);
  }
  failed.status = "completed";
  // A retry of the requester alone must preserve the original smoke failure.
  const jobs = client.getRunJobs;
  client.getRunJobs = (id, attempt) => attempt === 3 ? [{
    name: "request-rollback", run_id: id, run_attempt: attempt, head_sha: MAIN_SHA,
    status: "completed", conclusion: "success",
  }] : jobs(id, attempt);
  assert.equal((await check()).failedAttempt, 2);
  greenAt = "2026-08-23T21:00:00Z";
  assert.equal((await check()).status, "publication-uncertain");
  greenAt = "2026-08-23T22:00:00Z";
  assert.equal((await check()).status, "already-satisfied");
  greenAt = undefined;
  assert.equal((await check()).status, "publication-uncertain");
  assert.equal(client.dispatches.length, 0);
}

console.log("durable deployment reconciliation tests passed");
