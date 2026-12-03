#!/usr/bin/env node

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { getDocument, version as pdfjsVersion } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ContrastDosing } from "../src/components/calculators/ContrastDosing.jsx";

const FIXTURE_PATH = "tests/fixtures/compute/contrast-dosing.json";
const GUIDELINE_REGISTRY_PATH =
  "ops/hermes/radulator/skills/radulator-operations/references/guideline-versions.json";
const SOURCE_HOST = "edge.sitecorecloud.io";
const EXPECTED_REGISTRY_LOCATORS = Object.freeze({
  "acr-2026-stable-egfr-prophylaxis":
    "Manual PDF pp. 41, 46 and 47 (printed pp. 39, 44 and 45): recommendation 5.1, stable eGFR risk and conditional prophylaxis through 45, including recent resolved AKI",
  "acr-2026-aki-and-egfr-under-30":
    "Manual PDF pp. 41 and 43 (printed pp. 39 and 41): recommendations 5.1, 5.4, 7.1 and 10.1 on AKI, severe CKD, saline and diagnostic dose",
  "acr-2026-dialysis-renal-function":
    "Manual PDF pp. 41 and 48 (printed pp. 39 and 46): recommendation 5.1 and maintenance dialysis with residual kidney function",
  "acr-2026-contrast-warming":
    "Manual PDF p. 32 (printed p. 30): warming question 1, viscosity, injection pressure and limited evidence",
});
const SOURCES = Object.freeze([
  {
    key: "manual",
    url: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/ACR-Manual-on-Contrast-Media.pdf",
    bytes: 1515621,
    sha256: "d75c37ac3783c708452bf96d480ba197d75c78412da30526c80f8991c38302dc",
  },
  {
    key: "adult_card",
    url: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Adult.pdf",
    bytes: 53095,
    sha256: "ed7a2331e076e38f89576b6e46a0773a06c8c8cf1af4d2dde02556e4e735f639",
  },
  {
    key: "pediatric_card",
    url: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Pediatric.pdf",
    bytes: 56883,
    sha256: "ae2ed3447fcb0856235239b719785d2b2580768295aed551dcdebb11dbf17101",
  },
]);
const BOUND_VECTOR_IDS = Object.freeze([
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
const MANUAL_PDF_PAGES = Object.freeze([32, 41, 43, 46, 47, 48]);
const MANUAL_PRINTED_PAGES = Object.freeze([30, 39, 41, 44, 45, 46]);
const VERIFIED_SOURCE_TEXT_CLAIM_IDS = Object.freeze([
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
]);
const SOURCE_RUNTIME_BINDINGS = Object.freeze([
  Object.freeze({
    source_claim_id: "stable-egfr-45-no-elevated-ciaki-risk",
    manual_pdf_pages: [46],
    manual_printed_pages: [44],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-45-individual-high-risk-only",
        output_field: "Renal Safety Context",
        output_includes: ["no evidence of elevated CI-AKI risk"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "stable-egfr-30-through-44-low-ciaki-risk",
    manual_pdf_pages: [46],
    manual_printed_pages: [44],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-44-individual-high-risk-only",
        output_field: "Renal Safety Context",
        output_includes: ["CI-AKI risk is low, if present"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "pre-existing-aki-prophylaxis-regardless-of-egfr",
    manual_pdf_pages: [41],
    manual_printed_pages: [39],
    runtime_assertions: [
      {
        vector_id: "aki-egfr-is-unreliable",
        output_field: "Renal Safety Context",
        output_includes: ["AKI takes priority over a single eGFR"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "severe-ckd-relative-not-absolute",
    manual_pdf_pages: [43],
    manual_printed_pages: [41],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-29-isotonic-prophylaxis",
        output_field: "Renal Safety Context",
        output_includes: ["Contrast concern is relative, not absolute"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "standard-diagnostic-dose-not-reduced",
    manual_pdf_pages: [43],
    manual_printed_pages: [41],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-29-isotonic-prophylaxis",
        output_field: "Diagnostic Dose",
        output_includes: ["Do not reduce the diagnostic contrast dose solely to mitigate CI-AKI risk"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "isotonic-normal-saline-preferred-regimen-unknown",
    manual_pdf_pages: [41],
    manual_printed_pages: [39],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-29-isotonic-prophylaxis",
        output_field: "Renal Recommendation",
        output_includes: ["0.9% normal saline is preferred", "ideal infusion rate and volume are unknown"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "aki-or-egfr-under-30-prophylaxis",
    manual_pdf_pages: [41],
    manual_printed_pages: [39],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-29-isotonic-prophylaxis",
        output_field: "Renal Recommendation",
        output_includes: ["IV isotonic volume expansion is indicated"],
      },
      {
        vector_id: "aki-egfr-is-unreliable",
        output_field: "Renal Recommendation",
        output_includes: ["IV isotonic volume expansion is indicated"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "stable-egfr-30-without-major-risk-no-prophylaxis",
    manual_pdf_pages: [41],
    manual_printed_pages: [39],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-30-no-routine-prophylaxis",
        output_field: "Renal Recommendation",
        output_includes: ["without major risk factors"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "stable-egfr-30-through-45-individual-high-risk-only",
    manual_pdf_pages: [41, 47],
    manual_printed_pages: [39, 45],
    runtime_assertions: [
      {
        vector_id: "stable-egfr-44-individual-high-risk-only",
        output_field: "Renal Recommendation",
        output_includes: ["individual high-risk circumstances", "recent AKI that has resolved"],
      },
      {
        vector_id: "stable-egfr-45-individual-high-risk-only",
        output_field: "Renal Recommendation",
        output_includes: ["individual high-risk circumstances", "recent AKI that has resolved"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "dialysis-without-residual-function-no-prophylaxis",
    manual_pdf_pages: [41],
    manual_printed_pages: [39],
    runtime_assertions: [
      {
        vector_id: "anuric-dialysis-no-ciaki-prophylaxis",
        output_field: "Renal Recommendation",
        output_includes: ["Prophylaxis is not indicated for contrast-induced acute kidney injury (CI-AKI) prevention"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "residual-dialysis-consult-on-fluid-volume",
    manual_pdf_pages: [41, 48],
    manual_printed_pages: [39, 46],
    runtime_assertions: [
      {
        vector_id: "dialysis-residual-function-higher-risk",
        output_field: "Renal Safety Context",
        output_includes: ["higher-risk renal state"],
      },
      {
        vector_id: "dialysis-residual-function-higher-risk",
        output_field: "Renal Recommendation",
        output_includes: ["If residual kidney function is present, prophylaxis is recommended", "amount of isotonic fluid, if any"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "lower-viscosity-routine-warming-unsupported",
    manual_pdf_pages: [32],
    manual_printed_pages: [30],
    runtime_assertions: [
      {
        vector_id: "lower-viscosity-300-no-routine-warming",
        output_field: "Contrast Warming",
        output_includes: ["Routine warming is not supported", "lower-viscosity 300 mg I/mL"],
      },
    ],
  }),
  Object.freeze({
    source_claim_id: "higher-viscosity-warming-selective-not-routine",
    manual_pdf_pages: [32],
    manual_printed_pages: [30],
    runtime_assertions: [
      {
        vector_id: "higher-viscosity-370-selective-warming",
        output_field: "Contrast Warming",
        output_includes: ["may be considered selectively", "not established as a routine requirement"],
      },
    ],
  }),
]);
const SOURCE_RESOURCE_BINDINGS = Object.freeze([
  Object.freeze({
    source_claim_id: "official-adult-and-pediatric-reaction-cards-linked",
    source_keys: ["adult_card", "pediatric_card"],
    vector_id: "lower-viscosity-300-no-routine-warming",
    output_field: "Acute Reaction Resources",
    output_includes: ["official ACR Adult or Pediatric Contrast Reaction Card"],
  }),
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function fetchExactPdf(source) {
  let lastFailure = "unknown retrieval failure";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(source.url, {
        headers: { "user-agent": "Radulator-ACR-Contrast-2026-source-audit/1" },
        redirect: "follow",
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) {
        lastFailure = `HTTP ${response.status}`;
        await response.body?.cancel();
        if (response.status !== 429 && response.status < 500) break;
      } else {
        const finalUrl = new URL(response.url);
        assert.equal(finalUrl.protocol, "https:", `${source.key}: redirect left HTTPS`);
        assert.equal(finalUrl.hostname, SOURCE_HOST, `${source.key}: redirect left the ACR source host`);
        assert.equal(finalUrl.href, source.url, `${source.key}: unexpected final PDF URL`);
        const mediaType = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
        assert.equal(mediaType, "application/pdf", `${source.key}: unexpected PDF media type`);
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-", `${source.key}: missing PDF header`);
        assert.equal(bytes.length, source.bytes, `${source.key}: source byte length drifted`);
        assert.equal(sha256(bytes), source.sha256, `${source.key}: source SHA-256 drifted`);
        return { bytes, retrieval: { final_url: finalUrl.href, media_type: mediaType } };
      }
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      lastFailure = error instanceof Error ? error.message : String(error);
    }
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
  assert.fail(`${source.key}: ACR source retrieval failed after 3 attempts (${lastFailure})`);
}

// The new two-column PDF splits words and omits spacing between individual text items.
function normalizeSourceText(value) {
  return value.normalize("NFKC").replace(/\u00ad/g, "").replace(/[–−]/g, "-").replace(/\s+/g, "").toLowerCase();
}

// Hash the entire located statement, including its qualifiers. No publisher text is stored.
function verifyPassage(text, page, start, end, expectedSha256) {
  const startText = normalizeSourceText(start);
  const startIndex = text.indexOf(startText);
  assert.ok(startIndex >= 0 && startIndex === text.lastIndexOf(startText), `page ${page}: missing or ambiguous ${start}`);
  const endIndex = text.indexOf(normalizeSourceText(end), startIndex + startText.length);
  assert.ok(endIndex > startIndex, `page ${page}: missing passage end ${end}`);
  const passage = text.slice(startIndex, endIndex);
  assert.equal(sha256(passage), expectedSha256, `page ${page}: ${start} passage changed`);
  return passage;
}

async function verifyManualSourceText(manualBytes) {
  assert.equal(pdfjsVersion, "4.10.38", "loaded PDF parser version drifted");
  const document = await getDocument({
    data: new Uint8Array(manualBytes),
    useSystemFonts: true,
  }).promise;
  assert.equal(document.numPages, 117, "manual page count drifted");

  const pageText = new Map();
  for (const pageNumber of MANUAL_PDF_PAGES) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pageText.set(
      pageNumber,
      normalizeSourceText(
        content.items.map((item) => `${item.str}${item.hasEOL ? " " : ""}`).join(""),
      ),
    );
  }
  const verifiedClaimPages = new Map();
  const verify = (page, start, end, digest, claimIds) => {
    const passage = verifyPassage(pageText.get(page), page, start, end, digest);
    for (const id of claimIds) {
      const pages = verifiedClaimPages.get(id) ?? [];
      pages.push(page);
      verifiedClaimPages.set(id, pages);
    }
    return passage;
  };

  verify(32, "Question 1:", "Strength of evidence: Limited",
    "c43b3fb77169949a576eec6616c3c1c3955ca24dc29908b9a27fa8167bfdc0b7", [
      "lower-viscosity-routine-warming-unsupported",
      "higher-viscosity-warming-selective-not-routine",
    ]);
  verify(41, "Recommendation 5.1:", "Strength of evidence: Moderate",
    "f9242d12224a9a57dc374e8bd4bd66420534b85745d1cd72bfb7bb1e9769e061", [
      "pre-existing-aki-prophylaxis-regardless-of-egfr",
      "aki-or-egfr-under-30-prophylaxis",
      "stable-egfr-30-without-major-risk-no-prophylaxis",
      "stable-egfr-30-through-45-individual-high-risk-only",
      "dialysis-without-residual-function-no-prophylaxis",
      "residual-dialysis-consult-on-fluid-volume",
    ]);
  verify(41, "Recommendation 5.4:", "Strength of evidence: Limited",
    "c6fa14d0a9eacfca1d1d7d68e727344076df3372681af7ef7620e170098afc73", [
      "isotonic-normal-saline-preferred-regimen-unknown",
    ]);
  verify(43, "Recommendation 7.1:", "Strength of evidence: Moderate",
    "54d2a60a18e4fce58569413fc5529201cfd253080b98f534532be40b512ef3bd", [
      "severe-ckd-relative-not-absolute",
    ]);
  verify(43, "Recommendation 10.1:", "Strength of evidence: Moderate",
    "96c1b6960612d72eedd31d294ea012f436d2d3188aa620c52ead8d0a8b788284", [
      "standard-diagnostic-dose-not-reduced",
    ]);
  verify(46, "There is no evidence of elevated", "Should patients be screened",
    "adb9b85c999bf98658c96af8f21a107292dc7555384e4b57c25925ef7b636bac", [
      "stable-egfr-45-no-elevated-ciaki-risk",
      "stable-egfr-30-through-44-low-ciaki-risk",
    ]);
  const conditionalProphylaxis = verify(47, "Prophylaxis can be considered in patients with eGFR",
    "Prophylaxis is not recommended for patients", "cff60be1b71bc2b7f9447bc7e785f6430886bab134f9e50b0218ace4208c3351",
    ["stable-egfr-30-through-45-individual-high-risk-only"]);
  assert.ok(conditionalProphylaxis.includes(normalizeSourceText("recent (now resolved) AKI")),
    "page 47: conditional prophylaxis refers to recent AKI that has resolved");
  verify(48, "Patients undergoing chronic dialysis with residual renal function should", "Additional studies are needed",
    "138a2f9bf00037bc95783b2090db2c54ff2d15502fac57c8cf550d3700c9da3b", [
      "residual-dialysis-consult-on-fluid-volume",
    ]);

  await document.destroy();
  return {
    engine: `pdfjs-dist@${pdfjsVersion}`,
    manual_pdf_pages: [...MANUAL_PDF_PAGES],
    manual_printed_pages: [...MANUAL_PRINTED_PAGES],
    verified_claim_ids: [...VERIFIED_SOURCE_TEXT_CLAIM_IDS],
    verified_claim_pages: Object.fromEntries(
      VERIFIED_SOURCE_TEXT_CLAIM_IDS.map((claimId) => [claimId, verifiedClaimPages.get(claimId)]),
    ),
  };
}

function assertFixtureExpectation(result, expectation, vectorId) {
  assert.equal(
    Object.prototype.hasOwnProperty.call(result, "Error"),
    expectation.noError === false,
    `${vectorId}: Error state`,
  );
  for (const field of expectation.fields) {
    assert.ok(Object.prototype.hasOwnProperty.call(result, field.key), `${vectorId}: missing ${field.key}`);
    const actual = String(result[field.key]);
    if (Object.prototype.hasOwnProperty.call(field, "equals")) {
      assert.equal(actual, String(field.equals), `${vectorId}: ${field.key}`);
    } else {
      assert.ok(
        actual.includes(String(field.includes)),
        `${vectorId}: ${field.key} lacks ${JSON.stringify(field.includes)}`,
      );
    }
  }
}

const downloaded = await Promise.all(SOURCES.map(fetchExactPdf));
const sourceTextVerification = await verifyManualSourceText(downloaded[0].bytes);
const fixture = JSON.parse(await readFile(FIXTURE_PATH, "utf8"));
const guidelineRegistry = JSON.parse(await readFile(GUIDELINE_REGISTRY_PATH, "utf8"));
assert.equal(fixture.calculatorId, "contrast-dosing");
assert.equal(
  ContrastDosing.guidelineVersion,
  "ACR Manual on Contrast Media 2026 (renal safety and warming context)",
);

const refUrls = new Set(ContrastDosing.refs.map((reference) => reference.u));
for (const source of SOURCES) {
  assert.ok(refUrls.has(source.url), `calculator references omit ${source.key}`);
}
const casesById = new Map(fixture.cases.map((testCase) => [testCase.id, testCase]));
assert.equal(casesById.size, fixture.cases.length, "contrast fixture IDs must be unique");
assert.deepEqual(
  SOURCE_RUNTIME_BINDINGS.map((binding) => binding.source_claim_id),
  sourceTextVerification.verified_claim_ids,
  "every page-verified source statement must have one explicit runtime binding",
);
const validatedSourceClaimIds = [];
for (const binding of SOURCE_RUNTIME_BINDINGS) {
  assert.ok(
    sourceTextVerification.verified_claim_ids.includes(binding.source_claim_id),
    `${binding.source_claim_id}: source claim is not page-verified`,
  );
  assert.deepEqual(
    binding.manual_pdf_pages,
    sourceTextVerification.verified_claim_pages[binding.source_claim_id],
    `${binding.source_claim_id}: binding pages drifted from extracted source pages`,
  );
  assert.equal(
    binding.manual_pdf_pages.length,
    binding.manual_printed_pages.length,
    `${binding.source_claim_id}: PDF and printed page locators must be paired`,
  );
  assert.deepEqual(
    binding.manual_printed_pages,
    binding.manual_pdf_pages.map((pageNumber) => pageNumber - 2),
    `${binding.source_claim_id}: printed page locator drifted from the manual numbering offset`,
  );
  assert.ok(binding.manual_pdf_pages.length > 0, `${binding.source_claim_id}: page locator is required`);
  assert.ok(binding.runtime_assertions.length > 0, `${binding.source_claim_id}: runtime assertion is required`);
  for (const runtimeAssertion of binding.runtime_assertions) {
    const testCase = casesById.get(runtimeAssertion.vector_id);
    assert.ok(testCase, `contrast fixture lacks ${runtimeAssertion.vector_id}`);
    const result = ContrastDosing.compute({ ...testCase.inputs });
    for (const expectedText of runtimeAssertion.output_includes) {
      assert.ok(
        testCase.expect.fields.some(
          (field) =>
            field.key === runtimeAssertion.output_field && field.includes === expectedText,
        ),
        `${runtimeAssertion.vector_id}: fixture does not bind ${binding.source_claim_id} to ${runtimeAssertion.output_field}`,
      );
      assert.ok(
        String(result[runtimeAssertion.output_field]).includes(expectedText),
        `${runtimeAssertion.vector_id}: runtime output does not implement ${binding.source_claim_id}`,
      );
    }
  }
  validatedSourceClaimIds.push(binding.source_claim_id);
}
for (const binding of SOURCE_RESOURCE_BINDINGS) {
  for (const sourceKey of binding.source_keys) {
    const sourceIndex = SOURCES.findIndex((source) => source.key === sourceKey);
    assert.notEqual(sourceIndex, -1, `${binding.source_claim_id}: unknown source ${sourceKey}`);
    const source = SOURCES[sourceIndex];
    assert.equal(downloaded[sourceIndex].bytes.length, source.bytes, `${sourceKey}: downloaded source bytes drifted`);
    assert.ok(refUrls.has(source.url), `${binding.source_claim_id}: calculator omits ${sourceKey}`);
  }
  const testCase = casesById.get(binding.vector_id);
  assert.ok(testCase, `contrast fixture lacks ${binding.vector_id}`);
  const result = ContrastDosing.compute({ ...testCase.inputs });
  for (const expectedText of binding.output_includes) {
    assert.ok(
      testCase.expect.fields.some(
        (field) => field.key === binding.output_field && field.includes === expectedText,
      ),
      `${binding.vector_id}: fixture does not bind ${binding.source_claim_id} to ${binding.output_field}`,
    );
    assert.ok(
      String(result[binding.output_field]).includes(expectedText),
      `${binding.vector_id}: runtime output does not implement ${binding.source_claim_id}`,
    );
  }
  validatedSourceClaimIds.push(binding.source_claim_id);
}
for (const vectorId of BOUND_VECTOR_IDS) {
  const testCase = casesById.get(vectorId);
  assert.ok(testCase, `contrast fixture lacks ${vectorId}`);
  assertFixtureExpectation(
    ContrastDosing.compute({ ...testCase.inputs }),
    testCase.expect,
    vectorId,
  );
}
// Vary only the reported eGFR. The risk discussion and recommendation 5.1 use different intervals.
const stablePatient = casesById.get("stable-egfr-45-individual-high-risk-only").inputs;
assert.equal(stablePatient.renal_status, "stable");
const routineAdvice = "Prophylaxis is not indicated for stable eGFR ≥30 without major risk factors.";
const conditionalAdvice = routineAdvice + " It may be considered only in individual high-risk circumstances, such as ICU care or recent AKI that has resolved.";
const stableEgfrCases = [
  [44, "CI-AKI risk is low, if present", /elevated|does not assign/i, conditionalAdvice],
  [44.5, "The ACR manual does not assign a CI-AKI risk estimate between eGFR 44 and 45.", /\b(?:low|elevated)\b/i, conditionalAdvice],
  [45, "no evidence of elevated CI-AKI risk", /\blow\b|does not assign/i, conditionalAdvice],
  [45.1, "no evidence of elevated CI-AKI risk", /\blow\b|does not assign/i, routineAdvice],
].map(([egfr, expectedRisk, excludedRisk, expectedAdvice]) => {
  const result = ContrastDosing.compute({ ...stablePatient, egfr: String(egfr) });
  const risk = result["Renal Safety Context"];
  const advice = result["Renal Recommendation"];
  assert.ok(risk.startsWith(`Stable eGFR ${egfr} mL/`), `eGFR ${egfr}: display the original value`);
  assert.ok(risk.includes(expectedRisk), `eGFR ${egfr}: implement the page 46 risk statement`);
  assert.doesNotMatch(risk, excludedRisk, `eGFR ${egfr}: omit an unsupported risk classification`);
  assert.equal(advice, expectedAdvice, `eGFR ${egfr}: apply recommendation 5.1 independently of the risk wording`);
  return { egfr, renal_safety_context: risk, renal_recommendation: advice };
});
// Removing a fluid-tolerance warning does not establish residual function or a fluid prescription.
const residualDialysis = casesById.get("dialysis-residual-function-higher-risk");
const noVolumeRisk = ContrastDosing.compute({ ...residualDialysis.inputs, volume_expansion_risk: "none_known" });
assert.match(noVolumeRisk["Volume Expansion Safety"], /confirm residual kidney function/i);
assert.match(noVolumeRisk["Volume Expansion Safety"], /with the treating team/i);
assert.doesNotMatch(noVolumeRisk["Volume Expansion Safety"], /apply the institutional isotonic-fluid protocol/i);
const registryRecord = guidelineRegistry.records.find(
  (record) => record.calculator_id === fixture.calculatorId,
);
assert.ok(registryRecord, "guideline registry omits contrast-dosing");
for (const source of SOURCES) {
  const registeredSource = registryRecord.sources.find((entry) => entry.url === source.url);
  assert.equal(registeredSource?.artifact_sha256, source.sha256, `${source.key}: registry artifact differs from audited PDF`);
  for (const claim of registryRecord.implementation_evidence.claims.filter((entry) => entry.source_url === source.url)) {
    assert.equal(claim.source_sha256, source.sha256, `${claim.id}: source digest differs from audited PDF`);
  }
}
const registryClaimsById = new Map(
  registryRecord.implementation_evidence.claims.map((claim) => [claim.id, claim]),
);
const registryClaimLocators = Object.fromEntries(
  Object.entries(EXPECTED_REGISTRY_LOCATORS).map(([claimId, locator]) => {
    const claim = registryClaimsById.get(claimId);
    assert.ok(claim, `guideline registry omits ${claimId}`);
    assert.equal(claim.source_locator, locator, `${claimId}: source locator drifted`);
    return [claimId, claim.source_locator];
  }),
);

const audit = {
  schema: "radulator-acr-contrast-2026-source-audit/v1",
  source_authority: "American College of Radiology",
  source_urls: SOURCES.map((source) => source.url),
  source_retrieval: Object.fromEntries(SOURCES.map((source, index) => [source.key, downloaded[index].retrieval])),
  source_bytes: Object.fromEntries(SOURCES.map((source, index) => [source.key, downloaded[index].bytes.length])),
  source_sha256: Object.fromEntries(SOURCES.map((source) => [source.key, source.sha256])),
  source_text_verification: sourceTextVerification,
  source_claims: Object.fromEntries(
    validatedSourceClaimIds.map((claimId) => [claimId.replaceAll("-", "_"), true]),
  ),
  source_runtime_bindings: SOURCE_RUNTIME_BINDINGS.map((binding) => ({ ...binding })),
  source_resource_bindings: SOURCE_RESOURCE_BINDINGS.map((binding) => ({ ...binding })),
  registry_claim_locators: registryClaimLocators,
  bound_vector_ids: [...BOUND_VECTOR_IDS],
  stable_egfr_boundaries: {
    risk_pdf_page: sourceTextVerification.verified_claim_pages["stable-egfr-30-through-44-low-ciaki-risk"][0],
    prophylaxis_pdf_page: sourceTextVerification.verified_claim_pages["stable-egfr-30-through-45-individual-high-risk-only"][0],
    resolved_aki_pdf_page: sourceTextVerification.verified_claim_pages["stable-egfr-30-through-45-individual-high-risk-only"][1],
    cases: stableEgfrCases,
  },
  upper_neighbor_egfr: stableEgfrCases.at(-1).egfr,
  runtime_vector_match:
    SOURCE_RUNTIME_BINDINGS.length === sourceTextVerification.verified_claim_ids.length,
  fixture_vector_match: BOUND_VECTOR_IDS.every((vectorId) => casesById.has(vectorId)),
  source_bytes_committed: false,
};

if (process.argv.includes("--json")) {
  process.stdout.write(`${JSON.stringify(audit)}\n`);
} else {
  console.log(
    "ACR Contrast 2026 source audit passed: exact manual/cards, 13 page-extracted source statements, 14 explicit source bindings, 10 fixture vectors and 4 paired eGFR boundary cases.",
  );
}
