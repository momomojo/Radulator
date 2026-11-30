import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { ATTESTATION_MARKER, evaluateGate, requiredCiForPullRequest, validateCiPolicy } from "./independent-review-gate.mjs";
import { ATTESTATION_SCHEMA, canonicalJson, digest } from "./release-policy.mjs";
import {
  loadRecoveryProof,
  recoveryApprovalMarker,
  recoveryApprovalStillMatches,
  recoveryMatchesPullRequest,
  verifyRecoveryComposition,
} from "./release-recovery-composition.mjs";

const workflowPath = ".github/workflows/e2e-tests.yml";
const calculatorPath = "src/components/calculators/ContrastDosing.jsx";
const workflow = `name: E2E Tests
jobs:
  smoke-tests:
    runs-on: ubuntu-latest
    steps:
      - run: npm run test:smoke
  targeted-tests:
    runs-on: ubuntu-latest
    steps:
      - run: npm run test:calculator
  full-tests:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
  source-audits:
    runs-on: ubuntu-latest
    steps:
      - run: npm run test:source-audits
`;

function fixture(t, { toolingPatch, clinicalPatch, baseWorkflow = workflow } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "radulator-recovery-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  function commit(message, files) {
    for (const [pathname, value] of Object.entries(files)) {
      const file = join(cwd, pathname);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, value);
    }
    git("add", ".");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  }

  git("init", "-q");
  git("config", "user.name", "Release fixture");
  git("config", "user.email", "release-fixture@example.invalid");
  git("config", "commit.gpgsign", "false");
  const base = commit("base", {
    [workflowPath]: baseWorkflow,
    [calculatorPath]: "export const renalRule = 44;\n",
    "package-lock.json": '{"version":"0.35.4"}\n',
  });
  const tooling = commit("tooling", toolingPatch ?? {
    [workflowPath]: workflow.replaceAll(
      /^ {2}(smoke-tests|targeted-tests|full-tests):\n {4}runs-on: ubuntu-latest$/gm,
      "  $1:\n    runs-on: ubuntu-24.04",
    ),
    "package-lock.json": '{"version":"0.35.5"}\n',
  });
  git("switch", "-q", "--detach", base);
  const clinical = commit("clinical", clinicalPatch ?? {
    [calculatorPath]: "export const renalRule = 45;\n",
  });
  if (!toolingPatch && !clinicalPatch) git("merge", "--no-ff", "-qm", "combine", tooling);
  const candidate = git("rev-parse", "HEAD");
  return { cwd, base, tooling, clinical, candidate, commit, git };
}

