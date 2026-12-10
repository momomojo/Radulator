import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

import { digest, evaluateAttestationQuorum } from "../release-policy.mjs";

const evidenceFile = new URL("../../docs/evidence/fleischner-2017-source-receipt.json", import.meta.url);

// Independently checked against GitHub PR #351, its merge, deployed tree, release check,
// source job and artifact. The judge keys were checked against the enrolled release host.
const provenanceSha256 = "fc46b6e5accbef71f2551149f1213e8892231911899365278fc98fffb51d9fe3";
const judgeKeysSha256 = "295cd8553061b7e84d61d457dcb0fc7f308098ae53170d78d35d46edfbcb5851";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function sourceResultFromArtifact(encoded, artifact, head) {
  const zip = Buffer.from(encoded, "base64");
  assert.equal("sha256:" + sha256(zip), artifact.digest, "GitHub source-audit archive digest mismatch");

  // This is one immutable, authenticated ZIP, not a generic archive reader. The member
  // boundaries and uncompressed digest were recorded from its directory during collection.
  const member = artifact.result_member;
  const compressed = zip.subarray(member.deflate_offset, member.deflate_offset + member.compressed_length);
  const bytes = inflateRawSync(compressed, { maxOutputLength: member.length });
  assert.equal(sha256(bytes), member.sha256, "source-audit results member digest mismatch");
  const results = JSON.parse(bytes);
  assert.equal(results.schema, "radulator-source-audit-results/v1");
  assert.equal(results.head_sha, head);
  assert.equal(results.mode, "all");
  assert.equal(results.summary.ok, true);
  const matches = results.results.filter(row => row.id === "fleischner");
  assert.equal(matches.length, 1, "expected one historical Fleischner result");
  const [result] = matches;
  assert.equal(result.head_sha, head);
  assert.equal(result.status, "pass");
  assert.equal(result.test, "scripts/audit-fleischner-primary-source.test.mjs");
  return result;
}

// This verifies the historical source observation only. Current input eligibility, clinical
// vectors and release authorization are separate decisions made for the current candidate.
export function verifyFleischnerHistoricalEvidence(receipt = JSON.parse(readFileSync(evidenceFile, "utf8"))) {
  assert.equal(receipt.schema, "radulator-fleischner-historical-source-evidence/v1");
  const { provenance, approvals, judge_public_keys: keys } = receipt;
  assert.equal(digest(provenance), provenanceSha256, "unreviewed historical release or CI provenance");
  assert.equal(digest(keys), judgeKeysSha256, "untrusted historical judge keys");
  assert.equal(approvals.length, 2, "historical source observation requires both signed approvals");
  const primary = approvals.find(record => record.judge.role === "primary");
  assert.equal(primary?.risk.tier, "high", "historical approval must bind a high-risk release");
  const { url, ...sourceJob } = provenance.source_job;
  assert.deepEqual(primary.ci.find(check => check.name === sourceJob.name), sourceJob,
    "historical signature does not bind the verified source job");
  const state = {
    repositoryId: provenance.repository_id,
    pr: provenance.pr,
    baseRef: "main",
    headSha: provenance.head,
    baseSha: provenance.base,
    stateEpoch: primary.state_epoch,
    labelsSha256: primary.labels_sha256,
    risk: primary.risk,
    ci: primary.ci,
    ciSha256: primary.ci_sha256,
  };
  const quorum = evaluateAttestationQuorum(approvals, keys, state);
  assert.equal(quorum.ok, true, "invalid historical clinical review quorum: " + quorum.reasonCode);
  for (const record of approvals) {
    assert.equal(digest(record), provenance.approval_comments[record.judge.role].signed_record_sha256,
      "historical signature differs from the published approval");
  }
  const sourceResult = sourceResultFromArtifact(receipt.github_artifact_zip_base64, provenance.artifact, state.headSha);
  return {
    status: "verified",
    verificationMode: "historical-source-evidence",
    historicalHead: provenance.head,
    productionMerge: provenance.merge,
    sourceJobId: sourceJob.check_run_id,
    runId: sourceJob.workflow_run_id,
    sourceJobUrl: url,
    artifactDigest: provenance.artifact.digest,
    sourceResult,
  };
}
