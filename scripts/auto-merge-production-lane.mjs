import { randomUUID } from "node:crypto";
import {
  DEPLOY_WORKFLOW_PATH,
  ROLLBACK_DEPLOY_EVENT,
  deploymentSourceRef,
  isTrustedDeploymentRun,
} from "./deployment-run-identity.mjs";
import {
  deploymentAuthorizationSucceeded,
  liveSmokePassed,
} from "./select-rollback-deployment.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const RELEASE_MARKER_SCHEMA = "radulator-release/v1";
const PRODUCTION_BASE_URL = "https://radulator.com";
const ACTIVE_WORKFLOW_STATUSES = ["requested", "waiting", "pending", "queued", "in_progress"];

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

function deploymentRunSort(left, right) {
  const time = Date.parse(right.created_at || 0) - Date.parse(left.created_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

// Workflow lists are sorted by creation, so a completed rerun of an older
// workflow can be invisible there. The active Pages environment receipt
// names the exact job that deployed, including its unique attempt-specific ID.
function matchesPagesWrite(repository, pages, run, jobs, mainSha) {
  const { deployment, status } = pages || {};
  const bot = (row) => row?.creator?.id === 41898282 && row.creator.login === "github-actions[bot]";
  const writers = jobs.filter(job => job.name === "deploy");
  const job = writers[0];
  if (!repository || writers.length !== 1 || !Number.isSafeInteger(job.id) || job.id < 1 ||
      job.status !== "completed" || job.conclusion !== "success" || !liveSmokePassed(writers)) return false;
  const url = `https://github.com/${repository}/actions/runs/${run.id}/job/${job.id}`;
  return job.html_url === url && bot(deployment) && bot(status) &&
    Number.isSafeInteger(deployment.id) && deployment.id > 0 && deployment.environment === "github-pages" &&
    deployment.task === "deploy" && deployment.sha === mainSha && deployment.ref === "main" &&
    status.deployment_url === `https://api.github.com/repos/${repository}/deployments/${deployment.id}` &&
    status.environment === "github-pages" && status.state === "success" && status.log_url === url &&
    status.environment_url === `${PRODUCTION_BASE_URL}/`;
}

export function evaluateProductionSingleFlight(evidence) {
  const { pr, mainRef, developRef, comparison } = evidence;
  const mainSha = mainRef?.object?.sha;
  const developSha = developRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "") || !SHA_PATTERN.test(developSha || "")) {
    return blocked("PRODUCTION_REF_MALFORMED", "Current main/develop refs are unavailable or malformed.");
  }
  if (pr?.baseRef !== "develop" || pr.baseSha !== developSha) {
    return blocked("DEVELOP_BASE_DRIFT", "Feature PR is not based on the exact current develop head.");
  }
  // GitHub compares develop...main. An unreadable comparison must never
  // grant the remediation exception intended for known, unreleased content.
  const { ahead_by: ahead, behind_by: behind, merge_base_commit: common } = comparison || {};
  const expected = ahead ? (behind ? "diverged" : "ahead") : (behind ? "behind" : "identical");
  if (!Number.isSafeInteger(ahead) || ahead < 0 || !Number.isSafeInteger(behind) || behind < 0 ||
      comparison.status !== expected || comparison.total_commits !== ahead ||
      comparison.base_commit?.sha !== developSha || !SHA_PATTERN.test(common?.sha || "") ||
      (common.sha === developSha) !== (behind === 0) || (common.sha === mainSha) !== (ahead === 0) ||
      (ahead > 0 && comparison.commits?.at(-1)?.sha !== mainSha)) {
    return blocked("DEVELOP_COMPARISON_UNVERIFIED", "Develop comparison does not bind the current protected refs.");
  }
  const developReleased = behind === 0;
  const releaseRemediation = (pr.labels || []).includes("release-remediation");
  if (!developReleased && !releaseRemediation) {
    return blocked(
      "UNRELEASED_DEVELOP_HEAD",
      "Current develop is not contained in current main; finish the active production release first.",
    );
  }
  const deployment = evaluateMainDeployment(pr.repositoryFullName, mainSha, evidence);
  if (!deployment.ok) return deployment;
  return {
    ok: true,
    reasonCode: developReleased
      ? "PRODUCTION_LANE_OPEN"
      : "PRODUCTION_REMEDIATION_LANE_OPEN",
    mainSha,
    developSha,
    deployRunId: deployment.deployRunId,
  };
}