test("binds two exact, disjoint component revisions and the exact composed tree", (t) => {
  const data = fixture(t);
  const report = verifyRecoveryComposition(data);
  assert.equal(report.base, data.base);
  assert.equal(report.candidate, data.candidate);
  assert.equal(report.candidateTree, data.git("rev-parse", "HEAD^{tree}"));
  assert.deepEqual(report.tooling.paths, [workflowPath, "package-lock.json"]);
  assert.deepEqual(report.clinical.paths, [calculatorPath]);
  assert.match(report.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(verifyRecoveryComposition(data), report);
});

test("admits only a live authorization for the exact protected production PR and tree", (t) => {
  const { cwd, base, tooling, clinical, candidate } = fixture(t);
  const composition = verifyRecoveryComposition({ cwd, base, tooling, clinical, candidate });
  const now = Date.parse("2026-11-30T20:00:00.000Z");
  const pr = {
    repositoryId: 20,
    repositoryOwnerId: 21,
    repositoryFullName: "owner/Radulator",
    headRepoFullName: "owner/Radulator",
    number: 11,
    baseRef: "main",
    baseSha: base,
    headSha: candidate,
  };
  const expiresAt = "2026-11-30T21:00:00.000Z";
  const authorization = {
    approvalCommentId: 30,
    repositoryId: pr.repositoryId,
    repository: pr.repositoryFullName,
    pr: pr.number,
    base,
    tooling,
    clinical,
    candidate,
    compositionSha256: composition.digest,
    expiresAt,
  };
  const approval = {
    id: authorization.approvalCommentId,
    user: { id: pr.repositoryOwnerId, type: "User" },
    body: recoveryApprovalMarker(authorization),
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
    recoveryUnedited: true,
  };
  const load = (overrides = {}, pull = pr, comments) => {
    const record = { ...authorization, ...overrides };
    return loadRecoveryProof(JSON.stringify(record), pull, {
      comments: comments ?? [{ ...approval, body: recoveryApprovalMarker(record) }], cwd, now,
    });
  };
  const proof = load();
  assert.match(proof.authorizationSha256, /^[0-9a-f]{64}$/);
  const files = [calculatorPath, workflowPath, "package-lock.json"].map((filename) => ({ filename }));
  assert.equal(recoveryMatchesPullRequest(proof, pr, files, now), true);
  assert.equal(recoveryMatchesPullRequest(proof, pr, files.slice(1), now), false);
  assert.equal(recoveryMatchesPullRequest(proof, pr, files, Date.parse(expiresAt)), false);
  assert.equal(load({ expiresAt: new Date(now).toISOString() }), null);
  assert.equal(load({ repositoryId: 23 }), null);
  assert.equal(load({ unexpected: "unreviewed setting" }), null);
  assert.equal(load({ compositionSha256: "a".repeat(64) }), null);
  assert.equal(load({}, { ...pr, number: 12 }), null);
  assert.equal(load({}, { ...pr, headSha: tooling }), null);
  assert.equal(load({}, { ...pr, baseSha: tooling }), null);
  assert.equal(load({}, { ...pr, baseRef: "develop" }), null);
  assert.equal(load({}, { ...pr, headRepoFullName: "fork/Radulator" }), null);
  assert.equal(load({}, pr, []), null);
  assert.equal(load({}, pr, [{ ...approval, user: { id: 99, type: "User" } }]), null);
  assert.equal(load({}, pr, [{ ...approval, body: "Permission revoked" }]), null);
  assert.equal(load({}, pr, [{ ...approval, recoveryUnedited: false }]), null);
  assert.equal(load({}, pr, [{ ...approval, created_at: new Date(now - 1000).toISOString() }]), null);
  assert.equal(recoveryApprovalStillMatches(proof, pr, approval, now), true);
  assert.equal(recoveryApprovalStillMatches(proof, pr, { ...approval, recoveryUnedited: false }, now), false);
  assert.equal(recoveryApprovalStillMatches(proof, pr, undefined, now), false);
  assert.equal(recoveryApprovalStillMatches(proof, pr, approval, Date.parse(expiresAt)), false);
  assert.equal(loadRecoveryProof("{", pr, { cwd, now }), null);
});

test("a recovery hotfix requires five exact CI checks and two fresh signatures over its admission", (t) => {
  const data = fixture(t);
  const composition = verifyRecoveryComposition(data);
  const now = Date.now();
  const earlier = new Date(now - 10000).toISOString();
  const pr = {
    repositoryId: 20, repositoryOwnerId: 21, repositoryFullName: "owner/Radulator",
    headRepoFullName: "owner/Radulator", number: 11, baseRef: "main",
    headSha: data.candidate, baseSha: data.base, headRef: "codex/recovery",
    changedFiles: 3, state: "open", draft: false, labels: ["ready-for-gate"],
    labelsDigest: "0".repeat(64), stateEpoch: { eventId: 1, eventCreatedAt: earlier },
  };
  const files = [calculatorPath, workflowPath, "package-lock.json"]
    .map((filename) => ({ filename, status: "modified", patch: "" }));
  const authorization = {
    approvalCommentId: 30, repositoryId: 20, repository: "owner/Radulator", pr: 11,
    base: data.base, tooling: data.tooling, clinical: data.clinical, candidate: data.candidate,
    compositionSha256: composition.digest, expiresAt: new Date(now + 3600000).toISOString(),
  };
  const makeProof = (admission, updated_at = earlier) => loadRecoveryProof(JSON.stringify(admission), pr, {
    cwd: data.cwd, now, comments: [{
      id: 30, user: { id: 21, type: "User" }, body: recoveryApprovalMarker(admission),
      created_at: updated_at, updated_at, recoveryUnedited: true,
    }],
  });
  const recovery = makeProof(authorization);
  const requiredCi = requiredCiForPullRequest(pr, files);
  assert.deepEqual(requiredCi, [
    "Smoke Tests", "Targeted Calculator Tests", "Full Test Suite",
    "Hermes Release Control Tests", "Clinical Source Audits (exact head)",
  ]);
  const evidence = requiredCi.map((name, index) => ({ id: index + 1, name, completed_at: earlier }));
  const state = { pr, files, recovery, requiredCi, ci: { ok: true, evidence }, reviews: [], publicKeys: {} };
  assert.equal(evaluateGate({ ...state, recovery: null }).reasonCode, "MIXED_TRUST_DOMAIN_CHANGE");
  assert.equal(evaluateGate({ ...state, recovery: structuredClone(recovery) }).reasonCode, "MIXED_TRUST_DOMAIN_CHANGE");
  assert.equal(evaluateGate({ ...state, ci: { ok: true, evidence: evidence.slice(0, 4) } }).reasonCode, "CI_POLICY_MISMATCH");
  const firstRisk = validateCiPolicy(state).risk;
  assert.equal(firstRisk.tier, "high");
  assert.equal(firstRisk.recovery.authorizationSha256, recovery.authorizationSha256);
  assert.equal(evaluateGate(state).reasonCode, "MISSING_JUDGE_ROLE");

  const judges = ["primary", "verification"].map((role) => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const judge = { key_id: role, role, profile: role, model: "gpt-6.2-sol", provider: "openai-codex" };
    state.publicKeys[role] = { role, profile: role, publicKey: publicKey.export({ type: "spki", format: "pem" }) };
    return { judge, privateKey };
  });
  const attest = ({ judge, privateKey }, index, risk, checks) => {
    const record = {
      schema: ATTESTATION_SCHEMA, repository_id: 20, pr: 11,
      head_sha: pr.headSha, base_sha: pr.baseSha, base_ref: pr.baseRef,
      state_epoch: { event_id: pr.stateEpoch.eventId, event_created_at: earlier },
      labels_sha256: pr.labelsDigest, risk, ci: checks, ci_sha256: digest(checks), judge,
      verdict: "PASS", clinical_analysis: "Synthetic recovery fixture only.",
      citations: ["Synthetic source for the fixture"], reviewed_at: new Date(now).toISOString(),
    };
    record.signature = sign(null, Buffer.from(canonicalJson(record)), privateKey).toString("base64");
    return { id: index + 1, body: `${ATTESTATION_MARKER}\n${JSON.stringify(record)}` };
  };
  const firstReviews = judges.map((judge, index) => attest(judge, index, firstRisk, evidence));
  assert.equal(evaluateGate({ ...state, reviews: firstReviews.slice(0, 1) }).reasonCode, "MISSING_JUDGE_ROLE");
  state.reviews = firstReviews;
  const firstPass = evaluateGate(state);
  assert.equal(firstPass.reasonCode, "PASS");

  const newAttempt = evidence.map((job) => ({ ...job, id: job.id + 10 }));
  const rerun = { ...state, ci: { ok: true, evidence: newAttempt } };
  assert.equal(evaluateGate(rerun).reasonCode, "MISSING_JUDGE_ROLE");
  const rerunRisk = validateCiPolicy(rerun).risk;
  const rerunPass = evaluateGate({
    ...rerun, reviews: judges.map((judge, index) => attest(judge, index, rerunRisk, newAttempt)),
  });
  assert.equal(rerunPass.reasonCode, "PASS");
  assert.notEqual(rerunPass.fingerprint, firstPass.fingerprint);
  const revised = makeProof({ ...authorization, expiresAt: new Date(now + 7200000).toISOString() });
  assert.equal(evaluateGate({ ...state, recovery: revised }).reasonCode, "MISSING_JUDGE_ROLE");
});

