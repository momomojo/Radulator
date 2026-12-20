#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import process from "node:process";
import { getDocument as getPdfDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { fetchPinned } from "./lib/ncbi-fetch.mjs";
import { digest } from "./release-policy.mjs";

const GUIDELINE_DOI = "10.1148/radiol.2017161659";
const MEASUREMENT_DOI = "10.1148/radiol.2017162894";
const WRONG_MEASUREMENT_DOI = "10.1148/radiol.2017170044";
const GUIDELINE_URL = `https://pubs.rsna.org/doi/${GUIDELINE_DOI}`;
const MEASUREMENT_URL = `https://pubs.rsna.org/doi/${MEASUREMENT_DOI}`;
const MANIFEST_PATH =
  "docs/evidence/fleischner-2017-reviewed-evidence.json";
const FIXTURE_PATH = "tests/fixtures/compute/fleischner.json";
const CALCULATOR_PATH = "src/components/calculators/Fleischner.jsx";
const REGISTRY_PATH =
  "ops/hermes/radulator/skills/radulator-operations/references/guideline-versions.json";
const SOLID_TABLE_URL =
  "https://www.ncbi.nlm.nih.gov/books/NBK553863/table/ch5.Tab1/?report=objectonly";
const SUBSOLID_TABLE_URL =
  "https://www.ncbi.nlm.nih.gov/books/NBK553863/table/ch5.Tab2/?report=objectonly";
export const PINNED_NLM_TABLES_PATH =
  "docs/evidence/fleischner-2017-nlm-table-pins.json";

const EXPECTED_PAYLOAD_SHA256 =
  "e6446ba442742e612bc55b12f8f3f3f46c9d004cc326131013762f1e62b68811";
const EXPECTED_REVIEWED_VECTORS_SHA256 =
  "4f15e698faca2a32ebc28830ef6b94483249910d725148af4f8eb0695c0e08c8";
const EXPECTED_REVIEWER_REVISION =
  "fleischner-source-review/2026-08-31-r10";
const EXPECTED_REVIEWED_AT = "2026-08-31T01:21:01Z";
// Canonical-JSON digest of PINNED_NLM_TABLES_PATH; any edit to the pinned
// copy, its provenance or its comparison must update this reviewed constant.
const EXPECTED_PINNED_NLM_TABLES_SHA256 =
  "9b6afdb68a3fef320333320f07e5267f4c3d8b495a500a9de135b8dcfa41446f";

const EXPECTED_INVARIANT_IDS = [
  "fleischner-input-completeness-fail-closed",
  "fleischner-nodule-domain-boundary",
  "fleischner-measurement-input-geometry",
  "fleischner-state-consistency-fail-closed",
];

const EXPECTED_CLAIM_IDS = [
  "fleischner-2017-applicability",
  "fleischner-2017-characterization-and-ipln",
  "fleischner-2017-solid-table",
  "fleischner-2017-multiple-nodule-routing",
  "fleischner-2017-subsolid-table",
  "fleischner-2017-selected-subsolid-escalation",
  "fleischner-2017-part-solid-component-escalation",
  "fleischner-2017-risk-selection",
  "fleischner-2017-measurement-contract",
  "fleischner-2017-very-small-nodule-measurement",
  "nlm-fleischner-solid-table-cross-check",
  "nlm-fleischner-subsolid-table-cross-check",
];

const EXPECTED_SOLID_MATRIX_VECTOR_IDS = [
  "single-solid-5-low-no-routine-follow-up",
  "single-solid-5-high-optional-12-month-ct",
  "single-solid-6-low-preserves-late-ct-option",
  "single-solid-6-high-two-ct-intervals",
  "single-solid-8-low-preserves-late-ct-option",
  "single-solid-8-high-two-ct-intervals",
  "single-solid-9-consider-ct-pet-or-tissue",
  "single-solid-9-high-consider-ct-pet-or-tissue",
  "multiple-solid-5-low-no-routine-follow-up",
  "multiple-solid-5-high-optional-12-month-ct",
  "multiple-solid-6-low-preserves-late-ct-option",
  "multiple-solid-6-high-two-ct-intervals",
  "multiple-solid-8-low-preserves-late-ct-option",
  "multiple-solid-8-high-two-ct-intervals",
  "multiple-solid-9-low-uses-multiple-table-row",
  "multiple-solid-9-high-two-ct-intervals",
];

const EXPECTED_CRITICAL_VECTOR_IDS = [
  "definitively-benign-fat-or-calcification-routes-without-table",
  "typical-intrapulmonary-lymph-node-routes-without-table",
  "thick-section-characterization-fails-closed",
  "multiple-solid-any-ge6-dominant-5-uses-multiple-threshold",
  "multiple-solid-dominant-9-solitary-override",
  "multiple-subsolid-any-ge6-dominant-5-uses-cohort-threshold",
  "categorical-lte3-pure-ggo-linear-growth-claim-rejected",
  "categorical-lte3-pure-ggo-validated-volumetric-growth-claim-rejected",
  "categorical-lte3-solid-component-linear-growth-claim-rejected",
  "categorical-lte3-solid-component-missing-basis-requires-recharacterization",
  "categorical-lte3-solid-component-validated-volumetric-growth-claim-rejected",
  "categorical-lte3-solid-low-without-false-precision",
  "categorical-lte3-visually-new-component-requires-recharacterization",
  "numeric-3-mm-requires-categorical-pathway",
  "subsolid-missing-temporal-state-fails-closed",
  "single-ground-glass-6-established-growth-uses-annual-follow-up",
  "single-ground-glass-new-solid-component-reroutes-to-part-solid",
  "single-part-solid-6-component-5-persistent-uses-annual-follow-up",
  "single-part-solid-12-component-6-persistent-is-highly-suspicious",
  "part-solid-component-exceeding-overall-long-axis-rejected",
  "multiple-ground-glass-established-growth-uses-most-suspicious-route",
  "multiple-ground-glass-new-solid-component-uses-most-suspicious-route",
  "single-solid-10-valid-axes-accepted",
  "single-solid-10-axes-average-mismatch-rejected",
  "pure-ground-glass-sub2mm-change-cannot-claim-growth",
  "pure-ground-glass-missing-growth-basis-rejected",
  "solid-component-missing-growth-basis-rejected",
  "solid-component-unconfirmed-change-cannot-trigger-escalation",
  "single-ground-glass-validated-volumetric-growth-accepted",
  "uncertain-characterization-routes-without-table",
  "part-solid-categorical-linear-growth-claim-rejected",
  "part-solid-categorical-lte3-component-avoids-false-precision",
  "part-solid-categorical-new-component-escalates-without-false-precision",
  "part-solid-categorical-validated-volumetric-growth-claim-rejected",
  "part-solid-measured-component-at-3-mm-rejected",
  "part-solid-missing-component-mode-rejected",
  "single-part-solid-12-component-8-validated-volumetric-growth-escalates",
  "sub6-ground-glass-linear-component-growth-claim-rejected",
  "sub6-ground-glass-solid-component-missing-basis-requires-recharacterization",
  "sub6-ground-glass-validated-volumetric-component-growth-claim-rejected",
  "sub6-ground-glass-visually-new-component-requires-recharacterization",
  "sub6-part-solid-linear-component-growth-claim-rejected",
  "sub6-part-solid-solid-component-missing-basis-requires-recharacterization",
  "sub6-part-solid-validated-volumetric-component-growth-claim-rejected",
  "sub6-part-solid-visually-new-component-requires-recharacterization",
];

const EXPECTED_LIMITATIONS = [
  "CI retrieves hash-pinned Memento captures of RSNA-origin publisher artifacts and verifies rel=original provenance; it does not claim a successful live RSNA origin fetch.",
  "No measurement-statement PDF is pinned; HTML claims are machine-extracted from the publisher full-text fragment, while Figure 1 text is a hash-bound reviewed raster transcription whose exact link, bytes, format, and dimensions are verified by CI.",
  "The NLM tables are secondary cross-checks and cannot prove prose exceptions, risk interpretation, or measurement guidance.",
  "Source bindings and product invariants do not approve the runtime, pull request, deployment, or live site.",
  "If Memento retrieval is not an acceptable transport, release remains blocked until equivalent licensed or RSNA-delivered bytes can be pinned and verified.",
];

const EXPECTED_RSNA_ARTIFACTS = {
  guideline: {
    id: "guideline-vor-pdf",
    origin_url:
      "https://pubs.rsna.org/doi/pdf/10.1148/radiol.2017161659",
    retrieval_url:
      "https://web.archive.org/web/20211217024152id_/https://pubs.rsna.org/doi/pdf/10.1148/radiol.2017161659",
    retrieval_host: "web.archive.org",
    memento_datetime: "2021-12-17T02:41:52Z",
    rel_original_verified: true,
    origin_last_modified: "Wed, 14 Jun 2017 08:18:33 GMT",
    origin_etag: '"e6730c98d3cf943c"',
    media_type: "application/pdf",
    content_scope: "full-version-of-record-pdf",
    content_bytes: 1983895,
    content_sha256:
      "f5bb64d6e8d64dfd49f798b586435dc78e4f22d1174e0aee701bb9cd0f8f80b1",
    page_count: 16,
    direct_origin_fetch_status: 403,
  },
  measurement: {
    id: "measurement-fulltext",
    origin_url: MEASUREMENT_URL,
    retrieval_url:
      "https://web.archive.org/web/20220119075636id_/https://pubs.rsna.org/doi/10.1148/radiol.2017162894",
    retrieval_host: "web.archive.org",
    memento_datetime: "2022-01-19T07:56:36Z",
    rel_original_verified: true,
    origin_last_modified: null,
    origin_etag: null,
    media_type: "text/html",
    content_scope: "publisher-fulltext-html",
    content_bytes: 318344,
    content_sha256:
      "633592d2253388d5a3d441ec16cd34ddb04762fc964ec023706fc0bc12e6d2d1",
    direct_origin_fetch_status: 403,
    fragment: {
      start_marker: '<div class="hlFld-Fulltext">',
      end_marker: "</div><!--/fulltext content-->",
      end_marker_inclusive: true,
      marker_occurrences: [1, 1],
      content_bytes: 194120,
      content_sha256:
        "2d78355e8e35408d888f18c212cc8ea3cf9eb71e6dbad6327560bb1bf9d60e30",
    },
  },
  figure1: {
    id: "measurement-figure-1",
    origin_url:
      "https://pubs.rsna.org/cms/10.1148/radiol.2017162894/asset/images/medium/radiol.2017162894.fig1.gif",
    retrieval_url:
      "https://web.archive.org/web/20201021012528id_/https://pubs.rsna.org/cms/10.1148/radiol.2017162894/asset/images/medium/radiol.2017162894.fig1.gif",
    retrieval_host: "web.archive.org",
    memento_datetime: "2020-10-21T01:25:28Z",
    rel_original_verified: true,
    origin_last_modified: "Thu, 15 Mar 2018 16:55:54 GMT",
    origin_etag: '"/4Dkotn4rPc"',
    media_type: "image/gif",
    content_scope: "publisher-figure-1",
    content_bytes: 62198,
    content_sha256:
      "5ec3df4bb0491f3d0eca1d84b85bd77882161d9c5628c0151b24f7e5a8f070a9",
    direct_origin_fetch_status: 403,
  },
};

// Transport-only re-pins of reviewed Memento captures. The reviewed manifest
// keeps the capture it reviewed. When the archive stops serving that capture
// and redirects to another capture of the same bytes, only the capture locator
// (retrieval URL, Memento-Datetime, origin ETag) may be re-pinned here:
// applyMementoRecapture() rejects a re-pin whose payload bytes or SHA-256
// differ from the reviewed artifact, and verifyMementoArtifact() still checks
// the downloaded bytes against that reviewed SHA-256.
export const MEMENTO_RECAPTURES = Object.freeze({
  "measurement-figure-1": Object.freeze({
    retrieval_url:
      "https://web.archive.org/web/20220119110601id_/https://pubs.rsna.org/cms/10.1148/radiol.2017162894/asset/images/medium/radiol.2017162894.fig1.gif",
    memento_datetime: "2022-01-19T11:06:01Z",
    origin_etag: '"36aed1d449f2d313"',
    content_bytes: 62198,
    content_sha256:
      "5ec3df4bb0491f3d0eca1d84b85bd77882161d9c5628c0151b24f7e5a8f070a9",
    repinned_on: "2026-09-24",
    reason:
      "The archive redirects the reviewed 2020-10-21 capture to this capture, whose payload has the identical SHA-256.",
  }),
});

function mementoRecapture(artifactId) {
  return Object.hasOwn(MEMENTO_RECAPTURES, artifactId)
    ? MEMENTO_RECAPTURES[artifactId]
    : undefined;
}

const EXPECTED_REVIEWED_TRANSCRIPTION = {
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
};

const EXPECTED_LITERAL_SOURCE_VERIFICATION = {
  audit_schema: "radulator-fleischner-primary-source-audit/v4",
  parser: "pdfjs-dist/legacy/build/pdf.mjs",
  parser_version: "4.10.38",
  claim_count: 12,
  locator_assertion_count: 27,
  required_snippet_count: 37,
  trusted_exact_head_check: "Clinical Source Audits (exact head)",
};

export const EXPECTED_TABLES = Object.freeze({
  solid: Object.freeze({
    sourceId: "nlm-fleischner-solid-table",
    label: "solid table",
    url: SOLID_TABLE_URL,
    objectId: "ch5.Tab1",
    bytes: 3153,
    sha256:
      "d9cec9955406cd10d6ec93298dd61f1215dbdd18a38815a33d1af93407c1dbb9",
    locatorTextSha256:
      "5a9a7516677d89bebaacb9febb486dad0946ab8170a5047d52a20ab623648c5e",
    expectedHtmlSnippets: Object.freeze([
      "No routine follow-up",
      "Optional CT at 12 months",
      "CT at 6&#x02013;12 months, then consider CT at 18&#x02013;24 months",
      "CT at 6&#x02013;12 months, then CT at 18&#x02013;24 months",
      "Consider CT, PET/CT or tissue sampling at 3 months",
      "CT at 3&#x02013;6 months, then consider CT at 18&#x02013;24 months",
      "CT at 3&#x02013;6 months, then CT at 18&#x02013;24 months",
    ]),
  }),
  subsolid: Object.freeze({
    sourceId: "nlm-fleischner-subsolid-table",
    label: "subsolid table",
    url: SUBSOLID_TABLE_URL,
    objectId: "ch5.Tab2",
    bytes: 1912,
    sha256:
      "7e28fe2305cd1ce68afbd6bbd25e092f8301082085c7f8c6efec16d2b5b21997",
    locatorTextSha256:
      "fee89cdab0d0498ac55ecb9bb6f655fe555ca9a857fd662636dd5304447ae3e9",
    expectedHtmlSnippets: Object.freeze([
      "CT at 6&#x02013;12 months to confirm persistence, then CT every 2 years until 5 years",
      "If unchanged and solid component remains &#x0003c;6 mm, annual CT should be performed for 5 years",
      "CT at 3&#x02013;6 months. If stable, consider CT at 2 and 4 years",
      "CT at 3&#x02013;6 months. Subsequent management based on the most suspicious nodule(s)",
    ]),
  }),
});

// NLM Bookshelf answers automated table requests with this reCAPTCHA
// interstitial (HTTP 200, text/html, unchanged URL, no <table>). All signals
// are required; anything else without the table still fails closed.
const NLM_BOT_CHALLENGE_STATUS = "challenged-by-nlm-bot-protection";
const NLM_BOT_CHALLENGE_TITLE = "Checking your browser - reCAPTCHA";
const NLM_BOT_CHALLENGE_MARKERS = Object.freeze([
  "https://www.google.com/recaptcha/challengepage",
  'class="g-recaptcha"',
]);

// Qualifiers whose presence changes a follow-up recommendation's meaning;
// compared cells must agree on these and on every interval token.
const FOLLOW_UP_QUALIFIERS = Object.freeze([
  ["no routine", /\bno routine\b/i],
  ["optional", /\boptional\b/i],
  ["consider", /\bconsider\b/i],
  ["then", /\bthen\b/i],
  ["persistence", /\bpersistence\b/i],
  ["annual", /\bannual\b/i],
  ["every", /\bevery\b/i],
  ["most suspicious", /\bmost suspicious\b/i],
  ["PET/CT", /\bPET\/CT\b/i],
  ["tissue sampling", /\btissue sampling\b/i],
]);

const RETRYABLE_HTTP_STATUSES = new Set([
  408,
  425,
  429,
  500,
  502,
  503,
  504,
]);

class NonRetryableRetrievalError extends Error {}

function sha256(value) {
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return createHash("sha256").update(value).digest("hex");
  }
  return digest(value);
}

