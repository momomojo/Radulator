import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDocument, VerbosityLevel, version as pdfjsVersion } from "pdfjs-dist/legacy/build/pdf.mjs";
import "./register-jsx-loader.mjs";

const { ORADS } = await import("../src/components/calculators/ORADS.jsx");
const directory = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/";
const compact = (text) => text.normalize("NFKC").replace(/\s+/gu, "");

const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
const lockedParser = lock.packages["node_modules/pdfjs-dist"].version;
assert.equal(lockedParser, "4.10.38", "Review the PDF parser change before updating the audit pin");
assert.equal(pdfjsVersion, lockedParser, "The loaded PDF parser must match the reviewed lockfile");
console.log(`O-RADS source parser: pdfjs-dist@${pdfjsVersion} (verified against package-lock.json)`);

// Pin the complete ACR file. Check short phrases on the reviewed assessment page
// without depending on PDF coordinates, font runs or column alignment.
async function verifiedBytes(url, contentType, length, sha256) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, url);
  assert.equal(response.url, url);
  assert.equal(response.headers.get("content-type")?.split(";")[0].trim().toLowerCase(), contentType, url);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, length, url);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, url);
  return bytes;
}

async function assessmentPages(filename, length, sha256, pageNumbers = [1]) {
  const url = new URL(filename, directory).href;
  const bytes = await verifiedBytes(url, "application/pdf", length, sha256);
  const task = getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false, verbosity: VerbosityLevel.ERRORS });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (const number of pageNumbers) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(compact(items.map((item) => item.str).join(" ")));
    }
    console.log(`ACR ${url} pages ${pageNumbers.join(", ")}, ${length} bytes, SHA-256 ${sha256}`);
    return pages;
  } finally {
    await task.destroy();
  }
}

const [[us, classicBenign], [usAlgorithm], [governing], [usLexicon, usDoppler], [mri], [mriAlgorithm], [mriTechnique], [mriLexicon], [mriGoverning], [mriCurveDefinition]] = await Promise.all([
  assessmentPages("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb", [1, 2]),
  assessmentPages("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836"),
  assessmentPages("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d"),
  assessmentPages("O-RADS-Ultrasound-v2022-Lexicon.pdf", 226627,
    "965f0bc8f92fb71968b55c042e7f7494b8baa507bbc3558ecfc834c0fbc593d9", [1, 2]),
  assessmentPages("O-RADS-MRI-Risk-Score-Assessment.pdf", 179507,
    "9e17398b75cbbc1a525232732fab981dc62dfef15fe60c1237215859c8a42771"),
  assessmentPages("O-RADS-MRI-Assessment-Categories-Algorithm.pdf", 132688,
    "458aa40a425bf71cd47200ff204c59b7e41b171913d9ddc9d03ea74391a0611c"),
  assessmentPages("O-RADS-MRI-Technical-Guidance.pdf", 316052,
    "474513f4e4e6cfe7e86037fc581b6e819e37f12fe3dd7d6faa1de83f406e9e48", [2]),
  assessmentPages("O-RADS-MRI-Lexicon.pdf", 265753,
    "132c5625d571bdb6e9923482810df0e770825306ba85b9b9a3c8b7502724d11a", [3]),
  assessmentPages("O-RADS-MRI-Risk-Score-Governing-Concepts.pdf", 130063,
    "4fd1286d718ad2a22ffeeed092c327e52cf89b3ab7a1bc7b4074e932c9861067"),
  // Published ACR O-RADS MRI Committee white paper, JACR 2021;18:713–729, §6a.
  assessmentPages("https://geiselmed.dartmouth.edu/radiology/wp-content/uploads/sites/47/2022/07/O-RADS-Reporting-ACR.pdf",
    1695575, "8bb171e2d8d797f63bdaf189446813a79103429c0a9a6da3986da41a370e72fa", [14]),
]);

// Versioned full text of the original prospective multicentre validation study.
const studyURL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC6991280.1/PMC6991280.1.txt";
const study = new TextDecoder("utf-8", { fatal: true }).decode(await verifiedBytes(studyURL, "binary/octet-stream",
  53839, "216f2c998eae44b199cae099920ff874563ac3c2f4cdab9785251366fefecb57"));
assert.ok(study.includes("10.1001/jamanetworkopen.2019.19896"));
const population = study.match(/\nStudy Population\n([\s\S]+?)\nMRI Acquisition and Analysis\n/);
assert.ok(population, "The study must identify its enrolled population");
pageContains(compact(population[1]), "older than 18 years", "sonographically indeterminate adnexal mass",
  "Exclusion criteria were pregnancy or any contraindication to MRI");

function pageContains(page, ...phrases) {
  for (const phrase of phrases) assert.ok(page.includes(compact(phrase)), `Missing source passage: ${phrase}`);
}

const usPositive = "us_unexplained_ascites_or_nodules";
const mriPositive = "mri_nodules_or_thickening";
const mriNegative = "mri_no_nodules_or_thickening";

// Unless overridden in an eligibility vector, the modeled MRI patient and
// acquisition meet the population and technical prerequisites for published PPVs.
function compute(inputs) {
  const referenceMRI = inputs.modality === "mri"
    ? { mri_population: "average_nonacute", mri_protocol: "acr_dce", mri_prior_us: "indeterminate", mri_dce_interval_s: "14.99" }
    : {};
  return ORADS.compute({ ...referenceMRI, ...inputs });
}

function assess(modality, inputs, score) {
  const result = compute({ modality, study_complete: "yes", peritoneal: modality === "us" ? "none" : mriNegative, ...inputs });
  const category = `O-RADS ${modality.toUpperCase()} ${score} - `;
  assert.ok(result["O-RADS Category"]?.startsWith(category),
    `${JSON.stringify(inputs)} expected ${category} but received ${JSON.stringify(result)}`);
  return result;
}

function assertClarifyUS(inputs) {
  const result = compute({ modality: "us", study_complete: "yes", ...inputs });
  assert.match(result.Error, /clarify/i);
  assert.ok(!Object.hasOwn(result, "O-RADS Category"));
  assert.ok(!Object.hasOwn(result, "Management"));
}

function assertUS5(inputs) {
  const result = assess("us", inputs, 5);
  assert.match(result.Management, /referral to gynecologic oncologist/i);
  assert.match(result.Management, /imaging per gynecologic oncology protocol/i);
  return result;
}

// Completeness is an observation for a specific exam. Changing modalities must
// clear the old response even when both exams concern the same adnexal lesion.
pageContains(us, "0 Incomplete Evaluation", "Repeat US study or MRI");
pageContains(mri, "0 Incomplete Evaluation");
const modalityField = ORADS.fields.find(({ id }) => id === "modality");
const newExam = { modality: "us", study_complete: "yes" };
const clearedExamFields = typeof modalityField.clearOnChange === "function"
  ? modalityField.clearOnChange(newExam, "mri") : modalityField.clearOnChange;
for (const { id } of ORADS.fields) {
  if (id !== "modality") assert.ok(clearedExamFields.includes(id), `An exam change must clear ${id}`);
}
for (const modality of ["us", "mri"]) {
  const exam = modality === "mri"
    ? { modality, mri_finding: "no_lesion", peritoneal: mriNegative }
    : { modality, us_finding: "normal_ovary", peritoneal: "none" };
  assert.match(compute(exam).Error, /exam completeness/i);
  assert.equal(compute({ ...exam, study_complete: "no" })["O-RADS Category"], `O-RADS ${modality.toUpperCase()} 0 - Incomplete`);
  assess(modality, exam, 1);
}

// A retained observation cannot establish the lesion category on an incomplete exam.
for (const [answer, observation] of [[usPositive, /ascites or peritoneal nodules/i], ["other_cause", /separate cause/i]]) {
  const exam = { modality: "us", peritoneal: answer, us_finding: "typical_hemorrhagic_cyst", us_size: "10" };
  const incomplete = compute({ ...exam, study_complete: "no" });
  assert.equal(incomplete["O-RADS Category"], "O-RADS US 0 - Incomplete");
  assert.match(incomplete["Peritoneal findings"], observation);
  assert.match(incomplete.Management, /additional imaging/i);
  assert.doesNotMatch(Object.values(incomplete).join(" "), /oncolog|≥50%/i);
  const unresolved = compute(exam);
  assert.match(unresolved.Error, observation);
  assert.match(unresolved.Error, /exam completeness/i);
  assert.ok(!unresolved.Management && !unresolved["O-RADS Category"]);
}

// US page 1, simple cyst rows and the smooth cyst >=10 cm entry.
pageContains(us, "Simple cyst ≤3 cm", ">3 cm to 5 cm None", ">5 cm but <10 cm Follow-up US in 12 months",
  "Uni- or bilocular cyst, smooth, ≥10 cm", "consider follow-up US within 6 months");
pageContains(governing, "7. Single largest diameter", "9. Management recommendations", "average risk and no acute symptoms");
assert.match(ORADS.fields.find(({ id }) => id === "us_size").helpText, /largest lesion diameter/i);
for (const [status, cm, score, followUp] of [
  ["premenopausal", 3, 1, /no routine imaging/i],
  ["premenopausal", 5, 2, /no routine imaging/i],
  ["premenopausal", 5.01, 2, /12 months/],
  ["postmenopausal", 3, 2, /no routine imaging/i],
  ["postmenopausal", 3.01, 2, /12 months/],
  ["premenopausal", 9.99, 2, /12 months/],
  ["premenopausal", 10, 3, /consider follow-up ultrasound within 6 months/i],
]) {
  const result = assess("us", { us_finding: "simple_ovarian_cyst", us_menopausal: status, us_size: String(cm) }, score);
  assert.match(result.Management, followUp);
  assert.match(result["Management context"], /average-risk.*without acute symptoms/i);
}

// US pages 1–2. Typical ovarian lesion management depends on subtype and menopause.
// A typical extraovarian lesion needs no routine imaging and clinical care as indicated.
pageContains(us, "Typical benign extraovarian lesion (see “Classic Benign Lesions” table) Any size",
  "Typical benign ovarian lesion (see “Classic Benign Lesions” table), ≥10 cm");
