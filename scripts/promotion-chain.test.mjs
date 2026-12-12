#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as gate from "./independent-review-gate.mjs";
import { runAutoMerge } from "./auto-merge.mjs";
import {
  evaluateProductionSingleFlight, loadProductionSingleFlightEvidence, probeMainDeployment, productionLaneApi,
} from "./auto-merge-production-lane.mjs";
import {
  ATTESTATION_MARKER,
  BATCH_POLICY,
  CHAIN_REASON_CODES,
  alignmentBinding,
  clearPromotionChainCache,
  decodeAttestedLabels,
  ENFORCEMENT_CONTEXT,
  GATE_CHECK_CONTEXT,
  gatePassFingerprint,
  isPromotionPr,
  loadDevelopHistory,
  loadPromotionChain,
  loadPromotionChainFacts,
  PROMOTION_CHAIN_SCHEMA,
  PROMOTION_BATCH_REVIEW,
  promotionExactStateReview,
  promotionReviewBinding,
  promotionReviewMode,
  riskDomain,
  riskDomains,
  summarizePromotionChain,
  unavailablePromotionChain,
  verifyPromotionChain,
} from "./promotion-chain.mjs";
import {
  ATTESTATION_SCHEMA,
  canonicalJson,
  classifyRisk,
  digest,
  verifyAttestation,
  verifyAttestationRecord,
} from "./release-policy.mjs";

const REPO = "momomojo/Radulator";
const REPO_ID = 1027532341;
const ROOT = `/repos/${REPO}`;

function hex(label) {
  return createHash("sha1").update(label).digest("hex");
}

function hex64(label) {
  return createHash("sha256").update(label).digest("hex");
}

function keyFixture(keyId, role, profile) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { keyId, role, profile, privateKey, publicKey: publicKey.export({ type: "spki", format: "pem" }) };
}

const PRIMARY = keyFixture("primary-2026-08", "primary", "radulator");
const VERIFICATION = keyFixture("verification-2026-08", "verification", "default");
const SAME_PROFILE_VERIFICATION = keyFixture("verification-same-profile", "verification", "radulator");
const PUBLIC_KEYS = Object.fromEntries([PRIMARY, VERIFICATION, SAME_PROFILE_VERIFICATION].map((key) => [
  key.keyId,
  { role: key.role, profile: key.profile, publicKey: key.publicKey },
]));

function minutes(base, count) {
  return new Date(Date.parse(base) + count * 60_000).toISOString().replace(".000Z", "Z");
}

function file(filename, blobLabel, overrides = {}) {
  return {
    filename,
    status: "modified",
    sha: hex(blobLabel),
    additions: 1,
    deletions: 1,
    changes: 2,
    patch: "@@ -1 +1 @@\n-const threshold = 1\n+const threshold = 2",
    ...overrides,
  };
}

function withoutPatch(files) {
  return files.map((item) => Object.fromEntries(Object.entries(item).filter(([key]) => key !== "patch")));
}

function signedRecord(key, state, overrides = {}) {
  const record = {
    schema: ATTESTATION_SCHEMA,
    repository_id: state.repositoryId,
    pr: state.pr,
    head_sha: state.headSha,
    base_sha: state.baseSha,
    base_ref: "develop",
    state_epoch: state.stateEpoch,
    labels_sha256: state.labelsSha256,
    risk: state.risk,
    ci: state.ci,
    ci_sha256: digest(state.ci),
    verdict: "PASS",
    clinical_analysis: "Exact diff and primary sources support release.",
    citations: ["https://example.org/source"],
    judge: { key_id: key.keyId, role: key.role, profile: key.profile, model: "gpt-5.6-sol", provider: "openai-codex" },
    reviewed_at: state.reviewedAt,
    ...overrides,
  };
  record.signature = sign(null, Buffer.from(canonicalJson(record)), key.privateKey).toString("base64");
  return record;
}

function carrier(record, id) {
  return {
    id,
    created_at: record.reviewed_at,
    updated_at: record.reviewed_at,
    user: { login: "judge-carrier" },
    body: `${ATTESTATION_MARKER}\n\`\`\`json\n${JSON.stringify(record, null, 2)}\n\`\`\``,
  };
}

// One develop PR squash-merged by the controller. Times are relative to `start`.
function entrySpec(pr, overrides = {}) {
  return {
    pr,
    title: `fix: change ${pr}`,
    start: "2026-09-27T10:00:00Z",
    files: [file("src/components/calculators/NIRADS.jsx", `nirads-${pr}`)],
    labels: ["ready-for-gate"],
    body: "",
    ...overrides,
  };
}

// Builds raw GitHub REST responses for main M, merge base S0, the develop chain, and a promotion P.
function world({
  entries = [
    entrySpec(101, {
      files: [
        file("src/components/calculators/NIRADS.jsx", "nirads-101"),
        file("tests/e2e/calculators/neuroradiology/ni-rads.spec.js", "spec-101"),
      ],
    }),
    entrySpec(102, {
      start: "2026-09-27T12:00:00Z",
      labels: ["ready-for-gate", "release-remediation"],
      files: [
        file("src/components/calculators/NIRADS.jsx", "nirads-102"),
        file("docs/verification/calculator-inventory.json", "inventory-102"),
      ],
    }),
  ],
  developFiles = [
    file("src/components/calculators/NIRADS.jsx", "nirads-102"),
    file("tests/e2e/calculators/neuroradiology/ni-rads.spec.js", "spec-101"),
    file("docs/verification/calculator-inventory.json", "inventory-102"),
  ],
  mainDriftFiles = [
    file("src/App.jsx", "app-main"),
    file("docs/verification/calculator-inventory.json", "inventory-main"),
    file("tests/e2e/calculators/neuroradiology/ni-rads.spec.js", "spec-101"),
  ],
  promotionFiles = [
    file("src/components/calculators/NIRADS.jsx", "nirads-102"),
    file("docs/verification/calculator-inventory.json", "inventory-merged"),
  ],
  promotion = true,
  mainSha = hex("main"),
  mergeBaseSha = hex("merge-base"),
  promotionSha = hex("promotion"),
} = {}) {
  const M = mainSha;
  const S0 = mergeBaseSha;
  const responses = {};
  const rangeCommits = [];
  const heads = {};
  let parent = S0;
  for (const spec of entries) {
    const squash = spec.squash || hex(`squash-${spec.pr}`);
    const head = spec.head || hex(`head-${spec.pr}`);
    const tree = spec.tree || hex(`tree-${spec.pr}`);
    heads[spec.pr] = { squash, head, tree, base: parent };
    const epochAt = spec.start;
    const ciAt = minutes(spec.start, 1);
    const risk = spec.risk || classifyRisk(spec.files, { title: spec.title, body: spec.body });
    const ciNames = spec.ciNames || (risk.tier === "high"
      ? ["Smoke Tests", "Targeted Calculator Tests", "Full Test Suite"]
      : ["Smoke Tests", "Targeted Calculator Tests"]);
    const ci = ciNames.map((name, index) => ({
      name,
      app_id: 15368,
      check_run_id: spec.pr * 100 + index,
      check_suite_id: spec.pr * 10,
      workflow_id: 227376261,
      workflow_run_id: spec.pr * 1000,
      run_attempt: 1,
      head_sha: head,
      conclusion: "success",
      completed_at: ciAt,
    }));
    const state = {
      repositoryId: REPO_ID,
      pr: spec.pr,
      headSha: head,
      baseSha: parent,
      stateEpoch: { event_id: spec.pr * 7, event_created_at: epochAt },
      labelsSha256: gate.relevantLabelsDigest(spec.labels).sha256,
      risk,
      ci,
      reviewedAt: minutes(spec.start, 2),
    };
    const records = [signedRecord(PRIMARY, state)];
    if (risk.tier === "high") records.push(signedRecord(VERIFICATION, { ...state, reviewedAt: minutes(spec.start, 3) }));
    const committedAt = minutes(spec.start, 5);
    rangeCommits.push({
      sha: squash,
      parents: [{ sha: parent }],
      committer: { login: "web-flow" },
      commit: {
        message: spec.message || `PR #${spec.pr}: exact-head clinical gate passed\n\n* ${spec.title}`,
        tree: { sha: tree },
        committer: { date: committedAt },
        verification: { verified: true, reason: "valid" },
      },
    });
    responses[`${ROOT}/git/commits/${squash}`] = {
      sha: squash, parents: [{ sha: parent }], tree: { sha: tree }, message: rangeCommits.at(-1).commit.message,
      committer: { date: committedAt },
    };
    responses[`${ROOT}/pulls/${spec.pr}`] = {
      number: spec.pr,
      created_at: minutes(spec.start, -60),
      state: "closed",
      merged: true,
      merged_at: committedAt,
      merged_by: { login: "github-actions[bot]", id: 41898282, type: "Bot" },
      merge_commit_sha: squash,
      title: spec.title,
      base: { ref: "develop", sha: parent, repo: { id: REPO_ID, full_name: REPO } },
      head: { ref: `feature/${spec.pr}`, sha: head, repo: { full_name: REPO } },
    };
    responses[`${ROOT}/git/commits/${head}`] = { sha: head, tree: { sha: tree }, parents: [{ sha: parent }] };
    responses[`${ROOT}/compare/${parent}...${head}`] = {
      status: "ahead",
      ahead_by: 2,
      behind_by: 0,
      merge_base_commit: { sha: parent },
      files: withoutPatch(spec.files),
    };
    // The timeline the epoch comes from: one labeled event per relevant label, the newest at the attested epoch
    // (id pr * 7), an irrelevant label, and the post-merge close (relevant, but after the PASS).
    responses[`${ROOT}/issues/${spec.pr}/timeline`] = [
      ...spec.labels.map((name, index) => ({
        id: spec.pr * 7 - (spec.labels.length - 1 - index),
        event: "labeled",
        created_at: minutes(epochAt, -(spec.labels.length - 1 - index)),
        label: { name },
      })),
      { id: spec.pr * 7 - spec.labels.length, event: "labeled", created_at: minutes(epochAt, -30), label: { name: "triage" } },
      { id: spec.pr * 7 + 50, event: "commented", created_at: minutes(spec.start, 2) },
      { id: spec.pr * 7 + 51, event: "closed", created_at: minutes(spec.start, 5) },
    ];
    responses[`${ROOT}/issues/${spec.pr}/comments`] = [
      { id: spec.pr * 10 + 9, body: "Looks good to me.", created_at: epochAt, updated_at: epochAt },
      ...records.map((record, index) => carrier(record, spec.pr * 10 + index)),
    ];
    responses[`${ROOT}/commits/${head}/statuses`] = [
      {
        id: spec.pr * 10 + 4, // leave room for a competing pre-merge status
        state: "failure",
        context: ENFORCEMENT_CONTEXT,
        description: `PR_NOT_OPEN_READY ${hex64(`after-${spec.pr}`)}`,
        created_at: minutes(spec.start, 6),
        creator: { id: 41898282, login: "github-actions[bot]" },
      },
      {
        id: spec.pr * 10 + 2,
        state: "success",
        context: ENFORCEMENT_CONTEXT,
        description: `PASS ${gatePassFingerprint({ headSha: head, baseSha: parent, risk })}`,
        created_at: minutes(spec.start, 4),
        creator: { id: 41898282, login: "github-actions[bot]" },
      },
      {
        id: spec.pr * 10 + 1,
        state: "pending",
        context: ENFORCEMENT_CONTEXT,
        description: `Evaluating exact state for PR #${spec.pr} in run 1`,
        created_at: minutes(spec.start, 3),
        creator: { id: 41898282, login: "github-actions[bot]" },
      },
      { id: spec.pr * 10, state: "success", context: "ci/other", description: "unrelated", created_at: epochAt, creator: { id: 1, login: "x" } },
    ];
    parent = squash;
  }
  const D = parent;
  responses[`${ROOT}/compare/${M}...${D}`] = {
    status: "diverged",
    ahead_by: rangeCommits.length,
    behind_by: 7,
    total_commits: rangeCommits.length,
    base_commit: { sha: M },
    merge_base_commit: { sha: S0 },
    commits: rangeCommits,
    files: withoutPatch(developFiles),
  };
  const P = promotionSha;
  if (promotion) {
    responses[`${ROOT}/git/commits/${P}`] = { sha: P, parents: [{ sha: M }, { sha: D }] };
    responses[`${ROOT}/compare/${M}...${P}`] = {
      status: "ahead",
      ahead_by: rangeCommits.length + 1,
      behind_by: 0,
      merge_base_commit: { sha: M },
      files: withoutPatch(promotionFiles),
    };
    responses[`${ROOT}/compare/${S0}...${M}`] = {
      status: "ahead",
      ahead_by: 7,
      behind_by: 0,
      merge_base_commit: { sha: S0 },
      files: withoutPatch(mainDriftFiles),
    };
  }
  return { M, S0, D, P, heads, responses };
}

function fakeApi(responses) {
  const calls = [];
  const lookup = (path) => {
    calls.push(path);
    if (!Object.hasOwn(responses, path)) {
      const error = new Error(`GET ${path} failed: 404`);
      error.status = 404;
      throw error;
    }
    return structuredClone(responses[path]);
  };
  return {
    calls,
    async request(path) { return lookup(path); },
    async paged(path) {
      const value = lookup(path);
      if (!Array.isArray(value)) throw new Error(`Expected paginated array at ${path}.`);
      return value;
    },
  };
}

async function run(fixture, { promotion = true, mutate = null, policy = BATCH_POLICY, publicKeys = PUBLIC_KEYS } = {}) {
  clearPromotionChainCache();
  const responses = structuredClone(fixture.responses);
  if (mutate) mutate(responses, fixture);
  const api = fakeApi(responses);
  const chain = await loadPromotionChain({
    api,
    repository: REPO,
    mainSha: fixture.M,
    developSha: promotion ? null : fixture.D,
    promotionHeadSha: promotion ? fixture.P : null,
    publicKeys,
    policy,
  });
  return { chain, api };
}

async function expectReason(reasonCode, options, message) {
  const { chain } = await run(options.fixture || world(), options);
  assert.equal(chain.ok, false, `${message}: expected a failure`);
  assert.equal(chain.reasonCode, reasonCode, `${message}: ${chain.summary}`);
  assert.ok(CHAIN_REASON_CODES.includes(chain.reasonCode), `${reasonCode} is a documented reason code`);
  return chain;
}

function attestedRecord(responses, pr, index) {
  const comment = responses[`${ROOT}/issues/${pr}/comments`].find((item) => item.id === pr * 10 + index);
  return JSON.parse(comment.body.slice(comment.body.indexOf("```json") + 7, comment.body.lastIndexOf("```")));
}

// Re-publishes a PR's gate PASS for its current attested risk, as the gate would after the re-review.
function repass(responses, pr) {
  const { head, base } = responses[`${ROOT}/pulls/${pr}`];
  const pass = responses[`${ROOT}/commits/${head.sha}/statuses`].find((status) => status.state === "success" && status.context === ENFORCEMENT_CONTEXT);
  pass.description = `PASS ${gatePassFingerprint({ headSha: head.sha, baseSha: base.sha, risk: attestedRecord(responses, pr, 0).risk })}`;
}

function resignComment(responses, pr, index, key, overrides) {
  const path = `${ROOT}/issues/${pr}/comments`;
  const comment = responses[path].find((item) => item.id === pr * 10 + index);
  const current = JSON.parse(comment.body.slice(comment.body.indexOf("```json") + 7, comment.body.lastIndexOf("```")));
  const { signature: _signature, ...unsigned } = current;
  const next = { ...unsigned, ...overrides };
  next.signature = sign(null, Buffer.from(canonicalJson(next)), key.privateKey).toString("base64");
  Object.assign(comment, carrier(next, comment.id));
}