function retryDelayMilliseconds(response, attempt, baseDelayMs, maxDelayMs) {
  const retryAfter = response?.headers?.get?.("retry-after")?.trim();
  let requestedDelay;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      requestedDelay = seconds * 1_000;
    } else {
      const retryDate = Date.parse(retryAfter);
      if (Number.isFinite(retryDate)) {
        requestedDelay = Math.max(0, retryDate - Date.now());
      }
    }
  }
  const exponentialDelay = baseDelayMs * 2 ** (attempt - 1);
  return Math.min(maxDelayMs, requestedDelay ?? exponentialDelay);
}

function assertExactKeys(value, expectedKeys, label) {
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value),
    `${label}: expected an object`,
  );
  assert.deepEqual(
    Object.keys(value).sort(),
    [...expectedKeys].sort(),
    `${label}: schema keys`,
  );
}

function assertUniqueStrings(values, label) {
  assert.ok(Array.isArray(values) && values.length > 0, `${label}: empty`);
  assert.equal(
    values.every((value) => typeof value === "string" && value.length > 0),
    true,
    `${label}: all entries must be non-empty strings`,
  );
  assert.equal(new Set(values).size, values.length, `${label}: duplicate entry`);
}

/**
 * Fetch and parse one resource. HTTP responses are retried only for the
 * explicitly transient statuses. Network/body-read failures remain retryable;
 * URL and content-type policy failures are deterministic and fail immediately.
 */
export async function fetchParsedResource(
  url,
  {
    label = url,
    parseAs,
    expectedContentType,
    validateFinalUrl,
    fetchImpl = globalThis.fetch,
    maxAttempts = 3,
    sleepImpl = delay,
    baseDelayMs = 250,
    maxDelayMs = 2_000,
  },
) {
  assert.ok(
    parseAs === "json" || parseAs === "text" || parseAs === "bytes",
    `${label}: parse mode`,
  );
  assert.ok(
    typeof expectedContentType === "string" && expectedContentType.length > 0,
    `${label}: expected content type`,
  );
  assert.equal(typeof fetchImpl, "function", `${label}: fetch implementation`);
  assert.ok(Number.isInteger(maxAttempts) && maxAttempts >= 1, `${label}: attempts`);
  assert.equal(typeof sleepImpl, "function", `${label}: sleep implementation`);
  assert.ok(Number.isFinite(baseDelayMs) && baseDelayMs >= 0, `${label}: base delay`);
  assert.ok(Number.isFinite(maxDelayMs) && maxDelayMs >= 0, `${label}: max delay`);

  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          accept:
            parseAs === "json"
              ? "application/json"
              : parseAs === "bytes"
                ? "application/pdf,image/gif,text/html,application/xhtml+xml,application/octet-stream"
              : "text/html,application/xhtml+xml",
          "user-agent": "Radulator-Fleischner-source-audit/3",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) break;
      await sleepImpl(
        retryDelayMilliseconds(null, attempt, baseDelayMs, maxDelayMs),
      );
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel?.();
      const statusError = new Error(`${label}: HTTP ${response.status}`);
      if (!RETRYABLE_HTTP_STATUSES.has(response.status)) {
        throw new NonRetryableRetrievalError(statusError.message);
      }
      lastError = statusError;
      if (attempt === maxAttempts) break;
      await sleepImpl(
        retryDelayMilliseconds(response, attempt, baseDelayMs, maxDelayMs),
      );
      continue;
    }

    try {
      if (validateFinalUrl) {
        try {
          validateFinalUrl(new URL(response.url));
        } catch (error) {
          throw new NonRetryableRetrievalError(
            `${label}: unexpected final URL ${response.url} (${error.message})`,
          );
        }
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (
        !contentType
          .toLowerCase()
          .includes(expectedContentType.toLowerCase())
      ) {
        throw new NonRetryableRetrievalError(
          `${label}: unexpected content-type ${contentType || "<missing>"}`,
        );
      }

      const body =
        parseAs === "json"
          ? await response.json()
          : parseAs === "bytes"
            ? Buffer.from(await response.arrayBuffer())
            : await response.text();
      return { body, finalUrl: response.url, contentType, headers: response.headers };
    } catch (error) {
      if (error instanceof NonRetryableRetrievalError) throw error;
      lastError = error;
      if (attempt === maxAttempts) break;
      await sleepImpl(
        retryDelayMilliseconds(response, attempt, baseDelayMs, maxDelayMs),
      );
    }
  }

  assert.fail(
    `${label}: retrieval failed after ${maxAttempts} attempts (${lastError})`,
  );
}

function bufferOccurrenceCount(buffer, marker) {
  const markerBytes = Buffer.from(marker);
  assert.ok(markerBytes.length > 0, "fragment marker must not be empty");
  let count = 0;
  let offset = 0;
  while (offset <= buffer.length - markerBytes.length) {
    const index = buffer.indexOf(markerBytes, offset);
    if (index < 0) break;
    count += 1;
    offset = index + markerBytes.length;
  }
  return count;
}

function originalLinkUrls(linkHeader) {
  const urls = [];
  const linkPattern = /<([^>]+)>([^,]*)/g;
  for (const match of String(linkHeader ?? "").matchAll(linkPattern)) {
    const parameters = match[2];
    const relMatch = parameters.match(/(?:^|;)\s*rel\s*=\s*(?:"([^"]+)"|([^;,\s]+))/i);
    const relations = (relMatch?.[1] ?? relMatch?.[2] ?? "")
      .split(/\s+/)
      .filter(Boolean);
    if (relations.includes("original")) urls.push(match[1]);
  }
  return urls;
}

function isoFromHttpDate(value, label) {
  assert.ok(value, `${label}: missing header`);
  const milliseconds = Date.parse(value);
  assert.ok(Number.isFinite(milliseconds), `${label}: invalid HTTP date`);
  return new Date(milliseconds).toISOString().replace(".000Z", "Z");
}

/**
 * Apply a transport-only re-pin to a reviewed Memento artifact. Only the
 * capture locator changes; the re-pin must declare the reviewed payload
 * bytes and SHA-256, the same publisher origin, and a URL timestamp that
 * matches its Memento-Datetime. Artifacts without a re-pin are unchanged.
 */
export function applyMementoRecapture(
  artifact,
  recapture = mementoRecapture(artifact?.id),
) {
  assert.ok(artifact && typeof artifact === "object", "Memento artifact: object");
  if (recapture === undefined) return artifact;
  const label = `Memento ${artifact.id} re-pin`;
  assertExactKeys(
    recapture,
    [
      "retrieval_url",
      "memento_datetime",
      "origin_etag",
      "content_bytes",
      "content_sha256",
      "repinned_on",
      "reason",
    ],
    label,
  );
  assert.equal(
    recapture.content_sha256,
    artifact.content_sha256,
    `${label}: payload SHA-256 must be identical to the reviewed capture`,
  );
  assert.equal(
    recapture.content_bytes,
    artifact.content_bytes,
    `${label}: payload bytes must be identical to the reviewed capture`,
  );
  const capture = /^https:\/\/web\.archive\.org\/web\/(\d{14})id_\/(.+)$/.exec(
    String(recapture.retrieval_url),
  );
  assert.ok(capture, `${label}: exact raw-capture id_ URL`);
  assert.equal(capture[2], artifact.origin_url, `${label}: same publisher origin`);
  const stamp = capture[1];
  assert.equal(
    `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}Z`,
    recapture.memento_datetime,
    `${label}: URL timestamp must match Memento-Datetime`,
  );
  assert.notEqual(
    recapture.retrieval_url,
    artifact.retrieval_url,
    `${label}: must name a different capture`,
  );
  assert.ok(
    recapture.origin_etag === null || typeof recapture.origin_etag === "string",
    `${label}: origin ETag`,
  );
  assert.match(recapture.repinned_on, /^\d{4}-\d{2}-\d{2}$/, `${label}: date`);
  assertUniqueStrings([recapture.reason], `${label}: reason`);
  return {
    ...artifact,
    retrieval_url: recapture.retrieval_url,
    memento_datetime: recapture.memento_datetime,
    origin_etag: recapture.origin_etag,
  };
}

/**
 * Retrieve and byte-verify one exact Wayback `id_` capture. This verifies the
 * capture's publisher origin relationship; it deliberately does not contact
 * or claim success from the current publisher origin.
 */
