#!/usr/bin/env node

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { digest } from "../../../scripts/release-policy.mjs";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const calculatorDirectory = path.join(root, "src", "components", "calculators");
const registryPath = path.join(
  root,
  "ops",
  "hermes",
  "radulator",
  "skills",
  "radulator-operations",
  "references",
  "guideline-versions.json",
);

const allowedBasisTypes = new Set([
  "classification-system",
  "clinical-guideline",
  "consensus-statement",
  "manufacturer-reference",
  "measurement-reference",
  "non-clinical",
  "primary-model",
  "published-formula",
  "reference-dataset",
]);
const allowedStatuses = new Set(["seed-unverified", "verified"]);
const allowedSourceRoles = new Set([
  "context-guideline",
  "official-authority",
  "primary-publication",
  "supporting-publication",
]);
const allowedEvidenceDimensions = new Set([
  "boundary",
  "classification",
  "formula",
  "interpretation",
  "interval",
  "duration",
  "management",
  "model-input",
  "output",
  "scope",
  "threshold",
  "unit",
  "version",
]);

function assertFleischnerReviewedEvidenceLink(evidence, label) {
  const link = evidence.reviewed_evidence;
  assert.equal(typeof link, "object", `${label}.reviewed_evidence is required`);
  assert.equal(
    link.schema,
    "radulator-reviewed-source-evidence-link/v3",
    `${label}.reviewed_evidence.schema`,
  );
  assert.equal(
    link.manifest_path,
    "docs/evidence/fleischner-2017-reviewed-evidence.json",
    `${label}.reviewed_evidence.manifest_path`,
  );
  assert.equal(
    link.ci_primary_full_text_verified,
    true,
    `${label}.reviewed_evidence must record the hash-pinned RSNA-origin Memento verification`,
  );

  const manifestPath = path.join(root, link.manifest_path);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.schema, "radulator-reviewed-source-evidence/v3");
  assert.equal(manifest.payload.calculator_id, "fleischner");
  assert.equal(manifest.payload.scope, "source-interpretation-and-product-invariants");
  assert.equal(manifest.review.schema, "radulator-independent-source-review/v1");
  assert.equal(
    manifest.review.disposition,
    "SOURCE_INTERPRETATION_APPROVED",
    `${label}: reviewed source interpretation must remain independently approved`,
  );
  assert.equal(manifest.review.release_authority, "none");
  assert.equal(
    digest(manifest.payload),
    manifest.review.payload_sha256,
    `${label}.reviewed_evidence manifest payload digest`,
  );
  assert.equal(
    link.payload_sha256,
    manifest.review.payload_sha256,
    `${label}.reviewed_evidence.payload_sha256`,
  );
  assert.equal(
    link.reviewer_revision,
    manifest.review.reviewer_revision,
    `${label}.reviewed_evidence.reviewer_revision`,
  );
  assert.equal(
    link.reviewed_at,
    manifest.review.reviewed_at,
    `${label}.reviewed_evidence.reviewed_at`,
  );
  assert.equal(
    link.review_scope,
    manifest.payload.scope,
    `${label}.reviewed_evidence.review_scope`,
  );
  assert.equal(
    link.review_disposition,
    manifest.review.disposition,
    `${label}.reviewed_evidence.review_disposition`,
  );
  assert.equal(
    link.release_authority,
    manifest.review.release_authority,
    `${label}.reviewed_evidence.release_authority`,
  );
  const literalAssertions = manifest.payload.claims.flatMap(
    (claim) => claim.source_text_assertions,
  );
  assert.equal(link.literal_source_claim_count, 12);
  assert.equal(link.locator_assertion_count, literalAssertions.length);
  assert.equal(
    link.required_snippet_count,
    literalAssertions.flatMap((binding) => binding.required_snippets).length,
  );

  const primarySources = manifest.payload.sources.filter(
    (source) => source.review_transport === "ci-http-memento",
  );
  assert.equal(primarySources.length, 2, `${label}: both RSNA-origin primary sources are required`);
  assert.ok(
    primarySources.every(
      (source) => source.ci_full_text_fetched === true && Array.isArray(source.artifacts),
    ),
    `${label}: hash-pinned Memento full text must be CI-retrievable`,
  );

  const primaryArtifacts = primarySources.flatMap((source) => source.artifacts);
  assert.deepEqual(
    primaryArtifacts.map((artifact) => [
      artifact.id,
      artifact.origin_url,
      artifact.retrieval_url,
      artifact.retrieval_host,
      artifact.rel_original_verified,
      artifact.media_type,
      artifact.content_bytes,
      artifact.content_sha256,
      artifact.direct_origin_fetch_status,
    ]),
    [
      [
        "guideline-vor-pdf",
        "https://pubs.rsna.org/doi/pdf/10.1148/radiol.2017161659",
        "https://web.archive.org/web/20211217024152id_/https://pubs.rsna.org/doi/pdf/10.1148/radiol.2017161659",
        "web.archive.org",
        true,
        "application/pdf",
        1983895,
        "f5bb64d6e8d64dfd49f798b586435dc78e4f22d1174e0aee701bb9cd0f8f80b1",
        403,
      ],
      [
        "measurement-fulltext",
        "https://pubs.rsna.org/doi/10.1148/radiol.2017162894",
        "https://web.archive.org/web/20220119075636id_/https://pubs.rsna.org/doi/10.1148/radiol.2017162894",
        "web.archive.org",
        true,
        "text/html",
        318344,
        "633592d2253388d5a3d441ec16cd34ddb04762fc964ec023706fc0bc12e6d2d1",
        403,
      ],
      [
        "measurement-figure-1",
        "https://pubs.rsna.org/cms/10.1148/radiol.2017162894/asset/images/medium/radiol.2017162894.fig1.gif",
        "https://web.archive.org/web/20201021012528id_/https://pubs.rsna.org/cms/10.1148/radiol.2017162894/asset/images/medium/radiol.2017162894.fig1.gif",
        "web.archive.org",
        true,
        "image/gif",
        62198,
        "5ec3df4bb0491f3d0eca1d84b85bd77882161d9c5628c0151b24f7e5a8f070a9",
        403,
      ],
    ],
    `${label}: primary artifacts must preserve exact origins, Memento retrievals, and hashes`,
  );
  assert.deepEqual(
    link.primary_artifacts,
    primaryArtifacts,
    `${label}: registry must mirror the manifest primary-artifact records exactly`,
  );
  assert.ok(
    !primaryArtifacts.some(
      (artifact) =>
        artifact.media_type === "application/pdf" &&
        artifact.origin_url.includes("radiol.2017162894"),
    ),
    `${label}: no measurement-statement PDF was pinned or reviewed`,
  );

  const manifestClaimKeys = [
    "id",
    "source_url",
    "source_sha256",
    "source_locator",
    "direct_source_fact",
    "source_text_assertions",
    "reviewed_synthesis",
    "vector_ids",
  ];
  assert.equal(manifest.payload.claims.length, 12, `${label}: manifest must contain 12 claims`);
  assert.ok(
    manifest.payload.claims.every((claim) => /^[a-f0-9]{64}$/.test(claim.source_sha256)),
    `${label}: every source claim must bind an exact SHA-256 artifact`,
  );
  assert.equal(
    evidence.claims.length,
    manifest.payload.claims.length,
    `${label}: registry claim count must match the reviewed manifest`,
  );
  for (const [index, registryClaim] of evidence.claims.entries()) {
    assert.deepEqual(
      Object.keys(registryClaim).sort(),
      [...manifestClaimKeys, "dimensions", "fact"].sort(),
      `${label}: ${registryClaim.id} must carry only reviewed fields and its compatibility metadata`,
    );
    const { dimensions: _dimensions, fact, ...reviewedClaim } = registryClaim;
    assert.equal(
      fact,
      reviewedClaim.reviewed_synthesis,
      `${label}: ${registryClaim.id} compatibility fact must exactly alias the reviewed synthesis`,
    );
    assert.deepEqual(
      reviewedClaim,
      manifest.payload.claims[index],
      `${label}: ${registryClaim.id} must deep-match every reviewed manifest field`,
    );
  }

  assert.deepEqual(
    link.reviewed_transcriptions,
    manifest.payload.reviewed_transcriptions,
    `${label}: registry link must mirror reviewed raster transcriptions`,
  );
  assert.deepEqual(
    evidence.reviewed_transcriptions,
    manifest.payload.reviewed_transcriptions,
    `${label}: implementation evidence must mirror reviewed raster transcriptions`,
  );

  assert.deepEqual(
    evidence.implementation_invariants,
    manifest.payload.implementation_invariants,
    `${label}: registry implementation invariants must exactly match the reviewed manifest`,
  );
  assert.deepEqual(
    manifest.payload.implementation_invariants.map((invariant) => invariant.id),
    [
      "fleischner-input-completeness-fail-closed",
      "fleischner-nodule-domain-boundary",
      "fleischner-measurement-input-geometry",
      "fleischner-state-consistency-fail-closed",
    ],
    `${label}: reviewed product invariants must remain explicit and separate from source claims`,
  );

  const fixture = JSON.parse(readFileSync(path.join(root, evidence.fixture_path), "utf8"));
  const fixtureVectorIds = fixture.cases.map((testCase) => testCase.id).sort();
  assert.equal(fixtureVectorIds.length, 113, `${label}: Fleischner fixture must contain 113 cases`);
  assert.equal(new Set(fixtureVectorIds).size, 113, `${label}: Fleischner fixture ids must be unique`);
  assert.deepEqual(
    [...manifest.payload.runtime_contract.reviewed_vector_ids].sort(),
    fixtureVectorIds,
    `${label}: reviewed runtime vector set must exactly match the fixture`,
  );
  assert.equal(
    link.reviewed_vectors_sha256,
    manifest.payload.runtime_contract.reviewed_vectors_sha256,
    `${label}.reviewed_evidence.reviewed_vectors_sha256`,
  );
  assert.equal(link.reviewed_vector_count, 113, `${label}.reviewed_evidence.reviewed_vector_count`);

  const boundVectorIds = new Set([
    ...manifest.payload.claims.flatMap((claim) => claim.vector_ids),
    ...manifest.payload.implementation_invariants.flatMap((invariant) => invariant.vector_ids),
  ]);
  assert.deepEqual(
    [...boundVectorIds].sort(),
    fixtureVectorIds,
    `${label}: the exact claim-plus-invariant union must cover all fixture vectors`,
  );

  const partSolidClaim = manifest.payload.claims.find(
    (claim) => claim.id === "fleischner-2017-part-solid-component-escalation",
  );
  assert.ok(
    partSolidClaim.reviewed_synthesis.includes(
      "a visually new component without mislabeling visual change as measured growth",
    ),
    `${label}: new-only components must not be presented as established growth`,
  );
  assert.ok(
    partSolidClaim.vector_ids.includes(
      "part-solid-measured-new-component-considers-resection-without-growth-claim",
    ),
    `${label}: measured new-only component regression must remain source-bound`,
  );

  const measurementClaim = manifest.payload.claims.find(
    (claim) => claim.id === "fleischner-2017-measurement-contract",
  );
  assert.ok(
    measurementClaim.direct_source_fact.includes(
      "averaged long- and short-axis measurements below 10 mm, both axes at or above 10 mm",
    ),
    `${label}: measurement wording must distinguish averaging from the >=10 mm recording rule`,
  );
  assert.ok(
    measurementClaim.reviewed_synthesis.includes(
      "externally established volumetry remains a product contract rather than a literal source claim",
    ),
    `${label}: registry must not claim that Radulator calculates or validates volumetry`,
  );
  assert.deepEqual(
    manifest.payload.reviewed_transcriptions,
    [
      {
        id: "fleischner-measurement-figure1-solid-component",
        claim_id: "fleischner-2017-measurement-contract",
        artifact_id: "measurement-figure-1",
        artifact_sha256:
          "5ec3df4bb0491f3d0eca1d84b85bd77882161d9c5628c0151b24f7e5a8f070a9",
        review_mode: "hash-bound-reviewed-raster-transcription",
        width: 387,
        height: 500,
        transcription:
          "For all part-solid nodules, the maximum diameter of the solid component should be measured if this component is >3 mm, understanding that measurements may be unreliable for small solid components. Dimensions of both solid and nonsolid components should be recorded to document change in the future (grade 2B evidence).",
        vector_ids: [
          "part-solid-categorical-lte3-component-avoids-false-precision",
          "part-solid-measured-component-at-3-mm-rejected",
        ],
      },
    ],
    `${label}: reviewed raster transcription must remain hash and dimension bound`,
  );

  const expectedDimensions = new Map([
    ["fleischner-2017-applicability", ["scope", "management", "output"]],
    [
      "fleischner-2017-characterization-and-ipln",
      ["scope", "classification", "management", "output"],
    ],
    [
      "fleischner-2017-solid-table",
      ["threshold", "boundary", "interval", "management", "output"],
    ],
    [
      "fleischner-2017-multiple-nodule-routing",
      ["model-input", "threshold", "boundary", "management", "output"],
    ],
    [
      "fleischner-2017-subsolid-table",
      ["classification", "threshold", "interval", "duration", "management", "output"],
    ],
    [
      "fleischner-2017-selected-subsolid-escalation",
      ["classification", "threshold", "management", "output"],
    ],
    [
      "fleischner-2017-part-solid-component-escalation",
      ["classification", "threshold", "boundary", "management", "output"],
    ],
    ["fleischner-2017-risk-selection", ["model-input", "classification", "scope", "output"]],
    [
      "fleischner-2017-measurement-contract",
      ["model-input", "unit", "threshold", "scope", "output"],
    ],
    [
      "fleischner-2017-very-small-nodule-measurement",
      ["model-input", "unit", "threshold", "scope", "output"],
    ],
    ["nlm-fleischner-solid-table-cross-check", ["version", "threshold", "interval", "management"]],
    [
      "nlm-fleischner-subsolid-table-cross-check",
      ["version", "classification", "duration", "management"],
    ],
  ]);
  assert.deepEqual(
    evidence.claims.map((claim) => [claim.id, claim.dimensions]),
    [...expectedDimensions],
    `${label}: registry claims must preserve the reviewed evidence dimensions`,
  );
}