pageContains(classicBenign, "Typical Hemorrhagic Cyst", ">5 cm but <10 cm: Follow-up US in 2–3 months",
  "Early postmenopausal (<5 years)", "Late postmenopausal (≥5 years)", "recategorize using other lexicon descriptors",
  "Typical Dermoid Cyst", "≤3 cm: May consider follow-up US in 12 months",
  "Typical Endometrioma", "Typical Paraovarian Cyst Simple cyst separate from the ovary Imaging: None Clinical: Gynecologist",
  "Fluid collection with ovary at margin or suspended within that conforms to adjacent pelvic organs",
  "Anechoic, fluid – filled tubular structure", "As needed for management of clinical issues");
const hemorrhagic = { us_finding: "typical_hemorrhagic_cyst" };
for (const [finding, status, size, timing, management] of [
  ["typical_hemorrhagic_cyst", "premenopausal", "5", "", /no routine imaging/i],
  ["typical_hemorrhagic_cyst", "premenopausal", "5.01", "", /2–3 months/],
  ["typical_hemorrhagic_cyst", "postmenopausal", "5", "early_lt5", /specialist ultrasound.*MRI/],
  ["typical_dermoid", "postmenopausal", "3", "", /may consider.*12 months/i],
  ["typical_dermoid", "premenopausal", "3.01", "", /if not surgically excised.*12 months/i],
  ["typical_endometrioma", "premenopausal", "9.99", "", /if not surgically excised.*12 months/i],
  ["typical_endometrioma", "postmenopausal", "9.99", "", /confirm.*2–3 months.*12 months/i],
]) {
  const result = assess("us", { us_finding: finding, us_menopausal: status, us_size: size, us_postmenopause_timing: timing,
    ...(finding === "typical_endometrioma" && { us_inner_wall: "smooth" }) }, 2);
  assert.match(result.Management, management);
}
for (const size of ["5", "10"]) {
  for (const timing of ["", "unknown", "late_ge5"]) {
    const result = compute({ modality: "us", study_complete: "yes", peritoneal: "none", ...hemorrhagic,
      us_size: size, us_menopausal: "postmenopausal", us_postmenopause_timing: timing });
    assert.match(result.Error, /recharacterize/i);
    assert.ok(!result["O-RADS Category"] && !result.Management);
  }
}
for (const status of ["premenopausal", "postmenopausal", ""]) {
  assess("us", { us_finding: "normal_ovary", us_menopausal: status }, 1);
  for (const us_finding of ["physiologic_follicle", "physiologic_corpus_luteum"]) {
    const fields = { us_finding, us_menopausal: status, us_size: "2.5",
      us_flow_location: us_finding === "physiologic_corpus_luteum" ? "circumferential_peripheral" : "none" };
    if (status === "premenopausal") assess("us", fields, 1);
    else {
      const result = compute({ modality: "us", study_complete: "yes", peritoneal: "none", ...fields });
      assert.ok(result.Error && !result["O-RADS Category"] && !result.Management);
    }
  }
}
// A diameter above the usual corpus-luteum range prompts characterization. It is
// not a diagnostic cutoff. The legacy choice could mean normal ovary or physiology.
pageContains(usLexicon, "Thick-walled cyst typically ≤ 3 cm", "No internal flow");
pageContains(usDoppler, "Circumferential flow on color or power Doppler", "May have peripheral flow in wall or surrounding ovarian tissue",
  "May have flow in walls or intervening septa", "Does not include flow in surrounding ovarian parenchyma");
function withholdUS(fields) {
  const report = compute({ modality: "us", study_complete: "yes", us_menopausal: "premenopausal", peritoneal: "none", ...fields });
  assert.ok(report.Error && !report.Management && !report["O-RADS Category"], JSON.stringify(fields));
}
const corpus = { us_finding: "physiologic_corpus_luteum", us_menopausal: "premenopausal", us_flow_location: "circumferential_peripheral" };
for (const flow of ["", "none", "wall_peripheral", "septa", "internal", "uncertain"]) {
  withholdUS({ ...corpus, us_size: "2.9", us_color_score: "2", us_flow_location: flow });
}
assess("us", { ...corpus, us_size: "2.9", us_color_score: "2" }, 1);
withholdUS({ ...corpus, us_size: "2.9", us_color_score: "1" });
assess("us", { ...corpus, us_size: "3" }, 1);
for (const size of ["", "3.01", "12"]) withholdUS({ ...corpus, us_size: size });
for (const finding of ["normal", "normal_or_premenopausal_physiologic", "normal_ovary"]) {
  for (const size of ["2", "12"]) withholdUS({ us_finding: finding, us_size: size });
  withholdUS({ us_finding: finding, us_color_score: "4" });
}
for (const observation of [{ us_inner_wall: "smooth" }, { us_inner_wall: "irregular" },
  { us_shadowing: "broad_diffuse" }, { us_solid_contour: "smooth" }, { us_flow_location: "circumferential_peripheral" }]) {
  withholdUS({ us_finding: "normal_ovary", ...observation });
}
assess("us", { us_finding: "normal_ovary", us_solid_component: "none", us_color_score: "1", us_flow_location: "none" }, 1);
for (const finding of ["typical_hemorrhagic_cyst", "typical_dermoid", "typical_endometrioma"]) {
  const lesion = { us_finding: finding, us_menopausal: "premenopausal", us_size: "8",
    ...(finding === "typical_endometrioma" && { us_inner_wall: "smooth" }) };
  assess("us", { ...lesion, us_color_score: "1", us_flow_location: "none" }, 2);
  for (const color of ["2", "3", "4"]) {
    for (const location of ["", "none", "internal", "uncertain"]) {
      withholdUS({ ...lesion, us_color_score: color, us_flow_location: location });
    }
    for (const location of ["wall_peripheral", "circumferential_peripheral"]) {
      assess("us", { ...lesion, us_color_score: color, us_flow_location: location }, 2);
    }
    const septal = { ...lesion, us_color_score: color, us_flow_location: "septa" };
    if (finding === "typical_hemorrhagic_cyst") withholdUS(septal);
    else assess("us", septal, 2);
  }
}
// The classic endometrioma row requires smooth inner walls and all septa.
pageContains(classicBenign, "smooth inner walls/septation(s)");
const endometrioma = { us_finding: "typical_endometrioma", us_size: "4", us_menopausal: "premenopausal",
  us_color_score: "4", us_flow_location: "septa" };
for (const wall of ["", "irregular", "uncertain"]) withholdUS({ ...endometrioma, us_inner_wall: wall });
assess("us", { ...endometrioma, us_inner_wall: "smooth" }, 2);
assess("us", { ...endometrioma, us_finding: "bilocular", us_solid_component: "none", us_inner_wall: "irregular" }, 4);

// An isolated color score can be inactive for a smooth bilocular cyst. An
// explicit flow observation that directly contradicts it still needs reconciliation.
const smoothBilocular = { us_finding: "bilocular", us_size: "8", us_menopausal: "premenopausal",
  us_inner_wall: "smooth", us_solid_component: "none" };
for (const score of ["2", "3", "4"]) {
  withholdUS({ ...smoothBilocular, us_color_score: score, us_flow_location: "none" });
  assess("us", { ...smoothBilocular, us_color_score: score }, 2);
  assess("us", { ...smoothBilocular, us_color_score: score, us_flow_location: "septa" }, 2);
}
for (const location of ["wall_peripheral", "septa", "internal", "uncertain"]) {
  withholdUS({ ...smoothBilocular, us_color_score: "1", us_flow_location: location });
}
// Late postmenopause precludes the typical hemorrhagic subtype. An ovarian
// lesion of this size with qualifying peritoneal disease still meets US 5.
for (const timing of ["late_ge5", "unknown"]) {
  const fields = { ...hemorrhagic, us_size: "10", us_menopausal: "postmenopausal", us_postmenopause_timing: timing };
  withholdUS(fields);
  const upgraded = assertUS5({ ...fields, peritoneal: usPositive });
  assert.match(Object.values(upgraded).join(" "), /recharacterize/i);
}
for (const location of ["internal", "uncertain", "wall_peripheral"]) {
  const opposed = { us_finding: "bilocular", us_solid_component: "solid", us_color_score: "1", us_flow_location: location };
  withholdUS(opposed);
  assert.match(assertUS5({ ...opposed, peritoneal: usPositive })["Doppler findings"], /flow/i);
}
for (const finding of ["unilocular", "bilocular"]) {
  withholdUS({ us_finding: finding, us_solid_component: "none", us_inner_wall: "smooth",
    us_size: "8", us_color_score: "4", us_flow_location: "internal" });
}
assess("us", { ...hemorrhagic, us_menopausal: "premenopausal", us_size: "10" }, 3);
// The old ovarian group established origin, but did not confirm the morphology
// of the inner walls and septa. Ten cm with qualifying peritoneum independently
// meets US 5. A historical group that included extraovarian lesions lacks that premise.
const oldOvarian = { us_finding: "classic_ovarian", us_menopausal: "premenopausal", us_size: "10", us_inner_wall: "irregular" };
withholdUS(oldOvarian);
assertUS5({ ...oldOvarian, peritoneal: usPositive });
withholdUS({ ...oldOvarian, us_finding: "classic_benign", peritoneal: usPositive });
for (const finding of ["simple_paraovarian", "peritoneal_inclusion", "hydrosalpinx"]) {
  const result = assess("us", { us_finding: finding, us_size: "10" }, 2);
  assert.match(result.Management, /no routine imaging follow-up.*gynecologist.*as clinically needed/i);
}
for (const finding of ["classic_extraovarian", "extraovarian_other"]) withholdUS({ us_finding: finding, us_size: "10" });
for (const location of ["septa", "internal"]) {
  withholdUS({ us_finding: "simple_paraovarian", us_size: "10", us_color_score: "3", us_flow_location: location });
}

// The US algorithm's caveat limits automatic upgrades to baseline US 3 or 4.
pageContains(usAlgorithm, "upgrades O-RADS 3 and 4 lesions to O-RADS 5",
  "consider other etiologies of ascites in O-RADS categories 1 and 2");
assertUS5({ us_finding: "typical_dermoid", us_size: "10", peritoneal: usPositive });
assertClarifyUS({ us_finding: "peritoneal_inclusion", us_size: "10", peritoneal: usPositive });
assertClarifyUS({ us_finding: "simple_ovarian_cyst", us_menopausal: "premenopausal", us_size: "8", peritoneal: "uncertain" });

