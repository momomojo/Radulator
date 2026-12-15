#!/usr/bin/env node
import { createHash, createPublicKey, verify } from "node:crypto";

export const ATTESTATION_SCHEMA = "radulator-clinical-attestation/v1";
export const RISK_CLASSIFIER_VERSION = "radulator-clinical-risk/v7";
export const EXPLICIT_HIGH_RISK_MARKER = "<!-- radulator-risk: high -->";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const FEEDBACK_ONLY_FILES = new Set([
  "src/components/calculators/FeedbackForm.jsx",
  "src/components/calculators/feedbackCalculatorOptions.js",
]);
const CLINICAL_RUNTIME_PREFIXES = [
  "src/components/calculators/",
  "src/calculators/",
  "src/clinical/",
  "src/components/forms/",
  "src/components/display/",
  "src/components/ui/",
  "src/context/",
  "src/data/",
];
const CLINICAL_RUNTIME_FILES = new Set([
  "src/App.jsx",
  "src/components/StaticCalculatorShell.jsx",
  "src/hooks/index.js",
  "src/hooks/useUrlSync.js",
  "src/lib/reportSnippets.js",
  "src/main.jsx",
]);
const CLINICAL_DOCUMENT_PREFIXES = [
  "docs/calculators/",
];
const CLINICAL_EVIDENCE_FILES = new Set([
  "ops/hermes/radulator/skills/radulator-operations/references/guideline-versions.json",
  "ops/hermes/radulator/cac-drs-auc-boundary.test.mjs",
  "ops/hermes/radulator/guideline-registry.test.mjs",
  "scripts/generate-mesa-cac-reference.mjs",
  "scripts/generate-mesa-cac-reference.test.mjs",
  "scripts/calculator-verification-inventory.mjs",
  "scripts/calculator-verification-inventory.test.mjs",
  "scripts/jsx-loader.mjs",
  "scripts/lib/ncbi-fetch.mjs",
  "scripts/lib/ncbi-fetch.test.mjs",
  "scripts/run-compute-tests.mjs",
  "scripts/register-jsx-loader.mjs",
  "tests/kbrc-math.test.mjs",
  "tests/meld-na-fixture-policy.test.mjs",
  "docs/verification/calculator-inventory.json",
  "docs/verification/calculator-inventory.md",
]);
const CLINICAL_EVIDENCE_PREFIXES = [
  "docs/evidence/",
  "tests/fixtures/",
  "tests/data/",
  "tests/test-data/",
  "tests/e2e/calculators/",
  "tests/expected-answers/",
  "tests/expected_answers/",
];
const RELEASE_CONTROL_PREFIXES = [
  ".github/actions/",
  ".github/workflows/",
  "ops/hermes/radulator/github-ci-identity",
  "ops/hermes/radulator/github-token",
  "ops/hermes/radulator/install.",
  "ops/hermes/radulator/judge-",
  "ops/hermes/radulator/lifecycle_controller.",
  "ops/hermes/radulator/public-keys.",
  "ops/hermes/radulator/publisher_service_install.",
  "ops/hermes/radulator/release_batch_remediator",
  "ops/hermes/radulator/release_promoter",
  "ops/hermes/radulator/skills/radulator-clinical-judge/",
  "ops/hermes/radulator/skills/radulator-release-controller/",
  "ops/hermes/radulator/tests/test_install.",
  "ops/hermes/radulator/tests/test_lifecycle_controller.",
  "ops/hermes/radulator/tests/test_publisher_service_install.",
  "ops/hermes/radulator/tests/test_release_batch_remediator.",
  "ops/hermes/radulator/tests/test_release_promoter.",
  "ops/hermes/radulator/tests/test_trusted_publisher.",
  "ops/hermes/radulator/trusted_publisher",
  "playwright.config.",
  "scripts/authorize-deployment",
  "scripts/auto-merge",
  "scripts/ci-scope",
  "scripts/deployment-run-identity",
  "scripts/independent-review-gate",
  "scripts/post-deploy-smoke",
  "scripts/promotion-chain",
  "scripts/reconcile-deployment",
  "scripts/release-policy",
  "scripts/report-source-audit-drift",
  "scripts/rollback-request",
  "scripts/run-source-audits",
  "scripts/select-rollback-deployment",
  "scripts/select-source-audits",
  "scripts/source-audit-manifest",
  "scripts/spec-map",
  "scripts/write-release-marker",
  "vite.config.",
];
const RELEASE_CONTROL_FILES = new Set([
  "AGENTS.md",
  "docs/development/feature-verification.md",
  ".npmrc",
  "npm-shrinkwrap.json",
  "package-lock.json",
  "package.json",
]);
const CLINICAL_SEMANTIC_PATTERN = /(?:\b\d+(?:\.\d+)?\b|[%≤≥<>]|\b(?:formula|equation|calculate|score|boundary|cutoff|cut-off|threshold|unit|dose|dosage|contraindicat\w*|interpret\w*|management|recommend\w*|follow[- ]?up|interval|stage|staging|grade|guideline|version|diagnos\w*|treatment)\b)/i;
const EXPLICIT_HIGH_RISK_PATTERN = /(?:<!--\s*radulator-risk\s*:\s*high\s*-->|^\s*(?:radulator[-_ ]*)?(?:clinical[-_ ]*)?risk(?:[-_ ]*tier)?\s*:\s*high\s*$)/im;

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