// ---- The constants stay equal to the gate's own ----------------------------------------------------
assert.equal(ATTESTATION_MARKER, gate.ATTESTATION_MARKER, "the chain parses the gate's attestation carriers");
assert.equal(ENFORCEMENT_CONTEXT, gate.ENFORCEMENT_CONTEXT, "the chain reads the gate's authorization status");
assert.equal(GATE_CHECK_CONTEXT, gate.REQUIRED_CONTEXT, "the chain recomputes the gate's PASS for its check context");

// ---- verifyAttestationRecord: record-only verification, verifyAttestation unchanged -------------
{
  const state = {
    repositoryId: REPO_ID,
    pr: 7,
    headSha: hex("h7"),
    baseSha: hex("b7"),
    stateEpoch: { event_id: 1, event_created_at: "2026-09-27T10:00:00Z" },
    labelsSha256: gate.relevantLabelsDigest(["ready-for-gate"]).sha256,
    risk: classifyRisk([file("README.md", "readme")]),
    ci: [{ name: "Smoke Tests", head_sha: hex("h7"), conclusion: "success", completed_at: "2026-09-27T10:01:00Z" }],
    reviewedAt: "2026-09-27T10:02:00Z",
  };
  const record = signedRecord(PRIMARY, state);
  assert.deepEqual(verifyAttestationRecord(record, PUBLIC_KEYS), { ok: true, reasonCode: "VALID_ATTESTATION_RECORD", record });
  assert.equal(verifyAttestationRecord({ ...record, clinical_analysis: "changed" }, PUBLIC_KEYS).reasonCode, "INVALID_SIGNATURE");
  assert.equal(verifyAttestationRecord(record, {}).reasonCode, "JUDGE_IDENTITY_MISMATCH");
  assert.equal(verifyAttestationRecord({ ...record, schema: "other" }, PUBLIC_KEYS).reasonCode, "MALFORMED_ATTESTATION");
  assert.equal(verifyAttestationRecord({ ...record, ci_sha256: hex64("x") }, PUBLIC_KEYS).reasonCode, "MALFORMED_ATTESTATION");
  const exact = {
    repositoryId: REPO_ID,
    pr: 7,
    headSha: state.headSha,
    baseSha: state.baseSha,
    baseRef: "develop",
    stateEpoch: state.stateEpoch,
    labelsSha256: state.labelsSha256,
    risk: state.risk,
    ci: state.ci,
    ciSha256: digest(state.ci),
  };
  assert.equal(verifyAttestation(record, PUBLIC_KEYS, exact).reasonCode, "VALID_ATTESTATION", "live verification is unchanged");
  assert.equal(
    verifyAttestation(record, PUBLIC_KEYS, { ...exact, stateEpoch: { event_id: 2, event_created_at: "2026-09-28T00:00:00Z" } }).reasonCode,
    "ATTESTATION_STATE_MISMATCH",
    "a merged PR's moved epoch fails live verification, which is why the chain verifies records only",
  );
  assert.equal(verifyAttestationRecord(record, PUBLIC_KEYS).ok, true, "the same record still verifies as a record");
}

// ---- Pure helpers ----------------------------------------------------------------------------------
{
  const optional = ["release-remediation", "release-urgent", "promotion-full-review"];
  for (let mask = 0; mask < 8; mask += 1) {
    const chosen = optional.filter((_, index) => mask & (2 ** index));
    const decoded = decodeAttestedLabels(gate.relevantLabelsDigest(["ready-for-gate", ...chosen, "promotion", "unrelated"]).sha256);
    assert.ok(decoded, `labels ${chosen.join(",") || "(none)"} decode`);
    assert.equal(decoded.remediation, chosen.includes("release-remediation"));
    assert.equal(decoded.urgent, chosen.includes("release-urgent"));
    assert.equal(decoded.fullReview, chosen.includes("promotion-full-review"));
  }
  assert.equal(decodeAttestedLabels(gate.relevantLabelsDigest(["ready-for-gate", "gate-hold"]).sha256), null, "a hold label is not PASS-eligible");
  assert.equal(decodeAttestedLabels(gate.relevantLabelsDigest([]).sha256), null, "ready-for-gate is required");
  assert.equal(decodeAttestedLabels("not a digest"), null);

  assert.equal(riskDomain(["CLINICAL_RUNTIME_CHANGE", "EXPLICIT_HIGH_RISK"]), "clinical");
  assert.equal(riskDomain(["RELEASE_CONTROL_CHANGE", "EXPLICIT_HIGH_RISK"]), "release-control");
  assert.equal(riskDomain(["EXPLICIT_HIGH_RISK"]), "neutral");
  assert.equal(riskDomain(["NO_HIGH_RISK_CHANGE"]), "neutral");
  assert.deepEqual(riskDomains(["RELEASE_CONTROL_CHANGE", "CLINICAL_EVIDENCE_CHANGE"]), ["clinical", "release-control"]);
  assert.deepEqual(riskDomains(["EXPLICIT_HIGH_RISK"]), []);
  assert.deepEqual(riskDomains(null), []);

  const promotionPr = {
    baseRef: "main",
    headRef: "release/promote-484c9ee59ce2-6d7f8d95a462",
    headRepoFullName: REPO,
    repositoryFullName: REPO,
  };
  assert.equal(isPromotionPr(promotionPr), true);
  assert.equal(isPromotionPr({ ...promotionPr, baseRef: "develop" }), false, "only PRs to main promote");
  assert.equal(isPromotionPr({ ...promotionPr, headRef: "hotfix/live-outage" }), false, "hotfixes to main are not promotions");
  assert.equal(isPromotionPr({ ...promotionPr, headRepoFullName: "someone/Radulator" }), false, "fork heads are never promotions");
  assert.equal(isPromotionPr({ ...promotionPr, headRepoFullName: null }), false, "a deleted head repository is not a promotion");
}

// ---- The happy path: a verified promotion with main drift ------------------------------------------
const baseline = world();
{
  const { chain, api } = await run(baseline);
  assert.equal(chain.schema, PROMOTION_CHAIN_SCHEMA);
  assert.equal(chain.ok, true, chain.summary);
  assert.equal(chain.reasonCode, "CHAIN_VERIFIED");
  assert.equal(chain.M, baseline.M);
  assert.equal(chain.D, baseline.D, "D is the promotion head's second parent");
  assert.equal(chain.S0, baseline.S0);
  assert.equal(chain.P, baseline.P);
  assert.deepEqual(chain.entries.map((entry) => entry.pr), [101, 102]);
  assert.deepEqual(chain.entries.map((entry) => entry.remediation), [false, true]);
  assert.deepEqual(chain.entries.map((entry) => entry.domain), ["clinical", "clinical"]);
  assert.deepEqual(chain.entries[0].roles.map((role) => role.role), ["primary", "verification"]);
  assert.deepEqual(chain.entries[0].attestationCommentIds, [1010, 1011]);
  assert.equal(chain.entries[0].gateAuthorizationStatusId, 1012, "the latest pre-merge authorization, not the post-merge failure");
  assert.equal(chain.entries[0].base, baseline.S0);
  assert.equal(chain.entries[1].base, baseline.heads[101].squash);
  assert.deepEqual(chain.counts, {
    commits: 2,
    prs: 2,
    nonRemediation: 1,
    remediation: 1,
    urgent: 0,
    highRiskClinical: 1,
    domains: { clinical: 2, "release-control": 0, neutral: 0 },
  });
  assert.equal(chain.domain, "clinical");
  assert.deepEqual(chain.overlappingFiles, ["src/components/calculators/NIRADS.jsx"]);
  assert.deepEqual(
    chain.integrationMergedPaths,
    ["docs/verification/calculator-inventory.json"],
    "a path main changed to a different blob is a three-way merge for full review; a converged path is not",
  );
  assert.equal(chain.firstMergedAt, baseline.responses[`${ROOT}/pulls/101`].merged_at);
  const { digest: recorded, ...unsigned } = chain;
  assert.equal(recorded, digest(unsigned), "the digest covers the whole result");
  const again = await run(baseline);
  assert.equal(again.chain.digest, chain.digest, "the digest is stable for the same history");
  assert.ok(api.calls.every((path) => path.startsWith(ROOT)), "the loader reads only this repository");
  assert.ok(api.calls.every((path) => !/\/(merge|update-branch|labels)\b/.test(path)), "the loader only reads");

  const summary = summarizePromotionChain(chain);
  assert.equal(summary.ok, true);
  assert.equal(summary.digest, chain.digest);
  assert.deepEqual(summary.prs.map((entry) => entry.pr), [101, 102]);
  assert.deepEqual(summary.integrationMergedPaths, { count: 1, items: ["docs/verification/calculator-inventory.json"] });
  assert.equal(summarizePromotionChain(null).reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");

  // Verification judge on #317 (373d003): batch review is off in A1, so every promotion is a full review.
  assert.equal(PROMOTION_BATCH_REVIEW, "off");
  assert.equal(promotionReviewMode(chain, ["ready-for-gate", "promotion"]), "full", "batch review is off by default");
  assert.deepEqual(promotionReviewBinding(chain, ["ready-for-gate"]), { mode: "full", promotion_chain_sha256: chain.digest });
  assert.equal(promotionReviewMode(chain, [], { batchReview: "unexpected" }), "full", "only \"on\" enables batch review");
  // With batch review on (A2), a verified chain without the escape label is a batch review.
  const on = { batchReview: "on" };
  assert.equal(promotionReviewMode(chain, ["ready-for-gate", "promotion"], on), "batch");
  assert.equal(promotionReviewMode(chain, ["ready-for-gate", "promotion-full-review"], on), "full", "the escape label forces a full review");
  assert.equal(promotionReviewMode({ ...chain, ok: false }, [], on), "full");
  assert.equal(promotionReviewMode(null, [], on), "full", "a missing chain is a full review");

  // Codex on #317: the binding a promotion attestation signs is the review mode plus the chain it came from.
  assert.deepEqual(promotionReviewBinding(chain, ["ready-for-gate"], on), { mode: "batch", promotion_chain_sha256: chain.digest });
  assert.deepEqual(promotionReviewBinding(chain, ["promotion-full-review"], on), { mode: "full", promotion_chain_sha256: chain.digest });
  assert.deepEqual(promotionReviewBinding({ ...chain, ok: false }, [], on), { mode: "full", promotion_chain_sha256: chain.digest });
  assert.deepEqual(promotionReviewBinding(null, [], on), { mode: "full", promotion_chain_sha256: null });
  assert.deepEqual(promotionReviewBinding({ ...chain, digest: "not-a-digest" }, [], on), { mode: "full", promotion_chain_sha256: null },
    "batch review needs a chain digest to bind");
  const promotionPr = {
    baseRef: "main",
    headRef: "release/promote-484c9ee59ce2-6d7f8d95a462",
    headRepoFullName: REPO,
    repositoryFullName: REPO,
    labels: ["ready-for-gate"],
  };
  assert.deepEqual(promotionExactStateReview(promotionPr, chain), { review: { mode: "full", promotion_chain_sha256: chain.digest } });
  assert.deepEqual(promotionExactStateReview(promotionPr, chain, on), { review: { mode: "batch", promotion_chain_sha256: chain.digest } });
  assert.deepEqual(promotionExactStateReview({ ...promotionPr, baseRef: "develop" }, chain), {}, "other PRs carry no binding");
}

// Range mode (the controller and promoter): no promotion head, no content step.
{
  const fixture = world({ promotion: false });
  const { chain } = await run(fixture, { promotion: false });
  assert.equal(chain.ok, true, chain.summary);
  assert.equal(chain.P, null);
  assert.deepEqual(chain.integrationMergedPaths, []);
}

// The loader is memoized per (M, D, P) and never re-reads within a process.
{
  clearPromotionChainCache();
  const api = fakeApi(baseline.responses);
  const options = { repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P };
  const first = await loadPromotionChainFacts(api, options);
  const count = api.calls.length;
  const second = await loadPromotionChainFacts(api, options);
  assert.equal(second, first, "the same facts object is returned");
  assert.equal(api.calls.length, count, "no second round of requests");
  const chainA = await loadPromotionChain({ api, repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P, publicKeys: PUBLIC_KEYS });
  const chainB = await loadPromotionChain({ api, repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P, publicKeys: PUBLIC_KEYS });
  assert.equal(chainA, chainB);
  assert.equal(api.calls.length, count);
  await assert.rejects(loadPromotionChainFacts(api, { repository: REPO, mainSha: "bad" }), /malformed/);
  await assert.rejects(loadPromotionChainFacts({}, options), /incomplete/);
}

// Evidence that cannot be loaded is a not-ok chain, memoized so repeated loads agree.
{
  clearPromotionChainCache();
  const api = fakeApi({});
  const first = await loadPromotionChain({ api, repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P, publicKeys: PUBLIC_KEYS });
  assert.equal(first.ok, false);
  assert.equal(first.reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
  assert.match(first.summary, /404/);
  const calls = api.calls.length;
  const second = await loadPromotionChain({ api, repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P, publicKeys: PUBLIC_KEYS });
  assert.equal(second.digest, first.digest);
  assert.equal(api.calls.length, calls, "a failed load is not retried within the process");
  const unavailable = unavailablePromotionChain({ repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P, error: new Error("boom") });
  assert.equal(unavailable.reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
  const { digest: unavailableDigest, ...unavailableRest } = unavailable;
  assert.equal(unavailableDigest, digest(unavailableRest));
}

// ---- Step 1 and 3: the range -------------------------------------------------------------------------
await expectReason("NOTHING_TO_RELEASE", {
  promotion: false,
  fixture: world({ promotion: false }),
  mutate(responses, fixture) {
    Object.assign(responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`], {
      ahead_by: 0, total_commits: 0, commits: [], status: "behind", merge_base_commit: { sha: fixture.D },
    });
  },
}, "develop already released");
await expectReason("CHAIN_TOO_LARGE", {
  mutate(responses, fixture) {
    const range = responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`];
    range.ahead_by = range.total_commits = BATCH_POLICY.maxChainCommits + 1;
  },
}, "a range beyond the loader bound");
await expectReason("CHAIN_TOO_LARGE", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`].commits.pop();
  },
}, "a comparison that lists fewer commits than ahead_by");
await expectReason("CHAIN_EVIDENCE_UNAVAILABLE", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`].merge_base_commit.sha = "not-a-sha";
  },
}, "a malformed merge base");

