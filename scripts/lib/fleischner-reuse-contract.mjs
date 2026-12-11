// Clinical evidence from the protected #351 candidate. The caller authenticates that
// historical source audit independently before using this current-commit verification.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire, register } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

export const FLEISCHNER_HISTORICAL_HEAD = "bc56ce895e5c387dbc66926a47818afbdd40aa1a";

const AUDIT = "scripts/audit-fleischner-primary-source.mjs";
const MANIFEST = "docs/evidence/fleischner-2017-reviewed-evidence.json";
const TABLES = "docs/evidence/fleischner-2017-nlm-table-pins.json";
const FIXTURE = "tests/fixtures/compute/fleischner.json";
const CALCULATOR = "src/components/calculators/Fleischner.jsx";
const REGISTRY = "ops/hermes/radulator/skills/radulator-operations/references/guideline-versions.json";
const SELECTION = "scripts/source-audit-manifest.json";
const DECLARATION = "\nexport { validateManifest, validateCalculatorSource };\n";
const HISTORICAL_DIGESTS = Object.freeze({
  "scripts/audit-fleischner-primary-source.mjs": "89412a18504a8d48012d6d1aceca5996c06123f098c8e7edf32db06499fcbf5a",
  "scripts/fleischner-live-refresh.mjs": "bdb070473c3f0c681af779b50b643f06174ee416a1d6b6421f6fa41fef6a6d7e",
  "scripts/audit-fleischner-nlm-pinned-source.test.mjs": "183ba5ff98222f70ff2e913e17b0161c6e18e83553a36b5cdec4ef3cbb940a55",
  "scripts/lib/ncbi-fetch.mjs": "babe10cda1416b66e67d105dd7b7053dabdfb1e6f02b3e1eacbf412b202c608b",
  "scripts/release-policy.mjs": "d867c0a742aa813f8d8e8a81df184587705ef00e27febcdafde8363b349c3d10",
  "scripts/register-jsx-loader.mjs": "6ab244c459f1ff75b7a152c77d5c32b14b7881f38cda956e7fb0ad339467c1a7",
  "scripts/jsx-loader.mjs": "6d52a39ca2c0d168819eaae645051db41258ca0a8178560b3c49f85ad7839e1f",
  "src/components/calculators/Fleischner.jsx": "fe28b38dce038d4055a280b8e2b25751817954baf69d3a552582d609f8998d25",
  "docs/evidence/fleischner-2017-reviewed-evidence.json": "024f53e38d81836dff9b764123196adfbd6c3703a3307e02a8fb52d3ab30b293",
  "docs/evidence/fleischner-2017-nlm-table-pins.json": "f87a91b6db1baa197931041daba0c859b12895c084d1d650eb1c6d3a9dc6e41c",
  "tests/fixtures/compute/fleischner.json": "016b725ef0f69effa89667d3b4829dff3e94d15c9d46f82c94bf6cc892731af8",
});
const SCOPED_DIGEST = "4879800e1d06e70bf2a357cabd01aad97b0bff9cf6486d704e853ef193ddd39a";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

// pdfjs-dist has just one external package dependency on this protected revision, the
// canvas package with its optional platform binaries. Include every possible nested copy
// under that closure so a new or shadowing transitive dependency invalidates the record.
const parserPackage = name => /^(?:pdfjs-dist$|@napi-rs\/canvas(?:$|-))/.test(name);
const parserLocation = name => /^node_modules\/(?:pdfjs-dist(?:$|\/)|@napi-rs\/canvas(?:$|[-/]))/.test(name);

function manifestSettings(pkg) {
  const settings = { ...pkg };
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    if (settings[field]) settings[field] = Object.fromEntries(Object.entries(pkg[field]).filter(([name]) => parserPackage(name)));
  }
  if (settings.scripts) settings.scripts = Object.fromEntries(Object.entries(settings.scripts).filter(([name]) =>
    /^(?:(?:pre|post)?(?:install|prepare|pack|publish|test:source-audits)|preinstall|dependencies)$/.test(name)));
  return settings;
}

