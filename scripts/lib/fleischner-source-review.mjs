import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { verifyOrRefresh } from "../verify-fleischner-source-reuse.mjs";
import { verifyFleischnerHistoricalEvidence } from "./fleischner-signed-evidence.mjs";

const repository = "momomojo/Radulator";
const originalRelease = "4af18a2a95b66a316a72f90b699e8953106661c5";
const api = "https://api.github.com/repos/" + repository;
const guideline = "https://file.solunum.org.tr/docs/akcigerkanseri-Fleischner2017.pdf";
const receiptFile = "docs/evidence/fleischner-2017-source-receipt.json";
const reviewFiles = [
  receiptFile, "scripts/audit-fleischner-primary-source.test.mjs", "scripts/fleischner-live-refresh.mjs",
  "scripts/lib/fleischner-source-review.mjs", "scripts/lib/fleischner-signed-evidence.mjs",
  "scripts/lib/fleischner-reuse-contract.mjs", "scripts/verify-fleischner-source-reuse.mjs",
  "scripts/release-policy.mjs",
];
const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const json = path => JSON.parse(readFileSync(path, "utf8"));
const isSha = value => /^[a-f0-9]{40}$/.test(value ?? "");

async function retrieve(url, type) {
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { "User-Agent": "Radulator-Fleischner-primary-source-audit/1", Accept: type },
  });
  assert.equal(response.url, url, "unexpected source URL");
  assert.equal(response.status, 200, "source request failed at " + url + " HTTP " + response.status);
  assert.equal(response.headers.get("content-type")?.split(";")[0], type, "unexpected source type");
  return response;
}

// On the first source migration the protected base has no receipt. Require the
// original deployed parent and authenticate the job independently against GitHub.
// This verifies provenance only. Approval of this PR still requires both judges.
export function verifyFirstReview(receipt, { artifact, check }) {
  const { provenance } = receipt;
  assert.equal(provenance.merge, originalRelease);
  assert.equal(provenance.repository, repository);
  assert.equal(artifact.id, provenance.artifact.id);
  assert.equal(artifact.name, provenance.artifact.name);
  assert.equal(artifact.digest, provenance.artifact.digest);
  assert.equal(artifact.expired, false);
  assert.equal(artifact.workflow_run.id, provenance.source_job.workflow_run_id);
  assert.equal(artifact.workflow_run.head_sha, provenance.head);
  assert.equal(artifact.workflow_run.repository_id, provenance.repository_id);
  assert.equal(artifact.workflow_run.head_repository_id, provenance.repository_id);
  assert.equal(check.id, 144791583534);
  assert.equal(check.name, "Radulator Release App Gate");
  assert.equal(check.app.id, provenance.release_check.app_id);
  assert.equal(check.head_sha, provenance.head);
  assert.equal(check.status, "completed");
  assert.equal(check.conclusion, "success");
  assert.deepEqual(JSON.parse(check.output.text), provenance.release_check.result);
}

async function authenticateRelease(receipt) {
  assert.equal(git("rev-parse", originalRelease + "^{tree}"), receipt.provenance.tree);
  assert.equal(git("rev-parse", originalRelease + "^2"), receipt.provenance.head);
  const [artifact, check] = await Promise.all([
    retrieve(api + "/actions/artifacts/15760016120", "application/json"),
    retrieve(api + "/check-runs/144791583534", "application/json"),
  ]);
  verifyFirstReview(receipt, { artifact: await artifact.json(), check: await check.json() });
}

