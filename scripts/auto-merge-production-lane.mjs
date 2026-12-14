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
const alignmentProofs = new WeakSet();
const ACTIVE_WORKFLOW_STATUSES = ["requested", "waiting", "pending", "queued", "in_progress"];
export const ENFORCEMENT_CONTEXT = "Radulator Clinical Release Authorization";
export const PUBLISHER_APP_ID = 15368;

export function requiresStrictAuthorization(rules, appId) {
  return appId === PUBLISHER_APP_ID && Array.isArray(rules) && rules.some(rule =>
    rule?.type === "required_status_checks" &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    Array.isArray(rule.parameters.required_status_checks) &&
    rule.parameters.required_status_checks.some(check =>
      check?.context === ENFORCEMENT_CONTEXT && check.integration_id === appId));
}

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

function verifiedAttempt(jobs, run) {
  if (!Array.isArray(jobs) || jobs.some(job => job.run_id !== run.id ||
      job.run_attempt !== run.run_attempt || job.head_sha !== run.head_sha)) return false;
  const succeeded = (name, verify) => {
    const matches = jobs.filter(job => job.name === name);
    return matches.length === 1 && matches[0].status === "completed" &&
      matches[0].conclusion === "success" && verify(matches);
  };
  return succeeded("authorize", deploymentAuthorizationSucceeded) && succeeded("deploy", liveSmokePassed);
}

