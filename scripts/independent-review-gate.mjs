#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { alignmentMatches, isDevelopAlignment, loadDevelopAlignment, productionLaneApi } from "./auto-merge-production-lane.mjs";

import {
  currentAuthorizationStatus,
  ENFORCEMENT_CONTEXT,
  isAuthorizationStatus,
  isPromotionPr,
  LABEL_FULL_REVIEW,
  LABEL_URGENT,
  loadPromotionChain,
  PROMOTION_BATCH_REVIEW,
  promotionExactStateReview,
  summarizePromotionChain,
  temporaryReadError,
  unavailablePromotionChain,
} from "./promotion-chain.mjs";
import {
  classifyRisk,
  digest,
  evaluateAttestationQuorum,
  requiredJudgeRoles,
  verifyAttestation,
} from "./release-policy.mjs";

export const REQUIRED_CONTEXT = "Radulator Clinical Release Gate (exact head)";
export { ENFORCEMENT_CONTEXT };
export const MAX_PR_FILES = 3000;
export const RECORD_SCHEMA = "radulator-clinical-gate-result/v1";
export const ATTESTATION_MARKER = "<!-- radulator-clinical-attestation/v1 -->";
// Promotions to main carry the promotion chain proof (scripts/promotion-chain.mjs) in the gate
// result and check output. "report" publishes it without changing any verdict (the live test plan
// observes real promotions first). "enforce" refuses a promotion whose chain is not verified unless
// it carries the promotion-full-review label, which binds a full review into the attestations.
// Changing this constant is a judged release-control change.
export const PROMOTION_CHAIN_ENFORCEMENT = "report";

const E2E_WORKFLOW_PATH = ".github/workflows/e2e-tests.yml";
const E2E_WORKFLOW_FILE = "e2e-tests.yml";
const E2E_WORKFLOW_NAME = "E2E Tests";
const PUBLISHER_APP_ID = 15368;
const PUBLISHER_USER_ID = 41898282;
const ALLOWED_BASE_REFS = new Set(["develop", "main"]);
const HOLD_LABELS = new Set([
  "hold",
  "do-not-merge",
  "gate-hold",
  "needs-fix",
  "changes-requested",
  "security-hold",
  "cancelled",
  "canceled",
]);
export const RELEVANT_LABELS = new Set([
  "ready-for-gate",
  "release-remediation",
  LABEL_URGENT,
  LABEL_FULL_REVIEW,
  ...HOLD_LABELS,
]);
export const RELEVANT_TIMELINE_EVENTS = new Set([
  "closed",
  "reopened",
  "convert_to_draft",
  "ready_for_review",
  "base_ref_changed",
  "head_ref_force_pushed",
  "head_ref_deleted",
  "head_ref_restored",
]);

