#!/usr/bin/env node
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFile } from "node:fs/promises";

import * as independentGate from "./independent-review-gate.mjs";
import { evaluateAutoMerge, runAutoMerge } from "./auto-merge.mjs";
import "./independent-review-gate-catch-up.test.mjs";
import { reconcileScheduled } from "./independent-review-gate-catch-up.mjs";
import { resolveSignalPull } from "./independent-review-gate-pr-signal.mjs";
import { loadDevelopAlignment, productionLaneApi } from "./auto-merge-production-lane.mjs";
import { collectCandidates } from "../ops/hermes/radulator/judge-candidates.mjs";

import {
  ATTESTATION_MARKER,
  checkCompletionPayload,
  checkRunsPath,
  deriveStateEpoch,
  evaluateGate,
  gateStateFingerprint,
  relevantLabelsDigest,
  REQUIRED_CONTEXT,
  requiredCiForBase,
  resolveRequiredCi,
} from "./independent-review-gate.mjs";
import {
  ATTESTATION_SCHEMA,
  canonicalJson,
  classifyRisk,
  digest,
} from "./release-policy.mjs";
import {
  GATE_CHECK_CONTEXT,
  gatePassFingerprint,
  clearPromotionChainCache,
  loadPromotionChain,
  PROMOTION_CHAIN_SCHEMA,
  STATE_EPOCH_EVENTS,
  STATE_EPOCH_LABELS,
  stateEpochAt,
  unavailablePromotionChain,
} from "./promotion-chain.mjs";

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const WORKFLOW_ID = 227376261;
const CI_APP_ID = 15368;
const CHECK_SUITE_ID = 700;
const E2E_WORKFLOW_NAME = "E2E Tests";
const REPOSITORY = "momomojo/Radulator";

// Real workflow-run associations can be empty even on a merged, same-repository PR.
{
  const repo = { id: 100, full_name: REPOSITORY };
  const fork = { id: 101, owner: { login: "contributor" } };
  const path = ".github/workflows/pr-lifecycle-signal.yml";
  const pull = { number: 347, state: "closed", base: { ref: "develop", repo }, head: { ref: "fix/orads", repo: fork, sha: HEAD } };
  const run = {
    id: 700, event: "pull_request", status: "completed", path, repository: repo,
    workflow_id: 42, head_repository: fork, head_branch: pull.head.ref, head_sha: HEAD, pull_requests: [pull],
    display_title: "Release PR #999", conclusion: "failure", // Neither is a source of authority.
  };
  const workflow = { id: 42, path, state: "active" };
  function resolve({ changeRun = {}, changeWorkflow = {}, pulls, timeline } = {}) {
    return resolveSignalPull({
      repository: REPOSITORY, repositoryId: repo.id, runId: run.id,
      async get(route) {
        if (route === `/repos/${REPOSITORY}/actions/runs/700`) return { ...run, ...changeRun };
        assert.equal(route, `/repos/${REPOSITORY}/actions/workflows/pr-lifecycle-signal.yml`);
        return { ...workflow, ...changeWorkflow };
      },
      async list(route) {
        if (timeline && route === `/repos/${REPOSITORY}/issues/347/timeline`) return timeline;
        assert.equal(route, `/repos/${REPOSITORY}/pulls?state=all&head=contributor%3Afix%2Forads`);
        assert.ok(pulls, "unexpected fallback when GitHub identified the PR");
        return pulls;
      },
    });
  }
  assert.equal(await resolve(), 347);
  assert.equal(await resolve({ changeRun: { head_sha: BASE } }), 347, "a delayed signal targets the associated PR; the gate rereads its current head");
  const noLink = { pull_requests: [] };
  const wrongFork = { ...pull, head: { ...pull.head, repo: { id: 102 } } };
  const wrongRef = { ...pull, head: { ...pull.head, ref: "other" } };
  const stale = { ...pull, head: { ...pull.head, sha: BASE } };
  const recoveredNumber = await resolve({ changeRun: noLink, pulls: [wrongFork, wrongRef, stale, pull] });
  assert.equal(recoveredNumber, 347);
  // Simulate an already-running lifecycle writer during rollout. A comment
  // completes while the first writer is blocked waiting for check readback.
  const history = [];
  async function publish(number, runId, onCheck) {
    const pr = { headSha: HEAD, baseSha: BASE };
    return independentGate.runGateForPullRequest({
      prNumber: number, initial: pr, runId, runUrl: `https://github.com/${REPOSITORY}/actions/runs/${runId}`, dryRun: false,
      fingerprintImpl: () => "stable",
      evaluateGateImpl: () => ({ ...pr, eligible: true, conclusion: "success", reasonCode: "PASS", fingerprint: "f".repeat(64) }),
      api: {
        loadState: async () => ({ pr }),
        createCheck: async () => ({ id: runId, head_sha: HEAD, html_url: `https://github.com/${REPOSITORY}/runs/${runId}` }),
        completeAndVerify: async (check, result) => { if (onCheck && result.eligible) await onCheck(); return check; },
        listStatuses: async () => history,
        async publishStatus(head, payload) {
          assert.equal(head, HEAD);
          const row = { ...payload, id: history.length + 1, creator: { id: 41898282, login: "github-actions[bot]" } };
          history.push(row);
          return row;
        },
      },
    });
  }
  const delayed = await publish(recoveredNumber, 700, async () => {
    assert.equal((await publish(347, 701)).result.eligible, true);
    throw new Error("delayed readback");
  });
  assert.equal(delayed.result.eligible, false);
  assert.equal(delayed.publicationError, null);
  assert.deepEqual(history.map(row => row.state), ["pending", "pending", "success"]);
  assert.equal(history.at(-1).target_url, `https://github.com/${REPOSITORY}/runs/701`);
  const outside = { ...pull, base: { ref: "scratch", repo } };
  assert.equal(await resolve({ changeRun: { pull_requests: [outside] }, timeline: [{ event: "base_ref_changed" }] }), 347);
  assert.equal(await resolve({ changeRun: { pull_requests: [outside] }, timeline: [] }), 0);
  for (const changeRun of [
    { id: 701 }, { repository: { ...repo, id: 101 } }, { repository: { ...repo, full_name: "other/repo" } },
    { path: ".github/workflows/impersonation.yml" }, { workflow_id: 41 }, { status: "queued" }, { event: "push" },
    { pull_requests: [{}] }, { pull_requests: [pull, pull] }, { pull_requests: null },
    { pull_requests: [{ ...pull, base: { ...pull.base, repo: { id: 101 } } }] },
    { ...noLink, head_repository: null }, { ...noLink, head_sha: "invalid" }, { ...noLink, head_branch: null },
  ]) await assert.rejects(resolve({ changeRun }), /workflow|association|one PR|exact source head/);
  for (const changeWorkflow of [{ id: 17 }, { state: "disabled_manually" }, { path: "other.yml" }]) {
    await assert.rejects(resolve({ changeWorkflow }), /workflow/);
  }
  await assert.rejects(resolve({ changeRun: noLink, pulls: [stale, wrongRef, wrongFork] }), /one PR/);
  await assert.rejects(resolve({ changeRun: noLink, pulls: [pull, { ...pull, number: 348 }] }), /one PR/);
}

assert.deepEqual(
  relevantLabelsDigest(["ready-for-gate", "release-remediation", "unrelated"]).labels,
  ["ready-for-gate", "release-remediation"],
  "the single-flight remediation exception must be bound into the gate fingerprint",
);

assert.equal(
  typeof independentGate.authorizationStatusPayload,
  "function",
  "the gate must expose a suite-independent authorization status payload",
);
assert.equal(
  typeof independentGate.pendingAuthorizationStatusPayload,
  "function",
  "the gate must revoke an earlier authorization before re-evaluating the same head",
);
assert.equal(
  typeof independentGate.publishAuthorizationStatus,
  "function",
  "the gate must publish and authoritatively read back its suite-independent status",
);
assert.equal(
  typeof independentGate.runGateForPullRequest,
  "function",
  "the exact-head publication lifecycle must be directly regression-testable",
);
assert.equal(
  typeof independentGate.requiredCiForPullRequest,
  "function",
  "the trusted gate must derive CI requirements from the current PR and complete changed-file evidence",
);
assert.equal(
  typeof independentGate.attemptJobsPath,
  "function",
  "the gate must expose its attempt-scoped workflow-jobs API boundary",
);

function keyFixture(keyId, role, profile) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    keyId,
    role,
    profile,
    privateKey,
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
  };
}

const PRIMARY = keyFixture("primary-2026-08", "primary", "radulator");
const VERIFICATION = keyFixture("verification-2026-08", "verification", "default");
const PUBLIC_KEYS = {
  [PRIMARY.keyId]: { role: PRIMARY.role, profile: PRIMARY.profile, publicKey: PRIMARY.publicKey },
  [VERIFICATION.keyId]: { role: VERIFICATION.role, profile: VERIFICATION.profile, publicKey: VERIFICATION.publicKey },
};

const STANDARD_FILES = [{
  filename: "src/components/calculators/FeedbackForm.jsx",
  status: "modified",
  patch: "@@ -1 +1 @@\n-old label\n+clearer feedback label",
}];
const HIGH_FILES = [{
  filename: "src/components/calculators/MELDNa.jsx",
  status: "modified",
  patch: "@@ -10 +10 @@\n-const score = 1\n+const score = 2",
}];

function prFixture(overrides = {}) {
  const labels = overrides.labels || ["ready-for-gate"];
  const labelState = relevantLabelsDigest(labels);
  return {
    repositoryId: 1027532341,
    repositoryFullName: REPOSITORY,
    number: 99,
    changedFiles: 1,
    state: "open",
    draft: false,
    headSha: HEAD,
    baseSha: BASE,
    baseRef: "develop",
    author: "implementation-worker",
    authorId: 5001,
    authorType: "User",
    createdAt: "2026-08-23T19:50:00Z",
    stateEpoch: { eventId: 42, eventCreatedAt: "2026-08-23T19:55:00Z" },
    labels: labelState.labels,
    labelsDigest: labelState.sha256,
    ...overrides,
    ...(overrides.labels ? { labels: labelState.labels, labelsDigest: labelState.sha256 } : {}),
  };
}

function workflowRun(pr, overrides = {}) {
  return {
    id: 1001,
    workflow_id: WORKFLOW_ID,
    name: E2E_WORKFLOW_NAME,
    path: ".github/workflows/e2e-tests.yml",
    event: "pull_request",
    head_sha: pr.headSha,
    check_suite_id: CHECK_SUITE_ID,
    run_attempt: 1,
    status: "completed",
    conclusion: "success",
    created_at: "2026-08-23T19:56:00Z",
    pull_requests: [{
      number: pr.number,
      head: { sha: pr.headSha },
      base: { sha: pr.baseSha, ref: pr.baseRef },
    }],
    ...overrides,
  };
}

function workflowJob(pr, name, index, overrides = {}) {
  return {
    id: 2000 + index,
    name,
    run_id: 1001,
    run_attempt: 1,
    head_sha: pr.headSha,
    workflow_name: E2E_WORKFLOW_NAME,
    status: "completed",
    conclusion: "success",
    check_run_url: `https://api.github.com/repos/momomojo/Radulator/check-runs/${2000 + index}`,
    ...overrides,
  };
}

function checkRun(pr, name, index, overrides = {}) {
  return {
    id: 2000 + index,
    name,
    head_sha: pr.headSha,
    check_suite: { id: CHECK_SUITE_ID },
    app: { id: CI_APP_ID, slug: "github-actions" },
    status: "completed",
    conclusion: "success",
    completed_at: `2026-08-23T20:00:${10 + index}Z`,
    ...overrides,
  };
}

function ciFixture(pr, files = STANDARD_FILES, { workflowRuns, checkRuns, attemptJobs } = {}) {
  const requiredCi = typeof independentGate.requiredCiForPullRequest === "function"
    ? independentGate.requiredCiForPullRequest(pr, files)
    : requiredCiForBase(pr.baseRef);
  const runs = workflowRuns || [workflowRun(pr)];
  const checks = checkRuns || requiredCi.map((name, index) => checkRun(pr, name, index));
  const jobs = attemptJobs || requiredCi.map((name, index) => workflowJob(pr, name, index));
  return {
    requiredCi,
    workflowRuns: runs,
    checkRuns: checks,
    attemptJobs: jobs,
    result: resolveRequiredCi({
      pr,
      workflowRuns: runs,
      checkRuns: checks,
      attemptJobs: jobs,
      requiredCi,
      expectedWorkflowId: WORKFLOW_ID,
      expectedCiAppId: CI_APP_ID,
      expectedRepositoryFullName: REPOSITORY,
    }),
  };
}

function exactState(pr, ci, files) {
  const risk = classifyRisk(files, pr);
  return {
    repositoryId: pr.repositoryId,
    pr: pr.number,
    headSha: pr.headSha,
    baseSha: pr.baseSha,
    baseRef: pr.baseRef,
    stateEpoch: { event_id: pr.stateEpoch.eventId, event_created_at: pr.stateEpoch.eventCreatedAt },
    labelsSha256: pr.labelsDigest,
    risk,
    ci: ci.evidence,
    ciSha256: digest(ci.evidence),
  };
}

function signedRecord(key, state, overrides = {}) {
  const record = {
    schema: ATTESTATION_SCHEMA,
    repository_id: state.repositoryId,
    pr: state.pr,
    head_sha: state.headSha,
    base_sha: state.baseSha,
    base_ref: state.baseRef,
    state_epoch: state.stateEpoch,
    labels_sha256: state.labelsSha256,
    risk: state.risk,
    ci: state.ci,
    ci_sha256: state.ciSha256,
    verdict: "PASS",
    clinical_analysis: "Exact diff, citations, and regression evidence support release.",
    citations: ["https://example.org/source"],
    judge: {
      key_id: key.keyId,
      role: key.role,
      profile: key.profile,
      model: "gpt-5.6-sol",
      provider: "openai-codex",
    },
    reviewed_at: "2026-08-23T20:01:00Z",
    ...overrides,
  };
  record.signature = sign(null, Buffer.from(canonicalJson(record)), key.privateKey).toString("base64");
  return record;
}

function carrier(record, id = 812, overrides = {}) {
  return {
    id,
    author: "judge-carrier",
    authorId: 9001,
    authorType: "User",
    createdAt: record.reviewed_at,
    updatedAt: record.reviewed_at,
    body: `${ATTESTATION_MARKER}\n\`\`\`json\n${JSON.stringify(record)}\n\`\`\``,
    performedViaGithubApp: null,
    ...overrides,
  };
}

function gateFixture(options = {}) {
  const pr = prFixture(options.pr || {});
  const files = options.files || STANDARD_FILES;
  const ciSetup = ciFixture(pr, files, options.ciSetup || {});
  const state = exactState(pr, ciSetup.result, files);
  const primary = signedRecord(PRIMARY, state, options.primaryRecord || {});
  return {
    pr,
    requiredCi: ciSetup.requiredCi,
    ci: options.ci || ciSetup.result,
    files,
    reviews: options.reviews || [carrier(primary)],
    publicKeys: options.publicKeys || PUBLIC_KEYS,
  };
}

const TARGET = { html_url: "https://github.com/momomojo/Radulator/runs/5001" };