export async function verifyMementoArtifact(
  artifact,
  {
    byteSignature = null,
    fetchImpl = globalThis.fetch,
    maxAttempts = 3,
    sleepImpl = delay,
  } = {},
) {
  assert.ok(artifact && typeof artifact === "object", "Memento artifact: object");
  const label = `Memento ${artifact.id}`;
  for (const key of [
    "id",
    "origin_url",
    "retrieval_url",
    "retrieval_host",
    "memento_datetime",
    "media_type",
    "content_scope",
    "content_sha256",
  ]) {
    assert.ok(
      typeof artifact[key] === "string" && artifact[key].length > 0,
      `${label}: ${key}`,
    );
  }
  assert.equal(artifact.retrieval_host, "web.archive.org", `${label}: host`);
  assert.equal(
    new URL(artifact.retrieval_url).hostname,
    artifact.retrieval_host,
    `${label}: retrieval URL host`,
  );
  assert.ok(
    artifact.retrieval_url.includes("id_/"),
    `${label}: exact raw-capture id_ URL`,
  );
  assert.equal(
    artifact.rel_original_verified,
    true,
    `${label}: manifest rel=original`,
  );
  assert.ok(
    Number.isInteger(artifact.content_bytes) && artifact.content_bytes > 0,
    `${label}: content bytes`,
  );
  assert.match(artifact.content_sha256, /^[a-f0-9]{64}$/, `${label}: SHA-256`);

  const { body, finalUrl, headers } = await fetchParsedResource(
    artifact.retrieval_url,
    {
      label,
      parseAs: "bytes",
      expectedContentType: artifact.media_type,
      validateFinalUrl(finalUrlValue) {
        assert.equal(finalUrlValue.href, artifact.retrieval_url);
      },
      fetchImpl,
      maxAttempts,
      sleepImpl,
    },
  );

  assert.equal(finalUrl, artifact.retrieval_url, `${label}: final URL`);
  assert.deepEqual(
    originalLinkUrls(headers.get("link")),
    [artifact.origin_url],
    `${label}: rel=original`,
  );
  assert.equal(
    isoFromHttpDate(headers.get("memento-datetime"), `${label}: Memento-Datetime`),
    artifact.memento_datetime,
    `${label}: Memento-Datetime`,
  );
  isoFromHttpDate(headers.get("x-archive-orig-date"), `${label}: origin Date`);

  for (const [manifestKey, headerName] of [
    ["origin_last_modified", "x-archive-orig-last-modified"],
    ["origin_etag", "x-archive-orig-etag"],
  ]) {
    assert.equal(
      headers.get(headerName),
      artifact[manifestKey],
      `${label}: ${headerName}`,
    );
  }

  assert.equal(body.length, artifact.content_bytes, `${label}: bytes`);
  assert.equal(sha256(body), artifact.content_sha256, `${label}: SHA-256`);
  if (byteSignature !== null) {
    assert.ok(
      typeof byteSignature === "string" && byteSignature.length > 0,
      `${label}: byte signature`,
    );
    assert.equal(
      body.subarray(0, Buffer.byteLength(byteSignature)).toString("ascii"),
      byteSignature,
      `${label}: byte signature`,
    );
  }

  let fragment = null;
  let fragmentBytes = null;
  if (artifact.fragment !== undefined) {
    assertExactKeys(
      artifact.fragment,
      [
        "start_marker",
        "end_marker",
        "end_marker_inclusive",
        "marker_occurrences",
        "content_bytes",
        "content_sha256",
      ],
      `${label}: fragment`,
    );
    const startCount = bufferOccurrenceCount(body, artifact.fragment.start_marker);
    const endCount = bufferOccurrenceCount(body, artifact.fragment.end_marker);
    assert.deepEqual(
      [startCount, endCount],
      artifact.fragment.marker_occurrences,
      `${label}: fragment marker occurrences`,
    );
    assert.deepEqual(
      artifact.fragment.marker_occurrences,
      [1, 1],
      `${label}: unique fragment marker occurrences`,
    );
    assert.equal(
      artifact.fragment.end_marker_inclusive,
      true,
      `${label}: fragment end marker must be inclusive`,
    );
    const start = body.indexOf(Buffer.from(artifact.fragment.start_marker));
    const endMarkerStart = body.indexOf(
      Buffer.from(artifact.fragment.end_marker),
      start + Buffer.byteLength(artifact.fragment.start_marker),
    );
    assert.ok(start >= 0 && endMarkerStart > start, `${label}: fragment bounds`);
    const end = endMarkerStart + Buffer.byteLength(artifact.fragment.end_marker);
    fragmentBytes = body.subarray(start, end);
    assert.equal(
      fragmentBytes.length,
      artifact.fragment.content_bytes,
      `${label}: fragment bytes`,
    );
    assert.equal(
      sha256(fragmentBytes),
      artifact.fragment.content_sha256,
      `${label}: fragment SHA-256`,
    );
    fragment = {
      content_bytes: fragmentBytes.length,
      content_sha256: sha256(fragmentBytes),
      marker_occurrences: [startCount, endCount],
      end_marker_inclusive: true,
    };
  }

  const verification = {
    id: artifact.id,
    origin_url: artifact.origin_url,
    retrieval_url: artifact.retrieval_url,
    final_url: finalUrl,
    retrieval_host: artifact.retrieval_host,
    memento_datetime: artifact.memento_datetime,
    rel_original_verified: true,
    origin_headers_verified: true,
    origin_last_modified: artifact.origin_last_modified,
    origin_etag: artifact.origin_etag,
    media_type: artifact.media_type,
    content_scope: artifact.content_scope,
    content_bytes: body.length,
    content_sha256: sha256(body),
    byte_signature_verified: byteSignature,
    fragment,
  };
  Object.defineProperties(verification, {
    verified_bytes: {
      value: body,
      enumerable: false,
    },
    verified_fragment_bytes: {
      value: fragmentBytes,
      enumerable: false,
    },
  });
  return verification;
}

function regexEscape(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeLiteralText(value) {
  return normalizeWhitespace(
    String(value)
      .normalize("NFKC")
      .replace(/[\u2012\u2013\u2014\u2212]/g, "-")
      .replace(/\u2020/g, " ")
      .replace(/\u2264/g, "<=")
      .replace(/\u2265/g, ">=")
      .replace(/\s+([,.;:])/g, "$1"),
  );
}

function pdfItemsText(items) {
  let text = "";
  let previousItem = null;
  for (const item of items) {
    const current = String(item.str ?? "");
    if (current.length === 0) {
      previousItem = item;
      continue;
    }
    const joinsWrappedWord =
      previousItem?.hasEOL === true &&
      /[A-Za-z]-$/.test(text) &&
      /^[a-z]/.test(current);
    if (joinsWrappedWord) {
      text = `${text.slice(0, -1)}${current}`;
    } else {
      text = `${text}${text.length > 0 ? " " : ""}${current}`;
    }
    previousItem = item;
  }
  return normalizeLiteralText(text);
}

function htmlText(value) {
  const namedEntities = new Map([
    ["amp", "&"],
    ["apos", "'"],
    ["gt", ">"],
    ["le", "≤"],
    ["lt", "<"],
    ["ge", "≥"],
    ["mdash", "—"],
    ["ndash", "–"],
    ["nbsp", " "],
    ["quot", '"'],
    ["shy", ""],
    ["thinsp", " "],
  ]);
  return normalizeLiteralText(
    String(value)
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
        String.fromCodePoint(Number.parseInt(hex, 16)),
      )
      .replace(/&#([0-9]+);/g, (_, decimal) =>
        String.fromCodePoint(Number.parseInt(decimal, 10)),
      )
      .replace(/&([a-z]+);/gi, (entity, name) =>
        namedEntities.has(name.toLowerCase())
          ? namedEntities.get(name.toLowerCase())
          : entity,
      ),
  );
}

export function extractHtmlLiteralText(value) {
  const text =
    Buffer.isBuffer(value) || ArrayBuffer.isView(value)
      ? Buffer.from(
          value.buffer,
          value.byteOffset,
          value.byteLength,
        ).toString("utf8")
      : String(value);
  return htmlText(text);
}

export async function extractPdfPageTexts(
  pdfBytes,
  pageNumbers,
  {
    artifactId = "guideline-vor-pdf",
    expectedPageCount = EXPECTED_RSNA_ARTIFACTS.guideline.page_count,
    getDocumentImpl = getPdfDocument,
  } = {},
) {
  assert.ok(
    Buffer.isBuffer(pdfBytes) || ArrayBuffer.isView(pdfBytes),
    `${artifactId}: PDF bytes`,
  );
  assertUniqueStrings([artifactId], `${artifactId}: artifact ID`);
  assert.ok(Array.isArray(pageNumbers) && pageNumbers.length > 0, `${artifactId}: pages`);
  assert.equal(
    new Set(pageNumbers).size,
    pageNumbers.length,
    `${artifactId}: duplicate page`,
  );
  assert.equal(typeof getDocumentImpl, "function", `${artifactId}: PDF parser`);
  assert.ok(
    Number.isInteger(expectedPageCount) && expectedPageCount > 0,
    `${artifactId}: expected page count`,
  );

  const loadingTask = getDocumentImpl({
    data: Uint8Array.from(pdfBytes),
    disableFontFace: true,
    useSystemFonts: false,
  });
  const document = await loadingTask.promise;
  try {
    assert.equal(
      document.numPages,
      expectedPageCount,
      `${artifactId}: expected ${expectedPageCount} PDF pages, received ${document.numPages}`,
    );
    const pages = new Map();
    for (const pageNumber of pageNumbers) {
      assert.ok(
        Number.isInteger(pageNumber) &&
          pageNumber >= 1 &&
          pageNumber <= document.numPages,
        `${artifactId}: invalid page ${pageNumber}`,
      );
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = pdfItemsText(content.items);
      assert.ok(text.length > 0, `${artifactId}: empty page ${pageNumber}`);
      pages.set(`${artifactId}:pdf-page:${pageNumber}`, text);
    }
    return pages;
  } finally {
    await document.destroy?.();
  }
}