export async function verifyGuideline(bytes) {
  assert.equal(bytes.length, 1984583, "guideline length");
  assert.equal(createHash("sha256").update(bytes).digest("hex"),
    "1071a1b8d3ea1f1303c97a1f0e9e875b1c1ee8178f0ade76cc312c64ebc67db6", "guideline digest");
  const audit = await import("../audit-fleischner-primary-source.mjs");
  const manifest = json("docs/evidence/fleischner-2017-reviewed-evidence.json");
  const fixture = json("tests/fixtures/compute/fleischner.json");
  const claims = manifest.payload.claims.map(claim => ({
    ...claim, source_text_assertions: claim.source_text_assertions.filter(item => item.artifact_id === "guideline-vor-pdf"),
  })).filter(claim => claim.source_text_assertions.length);
  const texts = await audit.extractPdfPageTexts(bytes, [2, 3, 4, 7, 8, 9, 10, 12, 13]);
  const bindings = audit.verifyLiteralSourceBindings(claims, texts, {
    expectedClaimIds: claims.map(claim => claim.id), fixtureCases: fixture.cases,
  });
  assert.equal(bindings.length, 8);
  const locators = bindings.flatMap(binding => binding.locator_assertions);
  assert.equal(locators.length, 17);
  assert.equal(locators.reduce((count, locator) => count + locator.required_snippet_count, 0), 23);
  const tables = audit.verifyPinnedNlmTables(json(audit.PINNED_NLM_TABLES_PATH));
  const comparisons = audit.verifyPinnedNlmPrimaryComparison(tables, texts);
  assert.deepEqual(comparisons.map(row => row.compared_cells), [12, 6]);
  console.log("Current corrected guideline verified at " + guideline + " (9 pages, 17 locator checks, 18 table cells).");
}

export function sourceReviewMode(env, policy = policyFor) {
  if (env.GITHUB_EVENT_NAME !== "pull_request" || env.GITHUB_REPOSITORY !== repository ||
      !["main", "develop"].includes(env.GITHUB_BASE_REF) || env.RADULATOR_SOURCE_REFRESH === "1" ||
      !isSha(env.BASE_SHA) || !isSha(env.HEAD_SHA)) return "refresh";
  if (typeof policy === "function") policy = policy(env);
  if (policy === "equal") return "protected";
  if (policy === "deployed" && env.GITHUB_BASE_REF === "develop") return "deployed";
  if (policy === "original" && env.BASE_SHA === originalRelease && env.GITHUB_BASE_REF === "main") return "establish";
  return "refresh";
}

// The first alignment adopts the already reviewed production tree. No file
// on the topic may differ from the current protected main, even outside this audit.
export function deployedTreeMatches(env, main, parents, headTree, mainTree) {
  return env.GITHUB_BASE_REF === "develop" && isSha(main) && isSha(mainTree) &&
    env.GITHUB_HEAD_REF === "release/align-develop-" + main && parents === main && headTree === mainTree;
}

function policyFor(env) {
  const { BASE_SHA: base, HEAD_SHA: head } = env;
  if (!isSha(base) || !isSha(head)) return "changed";
  try {
    git("merge-base", "--is-ancestor", base, head);
  } catch (error) {
    if (error.status === 1) return "changed";
    throw error;
  }
  if (base === originalRelease) return "original";
  if (env.GITHUB_BASE_REF === "develop" && env.GITHUB_HEAD_REF?.startsWith("release/align-develop-")) {
    const main = git("rev-parse", "refs/remotes/origin/main");
    if (deployedTreeMatches(env, main, git("show", "-s", "--format=%P", head),
      git("rev-parse", head + "^{tree}"), git("rev-parse", main + "^{tree}"))) return "deployed";
    return "changed";
  }
  const snapshot = ref => git("ls-tree", "-r", ref, "--", ...reviewFiles);
  const trusted = snapshot(base);
  if (trusted.split("\n").length !== reviewFiles.length ||
      !trusted.split("\n").every(row => row.startsWith("100644 blob "))) return "changed";
  return trusted === snapshot(head) ? "equal" : "changed";
}

export async function runSourceReview(env) {
  const mode = sourceReviewMode(env);
  if (mode === "refresh") {
    await import("../fleischner-live-refresh.mjs");
    return 0;
  }
  const receipt = json(receiptFile);
  const evidence = verifyFleischnerHistoricalEvidence(receipt);
  if (mode === "establish") await authenticateRelease(receipt);
  if (mode === "deployed") {
    const main = git("rev-parse", "refs/remotes/origin/main");
    const response = await retrieve("https://radulator.com/releases/" + main + ".json", "application/json");
    assert.deepEqual(await response.json(), { schema: "radulator-release/v1", sha: main });
  }
  return verifyOrRefresh({
    root: process.cwd(), head: env.HEAD_SHA, historical: () => evidence,
    corroborate: async () => {
      const response = await retrieve(guideline, "application/pdf");
      await verifyGuideline(Buffer.from(await response.arrayBuffer()));
    },
  });
}