// US page 1: smooth non-simple unilocular and smooth bilocular cysts without solid components share these rows.
pageContains(us, "Unilocular, smooth, non–simple cyst", "Bilocular, smooth cyst", ">3 cm but <10 cm Follow-up US in 6 months",
  "If not surgically excised, consider follow-up US within 6 months", "Clinical: Gynecologist",
  "Imaging: Per gyn-oncologist protocol Clinical: Gyn-oncologist");
for (const us_finding of ["unilocular", "bilocular"]) {
  for (const [cm, baseline] of [["9.99", 2], ["10.00", 3], ["10.01", 3]]) {
    const lesion = { us_finding, us_solid_component: "none", us_inner_wall: "smooth",
      us_menopausal: "premenopausal", us_size: cm };
    const result = assess("us", lesion, baseline);
    const positive = { ...lesion, peritoneal: usPositive };
    if (baseline === 2) {
      assert.equal(result.Management, "Follow-up ultrasound in 6 months");
      assertClarifyUS(positive);
    } else {
      assert.match(result.Management, /gynecologist.*if not surgically excised, consider follow-up ultrasound within 6 months/i);
      assertUS5(positive);
    }
  }
}

// An irregular bilocular cyst without solid components is US 4 for any color score.
// A solid component instead selects the CS 1–2 or CS 3–4 row.
pageContains(us, "Bilocular cyst without solid component(s) Irregular, any size, any CS",
  "Multilocular cyst, smooth, <10 cm, CS <4",
  "Bi- or multilocular cyst with solid component(s) Any size, CS 1–2",
  "Bi- or multilocular cyst with solid component(s), any size, CS 3–4");
const bilocular = { us_finding: "bilocular", us_size: "8" };
const eightCm = { ...bilocular, us_solid_component: "none", us_inner_wall: "smooth", us_color_score: "1" };
assert.equal(assess("us", eightCm, 2).Management, "Follow-up ultrasound in 6 months");
assess("us", { ...eightCm, us_finding: "multilocular_3_plus" }, 3);
const irregular = { ...bilocular, us_solid_component: "none", us_inner_wall: "irregular" };
assess("us", irregular, 4);
assertUS5({ ...irregular, peritoneal: usPositive });
pageContains(us, "Not due to other malignant or non-malignant etiologies");
pageContains(usAlgorithm, "not due to other malignant or non-malignant etiologies upgrades O-RADS 3 and 4");
const us4 = assess("us", irregular, 4);
const separateCause = assess("us", { ...irregular, peritoneal: "other_cause" }, 4);
assert.equal(separateCause.Management, us4.Management);
assert.equal(separateCause["Malignancy Risk"], us4["Malignancy Risk"]);
assert.match(separateCause.Management, /gynecologic oncology consultation/i);
assert.match(separateCause["Peritoneal findings"], /confirmed separate cause/i);
assertClarifyUS({ ...irregular, peritoneal: "uncertain" });
for (const cs of ["1", "2", "3", "4"]) {
  const solid = { ...bilocular, us_solid_component: "solid", us_color_score: cs };
  if (cs === "1" || cs === "2") assess("us", solid, 4);
  else assertUS5(solid);
}
const legacyLocules = compute({ modality: "us", study_complete: "yes", peritoneal: "none",
  us_finding: "multilocular", us_inner_wall: "smooth", us_solid_component: "none", us_color_score: "1", us_size: "8" });
assert.match(legacyLocules.Error, /confirm.*locules/i);
assert.ok(!Object.hasOwn(legacyLocules, "O-RADS Category"));

// US page 1, independent morphology criteria in the category 5 row.
pageContains(us, "5 High Risk [≥50%] Unilocular cyst, ≥4 pps", "Solid lesion, irregular, any size, any CS",
  "Clinical: Gyn-oncologist");
for (const morphology of [
  { us_finding: "unilocular", us_solid_component: "papillary_4_plus" },
  { us_finding: "solid_80_percent", us_solid_contour: "irregular" },
]) {
  const result = assertUS5({ ...morphology, peritoneal: "uncertain" });
  assert.match(result["Peritoneal findings"], /uncertain/i);
}

// The US 3–5 smooth-solid rows on page 1 depend on Doppler score and broad or diffuse shadowing.
pageContains(us, "solid lesion = ≥80% solid", "Shadowing: must be diffuse or broad to qualify",
  "Solid lesion, ± shadowing, smooth, any size, CS = 1", "Solid lesion, shadowing, smooth, any size, CS 2–3",
  "Solid lesion, non-shadowing Smooth, any size, CS 2–3", "Solid lesion, ± shadowing, smooth, any size, CS 4");
// Inner cyst wall and outer contour of a predominantly solid lesion describe
// different primary morphologies. A no-solid-component cyst cannot use both.
for (const us_finding of ["unilocular", "bilocular", "multilocular_3_plus"]) {
  for (const us_solid_contour of ["smooth", "irregular"]) {
    const crossed = compute({ modality: "us", study_complete: "yes", us_menopausal: "premenopausal",
      us_finding, us_size: "2.8", us_solid_component: "none", us_inner_wall: "smooth",
      us_solid_contour, us_color_score: "1", peritoneal: "none" });
    assert.ok(crossed.Error && !crossed["O-RADS Category"] && !crossed.Management, us_finding);
  }
}
// A cyst's solid component is not the outer contour of a primarily solid lesion.
// The two independent table rows must both warrant US 5 to export it with a discrepancy.
for (const finding of ["unilocular", "bilocular", "multilocular_3_plus"]) {
  const components = finding === "unilocular" ? ["nonpapillary", "papillary_1_3", "papillary_4_plus"] : ["solid"];
  for (const component of components) {
    for (const color of [1, 2, 3, 4]) {
      for (const contour of ["smooth", "irregular"]) {
        for (const peritoneal of ["none", "other_cause", "uncertain", usPositive]) {
          const description = { us_finding: finding, us_solid_component: component, us_color_score: String(color),
            us_solid_contour: contour, us_shadowing: "no", peritoneal };
          const cystHigh = finding === "unilocular" ? component === "papillary_4_plus" : color >= 3;
          const solidHigh = contour === "irregular" || color === 4;
          if (peritoneal === usPositive || (cystHigh && solidHigh)) {
            assert.match(assertUS5(description)["Lesion morphology"], /reconcil|conflict/i);
          } else {
            const report = compute({ modality: "us", study_complete: "yes", ...description });
            assert.ok(report.Error && !report["O-RADS Category"] && !report.Management, JSON.stringify(description));
          }
        }
      }
    }
  }
}
// The old solid-primary response did not capture the locule count of any competing
// cyst. Four papillae establish the unilocular row but the multilocular row still
// requires color score 3–4. Both interpretations and the solid row must support 5.
for (const color of [1, 2, 3, 4]) {
  for (const contour of ["smooth", "irregular"]) {
    const crossed = { us_finding: "solid_80_percent", us_solid_component: "papillary_4_plus",
      us_solid_contour: contour, us_color_score: String(color), us_shadowing: "no" };
    assert.match(assertUS5({ ...crossed, peritoneal: usPositive })["Lesion morphology"], /reconcil|conflict/i);
    if (color >= 3 && (contour === "irregular" || color === 4)) {
      assert.match(assertUS5(crossed)["Lesion morphology"], /reconcil|conflict/i);
    } else {
      const result = compute({ modality: "us", study_complete: "yes", peritoneal: "none", ...crossed });
      assert.ok(result.Error && !result.Management && !result["O-RADS Category"]);
    }
  }
}
for (const us_finding of ["simple_ovarian_cyst", "typical_endometrioma"]) {
  const descriptions = { us_finding, us_inner_wall: "irregular", us_solid_contour: "irregular",
    us_menopausal: "premenopausal", peritoneal: usPositive };
  assert.match(assertUS5({ ...descriptions, us_size: "10" })["Lesion morphology"], /reconcil|conflict/i);
  const below = compute({ modality: "us", study_complete: "yes", ...descriptions, us_size: "9.99" });
  assert.ok(below.Error && !below.Management && !below["O-RADS Category"]);
}
const smoothSolid = { us_finding: "solid_80_percent", us_solid_contour: "smooth" };
for (const shadow of ["", "no", "broad_diffuse"]) {
  assess("us", { ...smoothSolid, us_color_score: "1", us_shadowing: shadow }, 3);
  assertUS5({ ...smoothSolid, us_color_score: "4", us_shadowing: shadow });
}
for (const cs of ["2", "3"]) {
  assess("us", { ...smoothSolid, us_color_score: cs, us_shadowing: "broad_diffuse" }, 3);
  assess("us", { ...smoothSolid, us_color_score: cs, us_shadowing: "no" }, 4);
  const legacyShadow = compute({ modality: "us", study_complete: "yes", peritoneal: "none",
    ...smoothSolid, us_color_score: cs, us_shadowing: "yes" });
  assert.ok(legacyShadow.Error && !legacyShadow["O-RADS Category"]);
  assertUS5({ ...smoothSolid, us_color_score: cs, us_shadowing: "yes", peritoneal: usPositive });
}
pageContains(us, "Unilocular cyst, irregular, any size", "<4 pps or solid component(s) not considered a pp",
  "Smooth, ≥10 cm, CS <4", "Smooth, any size, CS 4");
for (const [component, score] of [["papillary_1_3", 4], ["nonpapillary", 4], ["papillary_4_plus", 5]]) {
  assess("us", { us_finding: "unilocular", us_solid_component: component }, score);
}
assess("us", { us_finding: "unilocular", us_solid_component: "none", us_inner_wall: "irregular" }, 3);
for (const [size, cs, score] of [["9.99", "3", 3], ["10", "3", 4], ["9.99", "4", 4]]) {
  assess("us", { us_finding: "multilocular_3_plus", us_solid_component: "none", us_inner_wall: "smooth",
    us_size: size, us_color_score: cs }, score);
}

// MRI page 1, normal and nonphysiologic unilocular findings without enhancing solid tissue.
pageContains(mri, "1 Normal Ovaries N/A", "Hemorrhagic cyst ≤3 cm in a premenopausal woman",
  "any type of fluid content ▪ No wall enhancement", "simple or endometriotic fluid content ▪ Smooth enhancing wall",
  "proteinaceous, hemorrhagic or mucinous fluid content*** ▪ Smooth enhancing wall");