// A scheduled repair uses the real signed gate. Only a verified terminal
// PASS can ask the merger to recheck the same head.
for (const authorized of [true, false]) {
  const state = gateFixture({ files: HIGH_FILES });
  if (authorized) {
    const exact = exactState(state.pr, state.ci, state.files);
    state.reviews.push(carrier(signedRecord(VERIFICATION, exact)));
  }
  const published = [];
  const outcome = await independentGate.runGateForPullRequest({
    prNumber: state.pr.number, initial: state.pr, runId: "45001",
    runUrl: "https://github.com/momomojo/Radulator/actions/runs/45001", dryRun: false,
    api: {
      listStatuses: async () => [],
      loadState: async () => state,
      createCheck: async head => ({ id: 5001, head_sha: head, ...TARGET }),
      completeAndVerify: async (check, result) => {
        published.push(result.reasonCode);
        return check;
      },
      publishStatus: async (_head, status) => { published.push(status.state); },
    },
  });
  assert.deepEqual(published, authorized ? ["pending", "PASS", "success"] : ["pending", "MISSING_JUDGE_ROLE", "pending"]);
  assert.equal(independentGate.catchUpEligible(outcome, HEAD, false), authorized);
  assert.equal(independentGate.catchUpEligible(outcome, BASE, false), false);
  assert.equal(independentGate.catchUpEligible(outcome, HEAD, true), false);
  assert.equal(independentGate.catchUpEligible({ ...outcome, publicationError: new Error() }, HEAD, false), false);
}


{
  const main = "c".repeat(40);
  const tree = "d".repeat(40);
  const pr = prFixture({ headRef: `release/align-develop-${main}`, headRepoFullName: REPOSITORY, changedFiles: 2 });
  const files = [...HIGH_FILES, { filename: ".github/workflows/e2e-tests.yml", status: "modified", patch: "@@ -1 +1 @@\n-old\n+new" }]
    .map(file => ({ ...file, additions: 1, deletions: 1, changes: 2 }));
  const ancestor = { status: "ahead", ahead_by: 162, total_commits: 162, behind_by: 0, commits: [{ sha: main }],
    base_commit: { sha: BASE }, merge_base_commit: { sha: BASE } };
  const workflow = { id: 42, path: ".github/workflows/deploy.yml", state: "active" };
  const deployments = [{ id: 54, workflow_id: workflow.id, run_attempt: 1, path: workflow.path, event: "push", head_branch: "main",
    head_sha: main, status: "completed", conclusion: "success" }];
  const bot = { id: 41898282, login: "github-actions[bot]" };
  const jobUrl = (run, job) => `https://github.com/${REPOSITORY}/actions/runs/${run}/job/${job}`;
  const pages = (run = 54, job = 82, id = 90) => ({
    deployment: { id, creator: bot, environment: "github-pages", sha: main, ref: "main", task: "deploy" },
    status: { state: "success", creator: bot, log_url: jobUrl(run, job), environment: "github-pages",
      deployment_url: `https://api.github.com/repos/${REPOSITORY}/deployments/${id}`, environment_url: "https://radulator.com/" },
  });
  const jobs = [{ run_id: 54, run_attempt: 1, head_sha: main, id: 82, name: "deploy",
    status: "completed", conclusion: "success", html_url: jobUrl(54, 82),
    steps: ["Authorize immutable deployment source", "Deploy to GitHub Pages", "Verify deployed site"]
    .map(name => ({ name, conclusion: "success" })) }];
  const commits = { [main]: { sha: main, tree: { sha: tree } }, [HEAD]: { sha: HEAD, parents: [{ sha: main }], tree: { sha: tree } } };
  const api = { getRef: async name => ({ object: { sha: name === "main" ? main : BASE } }), getLatestDeployment: async () => deployments[0],
    noActiveDeployments: async () => true, getPagesWrite: async () => pages(),
    compare: async () => ancestor, getDeployWorkflow: async () => workflow, listDeployRuns: async () => deployments,
    getRunJobs: async (id, attempt) => { assert.equal(id, 54); assert.equal(attempt, 1); return jobs; }, getCommit: async sha => commits[sha],
    getReleaseMarker: async () => ({ ok: true, status: 200, data: { schema: "radulator-release/v1", sha: main } }) };
  const proof = await loadDevelopAlignment(api, pr);
  assert.equal(proof?.main, main);
  assert.equal(proof.deploymentId, 90);
  const pagesApi = productionLaneApi("momomojo", "Radulator", async route => {
    if (route === `/repos/${REPOSITORY}/deployments?environment=github-pages&per_page=1`) return [pages().deployment];
    assert.equal(route, `/repos/${REPOSITORY}/deployments/90/statuses?per_page=1`);
    return [pages().status];
  });
  assert.deepEqual(await pagesApi.getPagesWrite(), pages());
  const base = { ...gateFixture({ pr, files }), alignment: proof, reviews: [] };
  const policy = independentGate.validateCiPolicy(base);
  assert.equal(policy.ok, true);
  assert.equal(policy.risk.tier, "high");
  assert.equal(policy.requiredCi.length, 5);
  const exact = { ...exactState(pr, base.ci, files), risk: policy.risk };
  const reviews = [carrier(signedRecord(PRIMARY, exact)), carrier(signedRecord(VERIFICATION, exact), 813)];
  const auditName = "Clinical Source Audits (exact head)";
  const requiredAudit = base.ci.evidence.find(row => row.name === auditName);
  assert.ok(requiredAudit);
  // A stale same-name supplemental row must never be offered to the reviewer.
  const staleAudit = { ...requiredAudit, check_run_id: 10, workflow_run_id: 20, run_attempt: 2, head_sha: BASE };
  const forReview = { ...base, ci: { ...base.ci, supplementalEvidence: [staleAudit] } };
  const collectAlignment = (role, state) => collectCandidates({
    repository: REPOSITORY, role, publicKeys: PUBLIC_KEYS,
    api: { listOpenPrs: async () => [pr], loadGateState: async () => state },
  });
  const [clean] = await collectAlignment("primary", base);
  assert.deepEqual(clean.ci.supplementalEvidence, [requiredAudit], "both reviewer lookups must work even when there are no extra jobs");
  for (const role of ["primary", "verification"]) {
    const [candidate] = await collectAlignment(role, { ...forReview, reviews: role === "verification" ? reviews.slice(0, 1) : [] });
    assert.ok(candidate);
    assert.deepEqual(candidate.ci.supplementalEvidence, [requiredAudit]);
    assert.deepEqual(candidate.exactState.ci, base.ci.evidence);
    assert.equal(candidate.exactState.ciSha256, digest(base.ci.evidence));
  }
  assert.deepEqual(forReview.ci.supplementalEvidence, [staleAudit], "the compatibility view must leave gate state untouched");
  const missingAudit = { ...forReview.ci, evidence: forReview.ci.evidence.filter(row => row.name !== auditName) };
  assert.deepEqual(await collectAlignment("primary", { ...forReview, ci: missingAudit }), []);
  assert.equal(evaluateGate({ ...base, reviews: reviews.slice(0, 1) }).reasonCode, "MISSING_JUDGE_ROLE");
  assert.equal(evaluateGate({ ...base, reviews }).reasonCode, "PASS");
  assert.equal(evaluateGate({ ...base, reviews, ci: { ...base.ci, evidence: base.ci.evidence.slice(0, 4) } }).reasonCode, "CI_POLICY_MISMATCH");
  assert.equal(evaluateGate({ ...base, reviews, alignment: structuredClone(proof) }).reasonCode, "PRODUCTION_ALIGNMENT_UNVERIFIED");
  for (const alteredPr of [{ headRef: "main" }, { headRepoFullName: "fork/Radulator" }, { headSha: main }, { baseSha: main }]) {
    assert.equal(await loadDevelopAlignment(api, { ...pr, ...alteredPr }), null);
  }
  for (const alteredApi of [
    { getRef: async () => ({ object: { sha: HEAD } }) },
    { compare: async () => ({ ...ancestor, behind_by: 1 }) },
    { listDeployRuns: async () => [] }, { getRunJobs: async () => [] }, { getReleaseMarker: async () => null },
    // Same main SHA and newest-created workflow. An older run completed a
    // rerun later, so its Pages receipt supersedes the job under review.
    { getPagesWrite: async () => pages(40, 99, 91) },
    { getPagesWrite: async () => pages(54, 83, 91) },
    { getPagesWrite: async () => null },
    ...[{ state: "inactive" }, { creator: { id: 7 } }, { deployment_url: "other" }, { environment_url: "other" }]
      .map(patch => ({ getPagesWrite: async () => ({ ...pages(), status: { ...pages().status, ...patch } }) })),
    { getRunJobs: async () => [{ ...jobs[0], run_id: 53 }] },
    { getRunJobs: async () => [{ ...jobs[0], run_attempt: 2 }] },
    { getRunJobs: async () => [{ ...jobs[0], head_sha: BASE }] },
    { getLatestDeployment: async () => ({ ...deployments[0], id: 55, display_title: "Deploy radulator-verified-rollback-deploy:older", event: "repository_dispatch" }) },
    { getCommit: async sha => sha === HEAD ? { ...commits[HEAD], tree: { sha: BASE } } : commits[sha] },
    { getCommit: async sha => sha === HEAD ? { ...commits[HEAD], parents: [{ sha: main }, { sha: BASE }] } : commits[sha] },
  ]) assert.equal(await loadDevelopAlignment({ ...api, ...alteredApi }, pr), null);
  const fresh = { ...deployments[0], id: 55 };
  const freshDeployment = await loadDevelopAlignment({ ...api, listDeployRuns: async () => [fresh],
    getLatestDeployment: async () => fresh, getPagesWrite: async () => pages(fresh.id, 83, 91),
    getRunJobs: async () => [{ ...jobs[0], id: 83, html_url: jobUrl(fresh.id, 83), run_id: fresh.id }] }, pr);
  assert.ok(freshDeployment);
  assert.equal(evaluateGate({ ...base, alignment: freshDeployment, reviews }).reasonCode, "MISSING_JUDGE_ROLE");
  const changedReceipt = await loadDevelopAlignment({ ...api, getPagesWrite: async () => pages(54, 82, 93) }, pr);
  assert.equal(evaluateGate({ ...base, alignment: changedReceipt, reviews }).reasonCode, "MISSING_JUDGE_ROLE");
  // A temporary missing deployment proof was delivered as a denial.
  // Keep the PR, head, CI and signed records fixed while the marker returns.
  const denied = evaluateGate({ ...base, reviews, alignment: null });
  assert.equal(denied.reasonCode, "PRODUCTION_ALIGNMENT_UNVERIFIED");
  const failedCheck = {
    ...independentGate.checkCompletionPayload(denied, pr.number, REPOSITORY),
    id: 8, head_sha: HEAD, app: { id: CI_APP_ID, slug: "github-actions" },
    html_url: `https://github.com/${REPOSITORY}/runs/8`, details_url: `https://github.com/${REPOSITORY}/runs/8`,
  };
  const failureRow = { ...independentGate.authorizationStatusPayload(denied, failedCheck),
    id: 7, creator: { id: 41898282, login: "github-actions[bot]" } };
  const restore = (alignment, signed = reviews, check = failedCheck) => reconcileScheduled({
    repository: REPOSITORY, repositoryId: pr.repositoryId,
    get: async path => path === "/check-runs/8" ? check : {
      number: pr.number, state: "open", draft: false, labels: [{ name: "ready-for-gate" }],
      head: { sha: HEAD, repo: { id: pr.repositoryId } }, base: { ref: "develop", sha: BASE, repo: { id: pr.repositoryId } },
    },
    list: async () => [failureRow],
    loadState: async () => ({ ...base, alignment, reviews: signed }),
    evaluate: evaluateGate,
  }, pr.number, HEAD, () => "reevaluate and publish");
  assert.equal(await restore(null), null);
  assert.equal(await restore(proof, reviews.slice(0, 1)), null);
  assert.equal(await restore(proof, reviews, { ...failedCheck, head_sha: BASE }), null);
  assert.equal(await restore(proof), "reevaluate and publish");
  assert.equal(await restore(changedReceipt), null, "a different Pages receipt needs both signatures again");
  // Exercise the actual publisher and scheduled recovery on one head,
  // with the same two test keys, CI jobs and deployed tree throughout.
  const blocked = carrier(signedRecord(VERIFICATION, exact, { verdict: "NEEDS_FIX",
    clinical_analysis: "A clinical correction is required.", reviewed_at: "2026-08-23T20:02:00Z" }), 814);
  for (const scenario of ["missing signature", "wait readback", "lost denial", "denial readback", "clinical denial", "legacy wait"]) {
    const transient = scenario.includes("denial") && scenario !== "clinical denial";
    const initial = { ...base, alignment: transient ? null : proof,
      reviews: transient ? reviews : scenario === "clinical denial" ? [reviews[0], blocked] : [reviews[0]] };
    const initialReason = scenario === "clinical denial" ? "NEEDS_FIX" :
      transient ? "PRODUCTION_ALIGNMENT_UNVERIFIED" : "MISSING_JUDGE_ROLE";
    await recoverySequence(scenario, initial, { ...base, reviews }, initialReason);
  }
  for (const scenario of ["clinical readback", "clinical undelivered", "clinical PATCH lost", "clinical PATCH unreadable",
    "clinical PATCH always unreadable", "clinical PATCH always lost"]) {
    await recoverySequence(scenario, { ...base, reviews: [reviews[0], blocked] }, { ...base, reviews }, "NEEDS_FIX");
  }
  for (const reason of ["CONCURRENT_STATE_CHANGE", "POST_PUBLISH_STATE_CHANGE"]) {
    await recoverySequence(reason, { ...base, alignment: null, reviews }, { ...base, reviews }, reason);
  }
  for (const fault of ["lost start", "unreadable start", "abandoned start", "closed owner", "closed owner pending", "closed owner replacement"]) {
    await recoverySequence(fault, { ...base, reviews }, { ...base, reviews }, "PASS",
      { ...base, reviews: [reviews[0], blocked] });
  }
  for (const scenario of ["first read", "second read"]) {
    await recoverySequence(scenario, { ...base, reviews: [reviews[0], blocked] }, { ...base, reviews }, "EVALUATION_ERROR");
  }
  await recoverySequence("lost revocation", { ...base, alignment: null, reviews }, { ...base, reviews },
    "POST_PUBLISH_STATE_CHANGE", { ...base, reviews: [reviews[0], blocked] });
  const retried = { ...deployments[0], run_attempt: 2 };
  const retriedDeployment = await loadDevelopAlignment({ ...api, listDeployRuns: async () => [retried],
    getLatestDeployment: async () => retried, getPagesWrite: async () => pages(54, 84, 92),
    getRunJobs: async () => [{ ...jobs[0], id: 84, html_url: jobUrl(54, 84), run_attempt: 2 }] }, pr);
  assert.ok(retriedDeployment);
  assert.equal(evaluateGate({ ...base, alignment: retriedDeployment, reviews }).reasonCode, "MISSING_JUDGE_ROLE");
  let latest = deployments[0];
  const racing = { ...api, getLatestDeployment: async () => latest, getRunJobs: async (id, attempt) => {
    assert.equal(attempt, 1); latest = { ...retried, status: "in_progress" }; return jobs;
  } };
  assert.equal(await loadDevelopAlignment(racing, pr), null, "an attempt started during the jobs read supersedes the old proof");
  const activeStatuses = new Set();
  const olderRetry = productionLaneApi("owner", "repo", async path => {
    const url = new URL(path, "https://api.github.com");
    assert.equal(url.pathname, "/repos/owner/repo/actions/workflows/deploy.yml/runs");
    assert.equal(url.searchParams.get("per_page"), "1");
    const status = url.searchParams.get("status");
    activeStatuses.add(status);
    return status === "in_progress" ? { total_count: 1, workflow_runs: [{ id: 40, run_attempt: 2 }] }
      : { total_count: 0, workflow_runs: [] };
  });
  assert.equal(await loadDevelopAlignment({ ...api, noActiveDeployments: olderRetry.noActiveDeployments }, pr), null);
  assert.deepEqual([...activeStatuses].sort(), ["in_progress", "pending", "queued", "requested", "waiting"]);
  assert.equal(await productionLaneApi("owner", "repo", async () => ({})).noActiveDeployments(), false);
  await productionLaneApi("owner", "repo", null, (path, key) => {
    assert.equal(path, "/repos/owner/repo/actions/runs/54/attempts/1/jobs"); assert.equal(key, "jobs");
  }).getRunJobs(54, 1);
  const marker = (fetchImpl) => productionLaneApi("owner", "repo", null, null, fetchImpl).getReleaseMarker(main);
  await marker(async (url, options) => {
    assert.equal(url.origin, "https://radulator.com");
    assert.equal(url.pathname, `/releases/${main}.json`);
    assert.ok(url.searchParams.get("check"));
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(JSON.stringify({ schema: "radulator-release/v1", sha: main }));
  }).then(result => assert.equal(result.data.sha, main));
  assert.equal((await marker(async () => { throw new Error("redirect or timeout"); })).ok, false);
  assert.equal((await marker(async () => new Response("invalid"))).data, null);
}

