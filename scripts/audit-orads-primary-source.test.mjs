import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDocument, version as pdfjsVersion, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import "./register-jsx-loader.mjs";

const { ORADS } = await import("../src/components/calculators/ORADS.jsx");
const base = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/";
const compact = text => text.normalize("NFKC").replace(/\s+/gu, "");
const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
assert.equal(pdfjsVersion, lock.packages["node_modules/pdfjs-dist"].version);
assert.equal(pdfjsVersion, "4.10.38", "Review the parser before accepting a new version");

// The digest binds each check to the complete reviewed ACR publication, including its table layout.
async function checkPage(file, length, digest, passages) {
  const response = await fetch(new URL(file, base), { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, file);
  assert.equal(response.headers.get("content-type")?.split(";")[0], "application/pdf", file);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, length, file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, file);
  const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS });
  try {
    const page = await (await task.promise).getPage(1);
    const { items } = await page.getTextContent();
    const text = compact(items.map(item => item.str).join(" "));
    for (const phrase of passages) assert.ok(text.includes(compact(phrase)), file + " page 1: " + phrase);
    console.log(file, "page 1, SHA-256", digest);
  } finally {
    await task.destroy();
  }
}

await Promise.all([
  checkPage("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb",
    ["Simple cyst ≤3 cm", ">3 cm to 5 cm None", ">5 cm but <10 cm Follow-up US in 12 months",
      "Uni- or bilocular cyst, smooth, ≥10 cm", "If not surgically excised, consider follow-up US within 6 months",
      "Clinical: Gynecologist", "Imaging: Per gyn-oncologist protocol Clinical: Gyn-oncologist"]),
  checkPage("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836",
    ["not due to other malignant or non-malignant etiologies upgrades O-RADS 3 and 4",
      "consider other etiologies of ascites in O-RADS categories 1 and 2"]),
  checkPage("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d",
    ["7. Single largest diameter", "9. Management recommendations", "average risk and no acute symptoms"]),
]);

function simpleCyst(size, menopause, peritoneal = "none") {
  return ORADS.compute({ modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst",
    us_size: size, us_menopausal: menopause, us_peritoneal: peritoneal });
}

for (const [size, menopause, score, followUp] of [
  ["3", "premenopausal", 1, /no routine imaging/i],
  ["3", "postmenopausal", 2, /no routine imaging/i],
  ["3.01", "postmenopausal", 2, /12 months/i],
  ["5", "premenopausal", 2, /no routine imaging/i],
  ["5.01", "premenopausal", 2, /12 months/i],
  ["8", "premenopausal", 2, /12 months/i],
  ["9.99", "postmenopausal", 2, /12 months/i],
  ["10", "", 3, /within 6 months/i],
]) {
  const result = simpleCyst(size, menopause);
  assert.ok(result["O-RADS Category"]?.startsWith("O-RADS US " + score + " - "), JSON.stringify(result));
  assert.match(result.Management, followUp);
  if (score === 3) assert.match(result.Management, /gynecolog.*if not surgically excised/i);
}

const positive = "us_unexplained_ascites_or_nodules";
for (const result of [simpleCyst("", "premenopausal"), simpleCyst("8", "premenopausal", positive)]) {
  assert.ok(result.Error);
  assert.equal(result["O-RADS Category"], undefined);
  assert.equal(result.Management, undefined);
}
const high = simpleCyst("10", "", positive);
assert.match(high["O-RADS Category"], /US 5\b/);
assert.match(high.Management, /referral to gynecologic oncologist/i);
assert.match(high.Management, /imaging per gynecologic oncology protocol/i);
console.log("O-RADS simple ovarian cyst thresholds and peritoneal caveat agree with the reviewed ACR US sources.");