// Run creation order cannot identify the current Pages artifact. An older
// run can finish republishing this same SHA and then fail its smoke check.
export function servingAttemptMatches(marker, sha, runId, attempt) {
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
  latestDeploy,
  deploymentIdle,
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
  if (deployRun.status !== "completed") {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_COMPLETE", "The newest exact-main deployment attempt is not complete.");
  }
  const alignment = isDevelopAlignment(pr);
  if (alignment && (mainRef.ref !== "refs/heads/main" || developRef.ref !== "refs/heads/develop" ||
      mainRef.object.type !== "commit" || developRef.object.type !== "commit")) {
    return blocked("PRODUCTION_REF_MALFORMED", "Alignment requires the two protected commit references.");
  }
  if (alignment && (deployRun.conclusion !== "success" || deploymentIdle !== true || latestDeploy?.id !== deployRun.id || !Number.isSafeInteger(deployRun.run_attempt) ||
      deployRun.run_attempt < 1 || latestDeploy.run_attempt !== deployRun.run_attempt ||
      !isTrustedDeploymentRun(latestDeploy, deployWorkflow.id) || deploymentSourceRef(latestDeploy) !== mainSha ||
      latestDeploy.status !== "completed" || latestDeploy.conclusion !== "success")) {
    return blocked("MAIN_DEPLOYMENT_SUPERSEDED", "The most recent production deployment must serve this protected main.");
  }
  if (alignment && !verifiedAttempt(deployJobs, deployRun)) {
    return blocked("DEPLOYMENT_ATTEMPT_MISMATCH", "Deployment jobs must bind the reviewed main, run and attempt.");
  }
  if (alignment && !servingAttemptMatches(serving, mainSha, deployRun.id, deployRun.run_attempt)) {
    return blocked("SERVING_ATTEMPT_MISMATCH", "The live Pages artifact must identify the same authorized deployment attempt.");
  }
  if (!deploymentAuthorizationSucceeded(deployJobs)) {
    return blocked("CURRENT_MAIN_DEPLOYMENT_NOT_AUTHORIZED", "The newest exact-main deployment lacks successful authorization.");
  }
  if (!liveSmokePassed(deployJobs)) {
    return blocked("CURRENT_MAIN_LIVE_SMOKE_NOT_PASSING", "The newest exact-main deployment lacks successful Pages and live smoke proof.");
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
  const alignment = isDevelopAlignment(pr);
  const [comparison, deployRuns, marker] = await Promise.all([
    api.compare(developSha, mainSha),
    api.listDeployRuns(mainSha),
    api.getReleaseMarker(mainSha),
  ]);
  const trustedRuns = (deployRuns || []).filter((run) =>
    isTrustedDeploymentRun(run, deployWorkflow?.id) &&
    deploymentSourceRef(run) === mainSha).sort(deploymentRunSort);
  const deployRun = trustedRuns[0] || null;
  const compareTrees = needsTreeComparison(comparison) && !pr.labels?.includes("release-remediation");
  const [deployJobs, mainCommit, developCommit] = await Promise.all([
    deployRun && (!alignment || Number.isSafeInteger(deployRun.run_attempt) && deployRun.run_attempt > 0)
      ? api.getRunJobs(deployRun.id, alignment ? deployRun.run_attempt : undefined) : [],
    compareTrees ? api.getCommit(mainSha) : null,
    compareTrees ? api.getCommit(developSha) : null,
  ]);
  const [latestDeploy, deploymentIdle, serving] = alignment ? await Promise.all([
    api.getLatestDeployment(), api.noActiveDeployments(), api.getReleaseMarker("deployment"),
  ]) : [];
  return {
    pr,
    mainRef,
    developRef,
    comparison,
    mainCommit,
    developCommit,
    deployWorkflow,
    deployRun,
    latestDeploy,
    deploymentIdle,
    deployJobs,
    marker,
    serving,
  };
}

export async function loadDevelopAlignment(api, pr) {
  if (!isDevelopAlignment(pr) || pr.repositoryFullName !== "momomojo/Radulator" ||
      pr.repositoryFullName !== pr.headRepoFullName) return null;
  const evidence = await loadProductionSingleFlightEvidence(api, pr);
  const lane = evaluateProductionSingleFlight(evidence);
  const { comparison } = evidence;
  if (!lane.ok || !Number.isSafeInteger(lane.deployRunId) || lane.deployRunId <= 0 ||
      comparison?.status !== "ahead" || comparison.behind_by !== 0 || !Number.isSafeInteger(comparison.ahead_by) ||
      comparison.ahead_by < 1 || comparison.merge_base_commit?.sha !== pr.baseSha ||
      pr.headRef !== `release/align-develop-${lane.mainSha}` || pr.headSha === lane.mainSha) return null;
  const [topic, production] = await Promise.all([api.getCommit(pr.headSha), api.getCommit(lane.mainSha)]);
  // There must be no intervening commit that could advance develop while
  // remaining an ancestor of the reviewed head. Strict up-to-date protection
  // then rejects a changed base at GitHub's write boundary.
  if (topic?.sha !== pr.headSha || topic.parents?.length !== 1 || topic.parents[0]?.sha !== pr.baseSha ||
      production?.sha !== lane.mainSha || !SHA_PATTERN.test(production.tree?.sha || "") ||
      topic.tree?.sha !== production.tree.sha) return null;
  const proof = Object.freeze({
    repository: pr.repositoryFullName, pr: pr.number, head: pr.headSha, base: pr.baseSha,
    main: lane.mainSha, tree: production.tree.sha, deploymentRun: lane.deployRunId, deploymentAttempt: evidence.deployRun.run_attempt,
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

// Only the owner may dispatch a recovery after inspecting the two complete
// no-bypass rulesets. GitHub hides bypass_actors from read-only clients.
// Pin both server-side revisions so a subsequent edit invalidates the receipt.
export async function alignmentGuarded(api, env, proof) {
  if (env.RADULATOR_AUTO_MERGE_ENABLED !== "true" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_REF !== "refs/heads/main" ||
      env.GITHUB_REPOSITORY !== "momomojo/Radulator" || env.GITHUB_ACTOR_ID !== "35302851" ||
      env.GITHUB_TRIGGERING_ACTOR !== "momomojo" || env.GITHUB_RUN_ATTEMPT !== "1" ||
      env.PR_NUMBER !== String(proof.pr)) return false;
  const parts = (env.RADULATOR_ALIGNMENT_GUARD || "").split(":");
  if (parts.length !== 5 || parts[0] !== proof.head || !parts.slice(1).every(x => /^[1-9]\d*$/.test(x))) return false;
  const protectedBy = async (branch, id, version, types) => {
    const rule = await api.getRuleset(id);
    const refs = rule?.conditions?.ref_name;
    return rule?.id === Number(id) && rule.source_type === "Repository" && rule.source === proof.repository &&
      rule.target === "branch" && rule.enforcement === "active" && Date.parse(rule.updated_at) === Number(version) &&
      refs?.include?.length === 1 && refs.include[0] === "refs/heads/" + branch && refs.exclude?.length === 0 &&
      (!Object.hasOwn(rule, "bypass_actors") || (Array.isArray(rule.bypass_actors) && rule.bypass_actors.length === 0)) &&
      rule.current_user_can_bypass === "never" && Array.isArray(rule.rules) &&
      types.every(type => rule.rules.some(row => row?.type === type)) &&
      // It must be this pinned revision, even if another effective rule is strict.
      (branch !== "develop" || requiresStrictAuthorization(rule.rules, PUBLISHER_APP_ID));
  };
  const [main, develop] = await Promise.all([
    protectedBy("main", parts[1], parts[2], ["update", "deletion"]),
    protectedBy("develop", parts[3], parts[4], ["pull_request", "non_fast_forward", "deletion"]),
  ]);
  return main && develop;
}

export function productionLaneApi(owner, repo, request, paged, fetchImpl = fetch) {
  return {
    getRuleset: id => request(`/repos/${owner}/${repo}/rulesets/${id}`),
    getCommit: (sha) => request(`/repos/${owner}/${repo}/git/commits/${sha}`),
    getRef: (branch) => request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`),
    compare: (baseSha, headSha) => request(`/repos/${owner}/${repo}/compare/${baseSha}...${headSha}`),
    getDeployWorkflow: () => request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml`),
    getLatestDeployment: async () => (await request(`/repos/${owner}/${repo}/actions/workflows/deploy.yml/runs?per_page=1`)).workflow_runs?.[0],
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