function sha(value) {
  return typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function timestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function failure(headSha, baseSha, summary, reasonCode, details = {}) {
  const result = {
    context: REQUIRED_CONTEXT,
    conclusion: "failure",
    eligible: false,
    reasonCode,
    headSha,
    baseSha,
    summary,
    ...details,
  };
  result.fingerprint = digest(result);
  return result;
}

// A PR that is parked or still in flight is waiting, not failing: an open draft, no ready-for-gate
// label, exact-head CI that has not started or finished, or a judge review that is missing or older
// than the current evidence. The check concludes neutral and the required authorization status stays
// pending, so the ruleset blocks merging exactly as it does on failure, while the check stays red only
// for states someone must act on (a NEEDS_FIX verdict, finished CI that failed, a hold label, a closed
// PR, malformed or inconsistent evidence, an evaluation error or a revoked PASS).
function waiting(headSha, baseSha, summary, reasonCode, details = {}) {
  const result = {
    context: REQUIRED_CONTEXT,
    conclusion: "neutral",
    eligible: false,
    reasonCode,
    headSha,
    baseSha,
    summary,
    ...details,
  };
  result.fingerprint = digest(result);
  return result;
}

const WAITING_ATTESTATION_CODES = new Set(["MISSING_JUDGE_ROLE"]);

function success(pr, risk, quorum) {
  const result = {
    context: REQUIRED_CONTEXT,
    conclusion: "success",
    eligible: true,
    reasonCode: "PASS",
    headSha: pr.headSha,
    baseSha: pr.baseSha,
    summary: `${risk.tier} risk: exact CI and ${quorum.roles.join(" + ")} judge attestation passed.`,
    risk,
    judgeRoles: quorum.roles,
  };
  result.fingerprint = digest(result);
  return result;
}

export function requiredCiForBase(baseRef) {
  if (baseRef === "develop") return ["Smoke Tests", "Targeted Calculator Tests"];
  if (baseRef === "main") return ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"];
  return [];
}

export function requiredCiForPullRequest(pr, files) {
  if (isDevelopAlignment(pr)) return [...requiredCiForBase("main"), "Hermes Release Control Tests", "Clinical Source Audits (exact head)"];
  const required = requiredCiForBase(pr?.baseRef);
  if (pr?.baseRef !== "develop") return required;
  if (!Array.isArray(files) || files.length === 0) return required;
  return classifyRisk(files, pr).tier === "high"
    ? [...required, "Full Test Suite"]
    : required;
}

export function validateCiPolicy({ pr, files, requiredCi, ci, alignment }) {
  let risk;
  let policyRequiredCi;
  try {
    risk = classifyRisk(files, pr);
    policyRequiredCi = requiredCiForPullRequest(pr, files);
  } catch (error) {
    return {
      ok: false,
      reasonCode: "RISK_CLASSIFICATION_ERROR",
      summary: `Risk classification failed: ${error.message}`,
      risk: null,
      requiredCi: [],
    };
  }
  if (isDevelopAlignment(pr)) {
    if (!alignmentMatches(pr, alignment)) return {
      ok: false, reasonCode: "PRODUCTION_ALIGNMENT_UNVERIFIED", risk, requiredCi: policyRequiredCi,
      summary: "Develop alignment requires an unchanged tree from the exact live main and a strictly contained develop base.",
    };
    risk = { ...risk, tier: "high", alignment };
  } else if (
    risk.reasonCodes.includes("RELEASE_CONTROL_CHANGE") &&
    risk.reasonCodes.some((code) => code.startsWith("CLINICAL_"))
  ) {
    return {
      ok: false,
      reasonCode: "MIXED_TRUST_DOMAIN_CHANGE",
      summary: "Clinical and release-control changes must be reviewed in separate PRs; refusing self-defined evidence.",
      risk,
      requiredCi: policyRequiredCi,
    };
  }
  if (!Array.isArray(requiredCi) || digest(requiredCi) !== digest(policyRequiredCi)) {
    return {
      ok: false,
      reasonCode: "CI_POLICY_MISMATCH",
      summary: "Caller-supplied CI requirements do not match the trusted risk policy.",
      risk,
      requiredCi: policyRequiredCi,
    };
  }
  if (!ci?.ok) {
    return {
      ok: false,
      reasonCode: "CI_NOT_EXACT_SUCCESS",
      summary: `Required CI is not exact green: ${ci?.summary || "missing evidence"}`,
      pending: ci?.pending === true,
      risk,
      requiredCi: policyRequiredCi,
    };
  }
  if (!Array.isArray(ci.evidence) || digest(ci.evidence.map((item) => item.name)) !== digest(policyRequiredCi)) {
    return {
      ok: false,
      reasonCode: "CI_POLICY_MISMATCH",
      summary: "Required CI evidence set does not match the trusted risk policy.",
      risk,
      requiredCi: policyRequiredCi,
    };
  }
  return { ok: true, risk, requiredCi: policyRequiredCi };
}

export function relevantLabelsDigest(labels) {
  const relevant = [...new Set((labels || [])
    .map((label) => `${label}`.toLowerCase())
    .filter((label) => RELEVANT_LABELS.has(label)))].sort();
  return { labels: relevant, sha256: digest(relevant) };
}

export function deriveStateEpoch(timeline, prCreatedAt) {
  if (!timestamp(prCreatedAt)) throw new Error("PR created_at is malformed.");
  const relevant = [];
  for (const event of timeline || []) {
    const eventName = event?.event;
    const label = `${event?.label?.name || ""}`.toLowerCase();
    if (!RELEVANT_TIMELINE_EVENTS.has(eventName) && !(eventName === "labeled" || eventName === "unlabeled") ||
      ((eventName === "labeled" || eventName === "unlabeled") && !RELEVANT_LABELS.has(label))) {
      continue;
    }
    if (!positiveInteger(event.id) || !timestamp(event.created_at)) {
      throw new Error(`Relevant timeline event ${eventName || "unknown"} is malformed.`);
    }
    relevant.push({ eventId: event.id, eventCreatedAt: event.created_at });
  }
  relevant.sort((left, right) => right.eventId - left.eventId || `${right.eventCreatedAt}`.localeCompare(`${left.eventCreatedAt}`));
  return relevant[0] || { eventId: 0, eventCreatedAt: prCreatedAt };
}

function runSort(left, right) {
  const id = right.id - left.id;
  if (id) return id;
  const attempt = right.run_attempt - left.run_attempt;
  if (attempt) return attempt;
  return Date.parse(right.created_at) - Date.parse(left.created_at);
}

function selectRequiredCiRun({ pr, workflowRuns, expectedWorkflowId }) {
  if (!positiveInteger(expectedWorkflowId)) {
    return { ok: false, summary: "Expected E2E workflow identity is missing or malformed.", evidence: [] };
  }
  const exactRuns = (workflowRuns || []).filter((run) =>
    run.workflow_id === expectedWorkflowId &&
    run.name === E2E_WORKFLOW_NAME &&
    run.path === E2E_WORKFLOW_PATH &&
    run.event === "pull_request" &&
    run.head_sha === pr.headSha &&
    (run.pull_requests || []).some((pull) =>
      pull.number === pr.number &&
      pull.head?.sha === pr.headSha &&
      pull.base?.sha === pr.baseSha &&
      pull.base?.ref === pr.baseRef));

  const malformedRun = exactRuns.find((run) =>
    !positiveInteger(run.id) ||
    !positiveInteger(run.check_suite_id) ||
    !positiveInteger(run.run_attempt) ||
    !timestamp(run.created_at));
  if (malformedRun) return { ok: false, summary: "An exact E2E workflow run has malformed identity/timing metadata.", evidence: [] };

  exactRuns.sort(runSort);
  const run = exactRuns[0];
  // No run yet, or one still queued or running, is pending; a finished run that did not succeed is not.
  if (!run) {
    return { ok: false, pending: true, summary: "No exact-head E2E workflow run matches the current PR head/base.", evidence: [] };
  }
  if (run.status !== "completed" || run.conclusion !== "success") {
    return {
      ok: false,
      pending: run.status !== "completed",
      summary: `Latest exact-head E2E run ${run.id} is ${run.status}/${run.conclusion || "none"}.`,
      evidence: [],
    };
  }
  return { ok: true, run };
}

function authenticateAttemptJob({ job, name, run, pr, checkRuns, expectedCiAppId, expectedRepositoryFullName }) {
  const expectedCheckRunUrl = typeof expectedRepositoryFullName === "string" &&
    /^[^/]+\/[^/]+$/.test(expectedRepositoryFullName) && positiveInteger(job?.id)
    ? `https://api.github.com/repos/${expectedRepositoryFullName}/check-runs/${job.id}`
    : null;
  if (
    !positiveInteger(job?.id) ||
    job.name !== name ||
    job.run_id !== run.id ||
    job.run_attempt !== run.run_attempt ||
    job.head_sha !== pr.headSha ||
    job.workflow_name !== E2E_WORKFLOW_NAME ||
    !expectedCheckRunUrl ||
    job.check_run_url !== expectedCheckRunUrl ||
    job.status !== "completed" ||
    job.conclusion !== "success"
  ) return { ok: false, summary: `${name} job is not an exact completed success for attempt ${run.run_attempt}.` };

  const matches = (checkRuns || []).filter((check) => check.id === job.id);
  if (matches.length !== 1) {
    return {
      ok: false,
      summary: `${name} check-run identity is ${matches.length ? "ambiguous" : "missing"} for attempt ${run.run_attempt}.`,
    };
  }
  const check = matches[0];
  if (
    check.name !== name ||
    check.check_suite?.id !== run.check_suite_id ||
    check.app?.id !== expectedCiAppId ||
    check.app?.slug !== "github-actions" ||
    check.head_sha !== pr.headSha ||
    check.status !== "completed" ||
    check.conclusion !== "success" ||
    !timestamp(check.completed_at)
  ) return { ok: false, summary: `${name} check run is not an authenticated exact completed success.` };
  return { ok: true, check };
}

export function resolveRequiredCi({
  pr,
  workflowRuns,
  checkRuns,
  attemptJobs,
  requiredCi,
  expectedWorkflowId,
  expectedCiAppId,
  expectedRepositoryFullName,
}) {
  if (!positiveInteger(expectedWorkflowId) || !positiveInteger(expectedCiAppId) ||
    typeof expectedRepositoryFullName !== "string" || !/^[^/]+\/[^/]+$/.test(expectedRepositoryFullName)) {
    return { ok: false, summary: "Expected repository/E2E workflow/App identity is missing or malformed.", evidence: [] };
  }
  if (pr.repositoryFullName !== expectedRepositoryFullName) {
    return { ok: false, summary: "Pull-request repository identity does not match the trusted repository.", evidence: [] };
  }
  const selected = selectRequiredCiRun({ pr, workflowRuns, expectedWorkflowId });
  if (!selected.ok) return selected;
  const { run } = selected;

  const evidence = [];
  const evidenceRecord = (check) => ({
    name: check.name,
    app_id: check.app.id,
    check_run_id: check.id,
    check_suite_id: run.check_suite_id,
    workflow_id: run.workflow_id,
    workflow_run_id: run.id,
    run_attempt: run.run_attempt,
    head_sha: check.head_sha,
    conclusion: check.conclusion,
    completed_at: check.completed_at,
  });
  for (const name of requiredCi) {
    const matchingJobs = (attemptJobs || []).filter((job) => job?.name === name);
    if (matchingJobs.length !== 1) {
      return {
        ok: false,
        summary: `Required CI ${name} is ${matchingJobs.length ? "ambiguous" : "missing"} in E2E run ${run.id}, attempt ${run.run_attempt}.`,
        evidence: [],
      };
    }
    const authenticated = authenticateAttemptJob({
      job: matchingJobs[0], name, run, pr, checkRuns, expectedCiAppId, expectedRepositoryFullName,
    });
    if (!authenticated.ok) return { ok: false, summary: `Required CI ${authenticated.summary}`, evidence: [] };
    evidence.push(evidenceRecord(authenticated.check));
  }

  // Additional jobs from the same authenticated exact E2E run are review
  // context, not quorum inputs. Keeping them outside `evidence` preserves the
  // base policy digest while letting judges verify focused test/audit lanes.
  const requiredNames = new Set(requiredCi);
  const supplementalEvidence = (attemptJobs || [])
    .filter((job) =>
      !requiredNames.has(job?.name) &&
      job?.name !== REQUIRED_CONTEXT &&
      typeof job?.name === "string" && job.name)
    .map((job) => authenticateAttemptJob({
      job, name: job.name, run, pr, checkRuns, expectedCiAppId, expectedRepositoryFullName,
    }))
    .filter((result) => result.ok)
    .map((result) => result.check)
    .sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id)
    .map(evidenceRecord);

  return {
    ok: true,
    summary: `Exact E2E run ${run.id}, attempt ${run.run_attempt}, is green.`,
    workflowRunId: run.id,
    runAttempt: run.run_attempt,
    evidence,
    supplementalEvidence,
  };
}