function scopedInputs(files) {
  const pkg = JSON.parse(files.get("package.json"));
  const { packages, ...lockHeader } = JSON.parse(files.get("package-lock.json"));
  assert.equal(lockHeader.lockfileVersion, 3, "unrecognized dependency lock");
  const registry = JSON.parse(files.get(REGISTRY));
  const { audits, ...selection } = JSON.parse(files.get(SELECTION));
  const { records, ...registryPolicy } = registry;
  const clinicalRecords = records.filter(record => record.calculator_id === "fleischner");
  assert.equal(clinicalRecords.length, 1, "ambiguous Fleischner registry entry");
  const clinicalAudits = audits.filter(item =>
    item.id === "fleischner" || item.id === "fleischner-nlm-pinned" || item.registry_ids?.includes("fleischner"));
  // Other registry rows, calculator file globs and unrelated audit selections do not feed
  // either the clinical manifest or the authenticated original source assertions.
  return {
    registryPolicy, clinicalRecords, clinicalAudits,
    selector: {
      schema: selection.schema, registry_path: selection.registry_path, default_command: selection.default_command,
      trusted_exact_head_check: selection.trusted_exact_head_check,
    },
    pkg: manifestSettings(pkg),
    lock: {
      lockHeader, root: manifestSettings(packages[""]),
      parser: Object.fromEntries(Object.entries(packages).filter(([path]) => parserLocation(path))),
    },
  };
}

