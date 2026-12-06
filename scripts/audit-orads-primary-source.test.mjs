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
async function checkPages(file, length, digest, pages) {
  const response = await fetch(new URL(file, base), { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, file);
  assert.equal(response.headers.get("content-type")?.split(";")[0], "application/pdf", file);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, length, file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, file);
  const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS });
  try {
    const pdf = await task.promise;
    for (const [number, passages] of Object.entries(pages)) {
      const { items } = await (await pdf.getPage(Number(number))).getTextContent();
      const text = compact(items.map(item => item.str).join(" "));
      for (const phrase of passages) assert.ok(text.includes(compact(phrase)), file + " page " + number + ": " + phrase);
    }
    console.log(file, "pages", Object.keys(pages).join(", "), "SHA-256", digest);
  } finally {
    await task.destroy();
  }
}

await Promise.all([
  checkPages("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb",
    { 1: ["Simple cyst ≤3 cm", ">3 cm to 5 cm None", ">5 cm but <10 cm Follow-up US in 12 months",
      "Uni- or bilocular cyst, smooth, ≥10 cm", "If not surgically excised, consider follow-up US within 6 months",
      "Clinical: Gynecologist", "Imaging: Per gyn-oncologist protocol Clinical: Gyn-oncologist"] }),
  checkPages("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836",
    { 1: ["not due to other malignant or non-malignant etiologies upgrades O-RADS 3 and 4",
      "consider other etiologies of ascites in O-RADS categories 1 and 2"] }),
  checkPages("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d",
    { 1: ["7. Single largest diameter", "9. Management recommendations", "average risk and no acute symptoms"] }),
  checkPages("O-RADS-Ultrasound-v2022-Lexicon.pdf", 226627,
    "965f0bc8f92fb71968b55c042e7f7494b8baa507bbc3558ecfc834c0fbc593d9",
    { 3: ["pouch of Douglas and below uterine fundus", "between uterus and urinary bladder when retroverted/retroflexed",
      "above uterine fundus when anteverted/anteflexed", "anterior/superior to uterus when retroverted/retroflexed",
      "more suspicious for malignancy if echoes present", "peritoneal lining or along the serosal surface of bowel"] }),
  checkPages("O-RADS-Ultrasound-v2022-Report-Template.pdf", 279818,
    "5fdc5adf3f2a0416d077240aec794b37e4e4ac76f3338cfc5f6d09d9d3090f7d",
    { 5: ["O-RADS 3 Management", "for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5"],
      7: ["O-RADS 4 Management", "for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5"] }),
]);

// Verify the positional definition in the question a clinician actually answers.
const fluidField = ORADS.fields.find(field => field.id === "us_ascites");
const noduleField = ORADS.fields.find(field => field.id === "us_peritoneal_nodules");
assert.ok(fluidField && noduleField, "Fluid and nodules require separate observations");
const noduleInstructions = [noduleField.subLabel, noduleField.helpText].join(" ");
assert.match(noduleInstructions, /peritoneal lining/i);
assert.match(noduleInstructions, /bowel|serosa/i);
const fluidInstructions = [fluidField.subLabel, fluidField.helpText, ...fluidField.opts.map(option => option.label)].join(" ");
const nonqualifying = fluidField.opts.find(option => option.value === "nonqualifying");
assert.ok(nonqualifying, "Definite fluid below the applicable ascites threshold needs its own answer");
assert.match(nonqualifying.label, /fluid/i);
assert.match(nonqualifying.label, /does not meet|nonqualifying|below.{0,30}threshold/i);
for (const phrase of [/cul-de-sac|pouch of Douglas/i, /fundus/i, /antevert/i, /retrovert/i, /anterior/i,
  /superior|above/i, /between.{0,30}uterus.{0,30}bladder/i]) {
  assert.match(fluidInstructions, phrase);
}

function simpleCyst(size, menopause, ascites = "none", nodules = "none", retained = {}) {
  return ORADS.compute({ modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst",
    us_size: size, us_menopausal: menopause, us_ascites: ascites, us_peritoneal_nodules: nodules, ...retained });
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

const ascites = "qualifying_unexplained";
const nodules = "unexplained";
for (const result of [
  simpleCyst("", "premenopausal"),
  simpleCyst("8", "premenopausal", ascites),
  simpleCyst("8", "premenopausal", "none", nodules),
  simpleCyst("10", "premenopausal", ascites, "none", { us_inner_wall: "irregular" }),
]) {
  assert.ok(result.Error, JSON.stringify(result));
  assert.equal(result["O-RADS Category"], undefined);
  assert.equal(result.Management, undefined);
}
for (const [fluid, nodularity] of [[ascites, "none"], ["none", nodules], ["qualifying_other_cause", nodules]]) {
  const high = simpleCyst("10", "", fluid, nodularity);
  assert.match(high["O-RADS Category"], /US 5\b/);
  assert.match(high.Management, /referral to gynecologic oncologist/i);
  assert.match(high.Management, /imaging per gynecologic oncology protocol/i);
}
for (const fluid of ["nonqualifying", "cul_de_sac_only", "qualifying_other_cause"]) {
  const result = simpleCyst("10", "", fluid);
  assert.match(result["O-RADS Category"], /US 3\b/);
  assert.match(result.Management, /within 6 months/i);
  if (fluid === "nonqualifying") assert.ok(result["Peritoneal findings"].includes(nonqualifying.label));
}
const historical = { us_peritoneal: "other_cause" };
// A combined explanation cannot exclude an independently unexplained nodule or ascites.
for (const [fluid, nodularity] of [
  ["", ""], ["nonqualifying", ""], ["qualifying_other_cause", ""], ["", "other_cause"], ["", "none"],
  ["uncertain", "none"], ["qualifying_cause_uncertain", "none"], ["nonqualifying", "uncertain"],
]) {
  const pending = simpleCyst("10", "", fluid, nodularity, historical);
  assert.ok(pending.Error, JSON.stringify([fluid, nodularity, pending]));
  assert.equal(pending["O-RADS Category"], undefined);
  assert.equal(pending["Malignancy Risk"], undefined);
  assert.equal(pending.Management, undefined);
}
for (const [fluid, nodularity, expected] of [
  ["nonqualifying", "none", 3], ["qualifying_other_cause", "none", 3],
  ["nonqualifying", nodules, 5], ["qualifying_other_cause", nodules, 5],
  ["", nodules, 5], [ascites, "", 5],
]) {
  const result = simpleCyst("10", "", fluid, nodularity, historical);
  assert.ok(result["O-RADS Category"]?.startsWith(`O-RADS US ${expected} -`), JSON.stringify([fluid, nodularity, result]));
  if (expected === 3) assert.match(result.Management, /within 6 months/i);
  else {
    assert.match(result.Management, /referral to gynecologic oncologist/i);
    assert.match(result.Management, /imaging per gynecologic oncology protocol/i);
  }
}
console.log("O-RADS simple ovarian cyst thresholds, ascites, nodules and baseline eligibility agree with the reviewed ACR US sources.");