test("rejects an extra change, a missing component, and a changed component result", (t) => {
  const data = fixture(t);
  const extra = data.commit("extra", { "src/other.js": "export const enabled = true;" });
  assert.throws(() => verifyRecoveryComposition({ ...data, candidate: extra }), /exact composition/);
  assert.throws(() => verifyRecoveryComposition({ ...data, candidate: data.clinical }), /exact composition/);
  data.git("switch", "-q", "--detach", data.candidate);
  const changed = data.commit("replace clinical output", {
    [calculatorPath]: "export const renalRule = 46;\n",
  });
  assert.throws(() => verifyRecoveryComposition({ ...data, candidate: changed }), /exact composition/);
});

test("rejects a mixed component or a modified release test command", (t) => {
  const alteredCi = fixture(t, {
    toolingPatch: { [workflowPath]: workflow.replace("npm test", "npm run test:smoke") },
  });
  assert.throws(() => verifyRecoveryComposition(alteredCi), /only browser runner labels/);
  const alteredAudits = fixture(t, {
    toolingPatch: { [workflowPath]: workflow.replace(
      "  source-audits:\n    runs-on: ubuntu-latest", "  source-audits:\n    runs-on: ubuntu-24.04",
    ) },
  });
  assert.throws(() => verifyRecoveryComposition(alteredAudits), /only browser runner labels/);
  const mixed = fixture(t, {
    clinicalPatch: {
      [calculatorPath]: "export const renalRule = 45;\n",
      "package-lock.json": '{"version":"0.35.6"}\n',
    },
  });
  assert.throws(() => verifyRecoveryComposition(mixed), /clinical component/);
});

