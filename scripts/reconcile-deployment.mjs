#!/usr/bin/env node
import process from "node:process";
import { fileURLToPath } from "node:url";

import { countedPaged, githubRequest, paged } from "./independent-review-gate.mjs";
import { deploymentSourceRef } from "./deployment-run-identity.mjs";
import {
  publishedAt,
  deploymentAuthorizationSucceeded,
  loadRunJobs,
  liveSmokeFailed,
  liveSmokePassed,
} from "./select-rollback-deployment.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/;

const RETRY_COOLDOWN_MS = 30 * 60 * 1000;

export async function reconcileCurrentMainDeployment({ api, now = Date.now() }) {
  const mainRef = await api.getMainRef();
  const mainSha = mainRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "")) throw new Error("Current main ref is malformed.");

  const pullRefs = await api.listPullsForCommit(mainSha);
  const pullReadbacks = await Promise.all((pullRefs || [])
    .filter((pull) => Number.isSafeInteger(pull?.number) && pull.number > 0)
    .map((pull) => api.getPr(pull.number)));
  const candidates = pullReadbacks.filter((pr) =>
    pr?.merged && pr.state === "closed" && pr.base?.ref === "main" &&
    pr.merge_commit_sha === mainSha && SHA_PATTERN.test(pr.head?.sha || ""));
  if (candidates.length !== 1) {
    return { status: "not-auto-merge-main", mainSha, candidateCount: candidates.length };
  }

  const pr = candidates[0];
  const runs = await api.listDeployRunsForHead(mainSha);
  // listDeployRunsForHead is already scoped to deploy.yml. Do not require optional
  // workflow-run display metadata that can be omitted for repository_dispatch runs.
  const relevant = (runs || []).filter((run) => deploymentSourceRef(run) === mainSha);
  // A green workflow is not evidence about a later publication. Compare the
  // same attempt-specific Pages timestamps used by rollback, across all runs.
  const context = { mainSha, pr: pr.number };
  const uncertain = { ...context, status: "publication-uncertain" };
  const authorizedFailures = [];
  let latest = null;
  let tied = false;
  for (const run of relevant) {
    if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) return uncertain;
    let authorized = false;
    for (let attempt = run.run_attempt; attempt > 0; attempt--) {
      const jobs = await api.getRunJobs(run.id, attempt);
      authorized ||= deploymentAuthorizationSucceeded(jobs);
      const at = publishedAt(jobs);
      if (at === null) continue;
      if (!Number.isFinite(at)) return uncertain;
      if (!latest || at > latest.at) {
        latest = { run, attempt, at, jobs };
        tied = false;
      } else if (at === latest.at) {
        tied = true;
      }
      break; // Attempts of one run execute in order.
    }
    if (authorized) authorizedFailures.push(run);
  }
  if (tied) return uncertain;
  if (latest && liveSmokeFailed(latest.jobs)) {
    return { ...context, status: "rollback-required", failedRunId: latest.run.id, failedAttempt: latest.attempt };
  }
  if (relevant.some(run => run.status !== "completed")) return { ...context, status: "deployment-pending" };
  if (latest) {
    if (!liveSmokePassed(latest.jobs)) return uncertain;
    return { ...context, status: "already-satisfied", runId: latest.run.id, attempt: latest.attempt,
      ancillaryFailure: latest.run.conclusion !== "success" && latest.attempt === latest.run.run_attempt };
  }
  if (relevant.some(run => run.conclusion === "success")) return uncertain;
  if (authorizedFailures.length >= 3) {
    const last = Math.max(...authorizedFailures.map(run => Date.parse(run.updated_at || run.created_at || "")));
    if (!Number.isFinite(last) || now - last < RETRY_COOLDOWN_MS) {
      return { ...context, status: "retry-cooldown", attempts: authorizedFailures.length };
    }
  }

  const payload = { ref: mainSha, prNumber: pr.number, sourceHeadSha: pr.head.sha };
  const dispatched = await api.dispatchDeployment(payload);
  if (!dispatched?.accepted) throw new Error(`Deployment reconciliation dispatch was not accepted for ${mainSha}.`);
  return { status: "dispatched", mainSha, pr: pr.number };
}

function defaultApi(env) {
  const token = env.GITHUB_TOKEN || "";
  const repository = env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  return {
    getMainRef: () => githubRequest(token, `/repos/${repository}/git/ref/heads/main`),
    listPullsForCommit: (sha) => paged(token, `/repos/${repository}/commits/${sha}/pulls`),
    getPr: (number) => githubRequest(token, `/repos/${repository}/pulls/${number}`),
    listDeployRunsForHead: (sha) => countedPaged(
      token,
      `/repos/${repository}/actions/workflows/deploy.yml/runs?head_sha=${sha}`,
      "workflow_runs",
    ),
    getRunJobs: (id, attempt) => loadRunJobs(token, repository, id, attempt),
    dispatchDeployment: async (payload) => {
      await githubRequest(token, `/repos/${repository}/dispatches`, {
        method: "POST",
        body: JSON.stringify({ event_type: "radulator-auto-merge-deploy", client_payload: payload }),
      });
      return { accepted: true };
    },
  };
}

async function run(env = process.env) {
  const result = await reconcileCurrentMainDeployment({ api: defaultApi(env) });
  console.log(JSON.stringify(result));
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
