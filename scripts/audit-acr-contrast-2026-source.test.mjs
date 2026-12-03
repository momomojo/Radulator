#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import process from "node:process";

function runAudit(nodeArgs = []) {
  return spawnSync(process.execPath, [
    "--import", "./scripts/register-jsx-loader.mjs", ...nodeArgs,
    "scripts/audit-acr-contrast-2026-source.mjs", "--json",
  ], { encoding: "utf8", timeout: 180_000 });
}

for (const [finalUrl, mediaType, expectedError] of [
  ["http://edge.sitecorecloud.io/manual.pdf", "application/pdf", "redirect left HTTPS"],
  ["https://example.org/manual.pdf", "application/pdf", "redirect left the ACR source host"],
  ["https://edge.sitecorecloud.io/other.pdf", "application/pdf", "unexpected final PDF URL"],
  [null, "application/pdf+xml", "unexpected PDF media type"],
]) {
  const stub = `globalThis.fetch = async (requestedUrl) => ({
    ok: true,
    url: ${JSON.stringify(finalUrl)} ?? requestedUrl,
    headers: new Headers({ "content-type": ${JSON.stringify(mediaType)} }),
    arrayBuffer() { throw new Error("read unverified response body"); }
  });`;
  const rejected = runAudit(["--import", `data:text/javascript,${encodeURIComponent(stub)}`]);
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.ok(rejected.stderr.includes(expectedError), rejected.stderr);
}

const run = runAudit();

assert.equal(
  run.status,
  0,
  `ACR Contrast 2026 source audit failed\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`,
);

