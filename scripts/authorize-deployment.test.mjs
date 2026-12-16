#!/usr/bin/env node
import assert from "node:assert/strict";

import { handleRollbackRequest } from "./select-rollback-deployment.mjs";
import { authorizeDeployment, verifyBuiltArtifact } from "./authorize-deployment.mjs";

const MAIN_SHA = "a".repeat(40);
const HEAD_SHA = "b".repeat(40);
const ROLLBACK_SHA = "c".repeat(40);
const DEPLOY_WORKFLOW_ID = 177436018;
const DEPLOY_WORKFLOW_PATH = ".github/workflows/deploy.yml";
const pushTitle = (sha) => `Deploy main-push:${sha}`;

const validPr = {
  number: 123,
  state: "closed",
  merged: true,
  base: { ref: "main" },
  head: { sha: HEAD_SHA },
  merge_commit_sha: MAIN_SHA,
};

function api(overrides = {}) {
  return {
    async getMainRef() { return { object: { sha: MAIN_SHA } }; },
    async getPr() { return structuredClone(validPr); },
    async getDeployWorkflow() {
      return { id: DEPLOY_WORKFLOW_ID, path: DEPLOY_WORKFLOW_PATH };
    },
    async getRun() {
      return {
        id: 900,
        run_attempt: 1,
        name: pushTitle(MAIN_SHA),
        display_title: pushTitle(MAIN_SHA),
        workflow_id: DEPLOY_WORKFLOW_ID,
        path: DEPLOY_WORKFLOW_PATH,
        event: "push",
        head_branch: "main",
        head_sha: MAIN_SHA,
        status: "completed",
        conclusion: "failure",
        created_at: "2026-08-23T21:00:00Z",
      };
    },
    async getRunJobs(id, attempt = 1) {
      const ref = id === 900 ? MAIN_SHA : ROLLBACK_SHA;
      const smoke = id === 900 ? "failure" : "success";
      return [{ name: "deploy", run_id: id, run_attempt: attempt, head_sha: ref,
        status: "completed", conclusion: smoke === "success" ? "success" : "failure", steps: [
          { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: id === 900 ? "2026-08-23T21:00:00Z" : "2026-08-23T20:02:00Z" },
          { name: "Verify deployed site", conclusion: smoke },
          ...(smoke === "success" ? [{ name: `Record production smoke ${ref}/${id}/${attempt}`, conclusion: "success" }] : []),
        ] }];
    },
    async listDeployRuns() {
      return [{
        id: 850,
        run_attempt: 1,
        updated_at: "2026-08-23T20:05:00Z",
        name: pushTitle(ROLLBACK_SHA),
        display_title: pushTitle(ROLLBACK_SHA),
        workflow_id: DEPLOY_WORKFLOW_ID,
        path: DEPLOY_WORKFLOW_PATH,
        event: "push",
        head_branch: "main",
        head_sha: ROLLBACK_SHA,
        status: "completed",
        conclusion: "success",
        created_at: "2026-08-23T20:00:00Z",
      }, await api().getRun()];
    },
    ...overrides,
  };
}

// A partial rerun inherits build outputs even though its own attempt advances.
for (const mode of ["main-push", "verified-auto-merge", "verified-rollback"]) {
  const ref = mode === "verified-rollback" ? ROLLBACK_SHA : MAIN_SHA;
  const env = { GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "2", BUILT_REF: ref, BUILT_MODE: mode,
    BUILT_ARTIFACT: `github-pages-${ref}-123-1`, BUILT_ARTIFACT_ID: "400" };
  const read = async id => ({ id, name: env.BUILT_ARTIFACT, workflow_run: { id: 123 }, expired: false });
  await assert.rejects(verifyBuiltArtifact({ ref, mode }, env, read), /build/i);
  env.BUILT_ARTIFACT = `github-pages-${ref}-123-2`;
  env.BUILT_ARTIFACT_ID = "401";
  await verifyBuiltArtifact({ ref, mode }, env, read);
  for (const changed of [{ id: 400 }, { name: "github-pages" }, { expired: true }, { workflow_run: { id: 122 } }]) {
    await assert.rejects(verifyBuiltArtifact({ ref, mode }, env, async id => ({ ...await read(id), ...changed })), /artifact/i);
  }
}