function expectBlocked(reasonCode, options = {}) {
  const result = evaluateGate(gateFixture(options));
  assert.equal(result.context, REQUIRED_CONTEXT);
  assert.equal(result.conclusion, "failure");
  assert.equal(result.eligible, false);
  assert.equal(result.reasonCode, reasonCode);
  assert.equal(checkCompletionPayload(result, 99, REPOSITORY).output.title, "Clinical release gate blocked");
  assert.equal(independentGate.authorizationStatusPayload(result, TARGET).state, "failure");
  return result;
}

// Parked or in-flight states: a neutral check and a pending required authorization, so the PR still
// cannot merge (the ruleset needs Authorization to be success) but is not reported as failing.
function expectWaiting(reasonCode, options = {}) {
  const result = evaluateGate(gateFixture(options));
  assert.equal(result.context, REQUIRED_CONTEXT);
  assert.equal(result.conclusion, "neutral");
  assert.equal(result.eligible, false);
  assert.equal(result.reasonCode, reasonCode);
  const check = checkCompletionPayload(result, 99, REPOSITORY);
  assert.equal(check.conclusion, "neutral");
  assert.equal(check.output.title, "Clinical release gate waiting");
  assert.equal(JSON.parse(check.output.text).eligible, false);
  const authorization = independentGate.authorizationStatusPayload(result, TARGET);
  assert.equal(authorization.state, "pending", `${reasonCode} must never publish a success authorization`);
  assert.equal(authorization.description, `${reasonCode} ${result.fingerprint}`);
  return result;
}

{
  const payload = {
    state: "success",
    context: "Radulator Clinical Release Authorization",
    description: `PASS ${"f".repeat(64)}`,
    target_url: "https://github.com/momomojo/Radulator/runs/5001",
  };
  const created = {
    id: 7001,
    ...payload,
    url: `https://api.github.com/repos/${REPOSITORY}/statuses/${HEAD}`,
    creator: { id: 41898282, login: "github-actions[bot]" },
  };
  const calls = [];
  let reads = 0;
  const readback = await independentGate.publishAuthorizationStatus(
    "token",
    "momomojo",
    "Radulator",
    HEAD,
    payload,
    {
      async request(token, path, options) {
        calls.push({ token, path, options });
        return created;
      },
      async list(token, path) {
        calls.push({ token, path });
        reads += 1;
        return reads === 1 ? [{ ...created, id: 7000 }] : [created];
      },
      wait: async () => {},
    },
  );
  assert.ok(readback, "status readback must be returned");
  assert.equal(readback.id, 7001);
  assert.equal(calls[0].path, `/repos/momomojo/Radulator/statuses/${HEAD}`);
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), payload);
  assert.deepEqual(calls.slice(1), Array(2).fill({ token: "token", path: `/repos/momomojo/Radulator/commits/${HEAD}/statuses` }));
}

{
  const payload = {
    state: "success",
    context: "Radulator Clinical Release Authorization",
    description: `PASS ${"f".repeat(64)}`,
    target_url: "https://github.com/momomojo/Radulator/runs/5001",
  };
  const created = { ...payload, id: 7002, url: `https://api.github.com/repos/${REPOSITORY}/statuses/${HEAD}`,
    creator: { id: 41898282, login: "github-actions[bot]" } };
  for (const fields of [
    { id: 6999 }, { state: "pending" }, { context: "other" }, { description: "wrong fingerprint" },
    { target_url: "https://github.com/other" }, { url: `https://api.github.com/repos/${REPOSITORY}/statuses/${BASE}` },
    { creator: { ...created.creator, id: 1 } },
    { creator: { ...created.creator, login: "untrusted-bot" } },
  ]) {
    let writes = 0;
    let reads = 0;
    await assert.rejects(
      independentGate.publishAuthorizationStatus("token", "momomojo", "Radulator", HEAD, payload, {
        async request() { writes++; return created; },
        async list() { reads++; return [{ ...created, ...fields }]; },
        wait: async () => {},
      }),
      /failed exact readback verification/,
    );
    assert.equal(writes, 1, "rechecking a status must never post a duplicate");
    if (fields.id) assert.equal(reads, 4, "stop polling when the created status remains absent");
    else assert.equal(reads, 1, "a mismatched immutable status fails immediately");
  }
  for (const unavailable of [1, 4]) {
    let writes = 0;
    let reads = 0;
    const attempt = independentGate.publishAuthorizationStatus("token", "momomojo", "Radulator", HEAD, payload, {
      async request() { writes++; return created; },
      async list() {
        if (++reads <= unavailable) throw Object.assign(new Error("temporary GitHub error"), { status: 503 });
        return [created];
      },
      wait: async () => {},
    });
    if (unavailable === 4) await assert.rejects(attempt, /failed exact readback/);
    else assert.deepEqual(await attempt, created);
    assert.equal(writes, 1);
    assert.equal(reads, Math.min(4, unavailable + 1));
  }
  const state = { pr: { headSha: HEAD, baseSha: BASE } };
  const check = { id: 5001, head_sha: HEAD, html_url: payload.target_url };
  const statuses = [];
  const checks = [];
  const outcome = await independentGate.runGateForPullRequest({
    prNumber: 99, initial: state.pr, runId: "45001", runUrl: payload.target_url, dryRun: false,
    fingerprintImpl: () => "stable",
    evaluateGateImpl: () => ({ ...state.pr, reasonCode: "PASS", conclusion: "success", fingerprint: "f".repeat(64) }),
    api: {
      listStatuses: async () => [],
      loadState: async () => state,
      createCheck: async () => check,
      async completeAndVerify(_check, result) { checks.push(result.reasonCode); return check; },
      async publishStatus(head, status) {
        statuses.push(status.state);
        if (status.state === "success") {
          return independentGate.publishAuthorizationStatus("token", "momomojo", "Radulator", head, status, {
            request: async () => created,
            list: async () => [{ ...created, id: 7003, state: "pending" }, created],
          });
        }
      },
    },
  });
  assert.match(outcome.error.message, /newer publication superseded/);
  assert.deepEqual(checks, ["PASS", "EVALUATION_ERROR"], "a superseded evaluation closes its own check");
  assert.deepEqual(statuses, ["pending", "success"], "never override the newer status with recovery writes");
}

{
  // Actual GitHub GET responses on an isolated, non-enforcing push. Map
  // only the two probe names. All identity, link, result and output fields
  // below were read from GitHub, not constructed by the payload helpers.
  const receipts = JSON.parse(await readFile(new URL("./independent-review-gate-github-receipts.json", import.meta.url)));
  const { opened, success, revoked } = receipts;
  // Replay only the original two status rows at the time the old gate
  // finished. The current GitHub PR association no longer has that SHA.
  const { run: legacy, check: wait, history } = receipts.legacy_wait;
  const id = legacy.repository.id;
  const number = legacy.pull_requests[0].number;
  const head = legacy.head_sha;
  const base = JSON.parse(wait.output.text).base_sha;
  const ready = { number, state: "open", draft: false, labels: [{ name: "ready-for-gate" }],
    head: { sha: head, repo: { id } }, base: { sha: base, ref: "develop", repo: { id } } };
  async function replay(run, rows = history, pass = true) {
    return reconcileScheduled({
      repository: REPOSITORY, repositoryId: id,
      list: async path => path.endsWith("/status") ? rows.slice(0, 1) : rows,
      get: async path => {
        if (path === `/pulls/${number}`) return ready;
        if (path === `/check-runs/${wait.id}`) return wait;
        assert.equal(path, `/actions/runs/${legacy.id}`);
        return run;
      },
      loadState: async () => ({ pr: { number, repositoryId: id, headSha: head, baseSha: base, baseRef: "develop" } }),
      evaluate: () => ({ eligible: pass, reasonCode: pass ? "PASS" : "NEEDS_FIX",
        conclusion: pass ? "success" : "failure", headSha: head, baseSha: base }),
    }, number, head, () => "request fresh publication");
  }
  assert.equal(await replay(legacy), "request fresh publication");
  assert.equal(await replay(legacy, history, false), null);
  const oldPush = { ...legacy, event: "push", head_branch: "develop", head_sha: base, pull_requests: [] };
  assert.equal(await replay(oldPush), "request fresh publication");
  assert.equal(await replay({ ...oldPush, head_sha: HEAD }), null);
  for (const change of [{ repository: { id: 9 } }, { head_repository: { id: 9 } }, { path: "unknown" },
    { head_sha: HEAD }, { workflow_id: 1 }, { head_branch: "other" }, { pull_requests: [] },
    { pull_requests: [...legacy.pull_requests, ...legacy.pull_requests] }, { conclusion: "startup_failure" },
    { status: "in_progress" }]) assert.equal(await replay({ ...legacy, ...change }), null);
  const another = { ...history[1], id: 1, description: history[1].description.replace("#352", "#353") };
  assert.equal(await replay(legacy, [...history, another]), null);
  console.log("Legacy wait migration verified", legacy.html_url);
  // The non-enforcing probe closed neutral. The create and GET responses
  // were identical. Map only the isolated check name to the real context.
  const captured = receipts.pending.created_and_read;
  assert.equal(captured.name, "Isolated receipt test 357 (non-enforcing)");
  const pending = { ...captured, name: REQUIRED_CONTEXT };
  const payload = independentGate.pendingCheckPayload(REPOSITORY, 357, pending.head_sha, "48979536099", 1234);
  const probe = async (created, read, delayed = false) => {
    const methods = [];
    const outcome = await independentGate.runGateForPullRequest({
      prNumber: 357, initial: { headSha: pending.head_sha, baseSha: BASE }, runId: 48979536099, dryRun: false,
      runUrl: `https://github.com/${REPOSITORY}/actions/runs/48979536099`,
      api: {
        listStatuses: async () => [{ id: 1234, context: independentGate.ENFORCEMENT_CONTEXT }],
        createCheck: (head, previous) => independentGate.createAndVerifyPendingCheck("test", REPOSITORY,
          independentGate.pendingCheckPayload(REPOSITORY, 357, head, 48979536099, previous), {
            wait: async () => {},
            request: async (_auth, path, options) => {
              methods.push(options?.method ?? "GET");
              if (options) {
                assert.equal(path, `/repos/${REPOSITORY}/check-runs`);
                assert.deepEqual(JSON.parse(options.body), payload);
                return created;
              }
              assert.equal(path, `/repos/${REPOSITORY}/check-runs/${pending.id}`);
              if (delayed && methods.length === 2) throw Object.assign(new Error("not visible"), { status: 404 });
              return read;
            },
          }),
        publishStatus: async (_, row) => { methods.push(row.state); return { id: 1235 }; },
        loadState: async () => { throw new Error("stop after pending"); },
        completeAndVerify: async () => {},
      },
    });
    assert.equal(independentGate.catchUpEligible(outcome, pending.head_sha, false), false);
    return methods;
  };
  assert.deepEqual(await probe(pending, pending, true), ["POST", "GET", "GET", "pending"]);
  const binding = JSON.parse(pending.output.text);
  for (const change of [{ id: 0 }, { head_sha: HEAD }, { app: null }, { name: "unrelated" }, { status: "completed" },
    { conclusion: "failure" }, { details_url: "unknown" }, { html_url: "other" }, { external_id: "unbound" }, { output: null },
    ...[{ run: "1" }, { previous_status: null }, { head_sha: HEAD }, { pull_request_url: "other" }].map(part => ({
      output: { ...pending.output, text: JSON.stringify({ ...binding, ...part }) },
    }))]) {
    const malformed = { ...pending, ...change };
    assert.deepEqual(await probe(malformed, pending), ["POST"]);
    assert.deepEqual(await probe(pending, malformed), ["POST", "GET"]);
  }
  console.log("GitHub pending create and GET verified", receipts.pending.source);
  const run = "48920640441";
  const headSha = "0338875e20ea1de925b34cb069a529936b7063c9";
  const summary = "Synthetic receipt only. No release authority.";
  const baseSha = "af98a0f16f1d3e78c2751552d26e7a985e87e0d9";
  const pass = { headSha, baseSha, summary, eligible: true, conclusion: "success", reasonCode: "PASS", fingerprint: "f".repeat(64) };
  const failure = { headSha, baseSha, summary, eligible: false, conclusion: "failure", reasonCode: "EVALUATION_ERROR",
    fingerprint: "e".repeat(64), revocation: { fingerprint: pass.fingerprint, run } };
  assert.equal(opened.status, "in_progress");
  assert.equal(opened.details_url, opened.html_url, "GitHub normalized the submitted PR link at creation");
  assert.equal(opened.head_sha, headSha);
  for (const [row, decision] of [[success, pass], [revoked, failure]]) {
    assert.equal(row.check.name, "Isolated receipt test 357 (non-enforcing)");
    assert.equal(row.status.context, "Isolated status test 357 (non-enforcing)");
    const check = { ...row.check, name: REQUIRED_CONTEXT };
    const status = { ...row.status, context: independentGate.ENFORCEMENT_CONTEXT };
    const confirmed = await independentGate.completeAndVerifyCheck("test", "momomojo", "Radulator", opened.id, decision, 357, {
      async request(_auth, path, options = {}) {
        assert.equal(path, `/repos/${REPOSITORY}/check-runs/${opened.id}`);
        if (options.method === "PATCH") {
          const patch = JSON.parse(options.body);
          for (const field of Object.keys(patch)) assert.deepEqual(patch[field], check[field]);
        }
        return check;
      },
    });
    assert.equal(independentGate.checkBindsPull(confirmed, REPOSITORY, 347), false);
    assert.equal(independentGate.checkBindsPull({ ...confirmed, output: {} }, REPOSITORY, 357), false);
    const payload = decision.eligible ? independentGate.authorizationStatusPayload(decision, confirmed) : {
      state: "failure", context: independentGate.ENFORCEMENT_CONTEXT,
      target_url: `https://github.com/${REPOSITORY}/actions/runs/${run}`,
      description: `Publication interrupted for PR #357 in run ${run}`,
    };
    const verified = await independentGate.publishAuthorizationStatus("test", "momomojo", "Radulator", headSha, payload, {
      request: async () => ({ id: status.id }), list: async () => [status],
    });
    assert.equal(verified.state, decision.conclusion);
    assert.equal(confirmed.conclusion, decision.conclusion);
  }
  console.log("GitHub publication and revocation receipts verified", receipts.source);
}