function parseCarrierBody(body) {
  if (typeof body !== "string" || !body.includes(ATTESTATION_MARKER)) return { carrier: false };
  const suffix = body.slice(body.indexOf(ATTESTATION_MARKER) + ATTESTATION_MARKER.length).trim();
  const fenced = suffix.match(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i);
  const payload = fenced ? fenced[1] : suffix;
  try {
    return { carrier: true, record: JSON.parse(payload) };
  } catch {
    return { carrier: true, malformed: true };
  }
}

function attestationRecords(reviews) {
  const records = [];
  for (const review of reviews || []) {
    const parsed = parseCarrierBody(review.body);
    if (!parsed.carrier) continue;
    if (parsed.malformed) continue;
    records.push(parsed.record);
  }
  return records;
}

function exactState(pr, ci, risk) {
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

function newestRequiredRecords(records, roles, state, publicKeys) {
  const selected = new Map();
  for (const record of records) {
    if (
      record.repository_id !== state.repositoryId ||
      record.pr !== state.pr ||
      record.head_sha !== state.headSha ||
      record.base_sha !== state.baseSha ||
      record.base_ref !== state.baseRef ||
      !roles.includes(record.judge?.role)
    ) continue;
    const verified = verifyAttestation(record, publicKeys, state);
    if (!verified.ok) continue;
    const existing = selected.get(verified.record.judge.role);
    if (!existing || Date.parse(verified.record.reviewed_at) > Date.parse(existing.reviewed_at)) {
      selected.set(verified.record.judge.role, verified.record);
    }
  }
  return selected;
}

export function gateStateFingerprint({ pr, ci, files, reviews, promotionChain, alignment }) {
  return digest({
    pr: {
      repositoryId: pr.repositoryId,
      number: pr.number,
      changedFiles: pr.changedFiles,
      title: pr.title || "",
      body: pr.body || "",
      state: pr.state,
      draft: pr.draft,
      headSha: pr.headSha,
      baseSha: pr.baseSha,
      baseRef: pr.baseRef,
      headRef: pr.headRef ?? null,
      headRepoFullName: pr.headRepoFullName ?? null,
      stateEpoch: pr.stateEpoch,
      labels: [...(pr.labels || [])].sort(),
      labelsDigest: pr.labelsDigest,
    },
    promotionChain: promotionChain?.digest ?? null,
    ...(alignment && { alignment }),
    ci,
    files: (files || []).map((file) => ({
      filename: file.filename,
      previousFilename: file.previousFilename ?? file.previous_filename ?? null,
      status: file.status,
      additions: file.additions ?? null,
      deletions: file.deletions ?? null,
      changes: file.changes ?? null,
      patch: file.patch ?? null,
    }))
      .sort((left, right) => left.filename.localeCompare(right.filename)),
    reviews: (reviews || []).map((review) => ({ id: review.id, body: review.body, updatedAt: review.updatedAt }))
      .sort((left, right) => left.id - right.id),
  });
}

function promotionChainEnforced(mode) {
  // Anything but the explicit report mode enforces (fail closed).
  return mode !== "report";
}

function promotionChainLine(chain) {
  const outcome = chain.ok
    ? `verified, ${chain.counts?.prs ?? 0} PR(s), digest ${`${chain.digest}`.slice(0, 12)}`
    : `${chain.reasonCode}`;
  return `Promotion chain (${chain.enforcement}): ${outcome}.`;
}

// Promotions only: the result and check output carry the chain summary. In report mode the summary
// stays outside the fingerprint; the chain still decides whether a batch approval counts (see
// evaluateGateCore), so the gate's published check and the controller's in-process evaluation
// (separate processes that each load the chain) can disagree only when one of them no longer counts
// a batch approval, and the controller refuses a fingerprint mismatch. In enforce mode the summary
// gates the verdict, so it is bound into the fingerprint. Results for every other PR are
// byte-identical to the gate without the chain.
function withPromotionChain(result, promotionChain, mode) {
  const chain = {
    ...summarizePromotionChain(promotionChain),
    enforcement: promotionChainEnforced(mode) ? "enforce" : "report",
  };
  if (chain.enforcement === "report") return { ...result, promotionChain: chain };
  const { fingerprint: _previous, ...core } = result;
  const next = { ...core, summary: `${core.summary} ${promotionChainLine(chain)}`, promotionChain: chain };
  next.fingerprint = digest(next);
  return next;
}

export function evaluateGate(state, {
  promotionChainEnforcement = PROMOTION_CHAIN_ENFORCEMENT,
  promotionBatchReview = PROMOTION_BATCH_REVIEW,
} = {}) {
  const result = evaluateGateCore(state, promotionChainEnforcement, promotionBatchReview);
  return isPromotionPr(state?.pr) ? withPromotionChain(result, state.promotionChain, promotionChainEnforcement) : result;
}

function evaluateGateCore({ pr, requiredCi, ci, files, reviews, publicKeys, promotionChain, alignment }, promotionChainEnforcement, promotionBatchReview) {
  if (!pr || !positiveInteger(pr.repositoryId) || !positiveInteger(pr.number) || !sha(pr.headSha) || !sha(pr.baseSha)) {
    return failure(pr?.headSha || "", pr?.baseSha || "", "Malformed PR/repository identity or head/base SHA; refusing PASS.", "MALFORMED_PR");
  }
  if (!ALLOWED_BASE_REFS.has(pr.baseRef)) return failure(pr.headSha, pr.baseSha, "PR base is outside develop/main; refusing PASS.", "UNSUPPORTED_BASE");
  if (pr.state !== "open") return failure(pr.headSha, pr.baseSha, "PR is not open and ready; refusing PASS.", "PR_NOT_OPEN_READY");
  // A hold label is a deliberate stop and stays red, on a draft too, so it is checked before any waiting state.
  const labels = new Set((pr.labels || []).map((label) => `${label}`.toLowerCase()));
  const hold = [...labels].find((label) => HOLD_LABELS.has(label));
  if (hold) return failure(pr.headSha, pr.baseSha, `A hold label is present (${hold}); refusing PASS.`, "HOLD_PRESENT");
  if (pr.draft) return waiting(pr.headSha, pr.baseSha, "PR is a draft (parked); refusing PASS until it is ready for review.", "PR_NOT_OPEN_READY");
  if (!completeFileList(pr, files)) {
    return failure(
      pr.headSha,
      pr.baseSha,
      `Changed-file evidence is incomplete or exceeds the ${MAX_PR_FILES}-file review limit; refusing PASS.`,
      "INCOMPLETE_FILE_LIST",
    );
  }
  if (!pr.stateEpoch || !timestamp(pr.stateEpoch.eventCreatedAt) || !Number.isSafeInteger(pr.stateEpoch.eventId) || pr.stateEpoch.eventId < 0) {
    return failure(pr.headSha, pr.baseSha, "Relevant PR-state epoch is malformed; refusing PASS.", "MALFORMED_STATE_EPOCH");
  }

  if (!labels.has("ready-for-gate")) return waiting(pr.headSha, pr.baseSha, "ready-for-gate is absent.", "READY_LABEL_MISSING");

  const ciPolicy = validateCiPolicy({ pr, files, requiredCi, ci, alignment });
  if (!ciPolicy.ok) {
    const blocked = ciPolicy.pending === true ? waiting : failure;
    return blocked(pr.headSha, pr.baseSha, ciPolicy.summary, ciPolicy.reasonCode, ciPolicy.risk ? { risk: ciPolicy.risk } : {});
  }
  const risk = ciPolicy.risk;
  // Even in report mode, full review requires proof of the exact ancestry
  // and a signed production receipt for any alignment found there.
  if (isPromotionPr(pr) && (promotionChain?.topologyVerified !== true ||
      promotionChain.reasonCode === "CHAIN_ALIGNMENT_UNVERIFIED" || promotionChain.repository !== pr.repositoryFullName ||
      promotionChain.M !== pr.baseSha || promotionChain.P !== pr.headSha)) {
    if (promotionChain?.readInterrupted && promotionChain.reasonCode === "CHAIN_EVIDENCE_UNAVAILABLE" &&
        promotionChain.repository === pr.repositoryFullName && promotionChain.M === pr.baseSha && promotionChain.P === pr.headSha) {
      return waiting(pr.headSha, pr.baseSha, "A GitHub read interrupted ancestry verification. Fresh evidence is required.",
        "PROMOTION_READ_UNAVAILABLE", { risk });
    }
    return failure(pr.headSha, pr.baseSha, "The exact develop ancestry and any required alignment receipt could not be verified.",
      "CHAIN_ALIGNMENT_UNVERIFIED", { risk });
  }
  if (
    promotionChainEnforced(promotionChainEnforcement) && isPromotionPr(pr) &&
    promotionChain?.ok !== true && !labels.has(LABEL_FULL_REVIEW)
  ) {
    return failure(
      pr.headSha,
      pr.baseSha,
      `Promotion chain is not verified (${promotionChain?.reasonCode || "CHAIN_EVIDENCE_UNAVAILABLE"}); a full review requires the ${LABEL_FULL_REVIEW} label.`,
      "PROMOTION_CHAIN_UNVERIFIED",
      { risk },
    );
  }
  // A promotion's exact state carries the review binding of the chain loaded now, so a batch approval counts only
  // while that is still the verified chain it was signed against (in report mode too).
  const state = { ...exactState(pr, ci, risk), ...promotionExactStateReview(pr, promotionChain, { batchReview: promotionBatchReview }) };
  const carriers = attestationRecords(reviews);
  const quorum = evaluateAttestationQuorum(carriers, publicKeys, state);
  if (!quorum.ok) {
    const blocked = WAITING_ATTESTATION_CODES.has(quorum.reasonCode) ? waiting : failure;
    return blocked(pr.headSha, pr.baseSha, quorum.summary, quorum.reasonCode, { risk });
  }

  const roles = requiredJudgeRoles(risk.tier);
  const selected = newestRequiredRecords(carriers, roles, state, publicKeys);
  const newestEvidenceAt = Math.max(
    Date.parse(pr.stateEpoch.eventCreatedAt),
    ...ci.evidence.map((item) => Date.parse(item.completed_at)),
  );
  for (const role of roles) {
    const record = selected.get(role);
    if (!record || Date.parse(record.reviewed_at) < newestEvidenceAt) {
      return waiting(pr.headSha, pr.baseSha, `${role} attestation predates current PR/CI evidence.`, "STALE_ATTESTATION", { risk });
    }
  }
  return success(pr, risk, quorum);
}

export function completeFileList(pr, files) {
  return Number.isSafeInteger(pr?.changedFiles) &&
    pr.changedFiles > 0 &&
    pr.changedFiles <= MAX_PR_FILES &&
    Array.isArray(files) &&
    files.length === pr.changedFiles;
}

export async function githubRequest(token, path, options = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`${options.method || "GET"} ${path} failed: ${response.status} ${body}`);
    error.status = response.status;
    if (response.status === 403) {
      // Only explicit GitHub throttling signals qualify. A plain forbidden
      // response or an ordinary reset timestamp is not a rate-limit receipt.
      let message;
      try { message = JSON.parse(body)?.message; } catch { /* no structured reason */ }
      error.rateLimited = response.headers?.get("x-ratelimit-remaining") === "0" ||
        /^\d+$/.test(response.headers?.get("retry-after") || "") ||
        /^(?:API rate limit exceeded\b|You have exceeded (?:a |the )?(?:secondary )?rate limit\b)/i.test(message || "");
    }
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

export async function paged(token, path, key = null) {
  const result = [];
  for (let page = 1; ; page += 1) {
    const data = await githubRequest(token, `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const chunk = key ? data[key] : data;
    if (!Array.isArray(chunk)) throw new Error(`Expected paginated array at ${path}.`);
    result.push(...chunk);
    if (chunk.length < 100) return result;
  }
}

export async function countedPaged(token, path, key, request = githubRequest) {
  if (typeof key !== "string" || !key) throw new Error("Counted pagination key is malformed.");
  const result = [];
  let expectedCount = null;
  for (let page = 1; ; page += 1) {
    const data = await request(token, `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!data || typeof data !== "object" || Array.isArray(data) ||
      !Number.isSafeInteger(data.total_count) || data.total_count < 0 ||
      !Array.isArray(data[key])) {
      throw new Error(`Expected counted paginated response at ${path}.`);
    }
    if (expectedCount === null) expectedCount = data.total_count;
    if (data.total_count !== expectedCount) throw new Error(`Count changed during pagination at ${path}.`);
    result.push(...data[key]);
    if (result.length > expectedCount) throw new Error(`Counted pagination exceeded total_count at ${path}.`);
    if (data[key].length < 100) {
      if (result.length !== expectedCount) throw new Error(`Counted pagination did not match total_count at ${path}.`);
      return result;
    }
  }
}

export function checkRunsPath(owner, repo, headSha) {
  if (!owner || !repo || !sha(headSha)) throw new Error("Check-run query identity is malformed.");
  return `/repos/${owner}/${repo}/commits/${headSha}/check-runs?filter=all`;
}

// Require the latest check in the merge controller, even when
// a newer writer failed before it could replace an old green status.
export function currentGateCheck(checks, head) {
  const exact = (checks || []).filter(check => check.name === REQUIRED_CONTEXT && check.head_sha === head);
  if (exact.some(check => !positiveInteger(check.id)) || new Set(exact.map(check => check.id)).size !== exact.length) return null;
  const latest = exact.sort((a, b) => b.id - a.id)[0];
  if (exact.some(check => Date.parse(check.completed_at) > Date.parse(latest.completed_at))) return null;
  return latest;
}

export function listGateChecks(token, owner, repo, head) {
  const path = checkRunsPath(owner, repo, head) + "&check_name=" + encodeURIComponent(REQUIRED_CONTEXT);
  return countedPaged(token, path, "check_runs");
}

export function attemptJobsPath(owner, repo, runId, runAttempt) {
  if (!owner || !repo || !positiveInteger(runId) || !positiveInteger(runAttempt)) {
    throw new Error("Workflow-attempt jobs query identity is malformed.");
  }
  return `/repos/${owner}/${repo}/actions/runs/${runId}/attempts/${runAttempt}/jobs`;
}

function normalizePr(data, stateEpoch = null) {
  const labelState = relevantLabelsDigest(data.labels.map((label) => label.name));
  return {
    repositoryId: data.base.repo.id,
    repositoryFullName: data.base.repo.full_name,
    number: data.number,
    changedFiles: data.changed_files,
    title: data.title,
    body: data.body || "",
    url: data.html_url,
    state: data.state,
    draft: data.draft,
    createdAt: data.created_at,
    headSha: data.head.sha,
    baseSha: data.base.sha,
    baseRef: data.base.ref,
    headRef: typeof data.head.ref === "string" ? data.head.ref : null,
    headRepoFullName: typeof data.head.repo?.full_name === "string" ? data.head.repo.full_name : null,
    author: data.user.login,
    authorId: data.user.id,
    authorType: data.user.type,
    labels: labelState.labels,
    labelsDigest: labelState.sha256,
    stateEpoch,
  };
}

function normalizeComment(comment) {
  return {
    id: comment.id,
    author: comment.user?.login,
    authorId: comment.user?.id,
    authorType: comment.user?.type,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    body: comment.body,
    performedViaGithubApp: comment.performed_via_github_app || null,
  };
}

function normalizeFile(file) {
  return {
    filename: file.filename,
    previousFilename: typeof file.previous_filename === "string" ? file.previous_filename : null,
    status: file.status,
    additions: Number.isSafeInteger(file.additions) ? file.additions : null,
    deletions: Number.isSafeInteger(file.deletions) ? file.deletions : null,
    changes: Number.isSafeInteger(file.changes) ? file.changes : null,
    patch: typeof file.patch === "string" ? file.patch : null,
  };
}

// A signed remediation can supersede a ready promotion without changing
// that PR, even when no replacement is needed. Never cache the live ref.
export async function loadCurrentPromotionChain(options) {
  const readDevelop = async () => {
    const ref = await options.api.request(`/repos/${options.repository}/git/ref/heads/develop`);
    if (ref?.ref !== "refs/heads/develop" || ref.object?.type !== "commit" || !sha(ref.object.sha)) {
      throw new Error("Invalid protected develop ref.");
    }
    return ref.object.sha;
  };
  try {
    const developSha = await readDevelop();
    const chain = await loadPromotionChain({ ...options, developSha });
    if (chain.topologyVerified && await readDevelop() !== developSha) {
      throw new Error("Protected develop moved during promotion verification.");
    }
    return chain;
  } catch (error) {
    return unavailablePromotionChain({ ...options, error });
  }
}

export async function loadGateState(token, owner, repo, prNumber, config) {
  const readPr = async () => normalizePr(await githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`));
  const basePr = await readPr();
  // Read deployment and historical receipts before current signatures.
  // A judge can withdraw a comment without changing the PR or either tip.
  let alignment, promotionChain;
  if (isDevelopAlignment(basePr)) {
    alignment = await loadDevelopAlignment(productionLaneApi(owner, repo,
      (path) => githubRequest(token, path), (path, key) => paged(token, path, key)), basePr);
  } else if (isPromotionPr(basePr)) {
    promotionChain = await loadCurrentPromotionChain({
      api: {
        request: (path) => githubRequest(token, path),
        paged: (path, key = null) => paged(token, path, key),
      },
      repository: `${owner}/${repo}`,
      mainSha: basePr.baseSha,
      promotionHeadSha: basePr.headSha,
      publicKeys: config.publicKeys,
    });
  }
  const [comments, timeline, workflowRuns, checkRuns, files, refreshed] = await Promise.all([
    paged(token, `/repos/${owner}/${repo}/issues/${prNumber}/comments`),
    paged(token, `/repos/${owner}/${repo}/issues/${prNumber}/timeline`),
    paged(token, `/repos/${owner}/${repo}/actions/workflows/${E2E_WORKFLOW_FILE}/runs?event=pull_request&head_sha=${basePr.headSha}`, "workflow_runs"),
    paged(token, checkRunsPath(owner, repo, basePr.headSha), "check_runs"),
    paged(token, `/repos/${owner}/${repo}/pulls/${prNumber}/files`),
    isDevelopAlignment(basePr) || isPromotionPr(basePr) ? readPr() : basePr,
  ]);
  if (digest(refreshed) !== digest(basePr)) throw new Error("PR changed during release verification.");
  const stateEpoch = deriveStateEpoch(timeline, basePr.createdAt);
  const pr = { ...basePr, stateEpoch };
  const normalizedFiles = files.map(normalizeFile);
  const requiredCi = requiredCiForPullRequest(pr, normalizedFiles);
  const selected = selectRequiredCiRun({
    pr,
    workflowRuns,
    expectedWorkflowId: config.expectedWorkflowId,
  });
  const attemptJobs = selected.ok
    ? await countedPaged(
      token,
      attemptJobsPath(owner, repo, selected.run.id, selected.run.run_attempt),
      "jobs",
    )
    : [];
  const ci = resolveRequiredCi({
    pr,
    workflowRuns,
    checkRuns,
    attemptJobs,
    requiredCi,
    expectedWorkflowId: config.expectedWorkflowId,
    expectedCiAppId: config.expectedCiAppId,
    expectedRepositoryFullName: `${owner}/${repo}`,
  });
  const state = {
    pr,
    requiredCi,
    ci,
    files: normalizedFiles,
    reviews: comments.map(normalizeComment),
    publicKeys: config.publicKeys,
  };
  if (isDevelopAlignment(pr)) state.alignment = alignment;
  if (isPromotionPr(pr)) state.promotionChain = promotionChain;
  return state;
}

export function configuredPublicKeys(env = process.env) {
  const raw = env.RADULATOR_JUDGE_PUBLIC_KEYS_JSON || "";
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("RADULATOR_JUDGE_PUBLIC_KEYS_JSON must be an object.");
  return parsed;
}

export function pendingCheckPayload(repository, prNumber, headSha, runId, previous) {
  const details = `https://github.com/${repository}/pull/${prNumber}`;
  return {
    name: REQUIRED_CONTEXT,
    head_sha: headSha,
    details_url: details,
    status: "in_progress",
    external_id: `radulator-clinical-gate/v2/pending/${runId}/${prNumber}`,
    output: {
      title: "Clinical release evaluation in progress",
      summary: "A fresh exact-state risk and judge evaluation is running.",
      text: JSON.stringify({ pull_request_url: details, head_sha: headSha, run: String(runId), previous_status: previous }),
    },
  };
}

// Verify what the scanner can actually read, before issuing the shared
// pending status. Never repeat the POST to repair a failed GET.
export async function createAndVerifyPendingCheck(token, repository, payload, api = {}) {
  const request = api.request ?? githubRequest;
  const path = `/repos/${repository}/check-runs`;
  const created = await request(token, path, { method: "POST", body: JSON.stringify(payload) });
  const message = "Pending gate check failed exact publication verification.";
  const url = `https://github.com/${repository}/runs/${created?.id}`;
  const matches = check => positiveInteger(check?.id) && check.id === created.id && check.html_url === url &&
    check.app?.id === PUBLISHER_APP_ID && check.app.slug === "github-actions" &&
    check.name === REQUIRED_CONTEXT && check.head_sha === payload.head_sha &&
    (check.details_url === url || check.details_url === payload.details_url) &&
    check.status === "in_progress" && check.conclusion === null && check.external_id === payload.external_id &&
    check.output?.title === payload.output.title && check.output.summary === payload.output.summary &&
    check.output.text === payload.output.text;
  if (!matches(created)) throw new Error(message);
  return readAfterPublication(async () => {
    const row = await request(token, `${path}/${created.id}`);
    if (!matches(row)) throw new Error(message);
    return row;
  }, message, api.wait);
}

export function gateReceiptId(prNumber, fingerprint) {
  if (!positiveInteger(prNumber)) throw new Error("Expected a valid PR number for the gate receipt.");
  return `radulator-clinical-gate/v2/${prNumber}/${fingerprint}`;
}

// GitHub Actions can replace the supplied details_url with the check's
// own URL. Bind the PR in two independently read fields instead. An unknown
// link (including a different PR on the same commit) is never acceptable.
export function checkBindsPull(check, repository, prNumber) {
  const prUrl = `https://github.com/${repository}/pull/${prNumber}`;
  if (check.html_url !== `https://github.com/${repository}/runs/${check.id}` ||
      (check.details_url !== prUrl && check.details_url !== check.html_url)) return false;
  try {
    return JSON.parse(check.output.text).pull_request_url === prUrl;
  } catch {
    return false;
  }
}

// Receipt consumers must agree with the fresh evaluation, even when
// the surrounding GitHub check and status metadata look valid.
export function passOutputMatches(check, repository, number, result) {
  if (!result?.eligible || result.reasonCode !== "PASS" || result.conclusion !== "success" ||
      !sha(result.headSha) || !sha(result.baseSha) || !/^[a-f0-9]{64}$/.test(result.fingerprint) ||
      !checkBindsPull(check, repository, number) || check.head_sha !== result.headSha ||
      check.external_id !== gateReceiptId(number, result.fingerprint)) return false;
  const output = JSON.parse(check.output.text);
  return output.schema === RECORD_SCHEMA && output.policy_mode === "active" &&
    output.reason_code === "PASS" && output.eligible === true && output.head_sha === result.headSha &&
    output.base_sha === result.baseSha && output.evaluation_fingerprint === result.fingerprint;
}

export function checkCompletionPayload(result, prNumber, repository) {
  return {
    name: REQUIRED_CONTEXT,
    status: "completed",
    conclusion: result.conclusion,
    external_id: result.revocation
      ? `${gateReceiptId(prNumber, result.revocation.fingerprint)}/revoked/${result.revocation.run}`
      : gateReceiptId(prNumber, result.fingerprint),
    output: {
      title: result.eligible
        ? "Clinical release gate passed"
        : result.conclusion === "neutral" ? "Clinical release gate waiting" : "Clinical release gate blocked",
      summary: result.promotionChain?.enforcement === "report" &&
        !["CHAIN_ALIGNMENT_UNVERIFIED", "PROMOTION_READ_UNAVAILABLE"].includes(result.reasonCode)
        ? `${result.summary}\n\n${promotionChainLine(result.promotionChain)} Report only: it does not change this verdict.`
        : result.summary,
      text: JSON.stringify({
        schema: RECORD_SCHEMA,
        policy_mode: "active",
        pull_request_url: `https://github.com/${repository}/pull/${prNumber}`,
        reason_code: result.reasonCode,
        eligible: result.eligible,
        head_sha: result.headSha,
        base_sha: result.baseSha,
        risk_tier: result.risk?.tier || null,
        judge_roles: result.judgeRoles || [],
        evaluation_fingerprint: result.fingerprint,
        ...(result.revokedPass ? { revoked_pass: result.revokedPass } : {}),
        ...(result.interruption ? { interruption: result.interruption } : {}),
        ...(result.promotionChain ? { promotion_chain: result.promotionChain } : {}),
      }),
    },
  };
}

export function authorizationStatusPayload(result, check) {
  return {
    state: result.conclusion === "success" ? "success" : result.conclusion === "neutral" ? "pending" : "failure",
    context: ENFORCEMENT_CONTEXT,
    description: `${result.reasonCode} ${result.fingerprint}`,
    target_url: check.html_url,
  };
}

export function pendingAuthorizationStatusPayload(targetUrl, prNumber, runId, checkId) {
  if (!positiveInteger(checkId)) throw new Error("Missing exact publication check ID.");
  return {
    state: "pending",
    context: ENFORCEMENT_CONTEXT,
    description: `Evaluating exact state for PR #${prNumber} in run ${runId} check ${checkId}`,
    target_url: targetUrl,
  };
}

class SupersededPublication extends Error {}

// GitHub can return an older view immediately after a successful write. Retry only the read.
async function readAfterPublication(read, failureMessage, wait = sleep) {
  for (const delayMs of [0, 500, 1500, 3000]) {
    if (delayMs) await wait(delayMs);
    try {
      const record = await read();
      if (record) return record;
    } catch (error) {
      // Do not retry contradictory evidence, permission denials or throttling.
      if (error.status !== 404 && !temporaryReadError(error)) throw error;
    }
  }
  throw new Error(failureMessage);
}

export async function publishAuthorizationStatus(token, owner, repo, headSha, payload, api = null) {
  if (!owner || !repo || !sha(headSha)) throw new Error("Authorization status repository/head identity is malformed.");
  if (
    !payload ||
    !["pending", "success", "failure"].includes(payload.state) ||
    payload.context !== ENFORCEMENT_CONTEXT ||
    typeof payload.description !== "string" ||
    !payload.description ||
    payload.description.length > 140 ||
    typeof payload.target_url !== "string" ||
    !payload.target_url.startsWith("https://github.com/")
  ) throw new Error("Authorization status payload is malformed.");
  const client = api || {
    request: githubRequest,
    list: (authToken, path) => paged(authToken, path),
  };
  const created = await client.request(token, `/repos/${owner}/${repo}/statuses/${headSha}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!positiveInteger(created?.id)) throw new Error("Authorization status creation returned a malformed identity.");
  const failureMessage = `Published authorization status ${created.id} failed exact readback verification.`;
  return readAfterPublication(async () => {
    const statuses = await client.list(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`);
    if (currentAuthorizationStatus(statuses)?.id > created.id) {
      throw new SupersededPublication(failureMessage + " A newer publication superseded this status.");
    }
    const readback = statuses.find((status) => status.id === created.id);
    if (!readback) return null;
    if (
      readback.url !== `https://api.github.com/repos/${owner}/${repo}/statuses/${headSha}` ||
      readback.state !== payload.state ||
      readback.context !== payload.context ||
      readback.description !== payload.description ||
      readback.target_url !== payload.target_url ||
      readback.creator?.id !== PUBLISHER_USER_ID ||
      readback.creator?.login !== "github-actions[bot]"
    ) throw new Error(failureMessage);
    return readback;
  }, failureMessage, client.wait);
}