assert.deepEqual(await authorizeDeployment({
  eventName: "push",
  event: { ref: "refs/heads/main", after: MAIN_SHA },
  api: api(),
}), { ok: true, ref: MAIN_SHA, mode: "main-push" });

assert.equal((await authorizeDeployment({
  eventName: "push",
  event: { ref: "refs/heads/feature", after: MAIN_SHA },
  api: api(),
})).ok, false);

const dispatchEvent = {
  action: "radulator-auto-merge-deploy",
  client_payload: { ref: MAIN_SHA, prNumber: 123, sourceHeadSha: HEAD_SHA },
};
assert.deepEqual(await authorizeDeployment({
  eventName: "repository_dispatch",
  event: dispatchEvent,
  api: api(),
}), { ok: true, ref: MAIN_SHA, mode: "verified-auto-merge" });

assert.equal((await authorizeDeployment({
  eventName: "repository_dispatch",
  event: dispatchEvent,
  api: api({ async getMainRef() { return { object: { sha: "d".repeat(40) } }; } }),
})).ok, false, "an arbitrary or stale repository-dispatch ref is rejected");

assert.equal((await authorizeDeployment({
  eventName: "repository_dispatch",
  event: dispatchEvent,
  api: api({ async getPr() { return { ...validPr, merged: false }; } }),
})).ok, false, "the dispatch must identify the exact merged PR");

const rollbackEvent = {
  action: "radulator-verified-rollback-deploy",
  client_payload: { ref: ROLLBACK_SHA, failedRunId: 900, sourceRunId: 850, sourceAttempt: 1, failedAttempt: 1 },
};
assert.deepEqual(await authorizeDeployment({
  eventName: "repository_dispatch",
  event: rollbackEvent,
  api: api(),
}), { ok: true, ref: ROLLBACK_SHA, mode: "verified-rollback", failedRunId: 900 });

assert.equal((await authorizeDeployment({
  eventName: "repository_dispatch",
  event: { ...rollbackEvent, client_payload: { ...rollbackEvent.client_payload, ref: MAIN_SHA } },
  api: api(),
})).ok, false, "manual workflow dispatch cannot choose a non-selected ref");

assert.equal((await authorizeDeployment({
  eventName: "workflow_dispatch",
  event: { inputs: { ref: ROLLBACK_SHA, rollback_of_run: "900" } },
  api: api(),
})).ok, false, "direct workflow dispatch is never an authorized deployment entrypoint");

{
  for (const override of [{ sourceAttempt: 2 }, { failedAttempt: 2 }]) {
    const result = await authorizeDeployment({ eventName: "repository_dispatch", api: api(),
      event: { ...rollbackEvent, client_payload: { ...rollbackEvent.client_payload, ...override } } });
    assert.equal(result.reasonCode, "ROLLBACK_SELECTION_MISMATCH");
  }
}