test("rejects an unpinned revision and a candidate that did not descend from the stated base", (t) => {
  const data = fixture(t);
  assert.throws(() => verifyRecoveryComposition({ ...data, base: "HEAD~1" }), /40-character/);
  assert.throws(
    () => verifyRecoveryComposition({ ...data, base: data.tooling, candidate: data.clinical }),
    /does not descend/,
  );
});

test("rejects a hidden gitlink even if Git is configured to ignore submodules", (t) => {
  const data = fixture(t);
  data.git("config", "diff.ignoreSubmodules", "all");
  data.git("update-index", "--add", "--cacheinfo", `160000,${data.clinical},unreviewed`);
  data.git("commit", "-qm", "append an unreviewed gitlink");
  const candidate = data.git("rev-parse", "HEAD");
  assert.throws(() => verifyRecoveryComposition({ ...data, candidate }), /regular-file/);
});

test("rejects moving Chromium to a floating or unverified runner image", (t) => {
  const data = fixture(t, {
    toolingPatch: { [workflowPath]: workflow.replace(
      "full-tests:\n    runs-on: ubuntu-latest", "full-tests:\n    runs-on: ubuntu-26.04",
    ) },
  });
  assert.throws(() => verifyRecoveryComposition(data), /supported Chromium runner/);
});

test("rejects a malformed UTF-8 workflow on the base or component", (t) => {
  const data = fixture(t, {
    toolingPatch: {
      [workflowPath]: Buffer.concat([Buffer.from(workflow), Buffer.from([0xff])]),
    },
  });
  assert.throws(() => verifyRecoveryComposition(data), /valid UTF-8/);
});

test("rejects a Git tree that has the same changed files but an extra empty subtree", (t) => {
  const data = fixture(t);
  const gitInput = (input, ...args) =>
    execFileSync("git", args, { cwd: data.cwd, encoding: "utf8", input }).trim();
  const empty = gitInput("", "mktree");
  const root = data.git("ls-tree", data.candidate);
  const alteredTree = gitInput(`${root}\n040000 tree ${empty}\tempty\n`, "mktree");
  const candidate = data.git("commit-tree", alteredTree, "-p", data.candidate, "-m", "extra empty subtree");
  assert.throws(() => verifyRecoveryComposition({ ...data, candidate }), /exact composition/);
});

test("rejects a runner change on a sibling of a named browser job", (t) => {
  const baseWorkflow = workflow.replace(
    "  full-tests:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test",
    "  full-tests:\n    uses: ./.github/workflows/full.yml\n  other_job:\n    runs-on: ubuntu-latest",
  );
  const data = fixture(t, {
    baseWorkflow,
    toolingPatch: { [workflowPath]: baseWorkflow.replace(
      "other_job:\n    runs-on: ubuntu-latest", "other_job:\n    runs-on: ubuntu-24.04",
    ) },
  });
  assert.throws(() => verifyRecoveryComposition(data), /only browser runner labels/);
});
