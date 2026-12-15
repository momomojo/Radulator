#!/usr/bin/env node
import { appendFile, readFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { pagesArtifactName } from "./write-release-marker.mjs";
import { readMergeSnapshot } from "./auto-merge.mjs";
import { publicationProof } from "./promotion-chain.mjs";
import { configuredPublicKeys, countedPaged, deriveStateEpoch, githubRequest, paged, relevantLabelsDigest, selectRequiredCiRun } from "./independent-review-gate.mjs";
import { pagesDeploymentSucceeded, selectLastGoodDeployment } from "./select-rollback-deployment.mjs";
import { DEPLOY_WORKFLOW_PATH, isTrustedDeploymentRun } from "./deployment-run-identity.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/;

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

export async function authorizeDeployment({ eventName, event, api }) {
  if (eventName === "push") {
    if (event?.ref !== "refs/heads/main" || !SHA_PATTERN.test(event?.after || "")) {
      return blocked("UNTRUSTED_PUSH", "Only an immutable main push SHA can deploy.");
    }
    return { ok: true, ref: event.after, mode: "main-push" };
  }

  if (eventName === "repository_dispatch") {
    const payload = event?.client_payload || {};
    if (event?.action === "radulator-auto-merge-deploy") {
      if (
        !SHA_PATTERN.test(payload.ref || "") ||
        !SHA_PATTERN.test(payload.sourceHeadSha || "") ||
        !Number.isSafeInteger(payload.prNumber) || payload.prNumber <= 0
      ) return blocked("MALFORMED_AUTO_MERGE_DISPATCH", "Automatic deployment payload is malformed.");
      const [mainRef, pr] = await Promise.all([api.getMainRef(), api.getPr(payload.prNumber)]);
      if (mainRef?.object?.sha !== payload.ref) {
        return blocked("DISPATCH_REF_NOT_CURRENT_MAIN", "Automatic deployment ref is not the current main SHA.");
      }
      if (
        !pr?.merged || pr.state !== "closed" || pr.base?.ref !== "main" ||
        pr.merge_commit_sha !== payload.ref || pr.head?.sha !== payload.sourceHeadSha
      ) return blocked("MERGED_PR_READBACK_MISMATCH", "Automatic deployment is not bound to the exact merged PR.");
      return { ok: true, ref: payload.ref, mode: "verified-auto-merge" };
    }
    if (event?.action === "radulator-verified-rollback-deploy") {
      const failedRunId = payload.failedRunId;
      if (
        !SHA_PATTERN.test(payload.ref || "") ||
        !Number.isSafeInteger(failedRunId) || failedRunId <= 0 ||
        !Number.isSafeInteger(payload.sourceRunId) || payload.sourceRunId <= 0
      ) return blocked("ROLLBACK_EVIDENCE_REQUIRED", "Rollback dispatch evidence is missing or malformed.");
      const [deployWorkflow, failedRun, failedJobs, completedRuns] = await Promise.all([
        api.getDeployWorkflow(),
        api.getRun(failedRunId),
        api.getRunJobs(failedRunId),
        api.listCompletedDeployRuns(),
      ]);
      if (
        !Number.isSafeInteger(deployWorkflow?.id) || deployWorkflow.id <= 0 ||
        deployWorkflow.path !== DEPLOY_WORKFLOW_PATH
      ) return blocked("DEPLOY_WORKFLOW_IDENTITY_MISMATCH", "Trusted deployment workflow identity is unavailable.");
      const selected = selectLastGoodDeployment(failedRun, completedRuns, failedJobs, deployWorkflow.id);
      if (
        !selected || selected.failedRunId !== failedRunId || selected.ref !== payload.ref ||
        selected.sourceRunId !== payload.sourceRunId
      ) return blocked("ROLLBACK_SELECTION_MISMATCH", "Requested rollback ref is not the independently selected last-known-good deployment.");
      const laterRuns = completedRuns.filter((run) =>
        isTrustedDeploymentRun(run, deployWorkflow.id) && run.head_branch === "main" &&
        Number.isSafeInteger(run.id) && run.id > failedRunId);
      const laterJobs = await Promise.all(laterRuns.map((run) => api.getRunJobs(run.id)));
      if (laterJobs.some((jobs) => pagesDeploymentSucceeded(jobs))) {
        return blocked(
          "ROLLBACK_SUPERSEDED",
          "A newer workflow already deployed Pages; rollback of the older failure is no longer monotonic.",
        );
      }
      return { ok: true, ref: payload.ref, mode: "verified-rollback", failedRunId };
    }
    return blocked("UNSUPPORTED_REPOSITORY_DISPATCH", "Repository dispatch type is not authorized to deploy.");
  }

  return blocked("UNSUPPORTED_DEPLOY_EVENT", `Deployment event ${eventName || "unknown"} is not authorized.`);
}

export async function verifyBuiltArtifact({ ref, mode }, env, getArtifact) {
  const runId = Number(env.GITHUB_RUN_ID);
  const name = pagesArtifactName({ sha: ref, runId, attempt: Number(env.GITHUB_RUN_ATTEMPT) });
  const id = Number(env.BUILT_ARTIFACT_ID);
  if (ref !== env.BUILT_REF || mode !== env.BUILT_MODE || env.BUILT_ARTIFACT !== name ||
      !Number.isSafeInteger(id) || id <= 0) throw new Error("No matching build for this deployment attempt.");
  const artifact = await getArtifact(id);
  if (artifact?.id !== id || artifact.name !== name || artifact.workflow_run?.id !== runId || artifact.expired !== false) {
    throw new Error("Pages artifact does not match the authorized upload.");
  }
}

// This runs on the deploy runner after the build, independently of the
// merger and any queued review events. Both production entry points use it.
export async function verifyPublication({ ref, prNumber, api, publicKeys }) {
  if (prNumber === undefined) {
    const pulls = (await api.listPulls(ref)).filter(p => p.merge_commit_sha === ref && p.base?.ref === "main");
    if (pulls.length !== 1) return false;
    prNumber = pulls[0].number;
  }
  const pr = await api.getPr(prNumber);
  if (pr?.number !== prNumber || pr.merged !== true || pr.state !== "closed" || pr.merge_commit_sha !== ref ||
      pr.base?.ref !== "main" || !SHA_PATTERN.test(pr.head?.sha) || !SHA_PATTERN.test(pr.base.sha)) return false;
  if (typeof pr.title !== "string" || (pr.body !== null && typeof pr.body !== "string") ||
      !Number.isFinite(Date.parse(pr.updated_at))) return false;
  const [comments, timeline] = await Promise.all([api.getComments(prNumber), api.getTimeline(prNumber)]);
  // Ignore only the close at merge and automatic source branch cleanup.
  // A hold or removal/reapplication of readiness still invalidates approval.
  const cleanup = event => event.event === "head_ref_deleted" && Date.parse(event.created_at) >= Date.parse(pr.merged_at);
  const epoch = deriveStateEpoch(timeline.filter(event =>
    !(event.event === "closed" && event.created_at === pr.merged_at) &&
    !cleanup(event)), pr.created_at);
  const labels = relevantLabelsDigest(pr.labels.map(label => label.name));
  if (!labels.labels.includes("ready-for-gate")) return false;

  // Actions attempts and commit statuses are not part of the GraphQL PR
  // snapshot. Require the same signed authorization on both sides of it.
  async function readProof() {
    const [statuses, workflowRuns] = await Promise.all([api.getStatuses(pr.head.sha), api.getCiRuns(pr.head.sha)]);
    const { ok, run } = selectRequiredCiRun({
      pr: { number: prNumber, repositoryId: pr.base.repo.id, headSha: pr.head.sha, baseSha: pr.base.sha, baseRef: "main" },
      workflowRuns, expectedWorkflowId: api.expectedWorkflowId,
      deletedSource: timeline.some(cleanup) ? pr.head.ref : null,
    });
    return ok && publicationProof({ pr, comments, statuses, run, epoch, labelsSha256: labels.sha256, publicKeys });
  }
  const proof = await readProof();
  if (!proof) return false;
  const stateEpoch = deriveStateEpoch(timeline, pr.created_at);
  const epochNodeId = timeline.find(event => event.id === stateEpoch.eventId)?.node_id;
  const current = await api.getSnapshot({
    pr: { number: prNumber, stateEpoch, epochNodeId },
    reviews: comments.map(c => ({ nodeId: c.node_id, body: c.body, updatedAt: c.updated_at })),
  }, ref);
  return current?.number === prNumber && current.state === "merged" &&
    current.updated_at === pr.updated_at && current.title === pr.title &&
    typeof current.body === "string" && current.body === (pr.body ?? "") &&
    current.base.repo.id === pr.base.repo.id && current.base.ref === "main" &&
    current.base.sha === pr.base.sha && current.head.sha === pr.head.sha &&
    relevantLabelsDigest(current.labels.map(label => label.name)).sha256 === labels.sha256 &&
    await readProof() === proof;
}

function defaultApi(env) {
  const token = env.GITHUB_TOKEN || "";
  const repository = env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  return {
    expectedWorkflowId: Number(env.RADULATOR_E2E_WORKFLOW_ID),
    getArtifact: id => githubRequest(token, `/repos/${repository}/actions/artifacts/${id}`),
    listPulls: ref => paged(token, `/repos/${repository}/commits/${ref}/pulls`),
    getComments: number => paged(token, `/repos/${repository}/issues/${number}/comments`),
    getTimeline: number => paged(token, `/repos/${repository}/issues/${number}/timeline`),
    getCiRuns: sha => countedPaged(token,
      `/repos/${repository}/actions/workflows/e2e-tests.yml/runs?event=pull_request&head_sha=${sha}`, "workflow_runs"),
    getStatuses: sha => paged(token, `/repos/${repository}/commits/${sha}/statuses`),
    getSnapshot: (state, ref) => readMergeSnapshot(state, ref, payload =>
      githubRequest(token, "/graphql", { method: "POST", body: JSON.stringify(payload) })),
    getMainRef: () => githubRequest(token, `/repos/${repository}/git/ref/heads/main`),
    getPr: (number) => githubRequest(token, `/repos/${repository}/pulls/${number}`),
    getDeployWorkflow: () => githubRequest(token, `/repos/${repository}/actions/workflows/deploy.yml`),
    getRun: (id) => githubRequest(token, `/repos/${repository}/actions/runs/${id}`),
    getRunJobs: (id) => paged(token, `/repos/${repository}/actions/runs/${id}/jobs`, "jobs"),
    listCompletedDeployRuns: () => paged(
      token,
      `/repos/${repository}/actions/workflows/deploy.yml/runs?status=completed`,
      "workflow_runs",
    ),
  };
}

async function run(env = process.env) {
  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, "utf8"));
  const api = defaultApi(env);
  const result = await authorizeDeployment({
    eventName: env.GITHUB_EVENT_NAME,
    event,
    api,
  });
  if (!result.ok) throw new Error(`${result.reasonCode}: ${result.summary}`);
  if (process.argv.includes("--before-publish")) {
    await verifyBuiltArtifact(result, env, api.getArtifact);
    if (result.mode !== "verified-rollback" && !await verifyPublication({
      ref: result.ref, prNumber: result.mode === "verified-auto-merge" ? event.client_payload.prNumber : undefined,
      api, publicKeys: configuredPublicKeys(env),
    })) throw new Error("Live signed release approval is withdrawn, incomplete or stale. Publication refused.");
  }
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `ref=${result.ref}\nmode=${result.mode}\n`, "utf8");
  console.log(JSON.stringify(result));
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