function git(root, args) {
  return execFileSync("git", ["--no-replace-objects", "-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function loadBoundFiles(root, head) {
  assert.match(head, /^[0-9a-f]{40}$/, "invalid commit");
  assert.equal(git(root, ["rev-parse", "HEAD^{commit}"]).trim(), head, "candidate checkout changed");
  const paths = [...Object.keys(HISTORICAL_DIGESTS), REGISTRY, SELECTION, "package.json", "package-lock.json"];
  const tree = git(root, ["ls-tree", "-rz", head, "--", ...paths]);
  const files = new Map();
  for (const entry of tree.split("\0").filter(Boolean)) {
    const [mode, object, path] = entry.match(/^(100(?:644|755)) blob ([0-9a-f]{40})\t([^\t\n]+)$/)?.slice(1) || [];
    assert.ok(mode && paths.includes(path), "nonregular clinical input");
    const absolute = join(root, path);
    assert.equal(realpathSync(absolute), absolute, "indirect input " + path);
    const bytes = readFileSync(absolute);
    const blob = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    assert.equal(blob, object, "working file does not match commit: " + path);
    if (Object.hasOwn(HISTORICAL_DIGESTS, path)) {
      let original = bytes;
      if (path === AUDIT) {
        const suffix = Buffer.from(DECLARATION);
        assert.ok(bytes.subarray(-suffix.length).equals(suffix), "original audit's local validators unavailable");
        original = bytes.subarray(0, -suffix.length);
      }
      assert.equal(sha256(original), HISTORICAL_DIGESTS[path], "reviewed source input changed: " + path);
    }
    files.set(path, bytes);
  }
  assert.equal(files.size, paths.length, "reviewed input missing");
  for (const extra of [".npmrc", "npm-shrinkwrap.json", ...["scripts", "scripts/lib", "src", "src/components", "src/components/calculators"]
    .flatMap(dir => [join(dir, "package.json"), join(dir, "node_modules")])]) {
    // Include dangling symlinks in the check for unreviewed resolution paths.
    assert.equal(lstatSync(join(root, extra), { throwIfNoEntry: false }), undefined, "unexpected resolution path: " + extra);
  }
  const computed = sha256(JSON.stringify(canonical(scopedInputs(files))));
  assert.equal(computed, SCOPED_DIGEST, "registry, audit selection or parser dependency changed");
  return files;
}

const loaded = path => pathToFileURL(path).href;

// Digests of the npm-distributed files. For canvas these cover all files (including
// the native platform binding) from tarballs verified against the historic lock's SRI.
const CANVAS_PACKAGE = "73de9afac1ec6f9d67dffdd6e81f0d84c54279703a6ea727868d0210cac6abc4";
const NATIVE_CANVAS = {
  "darwin-arm64": "0a7e93772e0a231c4b6ba1638d66a6f294f27f65afe2786aab48f107a783fe24",
  "linux-x64-gnu": "bfbb40995c8803faf730259da9aa7ad911eb0cda76dceee3ea3dbd5322e0e845",
};

function checkCanvasPackage(directory, pin) {
  const files = readdirSync(directory).sort().map(name => {
    const file = join(directory, name);
    assert.ok(lstatSync(file).isFile(), "unexpected native parser dependency layout");
    return [name, sha256(readFileSync(file))];
  });
  assert.equal(sha256(JSON.stringify(files)), pin, "installed canvas package changed");
}

function verifyInstalledParser(directory) {
  const modules = join(directory, "node_modules");
  const parser = createRequire(join(directory, AUDIT)).resolve("pdfjs-dist/legacy/build/pdf.mjs");
  assert.equal(realpathSync(parser), realpathSync(join(modules, "pdfjs-dist/legacy/build/pdf.mjs")), "unexpected parser resolution");
  assert.equal(sha256(readFileSync(parser)), "081d3b6f426d38a8029766f8839f505e9cbf2c81a71d62c26eada142e6c21ae4",
    "installed parser code changed");
  const parserManifest = readFileSync(join(modules, "pdfjs-dist/package.json"));
  assert.equal(sha256(parserManifest), "5e6d65964f1d770b4976dedff1f739d08879032bb61a70d3ff692a1fe379cb49",
    "installed parser package metadata changed");
  const worker = new URL("./pdf.worker.mjs", pathToFileURL(realpathSync(parser)));
  assert.equal(sha256(readFileSync(worker)), "5e9f76bd5e65fbd1602b29fc50e50490aeeacd34a715b2282b73f7e8029242e0",
    "installed parser worker changed");
  const version = JSON.parse(parserManifest).version;
  assert.ok(!process.env.NAPI_RS_NATIVE_LIBRARY_PATH && !process.env.NAPI_RS_FORCE_WASI, "native parser override");
  const platform = process.platform + "-" + process.arch +
    (process.platform === "linux" && process.report.getReport().header.glibcVersionRuntime ? "-gnu" : "");
  assert.ok(Object.hasOwn(NATIVE_CANVAS, platform), "unverified native parser platform");
  const canvas = createRequire(parser).resolve("@napi-rs/canvas");
  const canvasRoot = join(modules, "@napi-rs/canvas");
  assert.equal(realpathSync(canvas), realpathSync(join(canvasRoot, "index.js")), "unexpected canvas resolution");
  checkCanvasPackage(canvasRoot, CANVAS_PACKAGE);
  const nativePackage = "@napi-rs/canvas-" + platform;
  const binary = createRequire(canvas).resolve(nativePackage);
  const nativeRoot = join(modules, nativePackage);
  assert.equal(realpathSync(binary), realpathSync(join(nativeRoot, "skia." + platform + ".node")), "unexpected native parser resolution");
  checkCanvasPackage(nativeRoot, NATIVE_CANVAS[platform]);
  return version;
}

export async function verifyFleischnerReuseInputs({ root, head }) {
  let directory, files, installedVersion;
  try {
    directory = realpathSync(root);
    files = loadBoundFiles(directory, head);
    installedVersion = verifyInstalledParser(directory);
  } catch (error) {
    return { eligible: false, reason: String(error.message || error).split("\n")[0] };
  }
  const json = path => JSON.parse(files.get(path));
  const audit = await import(loaded(join(directory, AUDIT)));
  register(loaded(join(directory, "scripts/jsx-loader.mjs")), import.meta.url);
  const { Fleischner } = await import(loaded(join(directory, CALCULATOR)));
  const manifest = json(MANIFEST);
  const fixture = json(FIXTURE);
  const registry = json(REGISTRY);
  audit.verifyPinnedNlmTables(json(TABLES));
  const { reviewedVectorDigest, claimIds, implementationInvariantIds, locatorAssertionCount, requiredSnippetCount } =
    audit.validateManifest(manifest, fixture, registry);
  audit.validateCalculatorSource(files.get(CALCULATOR).toString("utf8"));
  assert.deepEqual(Object.keys(fixture).sort(), ["calculatorId", "calculatorName", "cases", "version"]);
  assert.equal(fixture.version, "fleischner-2017-primary-guideline-and-measurement-statement");
  assert.equal(Fleischner.id, fixture.calculatorId);
  assert.equal(Fleischner.guidelineVersion, "Fleischner 2017");
  assert.equal(fixture.cases.length, 113);
  for (const vector of fixture.cases) {
    assert.deepEqual(Object.keys(vector).sort(), ["expect", "id", "inputs"]);
    audit.assertFixtureExpectation(Fleischner.compute({ ...vector.inputs }), vector.expect, "fleischner/" + vector.id);
  }
  // Check the same worktree and commit again after executing the candidate assertions.
  const rechecked = loadBoundFiles(directory, head);
  assert.ok(isDeepStrictEqual(files, rechecked), "clinical inputs changed during verification");
  return {
    eligible: true, historicalHead: FLEISCHNER_HISTORICAL_HEAD, head, executedVectors: fixture.cases.length,
    reviewedVectorDigest, claimIds, implementationInvariantIds, locatorAssertionCount, requiredSnippetCount,
    parserVersion: installedVersion, nodeVersion: process.version,
  };
}