await expectReason("CHAIN_NOT_LINEAR", {
  mutate(responses, fixture) {
    const range = responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`];
    range.commits = range.commits.slice(0, 1);
    range.ahead_by = range.total_commits = 1;
  },
}, "a verified chain that stops short of the develop head");

// ---- Step 2a-e: each commit -------------------------------------------------------------------------
await expectReason("CHAIN_ALIGNMENT_UNVERIFIED", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`].commits[1].parents.push({ sha: hex("main-back-merge") });
  },
}, "a merge commit inside develop");
await expectReason("CHAIN_NOT_LINEAR", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`].commits[0].parents = [{ sha: hex("elsewhere") }];
  },
}, "a first commit that does not start at the merge base");
await expectReason("CHAIN_NOT_LINEAR", {
  mutate(responses, fixture) {
    const range = responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`];
    range.commits.reverse();
  },
}, "commits listed out of parent order");
for (const [label, mutateCommit] of [
  ["an unsigned squash", (commit) => { commit.commit.verification.verified = false; }],
  ["a squash committed by a person", (commit) => { commit.committer.login = "someone"; }],
  ["a manual merge title", (commit) => { commit.commit.message = "Merge pull request #101 from feature"; }],
  ["a title with a suffix", (commit) => { commit.commit.message = "PR #101: exact-head clinical gate passed (manual)"; }],
]) {
  await expectReason("CHAIN_COMMIT_NOT_CONTROLLER_MERGE", {
    mutate(responses, fixture) {
      mutateCommit(responses[`${ROOT}/compare/${fixture.M}...${fixture.D}`].commits[0]);
    },
  }, label);
}
// Codex on #317: a person who squash-merges with the controller's title gets the same title, web-flow committer and
// GitHub signature, so only GitHub's own merged_by record tells the controller's merge apart.
for (const [label, mergedBy] of [
  ["a maintainer's squash merge with the controller's title", { login: "momomojo", id: 12345, type: "User" }],
  ["a merger with the bot's login but another account id", { login: "github-actions[bot]", id: 5, type: "Bot" }],
  ["a merge with no recorded merger", null],
]) {
  const chain = await expectReason("CHAIN_COMMIT_NOT_CONTROLLER_MERGE", {
    mutate(responses) {
      responses[`${ROOT}/pulls/102`].merged_by = mergedBy;
    },
  }, label);
  assert.equal(chain.failure.pr, 102, `${label}: the failure names the PR`);
  assert.match(chain.summary, /not the trusted controller/);
}
for (const [label, mutatePr] of [
  ["an unmerged PR", (pr) => { pr.merged = false; }],
  ["a PR merged into main", (pr) => { pr.base.ref = "main"; }],
  ["a different merge commit", (pr) => { pr.merge_commit_sha = hex("other-merge"); }],
  ["a stale PR base", (pr) => { pr.base.sha = hex("stale-base"); }],
  ["another repository", (pr) => { pr.base.repo.full_name = "someone/Radulator"; }],
  ["a missing merge time", (pr) => { pr.merged_at = null; }],
]) {
  await expectReason("CHAIN_PR_MISMATCH", {
    mutate(responses) {
      mutatePr(responses[`${ROOT}/pulls/102`]);
    },
  }, label);
}
await expectReason("CHAIN_TREE_MISMATCH", {
  mutate(responses, fixture) {
    responses[`${ROOT}/git/commits/${fixture.heads[101].head}`].tree.sha = hex("different-tree");
  },
}, "a squash whose tree is not the attested head tree");
await expectReason("CHAIN_TREE_MISMATCH", {
  mutate(responses, fixture) {
    responses[`${ROOT}/git/commits/${fixture.heads[101].head}`].sha = hex("another-commit-with-the-same-tree");
  },
}, "a head-commit readback for another commit");
for (const [label, change] of [
  ["a head behind its base", { status: "diverged", behind_by: 1 }],
  ["an inconsistent comparison that is ahead yet behind", { status: "ahead", behind_by: 1 }],
  ["a head compared from another base", { merge_base_commit: { sha: hex("older-base") } }],
]) {
  await expectReason("CHAIN_HEAD_NOT_UP_TO_DATE", {
    mutate(responses, fixture) {
      Object.assign(responses[`${ROOT}/compare/${fixture.S0}...${fixture.heads[101].head}`], change);
    },
  }, label);
}

// ---- Step 2g: attestations ------------------------------------------------------------------------
for (const [label, mutate] of [
  ["no carriers", (responses) => { responses[`${ROOT}/issues/101/comments`] = []; }],
  ["a tampered verification PASS", (responses) => {
    const comment = responses[`${ROOT}/issues/101/comments`].find((item) => item.id === 1011);
    comment.body = comment.body.replace("Exact diff and primary sources support release.", "Edited after signing.");
  }],
  ["a verification PASS from an unconfigured key", (responses) => {
    resignComment(responses, 101, 1, VERIFICATION, { judge: { key_id: "retired-key", role: "verification", profile: "default", model: "m", provider: "p" } });
  }],
  ["a verification PASS dated after the merge", (responses) => {
    resignComment(responses, 101, 1, VERIFICATION, { reviewed_at: "2026-09-27T10:05:30Z" });
  }],
  ["a verification PASS older than the CI evidence", (responses) => {
    resignComment(responses, 101, 1, VERIFICATION, { reviewed_at: "2026-09-27T10:00:30Z" });
  }],
  ["a required-role NEEDS_FIX in the same state", (responses) => {
    const comments = responses[`${ROOT}/issues/101/comments`];
    const current = comments.find((item) => item.id === 1011);
    const record = JSON.parse(current.body.slice(current.body.indexOf("```json") + 7, current.body.lastIndexOf("```")));
    const { signature: _signature, ...unsigned } = record;
    const needsFix = { ...unsigned, verdict: "NEEDS_FIX", clinical_analysis: "The threshold is unsourced.", reviewed_at: "2026-09-27T10:03:30Z" };
    needsFix.signature = sign(null, Buffer.from(canonicalJson(needsFix)), VERIFICATION.privateKey).toString("base64");
    comments.push(carrier(needsFix, 1015));
  }],
  ["high risk approved by one profile twice", (responses) => {
    resignComment(responses, 101, 1, SAME_PROFILE_VERIFICATION, {
      judge: { key_id: SAME_PROFILE_VERIFICATION.keyId, role: "verification", profile: "radulator", model: "m", provider: "p" },
    });
  }],
  ["a PASS bound to another base", (responses) => {
    resignComment(responses, 101, 1, VERIFICATION, { base_sha: hex("other-base") });
  }],
]) {
  await expectReason("CHAIN_ATTESTATION_MISSING", { mutate }, label);
}
{
  // A second, later valid quorum for another exact state after a label change (the timeline records it) is fine,
  // and the verified entry reports the state current at the gate PASS.
  const { chain } = await run(baseline, {
    mutate(responses) {
      responses[`${ROOT}/issues/101/timeline`].push({ id: 999, event: "labeled", created_at: "2026-09-27T10:02:30Z", label: { name: "ready-for-gate" } });
      const comments = responses[`${ROOT}/issues/101/comments`];
      for (const [index, key, at] of [[0, PRIMARY, "2026-09-27T10:03:10Z"], [1, VERIFICATION, "2026-09-27T10:03:20Z"]]) {
        const current = comments.find((item) => item.id === 1010 + index);
        const record = JSON.parse(current.body.slice(current.body.indexOf("```json") + 7, current.body.lastIndexOf("```")));
        const { signature: _signature, ...unsigned } = record;
        const next = { ...unsigned, state_epoch: { event_id: 999, event_created_at: "2026-09-27T10:02:30Z" }, reviewed_at: at };
        next.signature = sign(null, Buffer.from(canonicalJson(next)), key.privateKey).toString("base64");
        comments.push(carrier(next, 1020 + index));
      }
    },
  });
  assert.equal(chain.ok, true, chain.summary);
  assert.deepEqual(chain.entries[0].attestationCommentIds, [1020, 1021]);
}

// ---- Step 2h: CI -------------------------------------------------------------------------------------
for (const [label, mutateCi] of [
  ["CI from another head", (ci) => { ci[0].head_sha = hex("other-head"); }],
  ["a failed attested check", (ci) => { ci[1].conclusion = "failure"; }],
  ["high risk without Full Test Suite", (ci) => { ci.pop(); }],
]) {
  await expectReason("CHAIN_CI_NOT_EXACT", {
    mutate(responses, fixture) {
      const comments = responses[`${ROOT}/issues/101/comments`];
      for (const [index, key] of [[0, PRIMARY], [1, VERIFICATION]]) {
        const current = comments.find((item) => item.id === 1010 + index);
        const record = JSON.parse(current.body.slice(current.body.indexOf("```json") + 7, current.body.lastIndexOf("```")));
        const { signature: _signature, ...unsigned } = record;
        const ci = structuredClone(unsigned.ci);
        mutateCi(ci, fixture);
        const next = { ...unsigned, ci, ci_sha256: digest(ci) };
        next.signature = sign(null, Buffer.from(canonicalJson(next)), key.privateKey).toString("base64");
        Object.assign(current, carrier(next, current.id));
      }
    },
  }, label);
}

// ---- Step 2j: risk -----------------------------------------------------------------------------------
{
  // The attestation recorded standard risk for a non-semantic clinical-document edit; with patches
  // withheld the chain classifies the landed diff conservatively as high and fails closed.
  const docsOnly = world({
    entries: [entrySpec(201, {
      files: [file("docs/calculators/neuroradiology/nirads.md", "doc-201", { patch: "@@ -1 +1 @@\n-Overview\n+Overview." })],
    })],
    developFiles: [file("docs/calculators/neuroradiology/nirads.md", "doc-201")],
    mainDriftFiles: [],
    promotionFiles: [file("docs/calculators/neuroradiology/nirads.md", "doc-201")],
  });
  await expectReason("CHAIN_RISK_UNDERSTATED", { fixture: docsOnly }, "a standard-risk attestation for a clinical path");
  const tooLarge = await expectReason("CHAIN_TOO_LARGE", {
    mutate(responses, fixture) {
      const compare = responses[`${ROOT}/compare/${fixture.S0}...${fixture.heads[101].head}`];
      compare.files = Array.from({ length: BATCH_POLICY.maxCompareFiles }, (_, index) => withoutPatch([file(`docs/notes/${index}.md`, `n-${index}`)])[0]);
    },
  }, "a PR diff at the comparison file cap");
  assert.equal(tooLarge.failure.pr, 101);
}

// ---- Step 2k: labels ---------------------------------------------------------------------------------
await expectReason("CHAIN_LABELS_UNDECODABLE", {
  mutate(responses) {
    const labelsSha256 = gate.relevantLabelsDigest(["ready-for-gate", "do-not-merge"]).sha256;
    resignComment(responses, 101, 0, PRIMARY, { labels_sha256: labelsSha256 });
    resignComment(responses, 101, 1, VERIFICATION, { labels_sha256: labelsSha256 });
  },
}, "an attested label set that could never pass the gate");