function calculatorMetadata() {
  return readdirSync(calculatorDirectory)
    .filter((filename) => filename.endsWith(".jsx"))
    .sort()
    .map((filename) => {
      const source = readFileSync(path.join(calculatorDirectory, filename), "utf8");
      const anchor = source.search(/export\s+(?:default|const\s+\w+\s*=)\s*{/);
      assert.notEqual(anchor, -1, `${filename}: exported calculator object is required`);
      const scope = source.slice(anchor);
      const readStaticString = (key) => {
        const raw = scope.match(
          new RegExp(`^\\s{2}${key}:\\s*("(?:\\\\.|[^"\\\\])*")`, "m"),
        )?.[1];
        assert.ok(raw, `${filename}: static ${key} metadata is required`);
        return JSON.parse(raw);
      };
      return {
        category: readStaticString("category"),
        filename,
        id: readStaticString("id"),
      };
    });
}

function assertBoundedString(value, label, minimum, maximum) {
  assert.equal(typeof value, "string", `${label} must be a string`);
  assert.equal(value, value.trim(), `${label} must not have surrounding whitespace`);
  assert.ok(
    value.length >= minimum && value.length <= maximum,
    `${label} must contain ${minimum}-${maximum} characters`,
  );
}

function assertComputeExpectation(result, expectation, context) {
  const hasError = Object.prototype.hasOwnProperty.call(result, "Error");
  if (expectation.noError === true) {
    assert.equal(hasError, false, `${context}: expected no Error but got ${result.Error}`);
  }
  if (expectation.noError === false) {
    assert.equal(hasError, true, `${context}: expected an Error result`);
    assert.deepEqual(
      Object.keys(result).sort(),
      ["Error"],
      `${context}: error result must contain only Error`,
    );
  }

  assert.ok(
    Array.isArray(expectation.fields) && expectation.fields.length > 0,
    `${context}: evidence vectors must assert at least one observable result field`,
  );
  for (const [fieldIndex, field] of expectation.fields.entries()) {
    const fieldLabel = `${context}.expect.fields[${fieldIndex}]`;
    assertBoundedString(field.key, `${fieldLabel}.key`, 1, 120);
    assert.ok(
      Object.prototype.hasOwnProperty.call(field, "equals") !==
        Object.prototype.hasOwnProperty.call(field, "includes"),
      `${fieldLabel}: use exactly one of equals or includes`,
    );
    assert.ok(
      Object.prototype.hasOwnProperty.call(result, field.key),
      `${context}: missing result key ${JSON.stringify(field.key)}`,
    );
    const actual = String(result[field.key]);
    if (Object.prototype.hasOwnProperty.call(field, "equals")) {
      assert.equal(actual, String(field.equals), `${context}: ${field.key}`);
    } else {
      assert.ok(
        actual.includes(String(field.includes)),
        `${context}: ${field.key} must include ${JSON.stringify(field.includes)}; got ${JSON.stringify(actual)}`,
      );
    }
  }
}

assert.throws(
  () =>
    assertComputeExpectation(
      { Error: "invalid input", Recommendation: "unsafe schedule" },
      {
        noError: false,
        fields: [{ key: "Error", includes: "invalid" }],
      },
      "mixed-error-output",
    ),
  /error result must contain only Error/i,
  "registry evidence must reject an error result that also carries a clinical recommendation",
);

function parseLinearPredictorTerms(calculatorSource, label) {
  const functionStart = calculatorSource.indexOf(
    "export function calculateKbrcMajorBleedingProbability",
  );
  assert.notEqual(functionStart, -1, `${label}: KBRC probability function is missing`);
  const expressionMatch = calculatorSource.slice(functionStart).match(
    /const\s+linearPredictor\s*=([\s\S]*?);/,
  );
  assert.ok(expressionMatch, `${label}: KBRC linear predictor expression is missing`);
  const expression = expressionMatch[1].replace(/\s+/g, "");
  const numberPattern = String.raw`\d+(?:\.\d+)?(?:e[+-]?\d+)?`;
  const intercept = expression.match(new RegExp(`^(${numberPattern})`));
  assert.ok(intercept, `${label}: source intercept could not be parsed`);

  const terms = [
    {
      sign: "+",
      coefficient: Number(intercept[1]),
      input: "constant",
    },
  ];
  const termPattern = new RegExp(
    `([+-])(${numberPattern})\\*(?:pp\\(([A-Za-z_][A-Za-z0-9_]*),(${numberPattern})\\)|Number\\(([A-Za-z_][A-Za-z0-9_]*)\\)|([A-Za-z_][A-Za-z0-9_]*))`,
    "gy",
  );
  termPattern.lastIndex = intercept[0].length;
  while (termPattern.lastIndex < expression.length) {
    const match = termPattern.exec(expression);
    assert.ok(match, `${label}: unparsed KBRC expression at ${termPattern.lastIndex}`);
    const term = {
      sign: match[1],
      coefficient: Number(match[2]),
      input: match[3] ?? match[5] ?? match[6],
    };
    if (match[3]) term.positive_part_cubic_knot = Number(match[4]);
    if (match[5]) term.transform = "number";
    terms.push(term);
  }
  return terms;
}

function assertSourceArtifactExtraction(evidence, fixture, calculatorSource, label) {
  const artifact = evidence.source_artifact;
  assert.equal(
    typeof artifact,
    "object",
    `${label}.source_artifact is required for source-exact model verification`,
  );
  assert.equal(
    artifact.schema,
    "radulator-source-artifact-extraction/v1",
    `${label}.source_artifact.schema`,
  );
  for (const key of ["full_text_xml_url", "direct_pdf_url", "archive_url"]) {
    assertBoundedString(artifact[key], `${label}.source_artifact.${key}`, 12, 400);
    assert.equal(new URL(artifact[key]).protocol, "https:", `${label}.source_artifact.${key}`);
  }
  assert.ok(
    evidence.claims.some((claim) => claim.source_url === artifact.full_text_xml_url),
    `${label}.source_artifact must bind to a primary-source implementation claim`,
  );
  assert.equal(
    artifact.direct_pdf_url,
    "https://ars.els-cdn.com/content/image/1-s2.0-S2590059526001135-mmc1.pdf",
    `${label}.source_artifact.direct_pdf_url`,
  );
  assert.ok(
    evidence.claims.some((claim) => claim.source_url === artifact.direct_pdf_url),
    `${label}.source_artifact must bind the directly reviewable supplement to a claim`,
  );
  assert.equal(artifact.archive_member, "mmc1.pdf", `${label}.source_artifact.archive_member`);
  assert.equal(
    artifact.archive_member_bytes,
    3696579,
    `${label}.source_artifact.archive_member_bytes`,
  );
  assert.equal(
    artifact.archive_member_sha256,
    "d05d344c32a94e797587c5cb79896117026199d0dacd36ea1c0f28856848f6f5",
    `${label}.source_artifact.archive_member_sha256`,
  );
  assert.equal(
    artifact.license,
    "CC BY-NC-ND 4.0",
    `${label}.source_artifact.license`,
  );
  assert.equal(
    artifact.source_audit_command,
    "npm run test:kbrc-source",
    `${label}.source_artifact.source_audit_command`,
  );
  assert.equal(
    artifact.source_bytes_committed,
    false,
    `${label}.source_artifact must not vendor the no-derivatives source artifact`,
  );
  assertBoundedString(artifact.source_locator, `${label}.source_artifact.source_locator`, 3, 240);
  assert.ok(
    Array.isArray(artifact.equation_terms) &&
      artifact.equation_terms.length >= 2 &&
      artifact.equation_terms.length <= 40,
    `${label}.source_artifact.equation_terms must contain 2-40 terms`,
  );
  assert.deepEqual(
    parseLinearPredictorTerms(calculatorSource, label),
    artifact.equation_terms,
    `${label}: executable coefficients, signs, inputs, or spline knots drifted from Item S1`,
  );
  assert.ok(
    Array.isArray(artifact.published_example_vector_ids) &&
      artifact.published_example_vector_ids.length >= 2 &&
      artifact.published_example_vector_ids.length <= 12,
    `${label}.source_artifact.published_example_vector_ids must contain 2-12 vectors`,
  );
  const casesById = new Map(fixture.cases.map((testCase) => [testCase.id, testCase]));
  for (const vectorId of artifact.published_example_vector_ids) {
    assert.ok(casesById.has(vectorId), `${label}.source_artifact: missing vector ${vectorId}`);
  }
}

async function assertExecutableImplementationEvidence(record, calculator) {
  const label = `${record.calculator_id}.implementation_evidence`;
  const evidence = record.implementation_evidence;
  assert.equal(typeof evidence, "object", `${label} is required for verified rows`);
  assert.equal(evidence.schema, "radulator-source-derived-evidence/v1", `${label}.schema`);

  const expectedCalculatorPath = `src/components/calculators/${calculator.filename}`;
  assert.equal(
    evidence.calculator_path,
    expectedCalculatorPath,
    `${label}.calculator_path must identify the executable calculator export`,
  );
  assert.equal(
    evidence.fixture_path,
    `tests/fixtures/compute/${record.calculator_id}.json`,
    `${label}.fixture_path must use the calculator's canonical compute fixture`,
  );
  assert.equal(
    evidence.test_command,
    "npm run test:hermes-guideline-registry",
    `${label}.test_command must execute this exact registry-bound evidence test`,
  );
  assert.equal(
    evidence.metadata_expectation?.field,
    "guidelineVersion",
    `${label}.metadata_expectation must bind the public guideline-version metadata`,
  );
  assertBoundedString(
    evidence.metadata_expectation?.equals,
    `${label}.metadata_expectation.equals`,
    3,
    180,
  );
  assert.ok(
    Array.isArray(evidence.claims) && evidence.claims.length >= 1 && evidence.claims.length <= 12,
    `${label}.claims must contain 1-12 source-derived claims`,
  );

  const sourceUrls = new Set(record.sources.map((source) => source.url));
  const sourceArtifactDigests = new Map(
    record.sources
      .filter((source) => source.artifact_sha256 !== undefined)
      .map((source) => [source.url, source.artifact_sha256]),
  );
  const claimsBySource = new Map();
  const claimIds = new Set();
  const vectorIds = new Set();
  const usesReviewedClaimSchema =
    evidence.reviewed_evidence?.schema === "radulator-reviewed-source-evidence-link/v3";
  for (const [claimIndex, claim] of evidence.claims.entries()) {
    const claimLabel = `${label}.claims[${claimIndex}]`;
    assertBoundedString(claim.id, `${claimLabel}.id`, 3, 80);
    assert.match(claim.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${claimLabel}.id must be kebab-case`);
    assert.ok(!claimIds.has(claim.id), `${claimLabel}.id must be unique`);
    claimIds.add(claim.id);
    assert.ok(sourceUrls.has(claim.source_url), `${claimLabel}.source_url must reference a listed source`);
    if (claim.source_sha256 !== undefined) {
      assert.match(
        claim.source_sha256,
        /^[a-f0-9]{64}$/,
        `${claimLabel}.source_sha256 must be a lowercase SHA-256 digest`,
      );
      assert.equal(
        claim.source_sha256,
        sourceArtifactDigests.get(claim.source_url),
        `${claimLabel}.source_sha256 must match the listed primary-source artifact`,
      );
    }
    assertBoundedString(claim.source_locator, `${claimLabel}.source_locator`, 3, 240);
    if (usesReviewedClaimSchema) {
      assertBoundedString(claim.fact, `${claimLabel}.fact`, 20, 400);
      assertBoundedString(
        claim.direct_source_fact,
        `${claimLabel}.direct_source_fact`,
        20,
        400,
      );
      assertBoundedString(
        claim.reviewed_synthesis,
        `${claimLabel}.reviewed_synthesis`,
        20,
        400,
      );
      assert.equal(
        claim.fact,
        claim.reviewed_synthesis,
        `${claimLabel}.fact must exactly alias the reviewed synthesis`,
      );
      assert.ok(
        Array.isArray(claim.source_text_assertions) && claim.source_text_assertions.length > 0,
        `${claimLabel}.source_text_assertions must bind reviewed literal text`,
      );
    } else {
      assertBoundedString(claim.fact, `${claimLabel}.fact`, 20, 400);
    }
    assert.ok(
      Array.isArray(claim.dimensions) && claim.dimensions.length >= 1 && claim.dimensions.length <= 6,
      `${claimLabel}.dimensions must contain 1-6 entries`,
    );
    for (const dimension of claim.dimensions) {
      assert.ok(allowedEvidenceDimensions.has(dimension), `${claimLabel}: unsupported dimension ${dimension}`);
    }
    assert.equal(
      new Set(claim.dimensions).size,
      claim.dimensions.length,
      `${claimLabel}.dimensions must not contain duplicates`,
    );
    assert.ok(
      Array.isArray(claim.vector_ids) && claim.vector_ids.length >= 1 && claim.vector_ids.length <= 24,
      `${claimLabel}.vector_ids must contain 1-24 executable case ids`,
    );
    for (const vectorId of claim.vector_ids) {
      assertBoundedString(vectorId, `${claimLabel}.vector_ids[]`, 3, 100);
      vectorIds.add(vectorId);
    }
    if (!claimsBySource.has(claim.source_url)) claimsBySource.set(claim.source_url, 0);
    claimsBySource.set(claim.source_url, claimsBySource.get(claim.source_url) + 1);
  }

  const implementationInvariants = evidence.implementation_invariants ?? [];
  assert.ok(
    Array.isArray(implementationInvariants) && implementationInvariants.length <= 6,
    `${label}.implementation_invariants must contain at most 6 entries`,
  );
  const invariantIds = new Set();
  for (const [invariantIndex, invariant] of implementationInvariants.entries()) {
    const invariantLabel = `${label}.implementation_invariants[${invariantIndex}]`;
    assertBoundedString(invariant.id, `${invariantLabel}.id`, 3, 80);
    assert.match(
      invariant.id,
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      `${invariantLabel}.id must be kebab-case`,
    );
    assert.ok(!invariantIds.has(invariant.id), `${invariantLabel}.id must be unique`);
    invariantIds.add(invariant.id);
    assertBoundedString(invariant.fact, `${invariantLabel}.fact`, 20, 400);
    assert.ok(
      Array.isArray(invariant.vector_ids) &&
        invariant.vector_ids.length >= 1 &&
        invariant.vector_ids.length <= 24,
      `${invariantLabel}.vector_ids must contain 1-24 executable case ids`,
    );
    assert.equal(
      new Set(invariant.vector_ids).size,
      invariant.vector_ids.length,
      `${invariantLabel}.vector_ids must not contain duplicates`,
    );
    for (const vectorId of invariant.vector_ids) {
      assertBoundedString(vectorId, `${invariantLabel}.vector_ids[]`, 3, 100);
      vectorIds.add(vectorId);
    }
  }

  for (const source of record.sources.filter((item) =>
    ["official-authority", "primary-publication"].includes(item.role),
  )) {
    assert.ok(
      claimsBySource.has(source.url),
      `${label}: primary or official source lacks a bounded implementation claim: ${source.url}`,
    );
  }

  const fixturePath = path.join(root, evidence.fixture_path);
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  assert.equal(fixture.calculatorId, record.calculator_id, `${label}: fixture calculatorId mismatch`);
  const casesById = new Map((fixture.cases || []).map((testCase) => [testCase.id, testCase]));
  assert.equal(casesById.size, fixture.cases?.length, `${label}: fixture case ids must be unique`);

  const calculatorPath = path.join(root, evidence.calculator_path);
  const calculatorSource = readFileSync(calculatorPath, "utf8");
  const calculatorModule = await import(pathToFileURL(calculatorPath).href);
  const calculatorExport = Object.values(calculatorModule).find(
    (value) => value && typeof value === "object" && value.id === record.calculator_id,
  );
  assert.equal(
    typeof calculatorExport?.compute,
    "function",
    `${label}: calculator path must export compute() for ${record.calculator_id}`,
  );
  assert.equal(
    calculatorExport.guidelineVersion,
    evidence.metadata_expectation.equals,
    `${label}: executable calculator guidelineVersion drifted from the source-reviewed evidence`,
  );

  for (const vectorId of [...vectorIds].sort()) {
    const testCase = casesById.get(vectorId);
    assert.ok(testCase, `${label}: evidence vector does not exist: ${vectorId}`);
    assert.ok(testCase.inputs && typeof testCase.inputs === "object", `${label}: ${vectorId} needs literal inputs`);
    const result = calculatorExport.compute({ ...testCase.inputs });
    assertComputeExpectation(result, testCase.expect || {}, `${record.calculator_id}/${vectorId}`);
  }

  if (record.calculator_id === "kidney-biopsy-bleeding-risk") {
    assertSourceArtifactExtraction(evidence, fixture, calculatorSource, label);
  }
  if (record.calculator_id === "albi-score") {
    const audit = evidence.source_audit;
    assert.equal(typeof audit, "object", `${label}.source_audit is required`);
    assert.equal(audit.schema, "radulator-live-source-audit/v1", `${label}.source_audit.schema`);
    assert.equal(audit.command, "npm run test:albi-source", `${label}.source_audit.command`);
    assert.equal(
      audit.authority,
      "Johnson et al., Journal of Clinical Oncology 2015",
      `${label}.source_audit.authority`,
    );
    assert.deepEqual(
      audit.source_urls,
      ["https://pmc.ncbi.nlm.nih.gov/articles/PMC4322258/"],
      `${label}.source_audit.source_urls`,
    );
    assert.equal(audit.raw_source_bytes, 276164, `${label}.source_audit.raw_source_bytes`);
    assert.equal(audit.canonical_source_bytes, 276084, `${label}.source_audit.canonical_source_bytes`);
    assert.equal(
      audit.canonical_source_sha256,
      "5b76f4af10f9cf9b19382ebd4ba5e35a228e0e942bfb1759dbafbcd8737c81a3",
      `${label}.source_audit.canonical_source_sha256`,
    );
    assert.deepEqual(audit.canonicalization, [
      "replace ncbi_phid value with [volatile]",
      "replace csrfmiddlewaretoken value with [volatile]",
    ]);
    assert.deepEqual(audit.enforced_source_locators, {
      population: "Abstract > Patients and Methods (abstract1/sec2)",
      equation: "RESULTS (sec16), paragraph immediately before Table 2 (T2)",
      boundaries: "RESULTS (sec16), paragraph immediately after Table 2 (T2)",
    });
    assert.deepEqual(audit.vector_ids, [
      "published-representative-grade-1",
      "grade-1-upper-boundary",
      "grade-2-lower-interior",
      "grade-2-upper-boundary",
      "grade-3-lower-interior",
      "us-unit-equivalence",
    ]);
    assert.equal(audit.source_bytes_committed, false, `${label}.source_audit.source_bytes_committed`);
    for (const vectorId of audit.vector_ids) {
      assert.ok(casesById.has(vectorId), `${label}.source_audit: missing vector ${vectorId}`);
    }
  }
  if (record.calculator_id === "birads") {
    const audit = evidence.source_audit;
    assert.equal(typeof audit, "object", `${label}.source_audit is required`);
    assert.equal(
      audit.schema,
      "radulator-live-source-audit/v1",
      `${label}.source_audit.schema`,
    );
    assert.equal(
      audit.command,
      "npm run test:birads-fda-source",
      `${label}.source_audit.command`,
    );
    assert.equal(
      audit.authority,
      "American College of Radiology",
      `${label}.source_audit.authority`,
    );
    assert.deepEqual(
      audit.source_urls,
      [
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BIRADS-Poster.pdf",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Mammography.pdf",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Ultrasound.pdf",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-MRI.pdf",
      ],
      `${label}.source_audit.source_urls`,
    );
    assert.deepEqual(
      audit.vector_ids,
      [
        "missing-modality-fails-closed",
        "invalid-finding-type-fails-closed",
        "mammography-incomplete",
        "ultrasound-incomplete",
        "mri-incomplete",
        "known-biopsy-proven-malignancy",
        "negative-finding-requires-radiologist-assessment",
        "negative-screening",
        "benign-finding-requires-radiologist-assessment",
        "benign-finding",
        "typically-benign-calcifications-require-radiologist-assessment",
        "probably-benign-mass",
        "invalid-active-descriptor-fails-closed",
        "low-suspicion-mass",
        "moderate-suspicion-calcifications",
        "high-suspicion-spiculated-mass",
        "highly-suggestive-linear-calcifications",
        "category-5-inclusive-95-boundary",
        "probably-benign-selection-does-not-infer-from-descriptors",
        "screening-mammography-probably-benign-no-uncited-warning",
        "hidden-calcification-distribution-does-not-leak",
        "developing-asymmetry",
        "associated-features",
        "ultrasound-associated-features-source-exact",
        "mri-rejects-category-4-subdivision",
        "ultrasound-calcifications-use-unsplit-category-4",
        "ultrasound-mass-ignores-stale-mammography-density",
        "ultrasound-suspicious-category-4",
      ],
      `${label}.source_audit.vector_ids`,
    );
    assert.equal(
      audit.source_bytes_committed,
      false,
      `${label}.source_audit.source_bytes_committed`,
    );
    for (const vectorId of audit.vector_ids) {
      assert.ok(casesById.has(vectorId), `${label}.source_audit: missing vector ${vectorId}`);
    }
  }
  if (record.calculator_id === "bosniak") {
    const audit = evidence.source_audit;
    assert.equal(typeof audit, "object", `${label}.source_audit is required`);
    assert.equal(
      audit.schema,
      "radulator-live-source-audit/v1",
      `${label}.source_audit.schema`,
    );
    assert.equal(
      audit.command,
      "npm run test:bosniak-source",
      `${label}.source_audit.command`,
    );
    assert.equal(
      audit.authority,
      "Silverman et al., Radiology 2019 and CUA 2023",
      `${label}.source_audit.authority`,
    );
    assert.deepEqual(
      audit.source_urls,
      [
        "https://pmc.ncbi.nlm.nih.gov/articles/PMC6677285/?report=reader",
        "https://pmc.ncbi.nlm.nih.gov/articles/PMC10263289/?report=reader",
      ],
      `${label}.source_audit.source_urls`,
    );
    assert.deepEqual(
      audit.artifacts,
      [
        {
          id: "silverman-pmc-html",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6677285/?report=reader",
          host: "pmc.ncbi.nlm.nih.gov",
          path: "/articles/PMC6677285/",
          media_type: "text/html",
          raw_source_min_bytes: 300_000,
          raw_source_max_bytes: 1_000_000,
          canonical_source_bytes: 111_115,
          canonical_source_sha256:
            "007a4c01927d5a9fb4f8b0458dedc5793fe0f3d7c051fcb8f3267b76b57c95e5",
        },
        {
          id: "cua-pmc-html",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10263289/?report=reader",
          host: "pmc.ncbi.nlm.nih.gov",
          path: "/articles/PMC10263289/",
          media_type: "text/html",
          raw_source_min_bytes: 300_000,
          raw_source_max_bytes: 1_000_000,
          canonical_source_bytes: 77_293,
          canonical_source_sha256:
            "320f8aa91a3143c45a93856f840d4d81d39f0a6d4636eb10340bbd4293180324",
        },
      ],
      `${label}.source_audit.artifacts`,
    );
    assert.deepEqual(
      audit.source_text_verification,
      {
        silverman: [
          {
            claim_id: "bosniak-v2019-category-ii",
            section_id: "s5",
            locator:
              "HTML section #s5 (Recent Developments to Improve Characterization of Cystic Renal Masses)",
            required_text: "well-defined homogeneous masses of 70 hu or greater",
          },
          {
            claim_id: "bosniak-v2019-iif-iii-iv-features",
            section_id: "sec17",
            locator: "HTML section #sec17 (Bosniak IV)",
            required_text: "focal enhancing convex protrusion 4 mm or larger",
          },
          {
            claim_id: "bosniak-v2019-iif-iii-iv-features",
            section_id: "sec17",
            locator: "HTML section #sec17 (Bosniak IV)",
            required_text: "obtuse margins with the wall or septa",
          },
          {
            claim_id: "bosniak-v2019-ct-enhancement",
            section_id: "sec15",
            locator: "HTML section #sec15 (Bosniak IIF, count)",
            required_text: "\"many\" (four or more)",
          },
          {
            claim_id: "bosniak-v2019-ct-enhancement",
            section_id: "sec15",
            locator: "HTML section #sec15 (Bosniak IIF, enhancement)",
            required_text: "iif cystic mass must enhance",
          },
          {
            claim_id: "bosniak-v2019-ct-enhancement",
            section_id: "s4",
            locator: "HTML section #s4 (visual comparison)",
            required_text: "noncontrast and contrast material-enhanced images",
          },
          {
            claim_id: "bosniak-v2019-ct-enhancement",
            section_id: "s4",
            locator: "HTML section #s4 (measured enhancement)",
            required_text: "or can be quantitatively confirmed",
          },
          {
            claim_id: "bosniak-v2019-ct-enhancement",
            section_id: "tbl2",
            locator: "HTML section #tbl2 (Table 2, dagger footnote)",
            required_text: "might best be visualized at mri",
          },
        ],
        cua: [
          {
            id: "cua-title",
            identity: "h1",
            locator: "PMC HTML article H1 title",
            required_text:
              "2023 update - canadian urological association guideline: management of cystic renal lesions",
          },
          {
            id: "cua-doi",
            identity: "citation_doi",
            locator: "PMC HTML citation_doi metadata",
            required_text: "10.5489/cuaj.8389",
          },
          {
            id: "cua-iif-interval",
            section_id: "sec15",
            locator: "PMC HTML section #sec15 (Bosniak category IIF), recommendation 6",
            required_text:
              "for patients with a bosniak iif cyst, a followup every 6-12 months is suggested for the first year, and then yearly if the cyst is stable",
          },
          {
            id: "cua-iif-interval-evidence",
            section_id: "sec15",
            locator: "PMC HTML section #sec15 (Bosniak category IIF), recommendation 6 evidence grade",
            required_text: "expert opinion",
          },
          {
            id: "cua-iif-duration",
            section_id: "sec15",
            locator: "PMC HTML section #sec15 (Bosniak category IIF), recommendation 7",
            required_text:
              "for patients with a bosniak iif cyst that do not demonstrate progression on imaging, a followup of five years is suggested",
          },
          {
            id: "cua-iif-duration-evidence",
            section_id: "sec15",
            locator: "PMC HTML section #sec15 (Bosniak category IIF), recommendation 7 evidence grade",
            required_text: "conditional recommendation, very low certainty in evidence of effects",
          },
        ],
      },
      `${label}.source_audit.source_text_verification`,
    );
    assert.deepEqual(
      audit.vector_ids,
      [
        "exactly-70-hu-homogeneous-noncontrast-mass-category-ii",
        "exactly-4-mm-obtuse-margin-enhancing-nodule-category-iv",
        "minimally-thick-enhancing-wall-category-iif",
        "many-thin-septa-with-four-enhancing-category-iif",
        "mixed-many-thin-septa-fewer-than-four-enhancing-defer",
        "uncertain-enhancing-count-with-thin-enhancing-wall-defer",
        "noncontrast-only-with-recorded-nodule-enhancement-defer",
      ],
      `${label}.source_audit.vector_ids`,
    );
    assert.equal(
      audit.source_bytes_committed,
      false,
      `${label}.source_audit.source_bytes_committed`,
    );
    for (const vectorId of audit.vector_ids) {
      assert.ok(casesById.has(vectorId), `${label}.source_audit: missing vector ${vectorId}`);
    }
  }
  if (record.calculator_id === "fleischner") {
    assertFleischnerReviewedEvidenceLink(evidence, label);
    const audit = evidence.source_audit;
    const expectedSources = [
      "https://pubs.rsna.org/doi/10.1148/radiol.2017161659",
      "https://pubs.rsna.org/doi/10.1148/radiol.2017162894",
      "https://www.ncbi.nlm.nih.gov/books/NBK553863/table/ch5.Tab1/?report=objectonly",
      "https://www.ncbi.nlm.nih.gov/books/NBK553863/table/ch5.Tab2/?report=objectonly",
    ];
    assert.equal(typeof audit, "object", `${label}.source_audit is required`);
    assert.equal(audit.schema, "radulator-live-source-audit/v2", `${label}.source_audit.schema`);
    assert.equal(
      audit.command,
      "node scripts/audit-fleischner-primary-source.test.mjs",
      `${label}.source_audit.command`,
    );
    assert.equal(
      audit.authority,
      "Fleischner Society and RSNA 2017 hash-pinned publisher-origin Memento artifacts with NLM open table cross-checks",
      `${label}.source_audit.authority`,
    );
    assert.deepEqual(audit.source_urls, expectedSources, `${label}.source_audit.source_urls`);
    assert.deepEqual(
      audit.primary_metadata_dois,
      ["10.1148/radiol.2017161659", "10.1148/radiol.2017162894"],
      `${label}.source_audit.primary_metadata_dois`,
    );
    assert.equal(
      audit.primary_full_text_fetched_by_ci,
      true,
      `${label}.source_audit must record CI retrieval of the hash-pinned RSNA-origin Mementos`,
    );
    assert.deepEqual(
      audit.secondary_table_fragments,
      {
        "ch5.Tab1": {
          bytes: 3153,
          sha256: "d9cec9955406cd10d6ec93298dd61f1215dbdd18a38815a33d1af93407c1dbb9",
        },
        "ch5.Tab2": {
          bytes: 1912,
          sha256: "7e28fe2305cd1ce68afbd6bbd25e092f8301082085c7f8c6efec16d2b5b21997",
        },
      },
      `${label}.source_audit.secondary_table_fragments`,
    );
    assert.deepEqual(
      audit.vector_ids,
      [...casesById.keys()].sort(),
      `${label}.source_audit.vector_ids`,
    );
    assert.equal(audit.source_bytes_committed, false, `${label}.source_audit.source_bytes_committed`);
    assert.deepEqual(
      audit.literal_source_verification,
      {
        audit_schema: "radulator-fleischner-primary-source-audit/v4",
        parser: "pdfjs-dist/legacy/build/pdf.mjs",
        parser_version: "4.10.38",
        claim_count: 12,
        locator_assertion_count: 27,
        required_snippet_count: 37,
        trusted_exact_head_check: "Clinical Source Audits (exact head)",
      },
      `${label}.source_audit.literal_source_verification`,
    );
    for (const vectorId of audit.vector_ids) {
      assert.ok(casesById.has(vectorId), `${label}.source_audit: missing vector ${vectorId}`);
    }
  }
  if (record.calculator_id === "contrast-dosing") {
    const audit = evidence.source_audit;
    const expectedSources = [
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/ACR-Manual-on-Contrast-Media.pdf",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Adult.pdf",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Pediatric.pdf",
    ];
    assert.equal(typeof audit, "object", `${label}.source_audit is required`);
    assert.equal(audit.schema, "radulator-live-source-audit/v1", `${label}.source_audit.schema`);
    assert.equal(audit.command, "npm run test:contrast-source", `${label}.source_audit.command`);
    assert.equal(audit.authority, "American College of Radiology", `${label}.source_audit.authority`);
    assert.deepEqual(audit.source_urls, expectedSources, `${label}.source_audit.source_urls`);
    assert.deepEqual(
      audit.vector_ids,
      [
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
      ],
      `${label}.source_audit.vector_ids`,
    );
    assert.equal(audit.source_bytes_committed, false, `${label}.source_audit.source_bytes_committed`);
    for (const vectorId of audit.vector_ids) {
      assert.ok(casesById.has(vectorId), `${label}.source_audit: missing vector ${vectorId}`);
    }
    assert.deepEqual(
      calculatorExport.refs.slice(0, 3).map((reference) => reference.u),
      expectedSources,
      `${label}: runtime references must expose the exact ACR manual and reaction cards`,
    );
  }
}

const calculators = calculatorMetadata();
const registry = JSON.parse(readFileSync(registryPath, "utf8"));

assert.equal(registry.schema, "radulator-guideline-registry/v1");
assert.equal(registry.records.length, calculators.length);

const recordsByCalculator = new Map();
const calculatorsById = new Map(calculators.map((calculator) => [calculator.id, calculator]));
for (const [index, record] of registry.records.entries()) {
  const label = `records[${index}]`;
  assertBoundedString(record.calculator_id, `${label}.calculator_id`, 2, 80);
  assert.ok(!recordsByCalculator.has(record.calculator_id), `${record.calculator_id}: duplicate registry mapping`);
  recordsByCalculator.set(record.calculator_id, record);

  assertBoundedString(record.title, `${label}.title`, 3, 120);
  assertBoundedString(record.implemented_version, `${label}.implemented_version`, 3, 180);
  assertBoundedString(record.justification, `${label}.justification`, 20, 500);
  assert.ok(allowedBasisTypes.has(record.basis_type), `${label}.basis_type is unsupported`);
  assert.ok(allowedStatuses.has(record.verification_status), `${label}.verification_status is unsupported`);

  if (record.basis_type === "non-clinical") {
    assert.deepEqual(record.sources, [], `${label}: non-clinical rows must not invent clinical sources`);
  } else {
    assert.ok(Array.isArray(record.sources), `${label}.sources must be an array`);
    assert.ok(record.sources.length >= 1 && record.sources.length <= 6, `${label}.sources must contain 1-6 entries`);
  }

  for (const [sourceIndex, source] of record.sources.entries()) {
    const sourceLabel = `${label}.sources[${sourceIndex}]`;
    assertBoundedString(source.authority, `${sourceLabel}.authority`, 2, 120);
    assertBoundedString(source.title, `${sourceLabel}.title`, 3, 240);
    assert.ok(allowedSourceRoles.has(source.role), `${sourceLabel}.role is unsupported`);
    assertBoundedString(source.url, `${sourceLabel}.url`, 12, 400);
    const parsed = new URL(source.url);
    assert.equal(parsed.protocol, "https:", `${sourceLabel}.url must use HTTPS`);
    assert.ok(parsed.hostname.includes("."), `${sourceLabel}.url must use a bounded host`);
    if (source.artifact_sha256 !== undefined) {
      assert.match(
        source.artifact_sha256,
        /^[a-f0-9]{64}$/,
        `${sourceLabel}.artifact_sha256 must be a lowercase SHA-256 digest`,
      );
    }
  }

  if (record.verification_status === "verified") {
    assert.match(record.last_verified, /^\d{4}-\d{2}-\d{2}$/, `${label}.last_verified must be an ISO date`);
    assert.ok(record.sources.some((source) => source.role !== "supporting-publication"), `${label} lacks a primary or official source`);
    await assertExecutableImplementationEvidence(record, calculatorsById.get(record.calculator_id));
  } else {
    assert.equal(record.last_verified, null, `${label}: unverified rows cannot carry a verification date`);
    assert.equal(
      record.implementation_evidence,
      undefined,
      `${label}: seed-unverified rows cannot claim implementation evidence`,
    );
  }
}

for (const calculator of calculators) {
  const record = recordsByCalculator.get(calculator.id);
  assert.ok(record, `${calculator.filename}: ${calculator.id} lacks a registry mapping`);
  if (calculator.category === "Feedback") {
    assert.equal(record.basis_type, "non-clinical", `${calculator.id}: feedback must be explicitly non-clinical`);
  } else {
    assert.notEqual(record.basis_type, "non-clinical", `${calculator.id}: medical calculator cannot be non-clinical`);
  }
}

for (const [calculatorId, expected] of Object.entries({
  birads: {
    basis_type: "classification-system",
    last_verified: "2026-08-29",
    source_urls: [
      "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/BI-RADS",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BIRADS-Poster.pdf",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Mammography.pdf",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Ultrasound.pdf",
      "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-MRI.pdf",
    ],
  },
  "cac-mesa": {
    basis_type: "reference-dataset",
    source_url: "https://mesa-nhlbi.org/researchers/tools/cac-score-reference-values",
  },
  "cockcroft-gault": {
    basis_type: "published-formula",
    source_url: "https://pubmed.ncbi.nlm.nih.gov/1244564/",
  },
  pesi: {
    basis_type: "primary-model",
    source_url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2718410/",
  },
  "kidney-biopsy-bleeding-risk": {
    basis_type: "primary-model",
    source_url: "https://doi.org/10.1016/j.xkme.2026.101352",
  },
  fleischner: {
    basis_type: "clinical-guideline",
    last_verified: "2026-08-31",
    source_urls: [
      "https://pubs.rsna.org/doi/10.1148/radiol.2017161659",
      "https://pubs.rsna.org/doi/10.1148/radiol.2017162894",
    ],
  },
})) {
  const record = recordsByCalculator.get(calculatorId);
  assert.ok(record, `${calculatorId}: required dedicated registry row is missing`);
  assert.equal(record.basis_type, expected.basis_type);
  assert.equal(record.verification_status, "verified");
  if (expected.last_verified) assert.equal(record.last_verified, expected.last_verified);
  for (const sourceUrl of expected.source_urls ?? [expected.source_url]) {
    assert.ok(
      record.sources.some((source) => source.url === sourceUrl),
      `${calculatorId}: authoritative source is missing: ${sourceUrl}`,
    );
  }
}

console.log(`Guideline registry coverage verified for ${calculators.length} calculator exports.`);