export function digest(value) {
  const text = typeof value === "string" ? value : canonicalJson(value);
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function publicKeyFingerprint(publicKey) {
  try {
    const der = createPublicKey(publicKey).export({ type: "spki", format: "der" });
    return createHash("sha256").update(der).digest("hex");
  } catch {
    return null;
  }
}

function normalizeFile(file) {
  if (!file || typeof file.filename !== "string" || !file.filename) {
    throw new Error("Every changed file requires a filename.");
  }
  return {
    filename: file.filename,
    previousFilename: typeof file.previous_filename === "string" && file.previous_filename
      ? file.previous_filename
      : typeof file.previousFilename === "string" && file.previousFilename
        ? file.previousFilename
        : null,
    status: typeof file.status === "string" && file.status ? file.status : "modified",
    additions: Number.isSafeInteger(file.additions) && file.additions >= 0 ? file.additions : null,
    deletions: Number.isSafeInteger(file.deletions) && file.deletions >= 0 ? file.deletions : null,
    changes: Number.isSafeInteger(file.changes) && file.changes >= 0 ? file.changes : null,
    patch: typeof file.patch === "string" ? file.patch.replace(/\r\n/g, "\n") : null,
  };
}

function changedPatchLines(patch) {
  return patch
    .split("\n")
    .filter((line) => (/^[+-]/.test(line) && !/^\+\+\+|^---/.test(line)))
    .join("\n");
}

export function normalizedEvidence(evidence) {
  return {
    title: typeof evidence?.title === "string" ? evidence.title : "",
    body: typeof evidence?.body === "string" ? evidence.body : "",
  };
}

function isReleaseControlPath(candidate) {
  return RELEASE_CONTROL_FILES.has(candidate) ||
    candidate.endsWith("/AGENTS.md") ||
    RELEASE_CONTROL_PREFIXES.some((prefix) => candidate.startsWith(prefix));
}

function isClinicalEvidencePath(candidate) {
  return CLINICAL_EVIDENCE_FILES.has(candidate) ||
    CLINICAL_EVIDENCE_PREFIXES.some((prefix) => candidate.startsWith(prefix)) ||
    /^tests\/[^/]+-compute\.test\.mjs$/.test(candidate) ||
    /^scripts\/audit-[^/]*-source[^/]*$/.test(candidate) ||
    candidate.startsWith("scripts/generate-mesa-cac-reference") ||
    candidate.startsWith("ops/hermes/radulator/guideline-registry") ||
    /^ops\/hermes\/radulator\/.*(?:evidence|expected[-_]?answer|source[-_]?audit|fixture).*$/i.test(candidate);
}

export function hasExplicitHighRiskMarker(evidence = {}) {
  return normalizedEvidence(evidence).body.includes(EXPLICIT_HIGH_RISK_MARKER);
}

export function analyzeRisk(files, evidence = {}) {
  if (!Array.isArray(files) || files.length === 0) throw new Error("At least one changed file is required.");
  const normalized = files.map(normalizeFile).sort((left, right) => left.filename.localeCompare(right.filename));
  const normalizedPrEvidence = normalizedEvidence(evidence);
  const details = [];
  const reasonCodes = new Set();

  if (
    hasExplicitHighRiskMarker(normalizedPrEvidence) ||
    EXPLICIT_HIGH_RISK_PATTERN.test(`${normalizedPrEvidence.title}\n${normalizedPrEvidence.body}`)
  ) {
    details.push("PR evidence explicitly declares high risk");
    reasonCodes.add("EXPLICIT_HIGH_RISK");
  }

  for (const file of normalized) {
    const paths = [...new Set([file.filename, file.previousFilename].filter(Boolean))];
    const releaseControlPaths = paths.filter(isReleaseControlPath);
    const clinicalEvidencePaths = paths.filter(isClinicalEvidencePath);
    const runtimePaths = paths.filter((candidate) =>
      CLINICAL_RUNTIME_FILES.has(candidate) ||
      CLINICAL_RUNTIME_PREFIXES.some((prefix) => candidate.startsWith(prefix)));
    const clinicalDocumentPaths = paths.filter((candidate) => CLINICAL_DOCUMENT_PREFIXES.some((prefix) => candidate.startsWith(prefix)));
    const runtime = runtimePaths.some((candidate) => !FEEDBACK_ONLY_FILES.has(candidate));
    const clinicalDocument = clinicalDocumentPaths.length > 0;
    const changedLines = file.patch === null ? null : changedPatchLines(file.patch).split("\n").filter(Boolean).length;
    const patchTruncated = file.changes !== null && changedLines !== null && changedLines < file.changes;

    if (releaseControlPaths.length > 0) {
      details.push(`${releaseControlPaths.join(" -> ")}: trusted release-control behavior changed`);
      reasonCodes.add("RELEASE_CONTROL_CHANGE");
    }

    if (clinicalEvidencePaths.length > 0) {
      details.push(`${clinicalEvidencePaths.join(" -> ")}: clinical evidence, expected answers, source audits, or calculator metadata changed`);
      reasonCodes.add("CLINICAL_EVIDENCE_CHANGE");
    }

    if (runtime) {
      details.push(`${runtimePaths.join(" -> ")}: calculator runtime changes are high risk`);
      reasonCodes.add("CLINICAL_RUNTIME_CHANGE");
      if (file.patch === null) {
        details.push(`${file.filename}: clinical runtime patch is missing`);
        reasonCodes.add("CLINICAL_RUNTIME_PATCH_MISSING");
      } else if (patchTruncated) {
        details.push(`${file.filename}: clinical runtime patch is truncated`);
        reasonCodes.add("CLINICAL_RUNTIME_PATCH_TRUNCATED");
      }
      continue;
    }

    if (clinicalDocument) {
      if (file.patch === null) {
        details.push(`${file.filename}: clinical documentation patch is missing`);
        reasonCodes.add("CLINICAL_DOCUMENT_PATCH_MISSING");
      } else if (patchTruncated) {
        details.push(`${file.filename}: clinical documentation patch is truncated`);
        reasonCodes.add("CLINICAL_DOCUMENT_PATCH_TRUNCATED");
      } else if (CLINICAL_SEMANTIC_PATTERN.test(changedPatchLines(file.patch))) {
        details.push(`${file.filename}: clinical semantics, numeric content, or guidance changed`);
        reasonCodes.add("CLINICAL_DOCUMENT_SEMANTICS_CHANGE");
      }
    }
  }

  const uniqueDetails = [...new Set(details)].sort();
  const compactCodes = [...reasonCodes].sort();
  return {
    risk: {
      tier: uniqueDetails.length ? "high" : "standard",
      version: RISK_CLASSIFIER_VERSION,
      filesSha256: digest(normalized),
      evidenceSha256: digest(normalizedPrEvidence),
      reasonCodes: compactCodes.length ? compactCodes : ["NO_HIGH_RISK_CHANGE"],
      reasonCount: uniqueDetails.length,
    },
    details: uniqueDetails.length
      ? uniqueDetails
      : ["No high-risk clinical runtime or semantic documentation change detected"],
  };
}

export function classifyRisk(files, evidence = {}) {
  return analyzeRisk(files, evidence).risk;
}

export function requiredJudgeRoles(tier) {
  if (tier === "standard") return ["primary"];
  if (tier === "high") return ["primary", "verification"];
  throw new Error(`Unsupported risk tier: ${tier}`);
}

function timestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function same(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function unsignedRecord(record) {
  const copy = structuredClone(record);
  delete copy.signature;
  return copy;
}

function attestationFailure(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

const REVIEW_MODES = new Set(["batch", "full"]);

// A promotion attestation's review binding (promotion-chain.mjs promotionReviewBinding): the review mode and the digest
// of the chain it came from. A batch review always names the verified chain it relied on.
function validReviewBinding(review) {
  return Boolean(review) && typeof review === "object" && !Array.isArray(review) &&
    Object.keys(review).sort().join(",") === "mode,promotion_chain_sha256" &&
    REVIEW_MODES.has(review.mode) &&
    (review.promotion_chain_sha256 === null
      ? review.mode === "full"
      : DIGEST_PATTERN.test(`${review.promotion_chain_sha256}`));
}

// A batch PASS holds only while the live binding is the same verified chain in batch mode. A full review never relied
// on the chain, and a NEEDS_FIX stands whichever review found it. A promotion attestation without a binding was signed
// before batch review existed, so it is a full review. Only promotions carry a binding.
function reviewBindingHolds(record, exactState) {
  const live = exactState.review;
  if (live === undefined) return record.review === undefined;
  const review = record.review;
  if (review === undefined || review.mode === "full" || record.verdict === "NEEDS_FIX") return true;
  return live?.mode === "batch" && review.promotion_chain_sha256 === live.promotion_chain_sha256;
}

function matchesExactState(record, exactState) {
  return reviewBindingHolds(record, exactState) &&
    record.repository_id === exactState.repositoryId &&
    record.pr === exactState.pr &&
    record.head_sha === exactState.headSha &&
    record.base_sha === exactState.baseSha &&
    record.base_ref === exactState.baseRef &&
    same(record.state_epoch, exactState.stateEpoch) &&
    record.labels_sha256 === exactState.labelsSha256 &&
    same(record.risk, exactState.risk) &&
    same(record.ci, exactState.ci) &&
    record.ci_sha256 === exactState.ciSha256;
}

// Record-only verification: schema, fields, configured judge identity, and the signature over the
// canonical record. It never compares the record with live PR state, so it can re-verify an
// attestation on a merged PR, whose "closed" timeline event has since moved the live state epoch.
export function verifyAttestationRecord(record, publicKeys) {
  if (!record || typeof record !== "object" || record.schema !== ATTESTATION_SCHEMA) {
    return attestationFailure("MALFORMED_ATTESTATION", "Attestation schema is missing or unsupported.");
  }
  if (
    !Number.isSafeInteger(record.repository_id) || record.repository_id <= 0 ||
    !Number.isSafeInteger(record.pr) || record.pr <= 0 ||
    !SHA_PATTERN.test(record.head_sha || "") ||
    !SHA_PATTERN.test(record.base_sha || "") ||
    !["develop", "main"].includes(record.base_ref) ||
    !["PASS", "NEEDS_FIX"].includes(record.verdict) ||
    typeof record.clinical_analysis !== "string" || !record.clinical_analysis.trim() ||
    !Array.isArray(record.citations) || record.citations.length === 0 ||
    record.citations.some((citation) => typeof citation !== "string" || !citation.trim()) ||
    !timestamp(record.reviewed_at) ||
    !DIGEST_PATTERN.test(record.labels_sha256 || "") ||
    !DIGEST_PATTERN.test(record.ci_sha256 || "") ||
    digest(record.ci) !== record.ci_sha256 ||
    !record.judge || typeof record.judge.key_id !== "string" || !record.judge.key_id ||
    !["primary", "verification"].includes(record.judge.role) ||
    typeof record.judge.profile !== "string" || !record.judge.profile ||
    typeof record.judge.model !== "string" || !record.judge.model ||
    typeof record.judge.provider !== "string" || !record.judge.provider ||
    typeof record.signature !== "string" || !record.signature ||
    (record.review !== undefined && (record.base_ref !== "main" || !validReviewBinding(record.review)))
  ) return attestationFailure("MALFORMED_ATTESTATION", "Attestation fields are incomplete or malformed.");

  const configured = publicKeys?.[record.judge.key_id];
  if (!configured || configured.role !== record.judge.role || configured.profile !== record.judge.profile) {
    return attestationFailure("JUDGE_IDENTITY_MISMATCH", "Judge key, role, or profile is not configured for this authority.");
  }

  let signatureValid = false;
  try {
    signatureValid = verify(
      null,
      Buffer.from(canonicalJson(unsignedRecord(record))),
      configured.publicKey,
      Buffer.from(record.signature, "base64"),
    );
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) return attestationFailure("INVALID_SIGNATURE", "Attestation signature is invalid.");
  return { ok: true, reasonCode: "VALID_ATTESTATION_RECORD", record };
}

export function verifyAttestation(record, publicKeys, exactState) {
  const verified = verifyAttestationRecord(record, publicKeys);
  if (!verified.ok) return verified;
  if (!matchesExactState(record, exactState)) {
    return attestationFailure("ATTESTATION_STATE_MISMATCH", "Attestation does not bind the current exact PR state.");
  }
  return { ok: true, reasonCode: "VALID_ATTESTATION", record };
}

function recordTargetsPr(record, exactState) {
  return record?.repository_id === exactState.repositoryId && record?.pr === exactState.pr;
}

function recordTargetsExactHead(record, exactState) {
  return recordTargetsPr(record, exactState) &&
    record?.head_sha === exactState.headSha &&
    record?.base_sha === exactState.baseSha &&
    record?.base_ref === exactState.baseRef;
}

// One selection rule for the candidate monitor and the release gate.
// Missing = no decision, null = ambiguous. A signed veto always wins.
export function selectJudgeDecisions(records, publicKeys, exactState) {
  const requiredRoles = requiredJudgeRoles(exactState?.risk?.tier);
  const byRole = new Map();
  for (const record of records || []) {
    if (!recordTargetsPr(record, exactState) || !recordTargetsExactHead(record, exactState)) continue;
    const verified = verifyAttestation(record, publicKeys, exactState);
    if (!verified.ok) continue;
    const role = verified.record.judge.role;
    if (!requiredRoles.includes(role)) continue;
    if (!byRole.has(role)) byRole.set(role, []);
    byRole.get(role).push(verified.record);
  }

  const selected = new Map();
  for (const [role, decisions] of byRole) {
    const veto = decisions.find(record => record.verdict === "NEEDS_FIX");
    if (veto) {
      selected.set(role, veto);
      continue;
    }
    const passes = decisions.filter(record => record.verdict === "PASS");
    if (!passes.length) continue;
    // Production cannot fall back to another PASS after a withdrawal.
    if (exactState.baseRef === "main" && passes.length > 1) {
      selected.set(role, null);
      continue;
    }
    const newestTime = Math.max(...passes.map(record => Date.parse(record.reviewed_at)));
    const newest = new Map(passes.filter(record => Date.parse(record.reviewed_at) === newestTime)
      .map(record => [canonicalJson(record), record]));
    selected.set(role, newest.size === 1 ? newest.values().next().value : null);
  }
  return selected;
}

export function evaluateAttestationQuorum(records, publicKeys, exactState) {
  return checkJudgeQuorum(selectJudgeDecisions(records, publicKeys, exactState), publicKeys, exactState);
}

export function checkJudgeQuorum(byRole, publicKeys, exactState) {
  const requiredRoles = requiredJudgeRoles(exactState?.risk?.tier);
  for (const [role, record] of byRole) {
    if (record?.verdict === "NEEDS_FIX") {
      return attestationFailure("NEEDS_FIX", `${role} judge returned NEEDS_FIX for this exact state.`);
    }
  }
  for (const role of requiredRoles) {
    if (!byRole.has(role)) return attestationFailure("MISSING_JUDGE_ROLE", `A current ${role} judge attestation is required.`);
    if (!byRole.get(role)) return attestationFailure("AMBIGUOUS_ATTESTATION", `Multiple current ${role} attestations.`);
  }

  if (requiredRoles.length > 1) {
    const profiles = new Set(requiredRoles.map((role) => byRole.get(role).judge.profile));
    if (profiles.size !== requiredRoles.length) {
      return attestationFailure("JUDGE_PROFILE_NOT_INDEPENDENT", "High-risk approvals must come from distinct judge profiles.");
    }
    const fingerprints = requiredRoles.map((role) => {
      const keyId = byRole.get(role).judge.key_id;
      return publicKeyFingerprint(publicKeys?.[keyId]?.publicKey);
    });
    if (fingerprints.some((fingerprint) => !fingerprint) || new Set(fingerprints).size !== requiredRoles.length) {
      return attestationFailure("JUDGE_KEY_NOT_INDEPENDENT", "High-risk approvals must use distinct signing credentials.");
    }
  }

  return { ok: true, reasonCode: "ATTESTATION_QUORUM_PASS", roles: requiredRoles };
}