for (const [finding, wall, fluid, score, ppv] of [
  ["unilocular_simple_no_solid", "none", undefined, 2, "<0.5%"],
  ["unilocular_simple_no_solid", "smooth", undefined, 2, "<0.5%"],
  ["unilocular_nonsimple_nonlipid", "none", undefined, 2, "<0.5%"],
  ["unilocular_nonsimple_nonlipid", "smooth", "endometriotic", 2, "<0.5%"],
  ["unilocular_nonsimple_nonlipid", "smooth", "proteinaceous_hemorrhagic_mucinous", 3, "~5%"],
]) {
  const result = assess("mri", { mri_finding: finding, mri_target: "confirmed", mri_nonphysiologic_wall: wall,
    mri_nonsimple_fluid: fluid, mri_solid_tissue: "none" }, score);
  assert.equal(result.PPV, ppv);
  assert.ok(!Object.hasOwn(result, "Management"));
}

// MRI page 1, category 5 and its PPV footnote. The table gives risk by
// category and supplies no management interval or referral for this score.
pageContains(mri, "5 High Risk ~90%", "High risk time intensity curve on DCE MRI",
  "Peritoneal, mesenteric or omental nodularity or irregular thickening with or without ascites",
  "PPV provided applies to the score category overall");
function assertNoNumericPPV(result) {
  assert.ok(!Object.hasOwn(result, "PPV") && !Object.hasOwn(result, "Category PPV"));
  assert.doesNotMatch(Object.values(result).join(" "), /[0-9]+(?:\.[0-9]+)?%/);
}
function assertMRI5(inputs, numericPPV = true) {
  const result = assess("mri", inputs, 5);
  if (numericPPV) {
    assert.equal(result["Category PPV"], "~90%");
    assert.match(result["PPV context"], /categor/i);
    assert.match(result["PPV context"], /borderline/i);
    assert.match(result["PPV context"], /invasive/i);
  } else {
    assertNoNumericPPV(result);
    assert.ok(result["PPV context"]);
  }
  assert.ok(!Object.hasOwn(result, "Management"), "MRI 5 assessment provides category risk only");
  return result;
}
const highCurve = { mri_dce_interval_s: "14.99", mri_tic: "shoulder_plateau",
  mri_myometrial_reference: "available", mri_tic_slope: "above" };
assertMRI5({ mri_finding: "nonlipid_solid_enhancing", ...highCurve, peritoneal: "uncertain" });
assertMRI5({ mri_finding: "nonlipid_solid_enhancing", peritoneal: mriPositive });

// The MRI algorithm requires peritoneal disease AND an adnexal lesion for this MRI 5 route.
// A physiologic observation is not a lesion. Confirmed peritoneal disease without a target
// must still be reported and must not receive an adnexal malignancy probability.
pageContains(mriAlgorithm, "Peritoneal disease and adnexal lesion", "Lesion: Non-physiologic finding",
  "No lesion Physiologic cyst");
pageContains(mri, "1 Normal Ovaries N/A No ovarian lesion");
function assertPeritonealWithoutTarget(inputs) {
  const result = compute({ modality: "mri", study_complete: "yes", peritoneal: mriPositive, ...inputs });
  assert.match(result.Error, /peritoneal disease is present/i);
  assert.match(result.Error, /nonphysiologic adnexal lesion/i);
  for (const key of ["O-RADS Category", "PPV", "Category PPV"]) assert.ok(!Object.hasOwn(result, key));
}
// A measured peritoneal observation survives an unresolved target, without
// converting uncertain or previously grouped anatomy into a score or PPV.
for (const finding of ["", "lipid", "unilocular_simple", "unrecognized"]) {
  for (const population of ["average_nonacute", "acute", "unknown", ""]) {
    const exam = { modality: "mri", study_complete: "yes", mri_finding: finding, mri_population: population };
    const report = compute({ ...exam, peritoneal: mriPositive });
    assert.match(report.Error, /peritoneal/i, JSON.stringify({ finding, report }));
    assert.match(report.Error, /nodul|thicken/i, JSON.stringify({ finding, report }));
    assert.ok(!report["O-RADS Category"] && !report.PPV && !report["Category PPV"]);
    const negative = compute({ ...exam, peritoneal: mriNegative });
    assert.doesNotMatch(negative.Error, /peritoneal disease is present/i);
  }
}
for (const complete of ["", "no"]) {
  const exam = compute({ modality: "mri", study_complete: complete, mri_finding: "", peritoneal: mriPositive });
  assert.match(Object.values(exam).join(" "), /nodul|thicken/i);
  if (complete === "no") assert.match(exam["O-RADS Category"], /^O-RADS MRI 0/);
  else assert.ok(!exam["O-RADS Category"]);
  assert.doesNotMatch([exam["Category PPV"], exam.PPV].join(" "), /\d+\s*%/);
}
for (const mri_finding of ["physiologic", "no_lesion"]) {
  const negative = assess("mri", { mri_finding, peritoneal: mriNegative }, 1);
  assert.equal(negative.PPV, "N/A");
  assertPeritonealWithoutTarget({ mri_finding });
  for (const peritoneal of ["uncertain", ""]) {
    const result = compute({ modality: "mri", study_complete: "yes", mri_finding, peritoneal });
    assert.match(result.Error, /peritoneal/i);
    for (const key of ["O-RADS Category", "PPV", "Category PPV"]) assert.ok(!Object.hasOwn(result, key));
  }
}
for (const mri_finding of ["unilocular_simple_no_solid", "unilocular_nonsimple_nonlipid"]) {
  const cyst = { mri_finding, mri_solid_tissue: "none" };
  for (const wall of ["", "uncertain", "none", "smooth"]) {
    const details = { ...cyst, mri_nonphysiologic_wall: wall };
    assertMRI5({ ...details, mri_target: "confirmed", peritoneal: mriPositive });
    for (const target of ["", "uncertain"]) {
      assertPeritonealWithoutTarget({ ...details, mri_target: target });
    }
  }
}

// A confirmed lesion and qualifying peritoneal disease are sufficient for MRI 5.
// Vary lower-category descriptors independently, including a dilated tube with a mural nodule.
for (const [finding, descriptor, patterns] of [
  ["paraovarian", "mri_extraovarian_pattern", ["", "other", "tubal_simple_thin", "tubal_simple_thick", "tubal_nonsimple_thin", "paraovarian_thin_smooth"]],
  ["multilocular_nonlipid", "mri_multilocular_pattern", ["", "other", "nonlipid_smooth_enhancing"]],
  ["macroscopic_lipid", "mri_lipid_solid", ["", "other", "none_or_minimal_rokitansky", "present"]],
]) {
  for (const pattern of patterns) {
    const inputs = { mri_finding: finding, [descriptor]: pattern, peritoneal: mriPositive };
    if (finding === "paraovarian") {
      for (const target of ["", "uncertain"]) {
        assertPeritonealWithoutTarget({ ...inputs, mri_target: target });
      }
      inputs.mri_target = "confirmed";
    }
    assertMRI5(inputs);
  }
}

// Knowing that a lesion exists is insufficient to select a lower score when
// its wall or tubal morphology is indeterminate and peritoneal disease is absent.
for (const inputs of [
  { mri_finding: "unilocular_simple_no_solid", mri_nonphysiologic_wall: "uncertain" },
  { mri_finding: "unilocular_nonsimple_nonlipid", mri_solid_tissue: "none", mri_nonphysiologic_wall: "uncertain" },
  { mri_finding: "paraovarian", mri_extraovarian_pattern: "other" },
]) {
  const result = compute({ modality: "mri", study_complete: "yes", peritoneal: mriNegative, mri_target: "confirmed", ...inputs });
  assert.ok(result.Error);
  for (const key of ["O-RADS Category", "PPV", "Category PPV"]) assert.ok(!Object.hasOwn(result, key));
}

// Dark enhancing tissue has its own MRI 2 row. A measurement explicitly made
// on a non-dark tissue pathway must be reconciled before reporting that row.
pageContains(mri, "2 Almost Certainly Benign <0.5%", "Homogeneously hypointense on T2 and DWI",
  "5 High Risk ~90%^ Lesion with solid tissue (excluding T2 dark/DWI dark)");
for (const mri_finding of ["unilocular_nonsimple_nonlipid", "multilocular_nonlipid"]) {
  const lesion = { mri_finding, mri_target: "confirmed", ...highCurve };
  assertMRI5({ ...lesion, mri_solid_tissue: "enhancing_non_dark", peritoneal: "uncertain" });
  const dark = { mri_finding, mri_target: "confirmed", mri_solid_tissue: "dark_t2_dwi" };
  assert.equal(assess("mri", dark, 2).PPV, "<0.5%");
  assertWithholdMRI({ ...dark, ...highCurve });
  assertMRI5({ ...dark, ...highCurve, peritoneal: mriPositive }, false);
  assertMRI5({ ...dark, peritoneal: mriPositive });
  const legacy = compute({ ...lesion, modality: "mri", study_complete: "yes", peritoneal: mriNegative, mri_solid_tissue: "present" });
  assert.ok(legacy.Error && !Object.hasOwn(legacy, "O-RADS Category"), "Legacy presence alone must not establish TIC eligibility");
}
// A current measurement was made on the selected enhancing-tissue pathway.
const noSolidCyst = { mri_finding: "unilocular_simple_no_solid", mri_target: "confirmed", mri_nonphysiologic_wall: "smooth" };
for (const observation of [
  highCurve,
  { mri_protocol: "acr_non_dce", mri_nondce_delay_s: "35", mri_nondce_reference: "adequate_on_timed_phase",
    mri_nondce_comparison: "above" },
]) {
  assertWithholdMRI({ mri_finding: "no_lesion", ...observation });
  assertWithholdMRI({ ...noSolidCyst, ...observation });
  assertWithholdMRI({ mri_finding: "no_lesion", ...observation, peritoneal: mriPositive });
  const independent = assertMRI5({ ...noSolidCyst, ...observation, peritoneal: mriPositive }, false);
  assert.match([independent["Lesion morphology"], independent["Enhancement findings"]].join(" "), /reconcil|reconfirm/i);
}
// The US algorithm asks for consideration of other etiologies even with a US 1 ovary.
for (const finding of [
  { us_finding: "normal_ovary" },
  { us_finding: "simple_ovarian_cyst", us_menopausal: "premenopausal", us_size: "3" },
]) {
  assess("us", finding, 1);
  for (const peritoneal of [usPositive, "uncertain"]) {
    assertClarifyUS({ ...finding, peritoneal });
    const result = compute({ modality: "us", study_complete: "yes", ...finding, peritoneal });
    assert.match(result.Error, /other causes/i);
    assert.ok(!Object.hasOwn(result, "Management"));
  }
}

