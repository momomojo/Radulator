import { randomUUID } from "node:crypto";
import { loadDevelopHistory } from "./promotion-chain.mjs";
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
const alignmentProofs = new WeakSet();
const ACTIVE_WORKFLOW_STATUSES = ["requested", "waiting", "pending", "queued", "in_progress"];

export function isDevelopAlignment(pr) {
  return pr?.baseRef === "develop" && /^release\/align-develop-[0-9a-f]{40}$/.test(pr.headRef || "");
}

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
  const { pr, mainRef, developRef, comparison, developCommit, commonCommit, history } = evidence;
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
  const containedByHistory = behind === 0;
  const commonTree = common.commit?.tree?.sha;
  if (!containedByHistory && (
      developCommit?.sha !== developSha || !SHA_PATTERN.test(developCommit.tree?.sha || "") ||
      comparison.base_commit.commit?.tree?.sha !== developCommit.tree.sha ||
      commonCommit?.sha !== common.sha || !SHA_PATTERN.test(commonTree || "") || commonCommit.tree?.sha !== commonTree)) {
    return blocked("DEVELOP_COMPARISON_UNVERIFIED", "Both develop and the common ancestor require matching Git trees.");
  }
  const treeOnly = !containedByHistory && developCommit.tree.sha === commonTree;
  if (treeOnly) {
    const aligned = history?.reasonCode === "NOTHING_TO_RELEASE" && history.counts?.commits === 2 &&
      history.alignment?.merge === developSha;
    // The promoter suppresses empty diffs, including a signed feature followed
    // by its signed revert. Require proof of *every* intervening squash.
    const netZero = history?.ok === true && history.reasonCode === "CHAIN_VERIFIED" &&
      history.entries?.at(-1)?.squash === developSha && history.entries.at(-1).tree === commonTree;
    if (!(aligned || netZero) || !history.topologyVerified || history.repository !== pr.repositoryFullName ||
        history.M !== mainSha || history.D !== developSha || history.S0 !== comparison.merge_base_commit.sha ||
        history.counts.commits !== comparison.behind_by ||
        (history.alignment && (history.alignment.main !== history.S0 || history.alignment.tree !== commonTree))) {
      return blocked("DEVELOP_ALIGNMENT_UNVERIFIED", "An unchanged develop tree requires verified signed history.");
    }
  }
  const developReleased = containedByHistory || treeOnly;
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
    deployWorkflow, ...attempt, ...await loadDeploymentActivity(api),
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
  const [{ comparison, developCommit, commonCommit }, attempt] = await Promise.all([
    loadDevelopComparison(api, developSha, mainSha),
    loadDeploymentAttempt(api, mainSha, deployWorkflow),
  ]);
  const history = developCommit?.sha === developSha && SHA_PATTERN.test(developCommit.tree?.sha || "") &&
    developCommit.tree.sha === comparison?.merge_base_commit?.commit?.tree?.sha
    ? await api.getDevelopHistory(mainSha, developSha) : null;
  return {
    pr, mainRef, developRef, comparison, developCommit, commonCommit, history,
    deployWorkflow, ...attempt, ...await loadDeploymentActivity(api),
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

async function loadDevelopComparison(api, developSha, mainSha) {
  const comparison = await api.compare(developSha, mainSha);
  const needsTrees = ["behind", "diverged"].includes(comparison?.status);
  const common = comparison?.merge_base_commit?.sha;
  const [developCommit, commonCommit] = await Promise.all([
    needsTrees ? api.getCommit(developSha) : null,
    needsTrees && SHA_PATTERN.test(common || "") ? api.getCommit(common) : null,
  ]);
  return { comparison, developCommit, commonCommit };
}

async function loadDeploymentActivity(api) {
  // A rerun keeps its original creation date and can be active behind the
  // newest-created run. Read both views after collecting the attempt's jobs.
  const [latestDeploy, deploymentIdle, pages] = await Promise.all([
    api.getLatestDeployment(), api.noActiveDeployments(), api.getPagesWrite(),
  ]);
  return { latestDeploy, deploymentIdle, pages };
}

export async function loadDevelopAlignment(api, pr) {
  if (!isDevelopAlignment(pr) || !pr.repositoryFullName || pr.repositoryFullName !== pr.headRepoFullName) return null;
  const evidence = await loadProductionSingleFlightEvidence(api, pr);
  const lane = evaluateProductionSingleFlight(evidence);
  const { comparison } = evidence;
  if (!lane.ok || evidence.deployRun?.conclusion !== "success" || !Number.isSafeInteger(lane.deployRunId) || lane.deployRunId <= 0 ||
      comparison?.status !== "ahead" || comparison.behind_by !== 0 || !Number.isSafeInteger(comparison.ahead_by) ||
      comparison.ahead_by < 1 || comparison.merge_base_commit?.sha !== pr.baseSha ||
      pr.headRef !== `release/align-develop-${lane.mainSha}` || pr.headSha === lane.mainSha) return null;
  const [topic, production] = await Promise.all([api.getCommit(pr.headSha), api.getCommit(lane.mainSha)]);
  if (topic?.sha !== pr.headSha || topic.parents?.length !== 1 || topic.parents[0]?.sha !== lane.mainSha ||
      production?.sha !== lane.mainSha || !SHA_PATTERN.test(production.tree?.sha || "") ||
      topic.tree?.sha !== production.tree.sha) return null;
  const proof = Object.freeze({
    repository: pr.repositoryFullName, pr: pr.number, head: pr.headSha, base: pr.baseSha,
    main: lane.mainSha, tree: production.tree.sha, deploymentId: evidence.pages.deployment.id,
    deploymentRun: lane.deployRunId, deploymentAttempt: evidence.deployRun.run_attempt,
  });
  alignmentProofs.add(proof);
  return proof;
}

export function alignmentMatches(pr, proof) {
  return alignmentProofs.has(proof) && isDevelopAlignment(pr) &&
    proof.repository === pr.repositoryFullName && proof.repository === pr.headRepoFullName &&
    proof.pr === pr.number && proof.base === pr.baseSha && proof.head === pr.headSha &&
    pr.headRef === `release/align-develop-${proof.main}`;
}

export function productionLaneApi(owner, repo, request, paged, fetchImpl = fetch, publicKeys = {}) {
  return {
    getDevelopHistory: (mainSha, developSha) => loadDevelopHistory({
      api: { request, paged }, repository: `${owner}/${repo}`, mainSha, developSha, publicKeys,
    }),
    getCommit: (sha) => request(`/repos/${owner}/${repo}/git/commits/${sha}`),
    getRef: (branch) => request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`),
    compare: (baseSha, headSha) => request(`/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`),
    getDeployWorkflow: () => request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml`),
    getLatestDeployment: async () => (await request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?per_page=1`)).workflow_runs?.[0],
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
      `/repos/${owner}/${repo}/actions/runs/${runId}${attempt === undefined ? "" : `/attempts/${attempt}`}/jobs`, "jobs"),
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