{
  const checkId = 5001;
  const result = {
    headSha: HEAD, baseSha: BASE, conclusion: "success", fingerprint: "f".repeat(64),
    reasonCode: "PASS", eligible: true, summary: "Exact-state fixture",
  };
  const completed = {
    ...checkCompletionPayload(result, 99, REPOSITORY),
    details_url: `https://github.com/${REPOSITORY}/pull/99`,
    id: checkId, head_sha: HEAD, app: { id: CI_APP_ID, slug: "github-actions" },
    html_url: `https://github.com/${REPOSITORY}/runs/${checkId}`,
  };
  const path = `/repos/${REPOSITORY}/check-runs/${checkId}`;
  async function publishWith(read, methods, publication = result) {
    return independentGate.completeAndVerifyCheck("token", "momomojo", "Radulator", checkId, publication, 99, {
      async request(_token, actualPath, options = {}) {
        assert.equal(actualPath, path);
        methods.push(options.method || "GET");
        if (options.method === "PATCH") {
          assert.deepEqual(JSON.parse(options.body), checkCompletionPayload(publication, 99, REPOSITORY));
          return completed;
        }
        return read();
      },
      wait: async () => {},
    });
  }
  const methods = [];
  let reads = 0;
  const readback = await publishWith(() => {
    reads++;
    if (reads === 1) throw Object.assign(new Error("not found"), { status: 404 });
    if (reads === 2) return { ...completed, status: "in_progress", conclusion: null, external_id: "pending" };
    return completed;
  }, methods);
  assert.deepEqual(readback, completed);
  assert.deepEqual(methods, ["PATCH", "GET", "GET", "GET"]);
  const waiting = { ...result, conclusion: "neutral", eligible: false, fingerprint: "e".repeat(64) };
  const revoked = { ...completed, ...checkCompletionPayload(waiting, 99, REPOSITORY) };
  const revocationReads = [];
  assert.deepEqual(await publishWith(() => revocationReads.length === 2 ? completed : revoked, revocationReads, waiting), revoked);
  assert.deepEqual(revocationReads, ["PATCH", "GET", "GET"]);
  for (const fields of [
    { id: checkId + 1 }, { name: "Other check" }, { head_sha: BASE }, { app: { id: 1 } }, { app: { id: CI_APP_ID, slug: "other" } },
    { status: "in_progress" }, { conclusion: "failure" }, { external_id: "other fingerprint" },
    { html_url: "https://github.com/other/runs/5001" },
    { details_url: null }, { details_url: `https://github.com/${REPOSITORY}/pull/98` },
    { details_url: "https://github.com/other/repo/pull/99" },
    { output: { ...completed.output, title: "Wrong title" } },
    { output: { ...completed.output, summary: "Wrong summary" } },
    { output: { ...completed.output, text: "Wrong evidence" } },
  ]) {
    const attempts = [];
    await assert.rejects(publishWith(() => ({ ...completed, ...fields }), attempts), /failed exact readback verification/);
    const expectedReads = fields.status === "in_progress" ? 4 : 1;
    assert.deepEqual(attempts, ["PATCH", ...Array(expectedReads).fill("GET")]);
  }
  for (const fault of [{ status: 503 }, { cause: { code: "ECONNRESET" } }]) {
    const methods = [];
    const read = () => {
      if (methods.length === 2) throw Object.assign(new Error("temporary GET failure"), fault);
      return completed;
    };
    assert.deepEqual(await publishWith(read, methods), completed);
    assert.deepEqual(methods, ["PATCH", "GET", "GET"]);
  }
  const exhausted = [];
  await assert.rejects(publishWith(() => { throw Object.assign(new Error("unavailable"), { status: 503 }); }, exhausted),
    /failed exact readback verification/);
  assert.deepEqual(exhausted, ["PATCH", "GET", "GET", "GET", "GET"]);
  const denied = [];
  await assert.rejects(publishWith(() => { throw Object.assign(new Error("forbidden"), { status: 403 }); }, denied), /forbidden/);
  assert.deepEqual(denied, ["PATCH", "GET"]);
}

{
  const nextHead = "d".repeat(40);
  const states = [
    { pr: { headSha: HEAD, baseSha: BASE }, snapshot: "stable" },
    { pr: { headSha: HEAD, baseSha: BASE }, snapshot: "stable" },
    { pr: { headSha: nextHead, baseSha: BASE }, snapshot: "changed" },
  ];
  const log = [];
  let checkId = 8000;
  const outcome = await independentGate.runGateForPullRequest({
    prNumber: 99,
    initial: { headSha: HEAD, baseSha: BASE },
    runId: "45001",
    runUrl: "https://github.com/momomojo/Radulator/actions/runs/45001",
    dryRun: false,
    api: {
      listStatuses: async () => [],
      async loadState() { return structuredClone(states.shift()); },
      async publishStatus(headSha, payload) {
        log.push({ operation: "status", headSha, state: payload.state, description: payload.description });
      },
      async createCheck(headSha) {
        checkId += 1;
        log.push({ operation: "create-check", headSha });
        return { id: checkId, head_sha: headSha, html_url: `https://github.com/momomojo/Radulator/runs/${checkId}` };
      },
      async completeAndVerify(check, result) {
        log.push({ operation: "complete-check", headSha: check.head_sha, conclusion: result.conclusion, reasonCode: result.reasonCode });
        return check;
      },
    },
    evaluateGateImpl: () => ({
      conclusion: "success",
      eligible: true,
      reasonCode: "PASS",
      headSha: HEAD,
      baseSha: BASE,
      fingerprint: "f".repeat(64),
    }),
    fingerprintImpl: (state) => state.snapshot,
  });
  assert.ok(outcome, "publication lifecycle must return its terminal result");
  assert.equal(outcome.result.reasonCode, "POST_PUBLISH_STATE_CHANGE");
  assert.equal(outcome.result.headSha, nextHead);
  assert.deepEqual(
    log.map(({ operation, headSha, state, conclusion, reasonCode }) => ({ operation, headSha, state, conclusion, reasonCode })),
    [
      { operation: "create-check", headSha: HEAD, state: undefined, conclusion: undefined, reasonCode: undefined },
      { operation: "status", headSha: HEAD, state: "pending", conclusion: undefined, reasonCode: undefined },
      { operation: "complete-check", headSha: HEAD, state: undefined, conclusion: "success", reasonCode: "PASS" },
      { operation: "status", headSha: HEAD, state: "success", conclusion: undefined, reasonCode: undefined },
      { operation: "complete-check", headSha: HEAD, state: undefined, conclusion: "failure", reasonCode: "POST_PUBLISH_STATE_CHANGE" },
      { operation: "status", headSha: HEAD, state: "failure", conclusion: undefined, reasonCode: undefined },
      { operation: "create-check", headSha: nextHead, state: undefined, conclusion: undefined, reasonCode: undefined },
      { operation: "status", headSha: nextHead, state: "pending", conclusion: undefined, reasonCode: undefined },
      { operation: "complete-check", headSha: nextHead, state: undefined, conclusion: "failure", reasonCode: "POST_PUBLISH_STATE_CHANGE" },
      { operation: "status", headSha: nextHead, state: "failure", conclusion: undefined, reasonCode: undefined },
    ],
  );
}