// ---- Step 2f and 2i: gate authorization ---------------------------------------------------------------------
// A valid PASS at 10:04 is followed by a failure at 10:06, after the 10:05 merge.
// Unknown times must not disappear when taking a snapshot as of the merge.
const invalidAuthorizationTimes = [
  ["winning PASS with an invalid timestamp", rows => { rows.find(row => row.state === "success").created_at = "unknown"; }],
  ["winning PASS with a non-UTC suffix", rows => {
    rows.find(row => row.state === "success").created_at = "2026-09-27T10:04:00+00:00";
  }],
  ["newer competing failure with unknown time", rows => {
    const failure = rows.find(row => row.state === "failure");
    failure.context = ENFORCEMENT_CONTEXT.toLowerCase();
    delete failure.created_at;
  }],
  ["impossible calendar date on a newer failure", rows => {
    rows.find(row => row.state === "failure").created_at = "2026-09-31T10:06:00Z";
  }],
  ["older pending row dated after the merge", rows => {
    rows.find(row => row.state === "pending").created_at = "2026-09-27T10:05:30Z";
  }],
];
for (const [label, mutateStatuses] of [
  ...invalidAuthorizationTimes,
  ["no authorization status", (statuses) => statuses.splice(0)],
  ["a newer case variant of the authorization context", (statuses) => statuses.push({
    ...statuses.find(row => row.state === "success"), id: 1013, context: ENFORCEMENT_CONTEXT.toLowerCase(),
  })],
  ["a revoked authorization before the merge", (statuses) => statuses.push({
    id: 1013,
    state: "failure",
    context: ENFORCEMENT_CONTEXT,
    description: `POST_PUBLISH_STATE_CHANGE ${hex64("revoked")}`,
    created_at: "2026-09-27T10:04:30Z",
    creator: { id: 41898282, login: "github-actions[bot]" },
  })],
  ["a PASS status from another account", (statuses) => {
    statuses.find((status) => status.state === "success").creator = { id: 5, login: "someone" };
  }],
  ["a PASS status whose creator id is not GitHub Actions", (statuses) => {
    statuses.find((status) => status.state === "success").creator = { id: 5, login: "github-actions[bot]" };
  }],
  ["a success status without a PASS fingerprint", (statuses) => {
    statuses.find((status) => status.state === "success").description = "PASS";
  }],
  ["a PASS status set only after the merge", (statuses) => {
    statuses.find((status) => status.state === "success").created_at = "2026-09-27T10:05:30Z";
  }],
]) {
  await expectReason("CHAIN_GATE_AUTHORIZATION_MISSING", {
    mutate(responses, fixture) {
      mutateStatuses(responses[`${ROOT}/commits/${fixture.heads[101].head}/statuses`]);
    },
  }, label);
}
// Primary judge on #317 (82a3b65): the PASS must be the gate's fingerprint for an attested state. The fingerprint does
// not cover labels, so when the states it matches disagree on the release flags the chain fails closed.
assert.equal(
  baseline.responses[`${ROOT}/commits/${baseline.heads[101].head}/statuses`].find((status) => status.state === "success").description,
  `PASS ${gatePassFingerprint({
    headSha: baseline.heads[101].head,
    baseSha: baseline.S0,
    risk: attestedRecord(baseline.responses, 101, 0).risk,
  })}`,
  "the fixture publishes the gate's real PASS fingerprint",
);
for (const [label, fingerprint] of [
  ["a PASS fingerprint that belongs to no attested state", () => hex64("another-state")],
  ["the PASS of another risk classification of the same head", (responses, fixture) => gatePassFingerprint({
    headSha: fixture.heads[101].head,
    baseSha: fixture.S0,
    risk: { ...attestedRecord(responses, 101, 0).risk, tier: "standard" },
  })],
]) {
  const chain = await expectReason("CHAIN_GATE_AUTHORIZATION_MISSING", {
    mutate(responses, fixture) {
      const pass = responses[`${ROOT}/commits/${fixture.heads[101].head}/statuses`].find((status) => status.state === "success");
      pass.description = `PASS ${fingerprint(responses, fixture)}`;
    },
  }, label);
  assert.match(chain.summary, /matches no attested state/);
}
{
  // #101's fixture: epoch 10:00, quorum 10:02/10:03, gate PASS 10:04, merge 10:05. A second state signs a second
  // quorum (same head, risk and CI) with other labels; its epoch and review times decide which state the PASS is for.
  const otherState = (labels, { epochAt, eventId = 999, reviewedAt, replace = false, relabel = null }) => (responses) => {
    if (relabel) responses[`${ROOT}/issues/101/timeline`].push({ id: eventId, event: "labeled", created_at: epochAt, label: { name: relabel } });
    const comments = responses[`${ROOT}/issues/101/comments`];
    for (const [index, key, at] of [[0, PRIMARY, reviewedAt[0]], [1, VERIFICATION, reviewedAt[1]]]) {
      const { signature: _signature, ...unsigned } = attestedRecord(responses, 101, index);
      const next = {
        ...unsigned,
        labels_sha256: gate.relevantLabelsDigest(labels).sha256,
        state_epoch: { event_id: eventId, event_created_at: epochAt },
        reviewed_at: at,
      };
      next.signature = sign(null, Buffer.from(canonicalJson(next)), key.privateKey).toString("base64");
      if (replace) Object.assign(comments.find((item) => item.id === 1010 + index), carrier(next, 1010 + index));
      else comments.push(carrier(next, 1020 + index));
    }
  };
  const remediation = ["ready-for-gate", "release-remediation"];
  // The label changed before the PASS (as on real #245): the PASS is for the newer, remediation state.
  const relabel = { relabel: "release-remediation" };
  const { chain: relabelled } = await run(baseline, {
    mutate: otherState(remediation, { ...relabel, epochAt: "2026-09-27T10:02:30Z", reviewedAt: ["2026-09-27T10:03:10Z", "2026-09-27T10:03:20Z"] }),
  });
  assert.equal(relabelled.ok, true, relabelled.summary);
  assert.deepEqual(relabelled.entries[0].attestationCommentIds, [1020, 1021]);
  assert.equal(relabelled.entries[0].remediation, true, "the state current at the PASS sets the release flags");
  // The judge's vector: a remediation state signed after the PASS (but before the merge) is not what the PASS
  // authorized, although its records are the newest. The chain keeps the PASS's state (the old code took the newest).
  const { chain: afterPass } = await run(baseline, {
    mutate: otherState(remediation, { ...relabel, epochAt: "2026-09-27T10:04:30Z", reviewedAt: ["2026-09-27T10:04:40Z", "2026-09-27T10:04:50Z"] }),
  });
  assert.equal(afterPass.ok, true, afterPass.summary);
  assert.deepEqual(afterPass.entries[0].attestationCommentIds, [1010, 1011], "the state the PASS authorized is used");
  assert.equal(afterPass.entries[0].remediation, false, "a later remediation label cannot change the accounting");
  // Two states with one epoch but different release labels: the PASS cannot tell them apart.
  const ambiguous = await expectReason("CHAIN_GATE_STATE_AMBIGUOUS", {
    mutate: otherState(remediation, {
      epochAt: "2026-09-27T10:00:00Z",
      eventId: 707,
      reviewedAt: ["2026-09-27T10:03:10Z", "2026-09-27T10:03:20Z"],
    }),
  }, "one epoch attested with two release-label sets");
  assert.equal(ambiguous.failure.pr, 101);
  await expectReason("CHAIN_GATE_STATE_AMBIGUOUS", {
    mutate: otherState(["ready-for-gate", "release-urgent"], {
      epochAt: "2026-09-27T10:00:00Z",
      eventId: 707,
      reviewedAt: ["2026-09-27T10:03:10Z", "2026-09-27T10:03:20Z"],
    }),
  }, "one epoch attested with and without release-urgent");
  // Same epoch, same release flags: not ambiguous.
  const { chain: sameFlags } = await run(baseline, {
    mutate: otherState(["ready-for-gate", "promotion-full-review"], {
      epochAt: "2026-09-27T10:00:00Z",
      eventId: 707,
      reviewedAt: ["2026-09-27T10:03:10Z", "2026-09-27T10:03:20Z"],
    }),
  });
  assert.equal(sameFlags.ok, true, sameFlags.summary);
  // Every attested state is newer than the PASS: nothing the PASS could have authorized.
  const tooLate = await expectReason("CHAIN_ATTESTATION_MISSING", {
    mutate: otherState(["ready-for-gate"], {
      epochAt: "2026-09-27T10:04:20Z",
      reviewedAt: ["2026-09-27T10:04:30Z", "2026-09-27T10:04:40Z"],
      replace: true,
    }),
  }, "attested states that all postdate the gate PASS");
  assert.match(tooLate.summary, /existed before its gate PASS/);

  // Primary judge on #317 (896fbce): the quorum must have existed, unedited, when the gate published its PASS.
  // (1) The only quorum, for the PASS's own pre-PASS epoch, was reviewed and posted after the PASS.
  await expectReason("CHAIN_ATTESTATION_MISSING", {
    mutate: otherState(["ready-for-gate"], {
      epochAt: "2026-09-27T10:00:00Z",
      eventId: 707,
      reviewedAt: ["2026-09-27T10:04:20Z", "2026-09-27T10:04:30Z"],
      replace: true,
    }),
  }, "a pre-PASS epoch whose only quorum was reviewed after the PASS");
  // (1b) A record signed with a backdated reviewed_at, in a comment posted after the PASS.
  await expectReason("CHAIN_ATTESTATION_MISSING", {
    mutate(responses) {
      const comment = responses[`${ROOT}/issues/101/comments`].find((item) => item.id === 1011);
      comment.created_at = "2026-09-27T10:04:30Z";
      comment.updated_at = "2026-09-27T10:04:30Z";
    },
  }, "a backdated verification PASS posted after the gate PASS");
  // (2) A comment that existed before the PASS, edited after it to carry a newly signed record.
  await expectReason("CHAIN_ATTESTATION_MISSING", {
    mutate(responses) {
      resignComment(responses, 101, 1, VERIFICATION, { clinical_analysis: "Re-signed after the gate PASS." });
      const comment = responses[`${ROOT}/issues/101/comments`].find((item) => item.id === 1011);
      comment.created_at = "2026-09-27T10:03:00Z";
      comment.updated_at = "2026-09-27T10:04:30Z";
    },
  }, "a pre-PASS comment edited after the PASS to carry a new signed record");
  // (3) Carrier times that are missing or malformed never count.
  for (const [label, change] of [
    ["a carrier without created_at", (comment) => { delete comment.created_at; }],
    ["a carrier without updated_at", (comment) => { comment.updated_at = null; }],
    ["a carrier with a malformed updated_at", (comment) => { comment.updated_at = "not a date"; }],
  ]) {
    await expectReason("CHAIN_ATTESTATION_MISSING", {
      mutate(responses) {
        change(responses[`${ROOT}/issues/101/comments`].find((item) => item.id === 1011));
      },
    }, label);
  }
  // A carrier posted before the PASS and edited only before it still counts.
  const { chain: editedEarly } = await run(baseline, {
    mutate(responses) {
      responses[`${ROOT}/issues/101/comments`].find((item) => item.id === 1011).updated_at = "2026-09-27T10:03:50Z";
    },
  });
  assert.equal(editedEarly.ok, true, editedEarly.summary);

  // Verification judge on #317 (1cdbbc1): the quorum of the state current at the PASS (relabelled before it, as the
  // timeline shows) is deleted, while an older state's quorum survives. The chain fails instead of falling back to the
  // older state's release flags.
  const deleted = await expectReason("CHAIN_ATTESTATION_MISSING", {
    mutate(responses) {
      otherState(remediation, { ...relabel, epochAt: "2026-09-27T10:02:30Z", reviewedAt: ["2026-09-27T10:03:10Z", "2026-09-27T10:03:20Z"] })(responses);
      responses[`${ROOT}/issues/101/comments`] = responses[`${ROOT}/issues/101/comments`].filter((item) => item.id !== 1020 && item.id !== 1021);
    },
  }, "the authorized state's quorum deleted while an older quorum survives");
  assert.match(deleted.summary, /no surviving quorum for the state it had at its gate PASS \(epoch 999\)/);
  // The timeline must be readable and well formed; irrelevant events are ignored.
  await expectReason("CHAIN_EVIDENCE_UNAVAILABLE", {
    mutate(responses) {
      responses[`${ROOT}/issues/101/timeline`].push({ id: 990, event: "unlabeled", created_at: "not a date", label: { name: "gate-hold" } });
    },
  }, "a relevant timeline event with a malformed time");
  await expectReason("CHAIN_EVIDENCE_UNAVAILABLE", {
    mutate(responses) {
      delete responses[`${ROOT}/issues/101/timeline`];
    },
  }, "an unreadable timeline");
  const { chain: noise } = await run(baseline, {
    mutate(responses) {
      responses[`${ROOT}/issues/101/timeline`].push({ id: 995, event: "commented", created_at: "not a date" });
    },
  });
  assert.equal(noise.ok, true, `an irrelevant malformed event is ignored: ${noise.summary}`);
}

// ---- A signed develop alignment is ancestry, followed by an ordinary feature promotion ------------
function alignmentController({ risk, start, pr }) {
  const { alignment } = risk;
  const { head: headSha, base: baseSha, main } = alignment;
  const run = 8101;
  const attempt = 2;
  const publication = { pr, check: 8102, status: pr * 10 + 2 };
  const fingerprint = gatePassFingerprint({ headSha, baseSha, risk });
  const binding = alignmentBinding(alignment, fingerprint, publication, String(run), String(attempt));
  const issued = Date.parse(minutes(start, 5)) / 1000 - 14;
  const message = `PR #${pr}: exact-head clinical gate passed\n\n` +
    `Radulator-Alignment-v1: ${run} ${attempt} ${publication.check} ${publication.status} ${issued} ${binding}`;
  const target = `https://github.com/${REPO}/runs/${publication.check}`;
  const checkPath = `${ROOT}/check-runs/${publication.check}`;
  const runPath = `${ROOT}/actions/runs/${run}/attempts/${attempt}`;
  const jobsPath = `${runPath}/jobs`;
  const statusPath = `${ROOT}/commits/${headSha}/statuses`;
  const repo = { id: REPO_ID, full_name: REPO };
  const check = {
    ...gate.checkCompletionPayload({
      headSha, baseSha, risk, fingerprint, eligible: true, reasonCode: "PASS", conclusion: "success",
      judgeRoles: ["primary", "verification"], summary: "high risk: exact CI and primary + verification judge attestation passed.",
    }, pr, REPO),
    id: publication.check, head_sha: headSha, app: { id: 15368, slug: "github-actions" },
    html_url: target, details_url: target, completed_at: minutes(start, 4),
  };
  const workflow = {
    id: run, run_attempt: attempt, repository: repo, head_repository: { ...repo }, workflow_id: 325360961,
    path: ".github/workflows/independent-review-gate.yml", event: "issue_comment", head_branch: "main", head_sha: main,
    status: "completed", conclusion: "success",
    referenced_workflows: [{ path: `${REPO}/.github/workflows/auto-merge.yml@${main}`, ref: "refs/heads/main", sha: main }],
  };
  const job = { run_id: run, run_attempt: attempt, head_sha: main, status: "completed" };
  // The public PASS lands at minute 4 and GitHub records the merge at minute 5.
  const interval = (from, to) => ({ started_at: minutes(start, from), completed_at: minutes(start, to) });
  const step = (number, name, from, to) => ({
    number, name, ...interval(from, to), status: "completed", conclusion: "success",
  });
  const jobs = [
    { ...job, id: 8201, name: "evaluate", ...interval(3.5, 4.25), conclusion: "success",
      steps: [step(1, "Evaluate exact-head risk and judge quorum", 3.75, 4.1)] },
    { ...job, id: 8202, name: "reconcile-merge / merge", ...interval(4.3, 5.5), conclusion: "success",
      steps: [
        step(1, `Verify alignment handoff ${binding}`, 4.5, 4.75),
        step(2, `Re-evaluate and merge exact authorized head ${binding}`, 4.75, 5.25),
      ] },
    { ...job, id: 8203, name: "stage-evaluate", conclusion: "skipped" },
    { ...job, id: 8204, name: "stage-reconcile-merge", conclusion: "skipped" },
  ];
  return {
    message, issued, checkPath, runPath, jobsPath, statusPath,
    attach(responses) {
      responses[statusPath].find(row => row.id === publication.status).target_url = target;
      responses[checkPath] = check;
      responses[runPath] = workflow;
      responses[jobsPath] = { total_count: jobs.length, jobs };
    },
  };
}

function alignmentWorld({ hotfix = false, reverted = false, edits = 0 } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "radulator-promotion-"));
  try {
    const date = "2026-09-27T00:00:00Z";
    const git = (args, input) => execFileSync("git", args, {
      cwd: directory, input, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    }).trim();
    git(["init", "--quiet", "--object-format=sha1"]);
    git(["config", "user.name", "Release fixture"]);
    git(["config", "user.email", "release@example.invalid"]);
    const put = (name) => file(name, name, { status: "added", sha: git(["hash-object", "-w", "--stdin"], name) });
    const tree = (...files) => git(["mktree"], files.map((item) => `100644 blob ${item.sha}\t${item.filename}\n`).join(""));
    const commit = (message, commitTree, ...parents) => git([
      "-c", "commit.gpgsign=false", "commit-tree", commitTree, ...parents.flatMap((sha) => ["-p", sha]), "-m", message,
    ]);
    const deployedFile = put("already-deployed.md");
    const featureFile = put("README.md");
    const hotfixFiles = hotfix ? [put("hotfix.md")] : [];
    const older = commit("Older develop", tree());
    const productionTree = tree(deployedFile);
    const production = commit("Live production", productionTree, older);
    const empty = commit("Alignment topic", productionTree, production);
    const alignment = {
      repository: REPO, pr: 901, base: older, head: empty, main: production, tree: productionTree,
      deploymentRun: 700, deploymentAttempt: 2, deploymentId: 900,
    };
    const headRef = `release/align-develop-${production}`;
    const alignmentSpec = entrySpec(alignment.pr, {
      files: [deployedFile],
      head: empty,
      tree: productionTree,
      risk: { ...classifyRisk([deployedFile]), tier: "high", alignment },
      ciNames: gate.requiredCiForPullRequest({ baseRef: "develop", headRef }, [deployedFile]),
    });
    const controller = alignmentController(alignmentSpec);
    const aligned = commit(controller.message, productionTree, older, empty);
    alignmentSpec.squash = aligned;
    alignmentSpec.message = controller.message;
    const featureTree = tree(deployedFile, featureFile);
    const featureHead = commit("Feature PR head", featureTree, aligned);
    const featureSquash = commit("Feature controller squash", featureTree, aligned);
    const main = hotfix ? commit("Later main hotfix", tree(deployedFile, ...hotfixFiles), production) : production;
    let parent = featureSquash;
    let latestFile = featureFile;
    const fixes = Array.from({ length: edits }, (_, i) => {
      latestFile = { ...featureFile, status: "modified", sha: git(["hash-object", "-w", "--stdin"], `fix-${i}`) };
      const updatedTree = tree(deployedFile, latestFile);
      const spec = entrySpec(1000 + i, {
        start: minutes("2026-09-29T10:00:00Z", (i + 1) * 10),
        labels: ["ready-for-gate", "release-remediation"], files: [latestFile],
        head: commit("Fix PR head", updatedTree, parent),
        squash: commit("Fix controller squash", updatedTree, parent), tree: updatedTree,
      });
      parent = spec.squash;
      return spec;
    });
    const tip = reverted ? commit("Controller squash of revert", productionTree, parent) : parent;
    const promotion = commit("Next promotion", reverted ? git(["rev-parse", main + "^{tree}"]) :
      tree(deployedFile, featureFile, ...hotfixFiles), main, tip);
    const gitParents = (sha) => git(["show", "-s", "--format=%P", sha]).split(" ").map((parent) => ({ sha: parent }));
    const featureSpec = entrySpec(902, {
      start: "2026-09-29T10:00:00Z",
      files: [featureFile],
      head: featureHead,
      squash: featureSquash,
      tree: featureTree,
    });
    const fixture = world({
      mainSha: main,
      mergeBaseSha: older,
      promotionSha: promotion,
      entries: [alignmentSpec, featureSpec, ...fixes, ...(reverted ? [entrySpec(904, {
        start: minutes("2026-09-29T10:20:00Z", edits * 10),
        labels: ["ready-for-gate", "release-remediation"],
        files: [{ ...latestFile, status: "removed", additions: 0, deletions: 1 }],
        head: commit("Revert PR head", productionTree, parent), squash: tip, tree: productionTree,
      })] : [])],
      developFiles: reverted ? [] : [featureFile],
      mainDriftFiles: hotfixFiles,
      promotionFiles: reverted ? [] : [featureFile],
    });
    const { responses } = fixture;
    controller.attach(responses);
    const range = responses[`${ROOT}/compare/${main}...${tip}`];
    const [alignmentCommit] = range.commits;
    alignmentCommit.parents = gitParents(aligned);
    responses[`${ROOT}/git/commits/${aligned}`].parents = gitParents(aligned);
    range.commits.unshift({ sha: empty, parents: gitParents(empty), commit: { tree: { sha: productionTree } } });
    range.ahead_by = range.total_commits = Number(git(["rev-list", "--count", `${main}..${tip}`]));
    range.behind_by = Number(hotfix);
    range.status = hotfix ? "diverged" : "ahead";
    range.merge_base_commit.sha = git(["merge-base", main, tip]);
    responses[`${ROOT}/pulls/${alignment.pr}`].head.ref = headRef;
    responses[`${ROOT}/git/commits/${empty}`].parents = gitParents(empty);
    responses[`${ROOT}/git/commits/${empty}`].message = "Alignment topic";
    responses[`${ROOT}/git/commits/${production}`] = { sha: production, tree: { sha: productionTree } };
    responses[`${ROOT}/compare/${production}...${main}`] = { merge_base_commit: { sha: production }, files: hotfixFiles };
    responses[`${ROOT}/compare/${main}...${aligned}`] = {
      ...range, commits: range.commits.slice(0, 2), ahead_by: 2, total_commits: 2, files: [],
    };
    assert.equal(git(["diff", "--name-only", production, aligned]), "");
    assert.equal(git(["diff", "--name-only", main, promotion]), reverted ? "" : featureFile.filename);
    return { ...fixture, S0: production, alignment, controller, files: [featureFile] };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function alignmentPromotionState(fixture, promotionChain, labels = ["ready-for-gate"], reviewers = [PRIMARY, VERIFICATION]) {
  const pr = {
    repositoryId: REPO_ID,
    repositoryFullName: REPO,
    number: 903,
    state: "open",
    draft: false,
    baseRef: "main",
    baseSha: fixture.M,
    headRef: `release/promote-${fixture.M.slice(0, 12)}-${fixture.D.slice(0, 12)}`,
    headRepoFullName: REPO,
    headSha: fixture.P,
    changedFiles: fixture.files.length,
    labels,
    labelsDigest: gate.relevantLabelsDigest(labels).sha256,
    stateEpoch: { eventId: 9030, eventCreatedAt: "2026-09-30T10:00:00Z" },
  };
  const requiredCi = gate.requiredCiForPullRequest(pr, fixture.files);
  const evidence = requiredCi.map((name) => ({
    name, head_sha: pr.headSha, conclusion: "success", completed_at: "2026-09-30T10:01:00Z",
  }));
  const reviews = reviewers.map((key, index) => carrier(signedRecord(key, {
    repositoryId: REPO_ID, pr: pr.number, baseSha: pr.baseSha, headSha: pr.headSha,
    stateEpoch: { event_id: pr.stateEpoch.eventId, event_created_at: pr.stateEpoch.eventCreatedAt },
    labelsSha256: pr.labelsDigest, risk: classifyRisk(fixture.files, pr), ci: evidence, reviewedAt: "2026-09-30T10:02:00Z",
  }, { base_ref: "main", review: promotionReviewBinding(promotionChain, labels) }), 9031 + index));
  return {
    pr, requiredCi, ci: { ok: true, evidence }, files: fixture.files,
    reviews, publicKeys: PUBLIC_KEYS, promotionChain,
  };
}

function evaluateAlignmentPromotion(...args) {
  return gate.evaluateGate(alignmentPromotionState(...args));
}

const authorizationId = 6001;

function mergeEnvironment(pr, check) {
  return {
    RADULATOR_AUTO_MERGE_ENABLED: "true",
    GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "1",
    PUBLISHED_RECEIPTS: JSON.stringify({
      run: "123", attempt: "1", receipts: [{ pr, check: check.id, status: authorizationId }],
    }),
  };
}

function passingReceipts(pass, check) {
  return {
    listCheckRuns: async () => [check],
    listCommitStatuses: async () => [{ ...gate.authorizationStatusPayload(pass, check), id: authorizationId,
      created_at: "2026-09-30T10:04:00Z", creator: { id: 41898282, login: "github-actions[bot]" } }],
    getBranchRules: async () => [{ type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: gate.ENFORCEMENT_CONTEXT, integration_id: 15368 }],
    } }],
  };
}