// These failed receipts can wake a fresh signed evaluation. They cannot
// authorize a merge or stand in for a clinical decision.
export const recoverableFailures = Object.freeze([
  "PRODUCTION_ALIGNMENT_UNVERIFIED", "CONCURRENT_STATE_CHANGE", "POST_PUBLISH_STATE_CHANGE",
]);

export class InsufficientStatusCapacity extends Error {}

// GitHub limits statuses per commit and case-insensitive context. Reserve
// pending, terminal and a possible revocation before creating either receipt.
export function requirePublicationCapacity(history, head) {
  const used = history.filter(isAuthorizationStatus).length;
  if (used + 3 > 1000) {
    throw new InsufficientStatusCapacity(`Insufficient authorization status capacity on ${head} (${used}/1000). Push a fresh head and obtain fresh CI and signed approvals.`);
  }
}

export async function runGateForPullRequest({
  prNumber,
  initial,
  runId,
  runUrl,
  dryRun,
  api,
  evaluateGateImpl = evaluateGate,
  fingerprintImpl = gateStateFingerprint,
}) {
  if (!positiveInteger(prNumber) || !sha(initial?.headSha || "") || !sha(initial?.baseSha || "")) {
    throw new Error("Gate lifecycle initial PR state is malformed.");
  }
  if (!api?.loadState || !api?.publishStatus || !api?.createCheck || !api?.completeAndVerify) {
    throw new Error("Gate lifecycle API is incomplete.");
  }
  const active = {
    headSha: initial.headSha,
    baseSha: initial.baseSha,
    check: null,
    pending: null,
    publication: null,
    denial: null,
    verifiedBlock: false,
    pass: null,
  };

  async function beginPublication(headSha, baseSha) {
    active.headSha = headSha;
    active.baseSha = baseSha;
    active.check = null;
    active.denial = null;
    active.verifiedBlock = false;
    active.pass = null;
    const history = await api.listStatuses(headSha);
    requirePublicationCapacity(history, headSha);
    const previous = currentAuthorizationStatus(history);
    active.pending = null;
    const check = await api.createCheck(headSha, previous?.id ?? null);
    if (!check || check.head_sha !== headSha || !positiveInteger(check.id)) {
      throw new Error("Pending gate check creation returned the wrong head or identity.");
    }
    active.check = check;
    // A cancelled job may leave only this status and a completed denial.
    // Bind the immutable check ID before evaluating or publishing anything.
    active.publication = { run: String(runId), previous_status: previous?.id ?? null, pending_status: null };
    active.pending = await api.publishStatus(headSha, pendingAuthorizationStatusPayload(runUrl, prNumber, runId, check.id));
    active.publication.pending_status = active.pending?.id ?? null;
  }

  async function completePublication(result) {
    if (!active.check || result.headSha !== active.headSha || result.baseSha !== active.baseSha) {
      throw new Error("Terminal gate publication does not match the active head/base.");
    }
    // The replacement check may arrive while both failure statuses are
    // lost. Bind it to the PASS it replaced without changing its own ID.
    if (active.pass && result.reasonCode === "POST_PUBLISH_STATE_CHANGE") {
      result = { ...result, revokedPass: { fingerprint: active.pass, run: String(runId) } };
    }
    // Capture the original terminal denial before either network write.
    // A lost PATCH and a delivered PATCH with unreadable GETs are
    // indistinguishable. Only the same denial may repair either case.
    active.denial = !active.pass && result.conclusion === "failure" && !recoverableFailures.includes(result.reasonCode)
      ? result : null;
    active.verifiedBlock = false;
    if (result.conclusion === "success") active.pass = result.fingerprint;
    const verifiedCheck = await api.completeAndVerify(active.check, result);
    active.verifiedBlock = result.conclusion !== "success";
    const status = await api.publishStatus(result.headSha, authorizationStatusPayload(result, verifiedCheck));
    return { pr: prNumber, check: verifiedCheck.id, status: status?.id };
  }

  // A readback timeout says nothing about delivery. Under the shared queue,
  // only revoke our own start or PASS. Never replace another writer's status
  // or turn a delivered policy/clinical decision into a retry.
  async function recoverStatus(error) {
    if (error instanceof SupersededPublication) return;
    const statuses = await api.listStatuses(active.headSha);
    const current = currentAuthorizationStatus(statuses);
    if (current?.context !== ENFORCEMENT_CONTEXT || !positiveInteger(current.id) ||
        !positiveInteger(active.pending?.id) || current.creator?.id !== PUBLISHER_USER_ID ||
        current.creator.login !== "github-actions[bot]") return;
    const ourStart = current.id === active.pending.id && current.target_url === runUrl &&
      current.state === "pending" && current.description === active.pending.description;
    const ourPass = active.pass && current.id > active.pending.id && current.state === "success" &&
      current.description === `PASS ${active.pass}` &&
      typeof active.check.html_url === "string" && current.target_url === active.check.html_url;
    if (!ourStart && !ourPass) return;
    if (!active.denial) {
      // Keep this failed, run-linked receipt recognizable even if its own
      // readback times out. Only a fresh exact-state evaluation can clear it.
      await api.publishStatus(active.headSha, {
        state: "failure", context: ENFORCEMENT_CONTEXT, target_url: runUrl,
        description: `Publication interrupted for PR #${prNumber} in run ${runId} check ${active.check.id} pending ${active.pending.id}`,
      });
    } else {
      await api.publishStatus(active.headSha, authorizationStatusPayload(active.denial, active.check));
    }
  }

  try {
    if (!dryRun) await beginPublication(initial.headSha, initial.baseSha);
    const before = await api.loadState();
    const beforeFingerprint = fingerprintImpl(before);
    const after = await api.loadState();
    const afterFingerprint = fingerprintImpl(after);
    let result = beforeFingerprint === afterFingerprint
      ? evaluateGateImpl(after)
      : failure(after.pr.headSha, after.pr.baseSha, "Concurrent PR/judge/CI/file state change detected; refusing PASS.", "CONCURRENT_STATE_CHANGE");

    if (!dryRun && active.headSha !== result.headSha) {
      const oldResult = failure(
        active.headSha,
        active.baseSha,
        "PR head changed during evaluation; old-head authorization is revoked.",
        "HEAD_CHANGED",
      );
      await completePublication(oldResult);
      await beginPublication(result.headSha, result.baseSha);
    }

    if (!dryRun) {
      const publication = await completePublication(result);
      const post = await api.loadState();
      if (fingerprintImpl(post) !== afterFingerprint) {
        const nextResult = failure(
          post.pr.headSha,
          post.pr.baseSha,
          "State changed during/after check publication; success is revoked.",
          "POST_PUBLISH_STATE_CHANGE",
        );
        if (active.headSha !== post.pr.headSha) {
          const revoked = failure(
            active.headSha,
            active.baseSha,
            "PR head changed after publication; old-head authorization is revoked.",
            "POST_PUBLISH_STATE_CHANGE",
          );
          await completePublication(revoked);
          await beginPublication(post.pr.headSha, post.pr.baseSha);
        }
        await completePublication(nextResult);
        result = nextResult;
      } else if (result.eligible && result.conclusion === "success" && result.reasonCode === "PASS") {
        // The public check and status are already visible while readback is
        // pending. Only this completed, stable evaluation can hand them off.
        return { result, error: null, publication };
      }
    }

    return { result, error: null };
  } catch (error) {
    const result = active.denial ?? failure(
      active.headSha,
      active.baseSha,
      `Gate evaluation error: ${error.message}`,
      "EVALUATION_ERROR",
      {
        interruption: active.publication,
        ...(active.pass && { revocation: { fingerprint: active.pass, run: runId } }),
      },
    );
    let publicationError = null;
    if (!dryRun && active.check) {
      // Our check is private to this evaluation. Its revocation must never
      // depend on reading or replacing the shared commit status (or vice versa).
      const repairs = await Promise.allSettled([
        recoverStatus(error),
        ...(active.verifiedBlock ? [] : [api.completeAndVerify(active.check, result)]),
      ]);
      const failures = repairs.filter(repair => repair.status === "rejected").map(repair => repair.reason);
      publicationError = failures.length > 1
        ? new AggregateError(failures, failures.map(e => e.message).join(" / "))
        : failures[0] || null;
    }
    return { result, error, publicationError };
  }
}

