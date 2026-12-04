import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import "./register-jsx-loader.mjs";

const { ORADS } = await import("../src/components/calculators/ORADS.jsx");
const directory = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/";
const compact = (text) => text.normalize("NFKC").replace(/\s+/gu, "");

// Pin the complete ACR file. Check short phrases on the reviewed assessment page
// without depending on PDF coordinates, font runs or column alignment.
async function assessmentPage(filename, length, sha256) {
  const url = directory + filename;
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, url);
  assert.equal(response.url, url);
  assert.equal(response.headers.get("content-type")?.split(";")[0].trim().toLowerCase(), "application/pdf", url);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, length, filename);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, filename);
  const task = getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false, verbosity: VerbosityLevel.ERRORS });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const { items } = await page.getTextContent();
    console.log(`ACR ${url} page 1, ${length} bytes, SHA-256 ${sha256}`);
    return compact(items.map((item) => item.str).join(" "));
  } finally {
    await task.destroy();
  }
}

const [us, usAlgorithm, mri] = await Promise.all([
  assessmentPage("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb"),
  assessmentPage("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836"),
  assessmentPage("O-RADS-MRI-Risk-Score-Assessment.pdf", 179507,
    "9e17398b75cbbc1a525232732fab981dc62dfef15fe60c1237215859c8a42771"),
]);

function pageContains(page, ...phrases) {
  for (const phrase of phrases) assert.ok(page.includes(compact(phrase)), `Missing ACR passage: ${phrase}`);
}

function assess(modality, inputs, score) {
  const result = ORADS.compute({ modality, study_complete: "yes", peritoneal: "none", ...inputs });
  const category = `O-RADS ${modality.toUpperCase()} ${score} - `;
  assert.ok(result["O-RADS Category"]?.startsWith(category),
    `${JSON.stringify(inputs)} expected ${category} but received ${JSON.stringify(result)}`);
  return result;
}

// US page 1, simple cyst rows and the smooth cyst >=10 cm entry.
pageContains(us, "Simple cyst ≤3 cm", ">3 cm to 5 cm None", ">5 cm but <10 cm Follow-up US in 12 months",
  "Uni- or bilocular cyst, smooth, ≥10 cm", "consider follow-up US within 6 months");
for (const [status, cm, score, followUp] of [
  ["premenopausal", 3, 1, /no routine imaging/i],
  ["premenopausal", 5, 2, /no routine imaging/i],
  ["premenopausal", 5.01, 2, /12 months/],
  ["postmenopausal", 3, 2, /no routine imaging/i],
  ["postmenopausal", 3.01, 2, /12 months/],
  ["premenopausal", 9.99, 2, /12 months/],
  ["premenopausal", 10, 3, /consider follow-up ultrasound within 6 months/i],
]) {
  const result = assess("us", { us_finding: "simple_cyst", us_menopausal: status, us_size: String(cm) }, score);
  assert.match(result.Management, followUp);
}

// US page 1, classic benign rows distinguish lesion origin at the same size.
pageContains(us, "Typical benign extraovarian lesion (see “Classic Benign Lesions” table) Any size",
  "Typical benign ovarian lesion (see “Classic Benign Lesions” table), ≥10 cm");
assess("us", { us_finding: "classic_ovarian", us_size: "9.99" }, 2);
assess("us", { us_finding: "classic_ovarian", us_size: "10" }, 3);
assess("us", { us_finding: "classic_extraovarian", us_size: "10" }, 2);

// The US algorithm's caveat limits automatic upgrades to baseline US 3 or 4.
pageContains(usAlgorithm, "upgrades O-RADS 3 and 4 lesions to O-RADS 5",
  "consider other etiologies of ascites in O-RADS categories 1 and 2");
assess("us", { us_finding: "classic_ovarian", us_size: "10", peritoneal: "present" }, 5);
for (const inputs of [
  { us_finding: "classic_extraovarian", us_size: "10", peritoneal: "present" },
  { us_finding: "simple_cyst", us_menopausal: "premenopausal", us_size: "8", peritoneal: "uncertain" },
]) {
  const result = ORADS.compute({ modality: "us", study_complete: "yes", ...inputs });
  assert.match(result.Error, /clarify/i);
  assert.ok(!Object.hasOwn(result, "O-RADS Category"));
}

// US page 1, independent morphology criteria in the category 5 row.
pageContains(us, "5 High Risk [≥50%] Unilocular cyst, ≥4 pps", "Solid lesion, irregular, any size, any CS",
  "Clinical: Gyn-oncologist");
for (const morphology of [
  { us_finding: "unilocular", us_solid_component: "papillary_4_plus" },
  { us_finding: "solid", us_solid_contour: "irregular" },
]) {
  const result = assess("us", { ...morphology, peritoneal: "uncertain" }, 5);
  assert.match(result.Management, /oncologist/i);
  assert.match(result["Peritoneal findings"], /uncertain/i);
}

// MRI page 1, category 5 and its PPV footnote. The table gives risk by
// category and supplies no management interval or referral for this score.
pageContains(mri, "5 High Risk ~90%", "High risk time intensity curve on DCE MRI",
  "Peritoneal, mesenteric or omental nodularity or irregular thickening with or without ascites",
  "PPV provided applies to the score category overall");
for (const inputs of [{ mri_tic: "high", peritoneal: "uncertain" }, { peritoneal: "present" }]) {
  const result = assess("mri", { mri_finding: "solid_enhancing", ...inputs }, 5);
  assert.equal(result.PPV, "~90%");
  assert.ok(!Object.hasOwn(result, "Management"), "MRI 5 assessment provides category risk only");
}
console.log("O-RADS primary-source audit passed for US v2022 and MRI assessment page 1, including management boundaries, lesion origin and independent high-risk criteria.");
