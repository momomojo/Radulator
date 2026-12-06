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

const [[mri], [mriAlgorithm], [mriTechnique], [mriLexicon], [mriGoverning], [mriCurveDefinition]] = await Promise.all([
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
const fatty = { mri_finding: "macroscopic_lipid", mri_lipid_solid: "none_or_minimal_rokitansky" };
for (const peritoneal of ["present", "us_unexplained_ascites_or_nodules", "none"]) {
  assertWithholdMRI({ ...fatty, peritoneal });
  assertMRI5({ mri_finding: "nonlipid_solid_enhancing", ...highCurve, peritoneal });
}
assertMRI5({ ...fatty, peritoneal: mriPositive });
console.log("MRI source pages, acquisition criteria and result vectors verified.");
