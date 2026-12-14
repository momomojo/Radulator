import { randomUUID } from "node:crypto";
import {
  DEPLOY_WORKFLOW_PATH,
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

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

function needsTreeComparison(comparison) {
  return ["behind", "diverged"].includes(comparison?.status) && comparison.behind_by > 0;
}

// Compare complete Git trees only for the two protected refs. This resolves
// ancestry alone. Deployment, live proof and the incoming PR's checks still apply.
function identicalProtectedTrees(mainRef, developRef, mainCommit, developCommit) {
  return mainRef.ref === "refs/heads/main" && developRef.ref === "refs/heads/develop" &&
    mainRef.object.type === "commit" && developRef.object.type === "commit" &&
    mainCommit?.sha === mainRef.object.sha && developCommit?.sha === developRef.object.sha &&
    SHA_PATTERN.test(mainCommit.tree?.sha || "") && mainCommit.tree.sha === developCommit.tree?.sha;
}

function verifiedJob(jobs, name, verify) {
  const matches = jobs.filter(job => job.name === name);
  return matches.length === 1 && matches[0].status === "completed" &&
    matches[0].conclusion === "success" && verify(matches);
}

// Run creation order cannot identify the current Pages artifact. An older
// run can finish republishing this same SHA and then fail its smoke check.
function servingAttemptMatches(marker, sha, runId, attempt) {
  return marker?.ok === true && marker.status === 200 && marker.data?.schema === "radulator-pages/v1" &&
    marker.data.sha === sha && marker.data.runId === runId && marker.data.attempt === attempt;
}

export function evaluateProductionSingleFlight({
  pr,
  mainRef,
  developRef,
  comparison,
  mainCommit,
  developCommit,
  deployWorkflow,
  deployRun,
  competingRuns = [],
  deployJobs,
  marker,
  serving,
}) {
  const mainSha = mainRef?.object?.sha;
  const developSha = developRef?.object?.sha;
  if (!SHA_PATTERN.test(mainSha || "") || !SHA_PATTERN.test(developSha || "")) {
    return blocked("PRODUCTION_REF_MALFORMED", "Current main/develop refs are unavailable or malformed.");
  }
  if (pr?.baseRef !== "develop" || pr.baseSha !== developSha) {
    return blocked("DEVELOP_BASE_DRIFT", "Feature PR is not based on the exact current develop head.");
  }
  const contained = ["ahead", "identical"].includes(comparison?.status) &&
    comparison.behind_by === 0 && comparison.merge_base_commit?.sha === developSha;
  const developReleased = contained || (needsTreeComparison(comparison) &&
    identicalProtectedTrees(mainRef, developRef, mainCommit, developCommit));
  const releaseRemediation = (pr.labels || []).includes("release-remediation");
  if (!developReleased && !releaseRemediation) {
    return blocked(
      "UNRELEASED_DEVELOP_HEAD",
      "Current develop is not contained in current main; finish the active production release first.",
    );
  }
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
  if (deployRun.status !== "completed" || competingRuns.some(run => run.status !== "completed")) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE", "A deployment attempt for current main is still active.");
  }
  if (deployRun.conclusion !== "success" || !Number.isSafeInteger(deployRun.id) || deployRun.id < 1 ||
      !Number.isSafeInteger(deployRun.run_attempt) || deployRun.run_attempt < 1) {
    return blocked("MAIN_DEPLOYMENT_UNVERIFIED", "The exact production run and attempt must be successful.");
  }
  // A stale cache or an unresolved later failure cannot establish what is
  // live. Creation dates stay unchanged across reruns. Require other runs
  // to have finished strictly before the serving attempt or stop on doubt.
  if (competingRuns.some(run => !run.conclusion || !(Date.parse(run.updated_at) < Date.parse(deployRun.updated_at)))) {
    return blocked("AMBIGUOUS_MAIN_DEPLOYMENT", "A competing deployment may have superseded the serving attempt.");
  }
  if (!Array.isArray(deployJobs) || deployJobs.some(job => job.run_id !== deployRun.id ||
      job.run_attempt !== deployRun.run_attempt || job.head_sha !== mainSha)) {
    return blocked("DEPLOYMENT_ATTEMPT_MISMATCH", "Deployment jobs must bind the reviewed main, run and attempt.");
  }
  if (!verifiedJob(deployJobs, "authorize", deploymentAuthorizationSucceeded)) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_AUTHORIZED", "The serving deployment lacks successful authorization.");
  }
  if (!verifiedJob(deployJobs, "deploy", liveSmokePassed)) {
    return blocked("CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING", "The serving deployment lacks successful Pages and live smoke proof.");
  }
  const receipt = `Record production smoke ${mainSha}/${deployRun.id}/${deployRun.run_attempt}`;
  const recorded = deployJobs.find(job => job.name === "deploy").steps.filter(step =>
    step.name?.startsWith("Record production smoke "));
  if (recorded.length !== 1 || recorded[0].name !== receipt || recorded[0].conclusion !== "success") {
    return blocked("SMOKE_RECEIPT_MISMATCH", "Smoke must have observed this exact Pages publication.");
  }
  if (!servingAttemptMatches(serving, mainSha, deployRun.id, deployRun.run_attempt)) {
    return blocked("SERVING_ATTEMPT_MISMATCH", "The live artifact must identify the same authorized deployment attempt.");
  }
  if (
    marker?.ok !== true || marker.status !== 200 ||
    marker.data?.schema !== RELEASE_MARKER_SCHEMA || marker.data?.sha !== mainSha
  ) {
    return blocked("CURRENT_MAIN_MARKER_MISMATCH", "Production does not serve the exact current-main release marker.");
  }
  return {
    ok: true,
    reasonCode: developReleased
      ? "PRODUCTION_LANE_OPEN"
      : "PRODUCTION_REMEDIATION_LANE_OPEN",
    mainSha,
    developSha,
    deployRunId: deployRun.id,
  };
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
  const [comparison, deployRuns, marker, serving] = await Promise.all([
    api.compare(developSha, mainSha),
    api.listDeployRuns(mainSha),
    api.getReleaseMarker(mainSha),
    api.getReleaseMarker("deployment"),
  ]);
  const trustedRuns = (deployRuns || []).filter((run) =>
    isTrustedDeploymentRun(run, deployWorkflow?.id) &&
    deploymentSourceRef(run) === mainSha);
  const deployRun = trustedRuns.find(run =>
    servingAttemptMatches(serving, mainSha, run.id, run.run_attempt)) || null;
  const compareTrees = needsTreeComparison(comparison) && !pr.labels?.includes("release-remediation");
  const [deployJobs, mainCommit, developCommit] = await Promise.all([
    Number.isSafeInteger(deployRun?.run_attempt) && deployRun.run_attempt > 0
      ? api.getRunJobs(deployRun.id, deployRun.run_attempt) : [],
    compareTrees ? api.getCommit(mainSha) : null,
    compareTrees ? api.getCommit(developSha) : null,
  ]);
  return {
    pr,
    mainRef,
    developRef,
    comparison,
    mainCommit,
    developCommit,
    deployWorkflow,
    deployRun,
    competingRuns: trustedRuns.filter(run => run !== deployRun),
    deployJobs,
    marker,
    serving,
  };
}

export function productionLaneApi(owner, repo, request, paged, fetchImpl = fetch) {
  return {
    getCommit: (sha) => request(`/repos/${owner}/${repo}/git/commits/${sha}`),
    getRef: (branch) => request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`),
    compare: (baseSha, headSha) => request(`/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`),
    getDeployWorkflow: () => request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml`),
    listDeployRuns: (headSha) => paged(
      `/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?head_sha=${headSha}`,
      "workflow_runs",
    ),
    getRunJobs: (runId, attempt) => paged(
      `/repos/${owner}/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs`, "jobs"),
    getReleaseMarker: async (name) => {
      try {
        const url = new URL(`/releases/${name}.json`, PRODUCTION_BASE_URL);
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