function evaluateMainDeployment(repository, mainSha, {
  deployWorkflow, deployRun, latestDeploy, pages, deploymentIdle, deployJobs, marker,
}) {
  if (
    !Number.isSafeInteger(deployWorkflow?.id) || deployWorkflow.id <= 0 ||
    deployWorkflow.path !== DEPLOY_WORKFLOW_PATH ||
    deployWorkflow.state !== "active"
  ) {
    return blocked("DEPLOY_WORKFLOW_IDENTITY_MISMATCH", "Trusted deployment workflow identity is unavailable.");
  }
  if (
    !deployRun ||
    !isTrustedDeploymentRun(deployRun, deployWorkflow.id) ||
    deploymentSourceRef(deployRun) !== mainSha
  ) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_MISSING", "No trusted deployment attempt binds the exact current main SHA.");
  }
  if (deployRun.status !== "completed") {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE", "The newest exact-main deployment attempt is not complete.");
  }
  if (deploymentIdle !== true || latestDeploy?.id !== deployRun.id || !Number.isSafeInteger(deployRun.run_attempt) ||
      deployRun.run_attempt < 1 || latestDeploy.run_attempt !== deployRun.run_attempt ||
      !isTrustedDeploymentRun(latestDeploy, deployWorkflow.id) || deploymentSourceRef(latestDeploy) !== mainSha ||
      latestDeploy.status !== "completed" || latestDeploy.conclusion !== "success" || deployRun.conclusion !== "success") {
    return blocked("MAIN_DEPLOYMENT_SUPERSEDED", "The most recent production deployment must serve this protected main.");
  }
  if (!Array.isArray(deployJobs) || !deployJobs.length ||
      deployJobs.some(job => job.run_id !== deployRun.id || job.run_attempt !== deployRun.run_attempt || job.head_sha !== mainSha)) {
    return blocked("DEPLOYMENT_ATTEMPT_MISMATCH", "Deployment jobs must bind the reviewed main, run and attempt.");
  }
  if (!deploymentAuthorizationSucceeded(deployJobs)) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_AUTHORIZED", "The newest exact-main deployment lacks successful authorization.");
  }
  if (!liveSmokePassed(deployJobs)) {
    return blocked("CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING", "The newest exact-main deployment lacks successful Pages and live smoke proof.");
  }
  if (!matchesPagesWrite(repository, pages, deployRun, deployJobs, mainSha)) {
    return blocked("PAGES_WRITE_UNVERIFIED", "The active Pages deployment does not match this exact deploy job and attempt.");
  }
  if (
    marker?.ok !== true || marker.status !== 200 ||
    marker.data?.schema !== RELEASE_MARKER_SCHEMA || marker.data?.sha !== mainSha
  ) {
    return blocked("CURRENT_MAIN_MARKER_MISMATCH", "Production does not serve the exact current-main release marker.");
  }
  return {
    ok: true,
    mainSha,
    deployRunId: deployRun.id,
    deploymentId: pages.deployment.id,
    attempt: deployRun.run_attempt,
    logUrl: pages.status.log_url,
  };
}

// Verify only what is live. This receipt cannot establish develop admission.
export async function probeMainDeployment(api, repository) {
  const [mainRef, deployWorkflow] = await Promise.all([api.getRef("main"), api.getDeployWorkflow()]);
  const mainSha = mainRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "")) {
    return blocked("PRODUCTION_REF_MALFORMED", "Current main ref is unavailable or malformed.");
  }
  const attempt = await loadDeploymentAttempt(api, mainSha, deployWorkflow);
  return evaluateMainDeployment(repository, mainSha, {
    deployWorkflow, ...attempt, ...await loadDeploymentActivity(api, mainSha, deployWorkflow),
  });
}

export async function loadProductionSingleFlightEvidence(api, pr) {
  const [mainRef, developRef, deployWorkflow] = await Promise.all([
    api.getRef("main"),
    api.getRef("develop"),
    api.getDeployWorkflow(),
  ]);
  const mainSha = mainRef?.object?.sha;
  const developSha = developRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "") || !SHA_PATTERN.test(developSha || "")) {
    return {
      pr, mainRef, developRef, deployWorkflow,
      comparison: null, deployRun: null, deployJobs: [], marker: null,
    };
  }
  const [comparison, attempt] = await Promise.all([
    api.compare(developSha, mainSha),
    loadDeploymentAttempt(api, mainSha, deployWorkflow),
  ]);
  return {
    pr, mainRef, developRef, comparison,
    deployWorkflow, ...attempt, ...await loadDeploymentActivity(api, mainSha, deployWorkflow),
  };
}

async function loadDeploymentAttempt(api, mainSha, deployWorkflow) {
  const [deployRuns, marker] = await Promise.all([
    api.listDeployRuns(mainSha),
    api.getReleaseMarker(mainSha),
  ]);
  const trustedRuns = (deployRuns || []).filter((run) =>
    isTrustedDeploymentRun(run, deployWorkflow?.id) &&
    deploymentSourceRef(run) === mainSha).sort(deploymentRunSort);
  const deployRun = trustedRuns[0] || null;
  const deployJobs = Number.isSafeInteger(deployRun?.run_attempt) && deployRun.run_attempt > 0
    ? await api.getRunJobs(deployRun.id, deployRun.run_attempt) : [];
  return { deployRun, deployJobs, marker };
}