// The MRI table separates a nonlipid multilocular cyst from a fatty lesion or dilated tube.
pageContains(mri, "Any type of fluid, no lipid content", "Smooth septae and wall with enhancement",
  "Large volume enhancing solid tissue", "Minimal enhancement of Rokitansky nodules",
  "Thin, smooth wall/endosalpingeal folds with enhancement",
  "Simple fluid: Thick, smooth wall/ folds", "Non-simple fluid: Thin wall /folds");
for (const [inputs, score] of [
  [{ mri_finding: "multilocular_nonlipid", mri_solid_tissue: "none", mri_multilocular_pattern: "nonlipid_smooth_enhancing" }, 3],
  [{ mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky" }, 2],
  [{ mri_finding: "macroscopic_lipid", mri_lipid_solid: "present" }, 4],
  [{ mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "paraovarian_thin_smooth" }, 2],
  [{ mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "tubal_simple_thin" }, 2],
  [{ mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "tubal_nonsimple_thin" }, 3],
  [{ mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "tubal_simple_thick" }, 3],
]) {
  const result = assess("mri", inputs, score);
  assert.ok(!Object.hasOwn(result, "Management"));
  const blank = compute({ ...inputs, modality: "mri", study_complete: "yes", peritoneal: "" });
  assert.match(blank.Error, /peritoneal/i);
}
for (const descriptor of ["", "other"]) {
  const result = compute({ modality: "mri", study_complete: "yes", mri_finding: "multilocular_nonlipid",
    mri_solid_tissue: "none", mri_multilocular_pattern: descriptor, peritoneal: mriNegative });
  assert.ok(result.Error && !Object.hasOwn(result, "O-RADS Category"));
}
// The assessment table distinguishes required wall enhancement from rows where
// enhancement is optional or unspecified. Compare the literal observations before
// reporting morphology or applying the validation cohort's category PPV.
pageContains(mri, "Thin, smooth wall +/- enhancement", "No enhancing solid tissue");
const wallDependent = [
  [{ mri_finding: "multilocular_nonlipid", mri_solid_tissue: "none", mri_multilocular_pattern: "nonlipid_smooth_enhancing" }, 3],
  [{ mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "tubal_simple_thin" }, 2],
];
for (const [lesion, score] of wallDependent) {
  const result = assess("mri", lesion, score);
  assert.equal(result.PPV, score === 3 ? "~5%" : "<0.5%");
  for (const absentWall of [{ mri_nonphysiologic_wall: "none" }, { mri_wall_enhancement: "none" }]) {
    const conflict = { ...lesion, ...absentWall };
    assertWithholdMRI(conflict);
    const positive = assess("mri", { ...conflict, peritoneal: mriPositive }, 5);
    assert.match(positive["Lesion morphology"], /reconcil|conflict/i);
    assertNoNumericPPV(positive);
  }
}
for (const wall of ["none", "smooth"]) {
  assess("mri", { mri_finding: "unilocular_simple_no_solid", mri_target: "confirmed",
    mri_nonphysiologic_wall: wall, mri_wall_enhancement: wall, peritoneal: mriNegative }, 2);
}
// The historical wall field can still agree with a tube or a paraovarian
// cyst. The simple-fluid, thin-walled tubal row requires wall/fold enhancement.
for (const [pattern, score] of [["paraovarian_thin_smooth", 2], ["tubal_simple_thin", 2],
  ["tubal_simple_thick", 3], ["tubal_nonsimple_thin", 3]]) {
  const compatible = pattern === "tubal_simple_thin" ? ["smooth"] : ["none", "smooth"];
  for (const wall of compatible) {
    assess("mri", { mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: pattern,
      mri_wall_enhancement: wall }, score);
  }
}
// MRI governing concepts page 1 restricts scoring to the nonacute setting.
pageContains(mriGoverning, "assumes an average risk patient with no acute symptoms");
for (const peritoneal of [mriNegative, mriPositive, "uncertain", "present"]) {
  const acute = compute({ modality: "mri", study_complete: "yes", mri_finding: "paraovarian",
    mri_target: "acute", mri_extraovarian_pattern: "tubal_simple_thin", peritoneal });
  assert.match(acute.Error, /acute symptoms/i);
  for (const key of ["O-RADS Category", "PPV", "Category PPV"]) assert.ok(!Object.hasOwn(acute, key));
}

pageContains(mriAlgorithm, "Low risk (no shoulder)", "intermediate risk (shoulder", "high risk (shoulder",
  "slope of enhancement > myometrium", "Solid tissue: Enhances on post-contrast images",
  "Not solid tissue: Enhancing smooth septation(s), non-enhancing debris");
pageContains(mri, "Low risk time intensity curve on DCE MRI", "Intermediate risk time intensity curve on DCE MRI",
  "time resolution of 15 seconds or less", "Solid tissue is defined as a lesion component that enhances");

const field = (id) => ORADS.fields.find((item) => item.id === id);
const option = (id, value) => field(id).opts.find((item) => item.value === value);
// In an eligible nonacute tube the MRI 3 simple-fluid row specifies thick and
// smooth walls/folds and excludes enhancing solid tissue. MRI 2 has a different wall criterion.
const thickTube = option("mri_extraovarian_pattern", "tubal_simple_thick");
assert.match(thickTube.label, /simple fluid.*thick smooth wall or folds/i);
assert.doesNotMatch(thickTube.label, /enhanc/i);
assert.match(option("mri_extraovarian_pattern", "tubal_simple_thin").label, /enhanc/i);
const tube = { mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: thickTube.value };
assert.match(assess("mri", tube, 3).Lesion, /no enhancing solid tissue/i);
assertWithholdMRI({ ...tube, mri_extraovarian_pattern: "other" });
pageContains(mriLexicon, "no well-defined shoulder and no plateau",
  "initial slope less than or equal to the myometrium", "moderate increase in signal intensity with a plateau",
  "initial slope greater than the myometrium", "marked increase in signal intensity with a plateau");
pageContains(mriTechnique, "For patients without a uterus",
  "low-risk TICs do not have a plateau", "Intermediate and high-risk curves cannot be differentiated from one another in patients without a uterus");
const lowLabel = option("mri_tic", "gradual_no_shoulder").label;
assert.match(lowLabel, /(?:gradual|steady)/i);
assert.match(lowLabel, /(?:without|no) (?:a )?shoulder/i);
assert.doesNotMatch(lowLabel, /myometrium/i);
assert.match(option("mri_tic", "shoulder_plateau").label, /shoulder.*plateau/i);
assert.match(option("mri_finding", "nonlipid_enhancing_dark_t2_dwi").label, /enhancing solid tissue/i);
assert.match(option("mri_finding", "nonlipid_enhancing_dark_t2_dwi").label, /dark.*T2.*DWI/i);
assert.match([field("mri_dce_interval_s").label, field("mri_dce_interval_s").helpText].join(" "), /15/);

function assertWithholdMRI(inputs) {
  const result = compute({ modality: "mri", study_complete: "yes", peritoneal: mriNegative, ...inputs });
  assert.ok(result.Error, JSON.stringify(inputs));
  for (const key of ["O-RADS Category", "PPV", "Category PPV"]) assert.ok(!Object.hasOwn(result, key));
}
pageContains(mriCurveDefinition, "slower than the myometrium, without a well-defined shoulder and no plateau");
const ticLesions = [
  { mri_finding: "nonlipid_solid_enhancing" },
  { mri_finding: "unilocular_nonsimple_nonlipid", mri_target: "confirmed", mri_solid_tissue: "enhancing_non_dark" },
  { mri_finding: "multilocular_nonlipid", mri_solid_tissue: "enhancing_non_dark" },
];
for (const lesion of ticLesions) {
  for (const interval of ["14.99", "15"]) {
    const scan = { ...lesion, mri_dce_interval_s: interval };
    const gradual = { ...scan, mri_tic: "gradual_no_shoulder" };
    assess("mri", { ...gradual, mri_myometrial_reference: "available", mri_tic_slope: "below" }, 3);
    assertNoNumericPPV(assess("mri", { ...gradual, mri_myometrial_reference: "uterus_absent" }, 3));
    for (const slope of ["", "indeterminate", "equal", "above"]) {
      assertWithholdMRI({ ...gradual, mri_myometrial_reference: "available", mri_tic_slope: slope });
    }
    for (const reference of ["", "unavailable", "inadequate", "unknown"]) {
      assertWithholdMRI({ ...gradual, mri_myometrial_reference: reference });
    }
    for (const slope of ["below", "equal", "above"]) {
      assertWithholdMRI({ ...gradual, mri_myometrial_reference: "uterus_absent", mri_tic_slope: slope });
    }
    for (const [slope, score] of [["below", 4], ["equal", 4], ["above", 5]]) {
      const inputs = { ...scan, mri_tic: "shoulder_plateau", mri_tic_slope: slope };
      assess("mri", { ...inputs, mri_myometrial_reference: "available" }, score);
      assertWithholdMRI({ ...inputs, mri_myometrial_reference: "unavailable" });
      assertWithholdMRI({ ...inputs, mri_myometrial_reference: "" });
    }
  }
  for (const interval of ["", "0", "-1", "15.01", "unknown"]) {
    const inputs = { ...lesion, ...highCurve, mri_dce_interval_s: interval };
    assertWithholdMRI(inputs);
    assertMRI5({ ...inputs, peritoneal: mriPositive }, false);
  }
  assertWithholdMRI({ ...lesion, ...highCurve, mri_tic_slope: "indeterminate" });
  assertWithholdMRI({ ...lesion, ...highCurve, mri_tic: "high" });
  const high = assess("mri", { ...lesion, ...highCurve, peritoneal: "" }, 5);
  assert.match(high["Peritoneal findings"], /unassessed/i);
  assertWithholdMRI({ ...lesion, ...highCurve, mri_tic_slope: "equal", peritoneal: "" });
}
// Committee guide, Figure 2, and the lexicon: an observed ordered comparison
// requires a reference. An explicitly equal or faster slope contradicts a low curve.
for (const lesion of ticLesions) {
  for (const facts of [
    { mri_tic: "gradual_no_shoulder", mri_myometrial_reference: "available", mri_tic_slope: "equal" },
    { mri_tic: "gradual_no_shoulder", mri_myometrial_reference: "available", mri_tic_slope: "above" },
    { mri_tic: "shoulder_plateau", mri_myometrial_reference: "unavailable", mri_tic_slope: "below" },
  ]) {
    const crossed = { ...lesion, ...facts };
    assertWithholdMRI(crossed);
    assertMRI5({ ...crossed, peritoneal: mriPositive }, false);
  }
  assess("mri", { ...lesion, mri_tic: "gradual_no_shoulder", mri_myometrial_reference: "uterus_absent" }, 3);
}
// The historic shortcut never affirmed enhancement. A nonenhancing blood clot is
// assessed under the cyst's wall and fluid criteria, even when it appears dark.
assertWithholdMRI({ mri_finding: "nonlipid_dark_t2_dwi" });
assess("mri", { mri_finding: "nonlipid_enhancing_dark_t2_dwi" }, 2);
const clot = { mri_finding: "unilocular_nonsimple_nonlipid", mri_target: "confirmed",
  mri_solid_tissue: "none", mri_nonphysiologic_wall: "smooth", mri_nonsimple_fluid: "proteinaceous_hemorrhagic_mucinous" };
assert.equal(assess("mri", clot, 3).PPV, "~5%");
assertWithholdMRI({ ...clot, ...highCurve });
assertMRI5({ ...clot, ...highCurve, peritoneal: mriPositive }, false);
// Population (governing concepts item 1), reference technique (item 6), and the
// assessment table's category-level PPV footnote apply independently of morphology.
pageContains(mriGoverning, "DCE time resolution should be of 15 seconds or less", "Minimal temporal resolution < 15 seconds",
  "the MRI protocol should contain the minimum technical requirements",
  "differences in diagnostic performance of the O-RADS MRI risk score", "after the end of the contrast injection");
pageContains(mri, "Decreased accuracy of O-RADS MRI score when DCE is not utilized",
  "include both borderline tumors and invasive cancers", "enhancing ≤ myometrium", "enhancing > myometrium");
const qualifyingMRI = { mri_finding: "multilocular_nonlipid", peritoneal: mriPositive };
const priorUS = field("mri_prior_us");
const cohortText = [priorUS.label, priorUS.helpText, ...priorUS.opts.map(({ label }) => label)].join(" ");
for (const fact of [/indeterminate/i, /18/, /pregnan/i, /contraindication/i]) assert.match(cohortText, fact);
for (const [lesion, score, ppv] of [
  [{ mri_finding: "nonlipid_enhancing_dark_t2_dwi" }, 2, "<0.5%"],
  [{ mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky" }, 2, "<0.5%"],
  [{ mri_finding: "nonlipid_solid_enhancing", mri_tic: "gradual_no_shoulder", mri_myometrial_reference: "available", mri_tic_slope: "below" }, 3, "~5%"],
  [{ mri_finding: "nonlipid_solid_enhancing", ...highCurve, mri_tic_slope: "equal" }, 4, "~50%"],
  [qualifyingMRI, 5, "~90%"],
]) {
  for (const prior of ["indeterminate", "first_mri", "characterized", "outside_cohort", "unknown", ""]) {
    for (const seconds of ["14.99", "15", "15.01"]) {
      const scan = { ...lesion, mri_prior_us: prior, mri_dce_interval_s: seconds };
      if (seconds === "15.01" && lesion.mri_tic) {
        assertWithholdMRI(scan);
        continue;
      }
      const result = assess("mri", scan, score);
      if (prior === "indeterminate" && seconds === "14.99") assert.equal(result.PPV ?? result["Category PPV"], ppv);
      else assertNoNumericPPV(result);
    }
  }
}
for (const population of ["", "unknown", "acute", "increased_risk"]) {
  const outOfScope = compute({ modality: "mri", study_complete: "yes", ...qualifyingMRI, mri_population: population });
  assert.ok(!outOfScope["O-RADS Category"]);
  assertNoNumericPPV(outOfScope);
  assert.match(Object.values(outOfScope).join(" "), /peritoneal/i);
}
assertWithholdMRI({ ...qualifyingMRI, mri_target: "acute" });
assertWithholdMRI({ ...qualifyingMRI, mri_extraovarian_pattern: "acute_symptoms" });
for (const protocol of ["", "unknown", "dce_other", "acr_non_dce"]) {
  assertMRI5({ ...qualifyingMRI, mri_protocol: protocol, mri_nondce_delay_s: "35" }, false);
  const low = assess("mri", { mri_finding: "nonlipid_enhancing_dark_t2_dwi", mri_protocol: protocol }, 2);
  assertNoNumericPPV(low);
}
for (const interval of ["", "20"]) {
  assertMRI5({ ...qualifyingMRI, mri_protocol: "acr_dce", mri_dce_interval_s: interval }, false);
}
// These observations cannot describe one patient. Check representative
// morphology-based MRI grades and the independent peritoneal MRI 5 route; a lesion
// scored without a time-intensity curve must not bypass this discrepancy.
for (const lesion of [
  { mri_finding: "nonlipid_enhancing_dark_t2_dwi" },
  { mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky" },
  { mri_finding: "unilocular_simple_no_solid", mri_target: "confirmed" },
  { mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "paraovarian_thin_smooth" },
  { mri_finding: "multilocular_nonlipid", mri_solid_tissue: "none", mri_multilocular_pattern: "nonlipid_smooth_enhancing" },
]) {
  for (const observation of [{ mri_nondce_reference: "adequate_on_timed_phase" }, { mri_nondce_comparison: "above" },
    { mri_tic_slope: "below" }, { mri_tic: "intermediate" }, { mri_tic: "high" }]) {
    const inputs = { ...lesion, mri_myometrial_reference: "uterus_absent", ...observation };
    assertWithholdMRI(inputs);
    const independent = assertMRI5({ ...inputs, peritoneal: mriPositive }, false);
    assert.match(independent["Enhancement findings"] ?? "", /reconcil|reference|uterus/i);
  }
}
for (const lesion of ticLesions) {
  const protocol = { ...lesion, mri_protocol: "acr_non_dce", mri_dce_interval_s: "", mri_nondce_comparison: "above" };
  for (const delay of ["30", "35", "40"]) {
    for (const [comparison, score] of [["below", 4], ["equal", 4], ["above", 5]]) {
      const timed = { ...protocol, mri_nondce_delay_s: delay, mri_nondce_comparison: comparison };
      assertWithholdMRI(timed);
      const independent = assertMRI5({ ...timed, peritoneal: mriPositive }, false);
      assert.match(independent["Enhancement findings"] ?? "", /reference|myometri/i);
      const confirmed = { ...timed, mri_nondce_reference: "adequate_on_timed_phase" };
      assertNoNumericPPV(assess("mri", confirmed, score));
      assertNoNumericPPV(assess("mri", { ...confirmed, mri_myometrial_reference: "dce_unavailable" }, score));
      const ambiguousReference = { ...timed, mri_myometrial_reference: "unavailable" };
      assertWithholdMRI(ambiguousReference);
      const upgraded = assertMRI5({ ...ambiguousReference, peritoneal: mriPositive }, false);
      assert.match(upgraded["Enhancement findings"] ?? "", /reference|myometri/i);
      assertNoNumericPPV(assess("mri", { ...ambiguousReference, mri_nondce_reference: "adequate_on_timed_phase" }, score));
      assertWithholdMRI({ ...timed, mri_nondce_reference: "inadequate_or_uncertain" });
      const noUterus = { ...timed, mri_myometrial_reference: "uterus_absent" };
      assertWithholdMRI(noUterus);
      assertMRI5({ ...noUterus, peritoneal: mriPositive }, false);
    }
  }
  for (const delay of ["", "29.99", "40.01"]) assertWithholdMRI({ ...protocol, mri_nondce_delay_s: delay });
  assertWithholdMRI({ ...protocol, mri_nondce_delay_s: "35", mri_nondce_comparison: "indeterminate" });
  assertWithholdMRI({ ...protocol, mri_nondce_delay_s: "35", mri_protocol: "acr_dce", mri_dce_interval_s: "20" });
}

// An explicit current observation of enhancing tissue cannot coexist with a
// no-solid-tissue row. A curve without qualifying tissue alone is insufficient.
pageContains(mri, "Smooth enhancing wall ▪ No enhancing solid tissue", "No ovarian lesion");
for (const mri_finding of ["no_lesion", "physiologic"]) {
  for (const conflict of [{ mri_target: "confirmed" }, { mri_solid_tissue: "enhancing_non_dark" }]) {
    for (const peritoneal of [mriNegative, mriPositive]) {
      assertWithholdMRI({ mri_finding, ...conflict, peritoneal });
    }
  }
}
for (const finding of [
  { mri_finding: "unilocular_simple_no_solid", mri_nonphysiologic_wall: "smooth" },
  { mri_finding: "paraovarian", mri_extraovarian_pattern: "tubal_simple_thin" },
]) {
  const conflict = { ...finding, ...highCurve, mri_target: "confirmed", mri_solid_tissue: "enhancing_non_dark" };
  assertWithholdMRI(conflict);
  assertMRI5({ ...conflict, peritoneal: mriPositive }, false);
}
// Governing concept 3 requires separate characterization of different lesions.
// Both multilocular-pattern answers were recorded after selecting no enhancing
// tissue. An answer of "other" leaves the wall/septa uncertain; it does not
// remove that documented prerequisite. These saved answers cannot attest to
// the enhancing tissue for a TIC score on the same single-lesion record.
pageContains(mriGoverning, "each lesion should be separately characterized");
const multilocularRow = { mri_finding: "multilocular_nonlipid", mri_solid_tissue: "none",
  mri_multilocular_pattern: "nonlipid_smooth_enhancing" };
const tubalRow = { mri_finding: "paraovarian", mri_target: "confirmed", mri_extraovarian_pattern: "tubal_simple_thin" };
assert.equal(assess("mri", multilocularRow, 3).PPV, "~5%");
assert.equal(assess("mri", tubalRow, 2).PPV, "<0.5%");
for (const pattern of ["nonlipid_smooth_enhancing", "other"]) {
  const saved = { mri_multilocular_pattern: pattern };
  const crossed = [
    { ...tubalRow, ...saved },
    { ...multilocularRow, ...saved, mri_extraovarian_pattern: "tubal_simple_thin" },
  ];
  for (const mri_finding of ["unilocular_nonsimple_nonlipid", "multilocular_nonlipid", "nonlipid_solid_enhancing"]) {
    for (const tissue of [{ mri_solid_tissue: "dark_t2_dwi" },
      { mri_solid_tissue: "enhancing_non_dark", ...highCurve },
      { mri_solid_tissue: "enhancing_non_dark", ...highCurve, mri_tic_slope: "equal" }]) {
      crossed.push({ mri_finding, mri_target: "confirmed", ...saved, ...tissue });
    }
  }
  for (const lesion of crossed) {
    assertWithholdMRI({ ...lesion, peritoneal: mriNegative });
    const report = assertMRI5({ ...lesion, peritoneal: mriPositive }, false);
    assert.match(report["Lesion morphology"], /reconcil|reconfirm/i);
  }
}

// These modern options could be selected only in a known nonlipid cyst. The
// older generic observation of enhancing tissue alone also fits a fatty lesion.
const historicalWall = { mri_finding: "multilocular_nonlipid", mri_solid_tissue: "enhancing_non_dark",
  mri_wall_enhancement: "smooth", ...highCurve };
const loculesOnly = assertMRI5({ ...historicalWall, peritoneal: mriNegative }, false);
assert.match(loculesOnly["Lesion morphology"], /locul|reconcil/i);
const largeFatty = { mri_finding: "macroscopic_lipid", mri_lipid_solid: "present" };
assess("mri", { ...largeFatty, mri_solid_tissue: "present" }, 4);
for (const lesion of [
  { ...largeFatty, mri_solid_tissue: "enhancing_non_dark" },
  { mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky", mri_nonsimple_fluid: "endometriotic" },
  { ...multilocularRow, mri_nonphysiologic_wall: "smooth" },
  { mri_finding: "unilocular_nonsimple_nonlipid", mri_target: "confirmed", mri_solid_tissue: "none",
    mri_nonphysiologic_wall: "none", mri_nonsimple_fluid: "proteinaceous_hemorrhagic_mucinous" },
]) {
  assertWithholdMRI({ ...lesion, peritoneal: mriNegative });
  assertMRI5({ ...lesion, peritoneal: mriPositive }, false);
}

pageContains(us, "Unilocular cyst, ≥4 pps", "solid component = protrudes ≥3 mm");
pageContains(usLexicon, "Simple cyst (unilocular, anechoic, smooth)", "crenulated inner walls");
for (const finding of ["simple_ovarian_cyst", "physiologic_follicle", "physiologic_corpus_luteum", "simple_paraovarian", "typical_endometrioma"]) {
  for (const wall of ["irregular", "other", "unrecognized"]) {
    withholdUS({ us_finding: finding, us_menopausal: "premenopausal", us_size: "2.9", us_inner_wall: wall,
      ...(finding === "physiologic_corpus_luteum" && { us_flow_location: "circumferential_peripheral" }) });
  }
}
withholdUS({ us_finding: "simple_ovarian_cyst", us_size: "8", us_inner_wall: "other" });
// An explicit unknown descriptor is not an observation that there is no
// component. This applies to historic records even for otherwise classic forms.
for (const finding of ["normal_ovary", "physiologic_follicle", "physiologic_corpus_luteum", "simple_ovarian_cyst",
  "typical_hemorrhagic_cyst", "typical_dermoid", "typical_endometrioma", "simple_paraovarian", "peritoneal_inclusion", "hydrosalpinx"]) {
  const target = { us_finding: finding, us_menopausal: "premenopausal",
    ...(finding !== "normal_ovary" && { us_size: "2.9" }),
    ...(finding === "physiologic_corpus_luteum" && { us_flow_location: "circumferential_peripheral" }),
    ...(finding === "typical_endometrioma" && { us_inner_wall: "smooth" }) };
  for (const observation of [{ us_inner_wall: "other" }, { us_inner_wall: "unknown" },
    { us_solid_component: "other" }, { us_solid_component: "unknown" }]) {
    withholdUS({ ...target, ...observation });
  }
}

// This saved answer records focal thickening <3 mm rather than physiologic wall crenulation.
withholdUS({ ...corpus, us_size: "2", us_inner_wall: "irregular" });
assess("us", { ...corpus, us_size: "2", us_inner_wall: "smooth" }, 1);
for (const us_finding of ["simple_ovarian_cyst", "physiologic_follicle", "typical_hemorrhagic_cyst", "typical_endometrioma"]) {
  const result = compute({ modality: "us", study_complete: "yes", peritoneal: "none", us_finding,
    us_menopausal: "premenopausal", us_size: "2", us_solid_component: "papillary_4_plus" });
  assert.ok(result.Error && !result["O-RADS Category"] && !result.Management, us_finding);
}

// The production form's shared positive meant ascites and/or nodularity. It cannot
// establish either new observation. An independently established category 5 still stands.
for (const finding of ["normal", "normal_or_premenopausal_physiologic"]) {
  for (const menopause of ["", "premenopausal", "postmenopausal"]) {
    for (const peritoneal of ["none", "other_cause", "uncertain", usPositive]) {
      withholdUS({ us_finding: finding, us_menopausal: menopause, peritoneal });
    }
  }
}
const savedUS = compute({ modality: "us", study_complete: "yes", us_finding: "simple_cyst",
  us_size: "10", us_menopausal: "premenopausal", peritoneal: "present" });
assert.ok(savedUS.Error && !savedUS["O-RADS Category"] && !savedUS.Management);
assertWithholdMRI({ mri_finding: "lipid", mri_lipid_solid: "none", peritoneal: "present" });
// The former "none" option was available only inside the dermoid pathway. It
// described the enhancing nodule, not the absence of macroscopic lipid.
const nonlipidTissue = { mri_finding: "nonlipid_solid_enhancing", ...highCurve };
for (const peritoneal of [mriNegative, mriPositive]) {
  assertMRI5({ ...nonlipidTissue, peritoneal });
  for (const mri_lipid_solid of ["none", "none_or_minimal_rokitansky", "present", "other"]) {
    const retained = { ...nonlipidTissue, mri_lipid_solid, peritoneal };
    if (peritoneal === mriPositive) {
      const result = assertMRI5(retained, false);
      assert.match(result["Lesion morphology"], /reconcil|reconfirm/i);
    } else {
      assertWithholdMRI(retained);
    }
  }
}
// The current wall question explicitly excludes enhancing tissue. The retired
// wall field reported enhancement alone and can coexist with a tissue-based grade.
for (const wall of ["none", "smooth", "uncertain"]) {
  const crossed = { ...nonlipidTissue, mri_nonphysiologic_wall: wall };
  assertWithholdMRI({ ...crossed, peritoneal: mriNegative });
  assertMRI5({ ...crossed, peritoneal: mriPositive }, false);
}
for (const wall of ["none", "smooth"]) {
  assertMRI5({ ...nonlipidTissue, mri_wall_enhancement: wall, peritoneal: mriNegative });
}
// A smooth-walled unilocular fluid description can represent a different risk
// row from the multilocular one. Neither description settles the recorded discrepancy.
for (const fluid of ["endometriotic", "proteinaceous_hemorrhagic_mucinous", "uncertain"]) {
  const crossed = { mri_finding: "multilocular_nonlipid", mri_solid_tissue: "none", mri_target: "confirmed",
    mri_multilocular_pattern: "nonlipid_smooth_enhancing", mri_nonsimple_fluid: fluid };
  assertWithholdMRI({ ...crossed, peritoneal: mriNegative });
  assertMRI5({ ...crossed, peritoneal: mriPositive }, false);
}
// Indeterminate wall/septa or extraovarian pattern does not resolve its
// originating pathway. It cannot be silently reinterpreted as a simple cyst.
for (const field of ["mri_multilocular_pattern", "mri_extraovarian_pattern"]) {
  const cyst = { mri_finding: "unilocular_simple_no_solid", mri_nonphysiologic_wall: "smooth",
    mri_target: "confirmed", [field]: "other" };
  assertWithholdMRI({ ...cyst, peritoneal: mriNegative });
  assertMRI5({ ...cyst, peritoneal: mriPositive }, false);
  for (const mri_finding of ["no_lesion", "physiologic"]) {
    for (const peritoneal of [mriNegative, mriPositive]) assertWithholdMRI({ mri_finding, [field]: "other", peritoneal });
  }
}
const tenCm = { us_finding: "simple_ovarian_cyst", us_size: "10", us_menopausal: "premenopausal" };
const fatty = { mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky" };
for (const peritoneal of ["present", mriPositive]) {
  const result = compute({ modality: "us", study_complete: "yes", ...tenCm, peritoneal });
  assert.ok(result.Error && !result["O-RADS Category"] && !result.Management);
  assertUS5({ ...smoothSolid, us_color_score: "4", peritoneal });
}
for (const peritoneal of ["present", usPositive, "none"]) {
  assertWithholdMRI({ ...fatty, peritoneal });
  assertMRI5({ mri_finding: "nonlipid_solid_enhancing", ...highCurve, peritoneal });
}
assertMRI5({ ...fatty, peritoneal: mriPositive });
assertUS5({ ...tenCm, peritoneal: usPositive });
assess("us", { ...tenCm, peritoneal: "other_cause" }, 3);
// If every possible baseline category is 3, 4 or 5, the ACR peritoneal rule
// yields US 5 even when a descriptor needed only to identify the baseline is missing.
for (const lesion of [
  { us_finding: "simple_ovarian_cyst", us_size: "10" },
  { us_finding: "bilocular", us_solid_component: "solid" },
  { us_finding: "multilocular_3_plus", us_solid_component: "solid" },
  { us_finding: "solid_80_percent", us_solid_contour: "smooth" },
]) {
  assertUS5({ ...lesion, peritoneal: usPositive });
}
for (const size of ["5.01", "9.99"]) {
  const cyst = { us_finding: "simple_ovarian_cyst", us_size: size };
  for (const peritoneal of ["none", "other_cause"]) {
    const result = assess("us", { ...cyst, peritoneal }, 2);
    assert.match(result.Management, /12 months/i);
  }
}
const fiveCm = compute({ modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst", us_size: "5", peritoneal: "none" });
assert.match(fiveCm.Error, /menopaus/i);
for (const size of ["3", "5", "5.01", "9.99"]) {
  const result = compute({ modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst",
    us_size: size, peritoneal: usPositive });
  assert.match(result.Error, /other causes/i);
  assert.doesNotMatch(result.Error, /menopaus/i);
  assert.ok(!result.Management);
}
for (const lesion of [
  { us_finding: "simple_ovarian_cyst", us_size: "9.99" },
  { us_finding: "bilocular", us_size: "8" },
]) {
  const unresolved = compute({ modality: "us", study_complete: "yes", ...lesion, peritoneal: usPositive });
  assert.ok(!unresolved["O-RADS Category"] && !unresolved.Management);
  assert.match(Object.values(unresolved).join(" "), /(?:ascites|peritoneal)/i);
}
// A generic cyst's inner-wall control requires an observed absence of a
// solid component. Adding a competing solid contour cannot make a retained
// wall current. Size and locule count can still independently establish US 5.
for (const finding of ["unilocular", "bilocular", "multilocular_3_plus"]) {
  for (const size of ["8", "9.99", "10"]) {
    for (const wall of ["", "smooth", "irregular", "other"]) {
      const lesion = { us_finding: finding, us_size: size, us_inner_wall: wall,
        us_menopausal: "premenopausal", peritoneal: usPositive };
      for (const contour of ["", "smooth", "irregular"]) {
        const disputed = { ...lesion, us_solid_contour: contour };
        if (finding === "multilocular_3_plus" || size === "10") {
          assertUS5(disputed);
        } else {
          const report = compute({ modality: "us", study_complete: "yes", ...disputed });
          assert.match(report.Error ?? "", /ascites|peritoneal/i, JSON.stringify(disputed));
          assert.ok(!report.Management && !report["O-RADS Category"]);
        }
      }
    }
  }
}
for (const finding of ["unilocular", "bilocular"]) {
  const observed = { us_finding: finding, us_size: "9.99", us_solid_component: "none", peritoneal: usPositive };
  assertUS5({ ...observed, us_inner_wall: "irregular" });
  assertClarifyUS({ ...observed, us_inner_wall: "smooth" });
}
// Verify the final-result invariant over representative rows from the tables above.
// A reachable partial description warrants US 5 exactly when all of its fully
// described alternatives warrant US 5. Hidden stale fields are tested separately.
function combinations(descriptors) {
  let cases = [{}];
  for (const [key, values] of Object.entries(descriptors)) {
    cases = cases.flatMap((inputs) => values.map((value) => ({ ...inputs, [key]: value })));
  }
  return cases;
}
const sizes = ["2.99", "3", "3.01", "5", "5.01", "9.99", "10", "10.01"];
const menopause = ["premenopausal", "postmenopausal"];
const colors = ["1", "2", "3", "4"];
const cyst = { us_size: sizes, us_menopausal: menopause };
const complete = [
  ...combinations({ us_finding: ["simple_ovarian_cyst", "typical_dermoid"], ...cyst }),
  ...combinations({ us_finding: ["typical_endometrioma"], ...cyst, us_inner_wall: ["smooth"] }),
  ...combinations({ us_finding: ["typical_hemorrhagic_cyst"], us_menopausal: ["premenopausal"], us_size: sizes }),
  ...combinations({ us_finding: ["typical_hemorrhagic_cyst"], us_menopausal: ["postmenopausal"],
    us_postmenopause_timing: ["early_lt5", "late_ge5"], us_size: sizes }),
  ...combinations({ us_finding: ["unilocular", "bilocular"], ...cyst, us_solid_component: ["none"], us_inner_wall: ["smooth", "irregular"] }),
  ...combinations({ us_finding: ["unilocular"], ...cyst, us_solid_component: ["nonpapillary", "papillary_1_3", "papillary_4_plus"] }),
  ...combinations({ us_finding: ["bilocular", "multilocular_3_plus"], ...cyst, us_solid_component: ["solid"], us_color_score: colors }),
  ...combinations({ us_finding: ["multilocular_3_plus"], ...cyst, us_solid_component: ["none"], us_inner_wall: ["irregular"] }),
  ...combinations({ us_finding: ["multilocular_3_plus"], ...cyst, us_solid_component: ["none"], us_inner_wall: ["smooth"], us_color_score: colors }),
  ...combinations({ us_finding: ["solid_80_percent"], us_solid_contour: ["smooth"], us_color_score: ["1", "4"] }),
  ...combinations({ us_finding: ["solid_80_percent"], us_solid_contour: ["smooth"], us_color_score: ["2", "3"], us_shadowing: ["no", "broad_diffuse"] }),
  { us_finding: "solid_80_percent", us_solid_contour: "irregular" },
];
// A pair of opposed observations is clinically different from an isolated
// color score. Check every table row, including rows that do not use color
// score. Only an independent US 5 result may retain management, with a warning.
let opposedFlowCases = 0;
for (const lesion of complete) {
  for (const peritoneal of ["none", usPositive]) {
    for (const [score, location] of [["1", "wall_peripheral"], ["1", "circumferential_peripheral"], ["1", "septa"], ["1", "internal"],
      ["1", "uncertain"], ["2", "none"], ["3", "none"], ["4", "none"]]) {
      const inputs = { ...lesion, peritoneal, us_color_score: score, us_flow_location: location };
      const result = compute({ modality: "us", study_complete: "yes", ...inputs });
      if (result["O-RADS Category"]) {
        assert.match(result["O-RADS Category"], /^O-RADS US 5/, JSON.stringify(inputs));
        assert.match(result["Doppler findings"] ?? "", /flow|Doppler/i, JSON.stringify(inputs));
      } else {
        assert.ok(result.Error && !result.Management, JSON.stringify(inputs));
      }
      opposedFlowCases++;
    }
  }
}
console.log(`US Doppler reconciliation: ${opposedFlowCases} opposed observations across source-table rows`);
// Compare each menopause history with the crossed record in both directions.
// A different subtype can change surveillance, but it cannot remove oncology
// management when both assessments establish US 5.
pageContains(us, "≤3 cm None Follow-up US in 12 months", ">3 cm but <10 cm Follow-up US in 6 months");
const morphologies = new Set(complete.map((record) => {
  const lesion = { ...record };
  delete lesion.us_menopausal;
  delete lesion.us_postmenopause_timing;
  return JSON.stringify(lesion);
}));
let menopauseComparisons = 0;
for (const key of morphologies) {
  const lesion = JSON.parse(key);
  for (const timing of ["early_lt5", "late_ge5"]) {
    for (const peritoneal of ["none", "other_cause", usPositive, "uncertain"]) {
      const exam = { modality: "us", study_complete: "yes", ...lesion, peritoneal };
      const before = compute({ ...exam, us_menopausal: "premenopausal" });
      const after = compute({ ...exam, us_menopausal: "postmenopausal", us_postmenopause_timing: timing });
      const crossed = compute({ ...exam, us_menopausal: "premenopausal", us_postmenopause_timing: timing });
      const highRisk = "O-RADS US 5 - High Risk";
      const bothHigh = [before, after].every((report) => report["O-RADS Category"] === highRisk);
      assert.equal(crossed["O-RADS Category"] === highRisk, bothHigh, JSON.stringify({ lesion, peritoneal, timing }));
      if (bothHigh) {
        assert.match(crossed.Management, /referral to gynecologic oncologist/i);
        assert.match(crossed.Management, /imaging per gynecologic oncology protocol/i);
      }
      const disposition = ["O-RADS Category", "Malignancy Risk", "Management", "Management context"];
      const shared = Boolean(before.Management && before["O-RADS Category"]) &&
        disposition.every((key) => before[key] === after[key]);
      assert.equal(Boolean(crossed.Management), shared, JSON.stringify({ lesion, peritoneal, timing }));
      if (shared) {
        for (const key of disposition) assert.equal(crossed[key], before[key]);
        assert.match(crossed["Menopausal history"], /reconfirm/i);
      }
      menopauseComparisons++;
    }
  }
}
console.log(`US management checked against both menopause histories in ${menopauseComparisons} retained-record cases`);
const exam = { modality: "us", study_complete: "yes", peritoneal: usPositive };
const givesUS5 = (lesion) => compute({ ...exam, ...lesion })["O-RADS Category"] === "O-RADS US 5 - High Risk";
const possibleResults = new Map();
for (const { us_finding, ...descriptors } of complete) {
  const fullIsUS5 = givesUS5({ us_finding, ...descriptors });
  let partials = [{ us_finding }];
  for (const [key, value] of Object.entries(descriptors)) {
    partials = partials.concat(partials.map((partial) => ({ ...partial, [key]: value })));
  }
  for (const partial of partials) {
    const hidden = ORADS.fields.some((field) => Object.hasOwn(partial, field.id) && field.showIf && !field.showIf({ ...exam, ...partial }));
    if (hidden) continue;
    const key = JSON.stringify(partial);
    possibleResults.set(key, (possibleResults.get(key) ?? true) && fullIsUS5);
  }
}
for (const [key, allUS5] of possibleResults) assert.equal(givesUS5(JSON.parse(key)), allUS5, key);
console.log(`US peritoneal classification: ${complete.length} full descriptions and ${possibleResults.size} reachable partial descriptions verified`);
console.log("O-RADS primary-source audit passed: US assessment pp. 1–2, US algorithm, lexicon and governing concepts, MRI assessment, algorithm, governing concepts p. 1, technical guidance p. 2, lexicon p. 3, JACR committee curve definitions §6a and the original MRI validation cohort; cyst morphology, management, curve eligibility, tissue and peritoneal criteria.");