{
  const [prior] = await api().listDeployRuns();
  const retry = { ...prior, run_attempt: 2, status: "queued", conclusion: null };
  const client = api({
    async listDeployRuns() { return [retry, await api().getRun()]; },
    async getRun(id, attempt) {
      if (id === prior.id) {
        assert.equal(attempt, 1);
        return prior;
      }
      return api().getRun();
    },
    async getRunJobs(id, attempt) {
      if (id === prior.id && attempt === 2) return [];
      return api().getRunJobs(id);
    },
  });
  const authorize = () => authorizeDeployment({ eventName: "repository_dispatch", event: rollbackEvent, api: client });
  assert.equal((await authorize()).ok, true, "queued retry still permits the matching prior recovery source");
  client.getRunJobs = async (id, attempt) => {
    if (id !== prior.id) return api().getRunJobs(id);
    if (attempt === 2) return [];
    return [{ steps: [{ name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T21:02:00Z" }] }];
  };
  retry.updated_at = "2026-08-23T21:03:00Z";
  assert.equal((await authorize()).reasonCode, "ROLLBACK_SUPERSEDED", "a queued retry cannot hide a newer Pages write");
}

{
  // X passed and then failed a rerun. A verified rollback deployed B
  // under X's workflow head. If Y fails, recover B rather than X.
  const x = "d".repeat(40);
  const [old] = await api().listDeployRuns();
  const initial = { ...old, head_sha: x, id: 700, run_attempt: 2, conclusion: "failure" };
  const restored = { ...old, event: "repository_dispatch", head_sha: x,
    updated_at: "2026-08-23T20:45:00Z", display_title: `Deploy radulator-verified-rollback-deploy:${ROLLBACK_SHA}` };
  const deploy = { name: "deploy", status: "completed", conclusion: "success", steps: [
    { name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T20:40:00Z" },
    { name: "Verify deployed site", conclusion: "success" },
    { name: `Record production smoke ${ROLLBACK_SHA}/850/1`, conclusion: "success" },
  ] };
  const proof = [deploy, { name: "authorize", status: "completed", conclusion: "success",
    steps: [{ name: "Authorize immutable deployment source", conclusion: "success" }] }]
    .map(job => Object.assign(job, { head_sha: x, run_id: 850, run_attempt: 1 }));
  const client = api({
    async listDeployRuns() { return [initial, restored, await api().getRun()]; },
    async getRun(id, attempt) {
      if (id === 700) return { ...initial, run_attempt: attempt, conclusion: "success" };
      return api().getRun();
    },
    async getRunJobs(id, attempt) {
      if (id === 850) return proof;
      if (id === 700 && attempt === 2) return api().getRunJobs(900).then(jobs => {
        jobs[0].steps[0].completed_at = "2026-08-23T20:04:00Z";
        return jobs;
      });
      return api().getRunJobs(id);
    },
  });
  const selected = await handleRollbackRequest({ api: client, failedRunId: 900, failedAttempt: 1 });
  assert.equal(selected.ref, ROLLBACK_SHA);
  assert.equal(selected.sourceRunId, 850);
  assert.equal(selected.sourceAttempt, 1, "rollback source is bound to the verified restoration attempt");
  assert.equal(selected.failedAttempt, 1, "rollback request remains bound to the triggering failed attempt");
  const authorize = () => authorizeDeployment({ eventName: "repository_dispatch", event: rollbackEvent, api: client });
  assert.equal((await authorize()).ok, true);
  const receipt = deploy.steps.pop();
  for (const name of [`Record production smoke ${x}/850/1`, `Record production smoke ${ROLLBACK_SHA}/850/2`]) {
    deploy.steps.push({ ...receipt, name });
    assert.equal((await authorize()).ok, false);
    deploy.steps.pop();
  }
  assert.equal((await authorize()).ok, false);
}

{
  const newerRun = {
    id: 750,
    run_attempt: 2,
    updated_at: "2026-08-23T21:03:00Z",
    name: `Deploy radulator-auto-merge-deploy:${"d".repeat(40)}`,
    display_title: `Deploy radulator-auto-merge-deploy:${"d".repeat(40)}`,
    workflow_id: DEPLOY_WORKFLOW_ID,
    path: DEPLOY_WORKFLOW_PATH,
    event: "repository_dispatch",
    head_branch: "main",
    head_sha: "d".repeat(40),
    status: "completed",
    conclusion: "success",
    created_at: "2026-08-23T18:01:00Z",
  };
  const result = await authorizeDeployment({
    eventName: "repository_dispatch",
    event: rollbackEvent,
    api: api({
      async listDeployRuns() {
        return [...await api().listDeployRuns(), newerRun];
      },
      async getRunJobs(id) {
        if (id === 750) return [{ steps: [{ name: "Deploy to GitHub Pages", conclusion: "success", completed_at: "2026-08-23T21:02:00Z" }] }];
        return api().getRunJobs(id);
      },
    }),
  });
  assert.equal(result.reasonCode, "ROLLBACK_SUPERSEDED", "a newer actual Pages deployment supersedes rollback of an older failure");
}

{
  const newerPreDeployFailure = {
    id: 901,
    run_attempt: 1,
    updated_at: "2026-08-23T21:03:00Z",
    name: `Deploy radulator-auto-merge-deploy:${"d".repeat(40)}`,
    display_title: `Deploy radulator-auto-merge-deploy:${"d".repeat(40)}`,
    workflow_id: DEPLOY_WORKFLOW_ID,
    path: DEPLOY_WORKFLOW_PATH,
    event: "repository_dispatch",
    head_branch: "main",
    head_sha: "d".repeat(40),
    status: "completed",
    conclusion: "failure",
    created_at: "2026-08-23T21:01:00Z",
  };
  const result = await authorizeDeployment({
    eventName: "repository_dispatch",
    event: rollbackEvent,
    api: api({
      async listDeployRuns() {
        return [...await api().listDeployRuns(), newerPreDeployFailure];
      },
      async getRunJobs(id) {
        if (id === 901) return [{ name: "build", status: "completed", conclusion: "failure" }];
        return api().getRunJobs(id);
      },
    }),
  });
  assert.equal(result.ok, true, "a newer pre-deploy failure does not leave the live site newer than the rollback target");
}

{
  // A retry can obscure the triggering failure or an independent later run.
  // No-write retries allow recovery. A write or unknown outcome must stop it.
  for (const id of [900, 901]) {
    const failed = await api().getRun();
    const fullHistory = await api().listDeployRuns();
    const later = { ...failed, id, run_attempt: id === failed.id ? 2 : 1, updated_at: "2026-08-23T22:00:00Z" };
    let jobs = [{ name: "build", status: "completed", conclusion: "failure" }];
    const client = api({
      async getRun(runId, attempt) {
        if (runId === failed.id && attempt === 1) return failed;
        return runId === later.id ? later : failed;
      },
      async listDeployRuns() { return [later, ...fullHistory.filter(run => run.id !== id)]; },
      async getRunJobs(runId, attempt) {
        if (runId === id && attempt === later.run_attempt) return jobs;
        return api().getRunJobs(runId);
      },
    });
    const select = () => handleRollbackRequest({ api: client, failedRunId: 900, failedAttempt: 1 });
    const authorize = () => authorizeDeployment({ eventName: "repository_dispatch", event: rollbackEvent, api: client });
    assert.equal((await select()).failedAttempt, 1);
    assert.equal((await authorize()).ok, true);
    const deploy = { name: "deploy", status: "completed", conclusion: "failure", steps: [] };
    for (const missing of [[], [deploy], [{ ...deploy, steps: undefined }]]) {
      jobs = missing;
      await assert.rejects(select, /No prior successful/);
      assert.equal((await authorize()).reasonCode, "ROLLBACK_SELECTION_MISMATCH");
    }
    jobs = [deploy];
    deploy.steps = [{ name: "Deploy to GitHub Pages", conclusion: "skipped" }];
    assert.equal((await authorize()).ok, true);
    deploy.steps = [{ name: "Deploy to GitHub Pages", status: "queued", conclusion: null, started_at: null }];
    assert.equal((await authorize()).ok, false);
    if (id !== failed.id) {
      Object.assign(later, { status: "in_progress", conclusion: null });
      Object.assign(client, { currentRunId: id, currentAttempt: later.run_attempt });
      assert.equal((await authorize()).ok, true, "our own queued Pages step is still ahead of this check");
      jobs = [{ name: "authorize", status: "in_progress" }, { name: "deploy", status: "queued" }];
      assert.equal((await authorize()).ok, true, "initial authorization precedes our queued deploy job");
      jobs = [deploy];
    }
    for (const conclusion of ["failure", "cancelled", "timed_out", null, "success"]) {
      deploy.steps = [{ name: "Deploy to GitHub Pages", conclusion, completed_at: "2026-08-23T21:01:00Z" }];
      await assert.rejects(select, /No prior successful/);
      assert.equal((await authorize()).ok, false, `run ${id}, Pages outcome ${conclusion}`);
    }
  }
}

console.log("deployment authorization tests passed");