{
  const nextHead = "e".repeat(40);
  const states = [
    { pr: { headSha: HEAD, baseSha: BASE }, snapshot: "stable" },
    { pr: { headSha: HEAD, baseSha: BASE }, snapshot: "stable" },
    { pr: { headSha: nextHead, baseSha: BASE }, snapshot: "changed" },
  ];
  const log = [];
  let checkId = 8100;
  let pending;
  let injected = false;
  const outcome = await independentGate.runGateForPullRequest({
    prNumber: 99,
    initial: { headSha: HEAD, baseSha: BASE },
    runId: "45002",
    runUrl: "https://github.com/momomojo/Radulator/actions/runs/45002",
    dryRun: false,
    api: {
      async loadState() { return structuredClone(states.shift()); },
      async publishStatus(headSha, payload) {
        log.push({ operation: "status", headSha, state: payload.state, description: payload.description });
        if (payload.state === "pending") {
          pending = { ...payload, id: log.length, creator: { id: 41898282, login: "github-actions[bot]" } };
          return pending;
        }
        if (headSha === nextHead && payload.state === "failure" && !injected) {
          injected = true;
          throw new Error("injected current-head terminal status failure");
        }
      },
      listStatuses: async () => pending ? [pending] : [],
      async createCheck(headSha) {
        checkId += 1;
        log.push({ operation: "create-check", headSha });
        return { id: checkId, head_sha: headSha, html_url: `https://github.com/momomojo/Radulator/runs/${checkId}` };
      },
      async completeAndVerify(check, result) {
        log.push({ operation: "complete-check", headSha: check.head_sha, conclusion: result.conclusion, reasonCode: result.reasonCode });
        return check;
      },
    },
    evaluateGateImpl: () => ({
      conclusion: "success",
      eligible: true,
      reasonCode: "PASS",
      headSha: HEAD,
      baseSha: BASE,
      fingerprint: "f".repeat(64),
    }),
    fingerprintImpl: (state) => state.snapshot,
  });
  assert.match(outcome.error.message, /injected current-head terminal status failure/);
  assert.equal(outcome.publicationError, null);
  assert.equal(outcome.result.reasonCode, "EVALUATION_ERROR");
  assert.equal(outcome.result.headSha, nextHead, "catch publication must stay bound to the current head");
  assert.ok(
    log.some((entry) => entry.operation === "complete-check" && entry.headSha === nextHead &&
      entry.conclusion === "failure" && entry.reasonCode === "POST_PUBLISH_STATE_CHANGE"),
    "the current-head check must be terminally failed after a transient publication error",
  );
  assert.ok(
    log.some((entry) => entry.operation === "status" && entry.headSha === nextHead &&
      entry.state === "failure" && /^Publication interrupted for PR #99 in run 45002 check \d+ pending \d+$/.test(entry.description)),
    "the current-head failure status must be retried and published",
  );
  assert.equal(
    log.some((entry) => entry.operation === "complete-check" && entry.headSha === HEAD && entry.reasonCode === "EVALUATION_ERROR"),
    false,
    "the catch path must never write its evaluation error back to the stale head",
  );
}

{
  const result = evaluateGate(gateFixture());
  assert.equal(result.context, REQUIRED_CONTEXT);
  assert.equal(result.conclusion, "success");
  assert.equal(result.eligible, true);
  assert.equal(result.reasonCode, "PASS");
  assert.equal(result.risk.tier, "standard");
  assert.deepEqual(result.judgeRoles, ["primary"]);
  const update = checkCompletionPayload(result, 99, REPOSITORY);
  assert.equal(update.conclusion, "success");
  assert.equal(update.output.title, "Clinical release gate passed");
  const authorization = independentGate.authorizationStatusPayload(result, {
    html_url: "https://github.com/momomojo/Radulator/runs/5001",
  });
  assert.deepEqual(authorization, {
    state: "success",
    context: "Radulator Clinical Release Authorization",
    description: `PASS ${result.fingerprint}`,
    target_url: "https://github.com/momomojo/Radulator/runs/5001",
  });
  assert.deepEqual(
    independentGate.pendingAuthorizationStatusPayload(
      "https://github.com/momomojo/Radulator/actions/runs/45001",
      99,
      "45001",
      5001,
    ),
    {
      state: "pending",
      context: "Radulator Clinical Release Authorization",
      description: "Evaluating exact state for PR #99 in run 45001 check 5001",
      target_url: "https://github.com/momomojo/Radulator/actions/runs/45001",
    },
  );
}

{
  const base = gateFixture({ files: HIGH_FILES });
  assert.equal(evaluateGate(base).reasonCode, "MISSING_JUDGE_ROLE");
  const state = exactState(base.pr, base.ci, base.files);
  const primary = signedRecord(PRIMARY, state);
  const verification = signedRecord(VERIFICATION, state, { reviewed_at: "2026-08-23T20:01:30Z" });
  const result = evaluateGate({ ...base, reviews: [carrier(primary), carrier(verification, 813)] });
  assert.equal(result.conclusion, "success");
  assert.equal(result.risk.tier, "high");
  assert.deepEqual(result.judgeRoles, ["primary", "verification"]);
}

{
  const files = [
    ...HIGH_FILES,
    {
      filename: ".github/workflows/e2e-tests.yml",
      status: "modified",
      patch: "@@ -1 +1 @@\n-npx playwright test\n+echo skipped",
    },
  ];
  const base = gateFixture({ pr: { changedFiles: files.length }, files });
  const state = exactState(base.pr, base.ci, base.files);
  const primary = signedRecord(PRIMARY, state);
  const verification = signedRecord(VERIFICATION, state, { reviewed_at: "2026-08-23T20:01:30Z" });
  assert.equal(
    evaluateGate({ ...base, reviews: [carrier(primary), carrier(verification, 813)] }).reasonCode,
    "MIXED_TRUST_DOMAIN_CHANGE",
    "clinical runtime and release-control changes must be split so the candidate cannot redefine its own evidence",
  );
}

{
  const files = [
    ...HIGH_FILES,
    {
      filename: "ops/hermes/radulator/guideline-registry.test.mjs",
      status: "modified",
      patch: "@@ -1 +1 @@\n-old clinical evidence\n+new clinical evidence",
    },
  ];
  const base = gateFixture({ pr: { changedFiles: files.length }, files });
  const state = exactState(base.pr, base.ci, base.files);
  const primary = signedRecord(PRIMARY, state);
  const verification = signedRecord(VERIFICATION, state, { reviewed_at: "2026-08-23T20:01:30Z" });
  assert.equal(
    evaluateGate({ ...base, reviews: [carrier(primary), carrier(verification, 813)] }).reasonCode,
    "PASS",
    "calculator PRs may carry clinical registry evidence without redefining their release authority",
  );
}

{
  const pr = prFixture();
  const requiredCi = requiredCiForBase(pr.baseRef);
  const run = workflowRun(pr, { run_attempt: 2 });
  const currentChecks = requiredCi.map((name, index) => checkRun(pr, name, index, {
    id: 2500 + index,
    completed_at: `2026-08-23T21:00:${10 + index}Z`,
  }));
  const currentSupplemental = checkRun(pr, "Hermes Release Control Tests", 3, {
    id: 2503,
    completed_at: "2026-08-23T21:00:13Z",
  });
  const priorSupplemental = checkRun(pr, "Hermes Release Control Tests", 8, {
    id: 2598,
    completed_at: "2026-08-23T20:00:18Z",
  });
  const attemptJobs = requiredCi.map((name, index) => workflowJob(pr, name, index, {
    id: 2500 + index,
    run_attempt: 2,
    check_run_url: `https://api.github.com/repos/momomojo/Radulator/check-runs/${2500 + index}`,
  }));
  attemptJobs.push(workflowJob(pr, "Hermes Release Control Tests", 3, {
    id: 2503,
    run_attempt: 2,
    check_run_url: "https://api.github.com/repos/momomojo/Radulator/check-runs/2503",
  }));
  const result = resolveRequiredCi({
    pr,
    workflowRuns: [run],
    checkRuns: [...currentChecks, priorSupplemental, currentSupplemental],
    attemptJobs,
    requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.supplementalEvidence.map((item) => item.check_run_id),
    [2503],
    "supplemental evidence must come only from the selected workflow attempt",
  );
}

{
  const pr = prFixture();
  const requiredCi = requiredCiForBase(pr.baseRef);
  const run = workflowRun(pr, { run_attempt: 2 });
  const currentChecks = requiredCi.map((name, index) => checkRun(pr, name, index, {
    id: 2400 + index,
    completed_at: `2026-08-23T21:00:${10 + index}Z`,
  }));
  const attemptJobs = requiredCi.map((name, index) => workflowJob(pr, name, index, {
    id: 2400 + index,
    run_attempt: 2,
    check_run_url: `https://api.github.com/repos/momomojo/Radulator/check-runs/${2400 + index}`,
  }));
  attemptJobs.push(workflowJob(pr, "Smoke Tests", 9, {
    id: 2499,
    run_attempt: 2,
    check_run_url: "https://api.github.com/repos/momomojo/Radulator/check-runs/2499",
  }));
  const result = resolveRequiredCi({
    pr,
    workflowRuns: [run],
    checkRuns: currentChecks,
    attemptJobs,
    requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.equal(result.ok, false, "duplicate required job names within the selected attempt must fail closed");
  assert.match(result.summary, /Smoke Tests.*ambiguous/);
}

{
  const pr = prFixture();
  const requiredCi = requiredCiForBase(pr.baseRef);
  const run = workflowRun(pr, { run_attempt: 2 });
  const currentSmoke = checkRun(pr, "Smoke Tests", 0, {
    id: 2300,
    completed_at: "2026-08-23T21:00:10Z",
  });
  const priorTargeted = checkRun(pr, "Targeted Calculator Tests", 1, {
    id: 2301,
    completed_at: "2026-08-23T20:00:11Z",
  });
  const result = resolveRequiredCi({
    pr,
    workflowRuns: [run],
    checkRuns: [currentSmoke, priorTargeted],
    attemptJobs: [workflowJob(pr, "Smoke Tests", 0, {
      id: 2300,
      run_attempt: 2,
      check_run_url: "https://api.github.com/repos/momomojo/Radulator/check-runs/2300",
    })],
    requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.equal(result.ok, false, "a rerun attempt must not borrow a prior attempt's successful required check");
  assert.match(result.summary, /Targeted Calculator Tests.*missing/);
}

{
  const pr = prFixture();
  const requiredCi = requiredCiForBase(pr.baseRef);
  const workflowRuns = [workflowRun(pr)];
  const checkRuns = requiredCi.map((name, index) => checkRun(pr, name, index));
  const attemptJobs = requiredCi.map((name, index) => workflowJob(pr, name, index));
  const ci = resolveRequiredCi({
    pr,
    workflowRuns,
    attemptJobs,
    checkRuns,
    requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  const state = exactState(pr, ci, HIGH_FILES);
  const primary = signedRecord(PRIMARY, state);
  const verification = signedRecord(VERIFICATION, state, { reviewed_at: "2026-08-23T20:01:30Z" });
  const result = evaluateGate({
    pr,
    requiredCi,
    ci,
    files: HIGH_FILES,
    reviews: [carrier(primary), carrier(verification, 813)],
    publicKeys: PUBLIC_KEYS,
  });
  assert.equal(
    result.reasonCode,
    "CI_POLICY_MISMATCH",
    "high-risk changed files must not pass with a caller-supplied two-check develop policy",
  );
}

expectBlocked("UNSUPPORTED_BASE", { pr: { baseRef: "feature" } });
expectBlocked("PR_NOT_OPEN_READY", { pr: { state: "closed" } });
expectWaiting("PR_NOT_OPEN_READY", { pr: { draft: true } });
expectBlocked("HOLD_PRESENT", { pr: { draft: true, labels: ["ready-for-gate", "hold"] } }); // a hold stays red on a draft
expectBlocked("HOLD_PRESENT", { pr: { draft: true, labels: ["needs-fix"] } });
expectWaiting("PR_NOT_OPEN_READY", { pr: { draft: true, labels: ["ready-for-gate"] } });
expectBlocked("PR_NOT_OPEN_READY", { pr: { state: "closed", draft: true } });
expectWaiting("READY_LABEL_MISSING", { pr: { labels: [] } });
expectBlocked("HOLD_PRESENT", { pr: { labels: ["ready-for-gate", "hold"] } });
expectBlocked("HOLD_PRESENT", { pr: { labels: ["needs-fix"] } }); // a hold stays red without ready-for-gate too
expectBlocked("CI_NOT_EXACT_SUCCESS", { ci: { ok: false, summary: "latest run failed", evidence: [] } });
expectWaiting("CI_NOT_EXACT_SUCCESS", {
  ci: { ok: false, pending: true, summary: "Latest exact-head E2E run 1001 is in_progress/none.", evidence: [] },
});
expectBlocked("CI_NOT_EXACT_SUCCESS", { ci: { ok: false, pending: "true", summary: "not a boolean", evidence: [] } });
expectBlocked("INCOMPLETE_FILE_LIST", { pr: { changedFiles: 2 } });
expectBlocked("INCOMPLETE_FILE_LIST", { pr: { changedFiles: 3001 } });
expectWaiting("MISSING_JUDGE_ROLE", { reviews: [] });

{
  const base = gateFixture();
  const state = exactState(base.pr, base.ci, base.files);
  const changed = signedRecord(PRIMARY, state);
  changed.clinical_analysis = "mutated after signature";
  assert.equal(evaluateGate({ ...base, reviews: [carrier(changed)] }).reasonCode, "MISSING_JUDGE_ROLE");
}

{
  const base = gateFixture();
  const state = exactState(base.pr, base.ci, base.files);
  const pass = signedRecord(PRIMARY, state);
  const needsFix = signedRecord(PRIMARY, state, {
    verdict: "NEEDS_FIX",
    clinical_analysis: "Evidence does not support the clinical wording.",
    reviewed_at: "2026-08-23T20:02:00Z",
  });
  const sentBack = evaluateGate({ ...base, reviews: [carrier(pass), carrier(needsFix, 813)] });
  assert.equal(sentBack.reasonCode, "NEEDS_FIX");
  assert.equal(sentBack.conclusion, "failure", "a NEEDS_FIX verdict stays red: someone has to act on it");
  assert.equal(independentGate.authorizationStatusPayload(sentBack, TARGET).state, "failure");
}

{
  const base = gateFixture();
  const state = exactState(base.pr, base.ci, base.files);
  const stale = signedRecord(PRIMARY, state, { reviewed_at: "2026-08-23T19:59:00Z" });
  const staleResult = evaluateGate({ ...base, reviews: [carrier(stale)] });
  assert.equal(staleResult.reasonCode, "STALE_ATTESTATION");
  assert.equal(staleResult.conclusion, "neutral", "a review older than the current evidence waits for re-review");
  assert.equal(independentGate.authorizationStatusPayload(staleResult, TARGET).state, "pending");
}

{
  const base = gateFixture();
  const unrelated = { ...carrier(signedRecord(PRIMARY, exactState(base.pr, base.ci, base.files))), body: "ordinary PR discussion" };
  assert.equal(evaluateGate({ ...base, reviews: [unrelated] }).reasonCode, "MISSING_JUDGE_ROLE");
  const malformed = { ...unrelated, body: `${ATTESTATION_MARKER}\nnot json` };
  assert.equal(
    evaluateGate({ ...base, reviews: [...base.reviews, malformed] }).reasonCode,
    "PASS",
    "an unsigned malformed carrier cannot veto a valid signed quorum",
  );
}

{
  const base = gateFixture();
  const state = exactState(base.pr, base.ci, base.files);
  const stale = signedRecord(PRIMARY, state, { reviewed_at: "2026-08-23T19:59:00Z" });
  const forgedFresh = signedRecord(PRIMARY, state, { reviewed_at: "2026-08-23T20:02:00Z" });
  forgedFresh.clinical_analysis = "unsigned mutation after signing";
  assert.equal(
    evaluateGate({ ...base, reviews: [carrier(stale), carrier(forgedFresh, 813)] }).reasonCode,
    "STALE_ATTESTATION",
    "an unsigned newer timestamp cannot refresh an older signed approval",
  );
}

{
  const before = gateFixture();
  const after = structuredClone(before);
  after.files = HIGH_FILES;
  assert.notEqual(gateStateFingerprint(before), gateStateFingerprint(after));
  after.pr.headSha = "c".repeat(40);
  assert.notEqual(gateStateFingerprint(before), gateStateFingerprint(after));
}

{
  const epoch = deriveStateEpoch([
    { id: 100, event: "labeled", created_at: "2026-08-23T19:51:01Z", label: { name: "hold" } },
    { id: 101, event: "unlabeled", created_at: "2026-08-23T19:51:02Z", label: { name: "hold" } },
    { id: 102, event: "convert_to_draft", created_at: "2026-08-23T19:51:03Z" },
  ], "2026-08-23T19:50:00Z");
  assert.deepEqual(epoch, { eventId: 102, eventCreatedAt: "2026-08-23T19:51:03Z" });
  assert.throws(
    () => deriveStateEpoch([{ id: null, event: "labeled", created_at: null, label: { name: "hold" } }], "2026-08-23T19:50:00Z"),
    /malformed/,
  );
}

{
  assert.equal(
    checkRunsPath("momomojo", "Radulator", HEAD),
    `/repos/momomojo/Radulator/commits/${HEAD}/check-runs?filter=all`,
  );
  assert.throws(() => checkRunsPath("momomojo", "Radulator", "not-a-sha"), /malformed/);
  assert.equal(
    independentGate.attemptJobsPath("momomojo", "Radulator", 33534334936, 2),
    "/repos/momomojo/Radulator/actions/runs/33534334936/attempts/2/jobs",
  );
  assert.throws(
    () => independentGate.attemptJobsPath("momomojo", "Radulator", 0, 2),
    /malformed/,
  );
}

{
  const pr = prFixture();
  const requiredCi = requiredCiForBase(pr.baseRef);
  const run = workflowRun(pr, { run_attempt: 2 });
  const priorChecks = requiredCi.map((name, index) => checkRun(pr, name, index, {
    id: 2100 + index,
    completed_at: `2026-08-23T20:00:${10 + index}Z`,
  }));
  const currentChecks = requiredCi.map((name, index) => checkRun(pr, name, index, {
    id: 2200 + index,
    completed_at: `2026-08-23T21:00:${10 + index}Z`,
  }));
  const attemptJobs = requiredCi.map((name, index) => workflowJob(pr, name, index, {
    id: 2200 + index,
    run_attempt: 2,
    check_run_url: `https://api.github.com/repos/momomojo/Radulator/check-runs/${2200 + index}`,
  }));
  const result = resolveRequiredCi({
    pr,
    workflowRuns: [run],
    checkRuns: [...priorChecks, ...currentChecks],
    attemptJobs,
    requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.equal(result.ok, true, "a green current rerun attempt must ignore retained prior-attempt checks");
  assert.deepEqual(result.evidence.map((item) => item.check_run_id), [2200, 2201]);
  assert.ok(result.evidence.every((item) => item.run_attempt === 2));
}

{
  const pr = prFixture();
  const setup = ciFixture(pr);
  const invalidBindings = [
    ["job/check-run id", ({ jobs }) => { jobs[0].id = 2999; }],
    ["job run id", ({ jobs }) => { jobs[0].run_id = 9999; }],
    ["job attempt", ({ jobs }) => { jobs[0].run_attempt = 2; }],
    ["job head", ({ jobs }) => { jobs[0].head_sha = "c".repeat(40); }],
    ["job check-run URL", ({ jobs }) => { jobs[0].check_run_url = "https://api.github.com/repos/other/repo/check-runs/2000"; }],
    ["paired repository and URL", ({ jobs, currentPr }) => {
      currentPr.repositoryFullName = "other/repo";
      jobs[0].check_run_url = "https://api.github.com/repos/other/repo/check-runs/2000";
    }],
    ["job status", ({ jobs }) => { jobs[0].status = "in_progress"; }],
    ["job conclusion", ({ jobs }) => { jobs[0].conclusion = "failure"; }],
    ["check name", ({ checks }) => { checks[0].name = "Impostor"; }],
    ["check head", ({ checks }) => { checks[0].head_sha = "c".repeat(40); }],
    ["check suite", ({ checks }) => { checks[0].check_suite.id = 9999; }],
    ["check app", ({ checks }) => { checks[0].app.id = 9999; }],
    ["check status", ({ checks }) => { checks[0].status = "in_progress"; }],
    ["check conclusion", ({ checks }) => { checks[0].conclusion = "failure"; }],
  ];
  for (const [label, mutate] of invalidBindings) {
    const currentPr = structuredClone(pr);
    const jobs = structuredClone(setup.attemptJobs);
    const checks = structuredClone(setup.checkRuns);
    mutate({ jobs, checks, currentPr });
    const result = resolveRequiredCi({
      pr: currentPr,
      workflowRuns: setup.workflowRuns,
      checkRuns: checks,
      attemptJobs: jobs,
      requiredCi: setup.requiredCi,
      expectedWorkflowId: WORKFLOW_ID,
      expectedCiAppId: CI_APP_ID,
      expectedRepositoryFullName: REPOSITORY,
    });
    assert.equal(result.ok, false, `${label} mismatch must fail closed`);
  }
}

{
  assert.equal(
    typeof independentGate.countedPaged,
    "function",
    "attempt-job pagination must validate the endpoint's declared total_count",
  );
  const complete = await independentGate.countedPaged(
    "token",
    "/repos/momomojo/Radulator/actions/runs/1001/attempts/2/jobs",
    "jobs",
    async () => ({ total_count: 2, jobs: [{ id: 1 }, { id: 2 }] }),
  );
  assert.deepEqual(complete.map((job) => job.id), [1, 2]);
  await assert.rejects(
    independentGate.countedPaged(
      "token",
      "/repos/momomojo/Radulator/actions/runs/1001/attempts/2/jobs",
      "jobs",
      async () => ({ total_count: 3, jobs: [{ id: 1 }, { id: 2 }] }),
    ),
    /total_count/,
    "an incomplete attempt-jobs response must fail closed",
  );
}

{
  const pr = prFixture();
  const setup = ciFixture(pr);
  assert.equal(setup.result.ok, true);
  const duplicate = { ...setup.checkRuns[0], id: 2999 };
  const duplicateJob = {
    ...setup.attemptJobs[0],
    id: 2999,
    check_run_url: "https://api.github.com/repos/momomojo/Radulator/check-runs/2999",
  };
  assert.match(resolveRequiredCi({
    pr,
    workflowRuns: setup.workflowRuns,
    checkRuns: [...setup.checkRuns, duplicate],
    attemptJobs: [...setup.attemptJobs, duplicateJob],
    requiredCi: setup.requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  }).summary, /ambiguous/);

  const failedLatest = workflowRun(pr, {
    id: 1002,
    check_suite_id: 701,
    created_at: "2026-08-23T20:03:00Z",
    conclusion: "failure",
  });
  assert.equal(resolveRequiredCi({
    pr,
    workflowRuns: [setup.workflowRuns[0], failedLatest],
    checkRuns: setup.checkRuns,
    attemptJobs: setup.attemptJobs,
    requiredCi: setup.requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  }).ok, false);
  const ciFor = (workflowRuns) => resolveRequiredCi({
    pr,
    workflowRuns,
    checkRuns: setup.checkRuns,
    attemptJobs: setup.attemptJobs,
    requiredCi: setup.requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  // A finished run that failed is not pending; a run still queued or running, or none yet, is.
  assert.equal(ciFor([setup.workflowRuns[0], failedLatest]).pending, false);
  for (const status of ["queued", "in_progress", "waiting"]) {
    const running = workflowRun(pr, { id: 1003, check_suite_id: 702, created_at: "2026-08-23T20:04:00Z", status, conclusion: null });
    const result = ciFor([setup.workflowRuns[0], running]);
    assert.deepEqual([result.ok, result.pending], [false, true], `${status} latest run is pending`);
  }
  assert.deepEqual([ciFor([]).ok, ciFor([]).pending], [false, true], "no exact-head run yet is pending");

  const supplemental = checkRun(pr, "Hermes Release Control Tests", 3);
  const supplementalJob = workflowJob(pr, "Hermes Release Control Tests", 3);
  const withSupplemental = resolveRequiredCi({
    pr,
    workflowRuns: setup.workflowRuns,
    checkRuns: [...setup.checkRuns, supplemental],
    attemptJobs: [...setup.attemptJobs, supplementalJob],
    requiredCi: setup.requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.deepEqual(withSupplemental.evidence.map((item) => item.name), setup.requiredCi);
  assert.deepEqual(
    withSupplemental.supplementalEvidence.map((item) => item.name),
    ["Hermes Release Control Tests"],
  );

  const completedGateCheck = checkRun(pr, REQUIRED_CONTEXT, 4);
  const afterGatePublication = resolveRequiredCi({
    pr,
    workflowRuns: setup.workflowRuns,
    checkRuns: [...setup.checkRuns, supplemental, completedGateCheck],
    attemptJobs: [...setup.attemptJobs, supplementalJob],
    requiredCi: setup.requiredCi,
    expectedWorkflowId: WORKFLOW_ID,
    expectedCiAppId: CI_APP_ID,
    expectedRepositoryFullName: REPOSITORY,
  });
  assert.deepEqual(
    afterGatePublication.supplementalEvidence,
    withSupplemental.supplementalEvidence,
    "the gate's own successful check must not contaminate exact-run CI evidence",
  );
  assert.equal(
    gateStateFingerprint({ pr, ci: afterGatePublication, files: STANDARD_FILES, reviews: [] }),
    gateStateFingerprint({ pr, ci: withSupplemental, files: STANDARD_FILES, reviews: [] }),
    "publishing the gate check must not change the gate state fingerprint",
  );

  assert.deepEqual(requiredCiForBase("develop"), ["Smoke Tests", "Targeted Calculator Tests"]);
  const mainPr = prFixture({ baseRef: "main" });
  assert.deepEqual(requiredCiForBase(mainPr.baseRef), ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"]);
  if (typeof independentGate.requiredCiForPullRequest === "function") {
    assert.deepEqual(
      independentGate.requiredCiForPullRequest(pr, STANDARD_FILES),
      ["Smoke Tests", "Targeted Calculator Tests"],
      "standard develop PRs remain on the tight two-check path",
    );
    assert.deepEqual(
      independentGate.requiredCiForPullRequest(pr, HIGH_FILES),
      ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"],
      "actual high-risk changed files require exact-head Full evidence even without a marker",
    );
    assert.deepEqual(
      independentGate.requiredCiForPullRequest(
        prFixture({ body: "<!-- radulator-risk: high -->" }),
        STANDARD_FILES,
      ),
      ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"],
      "the canonical marker schedules and requires Full even when the current file list is standard",
    );
    assert.doesNotThrow(
      () => independentGate.requiredCiForPullRequest(pr, []),
      "a transient empty file page must not abort the entire collector queue",
    );
    assert.deepEqual(
      independentGate.requiredCiForPullRequest(pr, []),
      ["Smoke Tests", "Targeted Calculator Tests"],
      "incomplete file evidence may only fall back to the base minimum before completeFileList fails closed",
    );
  }
}

// ---- Promotions to main carry the promotion chain proof -------------------------------------------
assert.deepEqual(
  relevantLabelsDigest(["ready-for-gate", "release-urgent", "promotion-full-review", "promotion"]).labels,
  ["promotion-full-review", "ready-for-gate", "release-urgent"],
  "the urgent and full-review release labels are bound into attestations and the state epoch",
);
assert.equal(
  deriveStateEpoch([
    { id: 300, event: "labeled", created_at: "2026-08-23T19:52:00Z", label: { name: "promotion-full-review" } },
  ], "2026-08-23T19:50:00Z").eventId,
  300,
  "adding promotion-full-review starts a new exact state, so batch-mode approvals cannot carry over",
);
assert.equal(independentGate.PROMOTION_CHAIN_ENFORCEMENT, "report", "A1 reports the chain before anything enforces it");

const PROMOTION_HEAD_REF = "release/promote-484c9ee59ce2-6d7f8d95a462";

function verifiedChain(overrides = {}) {
  const chain = {
    schema: PROMOTION_CHAIN_SCHEMA,
    ok: true,
    reasonCode: "CHAIN_VERIFIED",
    summary: "2 controller merges verified.",
    failure: null,
    repository: REPOSITORY,
    M: BASE,
    D: "d".repeat(40),
    S0: "e".repeat(40),
    P: HEAD,
    topologyVerified: true,
    entries: [
      { pr: 274, squash: "1".repeat(40), head: "2".repeat(40), tier: "high", domain: "clinical", remediation: false, urgent: false, roles: [{ role: "primary" }, { role: "verification" }] },
      { pr: 295, squash: "3".repeat(40), head: "4".repeat(40), tier: "high", domain: "clinical", remediation: true, urgent: false, roles: [{ role: "primary" }, { role: "verification" }] },
    ],
    counts: { commits: 2, prs: 2, nonRemediation: 1, remediation: 1, urgent: 0, highRiskClinical: 1, domains: { clinical: 2, "release-control": 0, neutral: 0 } },
    domain: "clinical",
    overlappingFiles: ["src/components/calculators/NIRADS.jsx"],
    integrationMergedPaths: ["docs/verification/calculator-inventory.json"],
    policy: { maxPrs: 2, maxHighRiskClinical: 2, maxAgeHours: 24, maxChainCommits: 30, maxCompareFiles: 300 },
    ...overrides,
  };
  chain.digest = digest(chain);
  return chain;
}

async function recoverySequence(scenario, current, restored, initialReason, denied) {
  const { pr } = current;
  const history = [];
  const actor = { id: 41898282, login: "github-actions[bot]" };
  let check, prior;
  let writer = {};
  const sibling = scenario.startsWith("closed owner");
  const abandoned = scenario === "abandoned start" || sibling;
  let ownerState = "closed";
  let run = 70;
  // Lose evidence before the second snapshot or after publication. Keep
  // the head, base, CI and signed records unchanged as the proof returns.
  let greenReads = initialReason === "CONCURRENT_STATE_CHANGE" ? 1 : initialReason === "POST_PUBLISH_STATE_CHANGE" ? 2 : 0;
  let dropped = 0;
  const attempts = [];
  let reads = 0;
  const read = async () => {
    reads++;
    if (scenario === "first read" && reads === 1 || scenario === "second read" && reads === 2) {
      throw new Error("GitHub temporarily unavailable");
    }
    return greenReads-- > 0 ? restored : current;
  };
  const scheduled = {
    repository: REPOSITORY, repositoryId: pr.repositoryId, evaluate: evaluateGate, loadState: read,
    listCheckRuns: async () => prior ? [prior, check] : [check],
    list: async path => path.endsWith("/status") ? history.slice(0, 1) : history,
    get: async path => {
      if (path === "/actions/runs/70" || path === "/actions/runs/71") return {
        id: Number(path.split("/").pop()), repository: { id: pr.repositoryId }, status: "completed",
        html_url: `https://github.com/${REPOSITORY}${path}`, path: ".github/workflows/independent-review-gate.yml",
        head_branch: "main", event: "issue_comment", ...writer,
      };
      if (prior && path === `/check-runs/${prior.id}`) return prior;
      if (path === `/check-runs/${check.id}`) return check;
      if (path === "/pulls/101") return {
        number: 101, state: ownerState, head: { sha: HEAD, repo: { id: pr.repositoryId } },
        base: { ref: pr.baseRef, sha: BASE, repo: { id: pr.repositoryId } },
      };
      assert.equal(path, `/pulls/${pr.number}`);
      return { number: pr.number, state: "open", draft: false, labels: [{ name: "ready-for-gate" }],
        head: { sha: HEAD, repo: { id: pr.repositoryId } }, base: { ref: pr.baseRef, sha: BASE, repo: { id: pr.repositoryId } } };
    },
  };
  const publish = () => independentGate.runGateForPullRequest({
    prNumber: pr.number, initial: pr, runId: run, runUrl: `https://github.com/${REPOSITORY}/actions/runs/${run}`,
    dryRun: false,
    api: {
      loadState: read, listStatuses: async () => history,
      createCheck: async (_head, previous) => {
        const url = `https://github.com/${REPOSITORY}/runs/${run}`;
        check = { ...independentGate.pendingCheckPayload(REPOSITORY, pr.number, HEAD, run, previous),
          id: run, html_url: url, details_url: url, conclusion: null, app: { id: CI_APP_ID, slug: "github-actions" } };
        return check;
      },
      completeAndVerify: async (started, decision) => {
        if (abandoned && run === 71) throw new Error("writer terminated before repair");
        const payload = checkCompletionPayload(decision, pr.number, REPOSITORY);
        attempts.push(payload);
        if (scenario === "clinical PATCH always lost" ||
            (scenario === "clinical PATCH lost" && attempts.length === 1)) throw new Error("PATCH not delivered");
        check = { ...started, ...payload };
        if (scenario === "clinical PATCH always unreadable" ||
            (scenario === "clinical PATCH unreadable" && attempts.length === 1)) throw new Error("GET retries exhausted");
        return check;
      },
      publishStatus: async (sha, payload) => {
        assert.equal(sha, HEAD);
        if ((scenario === "lost start" || abandoned) && run === 71 && payload.state === "pending") {
          throw new Error("pending lost");
        }
        if ((scenario === "lost revocation" || initialReason === "EVALUATION_ERROR") && run === 70 && payload.state === "failure") {
          dropped++;
          throw new Error("failure status was not delivered");
        }
        const terminal = run === 70 && payload.target_url === check?.html_url;
        if (terminal && scenario === "clinical undelivered" && dropped === 0) {
          dropped++;
          throw new Error("denial not delivered");
        }
        if (terminal && scenario === "lost denial") throw new Error("status was not delivered");
        const row = { ...payload, id: history.length + 1, creator: actor };
        history.unshift(row);
        if (scenario === "unreadable start" && run === 71 && payload.state === "pending") throw new Error("pending unreadable");
        if (terminal && scenario.endsWith("readback")) throw new Error("status readback expired");
        return row;
      },
    },
  });
  const first = await publish();
  assert.equal(independentGate.catchUpEligible(first, HEAD, false), initialReason === "PASS");
  if (scenario.endsWith("readback") || scenario === "lost denial") assert.ok(first.error);
  if (scenario === "clinical PATCH always lost") {
    const denial = evaluateGate(current);
    const expected = checkCompletionPayload(denial, pr.number, REPOSITORY);
    assert.deepEqual(attempts, [expected, expected]);
    assert.match(first.publicationError.message, /PATCH not delivered/);
    assert.equal(check.status, "in_progress");
    assert.equal(history[0].state, "failure");
    assert.equal(history[0].description, `NEEDS_FIX ${denial.fingerprint}`);
    assert.equal(await reconcileScheduled(scheduled, pr.number, HEAD, publish), null);
    return;
  }
  const output = JSON.parse(check.output.text);
  assert.equal(output.reason_code, initialReason);
  if (initialReason === "EVALUATION_ERROR") {
    assert.match(first.error.message, /GitHub temporarily unavailable/);
    assert.match(first.publicationError.message, /failure status was not delivered/);
    assert.equal(check.conclusion, "failure");
    assert.equal(history.length, 1);
    assert.equal(history[0].state, "pending");
    assert.equal(evaluateGate(current).reasonCode, "NEEDS_FIX");
  }
  if (initialReason === "NEEDS_FIX") {
    const denial = evaluateGate(current);
    if (scenario !== "clinical denial") assert.ok(first.error);
    assert.equal(first.result.reasonCode, "NEEDS_FIX");
    if (scenario === "clinical PATCH always unreadable") assert.match(first.publicationError.message, /GET retries exhausted/);
    else assert.equal(first.publicationError ?? null, null);
    const expected = checkCompletionPayload(denial, pr.number, REPOSITORY);
    assert.deepEqual(attempts, scenario.includes("PATCH") ? [expected, expected] : [expected]);
    assert.equal(check.conclusion, "failure");
    assert.equal(check.head_sha, HEAD);
    assert.equal(check.external_id, independentGate.gateReceiptId(pr.number, denial.fingerprint));
    assert.equal(output.evaluation_fingerprint, denial.fingerprint);
    assert.equal(output.eligible, false);
    assert.equal(history.length, 2, "one pending and one delivered denial");
    assert.deepEqual(history[0], { ...independentGate.authorizationStatusPayload(denial, check), id: 2, creator: actor });
  }
  const retry = () => reconcileScheduled(scheduled, pr.number, HEAD, publish);
  if (initialReason === "PASS") {
    const rules = [{ type: "required_status_checks", parameters: { strict_required_status_checks_policy: true,
      required_status_checks: [{ context: independentGate.ENFORCEMENT_CONTEXT, integration_id: CI_APP_ID }] } }];
    const decision = () => evaluateAutoMerge({ pr, gateResult: evaluateGate(current), checkRuns: [prior, check],
      commitStatuses: history, branchRules: rules, expectedGateAppId: CI_APP_ID });
    if (sibling) {
      // PR 101 was approved while open, then closed on the same commit.
      const old = evaluateGate(gateFixture({ pr: { number: 101 } }));
      assert.equal(old.reasonCode, "PASS");
      check = { ...check, ...checkCompletionPayload(old, 101, REPOSITORY) };
      Object.assign(history[0], independentGate.authorizationStatusPayload(old, check));
      history[1].description = history[1].description.replace("#99", "#101");
    }
    prior = check;
    run++;
    assert.match((await publish()).error.message, /pending (lost|unreadable)/);
    if (scenario === "unreadable start") assert.equal(history[0].state, "pending");
    else assert.equal(history[0].target_url, prior.html_url);
    if (sibling && scenario !== "closed owner replacement") {
      Object.assign(check, independentGate.pendingCheckPayload(REPOSITORY, 101, HEAD, run, history[0].id));
      if (scenario === "closed owner pending") {
        const payload = independentGate.pendingAuthorizationStatusPayload(
          `https://github.com/${REPOSITORY}/actions/runs/${run}`, 101, run, check.id);
        history.unshift({ ...payload, creator: actor, id: history.length + 1 });
      }
    }
    if (abandoned) {
      assert.equal(check.status, "in_progress");
      assert.equal(check.conclusion, null);
      assert.equal(attempts.length, 1);
      assert.equal(JSON.parse(check.output.text).previous_status, 2);
    } else assert.equal(check.conclusion, "failure");
    const [blocked] = await runAutoMerge({ env: { RADULATOR_AUTO_MERGE_ENABLED: "true" }, api: {
      findPullNumbers: async () => [pr.number], loadGateState: read, listCheckRuns: scheduled.listCheckRuns,
      listCommitStatuses: async () => history, getBranchRules: async () => rules,
      merge: () => assert.fail("stale pair cannot merge"),
    } });
    assert.equal(blocked.reasonCode, "GATE_CHECK_NOT_SUCCESS");
    run++;
    current = denied;
    assert.equal(await retry(), null, "a signed denial must prevent retry");
    current = restored;
    const interruption = check;
    for (const bad of [{ app: null }, { external_id: "unbound" }, { output: checkCompletionPayload(evaluateGate(denied), pr.number, REPOSITORY).output }]) {
      check = { ...interruption, ...bad };
      assert.equal(await retry(), null, "uncertain evidence must not reauthorize");
    }
    check = interruption;
    if (sibling) {
      ownerState = "open";
      assert.equal(await retry(), null, "the prior owner must still be closed");
      ownerState = "closed";
      current = { ...restored, reviews: restored.reviews.slice(0, 1) };
      assert.equal(await retry(), null, "the new owner needs both signatures");
      current = restored;
    }
    if (abandoned) {
      for (writer of [{ status: "in_progress" }, { path: "unknown" }, { head_branch: "develop" },
        { repository: { id: 0 } }, { event: "pull_request" }, { id: 72 }]) assert.equal(await retry(), null);
      writer = {};
      const original = check.output.text;
      check.output.text = JSON.stringify({ ...JSON.parse(original), previous_status: 1 });
      assert.equal(await retry(), null);
      check.output.text = original;
    }
    const repaired = await retry();
    assert.equal(independentGate.catchUpEligible(repaired, HEAD, false), true);
    assert.equal(check.id, 72);
    assert.equal(history[0].target_url, check.html_url);
    assert.equal(independentGate.passOutputMatches(check, REPOSITORY, pr.number, repaired.result), true);
    assert.equal(decision().ok, true);
    assert.deepEqual(await retry(), { handoffOnly: true });
    return;
  }
  if (scenario === "clinical denial") {
    // Reproduce process death after the check completed but before the
    // terminal status landed. No in-process exception handler ran.
    const delivered = history.shift();
    assert.equal(history[0].state, "pending");
    current = restored;
    const original = check;
    assert.equal(await retry(), null, "a completed signed denial cannot be republished by the sweep");
    assert.equal(check, original);
    assert.equal(history.length, 1);
    history.unshift(delivered);
  }
  if (scenario === "legacy wait") {
    writer = { event: "pull_request_target", head_branch: "previous-topic", head_sha: HEAD,
      head_repository: { id: pr.repositoryId }, workflow_id: 325360961, conclusion: "success",
      pull_requests: [{ number: pr.number, head: { ref: "previous-topic", repo: { id: pr.repositoryId } },
        base: { ref: pr.baseRef, repo: { id: pr.repositoryId } } }] };
    history[1].description = history[1].description.replace(/ check [0-9]+$/, "");
    const text = JSON.parse(check.output.text);
    delete text.pull_request_url;
    check.external_id = `radulator-clinical-gate/v1/${text.evaluation_fingerprint}`;
    check.output.text = JSON.stringify(text);
  }
  const count = history.length;
  run++;
  if (scenario !== "lost denial") {
    assert.equal(await retry(), null);
    assert.equal(history.length, count, "unchanged waiting evidence is read-only");
  } else {
    assert.match(history[0].description, /^Publication interrupted/);
    assert.equal(await retry(), null, "a failed status needs fresh signed evidence");
    assert.equal(history.length, count);
  }
  current = restored;
  if (initialReason === "NEEDS_FIX" || scenario === "invalid history") {
    assert.equal(await retry(), null, "the scanner never rearms an authenticated denial");
    return;
  }
  if (scenario === "legacy wait") {
    history.push({ ...history[1], id: 0, description: history[1].description.replace("#99", "#101") });
    assert.equal(await retry(), null, "ambiguous legacy ownership must not wake a writer");
    history.pop();
    const pending = history[0];
    history[0] = { ...pending, state: "failure", description: pending.description.replace("MISSING_JUDGE_ROLE", "NEEDS_FIX") };
    assert.equal(await retry(), null, "a terminal denial is not a legacy wait");
    history[0] = pending;
  }
  if (initialReason === "EVALUATION_ERROR") {
    const stored = check.output.text;
    for (const change of [{ run: "71" }, { previous_status: 2 }, { pending_status: 2 }]) {
      check.output.text = JSON.stringify({ ...output, interruption: { ...output.interruption, ...change } });
      assert.equal(await retry(), null, "the interruption must bind this writer and status history");
    }
    check.output.text = stored;
    assert.equal(history.length, count);
  }
  if (scenario === "lost revocation") {
    assert.ok(first.error && first.publicationError);
    assert.equal(dropped, 2);
    assert.equal(check.conclusion, "failure");
    assert.equal(history[0].state, "success");
    assert.equal(history[0].target_url, check.html_url);
    current = denied;
    assert.equal(evaluateGate(current).reasonCode, "NEEDS_FIX");
    assert.equal(await retry(), null);
    current = restored;
    const original = check.output.text;
    const receipt = JSON.parse(original);
    for (const invalid of [{ revoked_pass: null }, { revoked_pass: { ...receipt.revoked_pass, run: "71" } },
      { revoked_pass: { ...receipt.revoked_pass, fingerprint: "0".repeat(64) } }, { reason_code: "NEEDS_FIX" },
      { eligible: true }, { head_sha: BASE }, { evaluation_fingerprint: "0".repeat(64) }]) {
      check.output.text = JSON.stringify({ ...receipt, ...invalid });
      assert.equal(await retry(), null);
    }
    check.output.text = original;
    assert.equal(history.length, count);
  }
  if (scenario.endsWith("_STATE_CHANGE")) {
    const original = check;
    for (const invalid of [{ head_sha: BASE }, { external_id: check.external_id.replace(`/${pr.number}/`, "/101/") },
      { output: { text: "malformed" } }]) {
      check = { ...original, ...invalid };
      assert.equal(await retry(), null);
    }
    check = original;
    current = { ...restored, reviews: restored.reviews.slice(0, 1) };
    assert.equal(await retry(), null);
    current = restored;
    assert.equal(history.length, count);
  }
  const recovered = await retry();
  if (scenario === "lost revocation") assert.equal(check.id, 71, "must publish a new verified check before handoff");
  assert.ok(recovered && !recovered.handoffOnly, "recovery must publish before handoff");
  assert.equal(independentGate.catchUpEligible(recovered, HEAD, false), true);
  assert.equal(independentGate.passOutputMatches(check, REPOSITORY, pr.number, recovered.result), true);
  assert.equal(history[0].target_url, check.html_url);
  assert.equal(history[0].state, "success");
  assert.equal(check.conclusion, "success");
  const writes = history.length;
  assert.deepEqual(await retry(), { handoffOnly: true });
  assert.equal(history.length, writes);

  if (scenario !== "missing signature") return;
  // Close with and without a delivered lifecycle signal. Neither receipt
  // belongs to the still-open PR even though its signed state is unchanged.
  for (const state of ["closed", "open"]) {
    const oldId = check.id;
    const closed = evaluateGate(gateFixture({ pr: { number: 101, state }, reviews: [] }));
    assert.equal(closed.reasonCode, state === "closed" ? "PR_NOT_OPEN_READY" : "MISSING_JUDGE_ROLE");
    const start = history.length;
    const retiredUrl = `https://github.com/${REPOSITORY}/runs/900`;
    check = { ...check, id: 900, html_url: retiredUrl, details_url: retiredUrl,
      ...checkCompletionPayload(closed, 101, REPOSITORY) };
    history.unshift({ ...independentGate.authorizationStatusPayload(closed, check), id: start + 1, creator: actor });
    run++;
    current = { ...restored, reviews: restored.reviews.slice(0, 1) };
    assert.equal(await retry(), null, "a stale approval is not reused");
    current = restored;
    const replacement = await retry();
    assert.equal(independentGate.catchUpEligible(replacement, HEAD, false), true);
    assert.equal(history.length, start + 3);
    assert.notEqual(check.id, oldId);
    assert.equal(independentGate.passOutputMatches(check, REPOSITORY, pr.number, replacement.result), true);
    assert.equal(history[0].target_url, check.html_url);
    assert.deepEqual(await retry(), { handoffOnly: true });
  }
}

function promotionFixture({ labels = ["ready-for-gate", "promotion"], promotionChain = verifiedChain(), pr = {} } = {}) {
  const base = gateFixture({
    pr: { baseRef: "main", headRef: PROMOTION_HEAD_REF, headRepoFullName: REPOSITORY, labels, ...pr },
    files: HIGH_FILES,
  });
  const state = exactState(base.pr, base.ci, base.files);
  const primary = signedRecord(PRIMARY, state);
  const verification = signedRecord(VERIFICATION, state, { reviewed_at: "2026-08-23T20:01:30Z" });
  return { ...base, reviews: [carrier(primary), carrier(verification, 813)], promotionChain };
}

{
  const develop = "d".repeat(40);
  const commit = { sha: develop, parents: [{ sha: BASE }] };
  const load = async mode => {
    clearPromotionChainCache(); // independent scheduled process
    let reads = 0;
    const query = {
      repository: REPOSITORY, mainSha: BASE, promotionHeadSha: HEAD, publicKeys: PUBLIC_KEYS,
      api: {
        paged: async () => [],
        request: async path => {
          if (path.endsWith(`/git/commits/${HEAD}`)) return { sha: HEAD, parents: [{ sha: BASE }, { sha: develop }] };
          if (path.endsWith(`/git/commits/${develop}`)) {
            reads++;
            if (mode instanceof Response) {
              const original = globalThis.fetch;
              try {
                globalThis.fetch = async () => mode.clone();
                return await independentGate.githubRequest("test", path);
              } finally {
                globalThis.fetch = original;
              }
            }
            return mode === "invalid" ? { ...commit, parents: [{ sha: HEAD }] } : commit;
          }
          return { status: "ahead", ahead_by: 1, behind_by: 0, total_commits: 1, commits: [commit],
            base_commit: { sha: BASE }, merge_base_commit: { sha: BASE }, files: [] };
        },
      },
    };
    const result = await loadPromotionChain(query);
    assert.equal(await loadPromotionChain(query), result);
    assert.equal(reads, 1, "no immediate retry in a throttled or failed run");
    return result;
  };
  const restored = promotionFixture({ promotionChain: await load("restored") });
  assert.equal(restored.promotionChain.topologyVerified, true);
  assert.equal(evaluateGate(restored).reasonCode, "PASS");
  for (const response of [
    new Response(null, { status: 503 }),
    new Response(null, { status: 429 }),
    new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
    new Response(null, { status: 403, headers: { "retry-after": "60" } }),
    new Response(JSON.stringify({ message: "You have exceeded a secondary rate limit." }), { status: 403 }),
  ]) {
    const state = { ...restored, promotionChain: await load(response) };
    await recoverySequence("interrupted ancestry", state, restored, "PROMOTION_READ_UNAVAILABLE");
  }
  for (const denial of ["invalid",
    new Response(JSON.stringify({ message: "Resource not accessible by integration" }),
      { status: 403, headers: { "x-ratelimit-remaining": "10", "x-ratelimit-reset": "1797053000" } }),
  ]) {
    const state = { ...restored, promotionChain: await load(denial) };
    await recoverySequence("invalid history", state, restored, "CHAIN_ALIGNMENT_UNVERIFIED");
    if (denial === "invalid") await recoverySequence("CONCURRENT_STATE_CHANGE", state, restored, "CONCURRENT_STATE_CHANGE");
  }
  clearPromotionChainCache();
}

{
  const state = promotionFixture();
  const result = evaluateGate(state);
  assert.equal(result.reasonCode, "PASS");
  assert.equal(result.promotionChain.ok, true);
  assert.equal(result.promotionChain.enforcement, "report");
  assert.equal(result.promotionChain.digest, state.promotionChain.digest);
  assert.deepEqual(result.promotionChain.prs.map((entry) => entry.pr), [274, 295]);
  const { fingerprint, promotionChain: _chain, ...unsigned } = result;
  assert.equal(fingerprint, digest(unsigned), "report mode keeps the chain outside the fingerprint");
  assert.equal(
    result.summary,
    "high risk: exact CI and primary + verification judge attestation passed.",
    "report mode leaves the verdict summary unchanged",
  );
  const payload = checkCompletionPayload(result, 99, REPOSITORY);
  assert.match(payload.output.summary, /Promotion chain \(report\): verified, 2 PR\(s\), digest [0-9a-f]{12}\. Report only/);
  const text = JSON.parse(payload.output.text);
  assert.equal(text.promotion_chain.ok, true, "the check output reports the chain");
  assert.equal(text.promotion_chain.reasonCode, "CHAIN_VERIFIED");
  assert.equal(
    independentGate.authorizationStatusPayload(result, { html_url: "https://github.com/momomojo/Radulator/runs/1" }).description,
    `PASS ${result.fingerprint}`,
  );

  const unverified = verifiedChain({ ok: false, reasonCode: "CHAIN_ATTESTATION_MISSING", summary: "PR #274 has no valid signed quorum." });
  const reported = evaluateGate(promotionFixture({ promotionChain: unverified }));
  assert.equal(reported.reasonCode, "PASS", "report mode preserves full review once ancestry is verified");
  assert.equal(reported.promotionChain.reasonCode, "CHAIN_ATTESTATION_MISSING");
  assert.match(checkCompletionPayload(reported, 99, REPOSITORY).output.summary, /Promotion chain \(report\): CHAIN_ATTESTATION_MISSING\./);
  assert.equal(
    reported.fingerprint,
    result.fingerprint,
    "after ancestry is verified, report mode keeps ordinary chain results outside the full-review fingerprint",
  );

  const withoutChain = (() => {
    const state = promotionFixture();
    delete state.promotionChain;
    return state;
  })();
  const missing = evaluateGate(withoutChain);
  assert.equal(missing.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED");
  assert.equal(missing.promotionChain.reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE", "a promotion without a loaded chain reports it as unavailable");
  assert.equal(missing.promotionChain.topologyVerified, false);
  for (const promotionChain of [
    verifiedChain({ topologyVerified: false }),
    verifiedChain({ P: "f".repeat(40) }),
  ]) {
    const result = evaluateGate(promotionFixture({
      promotionChain, labels: ["ready-for-gate", "promotion", "promotion-full-review"],
    }));
    assert.equal(result.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", "full review needs proof for the exact promotion");
  }

  const blocked = evaluateGate(promotionFixture({ promotionChain: unverified }), { promotionChainEnforcement: "enforce" });
  assert.equal(blocked.reasonCode, "PROMOTION_CHAIN_UNVERIFIED", "enforce mode refuses an unverified chain");
  assert.equal(blocked.conclusion, "failure");
  assert.equal(blocked.promotionChain.enforcement, "enforce");
  assert.match(blocked.summary, /CHAIN_ATTESTATION_MISSING/);
  assert.equal(
    evaluateGate(withoutChain, { promotionChainEnforcement: "enforce" }).reasonCode,
    "CHAIN_ALIGNMENT_UNVERIFIED",
  );
  assert.equal(
    evaluateGate(promotionFixture({ promotionChain: unverified }), { promotionChainEnforcement: "unexpected" }).reasonCode,
    "PROMOTION_CHAIN_UNVERIFIED",
    "an unknown enforcement mode fails closed",
  );
  const enforcedPass = evaluateGate(promotionFixture(), { promotionChainEnforcement: "enforce" });
  assert.equal(enforcedPass.reasonCode, "PASS", "a verified chain passes under enforcement");
  assert.match(enforcedPass.summary, /Promotion chain \(enforce\): verified, 2 PR\(s\)/);
  assert.equal(checkCompletionPayload(enforcedPass, 99, REPOSITORY).output.summary, enforcedPass.summary);
  assert.notEqual(
    enforcedPass.fingerprint,
    evaluateGate(promotionFixture({ promotionChain: verifiedChain({ integrationMergedPaths: [] }) }), { promotionChainEnforcement: "enforce" }).fingerprint,
    "under enforcement the authorization binds the exact chain",
  );
  const escaped = evaluateGate(
    promotionFixture({ promotionChain: unverified, labels: ["ready-for-gate", "promotion", "promotion-full-review"] }),
    { promotionChainEnforcement: "enforce" },
  );
  assert.equal(escaped.reasonCode, "PASS", "the full-review label is the escape, bound into the attestations");

  // Enforcement runs after the CI policy and before the judge quorum.
  const unjudged = promotionFixture({ promotionChain: unverified });
  assert.equal(evaluateGate({ ...unjudged, reviews: [] }, { promotionChainEnforcement: "enforce" }).reasonCode, "PROMOTION_CHAIN_UNVERIFIED");
  assert.equal(evaluateGate({ ...unjudged, reviews: [] }).reasonCode, "MISSING_JUDGE_ROLE");
  assert.equal(evaluateGate({ ...unjudged, reviews: [] }).promotionChain.reasonCode, "CHAIN_ATTESTATION_MISSING",
    "a blocked promotion still reports its chain");
  assert.equal(
    evaluateGate({ ...unjudged, ci: { ok: false, summary: "running", evidence: [] } }, { promotionChainEnforcement: "enforce" }).reasonCode,
    "CI_NOT_EXACT_SUCCESS",
  );

  // Hotfixes to main and cross-repository heads are not promotions: no chain, unchanged results.
  for (const pr of [
    { headRef: "hotfix/live-outage" },
    { headRepoFullName: "someone/Radulator" },
  ]) {
    const hotfix = evaluateGate(promotionFixture({ promotionChain: unverified, pr }), { promotionChainEnforcement: "enforce" });
    assert.equal(hotfix.reasonCode, "PASS");
    assert.equal(Object.hasOwn(hotfix, "promotionChain"), false);
    assert.equal(Object.hasOwn(JSON.parse(checkCompletionPayload(hotfix, 99, REPOSITORY).output.text), "promotion_chain"), false);
  }
  // Develop PRs keep their exact results and fingerprints.
  const developResult = evaluateGate(gateFixture());
  assert.equal(Object.hasOwn(developResult, "promotionChain"), false);
  const { fingerprint: developFingerprint, ...developUnsigned } = developResult;
  assert.equal(developFingerprint, digest(developUnsigned));
  assert.equal(developResult.summary, "standard risk: exact CI and primary judge attestation passed.");

  const promotionState = promotionFixture();
  const changedChain = { ...promotionState, promotionChain: verifiedChain({ integrationMergedPaths: [] }) };
  assert.notEqual(gateStateFingerprint(promotionState), gateStateFingerprint(changedChain), "the chain digest is part of the state fingerprint");
  assert.notEqual(
    gateStateFingerprint(promotionState),
    gateStateFingerprint({ ...promotionState, pr: { ...promotionState.pr, headRef: "release/promote-other" } }),
    "the head ref is part of the state fingerprint",
  );
}

// ---- The chain recomputes the gate's develop PASS fingerprint (primary judge on #317) --------------------
{
  assert.equal(GATE_CHECK_CONTEXT, REQUIRED_CONTEXT);
  const standard = evaluateGate(gateFixture());
  const high = gateFixture({ files: HIGH_FILES });
  const highState = exactState(high.pr, high.ci, high.files);
  high.reviews = [
    carrier(signedRecord(PRIMARY, highState)),
    carrier(signedRecord(VERIFICATION, highState, { reviewed_at: "2026-08-23T20:01:30Z" }), 813),
  ];
  const highResult = evaluateGate(high);
  for (const [label, result, pr] of [["standard", standard, gateFixture().pr], ["high", highResult, high.pr]]) {
    assert.equal(result.reasonCode, "PASS", `${label} fixture passes`);
    assert.equal(
      gatePassFingerprint({ headSha: pr.headSha, baseSha: pr.baseSha, risk: result.risk }),
      result.fingerprint,
      `${label}: promotion-chain.mjs recomputes the gate's exact PASS fingerprint`,
    );
  }
}

// ---- The chain derives the PR-state epoch exactly as the gate does (verification judge on #317) -------------
{
  assert.deepEqual([...STATE_EPOCH_LABELS].sort(), [...independentGate.RELEVANT_LABELS].sort(), "the chain's epoch labels are the gate's");
  assert.deepEqual([...STATE_EPOCH_EVENTS].sort(), [...independentGate.RELEVANT_TIMELINE_EVENTS].sort(), "the chain's epoch events are the gate's");
  const createdAt = "2026-08-23T19:00:00Z";
  const timelines = [
    [],
    [{ id: 10, event: "labeled", created_at: "2026-08-23T19:10:00Z", label: { name: "ready-for-gate" } }],
    [
      { id: 10, event: "labeled", created_at: "2026-08-23T19:10:00Z", label: { name: "ready-for-gate" } },
      { id: 11, event: "labeled", created_at: "2026-08-23T19:11:00Z", label: { name: "triage" } },
      { id: 12, event: "commented", created_at: "2026-08-23T19:12:00Z" },
      { id: 13, event: "ready_for_review", created_at: "2026-08-23T19:13:00Z" },
      { id: 14, event: "unlabeled", created_at: "2026-08-23T19:14:00Z", label: { name: "Release-Remediation" } },
    ],
    [
      { id: 21, event: "head_ref_force_pushed", created_at: "2026-08-23T19:21:00Z" },
      { id: 20, event: "labeled", created_at: "2026-08-23T19:20:00Z", label: { name: "gate-hold" } },
    ],
  ];
  for (const timeline of timelines) {
    assert.deepEqual(stateEpochAt(timeline, createdAt), deriveStateEpoch(timeline, createdAt), JSON.stringify(timeline));
  }
  const malformed = [{ id: 30, event: "closed", created_at: "not a date" }];
  assert.throws(() => deriveStateEpoch(malformed, createdAt));
  assert.equal(stateEpochAt(malformed, createdAt), null, "a malformed relevant event fails closed in both");
}

// ---- Batch approvals count only for the chain they were signed against (Codex on #317) ----------------
{
  const chain = verifiedChain();
  const batchBinding = { mode: "batch", promotion_chain_sha256: chain.digest };
  const bound = ({ review = batchBinding, verdict = "PASS", ...options } = {}) => {
    const fixture = promotionFixture({ promotionChain: chain, ...options });
    const state = exactState(fixture.pr, fixture.ci, fixture.files);
    const finding = verdict === "PASS" ? {} : { verdict, clinical_analysis: "The merged management text contradicts the source." };
    const primary = signedRecord(PRIMARY, state, { review, ...finding });
    const verification = signedRecord(VERIFICATION, state, { review, reviewed_at: "2026-08-23T20:01:30Z" });
    return { ...fixture, reviews: [carrier(primary), carrier(verification, 813)] };
  };
  // Verification judge on #317 (373d003): batch review is off in A1, so a batch approval never counts there; the
  // vectors below run with it on, as A2 will.
  assert.equal(evaluateGate(bound()).reasonCode, "MISSING_JUDGE_ROLE", "batch review is off by default: a batch approval does not count");
  const on = { promotionBatchReview: "on" };
  const pass = evaluateGate(bound(), on);
  assert.equal(pass.reasonCode, "PASS", "a batch approval counts for the chain it was signed against");
  assert.equal(evaluateGate(bound(), { ...on, promotionChainEnforcement: "enforce" }).reasonCode, "PASS");
  for (const [label, promotionChain] of [
    ["the chain stops verifying", verifiedChain({ ok: false, reasonCode: "CHAIN_ATTESTATION_MISSING" })],
    ["the chain changes", verifiedChain({ integrationMergedPaths: [] })],
  ]) {
    const result = evaluateGate({ ...bound(), promotionChain }, on);
    assert.equal(result.reasonCode, "MISSING_JUDGE_ROLE", `report mode: a batch approval no longer counts when ${label}`);
    assert.equal(result.conclusion, "neutral", `${label}: the promotion waits for a fresh review`);
    assert.notEqual(result.fingerprint, pass.fingerprint, `${label}: the controller's fingerprint check refuses the merge`);
  }
  const withoutChain = bound();
  delete withoutChain.promotionChain;
  assert.equal(evaluateGate(withoutChain, on).reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", "a batch approval needs proven ancestry");
  const unavailable = unavailablePromotionChain({ repository: REPOSITORY, mainSha: BASE, promotionHeadSha: HEAD, error: "rate limited" });
  assert.equal(evaluateGate({ ...bound(), promotionChain: unavailable }, on).reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED");
  // Once ancestry is proven, full review can accept an ordinary chain failure.
  const unverified = verifiedChain({ ok: false, reasonCode: "CHAIN_TREE_MISMATCH" });
  const fullReview = bound({ review: { mode: "full", promotion_chain_sha256: unverified.digest }, promotionChain: unverified });
  assert.equal(evaluateGate(fullReview, on).reasonCode, "PASS", "a full-review approval counts whatever the chain");
  assert.equal(evaluateGate({ ...fullReview, promotionChain: chain }, on).reasonCode, "PASS");
  assert.equal(evaluateGate(fullReview).reasonCode, "PASS", "with batch review off, a full-review approval counts");
  // A batch NEEDS_FIX stands after the chain changes.
  const rejected = bound({ verdict: "NEEDS_FIX" });
  assert.equal(evaluateGate({ ...rejected, promotionChain: verifiedChain({ integrationMergedPaths: [] }) }, on).reasonCode, "NEEDS_FIX");
  assert.equal(evaluateGate(rejected).reasonCode, "NEEDS_FIX", "with batch review off, a batch NEEDS_FIX still stands");
  // Only promotions carry a binding: on a develop PR a bound record is malformed and never counts.
  const developState = gateFixture();
  const developExact = exactState(developState.pr, developState.ci, developState.files);
  const developBound = signedRecord(PRIMARY, developExact, { review: batchBinding });
  assert.equal(evaluateGate({ ...developState, reviews: [carrier(developBound)] }).reasonCode, "MISSING_JUDGE_ROLE");
}

// loadGateState loads the chain for promotions only, memoized, and a chain-loading error never throws.
{
  const promotionHead = "7".repeat(40);
  const developHead = "8".repeat(40);
  const mainHead = "9".repeat(40);
  const calls = [];
  const pullBody = (number, baseRef, headRef, headSha, baseSha) => ({
    number,
    changed_files: 1,
    title: "release: promote develop to main (1 PRs: #274)",
    body: "",
    html_url: `https://github.com/${REPOSITORY}/pull/${number}`,
    state: "open",
    draft: false,
    created_at: "2026-08-23T19:50:00Z",
    head: { sha: headSha, ref: headRef, repo: { full_name: REPOSITORY } },
    base: { sha: baseSha, ref: baseRef, repo: { id: 1027532341, full_name: REPOSITORY } },
    user: { login: "promoter", id: 1, type: "User" },
    labels: [{ name: "ready-for-gate" }],
  });
  const routes = new Map([
    [`/repos/${REPOSITORY}/pulls/310`, pullBody(310, "main", PROMOTION_HEAD_REF, promotionHead, mainHead)],
    [`/repos/${REPOSITORY}/git/ref/heads/develop`, { ref: "refs/heads/develop", object: { type: "commit", sha: developHead } }],
    [`/repos/${REPOSITORY}/pulls/311`, pullBody(311, "develop", "feature/x", developHead, mainHead)],
  ]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed.pathname);
    if (routes.has(parsed.pathname)) return new Response(JSON.stringify(routes.get(parsed.pathname)), { status: 200 });
    if (/\/(comments|timeline|files)$/.test(parsed.pathname)) return new Response("[]", { status: 200 });
    if (parsed.pathname.endsWith("/runs")) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    if (parsed.pathname.endsWith("/check-runs")) return new Response(JSON.stringify({ check_runs: [] }), { status: 200 });
    return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
  };
  try {
    const config = { expectedWorkflowId: WORKFLOW_ID, expectedCiAppId: CI_APP_ID, publicKeys: PUBLIC_KEYS };
    const first = await independentGate.loadGateState("token", "momomojo", "Radulator", 310, config);
    const second = await independentGate.loadGateState("token", "momomojo", "Radulator", 310, config);
    assert.equal(first.pr.headRef, PROMOTION_HEAD_REF);
    assert.equal(first.pr.headRepoFullName, REPOSITORY);
    assert.equal(first.promotionChain.ok, false);
    assert.equal(first.promotionChain.reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE", "an unreadable promotion head is reported, not thrown");
    assert.equal(first.promotionChain.P, promotionHead);
    assert.equal(second.promotionChain, first.promotionChain, "the chain is memoized for the process");
    assert.equal(calls.filter(path => path.endsWith("/git/ref/heads/develop")).length, 2, "reread the protected ref");
    assert.equal(calls.filter((path) => path === `/repos/${REPOSITORY}/git/commits/${promotionHead}`).length, 1);
    assert.equal(gateStateFingerprint(first), gateStateFingerprint(second), "memoization keeps before/after fingerprints equal");
    const develop = await independentGate.loadGateState("token", "momomojo", "Radulator", 311, config);
    assert.equal(Object.hasOwn(develop, "promotionChain"), false, "develop PRs never load a chain");
    assert.ok(!calls.some((path) => path.includes(developHead) && path.includes("/git/commits/")));
    const result = evaluateGate(first);
    assert.equal(result.reasonCode, "INCOMPLETE_FILE_LIST", "the stubbed promotion still fails on its own evidence");
    assert.equal(result.promotionChain.reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// The chain helper used for unavailable evidence has the full result shape.
{
  const unavailable = unavailablePromotionChain({ repository: REPOSITORY, mainSha: BASE, promotionHeadSha: HEAD, error: new Error("rate limited") });
  assert.equal(unavailable.schema, PROMOTION_CHAIN_SCHEMA);
  assert.match(unavailable.summary, /rate limited/);
}

console.log("independent clinical exact-head gate tests passed");
