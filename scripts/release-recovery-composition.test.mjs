import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { verifyRecoveryComposition } from "./release-recovery-composition.mjs";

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