const audit = JSON.parse(run.stdout);
assert.equal(audit.schema, "radulator-acr-contrast-2026-source-audit/v1");
assert.equal(audit.source_authority, "American College of Radiology");
const pinnedDirectory = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/";
assert.deepEqual(audit.source_retrieval, {
  manual: { final_url: pinnedDirectory + "ACR-Manual-on-Contrast-Media.pdf", media_type: "application/pdf" },
  adult_card: { final_url: pinnedDirectory + "Contrast-Reaction-Card-Adult.pdf", media_type: "application/pdf" },
  pediatric_card: { final_url: pinnedDirectory + "Contrast-Reaction-Card-Pediatric.pdf", media_type: "application/pdf" },
});
assert.deepEqual(audit.source_bytes, {
  manual: 1515621,
  adult_card: 53095,
  pediatric_card: 56883,
});
assert.deepEqual(audit.source_sha256, {
  manual: "d75c37ac3783c708452bf96d480ba197d75c78412da30526c80f8991c38302dc",
  adult_card: "ed7a2331e076e38f89576b6e46a0773a06c8c8cf1af4d2dde02556e4e735f639",
  pediatric_card: "ae2ed3447fcb0856235239b719785d2b2580768295aed551dcdebb11dbf17101",
});
assert.deepEqual(audit.source_text_verification, {
  engine: "pdfjs-dist@4.10.38",
  manual_pdf_pages: [32, 41, 43, 46, 47, 48],
  manual_printed_pages: [30, 39, 41, 44, 45, 46],
  verified_claim_ids: [
    "stable-egfr-45-no-elevated-ciaki-risk",
    "stable-egfr-30-through-44-low-ciaki-risk",
    "pre-existing-aki-prophylaxis-regardless-of-egfr",
    "severe-ckd-relative-not-absolute",
    "standard-diagnostic-dose-not-reduced",
    "isotonic-normal-saline-preferred-regimen-unknown",
    "aki-or-egfr-under-30-prophylaxis",
    "stable-egfr-30-without-major-risk-no-prophylaxis",
    "stable-egfr-30-through-45-individual-high-risk-only",
    "dialysis-without-residual-function-no-prophylaxis",
    "residual-dialysis-consult-on-fluid-volume",
    "lower-viscosity-routine-warming-unsupported",
    "higher-viscosity-warming-selective-not-routine",
  ],
  verified_claim_pages: {
    "stable-egfr-45-no-elevated-ciaki-risk": [46],
    "stable-egfr-30-through-44-low-ciaki-risk": [46],
    "pre-existing-aki-prophylaxis-regardless-of-egfr": [41],
    "severe-ckd-relative-not-absolute": [43],
    "standard-diagnostic-dose-not-reduced": [43],
    "isotonic-normal-saline-preferred-regimen-unknown": [41],
    "aki-or-egfr-under-30-prophylaxis": [41],
    "stable-egfr-30-without-major-risk-no-prophylaxis": [41],
    "stable-egfr-30-through-45-individual-high-risk-only": [41, 47],
    "dialysis-without-residual-function-no-prophylaxis": [41],
    "residual-dialysis-consult-on-fluid-volume": [41, 48],
    "lower-viscosity-routine-warming-unsupported": [32],
    "higher-viscosity-warming-selective-not-routine": [32],
  },
});
const boundaries = audit.stable_egfr_boundaries;
assert.ok(boundaries, "the source audit must record the computed results at all four eGFR boundaries");
assert.equal(boundaries.risk_pdf_page, 46);
assert.equal(boundaries.prophylaxis_pdf_page, 41);
assert.equal(boundaries.resolved_aki_pdf_page, 47);
assert.deepEqual(boundaries.cases.map((entry) => entry.egfr), [44, 44.5, 45, 45.1]);
assert.deepEqual(boundaries.cases.map((entry) => entry.renal_safety_context), [
  "Stable eGFR 44 mL/min/1.73m²: CI-AKI risk is low, if present, in this range.",
  "Stable eGFR 44.5 mL/min/1.73m²: The ACR manual does not assign a CI-AKI risk estimate between eGFR 44 and 45.",
  "Stable eGFR 45 mL/min/1.73m²: there is no evidence of elevated CI-AKI risk from IV iodinated contrast at eGFR ≥45.",
  "Stable eGFR 45.1 mL/min/1.73m²: there is no evidence of elevated CI-AKI risk from IV iodinated contrast at eGFR ≥45.",
]);
const routineAdvice = "Prophylaxis is not indicated for stable eGFR ≥30 without major risk factors.";
const conditionalAdvice = routineAdvice + " It may be considered only in individual high-risk circumstances, such as ICU care or recent AKI that has resolved.";
assert.deepEqual(boundaries.cases.map((entry) => entry.renal_recommendation), [
  conditionalAdvice, conditionalAdvice, conditionalAdvice, routineAdvice,
]);
const conditionalBinding = audit.source_runtime_bindings.find(
  (binding) => binding.source_claim_id === "stable-egfr-30-through-45-individual-high-risk-only",
);
assert.deepEqual(conditionalBinding.manual_pdf_pages, [41, 47]);
for (const assertion of conditionalBinding.runtime_assertions) {
  assert.equal(assertion.output_field, "Renal Recommendation");
  assert.ok(assertion.output_includes.includes("recent AKI that has resolved"));
}
const expectedBindingVectors = {
  "stable-egfr-45-no-elevated-ciaki-risk": ["stable-egfr-45-individual-high-risk-only"],
  "stable-egfr-30-through-44-low-ciaki-risk": ["stable-egfr-44-individual-high-risk-only"],
  "pre-existing-aki-prophylaxis-regardless-of-egfr": ["aki-egfr-is-unreliable"],
  "severe-ckd-relative-not-absolute": ["stable-egfr-29-isotonic-prophylaxis"],
  "standard-diagnostic-dose-not-reduced": ["stable-egfr-29-isotonic-prophylaxis"],
  "isotonic-normal-saline-preferred-regimen-unknown": ["stable-egfr-29-isotonic-prophylaxis"],
  "aki-or-egfr-under-30-prophylaxis": ["stable-egfr-29-isotonic-prophylaxis", "aki-egfr-is-unreliable"],
  "stable-egfr-30-without-major-risk-no-prophylaxis": ["stable-egfr-30-no-routine-prophylaxis"],
  "stable-egfr-30-through-45-individual-high-risk-only": ["stable-egfr-44-individual-high-risk-only", "stable-egfr-45-individual-high-risk-only"],
  "dialysis-without-residual-function-no-prophylaxis": ["anuric-dialysis-no-ciaki-prophylaxis"],
  "residual-dialysis-consult-on-fluid-volume": ["dialysis-residual-function-higher-risk", "dialysis-residual-function-higher-risk"],
  "lower-viscosity-routine-warming-unsupported": ["lower-viscosity-300-no-routine-warming"],
  "higher-viscosity-warming-selective-not-routine": ["higher-viscosity-370-selective-warming"],
};
assert.deepEqual(
  audit.source_runtime_bindings.map((binding) => binding.source_claim_id),
  audit.source_text_verification.verified_claim_ids,
  "every page-verified source statement must have one explicit runtime binding",
);
assert.deepEqual(
  Object.fromEntries(
    audit.source_runtime_bindings.map((binding) => [
      binding.source_claim_id,
      binding.runtime_assertions.map((runtimeAssertion) => runtimeAssertion.vector_id),
    ]),
  ),
  expectedBindingVectors,
);
for (const binding of audit.source_runtime_bindings) {
  assert.equal(binding.manual_pdf_pages.length, binding.manual_printed_pages.length);
  assert.ok(binding.manual_pdf_pages.length > 0);
  assert.ok(binding.runtime_assertions.length > 0);
  for (const runtimeAssertion of binding.runtime_assertions) {
    assert.equal(typeof runtimeAssertion.output_field, "string");
    assert.ok(runtimeAssertion.output_includes.length > 0);
  }
}
assert.deepEqual(audit.source_resource_bindings, [
  {
    source_claim_id: "official-adult-and-pediatric-reaction-cards-linked",
    source_keys: ["adult_card", "pediatric_card"],
    vector_id: "lower-viscosity-300-no-routine-warming",
    output_field: "Acute Reaction Resources",
    output_includes: ["official ACR Adult or Pediatric Contrast Reaction Card"],
  },
]);
const expectedSourceClaimKeys = [
  ...audit.source_text_verification.verified_claim_ids,
  audit.source_resource_bindings[0].source_claim_id,
].map((claimId) => claimId.replaceAll("-", "_"));
assert.deepEqual(Object.keys(audit.source_claims), expectedSourceClaimKeys);
assert.equal(Object.values(audit.source_claims).every(Boolean), true);
assert.deepEqual(audit.registry_claim_locators, {
  "acr-2026-stable-egfr-prophylaxis":
    "Manual PDF pp. 41, 46 and 47 (printed pp. 39, 44 and 45): recommendation 5.1, stable eGFR risk and conditional prophylaxis through 45, including recent resolved AKI",
  "acr-2026-aki-and-egfr-under-30":
    "Manual PDF pp. 41 and 43 (printed pp. 39 and 41): recommendations 5.1, 5.4, 7.1 and 10.1 on AKI, severe CKD, saline and diagnostic dose",
  "acr-2026-dialysis-renal-function":
    "Manual PDF pp. 41 and 48 (printed pp. 39 and 46): recommendation 5.1 and maintenance dialysis with residual kidney function",
  "acr-2026-contrast-warming":
    "Manual PDF p. 32 (printed p. 30): warming question 1, viscosity, injection pressure and limited evidence",
});
assert.deepEqual(audit.bound_vector_ids, [
  "egfr-without-stability-status-fails-closed",
  "stable-egfr-45-individual-high-risk-only",
  "stable-egfr-30-no-routine-prophylaxis",
  "stable-egfr-44-individual-high-risk-only",
  "stable-egfr-29-isotonic-prophylaxis",
  "aki-egfr-is-unreliable",
  "anuric-dialysis-no-ciaki-prophylaxis",
  "dialysis-residual-function-higher-risk",
  "lower-viscosity-300-no-routine-warming",
  "higher-viscosity-370-selective-warming",
]);
assert.equal(audit.upper_neighbor_egfr, 45.1);
assert.equal(audit.runtime_vector_match, true);
assert.equal(audit.fixture_vector_match, true);
assert.equal(audit.source_bytes_committed, false);

for (const [source, response] of Object.entries(audit.source_retrieval)) {
  console.log(`Verified ${source}: ${response.final_url} (${response.media_type})`);
}
const verifiedResponses = Object.values(audit.source_retrieval);
const manualUrl = new URL(audit.source_retrieval.manual.final_url);
// The trusted CI runner retains up to 300 characters from the last output line in its results artifact.
console.log(
  `ACR contrast verified ${verifiedResponses.length} exact ${manualUrl.protocol.slice(0, -1).toUpperCase()} paths on ${manualUrl.host} with SHA-256 and ${audit.source_retrieval.manual.media_type}. ` +
  `Parser ${audit.source_text_verification.engine}. Prophylaxis p. ${boundaries.prophylaxis_pdf_page}, resolved AKI p. ${boundaries.resolved_aki_pdf_page}. ` +
  `eGFR cases ${boundaries.cases.map((entry) => entry.egfr).join(", ")}.`,
);