export async function completeAndVerifyCheck(token, owner, repo, checkId, result, prNumber, { request = githubRequest, wait } = {}) {
  const path = `/repos/${owner}/${repo}/check-runs/${checkId}`;
  const repository = `${owner}/${repo}`;
  const payload = checkCompletionPayload(result, prNumber, repository);
  await request(token, path, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  const failureMessage = `Published check ${checkId} failed exact readback verification.`;
  return readAfterPublication(async () => {
    const check = await request(token, path);
    if (
      check?.id !== checkId ||
      check.html_url !== `https://github.com/${owner}/${repo}/runs/${checkId}` ||
      (check.details_url !== check.html_url && check.details_url !== `https://github.com/${repository}/pull/${prNumber}`) ||
      check.name !== REQUIRED_CONTEXT ||
      check.head_sha !== result.headSha ||
      check.app?.id !== PUBLISHER_APP_ID || check.app.slug !== "github-actions"
    ) throw new Error(failureMessage);
    if (
      check.status === payload.status &&
      check.conclusion === payload.conclusion &&
      check.external_id === payload.external_id &&
      checkBindsPull(check, repository, prNumber) &&
      check.output?.title === payload.output.title &&
      check.output?.summary === payload.output.summary &&
      check.output?.text === payload.output.text
    ) return check;
    // A conflicting terminal result cannot be polled past to authorize a release.
    if (result.conclusion === "success" && check.status === "completed" && check.conclusion) throw new Error(failureMessage);
    return null;
  }, failureMessage, wait);
}

export async function findPullNumbers(token, owner, repo, env = process.env) {
  const direct = Number(env.PR_NUMBER || 0);
  if (positiveInteger(direct)) return [direct];
  const baseRef = env.BASE_REF;
  if (ALLOWED_BASE_REFS.has(baseRef)) {
    const pulls = await paged(token, `/repos/${owner}/${repo}/pulls?state=open&base=${encodeURIComponent(baseRef)}`);
    return [...new Set(pulls.map((pr) => pr.number))];
  }
  const checkSuiteHead = env.CHECK_SUITE_HEAD_SHA;
  if (!sha(checkSuiteHead || "")) return [];
  const pulls = await githubRequest(token, `/repos/${owner}/${repo}/commits/${checkSuiteHead}/pulls`);
  return [...new Set(pulls.filter((pr) => pr.state === "open" && ALLOWED_BASE_REFS.has(pr.base.ref)).map((pr) => pr.number))];
}

// A queued workflow from before rollout can check out a newer main. Do not
// let an old definition run the new writer outside its concurrency groups.
// Local reusable workflows share the protected caller's immutable revision.
export function assertWriterRevision(job, env) {
  assertJobRevision(job, env, "refs/heads/main");
}

// A staging dispatch can exercise the same guards on the candidate but
// cannot enter either writer. No write client calls this proof-only check.
export function assertStagedRevision(job, env) {
  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_TOKEN || env.GITHUB_ACTOR !== "momomojo") {
    throw new Error("Expected a token-free owner rehearsal.");
  }
  assertJobRevision(job, env, "refs/heads/codex/clinical-gate-publication-readback",
    job === "evaluate" ? "stage-evaluate" : "merge");
}

