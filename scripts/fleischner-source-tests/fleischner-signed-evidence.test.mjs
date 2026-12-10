import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { verifyFleischnerHistoricalEvidence } from "../lib/fleischner-signed-evidence.mjs";

const baseline = JSON.parse(readFileSync(new URL(
  "../../docs/evidence/fleischner-2017-source-receipt.json", import.meta.url), "utf8"));

test("authenticates the signed production source job and the original GitHub artifact", () => {
  const evidence = verifyFleischnerHistoricalEvidence();
  assert.equal(evidence.verificationMode, "historical-source-evidence");
  assert.equal(evidence.sourceJobId, 144495853516);
  assert.equal(evidence.sourceResult.stdout_sha256, "31d487f223a593891c9005764bf0dc0f2d416c29e123eed244e7bb1ef944280a");
  assert.match(evidence.sourceResult.pass_line, /3 byte-pinned RSNA-origin Mementos, 27 literal locator assertions/);
  assert.match(evidence.sourceResult.pass_line, /113 executable vectors/);
  assert.equal(evidence.productionMerge, "4af18a2a95b66a316a72f90b699e8953106661c5");
});

for (const [name, change, reason] of [
  ["different approved candidate", r => { r.provenance.head = "c".repeat(40); }, /provenance/],
  ["different release tree", r => { r.provenance.tree = "b".repeat(40); }, /provenance/],
  ["different Actions job", r => { r.provenance.source_job.check_run_id++; }, /provenance/],
  ["different artifact substituted together with its expected digest", r => {
    r.github_artifact_zip_base64 = "";
    r.provenance.artifact.digest = "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  }, /provenance/],
  ["different keys supplied alongside attestations", r => { delete r.judge_public_keys["radulator-primary-v1"]; }, /judge keys/],
  ["missing second role", r => { r.approvals.pop(); }, /both signed/],
  ["one reviewer reused for both roles", r => { r.approvals[1] = structuredClone(r.approvals[0]); }, /quorum/],
  ["signature altered", r => { r.approvals[1].signature = "A".repeat(88); }, /quorum/],
  ["different head signed", r => { r.approvals[1].head_sha = "c".repeat(40); }, /quorum/],
  ["forged job in signed CI", r => { r.approvals[0].ci.find(c => c.name === r.provenance.source_job.name).check_run_id++; }, /verified source job/],
  ["changed artifact bytes", r => { r.github_artifact_zip_base64 = "bm90IHRoZSBzb3VyY2UgcmVzdWx0"; }, /archive digest/],
]) {
  test("rejects " + name, () => {
    const receipt = structuredClone(baseline);
    change(receipt);
    assert.throws(() => verifyFleischnerHistoricalEvidence(receipt), reason);
  });
}