// One mutable alignment receipt is required both for admitting the next
// feature and for promoting it. The Git objects never change in these runs.
for (const [hotfix, lostReview, edits = 0] of [
  [false, 901], [true, 901], [false, 902], [true, 904],
  [true, 1015, BATCH_POLICY.maxChainCommits - 1], // first over budget with feature and revert
]) {
  clearPromotionChainCache();
  const reverted = lostReview !== 901;
  const fixture = alignmentWorld({ hotfix, reverted, edits });
  const { M, S0, heads, responses, alignment } = fixture;
  if (edits) {
    assert.equal((await run(fixture)).chain.reasonCode, "CHAIN_TOO_LARGE", "no production policy change");
    clearPromotionChainCache();
  }
  const D = heads[reverted ? 904 : 901].squash;
  const creator = { id: 41898282, login: "github-actions[bot]" };
  const deployed = { id: 50, workflow_id: 10, path: ".github/workflows/deploy.yml", event: "push", run_attempt: 2,
    head_branch: "main", head_sha: M, status: "completed", conclusion: "success" };
  const pages = {
    deployment: { id: 93, environment: "github-pages", creator, task: "deploy", sha: M, ref: "main" },
    status: { creator, environment: "github-pages", state: "success", environment_url: "https://radulator.com/",
      deployment_url: `https://api.github.com/repos/${REPO}/deployments/93`,
      log_url: `https://github.com/${REPO}/actions/runs/50/job/75` },
  };
  const source = fakeApi(responses);
  const api = {
    ...productionLaneApi("momomojo", "Radulator", source.request, source.paged, fetch, PUBLIC_KEYS),
    getRef: async name => ({ object: { sha: name === "main" ? M : D } }),
    getCommit: async sha => { assert.ok([S0, D].includes(sha)); return { sha, tree: { sha: alignment.tree } }; },
    compare: async () => ({ status: hotfix ? "diverged" : "behind", ahead_by: Number(hotfix), behind_by: reverted ? 4 + edits : 2,
      base_commit: { sha: D, commit: { tree: { sha: alignment.tree } } }, total_commits: Number(hotfix),
      commits: hotfix ? [{ sha: M }] : [], merge_base_commit: { sha: S0, commit: { tree: { sha: alignment.tree } } } }),
    getDeployWorkflow: async () => ({ id: 10, path: ".github/workflows/deploy.yml", state: "active" }),
    listDeployRuns: async () => [deployed], getLatestDeployment: async () => deployed,
    noActiveDeployments: async () => true, getPagesWrite: async () => pages,
    getRunJobs: async (run, attempt) => [{
      name: "deploy", id: 75, status: "completed", conclusion: "success", html_url: pages.status.log_url,
      run_id: run, run_attempt: attempt, head_sha: M,
      steps: ["Authorize immutable deployment source", "Deploy to GitHub Pages", "Verify deployed site"]
        .map(name => ({ name, conclusion: "success" })),
    }],
    getReleaseMarker: async () => ({ ok: true, status: 200, data: { schema: "radulator-release/v1", sha: M } }),
  };
  const feature = { baseSha: D, baseRef: "develop", repositoryFullName: REPO };
  const read = async () => evaluateProductionSingleFlight(await loadProductionSingleFlightEvidence(api, feature));
  assert.equal((await read()).reasonCode, "PRODUCTION_LANE_OPEN");
  if (!hotfix && !reverted) {
    // The hosted rehearsal has no judge keys. The same Pages receipt must
    // survive both signed alignment and the next, still unpromoted squash.
    const probe = client => probeMainDeployment({
      ...client, getDevelopHistory: () => assert.fail("Pages verification must not read signed develop history"),
    }, REPO);
    const receipt = await probe(api);
    assert.deepEqual(receipt, { ok: true, mainSha: M, deployRunId: 50, deploymentId: 93, attempt: 2, logUrl: pages.status.log_url });
    const { squash, tree } = heads[902];
    const unreleased = {
      ...api,
      getRef: async name => ({ object: { sha: name === "main" ? M : squash } }),
      getCommit: async sha => sha === squash ? { sha, tree: { sha: tree } } : api.getCommit(sha),
      compare: async () => ({ ...await api.compare(), behind_by: 3,
        base_commit: { sha: squash, commit: { tree: { sha: tree } } } }),
    };
    const admission = await loadProductionSingleFlightEvidence(unreleased, { ...feature, baseSha: squash });
    assert.equal(evaluateProductionSingleFlight(admission).reasonCode, "UNRELEASED_DEVELOP_HEAD");
    assert.deepEqual(await probe(unreleased), receipt);
    assert.equal((await probe({ ...api, getPagesWrite: async () => null })).reasonCode, "PAGES_WRITE_UNVERIFIED");
    assert.equal((await probe({ ...api, noActiveDeployments: async () => false })).reasonCode, "MAIN_DEPLOYMENT_SUPERSEDED");
    assert.equal((await probe({ ...api, getReleaseMarker: async () => null })).reasonCode, "CURRENT_MAIN_MARKER_MISMATCH");
  }
  feature.labels = ["release-remediation"];
  assert.equal((await read()).reasonCode, "PRODUCTION_LANE_OPEN");
  if (edits) {
    for (const pr of Object.keys(heads)) {
      assert.equal(source.calls.filter(path => path === `${ROOT}/issues/${pr}/comments`).length, 2);
    }
    responses[`${ROOT}/issues/${lostReview}/comments`].pop();
  }
  for (const failure of edits ? [] : [null, "missing pages", "superseded pages", "active deploy", "new receipt", "historical review"]) {
    // Keep the feature's head, base, both receipts and branch policy green.
    // Lose only a historical signature while reloading the final PR state.
    const pr = { ...feature, labels: hotfix ? feature.labels : [], number: 905, state: "open", headSha: hex("next-feature") };
    const pass = { eligible: true, reasonCode: "PASS", conclusion: "success", fingerprint: "a".repeat(64),
      headSha: pr.headSha, baseSha: pr.baseSha };
    const check = { ...gate.checkCompletionPayload(pass, pr.number, REPO),
      id: 75, head_sha: pr.headSha, app: { id: 15368, slug: "github-actions" },
      html_url: `https://github.com/${REPO}/runs/75`, details_url: `https://github.com/${REPO}/runs/75` };
    let snapshots = 0;
    const [decision] = await runAutoMerge({
      env: mergeEnvironment(pr.number, check),
      evaluateGateImpl: () => pass, fingerprintImpl: () => pass.fingerprint,
      api: {
        ...passingReceipts(pass, check),
        getMergeability: async () => ({ head: { sha: pr.headSha }, mergeable_state: "clean" }),
        loadProductionSingleFlightEvidence: current => loadProductionSingleFlightEvidence({
          ...api,
          getPagesWrite: async () => {
            if (failure === "missing pages") return null;
            if (failure === "new receipt" && snapshots === 3) {
              return { deployment: { ...pages.deployment, id: 94 },
                status: { ...pages.status, deployment_url: pages.status.deployment_url.replace("/93", "/94") } };
            }
            if (failure === "superseded pages" && snapshots === 3) {
              return { ...pages, status: { ...pages.status, log_url: pages.status.log_url.replace("/75", "/76") } };
            }
            return pages;
          },
          noActiveDeployments: async () => failure !== "active deploy" || snapshots < 3,
        }, current),
        loadGateState: async () => {
          if (++snapshots === 3 && failure === "historical review") responses[`${ROOT}/issues/${lostReview}/comments`].pop();
          return { pr };
        },
        merge: async (_, payload) => {
          assert.equal(failure, null, "no merge without current Pages and signed history");
          assert.equal(payload.sha, pr.headSha);
          return { merged: true, sha: hex("next-merge") };
        },
        getPr: async () => ({ state: "closed", merged: true, merge_commit_sha: hex("next-merge") }),
      },
    });
    assert.equal(snapshots, failure === "missing pages" ? 2 : failure ? 3 : 4);
    if (failure === "historical review") assert.equal(decision.reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
    else if (failure === "active deploy" || failure === "new receipt") assert.equal(decision.reasonCode, "MAIN_DEPLOYMENT_SUPERSEDED");
    else if (failure) assert.equal(decision.reasonCode, "PAGES_WRITE_UNVERIFIED");
    else assert.equal(decision.merged, true);
  }
  assert.equal((await read()).reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
  feature.labels = [];
  assert.equal((await read()).reasonCode, "DEVELOP_ALIGNMENT_UNVERIFIED");
}

// Model a withdrawal on the last historical alignment read. Only the
// current promotion's verification comment disappears. The published
// receipts, both tips, the deployment and all CI evidence stay unchanged.
{
  clearPromotionChainCache();
  const fixture = alignmentWorld();
  const { M, P, D, responses } = fixture;
  const chain = await loadPromotionChain({
    api: fakeApi(responses), repository: REPO, mainSha: M, promotionHeadSha: P, developSha: D, publicKeys: PUBLIC_KEYS,
  });
  const state = alignmentPromotionState(fixture, chain);
  const { number, headRef, labels } = state.pr;
  const pass = gate.evaluateGate(state);
  assert.equal(pass.reasonCode, "PASS");
  const url = `https://github.com/${REPO}/runs/71`;
  const check = { ...gate.checkCompletionPayload(pass, number, REPO),
    id: 71, head_sha: P, app: { id: 15368, slug: "github-actions" }, html_url: url, details_url: url };
  const repo = { id: REPO_ID, full_name: REPO };
  const comments = state.reviews.slice();
  responses[`${ROOT}/git/ref/heads/develop`] = { ref: "refs/heads/develop", object: { type: "commit", sha: D } };
  responses[`${ROOT}/pulls/${number}`] = {
    number, state: "open", draft: false, labels: labels.map(name => ({ name })), user: { login: "promoter" },
    changed_files: fixture.files.length, created_at: "2026-09-30T09:00:00Z",
    head: { ref: headRef, sha: P, repo }, base: { ref: "main", sha: M, repo },
  };
  responses[`${ROOT}/issues/${number}/comments`] = comments;
  responses[`${ROOT}/issues/${number}/timeline`] = [];
  responses[`${ROOT}/pulls/${number}/files`] = fixture.files;
  let final = false;
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      const path = new URL(url).pathname;
      if (final && path === `${ROOT}/issues/901/comments`) comments.pop();
      if (path.endsWith("/runs")) return Response.json({ workflow_runs: [] });
      if (path.endsWith("/check-runs")) return Response.json({ check_runs: [] });
      assert.ok(Object.hasOwn(responses, path), path);
      return Response.json(responses[path]);
    };
    const [result] = await runAutoMerge({
      env: mergeEnvironment(number, check),
      api: {
        ...passingReceipts(pass, check),
        loadGateState: async () => {
          const { reviews, promotionChain } = await gate.loadGateState("test", ...REPO.split("/"), number,
            { publicKeys: PUBLIC_KEYS });
          return { ...state, reviews, promotionChain };
        },
        getMergeability: async () => {
          final = true;
          return { head: { sha: P }, mergeable_state: "clean" };
        },
        merge: async () => assert.fail("cannot merge after withdrawal during ancestry verification"),
      },
    });
    assert.equal(comments.length, 1);
    assert.equal(result.reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  } finally {
    globalThis.fetch = original;
  }
}

for (const stage of ["publication", "merge"]) {
  clearPromotionChainCache();
  const fixture = alignmentWorld();
  const { responses, M, P, alignment } = fixture;
  const source = fakeApi(responses);
  const load = () => loadPromotionChain({ api: source, repository: REPO, mainSha: M, promotionHeadSha: P, publicKeys: PUBLIC_KEYS });
  const state = alignmentPromotionState(fixture, await load());
  const pass = gate.evaluateGate(state);
  assert.equal(pass.reasonCode, "PASS");
  let reads = 0;
  const snapshot = async () => {
    if (++reads === (stage === "publication" ? 2 : 3)) {
      if (stage === "publication") responses[`${ROOT}/issues/901/comments`].pop();
      else responses[`${ROOT}/commits/${alignment.head}/statuses`] = [];
    }
    return { ...state, promotionChain: await load() };
  };
  const check = { ...gate.checkCompletionPayload(pass, state.pr.number, REPO),
    id: 71, head_sha: P, app: { id: 15368, slug: "github-actions" },
    html_url: `https://github.com/${REPO}/runs/71`, details_url: `https://github.com/${REPO}/runs/71` };
  if (stage === "publication") {
    const log = [];
    const result = await gate.runGateForPullRequest({
      prNumber: state.pr.number, initial: state.pr, runId: 70, runUrl: "https://github.com/momomojo/Radulator/actions/runs/70",
      dryRun: false, api: {
        listStatuses: async () => [], loadState: snapshot, createCheck: async () => check,
        publishStatus: async (_, row) => log.push(row.state),
        completeAndVerify: async (_, row) => { log.push(row.conclusion); return check; },
      },
    });
    assert.equal(result.result.reasonCode, "CONCURRENT_STATE_CHANGE");
    assert.equal(log.includes("success"), false);
  } else {
    const [result] = await runAutoMerge({
      env: mergeEnvironment(state.pr.number, check),
      api: {
        loadGateState: snapshot,
        getMergeability: async () => ({ head: { sha: P }, mergeable_state: "clean" }),
        ...passingReceipts(pass, check),
        merge: async () => assert.fail("lost signed alignment evidence must stop the write"),
      },
    });
    assert.equal(result.reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  }
  assert.equal(source.calls.filter(path => path === `${ROOT}/git/commits/${P}`).length, 1, "reuse immutable parents");
  assert.equal((await load()).topologyVerified, false);
}

// A ready promotion is unchanged, but a signed remediation removes the
// feature from develop. No replacement PR or close event is necessary.
{
  clearPromotionChainCache();
  const feature = alignmentWorld();
  const reverted = alignmentWorld({ reverted: true });
  assert.equal(feature.D, reverted.heads[904].base);
  const { M, P, D, responses } = feature;
  const ref = `${ROOT}/git/ref/heads/develop`;
  responses[ref] = { ref: "refs/heads/develop", object: { type: "commit", sha: D } };
  const source = fakeApi(responses);
  const load = () => gate.loadCurrentPromotionChain({
    api: source, repository: REPO, mainSha: M, promotionHeadSha: P, publicKeys: PUBLIC_KEYS,
  });
  const chain = await load();
  const state = alignmentPromotionState(feature, chain, ["ready-for-gate", "promotion-full-review"]);
  const pass = gate.evaluateGate(state);
  assert.equal(pass.reasonCode, "PASS");
  const later = await loadPromotionChain({
    api: fakeApi(reverted.responses), repository: REPO, mainSha: M, developSha: reverted.D, publicKeys: PUBLIC_KEYS,
  });
  assert.equal(later.ok, true);
  assert.ok(later.entries.at(-1).remediation);
  assert.equal(later.entries.at(-1).tree, later.alignment.tree);
  const check = { ...gate.checkCompletionPayload(pass, state.pr.number, REPO),
    id: 81, head_sha: P, app: { id: 15368, slug: "github-actions" },
    html_url: `https://github.com/${REPO}/runs/81`, details_url: `https://github.com/${REPO}/runs/81` };
  const [decision] = await runAutoMerge({
    env: mergeEnvironment(state.pr.number, check),
    api: {
      ...passingReceipts(pass, check),
      loadGateState: async () => ({ ...state, promotionChain: await load() }),
      getMergeability: async () => {
        responses[ref].object.sha = reverted.D;
        return { head: { sha: P }, mergeable_state: "clean" };
      },
      merge: async () => assert.fail("a superseded promotion must be ineligible"),
    },
  });
  assert.equal(decision.reasonCode, "CONCURRENT_GATE_STATE_CHANGE");
  const superseded = await load();
  assert.equal(superseded.reasonCode, "PROMOTION_HEAD_NOT_EXACT_MERGE");
  assert.equal(gate.evaluateGate({ ...state, promotionChain: superseded }).eligible, false);
  responses[ref].ref = "refs/heads/other";
  assert.equal((await load()).topologyVerified, false);
}

// A complete linear history beyond the batch budget still admits fresh full
// review. Omitted parents must still fail, including with the escape label.
{
  const entries = Array.from({ length: BATCH_POLICY.maxChainCommits + 1 }, (_, i) => entrySpec(600 + i));
  const files = entries.at(-1).files;
  const fixture = { ...world({ entries, developFiles: files, promotionFiles: files, mainDriftFiles: [] }), files };
  const { chain, api } = await run(fixture);
  assert.equal(chain.reasonCode, "CHAIN_TOO_LARGE");
  assert.equal(chain.topologyVerified, true, chain.summary);
  assert.equal(promotionReviewMode(chain, [], { batchReview: "on" }), "full");
  assert.equal(api.calls.some(path => path.includes("/pulls/")), false, "do not hydrate an oversized batch");
  const broken = await run(fixture, { mutate(responses) {
    delete responses[`${ROOT}/git/commits/${fixture.heads[600].squash}`];
  } });
  for (const labels of [["ready-for-gate"], ["ready-for-gate", "promotion-full-review"]]) {
    const result = evaluateAlignmentPromotion(fixture, chain, labels);
    assert.equal(result.promotionChain.enforcement, "report");
    assert.equal(result.reasonCode, "PASS", result.summary);
    assert.equal(evaluateAlignmentPromotion(fixture, chain, labels, [PRIMARY]).eligible, false);
    assert.equal(evaluateAlignmentPromotion(fixture, broken.chain, labels).reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED");
  }
}

for (const hotfix of [false, true]) {
  const fixture = alignmentWorld({ hotfix });
  // One real feature sits exactly at the budget. The alignment consumes no slots.
  const { chain } = await run(fixture, { policy: { ...BATCH_POLICY, maxChainCommits: 1 } });
  assert.equal(chain.reasonCode, "CHAIN_VERIFIED", chain.summary);
  assert.equal(chain.topologyVerified, true);
  assert.equal(evaluateAlignmentPromotion(fixture, chain, ["ready-for-gate", "promotion-full-review"]).reasonCode, "PASS");
  assert.deepEqual(chain.entries.map((entry) => entry.pr), [902], "only the feature counts toward batch limits");
  assert.equal(chain.counts.commits, 3);
  assert.equal(chain.S0, fixture.alignment.main);
  assert.equal(chain.alignment.merge, fixture.heads[901].squash);
  assert.equal(chain.alignment.deploymentId, fixture.alignment.deploymentId);
  assert.deepEqual(chain.alignment.roles.map((role) => role.role), ["primary", "verification"]);
  const result = evaluateAlignmentPromotion(fixture, chain);
  assert.equal(result.reasonCode, "PASS", result.summary);
  assert.equal(result.promotionChain.enforcement, "report");
  assert.deepEqual(result.promotionChain.prs.map((entry) => entry.pr), [902]);
  await expectReason("PROMOTION_CONTENT_MISMATCH", {
    fixture,
    mutate(responses) { responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files = []; },
  }, "a promotion that drops the signed feature after alignment");
  await expectReason("PROMOTION_UNATTESTED_PATH", {
    fixture,
    mutate(responses) {
      responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files.push(file("already-deployed.md", "changed-in-promotion"));
    },
  }, "the alignment cannot authorize altering previously deployed content during the promotion");
  await expectReason("NOTHING_TO_RELEASE", { fixture: { ...fixture, D: chain.alignment.merge }, promotion: false },
    "the verified alignment alone is ancestry");
}

// A green public status and a bot-authored merge can both survive an
// interrupted publisher. Neither proves that the protected merger ran.
{
  const fixture = alignmentWorld();
  const { M, D, P, controller, heads } = fixture;
  const { checkPath, runPath, jobsPath, statusPath } = controller;
  const aligned = heads[901].squash;
  function readers(responses) {
    clearPromotionChainCache();
    const api = fakeApi(responses);
    const read = api.request;
    const writes = [];
    api.request = (path, options) => {
      if ((options?.method ?? "GET") !== "GET") writes.push([path, options.method]);
      return read(path);
    };
    const common = { api, repository: REPO, publicKeys: PUBLIC_KEYS, mainSha: M };
    return {
      writes,
      admit: () => loadDevelopHistory({ ...common, developSha: aligned }),
      promote: () => loadPromotionChain({ ...common, promotionHeadSha: P }),
    };
  }
  async function expectBlocked({ admit, promote, writes }, label, cause) {
    const promotion = await promote();
    for (const chain of [await admit(), promotion]) {
      assert.equal(chain.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", `${label}: ${chain.summary}`);
      assert.equal(chain.topologyVerified, false, label);
      if (cause) assert.match(chain.summary, cause, label);
    }
    assert.deepEqual(writes, [], label);
    for (const labels of [["ready-for-gate"], ["ready-for-gate", "promotion-full-review"]]) {
      const result = evaluateAlignmentPromotion(fixture, promotion, labels);
      assert.equal(result.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", label);
      assert.equal(result.eligible, false, label);
    }
  }
  for (const [label, alter] of invalidAuthorizationTimes) {
    const responses = structuredClone(fixture.responses);
    alter(responses[statusPath]);
    await expectBlocked(readers(responses), label, /Invalid authorization history/);
  }
  // Change just one channel. SHA, parents, quorum and public PASS stay fixed.
  for (const source of ["compare", "git"]) {
    for (const [index, field] of [[0, "tree"], [1, "tree"], [1, "message"]]) {
      const responses = structuredClone(fixture.responses);
      const row = responses[`${ROOT}/compare/${M}...${D}`].commits[index];
      const commit = source === "compare" ? row.commit : responses[`${ROOT}/git/commits/${row.sha}`];
      if (field === "tree") commit.tree.sha = hex("different tree");
      else commit.message = commit.message.replace(/[a-f0-9]{64}$/, hex64("different receipt"));
      const label = `${source} contradicts the ${index === 0 ? "topic" : "merge"} ${field}`;
      await expectBlocked(readers(responses), label, /exact Git commit/);
    }
  }
  function landed(conclusion) {
    const responses = structuredClone(fixture.responses);
    const jobs = responses[jobsPath];
    const [evaluate, merge] = jobs.jobs;
    const [verify, write] = merge.steps;
    const workflow = responses[runPath];
    workflow.conclusion = merge.conclusion = write.conclusion = conclusion;
    const commit = responses[`${ROOT}/compare/${M}...${D}`].commits[1].commit;
    const exact = responses[`${ROOT}/git/commits/${aligned}`];
    const pr = responses[`${ROOT}/pulls/901`];
    const timeline = responses[`${ROOT}/issues/901/timeline`];
    const status = responses[statusPath].find(row => row.context === ENFORCEMENT_CONTEXT && row.state === "success");
    return { responses, jobs, evaluate, merge, verify, write, workflow, commit, exact, pr, timeline, status, check: responses[checkPath] };
  }
  // GitHub may have landed the signed commit before the writer lost its
  // response. Reconstruct that result from history without issuing a new PUT.
  async function expectLanded({ responses }, outcome) {
    const current = readers(responses);
    const admission = await current.admit();
    assert.equal(admission.reasonCode, "NOTHING_TO_RELEASE", admission.summary);
    const promotion = await current.promote();
    assert.equal(promotion.reasonCode, "CHAIN_VERIFIED", promotion.summary);
    for (const chain of [admission, promotion]) {
      assert.equal(chain.alignment.merge, aligned);
      assert.equal(chain.alignment.handoff.issued, controller.issued);
      assert.equal(chain.alignment.handoff.reconciled ?? false, outcome !== "success");
    }
    assert.equal(evaluateAlignmentPromotion(fixture, promotion).reasonCode, "PASS");
    assert.deepEqual(current.writes, [], "a landed merge must only be read back");
    responses[statusPath] = [];
    await expectBlocked(current, `${outcome}: lost authorization on the next read`);
  }
  for (const outcome of ["success", "failure", "cancelled"]) {
    await expectLanded(landed(outcome), outcome);
    for (const [label, alter] of [
      ["missing verification", ({ merge }) => { merge.steps.shift(); }],
      ["failed verification", ({ verify }) => { verify.conclusion = "failure"; }],
      ["failed evaluation", ({ evaluate }) => { evaluate.conclusion = "failure"; }],
      ["uncompleted write", ({ write }) => { write.status = "in_progress"; }],
      ["failed publisher step", ({ evaluate }) => { evaluate.steps[0].conclusion = "failure"; }],
      ["lost verification signature", ({ responses }) => { responses[`${ROOT}/issues/901/comments`].pop(); }],
      ["different landed tree", ({ exact }) => { exact.tree.sha = hex("other"); }],
      ["different landed receipt", ({ exact }) => { exact.message = exact.message.split("\n")[0]; }],
      ["inconsistent run outcome", ({ workflow }) => { workflow.conclusion = outcome === "failure" ? "cancelled" : "failure"; }],
      ["inconsistent job outcome", ({ merge }) => { merge.conclusion = outcome === "success" ? "failure" : "success"; }],
      ["inconsistent step outcome", ({ write }) => { write.conclusion = outcome === "success" ? "failure" : "success"; }],
    ]) {
      const proof = landed(outcome);
      alter(proof);
      await expectBlocked(readers(proof.responses), `${outcome}: ${label}`);
    }
  }
  function cleanupInterrupted(outcome) {
    const proof = landed(outcome);
    const { write, merge } = proof;
    write.conclusion = "success";
    const cleanup = {
      name: "Post Checkout trusted merge controller", number: write.number + 1, status: "completed", conclusion: outcome,
      started_at: write.completed_at, completed_at: merge.completed_at,
    };
    merge.steps.push(cleanup);
    return { ...proof, cleanup };
  }
  const at = seconds => new Date((controller.issued + seconds) * 1000).toISOString().replace(".000Z", "Z");
  function lateLanding(outcome) {
    const proof = landed(outcome);
    const { write, timeline, pr } = proof;
    write.completed_at = at(1);
    // GitHub reported 14 seconds between issuance and settlement. Even
    // the end of that second is inside the original request window.
    const event = { id: 901 * 7 + 52, event: "merged", created_at: pr.merged_at, commit_id: aligned,
      actor: { id: 41898282, login: "github-actions[bot]" } };
    timeline.push(event);
    return { ...proof, event };
  }
  for (const outcome of ["failure", "cancelled"]) {
    await expectLanded(cleanupInterrupted(outcome), outcome);
    const delayed = lateLanding(outcome);
    delayed.merge.completed_at = at(15);
    await expectLanded(delayed, outcome);
    const tied = lateLanding(outcome);
    tied.write.completed_at = tied.pr.merged_at;
    await expectLanded(tied, outcome);
    for (const proof of [landed(outcome), lateLanding(outcome)]) {
      // Move issuance to the first second of the step, leaving both Git
      // records, the merge timestamp and the job lock untouched.
      proof.exact.message = proof.commit.message = proof.commit.message.replace(
        String(controller.issued), String(controller.issued - 1));
      await expectBlocked(readers(proof.responses), "ambiguous 15-second elapsed time");
    }
    for (const [label, alter] of [
      ["unrelated failure", ({ cleanup }) => { cleanup.name = "Other cleanup"; }],
      ["unfinished cleanup", ({ cleanup }) => { cleanup.status = "in_progress"; }],
      ["cleanup outcome mismatch", ({ cleanup }) => { cleanup.conclusion = "success"; }],
      ["cleanup before write", ({ cleanup, write }) => { cleanup.number = write.number - 1; }],
      ["repeated cleanup", ({ cleanup, merge }) => { merge.steps.push({ ...cleanup, number: cleanup.number + 1 }); }],
      ["overlapping cleanup", ({ cleanup, write }) => { cleanup.started_at = write.started_at; }],
      ["cleanup outside job", ({ cleanup, merge }) => { cleanup.completed_at = minutes(merge.completed_at, 1); }],
      ["unverified write", ({ verify }) => { verify.conclusion = "failure"; }],
    ]) {
      const proof = cleanupInterrupted(outcome);
      alter(proof);
      await expectBlocked(readers(proof.responses), `${outcome}: ${label}`);
    }
    for (const [label, alter] of [
      ["no event at step cutoff", ({ write, pr, timeline }) => { write.completed_at = pr.merged_at; timeline.pop(); }],
      ["merged after Pages lock release", ({ merge }) => { merge.completed_at = at(13); }],
      ["subsecond Pages lock release", ({ merge }) => { merge.completed_at = at(14.9); }],
      ["indistinguishable Pages lock release", ({ merge }) => { merge.completed_at = at(14); }],
      ["interruption and release in merge second", ({ merge, write }) => {
        merge.completed_at = write.completed_at = at(14);
      }],
      ["landing at 16 seconds", ({ pr, event }) => { pr.merged_at = event.created_at = at(16); }],
      ["issued after interruption", ({ commit, exact }) => {
        exact.message = commit.message = commit.message.replace(String(controller.issued), String(controller.issued + 2));
      }],
      ["commit before request", ({ exact, commit }) => { exact.committer.date = commit.committer.date = at(-1); }],
      ["commit after merge", ({ exact, commit }) => { exact.committer.date = commit.committer.date = at(16); }],
      ["different exact commit time", ({ exact }) => { exact.committer.date = at(13); }],
      ["different compare time", ({ commit }) => { commit.committer.date = at(13); }],
      ["no merge event", ({ timeline }) => { timeline.pop(); }],
      ["ambiguous merge events", ({ timeline, event }) => { timeline.push({ ...event, id: event.id + 1 }); }],
      ["invalid event identity", ({ event }) => { event.id = 0; }],
      ["wrong event time", ({ event }) => { event.created_at = at(13); }],
      ["wrong event commit", ({ event }) => { event.commit_id = D; }],
      ["wrong actor ID", ({ event }) => { event.actor.id++; }],
      ["wrong actor login", ({ event }) => { event.actor.login = "other[bot]"; }],
      ["failed original evaluation", ({ evaluate }) => { evaluate.conclusion = "failure"; }],
    ]) {
      const proof = lateLanding(outcome);
      alter(proof);
      await expectBlocked(readers(proof.responses), `${outcome}: ${label}`);
    }
  }
  await expectBlocked(readers(lateLanding("success").responses), "a successful step cannot predate the merge");
  await expectBlocked(readers(landed("skipped").responses), "the write never started");
  for (const [label, alter] of [
    ["public PASS without a controller receipt", ({ commit }) => { commit.message = commit.message.split("\n")[0]; }],
    ["matching receipt and step for a different authorization", ({ commit, merge }) => {
      commit.message = commit.message.replace(/[a-f0-9]{64}$/, hex64("other"));
      for (const step of merge.steps) step.name = step.name.replace(/[a-f0-9]{64}$/, hex64("other"));
    }],
    ["duplicate receipt", ({ commit }) => { commit.message += "\n" + commit.message.split("\n").at(-1); }],
    ["missing request time", ({ commit }) => { commit.message = commit.message.replace(` ${controller.issued} `, " "); }],
    ["request before write", ({ commit }) => {
      commit.message = commit.message.replace(String(controller.issued), String(controller.issued - 2));
    }],
    ["request after merge", ({ commit }) => {
      commit.message = commit.message.replace(String(controller.issued), String(controller.issued + 16));
    }],
    ["another status ID", ({ status }) => { status.id++; }],
    ["status pointing to another check", ({ status }) => { status.target_url = `https://github.com/${REPO}/runs/999`; }],
    ["another check ID", ({ check }) => { check.id++; }],
    ["check bound to another PR", ({ check }) => {
      const output = JSON.parse(check.output.text);
      check.output.text = JSON.stringify({ ...output, pull_request_url: `https://github.com/${REPO}/pull/902` });
    }],
    ["check bound to another head", ({ check }) => { check.head_sha = D; }],
    ["failed check", ({ check }) => { check.conclusion = "failure"; }],
    ["another check publisher", ({ check }) => { check.app.id++; }],
    ["another workflow ID", ({ workflow }) => { workflow.workflow_id++; }],
    ["another run ID", ({ workflow }) => { workflow.id++; }],
    ["another attempt", ({ workflow }) => { workflow.run_attempt++; }],
    ["proof-only dispatch", ({ workflow }) => { workflow.event = "workflow_dispatch"; }],
    ["fork run", ({ workflow }) => { workflow.head_repository.id++; }],
    ["another protected revision", ({ workflow }) => { workflow.head_sha = D; }],
    ["different reusable merger", ({ workflow }) => { workflow.referenced_workflows[0].sha = D; }],
    ["incomplete jobs", ({ jobs }) => { jobs.total_count++; }],
    ["duplicate job identity", ({ merge, evaluate }) => { merge.id = evaluate.id; }],
    ["another job attempt", ({ merge }) => { merge.run_attempt++; }],
    ["skipped evaluation", ({ evaluate }) => { evaluate.conclusion = "skipped"; }],
    ["unbound merge step", ({ write }) => { write.name = "Re-evaluate and merge exact authorized head"; }],
    ["unbound verification", ({ verify }) => { verify.name = "Verify alignment handoff"; }],
    ["non-positive step numbers", ({ verify, write }) => { verify.number = 0; write.number = 1; }],
    ["intervening step", ({ merge, verify, write }) => {
      write.number++;
      merge.steps.splice(1, 0, { ...verify, number: 2, name: "Other step", started_at: verify.completed_at });
    }],
    ["PASS outside evaluation", ({ evaluate }) => { evaluate.steps[0].completed_at = evaluate.started_at; }],
    ["evaluation still running at verification", ({ evaluate, verify }) => { evaluate.completed_at = verify.completed_at; }],
    ["verification before merge job", ({ verify, evaluate }) => { verify.started_at = evaluate.completed_at; }],
    ["verification overlaps write", ({ verify, write }) => { verify.completed_at = write.completed_at; }],
    ["merge outside its step", ({ write }) => { write.started_at = write.completed_at; }],
    ["write ends after its job", ({ merge, write }) => { write.completed_at = minutes(merge.completed_at, 1); }],
    ["merge outside its job", ({ merge }) => { merge.started_at = merge.completed_at; }],
  ]) {
    const proof = landed("success");
    alter(proof);
    proof.exact.message = proof.commit.message;
    await expectBlocked(readers(proof.responses), label);
  }
  const current = readers(fixture.responses);
  assert.equal((await current.admit()).reasonCode, "NOTHING_TO_RELEASE");
  assert.equal((await current.promote()).reasonCode, "CHAIN_VERIFIED");
  fixture.responses[jobsPath].jobs[1].conclusion = "failure";
  await expectBlocked(current, "a previous success must not conceal a changed merge job");
}

{
  const fixture = alignmentWorld();
  const { alignment } = fixture;
  const prPath = `${ROOT}/pulls/${alignment.pr}`;
  const commentsPath = `${ROOT}/issues/${alignment.pr}/comments`;
  const rangePath = `${ROOT}/compare/${fixture.M}...${fixture.D}`;
  // Even when feature hydration is skipped on size, the signed alignment
  // must still be loaded and verified before a full review can clear it.
  for (const signed of [true, false]) {
    const { chain } = await run(fixture, {
      policy: { ...BATCH_POLICY, maxChainCommits: 1 },
      mutate(responses) {
        const range = responses[rangePath];
        const previous = range.commits[2];
        const extra = { sha: hex("extra"), parents: previous.parents };
        previous.parents = [{ sha: extra.sha }];
        responses[`${ROOT}/git/commits/${extra.sha}`] = extra;
        responses[`${ROOT}/git/commits/${previous.sha}`].parents = previous.parents;
        range.commits.splice(2, 0, extra);
        range.total_commits = range.ahead_by = range.commits.length;
        if (!signed) responses[commentsPath].pop();
      },
    });
    assert.equal(chain.reasonCode, signed ? "CHAIN_TOO_LARGE" : "CHAIN_ALIGNMENT_UNVERIFIED");
    assert.equal(chain.topologyVerified, signed);
    const result = evaluateAlignmentPromotion(fixture, chain, ["ready-for-gate", "promotion-full-review"]);
    assert.equal(result.eligible, signed, result.summary);
  }
  function resignAlignment(responses, update) {
    for (const [index, key] of [[0, PRIMARY], [1, VERIFICATION]]) {
      resignComment(responses, alignment.pr, index, key, update(attestedRecord(responses, alignment.pr, index)));
    }
    repass(responses, alignment.pr);
  }
  for (const [label, mutate] of [
    ["missing alignment verification signature", (responses) => { responses[commentsPath].pop(); }],
    ["untrusted GitHub signature", (responses) => { responses[rangePath].commits[1].commit.verification.verified = false; }],
    ["untrusted merger", (responses) => { responses[prPath].merged_by.id += 1; }],
    ["wrong alignment source ref", (responses) => { responses[prPath].head.ref = "feature/fake-alignment"; }],
    ["missing exact gate authorization", (responses) => { responses[`${ROOT}/commits/${alignment.head}/statuses`] = []; }],
    ["non-empty alignment topic", (responses) => { responses[rangePath].commits[0].commit.tree.sha = hex("new-tree"); }],
    ["unapproved second merge", (responses) => { responses[rangePath].commits[2].parents.push({ sha: alignment.main }); }],
    ["tampered signed deployment identity", (responses) => {
      const comment = responses[commentsPath][2];
      comment.body = comment.body.replace('"deploymentId": 900', '"deploymentId": 999');
    }],
    ["signed proof lacking a deployment ID", (responses) => {
      resignAlignment(responses, ({ risk }) => ({ risk: { ...risk, alignment: { ...alignment, deploymentId: 0 } } }));
    }],
    ["signed CI missing the source audits job", (responses) => {
      resignAlignment(responses, ({ ci }) => ({ ci: ci.slice(0, -1), ci_sha256: digest(ci.slice(0, -1)) }));
    }],
  ]) {
    const chain = await expectReason("CHAIN_ALIGNMENT_UNVERIFIED", { fixture, mutate }, label);
    assert.equal(chain.topologyVerified, false, label);
    for (const labels of [["ready-for-gate"], ["ready-for-gate", "promotion-full-review"]]) {
      const result = evaluateAlignmentPromotion(fixture, chain, labels);
      assert.equal(result.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", `${label}: ${result.summary}`);
      assert.equal(result.eligible, false, label);
    }
  }
}

{
  const fixture = alignmentWorld();
  const rangePath = `${ROOT}/compare/${fixture.M}...${fixture.D}`;
  const alignmentCommit = fixture.heads[901].squash;
  for (const [label, mutate] of [
    ["unavailable comparison", (responses) => { delete responses[rangePath]; }],
    ["malformed commit list", (responses) => { responses[rangePath].commits = null; }],
    ["comparison rooted at another main", (responses) => { responses[rangePath].base_commit.sha = hex("previous-main"); }],
    ["contradictory comparison totals", (responses) => { responses[rangePath].total_commits = 0; }],
    ["partial list with no visible merge", (responses) => { responses[rangePath].commits.splice(0, 2); }],
    ["omitted prefix with self-consistent counts", (responses) => {
      const range = responses[rangePath];
      range.commits.splice(0, 2);
      range.ahead_by = range.total_commits = range.commits.length;
    }],
    ["omitted parent makes the range look linear", (responses) => {
      responses[rangePath].commits[1].parents.shift();
    }],
    ["immutable alignment commit unavailable", (responses) => { delete responses[`${ROOT}/git/commits/${alignmentCommit}`]; }],
    ["immutable commit response names another SHA", (responses) => {
      responses[`${ROOT}/git/commits/${alignmentCommit}`].sha = hex("other-alignment");
    }],
  ]) {
    const { chain } = await run(fixture, { mutate });
    assert.equal(chain.topologyVerified, false, label);
    for (const labels of [["ready-for-gate"], ["ready-for-gate", "promotion-full-review"]]) {
      const result = evaluateAlignmentPromotion(fixture, chain, labels);
      assert.equal(result.reasonCode, "CHAIN_ALIGNMENT_UNVERIFIED", `${label}: ${result.summary}`);
      assert.equal(result.eligible, false, label);
    }
  }
  const { chain } = await run(fixture, {
    mutate(responses) { responses[`${ROOT}/issues/902/comments`] = []; },
  });
  assert.equal(chain.topologyVerified, true, "the signed prefix establishes topology independently of later feature evidence");
  assert.equal(chain.reasonCode, "CHAIN_ATTESTATION_MISSING");
  assert.equal(evaluateAlignmentPromotion(fixture, chain).reasonCode, "PASS", "report mode preserves full feature review");
}

// ---- Step 4: promotion content -----------------------------------------------------------------------
for (const [label, parents] of [
  ["swapped parents", (fixture) => [{ sha: fixture.D }, { sha: fixture.M }]],
  ["a single-parent promotion head", (fixture) => [{ sha: fixture.D }]],
  ["an octopus merge", (fixture) => [{ sha: fixture.M }, { sha: fixture.D }, { sha: hex("extra") }]],
  ["a merge of an older main", (fixture) => [{ sha: hex("old-main") }, { sha: fixture.D }]],
]) {
  await expectReason("PROMOTION_HEAD_NOT_EXACT_MERGE", {
    mutate(responses, fixture) {
      responses[`${ROOT}/git/commits/${fixture.P}`].parents = parents(fixture);
    },
  }, label);
}
{
  // An explicit develop head that is not the promotion's second parent is not an exact merge either.
  clearPromotionChainCache();
  const api = fakeApi(baseline.responses);
  const facts = await loadPromotionChainFacts(api, {
    repository: REPO,
    mainSha: baseline.M,
    developSha: baseline.heads[101].squash,
    promotionHeadSha: baseline.P,
  });
  const chain = verifyPromotionChain({ facts, publicKeys: PUBLIC_KEYS });
  assert.equal(chain.reasonCode, "PROMOTION_HEAD_NOT_EXACT_MERGE");
  // With an explicit develop head, a promotion merged onto another main commit is refused too.
  clearPromotionChainCache();
  const olderMain = structuredClone(baseline.responses);
  olderMain[`${ROOT}/git/commits/${baseline.P}`].parents = [{ sha: hex("old-main") }, { sha: baseline.D }];
  const explicit = await loadPromotionChainFacts(fakeApi(olderMain), {
    repository: REPO,
    mainSha: baseline.M,
    developSha: baseline.D,
    promotionHeadSha: baseline.P,
  });
  assert.equal(verifyPromotionChain({ facts: explicit, publicKeys: PUBLIC_KEYS }).reasonCode, "PROMOTION_HEAD_NOT_EXACT_MERGE");
}
await expectReason("PROMOTION_HEAD_NOT_EXACT_MERGE", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].merge_base_commit.sha = hex("elsewhere");
  },
}, "a promotion comparison that does not start at main");
await expectReason("PROMOTION_UNATTESTED_PATH", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files.push(withoutPatch([file("src/App.jsx", "evil-merge")])[0]);
  },
}, "an evil merge that changes a main-only path");
await expectReason("PROMOTION_CONTENT_MISMATCH", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files[0].sha = hex("nirads-edited-in-merge");
  },
}, "a promoted blob that is not develop's");
await expectReason("PROMOTION_CONTENT_MISMATCH", {
  mutate(responses, fixture) {
    responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files.shift();
  },
}, "a promotion that drops a develop change");
{
  // A path main changed to a different blob is integration-merged and reported, not refused.
  const { chain } = await run(baseline, {
    mutate(responses, fixture) {
      responses[`${ROOT}/compare/${fixture.S0}...${fixture.M}`].files[2].sha = hex("spec-main");
      responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files.push(withoutPatch([file("tests/e2e/calculators/neuroradiology/ni-rads.spec.js", "spec-merged")])[0]);
    },
  });
  assert.equal(chain.ok, true, chain.summary);
  assert.deepEqual(chain.integrationMergedPaths, [
    "docs/verification/calculator-inventory.json",
    "tests/e2e/calculators/neuroradiology/ni-rads.spec.js",
  ]);
}
{
  // Removed and renamed files: develop removes a fixture and renames a document.
  const removedAndRenamed = [
    file("tests/fixtures/old-vectors.json", "old-vectors", { status: "removed", additions: 0, deletions: 3, changes: 3, patch: undefined }),
    file("docs/guides/new-name.md", "renamed-doc", { status: "renamed", previous_filename: "docs/guides/old-name.md", additions: 0, deletions: 0, changes: 0, patch: undefined }),
  ];
  const specFiles = [file("src/components/calculators/NIRADS.jsx", "nirads-301"), ...removedAndRenamed];
  const fixture = world({
    entries: [entrySpec(301, { files: specFiles })],
    developFiles: specFiles,
    mainDriftFiles: [],
    promotionFiles: specFiles,
  });
  const { chain } = await run(fixture);
  assert.equal(chain.ok, true, chain.summary);
  assert.deepEqual(chain.entries[0].files, [
    "docs/guides/new-name.md",
    "docs/guides/old-name.md",
    "src/components/calculators/NIRADS.jsx",
    "tests/fixtures/old-vectors.json",
  ], "renames count both names for attribution");
  await expectReason("PROMOTION_CONTENT_MISMATCH", {
    fixture,
    mutate(responses) {
      responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files = withoutPatch([specFiles[0], specFiles[2]]);
    },
  }, "a promotion that keeps a file develop removed");
  await expectReason("PROMOTION_CONTENT_MISMATCH", {
    fixture,
    mutate(responses) {
      responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files = withoutPatch([
        specFiles[0],
        specFiles[1],
        file("docs/guides/new-name.md", "renamed-doc", { status: "added" }),
      ]);
    },
  }, "a promotion that copies instead of renaming");
  await expectReason("CHAIN_EVIDENCE_UNAVAILABLE", {
    fixture,
    mutate(responses) {
      responses[`${ROOT}/compare/${fixture.M}...${fixture.P}`].files[0].sha = null;
    },
  }, "a modified promoted entry without a blob identity");
  await expectReason("CHAIN_TOO_LARGE", {
    fixture,
    mutate(responses) {
      responses[`${ROOT}/compare/${fixture.S0}...${fixture.M}`].files = Array.from(
        { length: BATCH_POLICY.maxCompareFiles },
        (_, index) => withoutPatch([file(`src/generated/${index}.js`, `g-${index}`)])[0],
      );
    },
  }, "main drift at the comparison file cap");
}