export function extractHtmlLocatorTexts(
  fragmentBytes,
  {
    artifactId = "measurement-fulltext",
    sectionIds = [],
    figureIds = [],
  } = {},
) {
  assert.ok(
    Buffer.isBuffer(fragmentBytes) || ArrayBuffer.isView(fragmentBytes),
    `${artifactId}: HTML bytes`,
  );
  assertUniqueStrings([artifactId], `${artifactId}: artifact ID`);
  if (sectionIds.length > 0) assertUniqueStrings(sectionIds, `${artifactId}: section IDs`);
  if (figureIds.length > 0) assertUniqueStrings(figureIds, `${artifactId}: figure IDs`);
  assert.ok(sectionIds.length + figureIds.length > 0, `${artifactId}: locators`);
  const fragment = Buffer.from(
    fragmentBytes.buffer,
    fragmentBytes.byteOffset,
    fragmentBytes.byteLength,
  ).toString("utf8");
  const locators = new Map();

  const sectionStarts = sectionIds.map((sectionId) => {
    assert.match(sectionId, /^_i\d+$/, `${artifactId}: section ID`);
    const startPattern = new RegExp(
      `<h[1-6][^>]*\\bid=["']${regexEscape(sectionId)}["'][^>]*>`,
      "gi",
    );
    const starts = [...fragment.matchAll(startPattern)];
    assert.equal(
      starts.length,
      1,
      `${artifactId}: expected exactly one section ${sectionId}`,
    );
    return {
      id: sectionId,
      index: starts[0].index,
      openingTag: starts[0][0],
    };
  });
  assert.deepEqual(
    sectionStarts.map(({ index }) => index),
    sectionStarts.map(({ index }) => index).sort((left, right) => left - right),
    `${artifactId}: section anchors must follow document order`,
  );

  for (const { id: sectionId, index: start, openingTag } of sectionStarts) {
    const remainder = fragment.slice(start + openingTag.length);
    const next = /<h[1-6][^>]*\bid=["']_i\d+["'][^>]*>/i.exec(remainder);
    const text = htmlText(
      openingTag + remainder.slice(0, next?.index ?? remainder.length),
    );
    assert.ok(text.length > 0, `${artifactId}: empty section ${sectionId}`);
    locators.set(`${artifactId}:html-section:#${sectionId}`, text);
  }

  for (const figureId of figureIds) {
    assert.match(figureId, /^fig\d+$/, `${artifactId}: figure ID`);
    const startPattern = new RegExp(
      `<figure[^>]*\\bid=["']${regexEscape(figureId)}["'][^>]*>`,
      "gi",
    );
    const starts = [...fragment.matchAll(startPattern)];
    assert.equal(
      starts.length,
      1,
      `${artifactId}: expected exactly one figure ${figureId}`,
    );
    const start = starts[0].index;
    const close = fragment.indexOf("</figure>", start);
    assert.ok(close > start, `${artifactId}: unclosed figure ${figureId}`);
    const text = htmlText(fragment.slice(start, close + "</figure>".length));
    assert.ok(text.length > 0, `${artifactId}: empty figure ${figureId}`);
    locators.set(`${artifactId}:html-figure:#${figureId}`, text);
  }

  return locators;
}

export function verifyPinnedFigureArtifact(
  fragmentBytes,
  figureBytes,
  {
    artifactId,
    figureId,
    expectedOriginUrl,
    expectedWidth,
    expectedHeight,
  } = {},
) {
  assert.ok(
    Buffer.isBuffer(fragmentBytes) || ArrayBuffer.isView(fragmentBytes),
    `${artifactId}: HTML bytes`,
  );
  assert.ok(
    Buffer.isBuffer(figureBytes) || ArrayBuffer.isView(figureBytes),
    `${artifactId}: figure bytes`,
  );
  assertUniqueStrings(
    [artifactId, figureId, expectedOriginUrl],
    "pinned figure identity",
  );
  assert.match(figureId, /^fig\d+$/, `${artifactId}: figure ID`);
  assert.ok(
    Number.isInteger(expectedWidth) && expectedWidth > 0,
    `${artifactId}: expected width`,
  );
  assert.ok(
    Number.isInteger(expectedHeight) && expectedHeight > 0,
    `${artifactId}: expected height`,
  );

  const fragment = Buffer.from(
    fragmentBytes.buffer,
    fragmentBytes.byteOffset,
    fragmentBytes.byteLength,
  ).toString("utf8");
  const figurePattern = new RegExp(
    `<figure[^>]*\\bid=["']${regexEscape(figureId)}["'][^>]*>`,
    "gi",
  );
  const figureStarts = [...fragment.matchAll(figurePattern)];
  assert.equal(
    figureStarts.length,
    1,
    `${artifactId}: expected exactly one linked figure ${figureId}`,
  );
  const figureStart = figureStarts[0].index;
  const figureEnd = fragment.indexOf("</figure>", figureStart);
  assert.ok(figureEnd > figureStart, `${artifactId}: unclosed figure ${figureId}`);
  const figureHtml = fragment.slice(
    figureStart,
    figureEnd + "</figure>".length,
  );
  const imageTags = [...figureHtml.matchAll(/<img\b[^>]*>/gi)];
  assert.equal(
    imageTags.length,
    1,
    `${artifactId}: expected exactly one image for ${figureId}`,
  );
  const imageMatches = [
    ...imageTags[0][0].matchAll(/(?:^|\s)src=["']([^"']+)["']/gi),
  ];
  assert.equal(
    imageMatches.length,
    1,
    `${artifactId}: expected exactly one src for ${figureId}`,
  );
  const linkedOriginUrl = new URL(
    imageMatches[0][1],
    expectedOriginUrl,
  ).toString();
  assert.equal(
    linkedOriginUrl,
    expectedOriginUrl,
    `${artifactId}: publisher figure link`,
  );

  const bytes = Buffer.from(
    figureBytes.buffer,
    figureBytes.byteOffset,
    figureBytes.byteLength,
  );
  assert.ok(bytes.length >= 10, `${artifactId}: truncated GIF`);
  const format = bytes.subarray(0, 6).toString("ascii");
  assert.match(format, /^GIF8[79]a$/, `${artifactId}: GIF signature`);
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  assert.equal(width, expectedWidth, `${artifactId}: GIF width`);
  assert.equal(height, expectedHeight, `${artifactId}: GIF height`);

  return {
    artifact_id: artifactId,
    figure_id: figureId,
    linked_origin_url: linkedOriginUrl,
    format,
    width,
    height,
  };
}

export function verifyLiteralSourceBindings(
  claims,
  locatorTexts,
  { expectedClaimIds, fixtureCases } = {},
) {
  assert.ok(Array.isArray(claims) && claims.length > 0, "literal bindings: claims");
  assert.equal(locatorTexts instanceof Map, true, "literal bindings: locator map");
  assertUniqueStrings(expectedClaimIds, "literal bindings: expected claim IDs");
  const claimIds = claims.map((claim) => claim.id);
  assertUniqueStrings(claimIds, "literal bindings: claim IDs");
  assert.deepEqual(
    claimIds,
    expectedClaimIds,
    "literal bindings: exact claim ID set",
  );
  assert.ok(
    Array.isArray(fixtureCases) && fixtureCases.length > 0,
    "literal bindings: fixture cases",
  );
  const fixtureIds = fixtureCases.map((testCase) => testCase.id);
  assertUniqueStrings(fixtureIds, "literal bindings: fixture IDs");
  const fixtureById = new Map(
    fixtureCases.map((testCase) => [testCase.id, testCase]),
  );

  return claims.map((claim) => {
    assert.ok(typeof claim.id === "string" && claim.id.length > 0, "literal binding: claim ID");
    assertUniqueStrings(claim.vector_ids, `${claim.id}: vector IDs`);
    const boundVectors = claim.vector_ids.map((vectorId) => {
      const testCase = fixtureById.get(vectorId);
      assert.ok(testCase, `${claim.id}: missing fixture vector ${vectorId}`);
      return testCase;
    });
    assert.ok(
      Array.isArray(claim.source_text_assertions) &&
        claim.source_text_assertions.length > 0,
      `${claim.id}: source text assertions`,
    );
    const locatorKeys = [];
    const locatorAssertions = claim.source_text_assertions.map((binding) => {
      assertExactKeys(
        binding,
        [
          "artifact_id",
          "locator",
          "locator_text_sha256",
          "required_snippets",
        ],
        `${claim.id}: source text assertion`,
      );
      assert.ok(
        typeof binding.artifact_id === "string" && binding.artifact_id.length > 0,
        `${claim.id}: artifact ID`,
      );
      assert.match(
        binding.locator,
        /^(?:pdf-page:\d+|html-section:#_i\d+|html-figure:#fig\d+|html-table:[A-Za-z0-9.]+)$/,
        `${claim.id}: locator`,
      );
      assert.match(
        binding.locator_text_sha256,
        /^[a-f0-9]{64}$/,
        `${claim.id}: locator text SHA-256`,
      );
      assertUniqueStrings(
        binding.required_snippets,
        `${claim.id}: required snippets`,
      );
      const key = `${binding.artifact_id}:${binding.locator}`;
      locatorKeys.push(key);
      const text = locatorTexts.get(key);
      assert.ok(typeof text === "string" && text.length > 0, `${claim.id}: missing locator ${key}`);
      assert.equal(
        sha256(text),
        binding.locator_text_sha256,
        `${claim.id}: locator text SHA-256 ${key}`,
      );
      for (const snippet of binding.required_snippets) {
        assert.ok(
          text.includes(snippet),
          `${claim.id}: missing literal snippet in ${key}: ${snippet}`,
        );
      }
      return {
        artifact_id: binding.artifact_id,
        locator: binding.locator,
        locator_text_sha256: binding.locator_text_sha256,
        required_snippet_count: binding.required_snippets.length,
      };
    });
    assertUniqueStrings(locatorKeys, `${claim.id}: literal locator keys`);
    return {
      claim_id: claim.id,
      vector_ids: claim.vector_ids,
      vector_count: boundVectors.length,
      vector_binding_sha256: sha256(boundVectors),
      locator_assertions: locatorAssertions,
    };
  });
}

function normalizeWhitespace(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function crossrefMetadata(message) {
  const parts = message.published?.["date-parts"]?.[0] ?? [];
  assert.ok(parts[0] && parts[1], "Crossref: missing publication year/month");
  return {
    doi: message.DOI,
    title: normalizeWhitespace(message.title?.[0]),
    publisher: message.publisher,
    journal: message["container-title"]?.[0],
    volume: message.volume,
    issue: message.issue,
    pages: message.page,
    published: `${parts[0]}-${String(parts[1]).padStart(2, "0")}`,
  };
}

async function loadCrossref(doi) {
  const encodedDoi = encodeURIComponent(doi);
  const { body } = await fetchParsedResource(
    `https://api.crossref.org/works/${encodedDoi}`,
    {
      label: `Crossref ${doi}`,
      parseAs: "json",
      expectedContentType: "application/json",
      validateFinalUrl(finalUrl) {
        assert.equal(finalUrl.protocol, "https:");
        assert.equal(finalUrl.hostname, "api.crossref.org");
        assert.equal(decodeURIComponent(finalUrl.pathname), `/works/${doi}`);
      },
    },
  );
  assertExactKeys(body, ["status", "message-type", "message-version", "message"], `Crossref ${doi}`);
  assert.equal(body.status, "ok", `Crossref ${doi}: status`);
  assert.equal(body["message-type"], "work", `Crossref ${doi}: message type`);
  return crossrefMetadata(body.message);
}

/**
 * Fetch one NLM Bookshelf table page through the shared NCBI helper
 * (scripts/lib/ncbi-fetch.mjs): request spacing, and up to 5 attempts 1, 2,
 * 4 and 8 s apart for network errors, 429/5xx, a wrong final URL or media
 * type, and an implausibly short page. The recognised reCAPTCHA interstitial
 * is handed back at once, as before, for verifyNlmTableEvidence() to check
 * against the verified pinned copy. The page is dynamic, so the pin is the
 * table fragment's bytes and SHA-256, which verifyNlmTableEvidence() checks.
 */
export async function loadNlmTable(url, objectId, { fetchImpl, sleepImpl, env } = {}) {
  const label = `NLM ${objectId}`;
  const expectedPath = `/books/NBK553863/table/${objectId}/`;
  const { bytes } = await fetchPinned({
    url,
    label,
    isChallenge: (body) => detectNlmBotChallenge(body.toString("utf8")).challenged,
    challenge: "return",
    minBytes: 501,
    checkResponse(response) {
      try {
        const finalUrl = new URL(response.url);
        assert.equal(finalUrl.protocol, "https:");
        assert.equal(finalUrl.hostname, "www.ncbi.nlm.nih.gov");
        assert.equal(finalUrl.pathname, expectedPath);
        assert.equal(finalUrl.searchParams.get("report"), "objectonly");
      } catch (error) {
        throw new Error(`${label}: unexpected final URL ${response.url} (${error.message.replace(/\s+/g, " ").trim()})`);
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("text/html")) {
        throw new Error(`${label}: unexpected content-type ${contentType || "<missing>"}`);
      }
    },
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent": "Radulator-Fleischner-source-audit/3",
    },
    redirect: "follow",
    timeoutMs: 15_000,
    fetchImpl,
    sleep: sleepImpl,
    env,
  });
  return bytes.toString("utf8");
}

/**
 * Recognise the NLM reCAPTCHA interstitial. A page that contains any table, or
 * lacks any part of the signature, is not a challenge and takes the ordinary
 * fail-closed table path.
 */
export function detectNlmBotChallenge(html) {
  const text = String(html ?? "");
  const titles = [...text.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map(
    (match) => normalizeWhitespace(match[1]),
  );
  const markers = NLM_BOT_CHALLENGE_MARKERS.filter((marker) =>
    text.includes(marker),
  );
  const challenged =
    !/<table/i.test(text) &&
    titles.length === 1 &&
    titles[0] === NLM_BOT_CHALLENGE_TITLE &&
    markers.length === NLM_BOT_CHALLENGE_MARKERS.length;
  return { challenged, title: titles[0] ?? null, markers };
}

function pinnedTableText(table) {
  return normalizeLiteralText(
    [...table.header_cells, ...table.body_rows.flat()].join(" "),
  );
}

/**
 * Verify the committed, independently compared copy of NLM Tables 5.1/5.2.
 * The record digest is pinned in this script, and the pinned cells must
 * reproduce the exact reviewed locator-text SHA-256 of each table.
 */
export function verifyPinnedNlmTables(
  record,
  {
    expectedRecordSha256 = EXPECTED_PINNED_NLM_TABLES_SHA256,
    expectedTables = EXPECTED_TABLES,
  } = {},
) {
  const label = "pinned NLM table record";
  const recordSha256 = sha256(record);
  assert.equal(recordSha256, expectedRecordSha256, `${label}: SHA-256 mismatch`);
  assertExactKeys(
    record,
    [
      "schema",
      "calculator_id",
      "guideline_version",
      "use",
      "authorization",
      "attribution",
      "tables",
      "independent_comparison",
    ],
    label,
  );
  assert.equal(record.schema, "radulator-pinned-secondary-table-evidence/v1");
  assert.equal(record.calculator_id, "fleischner");
  assert.equal(record.guideline_version, "Fleischner 2017");
  assert.equal(record.authorization?.decision, "Approve the pinned copy");
  const primary = record.independent_comparison?.primary_publication;
  assert.equal(primary?.artifact_id, "guideline-vor-pdf", `${label}: primary artifact`);
  assert.equal(
    primary?.artifact_sha256,
    EXPECTED_RSNA_ARTIFACTS.guideline.content_sha256,
    `${label}: primary artifact SHA-256`,
  );
  assert.match(primary?.locator ?? "", /^pdf-page:\d+$/, `${label}: primary locator`);

  const expectedList = Object.values(expectedTables);
  assert.ok(
    Array.isArray(record.tables) && record.tables.length === expectedList.length,
    `${label}: table count`,
  );
  const pinnedTables = new Map();
  for (const [index, expected] of expectedList.entries()) {
    const table = record.tables[index];
    const tableLabel = `pinned NLM ${expected.objectId}`;
    assertExactKeys(
      table,
      [
        "source_id",
        "object_id",
        "label",
        "caption",
        "live_url",
        "reviewed_html_fragment",
        "normalized_text_sha256",
        "header_cells",
        "body_rows",
        "primary_comparison",
      ],
      tableLabel,
    );
    assert.equal(table.source_id, expected.sourceId, `${tableLabel}: source ID`);
    assert.equal(table.object_id, expected.objectId, `${tableLabel}: object ID`);
    assert.equal(table.live_url, expected.url, `${tableLabel}: live URL`);
    assert.deepEqual(
      table.reviewed_html_fragment,
      {
        content_bytes: expected.bytes,
        content_sha256: expected.sha256,
        rederivable_from_pinned_cells: false,
      },
      `${tableLabel}: reviewed HTML fragment identity`,
    );
    assertUniqueStrings(table.header_cells, `${tableLabel}: header cells`);
    assert.ok(
      Array.isArray(table.body_rows) && table.body_rows.length > 0,
      `${tableLabel}: body rows`,
    );
    for (const row of [table.header_cells, ...table.body_rows]) {
      assert.ok(
        Array.isArray(row) && row.length === table.header_cells.length,
        `${tableLabel}: every row must have one cell per column`,
      );
      for (const cell of row) {
        assert.ok(
          typeof cell === "string" &&
            cell.length > 0 &&
            cell === normalizeLiteralText(cell),
          `${tableLabel}: cells must be non-empty normalized text`,
        );
      }
    }
    const normalizedText = pinnedTableText(table);
    const normalizedTextSha256 = sha256(normalizedText);
    assert.equal(
      normalizedTextSha256,
      table.normalized_text_sha256,
      `${tableLabel}: normalized text SHA-256`,
    );
    assert.equal(
      normalizedTextSha256,
      expected.locatorTextSha256,
      `${tableLabel}: pinned cells must reproduce the reviewed locator text SHA-256`,
    );
    pinnedTables.set(expected.objectId, {
      objectId: expected.objectId,
      recordSha256,
      normalizedText,
      normalizedTextSha256,
      primaryLocatorKey: `${primary.artifact_id}:${primary.locator}`,
      table,
    });
  }
  return pinnedTables;
}

/**
 * Resolve one NLM table response. A served table takes the unchanged live path
 * (exact fragment bytes, SHA-256 and snippets). Only a recognised bot
 * challenge falls back to the verified pinned copy, and says so.
 */
export function verifyNlmTableEvidence(html, expected, pinnedTables) {
  const challenge = detectNlmBotChallenge(html);
  if (!challenge.challenged) {
    const fragment = extractTable(html, expected.label);
    assertFragment(fragment, expected, expected.label);
    assertExpectedText(fragment, expected.expectedHtmlSnippets, expected.label);
    return {
      mode: "live",
      fragment,
      locatorText: extractHtmlLiteralText(fragment),
    };
  }

  const pinned = pinnedTables?.get?.(expected.objectId);
  assert.ok(
    pinned,
    `${expected.label}: live source challenged by NLM bot protection and no verified pinned copy is available`,
  );
  assert.equal(
    pinned.normalizedTextSha256,
    expected.locatorTextSha256,
    `${expected.label}: pinned copy locator text SHA-256`,
  );
  assertExpectedText(
    pinned.normalizedText,
    expected.expectedHtmlSnippets.map((snippet) => extractHtmlLiteralText(snippet)),
    `${expected.label} pinned copy`,
  );
  return {
    mode: "pinned",
    locatorText: pinned.normalizedText,
    message: `NLM ${expected.objectId} (${expected.label}): live source challenged by NLM bot protection; verified against pinned copy ${pinned.recordSha256}`,
  };
}

function withoutTerminalPeriod(value) {
  return String(value).replace(/\.$/, "");
}

function intervalTokens(value) {
  return String(value).match(/\d+(?:-\d+)?/g) ?? [];
}

function followUpQualifiers(value) {
  return FOLLOW_UP_QUALIFIERS.filter(([, pattern]) => pattern.test(value)).map(
    ([name]) => name,
  );
}

/**
 * Re-check the pinned copy's recorded comparison against the hash-pinned RSNA
 * version-of-record page text: every RSNA row must occur once, in order, and
 * every NLM recommendation cell must map to exactly one RSNA cell with the
 * same intervals and follow-up qualifiers.
 */
export function verifyPinnedNlmPrimaryComparison(pinnedTables, locatorTexts) {
  assert.ok(
    pinnedTables instanceof Map && pinnedTables.size > 0,
    "primary comparison: pinned tables",
  );
  assert.equal(locatorTexts instanceof Map, true, "primary comparison: locator map");
  const agreements = new Set([
    "identical",
    "equivalent-wording",
    "identical-except-text-layer-glyph",
  ]);
  return [...pinnedTables.values()].map((pinned) => {
    const label = `pinned NLM ${pinned.objectId} primary comparison`;
    const comparison = pinned.table.primary_comparison;
    assertExactKeys(
      comparison,
      ["rsna_table", "rsna_size_columns", "size_category_agreement", "rsna_rows", "cells"],
      label,
    );
    const pageText = locatorTexts.get(pinned.primaryLocatorKey);
    assert.ok(
      typeof pageText === "string" && pageText.length > 0,
      `${label}: missing ${pinned.primaryLocatorKey}`,
    );

    let previousIndex = -1;
    for (const row of comparison.rsna_rows) {
      assertExactKeys(row, ["row", "text_layer_label", "cells"], `${label}: RSNA row`);
      const rowText = [row.text_layer_label, ...row.cells].join(" ");
      const index = pageText.indexOf(rowText);
      assert.ok(
        index >= 0,
        `${label}: RSNA row "${row.row}" not found in ${pinned.primaryLocatorKey}`,
      );
      assert.equal(
        pageText.indexOf(rowText, index + 1),
        -1,
        `${label}: RSNA row "${row.row}" is ambiguous`,
      );
      assert.ok(index > previousIndex, `${label}: RSNA rows must follow page order`);
      previousIndex = index;
    }

    const counts = {};
    const nlmCells = new Set();
    const rsnaCells = new Set();
    for (const cell of comparison.cells) {
      assertExactKeys(
        cell,
        [
          "nlm_row",
          "nlm_column",
          "rsna_row",
          "rsna_column",
          "agreement",
          ...(cell.agreement === "identical" ? [] : ["note"]),
        ],
        `${label}: cell mapping`,
      );
      assert.ok(agreements.has(cell.agreement), `${label}: agreement ${cell.agreement}`);
      const position = `NLM [${cell.nlm_row}, ${cell.nlm_column}] / RSNA [${cell.rsna_row}, ${cell.rsna_column}]`;
      const nlmText =
        cell.nlm_column >= 1
          ? pinned.table.body_rows[cell.nlm_row]?.[cell.nlm_column]
          : undefined;
      const rsnaText = comparison.rsna_rows[cell.rsna_row]?.cells[cell.rsna_column];
      assert.ok(typeof nlmText === "string", `${label}: ${position}: NLM recommendation cell`);
      assert.ok(typeof rsnaText === "string", `${label}: ${position}: RSNA cell`);
      nlmCells.add(`${cell.nlm_row}:${cell.nlm_column}`);
      rsnaCells.add(`${cell.rsna_row}:${cell.rsna_column}`);
      if (cell.agreement === "identical") {
        assert.equal(
          withoutTerminalPeriod(nlmText),
          withoutTerminalPeriod(rsnaText),
          `${label}: ${position}: cells recorded as identical differ`,
        );
      } else {
        assert.ok(
          typeof cell.note === "string" && cell.note.length > 0,
          `${label}: ${position}: a non-identical agreement needs a note`,
        );
      }
      assert.deepEqual(
        intervalTokens(nlmText),
        intervalTokens(rsnaText),
        `${label}: ${position}: intervals differ`,
      );
      assert.deepEqual(
        followUpQualifiers(nlmText),
        followUpQualifiers(rsnaText),
        `${label}: ${position}: follow-up qualifiers differ`,
      );
      counts[cell.agreement] = (counts[cell.agreement] ?? 0) + 1;
    }
    const expectedNlmCells = pinned.table.body_rows.flatMap((row, rowIndex) =>
      row.slice(1).map((_, columnIndex) => `${rowIndex}:${columnIndex + 1}`),
    );
    const expectedRsnaCells = comparison.rsna_rows.flatMap((row, rowIndex) =>
      row.cells.map((_, columnIndex) => `${rowIndex}:${columnIndex}`),
    );
    assert.equal(
      nlmCells.size,
      comparison.cells.length,
      `${label}: duplicate NLM cell mapping`,
    );
    assert.equal(
      rsnaCells.size,
      comparison.cells.length,
      `${label}: duplicate RSNA cell mapping`,
    );
    assert.deepEqual(
      [...nlmCells].sort(),
      expectedNlmCells.sort(),
      `${label}: every NLM recommendation cell must be compared exactly once`,
    );
    assert.deepEqual(
      [...rsnaCells].sort(),
      expectedRsnaCells.sort(),
      `${label}: every RSNA cell must be compared exactly once`,
    );
    return {
      object_id: pinned.objectId,
      rsna_table: comparison.rsna_table,
      locator: pinned.primaryLocatorKey,
      compared_cells: comparison.cells.length,
      agreement_counts: counts,
    };
  });
}

function extractTable(html, label) {
  const start = html.indexOf("<table");
  const end = html.indexOf("</table>", start);
  assert.ok(start >= 0 && end > start, `${label}: table fragment not found`);
  assert.equal(
    html.indexOf("<table", start + 1),
    -1,
    `${label}: expected exactly one table`,
  );
  return html.slice(start, end + "</table>".length);
}

function secondaryCrossCheck(expected, evidence, pinnedTables) {
  const check = {
    role: "secondary-open-table-reproduction",
    url: expected.url,
    object_id: expected.objectId,
  };
  if (evidence.mode === "live") {
    return {
      ...check,
      table_fragment_bytes: Buffer.byteLength(evidence.fragment),
      table_fragment_sha256: sha256(evidence.fragment),
    };
  }
  const pinned = pinnedTables.get(expected.objectId);
  return {
    ...check,
    live_source_status: NLM_BOT_CHALLENGE_STATUS,
    verified_against: "pinned-record",
    pinned_record_path: PINNED_NLM_TABLES_PATH,
    pinned_record_sha256: pinned.recordSha256,
    normalized_text_sha256: pinned.normalizedTextSha256,
    reviewed_table_fragment_bytes: expected.bytes,
    reviewed_table_fragment_sha256: expected.sha256,
    message: evidence.message,
  };
}

function assertFragment(fragment, expected, label) {
  assert.equal(Buffer.byteLength(fragment), expected.bytes, `${label}: bytes`);
  assert.equal(sha256(fragment), expected.sha256, `${label}: SHA-256`);
}

function assertExpectedText(fragment, snippets, label) {
  for (const snippet of snippets) {
    assert.ok(fragment.includes(snippet), `${label}: missing ${snippet}`);
  }
}

export function assertFixtureExpectation(result, expectation, context) {
  assertExactKeys(expectation, ["noError", "fields"], `${context}: expectation`);
  assert.equal(typeof expectation.noError, "boolean", `${context}: noError`);
  assert.ok(Array.isArray(expectation.fields), `${context}: fields`);

  const hasError = Object.hasOwn(result, "Error");
  if (expectation.noError) {
    assert.equal(hasError, false, `${context}: unexpected Error ${result.Error}`);
  } else {
    assert.equal(hasError, true, `${context}: expected an Error result`);
    assert.deepEqual(
      Object.keys(result).sort(),
      ["Error"],
      `${context}: error result must contain only Error`,
    );
  }

  for (const field of expectation.fields) {
    const allowedKeys = Object.hasOwn(field, "equals")
      ? ["key", "equals"]
      : ["key", "includes"];
    assertExactKeys(field, allowedKeys, `${context}: expected field`);
    assert.ok(Object.hasOwn(result, field.key), `${context}: missing ${field.key}`);
    const actual = String(result[field.key]);
    if (Object.hasOwn(field, "equals")) {
      assert.equal(actual, String(field.equals), `${context}: ${field.key}`);
    } else {
      assert.ok(
        actual.includes(String(field.includes)),
        `${context}: ${field.key} missing ${field.includes}`,
      );
    }
  }
}

function invariantProjection(invariant) {
  return {
    id: invariant.id,
    fact: invariant.fact,
    vector_ids: invariant.vector_ids,
  };
}

export function verifyClaimSourceProvenance(claims, sources) {
  assert.ok(Array.isArray(claims) && claims.length > 0, "claim provenance: claims");
  assert.ok(Array.isArray(sources) && sources.length > 0, "claim provenance: sources");
  const artifactsBySourceUrl = new Map();
  const artifactOwnerById = new Map();
  for (const source of sources) {
    assert.ok(
      typeof source?.url === "string" && source.url.length > 0,
      "claim provenance: source URL",
    );
    assert.equal(
      artifactsBySourceUrl.has(source.url),
      false,
      `claim provenance: duplicate source URL ${source.url}`,
    );
    const artifactIds = Array.isArray(source.artifacts)
      ? source.artifacts.map((artifact) => artifact.id)
      : [source.id];
    assertUniqueStrings(artifactIds, `claim provenance: ${source.url} artifacts`);
    for (const artifactId of artifactIds) {
      assert.equal(
        artifactOwnerById.has(artifactId),
        false,
        `claim provenance: duplicate artifact ID ${artifactId}`,
      );
      artifactOwnerById.set(artifactId, source.url);
    }
    artifactsBySourceUrl.set(source.url, new Set(artifactIds));
  }

  for (const claim of claims) {
    const allowedArtifactIds = artifactsBySourceUrl.get(claim.source_url);
    assert.ok(
      allowedArtifactIds,
      `${claim.id}: declared source URL is not in the evidence manifest`,
    );
    assert.ok(
      Array.isArray(claim.source_text_assertions) &&
        claim.source_text_assertions.length > 0,
      `${claim.id}: source text assertions`,
    );
    for (const binding of claim.source_text_assertions) {
      assert.equal(
        artifactOwnerById.get(binding.artifact_id),
        claim.source_url,
        `${claim.id}: artifact ${binding.artifact_id} is not declared by source ${claim.source_url}`,
      );
    }
  }
  return true;
}

function validateManifest(manifest, fixture, registry) {
  assertExactKeys(manifest, ["schema", "payload", "review"], "manifest");
  assert.equal(manifest.schema, "radulator-reviewed-source-evidence/v3");
  assertExactKeys(
    manifest.payload,
    [
      "calculator_id",
      "guideline_version",
      "scope",
      "sources",
      "claims",
      "implementation_invariants",
      "reviewed_transcriptions",
      "runtime_contract",
      "limitations",
    ],
    "manifest payload",
  );
  assertExactKeys(
    manifest.review,
    [
      "schema",
      "reviewer_role",
      "reviewer_revision",
      "reviewed_at",
      "disposition",
      "payload_sha256",
      "release_authority",
    ],
    "manifest review",
  );

  assert.equal(manifest.payload.calculator_id, "fleischner");
  assert.equal(manifest.payload.guideline_version, "Fleischner 2017");
  assert.equal(
    manifest.payload.scope,
    "source-interpretation-and-product-invariants",
  );
  assert.deepEqual(manifest.payload.limitations, EXPECTED_LIMITATIONS);
  assert.equal(sha256(manifest.payload), EXPECTED_PAYLOAD_SHA256);
  assert.equal(manifest.review.payload_sha256, EXPECTED_PAYLOAD_SHA256);
  assert.equal(
    manifest.review.schema,
    "radulator-independent-source-review/v1",
  );
  assert.equal(
    manifest.review.reviewer_role,
    "independent-clinical-source-reviewer",
  );
  assert.equal(
    manifest.review.reviewer_revision,
    EXPECTED_REVIEWER_REVISION,
  );
  assert.equal(manifest.review.reviewed_at, EXPECTED_REVIEWED_AT);
  assert.equal(
    manifest.review.disposition,
    "SOURCE_INTERPRETATION_APPROVED",
  );
  assert.equal(manifest.review.release_authority, "none");

  assert.equal(manifest.payload.sources.length, 4, "manifest source count");
  assert.deepEqual(
    manifest.payload.sources.map((source) => source.id),
    [
      "rsna-fleischner-2017-guideline",
      "rsna-fleischner-2017-measurement",
      "nlm-fleischner-solid-table",
      "nlm-fleischner-subsolid-table",
    ],
  );

  const [guidelineSource, measurementSource, solidSource, subsolidSource] =
    manifest.payload.sources;
  for (const [source, expected] of [
    [guidelineSource, { id: "rsna-fleischner-2017-guideline", url: GUIDELINE_URL, doi: GUIDELINE_DOI }],
    [measurementSource, { id: "rsna-fleischner-2017-measurement", url: MEASUREMENT_URL, doi: MEASUREMENT_DOI }],
  ]) {
    assertExactKeys(
      source,
      [
        "id",
        "authority",
        "url",
        "doi",
        "review_transport",
        "ci_full_text_fetched",
        "artifacts",
        "reviewed_locators",
      ],
      source.id,
    );
    assert.equal(source.id, expected.id);
    assert.equal(source.authority, "Fleischner Society and Radiological Society of North America");
    assert.equal(source.url, expected.url);
    assert.equal(source.doi, expected.doi);
    assert.equal(source.review_transport, "ci-http-memento");
    assert.equal(source.ci_full_text_fetched, true);
    assertUniqueStrings(source.reviewed_locators, `${source.id}: locators`);
  }
  assert.deepEqual(
    guidelineSource.artifacts,
    [EXPECTED_RSNA_ARTIFACTS.guideline],
    "guideline source artifacts",
  );
  assert.deepEqual(
    measurementSource.artifacts,
    [EXPECTED_RSNA_ARTIFACTS.measurement, EXPECTED_RSNA_ARTIFACTS.figure1],
    "measurement source artifacts",
  );

  for (const [source, expected] of [
    [solidSource, EXPECTED_TABLES.solid],
    [subsolidSource, EXPECTED_TABLES.subsolid],
  ]) {
    assertExactKeys(
      source,
      [
        "id",
        "authority",
        "url",
        "review_transport",
        "ci_full_text_fetched",
        "content_scope",
        "content_bytes",
        "content_sha256",
        "reviewed_locators",
      ],
      source.id,
    );
    assert.equal(source.id, expected.sourceId);
    assert.equal(source.authority, "National Library of Medicine Bookshelf");
    assert.equal(source.url, expected.url);
    assert.equal(source.review_transport, "ci-http");
    assert.equal(source.ci_full_text_fetched, true);
    assert.equal(source.content_scope, "exact-html-table-fragment");
    assert.equal(source.content_bytes, expected.bytes);
    assert.equal(source.content_sha256, expected.sha256);
    assert.deepEqual(source.reviewed_locators, [
      `NCBI Bookshelf object ${expected.objectId}`,
    ]);
  }

  assert.equal(manifest.payload.claims.length, 12, "manifest claim count");
  const claimIds = manifest.payload.claims.map((claim) => claim.id);
  assert.deepEqual(claimIds, EXPECTED_CLAIM_IDS);
  assertUniqueStrings(claimIds, "manifest claim IDs");
  const sourceUrls = new Set(manifest.payload.sources.map((source) => source.url));
  verifyClaimSourceProvenance(
    manifest.payload.claims,
    manifest.payload.sources,
  );
  const sourceDigests = new Map([
    [GUIDELINE_URL, EXPECTED_RSNA_ARTIFACTS.guideline.content_sha256],
    [MEASUREMENT_URL, EXPECTED_RSNA_ARTIFACTS.measurement.content_sha256],
    [SOLID_TABLE_URL, EXPECTED_TABLES.solid.sha256],
    [SUBSOLID_TABLE_URL, EXPECTED_TABLES.subsolid.sha256],
  ]);
  const assertionLocatorPatterns = new Map([
    ["guideline-vor-pdf", /^pdf-page:\d+$/],
    [
      "measurement-fulltext",
      /^html-(?:section:#_i\d+|figure:#fig\d+)$/,
    ],
    ["nlm-fleischner-solid-table", /^html-table:ch5\.Tab1$/],
    ["nlm-fleischner-subsolid-table", /^html-table:ch5\.Tab2$/],
  ]);
  let locatorAssertionCount = 0;
  let requiredSnippetCount = 0;
  for (const claim of manifest.payload.claims) {
    assertExactKeys(
      claim,
      [
        "id",
        "source_url",
        "source_sha256",
        "source_locator",
        "direct_source_fact",
        "source_text_assertions",
        "reviewed_synthesis",
        "vector_ids",
      ],
      `manifest claim ${claim.id}`,
    );
    assert.ok(sourceUrls.has(claim.source_url), `${claim.id}: unknown source URL`);
    assert.equal(
      claim.source_sha256,
      sourceDigests.get(claim.source_url),
      `${claim.id}: source SHA-256`,
    );
    for (const [field, label] of [
      [claim.source_locator, "source locator"],
      [claim.direct_source_fact, "direct source fact"],
      [claim.reviewed_synthesis, "reviewed synthesis"],
    ]) {
      assert.ok(
        typeof field === "string" && field.length > 0,
        `${claim.id}: ${label}`,
      );
    }
    assertUniqueStrings(claim.vector_ids, `${claim.id}: vector IDs`);
    assert.ok(
      Array.isArray(claim.source_text_assertions) &&
        claim.source_text_assertions.length > 0,
      `${claim.id}: source text assertions`,
    );
    const claimLocatorKeys = [];
    for (const assertionBinding of claim.source_text_assertions) {
      assertExactKeys(
        assertionBinding,
        [
          "artifact_id",
          "locator",
          "locator_text_sha256",
          "required_snippets",
        ],
        `${claim.id}: source text assertion`,
      );
      const locatorPattern = assertionLocatorPatterns.get(
        assertionBinding.artifact_id,
      );
      assert.ok(
        locatorPattern,
        `${claim.id}: unknown assertion artifact ${assertionBinding.artifact_id}`,
      );
      assert.match(
        assertionBinding.locator,
        locatorPattern,
        `${claim.id}: assertion locator`,
      );
      assert.match(
        assertionBinding.locator_text_sha256,
        /^[a-f0-9]{64}$/,
        `${claim.id}: locator text SHA-256`,
      );
      assertUniqueStrings(
        assertionBinding.required_snippets,
        `${claim.id}: required snippets`,
      );
      claimLocatorKeys.push(
        `${assertionBinding.artifact_id}:${assertionBinding.locator}`,
      );
      locatorAssertionCount += 1;
      requiredSnippetCount += assertionBinding.required_snippets.length;
    }
    assertUniqueStrings(claimLocatorKeys, `${claim.id}: assertion locator keys`);
  }
  assert.equal(locatorAssertionCount, 27, "exact locator assertion count");
  assert.equal(requiredSnippetCount, 37, "exact required snippet count");

  assert.equal(
    manifest.payload.implementation_invariants.length,
    4,
    "manifest implementation invariant count",
  );
  const implementationInvariantIds =
    manifest.payload.implementation_invariants.map((invariant) => invariant.id);
  assert.deepEqual(implementationInvariantIds, EXPECTED_INVARIANT_IDS);
  assertUniqueStrings(implementationInvariantIds, "implementation invariant IDs");
  for (const invariant of manifest.payload.implementation_invariants) {
    assertExactKeys(
      invariant,
      ["id", "fact", "vector_ids"],
      `manifest implementation invariant ${invariant.id}`,
    );
    assert.ok(invariant.fact.length > 0, `${invariant.id}: fact`);
    assertUniqueStrings(invariant.vector_ids, `${invariant.id}: vector IDs`);
  }

  assert.deepEqual(
    manifest.payload.reviewed_transcriptions,
    [EXPECTED_REVIEWED_TRANSCRIPTION],
    "manifest must contain the exact reviewed Figure 1 transcription",
  );
  const reviewedTranscription = manifest.payload.reviewed_transcriptions[0];
  assertExactKeys(
    reviewedTranscription,
    [
      "id",
      "claim_id",
      "artifact_id",
      "artifact_sha256",
      "review_mode",
      "width",
      "height",
      "transcription",
      "vector_ids",
    ],
    "reviewed Figure 1 transcription",
  );
  const transcriptionClaim = manifest.payload.claims.find(
    (claim) => claim.id === reviewedTranscription.claim_id,
  );
  assert.ok(transcriptionClaim, "reviewed transcription: missing bound claim");
  assert.equal(
    reviewedTranscription.artifact_sha256,
    EXPECTED_RSNA_ARTIFACTS.figure1.content_sha256,
    "reviewed transcription: artifact SHA-256",
  );
  assertUniqueStrings(
    reviewedTranscription.vector_ids,
    "reviewed transcription vector IDs",
  );
  for (const vectorId of reviewedTranscription.vector_ids) {
    assert.ok(
      transcriptionClaim.vector_ids.includes(vectorId),
      `reviewed transcription: vector ${vectorId} must be bound to its claim`,
    );
  }

  assertExactKeys(
    manifest.payload.runtime_contract,
    [
      "calculator_path",
      "fixture_path",
      "fixture_version",
      "reviewed_vector_ids",
      "reviewed_vectors_sha256",
    ],
    "manifest runtime contract",
  );
  const runtime = manifest.payload.runtime_contract;
  assert.equal(runtime.calculator_path, CALCULATOR_PATH);
  assert.equal(runtime.fixture_path, FIXTURE_PATH);
  assert.equal(runtime.fixture_version, fixture.version);
  assertUniqueStrings(runtime.reviewed_vector_ids, "reviewed vector IDs");
  assert.deepEqual(
    runtime.reviewed_vector_ids,
    [...runtime.reviewed_vector_ids].sort(),
    "reviewed vector IDs must be canonical lexical order",
  );

  const fixtureIds = fixture.cases.map((testCase) => testCase.id);
  assertUniqueStrings(fixtureIds, "fixture vector IDs");
  assert.deepEqual(
    [...fixtureIds].sort(),
    runtime.reviewed_vector_ids,
    "the reviewed manifest must bind the exact fixture ID set",
  );
  assert.equal(runtime.reviewed_vector_ids.length, 113, "exact vector count");

  const fixtureById = new Map(
    fixture.cases.map((testCase) => [testCase.id, testCase]),
  );
  const reviewedVectors = runtime.reviewed_vector_ids.map((id) =>
    fixtureById.get(id),
  );
  const reviewedVectorDigest = sha256(reviewedVectors);
  assert.equal(reviewedVectorDigest, EXPECTED_REVIEWED_VECTORS_SHA256);
  assert.equal(runtime.reviewed_vectors_sha256, reviewedVectorDigest);

  const reviewedIdSet = new Set(runtime.reviewed_vector_ids);
  for (const claim of manifest.payload.claims) {
    for (const vectorId of claim.vector_ids) {
      assert.ok(reviewedIdSet.has(vectorId), `${claim.id}: unreviewed ${vectorId}`);
    }
  }
  for (const invariant of manifest.payload.implementation_invariants) {
    for (const vectorId of invariant.vector_ids) {
      assert.ok(
        reviewedIdSet.has(vectorId),
        `${invariant.id}: unreviewed ${vectorId}`,
      );
    }
  }
  const boundByClaimsOrInvariants = [
    ...new Set(
      [
        ...manifest.payload.claims,
        ...manifest.payload.implementation_invariants,
      ].flatMap((binding) => binding.vector_ids),
    ),
  ].sort();
  assert.deepEqual(
    boundByClaimsOrInvariants,
    [...fixtureIds].sort(),
    "the exact union of claim and implementation-invariant vectors must cover every fixture case",
  );

  const solidClaim = manifest.payload.claims.find(
    (claim) => claim.id === "fleischner-2017-solid-table",
  );
  assert.deepEqual(
    solidClaim.vector_ids,
    EXPECTED_SOLID_MATRIX_VECTOR_IDS,
    "solid table claim must bind the exact 2 x 4 x 2 matrix",
  );
  for (const vectorId of [
    ...EXPECTED_SOLID_MATRIX_VECTOR_IDS,
    ...EXPECTED_CRITICAL_VECTOR_IDS,
  ]) {
    assert.ok(reviewedIdSet.has(vectorId), `required vector missing: ${vectorId}`);
  }

  const registryRecord = registry.records.find(
    (record) => record.calculator_id === "fleischner",
  );
  assert.ok(registryRecord, "registry: missing Fleischner record");
  assert.equal(registryRecord.implemented_version, "Fleischner 2017");
  const registryEvidence = registryRecord.implementation_evidence;
  assert.deepEqual(registryEvidence.reviewed_evidence, {
    schema: "radulator-reviewed-source-evidence-link/v3",
    manifest_path: MANIFEST_PATH,
    payload_sha256: EXPECTED_PAYLOAD_SHA256,
    reviewer_revision: EXPECTED_REVIEWER_REVISION,
    reviewed_at: EXPECTED_REVIEWED_AT,
    review_scope: "source-interpretation-and-product-invariants",
    review_disposition: "SOURCE_INTERPRETATION_APPROVED",
    release_authority: "none",
    ci_primary_full_text_verified: true,
    literal_source_claim_count: 12,
    locator_assertion_count: 27,
    required_snippet_count: 37,
    reviewed_vectors_sha256: EXPECTED_REVIEWED_VECTORS_SHA256,
    reviewed_vector_count: 113,
    primary_artifacts: [
      EXPECTED_RSNA_ARTIFACTS.guideline,
      EXPECTED_RSNA_ARTIFACTS.measurement,
      EXPECTED_RSNA_ARTIFACTS.figure1,
    ],
    reviewed_transcriptions: [EXPECTED_REVIEWED_TRANSCRIPTION],
  });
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
  assert.equal(
    registryEvidence.claims.length,
    manifest.payload.claims.length,
    "registry claim count must match the reviewed manifest",
  );
  for (const [index, registryClaim] of registryEvidence.claims.entries()) {
    assertExactKeys(
      registryClaim,
      [...manifestClaimKeys, "dimensions", "fact"],
      `registry claim ${registryClaim.id}`,
    );
    const { dimensions: _dimensions, fact, ...reviewedClaim } = registryClaim;
    assert.equal(
      fact,
      reviewedClaim.reviewed_synthesis,
      `${registryClaim.id}: compatibility fact must exactly alias the reviewed synthesis`,
    );
    assert.deepEqual(
      reviewedClaim,
      manifest.payload.claims[index],
      `${registryClaim.id}: registry claim must deep-match every reviewed manifest field`,
    );
  }
  assert.deepEqual(
    registryEvidence.implementation_invariants.map(invariantProjection),
    manifest.payload.implementation_invariants.map(invariantProjection),
    "registry implementation invariants must deep-match the reviewed manifest",
  );

  assert.deepEqual(
    registryEvidence.reviewed_transcriptions,
    manifest.payload.reviewed_transcriptions,
    "registry reviewed transcriptions must deep-match the reviewed manifest",
  );

  const sourceAudit = registryEvidence.source_audit;
  assertExactKeys(
    sourceAudit,
    [
      "schema",
      "command",
      "authority",
      "source_urls",
      "primary_metadata_dois",
      "primary_full_text_fetched_by_ci",
      "secondary_table_fragments",
      "literal_source_verification",
      "vector_ids",
      "source_bytes_committed",
    ],
    "registry Fleischner source audit",
  );
  assert.equal(sourceAudit.schema, "radulator-live-source-audit/v2");
  assert.equal(
    sourceAudit.command,
    "node scripts/audit-fleischner-primary-source.test.mjs",
  );
  assert.equal(
    sourceAudit.authority,
    "Fleischner Society and RSNA 2017 hash-pinned publisher-origin Memento artifacts with NLM open table cross-checks",
  );
  assert.deepEqual(sourceAudit.source_urls, [
    GUIDELINE_URL,
    MEASUREMENT_URL,
    SOLID_TABLE_URL,
    SUBSOLID_TABLE_URL,
  ]);
  assert.deepEqual(sourceAudit.primary_metadata_dois, [
    GUIDELINE_DOI,
    MEASUREMENT_DOI,
  ]);
  assert.equal(sourceAudit.primary_full_text_fetched_by_ci, true);
  assert.deepEqual(sourceAudit.secondary_table_fragments, {
    [EXPECTED_TABLES.solid.objectId]: {
      bytes: EXPECTED_TABLES.solid.bytes,
      sha256: EXPECTED_TABLES.solid.sha256,
    },
    [EXPECTED_TABLES.subsolid.objectId]: {
      bytes: EXPECTED_TABLES.subsolid.bytes,
      sha256: EXPECTED_TABLES.subsolid.sha256,
    },
  });
  assert.deepEqual(
    sourceAudit.literal_source_verification,
    EXPECTED_LITERAL_SOURCE_VERIFICATION,
  );
  assert.deepEqual(
    sourceAudit.vector_ids,
    runtime.reviewed_vector_ids,
    "registry source audit must bind the exact reviewed vector set",
  );
  assert.equal(sourceAudit.source_bytes_committed, false);

  return {
    reviewedVectorDigest,
    claimIds,
    implementationInvariantIds,
    locatorAssertionCount,
    requiredSnippetCount,
  };
}

function validateCalculatorSource(calculatorSource) {
  assert.ok(calculatorSource.includes(GUIDELINE_DOI));
  assert.ok(calculatorSource.includes(MEASUREMENT_DOI));
  assert.ok(!calculatorSource.includes(WRONG_MEASUREMENT_DOI));
  assert.ok(!calculatorSource.includes("large_nodule_axes_recorded"));
  assert.ok(!/mediastinal window settings/i.test(calculatorSource));
  for (const invariant of [
    "contiguous thin-section CT (≤1.5 mm)",
    "lung-window images and record whole millimeters",
    "Do not assign a false-precision measurement to nodules ≤3 mm",
    "For nodules >3 and <10 mm, enter the average of maximal long-axis and perpendicular maximal short-axis diameters",
    "For nodules ≥10 mm, enter both overall axes",
    "maximum long-axis diameter of the largest solid component",
    "Largest Solid Component Measurement",
    "≤3 mm / too small to measure reliably",
    "component >3 mm",
    "smaller solid-component measurements may be unreliable",
    "Subsolid Nodule Comparison State",
    "Pure-Ground-Glass Growth Confirmation",
    "Solid-Component Evolution Confirmation",
    "average-diameter increase of ≥2 mm",
    "Validated volumetry may be used only for a reliably measurable nodule under its reproducibility protocol",
    "A new solid component is visually established on comparable thin-section CT; no quantitative growth claim",
    "cannot establish quantitative growth by linear or volumetric measurement",
    "cannot establish quantitative solid-component growth",
    "cannot be reliably defined when the overall nodule is <6 mm",
    "cannot support an established solid-component state",
    "cannot establish quantitative component growth",
    "with measurement only when the component is >3 mm",
    "Solid-component diameter increased by ≥2 mm on comparable CT",
    "overall nodule maximum long axis",
  ]) {
    assert.ok(
      normalizeWhitespace(calculatorSource).includes(invariant),
      `calculator source missing invariant: ${invariant}`,
    );
  }
}

// Use the system HTTPS client for the archive, with no curlrc, redirects,
// cookies, or automatic retries. Keep bytes on stdout and actual response
// metadata on stderr. The ordinary provenance and digest checks still apply.
export function fetchArchiveCapture(url, { headers }) {
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://web.archive.org");
  assert.match(parsed.pathname, /^\/web\/\d{14}id_\/https:\/\/pubs\.rsna\.org\//);
  assert.ok(!parsed.username && !parsed.password && !parsed.search && !parsed.hash);
  const response = spawnSync("curl", [
    "--disable", "--silent", "--proto", "=https", "--globoff",
    "--user-agent", headers["user-agent"], "--max-time", "45",
    "--max-filesize", "2500000", "--write-out",
    "%{stderr}%{response_code}\n%{url_effective}\n%{header_json}", url,
  ], { timeout: 50_000, maxBuffer: 2_600_000 });
  if (response.error) throw response.error;
  assert.equal(response.status, 0, "archive HTTPS client failed with exit " + response.status);
  const [code, effective, ...raw] = response.stderr.toString("utf8").split("\n");
  const fields = Object.entries(JSON.parse(raw.join("\n"))).flatMap(
    ([name, values]) => values.map(value => [name, value]),
  );
  return {
    ok: code === "200", status: Number(code), url: effective,
    headers: new Headers(fields), arrayBuffer: async () => response.stdout,
  };
}

// All three captures share one archive host. Wait for each verified response
// before starting the next. Only the outer source runner retries the audit.
export async function verifyPublisherArtifacts({
  verify = verifyMementoArtifact,
  sleep = delay,
} = {}) {
  const { guideline, measurement, figure1 } = EXPECTED_RSNA_ARTIFACTS;
  const artifacts = [];
  for (const [source, byteSignature] of [
    [guideline, "%PDF-"],
    [measurement, null],
    [figure1, "GIF"],
  ]) {
    if (artifacts.length) await sleep(15_000);
    artifacts.push(await verify(applyMementoRecapture(source), {
      byteSignature,
      fetchImpl: fetchArchiveCapture,
      maxAttempts: 1,
    }));
  }
  return artifacts;
}

const ACR_NODULE_PDF = "https://gravitas.acr.org/ACPortal/TopicNarrativePdf?topicId=113";

async function loadAcrCoverage() {
  const { body } = await fetchParsedResource(ACR_NODULE_PDF, {
    label: "ACR incidental pulmonary nodule, Variant 4 and Appendix 3",
    parseAs: "bytes",
    expectedContentType: "application/pdf",
    validateFinalUrl: (url) => assert.equal(url.href, ACR_NODULE_PDF),
  });
  assert.equal(body.subarray(0, 5).toString(), "%PDF-", "ACR PDF signature");
  return extractPdfPageTexts(body, [2, 26, 27], {
    artifactId: "acr",
    expectedPageCount: 27,
    // The ACR font emits a warning on stdout. Preserve machine-readable JSON.
    getDocumentImpl: (options) => getPdfDocument({ ...options, verbosity: 0 }),
  });
}

// The ACR server regenerates the PDF with a new timestamp per request.
// Pin the entire extracted rating table and the appendix across its page break.
export function verifyAcrCoverage(pages) {
  const variant = pages.get("acr:pdf-page:2").split(" Panel Members ")[0];
  const text = pages.get("acr:pdf-page:26") + " " + pages.get("acr:pdf-page:27");
  const appendix = text.slice(text.indexOf("Appendix 3. Incidentally"), text.indexOf(" a University of Wisconsin"));
  const variantSha = sha256(Buffer.from(variant));
  const appendixSha = sha256(Buffer.from(appendix));
  assert.equal(variantSha, "5974e7dacb8ac0018612259ae736975cb8baf5aca50e03e107c3bef35189f142", "ACR Variant 4 p. 2 changed");
  assert.equal(appendixSha, "5f0649d3471b5793558f7f68aa7f4b88132f3ee2feb965f1658be264d07ed624", "ACR Appendix 3 pp. 26–27 changed");
  assert.match(variant, /^Variant: 4 .*on incomplete thoracic CT.*CT chest without IV contrast Usually Appropriate /);
  assert.match(appendix, /Optional follow-up CT at 12 months.*<6 mm No\* increase cancer risk to the 1% to 5% range, including suspicious morphology, upper lobe location, or both/);
  assert.match(appendix, /6-8 mm Follow-up complete chest CT at 3 to 12 months.*clinical risk/);
  assert.match(appendix, />8 mm or very suspicious Follow-up complete chest CT as early as possible$/);
  return { url: ACR_NODULE_PDF, variant_4_sha256: variantSha, appendix_3_sha256: appendixSha };
}

// The reviewed 113 cases cover the standard tables. Keep limited exams
// separate so the historical vectors and their evidence remain unchanged.
export function verifyIncompleteCoverage(guideline, acrPages, compute) {
  const page = guideline.get("guideline-vor-pdf:pdf-page:13");
  const start = page.indexOf("Incidentally Detected Lung Nodules on Incomplete Thoracic CT Scans");
  const end = page.indexOf("Partial Thoracic CT Scans for Nodule Follow-up", start);
  assert.ok(start >= 0 && end > start, "Missing Fleischner p. 240 section boundaries");
  const sectionSha256 = sha256(Buffer.from(page.slice(start, end).trim(), "utf8"));
  assert.equal(
    sectionSha256,
    "d6c17d58a4abf7349cc8b9a9689251256c269727a01b19b24b7e981f3158f4a6",
    "Fleischner p. 240 incomplete-exam guidance changed",
  );
  const acr = verifyAcrCoverage(acrPages);
  assert.match(guideline.get("guideline-vor-pdf:pdf-page:3"),
    /B: Subsolid Nodules.*Multiple CT at 3-6 months\. If stable, consider CT at 2 and 4 years\./);
  assert.match(guideline.get("guideline-vor-pdf:pdf-page:10"),
    /Recommendation 5: multiple subsolid.*smaller than 6 mm.*infectious causes.*persistent.*at 3-6 months.*approximately 2 and 4 years.*clinical setting/);
  const early = /^Proceed with complete chest CT without IV contrast.*as early as possible/;
  const interval = /^Complete chest CT without IV contrast.*\(3–12 months\)/;
  const cases = [
    [5, "no", /<6 mm.*suspicious morphology.*upper-lobe location.*1% to 5%.*chest CT without IV contrast.*optional at 12 months/i],
    [6, "no", interval],
    [8, "no", interval],
    [9, "no", early],
    [16, "no", early],
    [5, "yes", early],
  ];
  const small = {
    guideline_applicability: "eligible",
    nodule_characterization: "indeterminate_thin_section",
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_type: "solid",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: "5",
  };
  for (const [size, concern, expected] of cases) {
    const result = compute({
      ...small,
      incomplete_exam_concern: concern,
      nodule_size: String(size),
      ...(size === 9 ? { nodule_long_axis: "10", nodule_short_axis: "8" } : {}),
      ...(size === 16 ? { nodule_long_axis: "18", nodule_short_axis: "14" } : {}),
    });
    assert.equal(result["Fleischner Applicability"], "Incomplete thoracic CT");
    assert.match(result.Recommendation, expected);
    assert.doesNotMatch(result.Recommendation, /PET|tissue sampling/i);
    assert.ok(!Object.hasOwn(result, "Follow-up Interval"));
    if (size === 6 || size === 8) {
      assert.match(result["Decision Boundary"], /clinical risk.*prior study may suffice/);
    }
  }
  // Recommendation 5 governs surveillance. The limited-view rule on
  // p. 240 alone cannot exclude follow-up of multiple subsolid nodules.
  const multiple = {
    ...small,
    nodule_count: "multiple",
    multiple_size_threshold: "all_lt6",
    nodule_type: "ground_glass",
    subsolid_temporal_state: "baseline_or_no_comparison",
  };
  const baseline = compute(multiple);
  const stable = compute({ ...multiple, subsolid_temporal_state: "persistent_stable" });
  for (const result of [baseline, stable]) {
    assert.match(result.Recommendation, /consider.*2 and 4 years/i);
    assert.doesNotMatch(result.Recommendation, /no further investigation/i);
    assert.ok(!Object.hasOwn(result, "Follow-up Interval"));
  }
  assert.match(baseline.Recommendation, /3–6 months.*persist/i);
  assert.doesNotMatch(stable.Recommendation, /CT at 3–6 months/i);
  assert.match(compute({ ...multiple, incomplete_exam_concern: "yes" }).Recommendation, early);

  // Application safeguard. Neither document treats uncertain scan extent as
  // proof of an incomplete examination, even with a retained 5 mm answer.
  for (const [coverage, state] of [
    ["incomplete_or_uncertain", "Thoracic coverage uncertain"],
    ["nodule_inadequately_visualized", "Thoracic coverage inadequate"],
  ]) {
    const result = compute({ ...small, thoracic_exam_coverage: coverage });
    assert.equal(result["Fleischner Applicability"], state);
    assert.match(result["Next Step"], /reconstructions.*prior.*if .*chest CT without IV contrast/i);
    assert.ok(!Object.hasOwn(result, "Follow-up Interval"));
    assert.ok(!Object.hasOwn(result, "Recommendation"));
  }
  return { page: 13, section_sha256: sectionSha256, acr, solid: cases.length, subsolid: 3, coverage: 2 };
}

export async function runAudit() {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
  const calculatorSource = readFileSync(CALCULATOR_PATH, "utf8");
  const pinnedTables = verifyPinnedNlmTables(
    JSON.parse(readFileSync(PINNED_NLM_TABLES_PATH, "utf8")),
  );

  assertExactKeys(
    fixture,
    ["version", "calculatorId", "calculatorName", "cases"],
    "fixture",
  );
  assert.equal(fixture.calculatorId, "fleischner");
  assert.equal(
    fixture.version,
    "fleischner-2017-primary-guideline-and-measurement-statement",
  );
  for (const testCase of fixture.cases) {
    assertExactKeys(testCase, ["id", "inputs", "expect"], `fixture ${testCase.id}`);
  }

  const {
    reviewedVectorDigest,
    claimIds,
    implementationInvariantIds,
    locatorAssertionCount,
    requiredSnippetCount,
  } = validateManifest(manifest, fixture, registry);
  validateCalculatorSource(calculatorSource);

  const { Fleischner } = await import(
    "../src/components/calculators/Fleischner.jsx"
  );
  assert.equal(fixture.calculatorId, Fleischner.id);
  assert.equal(Fleischner.guidelineVersion, "Fleischner 2017");

  for (const testCase of fixture.cases) {
    const result = Fleischner.compute({ ...testCase.inputs });
    assertFixtureExpectation(
      result,
      testCase.expect,
      `${fixture.calculatorId}/${testCase.id}`,
    );
  }

  const reviewedArtifactIds = Object.values(EXPECTED_RSNA_ARTIFACTS).map(
    (artifact) => artifact.id,
  );
  for (const artifactId of Object.keys(MEMENTO_RECAPTURES)) {
    assert.ok(
      reviewedArtifactIds.includes(artifactId),
      `Memento re-pin for unknown artifact ${artifactId}`,
    );
  }

  const [
    guidelineMetadata,
    measurementMetadata,
    solidHtml,
    subsolidHtml,
  ] = await Promise.all([
    loadCrossref(GUIDELINE_DOI),
    loadCrossref(MEASUREMENT_DOI),
    loadNlmTable(SOLID_TABLE_URL, EXPECTED_TABLES.solid.objectId),
    loadNlmTable(SUBSOLID_TABLE_URL, EXPECTED_TABLES.subsolid.objectId),
  ]);

  const [
    guidelineArtifactVerification,
    measurementArtifactVerification,
    figure1ArtifactVerification,
  ] = await verifyPublisherArtifacts();

  assert.deepEqual(guidelineMetadata, {
    doi: GUIDELINE_DOI,
    title:
      "Guidelines for Management of Incidental Pulmonary Nodules Detected on CT Images: From the Fleischner Society 2017",
    publisher: "Radiological Society of North America (RSNA)",
    journal: "Radiology",
    volume: "284",
    issue: "1",
    pages: "228-243",
    published: "2017-07",
  });
  assert.deepEqual(measurementMetadata, {
    doi: MEASUREMENT_DOI,
    title:
      "Recommendations for Measuring Pulmonary Nodules at CT: A Statement from the Fleischner Society",
    publisher: "Radiological Society of North America (RSNA)",
    journal: "Radiology",
    volume: "285",
    issue: "2",
    pages: "584-600",
    published: "2017-11",
  });

  const solidTable = verifyNlmTableEvidence(
    solidHtml,
    EXPECTED_TABLES.solid,
    pinnedTables,
  );
  const subsolidTable = verifyNlmTableEvidence(
    subsolidHtml,
    EXPECTED_TABLES.subsolid,
    pinnedTables,
  );

  const assertionBindings = manifest.payload.claims.flatMap(
    (claim) => claim.source_text_assertions,
  );
  const guidelinePageNumbers = [
    ...new Set(
      assertionBindings
        .filter(
          (binding) =>
            binding.artifact_id === "guideline-vor-pdf" &&
            binding.locator.startsWith("pdf-page:"),
        )
        .map((binding) => Number(binding.locator.slice("pdf-page:".length))),
    ),
  ].sort((left, right) => left - right);
  assert.deepEqual(
    guidelinePageNumbers,
    [2, 3, 4, 7, 8, 9, 10, 12, 13],
    "exact reviewed guideline PDF pages",
  );

  const measurementSectionIds = [
    ...new Set(
      assertionBindings
        .filter(
          (binding) =>
            binding.artifact_id === "measurement-fulltext" &&
            binding.locator.startsWith("html-section:#"),
        )
        .map((binding) =>
          binding.locator.slice("html-section:#".length),
        ),
    ),
  ].sort(
    (left, right) =>
      Number(left.slice("_i".length)) - Number(right.slice("_i".length)),
  );
  assert.deepEqual(
    measurementSectionIds,
    ["_i5", "_i8", "_i9", "_i15", "_i18", "_i21", "_i25", "_i31"],
    "exact reviewed measurement HTML anchors",
  );
  const measurementFigureIds = [
    ...new Set(
      assertionBindings
        .filter(
          (binding) =>
            binding.artifact_id === "measurement-fulltext" &&
            binding.locator.startsWith("html-figure:#"),
        )
        .map((binding) => binding.locator.slice("html-figure:#".length)),
    ),
  ].sort((left, right) =>
    left.localeCompare(right, "en", { numeric: true }),
  );

  const retainedGuidelineBytes = guidelineArtifactVerification.verified_bytes;
  const retainedGuidelineByteLength = retainedGuidelineBytes.length;
  const retainedGuidelineSha256 = sha256(retainedGuidelineBytes);
  const guidelineLocatorTexts = await extractPdfPageTexts(
    retainedGuidelineBytes,
    guidelinePageNumbers,
    {
      artifactId: "guideline-vor-pdf",
      expectedPageCount: EXPECTED_RSNA_ARTIFACTS.guideline.page_count,
    },
  );
  assert.equal(
    retainedGuidelineBytes.length,
    retainedGuidelineByteLength,
    "PDF parser must not detach retained verified guideline bytes",
  );
  assert.equal(
    sha256(retainedGuidelineBytes),
    retainedGuidelineSha256,
    "PDF parser must preserve the retained verified guideline SHA-256",
  );

  const measurementLocatorTexts = extractHtmlLocatorTexts(
    measurementArtifactVerification.verified_fragment_bytes,
    {
      artifactId: "measurement-fulltext",
      sectionIds: measurementSectionIds,
      figureIds: measurementFigureIds,
    },
  );
  const incompleteCoverage = verifyIncompleteCoverage(
    guidelineLocatorTexts,
    await loadAcrCoverage(),
    Fleischner.compute,
  );
  const locatorTexts = new Map([
    ...guidelineLocatorTexts,
    ...measurementLocatorTexts,
    [
      `nlm-fleischner-solid-table:html-table:${EXPECTED_TABLES.solid.objectId}`,
      solidTable.locatorText,
    ],
    [
      `nlm-fleischner-subsolid-table:html-table:${EXPECTED_TABLES.subsolid.objectId}`,
      subsolidTable.locatorText,
    ],
  ]);
  const literalBindings = verifyLiteralSourceBindings(
    manifest.payload.claims,
    locatorTexts,
    {
      expectedClaimIds: EXPECTED_CLAIM_IDS,
      fixtureCases: fixture.cases,
    },
  );
  assert.equal(literalBindings.length, 12, "exact literal claim count");
  assert.equal(
    literalBindings.reduce(
      (count, claim) => count + claim.locator_assertions.length,
      0,
    ),
    locatorAssertionCount,
    "exact emitted locator assertion count",
  );
  assert.equal(
    literalBindings.reduce(
      (count, claim) =>
        count +
        claim.locator_assertions.reduce(
          (claimCount, binding) =>
            claimCount + binding.required_snippet_count,
          0,
        ),
      0,
    ),
    requiredSnippetCount,
    "exact emitted required snippet count",
  );
  const pinnedPrimaryComparison = verifyPinnedNlmPrimaryComparison(
    pinnedTables,
    locatorTexts,
  );

  const figureArtifact = verifyPinnedFigureArtifact(
    measurementArtifactVerification.verified_fragment_bytes,
    figure1ArtifactVerification.verified_bytes,
    {
      artifactId: EXPECTED_RSNA_ARTIFACTS.figure1.id,
      figureId: "fig1",
      expectedOriginUrl: EXPECTED_RSNA_ARTIFACTS.figure1.origin_url,
      expectedWidth: EXPECTED_REVIEWED_TRANSCRIPTION.width,
      expectedHeight: EXPECTED_REVIEWED_TRANSCRIPTION.height,
    },
  );
  assert.equal(
    EXPECTED_REVIEWED_TRANSCRIPTION.artifact_id,
    figureArtifact.artifact_id,
    "reviewed transcription: verified artifact ID",
  );
  assert.equal(
    EXPECTED_REVIEWED_TRANSCRIPTION.artifact_sha256,
    figure1ArtifactVerification.content_sha256,
    "reviewed transcription: verified artifact SHA-256",
  );
  assert.equal(
    EXPECTED_REVIEWED_TRANSCRIPTION.width,
    figureArtifact.width,
    "reviewed transcription: verified figure width",
  );
  assert.equal(
    EXPECTED_REVIEWED_TRANSCRIPTION.height,
    figureArtifact.height,
    "reviewed transcription: verified figure height",
  );

  const rsnaSources = manifest.payload.sources.slice(0, 2);
  const artifactVerifications = new Map(
    [
      guidelineArtifactVerification,
      measurementArtifactVerification,
      figure1ArtifactVerification,
    ].map((artifact) => [artifact.id, artifact]),
  );

  return {
    schema: "radulator-fleischner-primary-source-audit/v4",
    calculator_id: Fleischner.id,
    guideline_version: Fleischner.guidelineVersion,
    primary_metadata: {
      guideline: guidelineMetadata,
      measurement: measurementMetadata,
    },
    reviewed_source_evidence: {
      manifest_path: MANIFEST_PATH,
      manifest_schema: manifest.schema,
      payload_sha256: manifest.review.payload_sha256,
      reviewer_schema: manifest.review.schema,
      reviewer_role: manifest.review.reviewer_role,
      reviewer_revision: manifest.review.reviewer_revision,
      reviewed_at: manifest.review.reviewed_at,
      disposition: manifest.review.disposition,
      release_authority: manifest.review.release_authority,
      scope: manifest.payload.scope,
      claim_ids: claimIds,
      implementation_invariant_ids: implementationInvariantIds,
      limitations: manifest.payload.limitations,
      ci_does_not_verify: [
        "a successful live RSNA origin fetch",
        "a measurement-statement PDF",
        "runtime, pull request, deployment, or live-site approval",
      ],
    },
    rsna_source_transport: rsnaSources.map((source) => ({
      id: source.id,
      url: source.url,
      review_transport: source.review_transport,
      ci_full_text_fetched: source.ci_full_text_fetched,
      live_origin_fetched_by_ci: false,
      artifacts: source.artifacts.map((artifact) => ({
        ...artifactVerifications.get(artifact.id),
        direct_origin_fetch_attempted_by_ci: false,
        manifest_recorded_direct_origin_status:
          artifact.direct_origin_fetch_status,
        ...(mementoRecapture(artifact.id) === undefined
          ? {}
          : {
              reviewed_capture: {
                retrieval_url: artifact.retrieval_url,
                memento_datetime: artifact.memento_datetime,
                origin_etag: artifact.origin_etag,
              },
              recapture: {
                repinned_on: mementoRecapture(artifact.id).repinned_on,
                reason: mementoRecapture(artifact.id).reason,
                payload_sha256_unchanged: true,
              },
            }),
      })),
    })),
    secondary_cross_checks: {
      solid: secondaryCrossCheck(EXPECTED_TABLES.solid, solidTable, pinnedTables),
      subsolid: secondaryCrossCheck(
        EXPECTED_TABLES.subsolid,
        subsolidTable,
        pinnedTables,
      ),
    },
    pinned_secondary_table_record: {
      path: PINNED_NLM_TABLES_PATH,
      sha256: EXPECTED_PINNED_NLM_TABLES_SHA256,
      used_for_object_ids: [
        [EXPECTED_TABLES.solid, solidTable],
        [EXPECTED_TABLES.subsolid, subsolidTable],
      ]
        .filter(([, evidence]) => evidence.mode === "pinned")
        .map(([expected]) => expected.objectId),
      primary_comparison: pinnedPrimaryComparison,
    },
    source_text_verification: {
      schema: "radulator-literal-source-bindings/v1",
      claim_count: literalBindings.length,
      locator_assertion_count: locatorAssertionCount,
      required_snippet_count: requiredSnippetCount,
      claims: literalBindings.map(({ claim_id, locator_assertions }) => ({
        claim_id,
        locator_assertions,
      })),
      figure_artifact: figureArtifact,
      reviewed_transcriptions: manifest.payload.reviewed_transcriptions,
    },
    source_runtime_bindings: {
      schema: "radulator-source-runtime-bindings/v1",
      claims: literalBindings.map(
        ({ claim_id, vector_ids, vector_count, vector_binding_sha256 }) => ({
          claim_id,
          synthesis_vector_ids: vector_ids,
          synthesis_vector_count: vector_count,
          synthesis_vector_sha256: vector_binding_sha256,
        }),
      ),
    },
    fixture_path: FIXTURE_PATH,
    fixture_version: fixture.version,
    bound_vector_ids: manifest.payload.runtime_contract.reviewed_vector_ids,
    executed_vector_count: fixture.cases.length,
    fixture_vector_match: true,
    runtime_vector_match: true,
    claim_and_invariant_vector_match: true,
    registry_claim_match: true,
    reviewed_vectors_sha256: reviewedVectorDigest,
    solid_matrix_vector_ids: EXPECTED_SOLID_MATRIX_VECTOR_IDS,
    critical_vector_ids: EXPECTED_CRITICAL_VECTOR_IDS,
    claim_ids: claimIds,
    implementation_invariant_ids: implementationInvariantIds,
    correct_guideline_doi_present: true,
    correct_measurement_doi_present: true,
    known_wrong_measurement_doi_absent: true,
    calculator_content_invariants_match: true,
    incomplete_coverage: incompleteCoverage,
    source_bytes_committed: false,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const audit = await runAudit();
  const challengeNotices = Object.values(audit.secondary_cross_checks)
    .map((check) => check.message)
    .filter(Boolean);
  for (const notice of challengeNotices) process.stderr.write(`${notice}\n`);
  if (process.argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(audit)}\n`);
  } else {
    const nlmSummary =
      challengeNotices.length === 0
        ? "2 hashed live table fragments"
        : `2 NLM tables (${2 - challengeNotices.length} hashed live, ${challengeNotices.length} verified against the pinned copy after an NLM bot challenge)`;
    console.log(
      `Fleischner source audit passed: 3 byte-pinned RSNA-origin Mementos, ${audit.source_text_verification.locator_assertion_count} literal locator assertions with ${audit.source_text_verification.required_snippet_count} required snippets across ${audit.claim_ids.length} reviewed claims, ${audit.implementation_invariant_ids.length} implementation invariants, ${audit.executed_vector_count} executable vectors, primary DOI identities, and ${nlmSummary}.`,
    );
  }
}