function assertJobRevision(job, env, ref, expectedJob = job) {
  const group = job === "evaluate" ? "radulator-clinical-authorization-publication" : "pages";
  const expectedRef = `${env.GITHUB_REPOSITORY}/.github/workflows/independent-review-gate.yml@${ref}`;
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_JOB !== expectedJob || env.RADULATOR_WRITE_GROUP !== group ||
      env.GITHUB_REF !== ref || env.GITHUB_WORKFLOW_REF !== expectedRef ||
      !sha(env.GITHUB_WORKFLOW_SHA) || env.GITHUB_SHA !== env.GITHUB_WORKFLOW_SHA) {
    throw new Error("Refusing a release write outside the protected workflow queues.");
  }
  const checkout = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: new URL("../", import.meta.url), encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME },
  }).trim();
  if (checkout !== env.GITHUB_WORKFLOW_SHA) {
    throw new Error("Refusing a release write from a different workflow revision.");
  }
}

// This is a protected job output, never a PR input or an artifact. A retry
// of just the merge job must not reuse an earlier publisher attempt.
export function readPublications(env) {
  let data;
  try {
    data = JSON.parse(env.PUBLISHED_RECEIPTS);
  } catch {
    throw new Error("Missing or malformed publication handoff.");
  }
  if (!/^[1-9]\d*$/.test(env.GITHUB_RUN_ID) || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT) ||
      data?.run !== env.GITHUB_RUN_ID || data.attempt !== env.GITHUB_RUN_ATTEMPT ||
      !Array.isArray(data.receipts) || !data.receipts.every(row =>
        positiveInteger(row?.pr) && positiveInteger(row.check) && positiveInteger(row.status)) ||
      ["pr", "check", "status"].some(key => new Set(data.receipts.map(row => row[key])).size !== data.receipts.length)) {
    throw new Error("Invalid publication receipts or publisher attempt.");
  }
  return data.receipts;
}

