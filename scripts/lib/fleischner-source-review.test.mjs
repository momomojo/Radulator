import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import "../fleischner-source-tests/fleischner-signed-evidence.test.mjs";
import "../fleischner-source-tests/fleischner-reuse-contract.test.mjs";
import "../fleischner-source-tests/verify-fleischner-source-reuse.test.mjs";
import { deployedTreeMatches, verifyFirstReview, sourceReviewMode, verifyGuideline } from "./fleischner-source-review.mjs";

const receipt = JSON.parse(readFileSync("docs/evidence/fleischner-2017-source-receipt.json"));
const { artifact, release_check: release, source_job: job, head, merge } = receipt.provenance;
const published = {
  artifact: { id: artifact.id, digest: artifact.digest, name: artifact.name, expired: false,
    workflow_run: { id: job.workflow_run_id, head_sha: head, repository_id: 1027532341, head_repository_id: 1027532341 } },
  check: { id: 144791583534, name: "Radulator Release App Gate", status: "completed", conclusion: "success",
    app: { id: release.app_id }, head_sha: head, output: { text: JSON.stringify(release.result) } },
};

test("bootstrap requires independent GitHub artifact, run, App and signed release identity", () => {
  verifyFirstReview(receipt, published);
  for (const mutate of [
    data => data.artifact.digest = "sha256:" + "f".repeat(64),
    data => data.artifact.expired = true,
    data => data.artifact.workflow_run.head_sha = merge,
    data => data.artifact.workflow_run.id++,
    data => data.artifact.workflow_run.repository_id++,
    data => data.check.conclusion = "failure",
    data => data.check.app.id++,
    data => data.check.output.text = "{}",
  ]) {
    const record = structuredClone(published);
    mutate(record);
    assert.throws(() => verifyFirstReview(receipt, record));
  }
});

test("direct, scheduled, forced and changed-policy runs always refresh", () => {
  const pr = { GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "momomojo/Radulator",
    GITHUB_BASE_REF: "main", BASE_SHA: merge, HEAD_SHA: "a".repeat(40) };
  assert.equal(sourceReviewMode(pr, "original"), "establish");
  assert.equal(sourceReviewMode(pr, "equal"), "protected");
  assert.equal(sourceReviewMode(pr, "changed"), "refresh");
  for (const change of [
    { GITHUB_EVENT_NAME: "schedule" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }, { BASE_SHA: "" },
    { GITHUB_REPOSITORY: "other/repository" }, { RADULATOR_SOURCE_REFRESH: "1" }, { HEAD_SHA: "bad" },
  ]) assert.equal(sourceReviewMode({ ...pr, ...change }, () => assert.fail("unexpected policy lookup")), "refresh");
  assert.equal(sourceReviewMode({ ...pr, BASE_SHA: "b".repeat(40) }, "original"), "refresh");
});

test("a drifted guideline response fails before parsing", async () => {
  await assert.rejects(verifyGuideline(Buffer.alloc(1984583)), /guideline digest/);
  await assert.rejects(verifyGuideline(Buffer.alloc(6)), /guideline length/);
});

test("alignment requires an unchanged tree and exactly the production parent", () => {
  const tree = "1".repeat(40);
  const pr = { GITHUB_BASE_REF: "develop", GITHUB_HEAD_REF: "release/align-develop-" + merge };
  assert.equal(deployedTreeMatches(pr, merge, merge, tree, tree), true);
  assert.equal(deployedTreeMatches(pr, merge, merge, head, tree), false);
  assert.equal(deployedTreeMatches(pr, merge, merge + " " + head, tree, tree), false);
  assert.equal(deployedTreeMatches(pr, head, head, tree, tree), false);
  assert.equal(deployedTreeMatches({ ...pr, GITHUB_BASE_REF: "main" }, merge, merge, tree, tree), false);
});