// ---- Step 5: limits, domains, urgency ----------------------------------------------------------------
function batch(specs) {
  const files = specs.flatMap((spec) => spec.files);
  const unique = [...new Map(files.map((item) => [item.filename, item])).values()];
  return world({ entries: specs, developFiles: unique, mainDriftFiles: [], promotionFiles: unique });
}
const clinicalA = (pr, overrides = {}) => entrySpec(pr, { files: [file(`src/components/calculators/Calc${pr}.jsx`, `calc-${pr}`)], ...overrides });
const releaseControl = (pr, overrides = {}) => entrySpec(pr, {
  files: [file(`scripts/auto-merge-helper-${pr}.mjs`, `rc-${pr}`)],
  ...overrides,
});
const neutral = (pr, overrides = {}) => entrySpec(pr, {
  files: [file(`README-${pr}.md`, `readme-${pr}`, { patch: "@@ -1 +1 @@\n-a\n+b" })],
  ...overrides,
});
{
  const spread = (specs) => specs.map((spec, index) => ({ ...spec, start: minutes("2026-09-27T08:00:00Z", index * 30) }));
  const three = batch(spread([clinicalA(401), clinicalA(402), clinicalA(403)]));
  const exceeded = await expectReason("BATCH_BOUND_EXCEEDED", { fixture: three }, "three PRs over N=2");
  assert.equal(exceeded.entries.length, 3, "a limits failure still reports every verified entry");
  const { chain: wider } = await run(three, { policy: { ...BATCH_POLICY, maxPrs: 3, maxHighRiskClinical: 3 } });
  assert.equal(wider.ok, true, "the same batch passes a wider judged policy");
  assert.notEqual(wider.digest, (await run(three, { policy: { ...BATCH_POLICY, maxPrs: 4, maxHighRiskClinical: 4 } })).chain.digest,
    "the policy is bound into the digest");
  await expectReason("BATCH_BOUND_EXCEEDED", {
    fixture: three,
    policy: { ...BATCH_POLICY, maxPrs: 2, maxHighRiskClinical: 5 },
  }, "three PRs over N=2 with M not reached");
  await expectReason("BATCH_BOUND_EXCEEDED", {
    fixture: batch(spread([clinicalA(411), clinicalA(412)])),
    policy: { ...BATCH_POLICY, maxPrs: 4, maxHighRiskClinical: 1 },
  }, "two high-risk clinical PRs over M=1");
  // Primary judge on #317: maxAgeHours is enforced against the batch's own newest GitHub merged_at (deterministic,
  // already verified). Just inside, exactly at and just outside 24 h; an expired batch gets full review.
  const pair = (secondStart) => batch([
    clinicalA(431, { start: "2026-09-27T08:00:00Z" }),
    clinicalA(432, { start: secondStart }),
  ]);
  const { chain: inside } = await run(pair("2026-09-28T07:59:59Z"));
  assert.equal(inside.ok, true, `23:59:59 apart passes: ${inside.summary}`);
  const { chain: atLimit } = await run(pair("2026-09-28T08:00:00Z"));
  assert.equal(atLimit.ok, true, `exactly 24 h apart passes: ${atLimit.summary}`);
  const expired = await expectReason("BATCH_TOO_OLD", { fixture: pair("2026-09-28T08:00:01Z") }, "24 h + 1 s apart");
  assert.match(expired.summary, /merged 24\.00 h before its newest \(limit 24 h\)/);
  assert.equal(promotionReviewMode(expired, [], { batchReview: "on" }), "full", "an expired batch never gets batch review");
  const { chain: widened } = await run(pair("2026-09-28T08:00:01Z"), { policy: { ...BATCH_POLICY, maxAgeHours: 25 } });
  assert.equal(widened.ok, true, "the bound follows the judged policy");
  const remediationTooOld = batch([
    clinicalA(441, { start: "2026-09-27T08:00:00Z" }),
    clinicalA(442, { start: "2026-09-28T09:00:00Z", labels: ["ready-for-gate", "release-remediation"] }),
  ]);
  await expectReason("BATCH_TOO_OLD", { fixture: remediationTooOld }, "remediation entries count toward the age too");
  const withRemediation = batch(spread([
    clinicalA(421),
    clinicalA(422),
    clinicalA(423, { labels: ["ready-for-gate", "release-remediation"] }),
  ]));
  const { chain: remediated } = await run(withRemediation);
  assert.equal(remediated.ok, true, "remediation PRs do not count toward N or M");
  assert.equal(remediated.counts.nonRemediation, 2);
  assert.equal(remediated.counts.remediation, 1);

  const mixed = await expectReason("BATCH_DOMAIN_MIXED", {
    fixture: batch(spread([clinicalA(431), releaseControl(432)])),
  }, "clinical and release-control PRs in one batch");
  assert.equal(mixed.domain, "mixed");
  // Primary judge on #317 (302d452): a PR whose own diff changes a clinical path and a release-control path is mixed
  // by itself, so it never gets batch review, alone or batched with a clinical PR (riskDomain alone would call it
  // clinical).
  const bothDomains = (pr) => entrySpec(pr, {
    files: [file(`src/components/calculators/Calc${pr}.jsx`, `calc-${pr}`), file(`scripts/auto-merge-helper-${pr}.mjs`, `rc-${pr}`)],
  });
  const alone = await expectReason("BATCH_DOMAIN_MIXED", { fixture: batch(spread([bothDomains(471)])) },
    "one PR that changes both trust domains");
  assert.equal(alone.domain, "mixed");
  assert.deepEqual(alone.entries[0].domains, ["clinical", "release-control"]);
  assert.equal(alone.entries[0].domain, "mixed");
  assert.deepEqual(alone.counts.domains, { clinical: 1, "release-control": 1, neutral: 0 });
  assert.equal(alone.counts.highRiskClinical, 1, "a two-domain high-risk PR still counts toward M");
  assert.match(alone.summary, /\(#471 changes both\)/);
  const withClinical = await expectReason("BATCH_DOMAIN_MIXED", { fixture: batch(spread([clinicalA(472), bothDomains(473)])) },
    "a two-domain PR batched with a clinical PR");
  assert.match(withClinical.summary, /\(#473 changes both\)/);
  assert.equal(promotionReviewMode(withClinical, [], { batchReview: "on" }), "full");
  const { chain: withNeutral } = await run(batch(spread([releaseControl(441), neutral(442)])));
  assert.equal(withNeutral.ok, true, "a standard-risk neutral PR joins any batch");
  assert.equal(withNeutral.domain, "release-control");
  assert.deepEqual(withNeutral.entries.map((entry) => entry.tier), ["high", "standard"]);
  assert.deepEqual(withNeutral.entries[1].roles.map((role) => role.role), ["primary"], "standard risk needs only the primary PASS");

  await expectReason("BATCH_URGENT_NOT_SOLO", {
    fixture: batch(spread([clinicalA(451, { labels: ["ready-for-gate", "release-urgent"] }), neutral(452)])),
  }, "an urgent PR released with another PR");
  const { chain: soloUrgent } = await run(batch(spread([
    clinicalA(461, { labels: ["ready-for-gate", "release-urgent"] }),
    clinicalA(462, { labels: ["ready-for-gate", "release-remediation"] }),
  ])));
  assert.equal(soloUrgent.ok, true, "an urgent PR may release with remediation PRs");
  assert.equal(soloUrgent.counts.urgent, 1);
}

// ---- Step 2j again: recorded codes name every domain the landed diff has ----------------------------
{
  // Codex on #317: the batch's domain and high-risk clinical count come from the recorded reason codes, so a high-risk
  // attestation whose (older or incomplete) codes miss a domain the landed files have fails closed.
  const spread = (specs) => specs.map((spec, index) => ({ ...spec, start: minutes("2026-09-27T08:00:00Z", index * 30) }));
  const recode = (pr, reasonCodes) => (responses) => {
    for (const [index, key] of [[0, PRIMARY], [1, VERIFICATION]]) {
      const comment = responses[`${ROOT}/issues/${pr}/comments`].find((item) => item.id === pr * 10 + index);
      const { risk } = JSON.parse(comment.body.slice(comment.body.indexOf("```json") + 7, comment.body.lastIndexOf("```")));
      resignComment(responses, pr, index, key, { risk: { ...risk, reasonCodes: reasonCodes(risk.reasonCodes) } });
    }
    repass(responses, pr);
  };
  // Without the check, #511 counted as neutral and the batch with a release-control PR verified unmixed.
  const hiddenMix = await expectReason("CHAIN_RISK_UNDERSTATED", {
    fixture: batch(spread([clinicalA(511), releaseControl(512)])),
    mutate: recode(511, () => ["EXPLICIT_HIGH_RISK"]),
  }, "a clinical PR recorded with no clinical code, batched with a release-control PR");
  assert.equal(hiddenMix.failure.pr, 511);
  assert.match(hiddenMix.summary, /records no clinical risk/);
  // Without the check, #522 did not count toward M=1 and two high-risk clinical PRs verified.
  await expectReason("CHAIN_RISK_UNDERSTATED", {
    fixture: batch(spread([clinicalA(521), clinicalA(522)])),
    policy: { ...BATCH_POLICY, maxHighRiskClinical: 1 },
    mutate: recode(522, () => ["EXPLICIT_HIGH_RISK"]),
  }, "a high-risk clinical PR recorded without a clinical code under M=1");
  const wrongDomain = await expectReason("CHAIN_RISK_UNDERSTATED", {
    fixture: batch(spread([releaseControl(531)])),
    mutate: recode(531, () => ["CLINICAL_EVIDENCE_CHANGE"]),
  }, "a release-control PR recorded as clinical");
  assert.match(wrongDomain.summary, /records no release-control risk/);
  // Recorded codes may name more than the re-classification finds within a domain...
  const { chain: broader } = await run(batch(spread([clinicalA(541)])), {
    mutate: recode(541, (codes) => [...codes, "CLINICAL_EVIDENCE_CHANGE"]),
  });
  assert.equal(broader.ok, true, broader.summary);
  assert.equal(broader.entries[0].domain, "clinical");
  // ...but a recorded second domain makes the entry mixed (fail toward full review).
  const recordedBoth = await expectReason("BATCH_DOMAIN_MIXED", {
    fixture: batch(spread([clinicalA(542)])),
    mutate: recode(542, (codes) => [...codes, "RELEASE_CONTROL_CHANGE"]),
  }, "recorded codes that name both domains");
  assert.deepEqual(recordedBoth.entries[0].domains, ["clinical", "release-control"]);
}

// ---- Malformed inputs fail closed ------------------------------------------------------------------
assert.equal(verifyPromotionChain({ facts: null, publicKeys: PUBLIC_KEYS }).reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
assert.equal(verifyPromotionChain({ facts: { schema: "x" }, publicKeys: PUBLIC_KEYS }).reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
{
  clearPromotionChainCache();
  const facts = await loadPromotionChainFacts(fakeApi(baseline.responses), { repository: REPO, mainSha: baseline.M, promotionHeadSha: baseline.P });
  assert.equal(verifyPromotionChain({ facts, publicKeys: PUBLIC_KEYS, policy: { maxPrs: 0 } }).reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
  assert.equal(verifyPromotionChain({ facts, publicKeys: {} }).reasonCode, "CHAIN_ATTESTATION_MISSING", "no configured keys verify nothing");
  const noCommits = structuredClone(facts);
  delete noCommits.commits[baseline.heads[102].squash];
  assert.equal(verifyPromotionChain({ facts: noCommits, publicKeys: PUBLIC_KEYS }).reasonCode, "CHAIN_EVIDENCE_UNAVAILABLE");
}

console.log("promotion chain tests passed");