export function publicationOutput(env, receipts) {
  const value = JSON.stringify({ run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, receipts });
  readPublications({ ...env, PUBLISHED_RECEIPTS: value });
  return `publications=${value}\n`;
}

async function run() {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1";
  if (!dryRun) assertWriterRevision("evaluate", process.env);
  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  const config = {
    expectedWorkflowId: Number(process.env.RADULATOR_E2E_WORKFLOW_ID || 0),
    expectedCiAppId: Number(process.env.RADULATOR_CI_APP_ID || 0),
    publicKeys: configuredPublicKeys(process.env),
  };
  const [owner, repo] = repository.split("/");
  const prNumbers = await findPullNumbers(token, owner, repo, process.env);
  const runId = process.env.GITHUB_RUN_ID || "manual";
  const runUrl = `https://github.com/${owner}/${repo}/actions/runs/${runId}`;

  const receipts = [];
  for (const prNumber of prNumbers) {
    const initial = normalizePr(await githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`));
    const outcome = await runGateForPullRequest({
      prNumber,
      initial,
      runId,
      runUrl,
      dryRun,
      api: {
        loadState: () => loadGateState(token, owner, repo, prNumber, config),
        publishStatus: (headSha, payload) => publishAuthorizationStatus(token, owner, repo, headSha, payload),
        listStatuses: (headSha) => paged(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`),
        createCheck: (headSha, previous) => createAndVerifyPendingCheck(token, repository,
          pendingCheckPayload(repository, prNumber, headSha, runId, previous)),
        completeAndVerify: (check, result) => completeAndVerifyCheck(token, owner, repo, check.id, result, prNumber),
      },
    });
    const { result } = outcome;
    const output = {
      pr: prNumber,
      conclusion: result.conclusion,
      eligible: result.eligible,
      reasonCode: result.reasonCode,
      headSha: result.headSha,
      riskTier: result.risk?.tier || null,
      fingerprint: result.fingerprint,
      dryRun,
    };
    if (outcome.error || outcome.publicationError) {
      console.error(JSON.stringify({
        ...output,
        message: outcome.error?.message || null,
        publicationError: outcome.publicationError?.message || null,
      }));
      process.exitCode = 1;
    } else {
      if (outcome.publication) receipts.push(outcome.publication);
      console.log(JSON.stringify(output));
    }
  }
  if (!dryRun && !process.exitCode) {
    await appendFile(process.env.GITHUB_OUTPUT, publicationOutput(process.env, receipts));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
