#!/usr/bin/env node
import { appendFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { countedPaged, githubRequest } from "./independent-review-gate.mjs";
import {
  DEPLOY_WORKFLOW_PATH,
  deploymentSourceRef,
  isTrustedDeploymentRun,
  isRollbackDeploymentRun,
  ROLLBACK_DEPLOY_EVENT,
  ROLLBACK_REQUEST_EVENT,
} from "./deployment-run-identity.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const DEFAULT_COMPLETION_ATTEMPTS = 20;
const DEFAULT_COMPLETION_DELAY_MS = 3_000;
// https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
const PAGES_TIMEOUT_MS = 10 * 60 * 1000;

function wait(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export function pagesDeploymentSucceeded(jobs) {
  const steps = (jobs || []).flatMap((job) => job.steps || []);
  return steps.some((step) => step.name === "Deploy to GitHub Pages" && step.conclusion === "success");
}

export function liveSmokeFailed(jobs) {
  const steps = (jobs || []).flatMap((job) => job.steps || []);
  return pagesDeploymentSucceeded(jobs) &&
    steps.some((step) => step.name === "Verify deployed site" && step.conclusion === "failure");
}

export function liveSmokePassed(jobs) {
  const steps = (jobs || []).flatMap((job) => job.steps || []);
  return pagesDeploymentSucceeded(jobs) &&
    steps.some((step) => step.name === "Verify deployed site" && step.conclusion === "success");
}

export function deploymentAuthorizationSucceeded(jobs) {
  const steps = (jobs || []).flatMap((job) => job.steps || []);
  return steps.some((step) =>
    step.name === "Authorize immutable deployment source" && step.conclusion === "success");
}

export function verifiedJob(jobs, name, verify) {
  const matches = jobs.filter(job => job.name === name);
  return matches.length === 1 && matches[0].status === "completed" &&
    matches[0].conclusion === "success" && verify(matches);
}

export function smokeReceiptRef(jobs, run) {
  const receipts = jobs.filter(job => job.name === "deploy").flatMap(job => job.steps || [])
    .filter(step => step.name?.startsWith("Record production smoke "));
  if (receipts.length !== 1 || receipts[0].conclusion !== "success") return null;
  const match = /^Record production smoke ([0-9a-f]{40})\/(\d+)\/(\d+)$/.exec(receipts[0].name);
  return match && match[2] === String(run.id) && match[3] === String(run.run_attempt) ? match[1] : null;
}

// Only the optional search ping may fail after a verified publication.
// Require the attempt-bound receipt even for ordinary pushes on this path.
export function indexingOnlyFailure(run, jobs) {
  if (run.status !== "completed" || run.conclusion !== "failure" || !Array.isArray(jobs)) return false;
  const ref = smokeReceiptRef(jobs, run);
  const deploy = jobs.filter(job => job.name === "deploy");
  if (!ref || (isRollbackDeploymentRun(run)
    ? run.display_title !== `Deploy ${ROLLBACK_DEPLOY_EVENT}:${ref}`
    : deploymentSourceRef(run) !== ref)) return false;
  if (deploy.length !== 1 || deploy[0].conclusion !== "failure" || !liveSmokePassed(deploy) ||
      !verifiedJob(jobs, "authorize", deploymentAuthorizationSucceeded) ||
      jobs.some(job => job.run_id !== run.id || job.run_attempt !== run.run_attempt ||
        job.head_sha !== run.head_sha || job.status !== "completed" ||
        (job !== deploy[0] && !["success", "skipped"].includes(job.conclusion)))) return false;
  const steps = deploy[0].steps;
  const receipt = steps.findIndex(step => step.name?.startsWith("Record production smoke "));
  const pages = steps.findIndex(step => step.name === "Deploy to GitHub Pages");
  const smoke = steps.findIndex(step => step.name === "Verify deployed site");
  const failed = steps.filter(step => !["success", "skipped"].includes(step.conclusion));
  return failed.length === 1 && failed[0].name === "Ping search indexes" && failed[0].conclusion === "failure" &&
    pages < smoke && smoke < receipt && receipt < steps.indexOf(failed[0]);
}

function publicationRef(run, jobs) {
  if (!isRollbackDeploymentRun(run)) return deploymentSourceRef(run);
  // A rollback runs on main but publishes a different tree. Only its
  // authorized, smoke-tested receipt can establish the restored SHA.
  const ref = smokeReceiptRef(jobs, run);
  if (!ref || run.display_title !== `Deploy ${ROLLBACK_DEPLOY_EVENT}:${ref}` ||
      jobs.some(job => job.run_id !== run.id || job.run_attempt !== run.run_attempt || job.head_sha !== run.head_sha) ||
      !verifiedJob(jobs, "authorize", deploymentAuthorizationSucceeded) ||
      !verifiedJob(jobs, "deploy", liveSmokePassed)) return null;
  return ref;
}

export function servingAttemptMatches(serving, ref, runId, attempt) {
  return serving?.ok === true && serving.status === 200 &&
    serving.data?.schema === "radulator-pages/v1" && serving.data.sha === ref &&
    serving.data.runId === runId && serving.data.attempt === attempt;
}

function matchesServingIdentity({ run, attempt, jobs, ref }, marker, serving) {
  return validAttempt(run.id, attempt) && run.run_attempt === attempt && run.status === "completed" &&
    jobs.every(job => job.run_id === run.id && job.run_attempt === attempt && job.head_sha === run.head_sha) &&
    verifiedJob(jobs, "authorize", deploymentAuthorizationSucceeded) &&
    marker?.ok === true && marker.status === 200 &&
    marker.data?.schema === "radulator-release/v1" && marker.data.sha === ref &&
    servingAttemptMatches(serving, ref, run.id, attempt);
}

export function livePublicationMatches(publication, marker, serving) {
  const { run, jobs, ref } = publication;
  return matchesServingIdentity(publication, marker, serving) &&
    smokeReceiptRef(jobs, run) === ref &&
    ((run.conclusion === "success" && verifiedJob(jobs, "deploy", liveSmokePassed)) ||
      indexingOnlyFailure(run, jobs));
}

// Failed smoke has no successful receipt. Bind the failure to the exact
// serving attempt and exclude restorations from recursive rollback.
export function liveFailureMatches(publication, marker, serving) {
  const { run, jobs, ref } = publication;
  const deploy = jobs.filter(job => job.name === "deploy");
  return deploymentSourceRef(run) === ref && run.conclusion === "failure" &&
    matchesServingIdentity(publication, marker, serving) && deploy.length === 1 &&
    deploy[0].status === "completed" && deploy[0].conclusion === "failure" && liveSmokeFailed(deploy);
}

// All three readers share this contract. A timestamp proves a write, null
// proves no write, and NaN means we cannot safely choose a publication.
function publishedAt(jobs, run, attempt, current = false) {
  const pages = jobs.flatMap(job => job.steps || []).filter(step => step.name === "Deploy to GitHub Pages");
  const active = attempt === run.run_attempt && run.status !== "completed";
  if (pages.length > 1) return NaN;
  if (pages.length) {
    const [step] = pages;
    if (step.conclusion === "skipped") return null;
    // The rollback authorizer itself runs before this step under the Pages lock.
    if (active && current && !step.started_at && !step.conclusion &&
        ["queued", "pending"].includes(step.status)) return null;
    return step.conclusion === "success" ? Date.parse(step.completed_at) : NaN;
  }
  const deploy = jobs.filter(job => job.name === "deploy");
  if (deploy.length) {
    if (deploy.length !== 1) return NaN;
    if (active && current && deploy[0].status === "queued") return null;
    return deploy[0].conclusion === "skipped" ? null : NaN;
  }
  if (active && (current || ["queued", "pending", "waiting", "requested"].includes(run.status))) return null;
  if (attempt > 1 && jobs.length === 1 && jobs[0].name === "request-rollback" &&
      jobs[0].status === "completed") return null;
  return jobs.some(job => ["authorize", "build"].includes(job.name) &&
    ["failure", "cancelled", "timed_out"].includes(job.conclusion)) ? null : NaN;
}

// The Pages lock serializes writes but does not revoke a queued request.
// Restoration leaves main at the failed SHA. Check every prior ordinary
// attempt, including those hidden by a build-only retry of this same run.
export async function safeMainRetry(ref, api) {
  const [main, runs] = await Promise.all([api.getMainRef(), api.listDeployRunsForHead(ref)]);
  const current = runs.find(run => run.id === api.currentRunId);
  if (main?.object?.sha !== ref || !current || current.run_attempt !== api.currentAttempt ||
      deploymentSourceRef(current) !== ref || current.status !== "in_progress") return false;
  for (const run of runs) {
    if (!isTrustedDeploymentRun(run, current.workflow_id) || run.head_sha !== ref ||
        !validAttempt(run.id, run.run_attempt)) return false;
    if (isRollbackDeploymentRun(run)) continue;
    if (deploymentSourceRef(run) !== ref) return false;
    const prior = run.id === current.id ? run.run_attempt - 1 : run.run_attempt;
    for (let attempt = prior; attempt > 0; attempt--) {
      const jobs = await api.getRunJobs(run.id, attempt);
      if (jobs.some(job => job.run_id !== run.id || job.run_attempt !== attempt || job.head_sha !== ref)) return false;
      const at = publishedAt(jobs, run, attempt);
      if (at === null) continue;
      const attemptRun = attempt === run.run_attempt ? run : { ...run, run_attempt: attempt };
      if (!Number.isFinite(at) || liveSmokeFailed(jobs) || !liveSmokePassed(jobs) ||
          !verifiedJob(jobs, "authorize", deploymentAuthorizationSucceeded) ||
          smokeReceiptRef(jobs, attemptRun) !== ref) return false;
    }
  }
  return true;
}

// A failed action might have submitted Pages before losing its response.
// Its job end is not the write end: the Pages timeout is the upper bound.
function failedPagesEnd(jobs, now) {
  const deploy = jobs.filter(job => job.name === "deploy");
  const [job] = deploy;
  if (deploy.length !== 1 || job.status !== "completed" || job.conclusion !== "failure") return NaN;
  const pages = (job.steps || []).filter(step => step.name === "Deploy to GitHub Pages");
  const end = Date.parse(job.completed_at);
  if (pages.length !== 1 || pages[0].conclusion !== "failure" ||
      !(Date.parse(pages[0].completed_at) <= end && end + PAGES_TIMEOUT_MS < now)) return NaN;
  return end + PAGES_TIMEOUT_MS;
}

// Admission and reconciliation must agree on the last actual Pages write.
// Workflow update time includes later retries that never reached Pages.
export async function readPublicationHistory(runs, api, now = Date.now()) {
  const authorizedFailures = [];
  let latest = null;
  let failedThrough = -Infinity;
  let tied = false;
  for (const run of runs) {
    if (!validAttempt(run.id, run.run_attempt) || (run.status === "completed" && !run.conclusion)) return null;
    let authorized = false;
    for (let attempt = run.run_attempt; attempt > 0; attempt--) {
      const jobs = await api.getRunJobs(run.id, attempt);
      if (!Array.isArray(jobs)) return null;
      if (jobs.some(job => job.run_id !== run.id || job.run_attempt !== attempt || job.head_sha !== run.head_sha)) return null;
      authorized ||= deploymentAuthorizationSucceeded(jobs);
      if (!jobs.length && attempt === run.run_attempt && run.status !== "completed") continue;
      const at = publishedAt(jobs, run, attempt);
      if (at === null) continue;
      if (!Number.isFinite(at)) {
        const end = failedPagesEnd(jobs, now);
        if (!Number.isFinite(end)) return null;
        failedThrough = Math.max(failedThrough, end);
        break;
      }
      const publication = { run, attempt, at, jobs };
      if (!latest || at > latest.at) {
        latest = publication;
        tied = false;
      } else if (at === latest.at) {
        tied = true;
      }
      break; // Attempts of one run execute in order.
    }
    if (authorized && deploymentSourceRef(run)) authorizedFailures.push(run);
  }
  if (tied || (!latest && Number.isFinite(failedThrough))) return null;
  const pending = runs.some(run => run.status !== "completed");
  if (!latest) return { authorizedFailures, pending };

  // Resolve the publishing attempt rather than the outcome of a later retry.
  // Read the public markers last, after all uncertainty windows have closed.
  const { jobs, attempt } = latest;
  const run = attempt === latest.run.run_attempt ? latest.run :
    await publicationAttempt(latest, api, latest.run.workflow_id);
  if (!run) return null;
  const ref = indexingOnlyFailure(run, jobs) ? smokeReceiptRef(jobs, run) : publicationRef(run, jobs);
  if (!ref || !api.getReleaseMarker) return null;
  if (Number.isFinite(failedThrough)) {
    const step = jobs.flatMap(job => job.steps || []).find(step => step.name === "Deploy to GitHub Pages");
    const start = Date.parse(step?.started_at);
    // An overlapping attempt must be an independent, later deployment.
    // Time alone never resolves the overlap. Require live proof below.
    if (!(failedThrough - PAGES_TIMEOUT_MS < start && start <= latest.at)) return null;
  }
  const [marker, serving] = await Promise.all([api.getReleaseMarker(ref), api.getReleaseMarker("deployment")]);
  const publication = { run, attempt, jobs, ref };
  if (liveFailureMatches(publication, marker, serving)) return { failed: publication, pending };
  if (!livePublicationMatches(publication, marker, serving)) return null;
  return { live: publication, pending, marker, serving };
}

async function publicationAttempt({ run, attempt }, api, workflowId) {
  const source = attempt === run.run_attempt ? run : await api.getRun(run.id, attempt);
  return isTrustedDeploymentRun(source, workflowId) && source.id === run.id &&
    source.run_attempt === attempt && source.head_sha === run.head_sha && source.event === run.event &&
    source.head_branch === run.head_branch && source.display_title === run.display_title ? source : null;
}

// A rerun keeps its original run ID and creation time. Compare actual Pages
// writes, including earlier attempts hidden by a failed partial rerun.
export async function selectLastGoodDeployment(failed, runs, api, workflowId) {
  if (!isTrustedDeploymentRun(failed, workflowId) || !deploymentSourceRef(failed) ||
      failed.status !== "completed" || failed.conclusion !== "failure") return null;
  const failedJobs = await api.getRunJobs(failed.id, failed.run_attempt);
  if (!liveSmokeFailed(failedJobs)) return null;
  const failedAt = publishedAt(failedJobs, failed, failed.run_attempt);
  if (!Number.isFinite(failedAt)) return null;
  let selected = null;
  let latest = -Infinity;
  let unresolvedThrough = -Infinity;
  let selectedStart;
  const history = runs.filter(run => (run.id !== failed.id || run.run_attempt > failed.run_attempt) &&
    isTrustedDeploymentRun(run, workflowId) &&
    (run.head_branch === "main" || deploymentSourceRef(run) || isRollbackDeploymentRun(run)));
  if (history.some(run => !Number.isFinite(Date.parse(run.updated_at)))) return null;
  history.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  for (const run of history) {
    // Use update time only as an upper bound. A queued rerun can hide a
    // completed publication and a failed retry does not erase a prior success.
    if (Date.parse(run.updated_at) + PAGES_TIMEOUT_MS < latest) break;
    if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) return null;
    const after = run.id === failed.id ? failed.run_attempt : 0;
    for (let attempt = run.run_attempt; attempt > after; attempt--) {
      const jobs = await api.getRunJobs(run.id, attempt);
      const current = run.id === api.currentRunId && attempt === api.currentAttempt;
      const at = publishedAt(jobs, run, attempt, current);
      if (at === null) continue;
      if (!Number.isFinite(at)) {
        // Archived successful jobs can outlive their step logs. Their end
        // time is only an upper bound, never proof of a safe source or skip.
        const deploy = jobs.filter(job => job.name === "deploy");
        const [job] = deploy;
        if (run.id === failed.id || deploy.length !== 1 || job.steps?.length ||
            job.status !== "completed" || job.conclusion !== "success" ||
            job.run_id !== run.id || job.run_attempt !== attempt || job.head_sha !== run.head_sha ||
            !Number.isFinite(Date.parse(job.completed_at))) return null;
        unresolvedThrough = Math.max(unresolvedThrough, Date.parse(job.completed_at) + PAGES_TIMEOUT_MS);
        break;
      }
      if (run.id === failed.id || at >= failedAt) return { superseded: true };
      if (at === latest) return null;
      if (at < latest) break;
      if (!liveSmokePassed(jobs)) continue;
      const source = await publicationAttempt({ run, attempt }, api, workflowId);
      if (!source) return null;
      if (source.status !== "completed") continue;
      const ancillary = indexingOnlyFailure(source, jobs);
      if (source.conclusion !== "success" && !ancillary) continue;
      const ref = ancillary ? smokeReceiptRef(jobs, source) : publicationRef(source, jobs);
      if (!ref) return null;
      if (ref === failed.head_sha) continue;
      latest = at;
      const pages = jobs.flatMap(job => job.steps || []).find(step => step.name === "Deploy to GitHub Pages");
      selectedStart = Date.parse(pages?.started_at);
      selected = {
        ref, sourceRunId: source.id, sourceAttempt: attempt,
        failedRunId: failed.id, failedAttempt: failed.run_attempt, failedSha: failed.head_sha,
      };
      break;
    }
  }
  if (Number.isFinite(unresolvedThrough) && !(unresolvedThrough < selectedStart && selectedStart <= latest)) return null;
  return selected;
}

export function loadDeploymentRuns(token, repository, request = githubRequest) {
  // Avoid the 1,000-result limit on filtered workflow searches.
  return countedPaged(token, `/repos/${repository}/actions/workflows/deploy.yml/runs`, "workflow_runs", request);
}

export async function loadRunJobs(token, repository, runId, attempt, request = githubRequest) {
  if (![runId, attempt].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error("Invalid deployment attempt.");
  const jobs = await countedPaged(token, `/repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs`, "jobs", request);
  if (jobs.some(job => job.run_id !== runId || job.run_attempt !== attempt)) throw new Error("Deployment job attempt mismatch.");
  return jobs;
}

export async function dispatchRollbackDeployment(token, repository, selected, request = githubRequest) {
  if (
    !SHA_PATTERN.test(selected?.ref || "") ||
    ![selected.sourceRunId, selected.sourceAttempt, selected.failedRunId, selected.failedAttempt]
      .every(n => Number.isSafeInteger(n) && n > 0)
  ) throw new Error("Rollback selection is malformed and cannot be dispatched.");
  await request(token, `/repos/${repository}/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      event_type: ROLLBACK_DEPLOY_EVENT,
      client_payload: {
        ref: selected.ref,
        sourceRunId: selected.sourceRunId,
        sourceAttempt: selected.sourceAttempt,
        failedRunId: selected.failedRunId,
        failedAttempt: selected.failedAttempt,
      },
    }),
  });
  return { accepted: true, eventType: ROLLBACK_DEPLOY_EVENT };
}

function validAttempt(id, attempt) {
  return [id, attempt].every(n => Number.isSafeInteger(n) && n > 0);
}

export async function dispatchRollbackRequest(token, repository, failedRunId, failedAttempt, request = githubRequest) {
  if (!token || !repository.includes("/") || !validAttempt(failedRunId, failedAttempt)) {
    throw new Error("Token, repository, and a failed run ID and attempt are required for a rollback request.");
  }
  await request(token, `/repos/${repository}/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      event_type: ROLLBACK_REQUEST_EVENT,
      client_payload: { failedRunId, failedAttempt },
    }),
  });
  return { accepted: true, eventType: ROLLBACK_REQUEST_EVENT, failedRunId, failedAttempt };
}