// Only a proven rejection at authorization can be ignored. A failed run
// may have deployed before its smoke failed. Inspect every original attempt.
function deniedBeforeWrite(jobs, run, attempt) {
  if (jobs.length !== 4 || new Set(jobs.map(j => j.id)).size !== 4 ||
      jobs.some(j => !Number.isSafeInteger(j.id) || j.id <= 0 || j.run_id !== run.id ||
        j.run_attempt !== attempt || j.head_sha !== run.head_sha || j.status !== "completed" || !Array.isArray(j.steps))) return false;
  const auth = jobs.find(j => j.name === "authorize");
  const steps = auth?.steps.filter(s => s.name === "Authorize immutable deployment source");
  return auth?.conclusion === "failure" && steps.length === 1 && steps[0].conclusion === "failure" &&
    ["build", "deploy", "request-rollback"].every(name =>
      jobs.some(j => j.name === name && j.conclusion === "skipped" && j.steps.length === 0));
}

async function loadDeploymentActivity(api, mainSha, workflow) {
  // A rerun keeps its original creation date and can be active behind the
  // newest-created run. Read both views after collecting the attempt's jobs.
  const [latestDeploy, deploymentIdle, pages] = await Promise.all([
    api.getLatestDeployment(mainSha, workflow?.id), api.noActiveDeployments(), api.getPagesWrite(),
  ]);
  return { latestDeploy, deploymentIdle, pages };
}

export function productionLaneApi(owner, repo, request, paged, fetchImpl = fetch) {
  return {
    getRef: (branch) => request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`),
    compare: (baseSha, headSha) => request(`/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`),
    getDeployWorkflow: () => request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml`),
    getLatestDeployment: async (mainSha, workflowId) => {
      const list = await request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?per_page=10`);
      const runs = list.workflow_runs;
      if (!Array.isArray(runs) || !Number.isSafeInteger(list.total_count) ||
          runs.length !== Math.min(10, list.total_count) || new Set(runs.map(r => r.id)).size !== runs.length) return null;
      let budget = 10;
      for (const run of runs) {
        const prefix = `Deploy ${ROLLBACK_DEPLOY_EVENT}:`;
        if (!isTrustedDeploymentRun(run, workflowId) || run.head_sha !== mainSha ||
            run.event !== "repository_dispatch" || run.head_branch !== "main" ||
            !run.display_title?.startsWith(prefix) || !SHA_PATTERN.test(run.display_title.slice(prefix.length)) ||
            run.status !== "completed" || run.conclusion !== "failure") return run;
        if (!Number.isSafeInteger(run.id) || run.id <= 0 || !Number.isSafeInteger(run.run_attempt) ||
            run.run_attempt < 1 || run.run_attempt > budget) return null;
        budget -= run.run_attempt;
        for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
          const jobs = await paged(`/repos/${owner}/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs`, "jobs");
          if (!deniedBeforeWrite(jobs, run, attempt)) return null;
        }
      }
      return null;
    },
    getPagesWrite: async () => {
      const path = `/repos/${owner}/${repo}/deployments`;
      // Do not filter by SHA or success. Inactive, failed or ambiguous
      // deployments must block admission even if an earlier one matches.
      const [deployment] = await request(`${path}?environment=github-pages&per_page=1`);
      if (!Number.isSafeInteger(deployment?.id) || deployment.id < 1) return null;
      const [status] = await request(`${path}/${deployment.id}/statuses?per_page=1`);
      return { deployment, status };
    },
    noActiveDeployments: async () => {
      const lists = await Promise.all(ACTIVE_WORKFLOW_STATUSES.map(status =>
        request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?status=${status}&per_page=1`)));
      return lists.every(list => list?.total_count === 0 && Array.isArray(list.workflow_runs) && list.workflow_runs.length === 0);
    },
    listDeployRuns: (headSha) => paged(
      `/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?head_sha=${headSha}`,
      "workflow_runs",
    ),
    getRunJobs: (runId, attempt) => paged(
      `/repos/${owner}/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs`, "jobs"),
    getReleaseMarker: async (sha) => {
      try {
        const url = new URL(`/releases/${sha}.json`, PRODUCTION_BASE_URL);
        // An obsolete immutable marker can still be cached after a rollback.
        url.searchParams.set("check", randomUUID());
        const response = await fetchImpl(url, {
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
          headers: {
            "cache-control": "no-cache",
            "user-agent": "radulator-production-single-flight/v1",
          },
        });
        const body = await response.text();
        let data = null;
        try {
          data = JSON.parse(body);
        } catch {
          data = null;
        }
        return { ok: response.ok, status: response.status, data };
      } catch (error) {
        return { ok: false, status: null, data: null, error: error.message };
      }
    },
  };
}
