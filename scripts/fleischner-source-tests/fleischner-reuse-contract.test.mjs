import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FLEISCHNER_HISTORICAL_HEAD, verifyFleischnerReuseInputs } from "../lib/fleischner-reuse-contract.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const audit = "scripts/audit-fleischner-primary-source.mjs";
const calculator = "src/components/calculators/Fleischner.jsx";
const registry = "ops/hermes/radulator/skills/radulator-operations/references/guideline-versions.json";
const declaration = "\nexport { validateManifest, validateCalculatorSource };\n";
const paths = [
  audit, calculator, registry, "scripts/source-audit-manifest.json", "scripts/jsx-loader.mjs", "scripts/register-jsx-loader.mjs",
  "scripts/fleischner-live-refresh.mjs", "scripts/audit-fleischner-nlm-pinned-source.test.mjs",
  "scripts/lib/ncbi-fetch.mjs", "scripts/release-policy.mjs", "docs/evidence/fleischner-2017-nlm-table-pins.json",
  "docs/evidence/fleischner-2017-reviewed-evidence.json", "tests/fixtures/compute/fleischner.json", "package.json", "package-lock.json",
];

function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

test("bind the selected Git commit, re-execute reviewed vectors, and deny changed evidence", async () => {
  const root = mkdtempSync(join(tmpdir(), "fleischner-input-contract-"));
  const source = name => join(root, name);
  function save(name, contents) {
    mkdirSync(dirname(source(name)), { recursive: true });
    writeFileSync(source(name), contents);
  }
  function commit() {
    git(root, "add", "--", ...paths);
    git(root, "-c", "user.name=Input test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
      "commit", "--allow-empty", "-qm", "test candidate");
    return git(root, "rev-parse", "HEAD").trim();
  }
  try {
    git(root, "init", "-q");
    let historicAvailable = true;
    try { git(repo, "cat-file", "-e", FLEISCHNER_HISTORICAL_HEAD + "^{commit}"); }
    catch { historicAvailable = false; }
    if (!historicAvailable && paths.some(path => !existsSync(join(repo, path)))) {
      const result = await verifyFleischnerReuseInputs({ root: repo, head: git(repo, "rev-parse", "HEAD").trim() });
      assert.equal(result.eligible, false, "cannot reuse an unavailable corpus from a shallow checkout");
      assert.ok(result.reason);
      return;
    }
    for (const path of paths) {
      const historicalPath = path === "scripts/fleischner-live-refresh.mjs"
        ? "scripts/audit-fleischner-primary-source.test.mjs" : path;
      const raw = historicAvailable ? git(repo, "show", FLEISCHNER_HISTORICAL_HEAD + ":" + historicalPath) : readFileSync(join(repo, path), "utf8");
      save(path, path === audit && !raw.endsWith(declaration) ? raw + declaration : raw);
    }
    symlinkSync(join(repo, "node_modules"), source("node_modules"), "dir");
    const baseline = commit();
    const result = await verifyFleischnerReuseInputs({ root, head: baseline });
    const unsupportedPlatform = result.reason === "unverified native parser platform";
    if ((historicAvailable && !unsupportedPlatform) || result.eligible) {
      assert.equal(result.eligible, true, result.reason);
      assert.equal(result.historicalHead, FLEISCHNER_HISTORICAL_HEAD);
      assert.equal(result.head, baseline);
      assert.equal(result.executedVectors, 113);
      assert.equal(result.claimIds.length, 12);
      assert.equal(result.implementationInvariantIds.length, 4);
      assert.equal(result.locatorAssertionCount, 27);
      assert.equal(result.requiredSnippetCount, 37);
      const { Fleischner } = await import(pathToFileURL(source(calculator)).href);
      const compute = Fleischner.compute;
      try {
        Fleischner.compute = () => { throw new Error("injected runtime regression"); };
        await assert.rejects(verifyFleischnerReuseInputs({ root, head: baseline }), /injected runtime regression/);
      } finally {
        Fleischner.compute = compute;
      }
      assert.equal(result.reviewedVectorDigest, "4f15e698faca2a32ebc28830ef6b94483249910d725148af4f8eb0695c0e08c8");
    } else {
      // A shallow checkout may only contain a genuinely newer audit or parser, and thus
      // cannot reconstruct the old test corpus. It must never obtain the historical verdict.
      assert.equal(result.eligible, false);
      assert.ok(result.reason, "expected a concrete input or platform mismatch");
    }

    const record = JSON.parse(readFileSync(source(registry)));
    record.records.push({ calculator_id: "unrelated-test-calculator", added: true });
    save(registry, JSON.stringify(record));
    const lock = JSON.parse(readFileSync(source("package-lock.json")));
    lock.packages["node_modules/unrelated-test-tool"] = { version: "1.0.0" };
    save("package-lock.json", JSON.stringify(lock));
    const unrelated = commit();
    const unaffected = await verifyFleischnerReuseInputs({ root, head: unrelated });
    assert.equal(unaffected.eligible, result.eligible, unaffected.reason);
    assert.equal((await verifyFleischnerReuseInputs({ root, head: baseline })).eligible, false);

    const rejects = async (name, update) => {
      const content = readFileSync(source(name), "utf8");
      save(name, update(content));
      const changed = commit();
      assert.equal((await verifyFleischnerReuseInputs({ root, head: changed })).eligible, false, name);
      git(root, "reset", "--hard", "-q", unrelated);
    };
    await rejects(calculator, raw => raw + "\n// Changed candidate implementation\n");
    await rejects(audit, raw => raw.replace("function validateManifest(", "function changedManifest("));
    await rejects("scripts/fleischner-live-refresh.mjs", raw => raw + "\n// Changed source assertion\n");
    await rejects("scripts/jsx-loader.mjs", raw => raw + "\n// Changed loader\n");
    await rejects("docs/evidence/fleischner-2017-nlm-table-pins.json", raw => raw + " ");
    await rejects("tests/fixtures/compute/fleischner.json", raw => raw + " ");
    await rejects(registry, raw => {
      const data = JSON.parse(raw);
      data.records.push(data.records.find(item => item.calculator_id === "fleischner"));
      return JSON.stringify(data);
    });
    await rejects("package-lock.json", raw => {
      const data = JSON.parse(raw);
      data.packages["node_modules/pdfjs-dist/node_modules/@napi-rs/canvas"] = { version: "9.0.0" };
      return JSON.stringify(data);
    });
    rmSync(source("node_modules"));
    const parser = "node_modules/pdfjs-dist";
    const metadata = JSON.parse(readFileSync(join(repo, parser, "package.json")));
    metadata.exports = { "./legacy/build/pdf.mjs": { require: "./legacy/build/pdf.mjs", import: "./replaced.mjs" } };
    save(parser + "/package.json", JSON.stringify(metadata));
    mkdirSync(source(parser + "/legacy/build"), { recursive: true });
    symlinkSync(join(repo, parser, "legacy/build/pdf.mjs"), source(parser + "/legacy/build/pdf.mjs"));
    assert.equal((await verifyFleischnerReuseInputs({ root, head: unrelated })).eligible, false);
    rmSync(source("node_modules"), { recursive: true });
    symlinkSync(join(repo, "node_modules"), source("node_modules"), "dir");
    save("scripts/package.json", '{"type":"commonjs"}');
    assert.equal((await verifyFleischnerReuseInputs({ root, head: unrelated })).eligible, false);
    rmSync(source("scripts/package.json"));
    writeFileSync(source(calculator), "uncommitted change");
    assert.equal((await verifyFleischnerReuseInputs({ root, head: unrelated })).eligible, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