export async function waitForCompletedDeploymentRun(getRun, runId, {
  attempts = DEFAULT_COMPLETION_ATTEMPTS,
  delayMs = DEFAULT_COMPLETION_DELAY_MS,
  wait: waitImpl = wait,
} = {}) {
  if (typeof getRun !== "function" || !Number.isSafeInteger(runId) || runId <= 0) {
    throw new Error("A deployment-run reader and positive run ID are required.");
  }
  if (!Number.isSafeInteger(attempts) || attempts < 1 || !Number.isFinite(delayMs) || delayMs < 0) {
    throw new Error("Deployment completion polling bounds are malformed.");
  }
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const run = await getRun(runId);
    if (run?.id !== runId || typeof run.status !== "string") {
      throw new Error(`Deployment run ${runId} readback is malformed.`);
    }
    if (run.status === "completed") return run;
    if (attempt < attempts && delayMs) await waitImpl(delayMs);
  }
  throw new Error(`Deployment run ${runId} did not complete within the rollback polling window.`);
}

export async function readRollbackSelection(api, failedRunId, failedAttempt, completionOptions) {
  if (!api || !validAttempt(failedRunId, failedAttempt)) return null;
  const workflow = await api.getDeployWorkflow();
  if (workflow?.path !== DEPLOY_WORKFLOW_PATH) return null;
  const failed = await waitForCompletedDeploymentRun(
    id => api.getRun(id, failedAttempt), failedRunId, completionOptions,
  );
  if (failed.run_attempt !== failedAttempt) return null;
  const runs = await api.listDeployRuns();
  const latest = runs.find(run => run.id === failedRunId);
  if (!isTrustedDeploymentRun(latest, workflow.id) || latest.head_sha !== failed.head_sha ||
      !Number.isSafeInteger(latest.run_attempt) || latest.run_attempt < failedAttempt) return null;
  return selectLastGoodDeployment(failed, runs, api, workflow.id);
}

export async function handleRollbackRequest({ api, failedRunId, failedAttempt, dispatch = false, completionOptions = {} }) {
  const selected = await readRollbackSelection(api, failedRunId, failedAttempt, completionOptions);
  if (!selected || selected.superseded) throw new Error(`No prior successful main deployment can roll back failed run ${failedRunId}.`);
  if (dispatch) {
    const dispatched = await api.dispatchRollback(selected);
    if (!dispatched?.accepted) throw new Error(`Rollback dispatch was not accepted for failed run ${failedRunId}.`);
  }
  return selected;
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : null;
}

export function defaultRollbackApi(token, repository) {
  return {
    getDeployWorkflow: () => githubRequest(token, `/repos/${repository}/actions/workflows/deploy.yml`),
    getRun: (runId, attempt) => githubRequest(token,
      `/repos/${repository}/actions/runs/${runId}` + (attempt ? `/attempts/${attempt}` : "")),
    getRunJobs: (runId, attempt) => loadRunJobs(token, repository, runId, attempt),
    listDeployRuns: () => loadDeploymentRuns(token, repository),
    dispatchRollback: (selected) => dispatchRollbackDeployment(token, repository, selected),
  };
}

async function run() {
  const token = process.env.GITHUB_TOKEN || "";
  const repository = process.env.GITHUB_REPOSITORY || "";
  const failedRunId = Number(argument("--failed-run-id"));
  const failedAttempt = Number(process.env.FAILED_ATTEMPT);
  if (!token || !repository.includes("/") || !validAttempt(failedRunId, failedAttempt)) {
    throw new Error("GITHUB_TOKEN, GITHUB_REPOSITORY, and a positive --failed-run-id and FAILED_ATTEMPT are required.");
  }
  if (process.argv.includes("--request")) {
    const requested = await dispatchRollbackRequest(token, repository, failedRunId, failedAttempt);
    console.log(JSON.stringify(requested));
    return requested;
  }

  const selected = await handleRollbackRequest({
    api: defaultRollbackApi(token, repository),
    failedRunId, failedAttempt,
    dispatch: process.argv.includes("--dispatch"),
  });

  const output = argument("--output");
  if (output) await writeFile(output, `${JSON.stringify(selected, null, 2)}\n`, "utf8");
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `ref=${selected.ref}\nsource_run_id=${selected.sourceRunId}\nfailed_run_id=${selected.failedRunId}\n`, "utf8");
  }
  console.log(JSON.stringify(selected));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
