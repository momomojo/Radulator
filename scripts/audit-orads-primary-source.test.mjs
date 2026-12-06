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
      for (const passage of passages) {
        const { start, end, claims } = typeof passage === "string" ? { claims: [passage] } : passage;
        let section = text;
        if (start) {
          const first = text.indexOf(compact(start));
          const last = text.indexOf(compact(end), first + compact(start).length);
          assert.ok(first >= 0 && last > first, file + " page " + number + ": " + start + " through " + end);
          section = text.slice(first, last);
        }
        for (const claim of claims) assert.ok(section.includes(compact(claim)), file + " page " + number + ": " + claim);
      }
    }
    console.log(file, "pages", Object.keys(pages).join(", "), "SHA-256", digest);
  } finally {
    await task.destroy();
  }
}

await Promise.all([
  checkPages("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb",
    {
      1: [
        { start: "0 Incomplete Evaluation", end: "1 Normal Ovary", claims: [
          "cannot be accurately characterized due to technical factors", "Repeat US study or MRI",
        ] },
        { start: "1 Normal Ovary", end: "2 Almost Certainly Benign", claims: ["No ovarian lesion", "follicle (≤3 cm)"] },
        { start: "2 Almost Certainly Benign", end: "3 Low Risk", claims: [
          "Simple cyst ≤3 cm", ">3 cm to 5 cm None", ">5 cm but <10 cm Follow-up US in 12 months",
          "Typical benign ovarian lesion (see “Classic Benign Lesions” table) <10 cm",
          "Typical benign extraovarian lesion (see “Classic Benign Lesions” table) Any size",
        ] },
        { start: "3 Low Risk", end: "4 Intermediate Risk", claims: [
          "Uni- or bilocular cyst, smooth, ≥10 cm", "If not surgically excised, consider follow-up US within 6 months",
          "Clinical: Gynecologist", "Unilocular cyst, irregular, any size", "Multilocular cyst, smooth, <10 cm, CS <4",
          "Solid lesion, ± shadowing, smooth, any size, CS = 1",
          "Solid lesion, shadowing, smooth, any size, CS 2–3",
        ] },
        { start: "4 Intermediate Risk", end: "5 High Risk", claims: [
          "Bilocular cyst without solid component(s) Irregular, any size, any CS",
          "Multilocular cyst without solid component(s) Smooth, ≥10 cm, CS <4 Smooth, any size, CS 4 Irregular, any size, any CS",
          "Unilocular cyst with solid component(s) <4 pps or solid component(s) not considered a pp",
          "Bi- or multilocular cyst with solid component(s) Any size, CS 1–2",
          "Solid lesion, non-shadowing Smooth, any size, CS 2–3",
        ] },
        { start: "5 High Risk", end: "Smooth and irregular: refer", claims: [
          "Unilocular cyst, ≥4 pps", "Bi- or multilocular cyst with solid component(s), any size, CS 3–4",
          "Solid lesion, ± shadowing, smooth, any size, CS 4", "Solid lesion, irregular, any size, any CS",
          "Imaging: Per gyn-oncologist protocol Clinical: Gyn-oncologist", "Ascites and/or peritoneal nodules",
        ] },
      ],
      2: [
        { start: "Lesion Descriptors and Definitions", end: "Typical Hemorrhagic Cyst", claims: [
          "For any atypical features on initial or follow-up exam, use other lexicon descriptors",
        ] },
        { start: "Typical Hemorrhagic Cyst", end: "Typical Dermoid Cyst", claims: [
          "Unilocular cyst, no internal vascularity", "Reticular pattern", "Retractile clot",
          "Early postmenopausal (<5 years)", "Late postmenopausal (≥5 years): • Should not occur; recategorize using other lexicon descriptors",
        ] },
        { start: "Typical Dermoid Cyst", end: "Typical Endometrioma", claims: [
          "≤3 locules, no internal vascularity", "Hyperechoic lines and dots",
        ] },
        { start: "Typical Endometrioma", end: "Typical Paraovarian Cyst", claims: [
          "no internal vascularity", "homogeneous low–level/ground glass echoes", "smooth inner walls/septation(s)",
        ] },
        { start: "Typical Hydrosalpinx", end: "Endosalpingeal folds", claims: ["Anechoic, fluid–filled tubular structure"] },
      ],
    }),
  checkPages("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836",
    { 1: ["not due to other malignant or non-malignant etiologies upgrades O-RADS 3 and 4",
      "consider other etiologies of ascites in O-RADS categories 1 and 2"] }),
  checkPages("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d",
    { 1: ["7. Single largest diameter", "9. Management recommendations", "average risk and no acute symptoms"] }),
  checkPages("O-RADS-Ultrasound-v2022-Lexicon.pdf", 226627,
    "965f0bc8f92fb71968b55c042e7f7494b8baa507bbc3558ecfc834c0fbc593d9",
    { 3: [
      { start: "Peritoneal Fluid Physiologic", end: "Ascites Fluid extends", claims: [
        "pouch of Douglas and below uterine fundus when anteverted/anteflexed",
        "between uterus and urinary bladder when retroverted/retroflexed",
      ] },
      { start: "Ascites Fluid extends", end: "Peritoneal nodules", claims: [
        "beyond pouch of Douglas or cul-de-sac and above uterine fundus when anteverted/anteflexed",
        "anterior/superior to uterus when retroverted/retroflexed", "more suspicious for malignancy if echoes present",
      ] },
      "peritoneal lining or along the serosal surface of bowel",
    ] }),
  checkPages("O-RADS-Ultrasound-v2022-Report-Template.pdf", 279818,
    "5fdc5adf3f2a0416d077240aec794b37e4e4ac76f3338cfc5f6d09d9d3090f7d",
    { 1: ["O-RADS US: [0 / 1 / 2 / 3 / 4 / 5] Ascites: [None / Small / Moderate / Large] Peritoneal nodules: [None / Present]"],
      5: ["O-RADS 3 Management", "for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5"],
      7: ["O-RADS 4 Management", "for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5"] }),
]);

// Verify the positional definition in the question a clinician actually answers.
const fluidField = ORADS.fields.find(field => field.id === "us_ascites");
const noduleField = ORADS.fields.find(field => field.id === "us_peritoneal_nodules");
assert.ok(fluidField && noduleField, "Fluid and nodules require separate observations");
const noduleInstructions = [noduleField.subLabel, noduleField.helpText].join(" ");
assert.match(noduleInstructions, /peritoneal lining/i);
assert.match(noduleInstructions, /bowel|serosa/i);
const fluidInstructions = [fluidField.subLabel, fluidField.helpText].join(" ");
const nonqualifying = fluidField.opts.find(option => option.value === "nonqualifying");
assert.ok(nonqualifying, "Definite fluid below the applicable ascites threshold needs its own answer");
assert.match(nonqualifying.label, /fluid/i);
assert.match(nonqualifying.label, /does not meet|nonqualifying|below.{0,30}threshold/i);
// Keep each position, physiologic compartment and qualifying extent together. Swapping
// the two extents must fail even though every relevant anatomical term is still present.
assert.match(fluidInstructions, /anteverted or anteflexed uterus, fluid confined to the cul-de-sac below the fundus can be physiologic\. Qualifying ascites extends beyond the cul-de-sac above the fundus\./i);
assert.match(fluidInstructions, /retroverted or retroflexed uterus, fluid confined between the uterus and urinary bladder can be physiologic\. Qualifying ascites extends anterior and superior to the uterus\./i);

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
  deferred(result);
}
for (const [fluid, nodularity] of [[ascites, "none"], ["none", nodules], ["qualifying_other_cause", nodules]]) {
  const high = simpleCyst("10", "", fluid, nodularity);
  highRisk(high);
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
  deferred(pending);
}
for (const [fluid, nodularity, expected] of [
  ["nonqualifying", "none", 3], ["qualifying_other_cause", "none", 3],
  ["nonqualifying", nodules, 5], ["qualifying_other_cause", nodules, 5],
  ["", nodules, 5], [ascites, "", 5],
]) {
  const result = simpleCyst("10", "", fluid, nodularity, historical);
  assert.ok(result["O-RADS Category"]?.startsWith(`O-RADS US ${expected} -`), JSON.stringify([fluid, nodularity, result]));
  if (expected === 3) assert.match(result.Management, /within 6 months/i);
  else highRisk(result);
}
const confirmedRange = ORADS.fields.find(field => field.id === "us_morphology_baseline");
const rangeInstructions = [confirmedRange.subLabel, confirmedRange.helpText].join(" ");
assert.match(rangeInstructions, /confirm the typical descriptors, origin, size and menopausal context/i);
assert.match(rangeInstructions, /reassess any atypical features or a presumed hemorrhagic cyst in late postmenopause \(≥5 years\) using the other lexicon descriptors/i);
const nodulePresent = noduleField.opts.find(({ value }) => value === nodules).label;
const ascitesPresent = fluidField.opts.find(({ value }) => value === ascites).label;
const exam = { modality: "us", study_complete: "yes", us_ascites: "none", us_peritoneal_nodules: "none" };
const cyst = (finding, component, wall, size) => ({
  us_finding: finding, us_solid_component: component, us_inner_wall: wall, us_size: size,
});
const solid = (contour, color) => ({ us_finding: "solid", us_solid_contour: contour, us_color_score: color });

function deferred(result) {
  assert.ok(result.Error, JSON.stringify(result));
  for (const key of ["O-RADS Category", "Malignancy Risk", "Management"]) assert.equal(result[key], undefined, key);
}

function highRisk(result, observed) {
  assert.match(result["O-RADS Category"], /US 5\b/);
  assert.match(result.Management, /referral to gynecologic oncologist/i);
  assert.match(result.Management, /imaging per gynecologic oncology protocol/i);
  if (observed) assert.ok(Object.values(result).some(text => String(text).includes(observed)), JSON.stringify(result));
}

for (const [observation, description] of [
  [{ us_ascites: ascites }, ascitesPresent],
  [{ us_peritoneal_nodules: nodules }, nodulePresent],
  [{ us_ascites: "qualifying_cause_uncertain" }, fluidField.opts.find(({ value }) => value === "qualifying_cause_uncertain").label],
]) {
  const incomplete = { ...exam, ...observation, study_complete: "no" };
  assert.equal(fluidField.showIf(incomplete), true);
  assert.equal(noduleField.showIf(incomplete), true);
  const result = ORADS.compute(incomplete);
  assert.match(result["O-RADS Category"], /US 0\b/);
  assert.ok(result["Peritoneal findings"].includes(description));
  assert.match(result.Management, /additional imaging|repeat ultrasound|MRI/i);
  assert.equal(result["Malignancy Risk"], undefined);
  assert.doesNotMatch(result.Management, /oncolog/i);
}

const establishedLow = [
  { us_finding: "normal", us_menopausal: "premenopausal" },
  cyst("unilocular", "none", "smooth", "9.99"),
];
const eligible = [
  cyst("unilocular", "none", "smooth", "10"),
  cyst("multilocular", "none", "smooth", "10"),
  cyst("unilocular", "none", "irregular", "8"),
  cyst("multilocular", "none", "irregular", "8"),
  cyst("unilocular", "papillary_1_3", "", "8"),
  cyst("unilocular", "solid", "", "8"),
  ...["1", "2"].map(color => ({ ...cyst("multilocular", "solid", "", "8"), us_color_score: color })),
  ...["1", "2", "3"].map(color => solid("smooth", color)),
];
const independentlyHigh = [
  cyst("unilocular", "papillary_4_plus", "", "8"),
  ...["3", "4"].map(color => ({ ...cyst("multilocular", "solid", "", "8"), us_color_score: color })),
  solid("irregular", "1"),
  solid("smooth", "4"),
];

for (const [positive, observed] of [[{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
  function assess(morphology, range) {
    return ORADS.compute({ ...exam, ...morphology, ...positive, us_morphology_baseline: range });
  }
  for (const morphology of establishedLow) {
    assert.equal(confirmedRange.showIf({ ...exam, ...morphology, ...positive }), false);
    const result = assess(morphology);
    deferred(result);
    assert.ok(result.Error.includes(observed));
    assert.match(result.Error, /other causes/i);
  }
  for (const morphology of [...eligible, ...independentlyHigh]) {
    assert.equal(confirmedRange.showIf({ ...exam, ...morphology, ...positive }), false, JSON.stringify(morphology));
    highRisk(assess(morphology), observed);
  }

  // The grouped option carries neither an ovarian subtype nor the timing/appearance needed to call it typical.
  // An adjudicated low morphology and a lesion recategorized as US 3/4 can have the same stored description.
  const ambiguous = [
    { us_finding: "classic_benign", us_size: "8", us_menopausal: "postmenopausal" },
    { us_finding: "classic_benign", us_size: "8", us_menopausal: "premenopausal" },
    { us_finding: "classic_benign", us_size: "10" },
    { us_finding: "classic_benign" },
    { us_finding: "normal", us_menopausal: "postmenopausal" },
    cyst("multilocular", "none", "smooth", "9.99"),
    cyst("unilocular", "", "", "10"),
    { ...cyst("unilocular", "papillary_1_3", "", "8"), us_solid_contour: "smooth" },
  ];
  for (const morphology of ambiguous) {
    const input = { ...exam, ...positive, ...morphology };
    assert.equal(confirmedRange.showIf(input), true, JSON.stringify(input));
    for (const range of [undefined, "unconfirmed", "obsolete"]) {
      const pending = assess(morphology, range);
      deferred(pending);
      assert.ok(pending.Error.includes(observed));
    }
    const low = assess(morphology, "low_baseline");
    deferred(low);
    assert.ok(low.Error.includes(observed));
    assert.match(low.Error, /other causes/i);
    const upgraded = assess(morphology, "eligible_baseline");
    highRisk(upgraded, observed);
    const high = assess(morphology, "high_baseline");
    highRisk(high, observed);
    assert.match(Object.values(high).join(" "), /independently|morphology alone/i);
  }
}
for (const morphology of independentlyHigh) {
  for (const fluid of ["none", "uncertain"]) {
    const result = ORADS.compute({ ...exam, ...morphology, us_ascites: fluid });
    highRisk(result, fluidField.opts.find(({ value }) => value === fluid).label);
    assert.match(Object.values(result).join(" "), /independently|morphology alone/i);
  }
}
// If the peritoneal cause is later resolved or uncertain, a previously confirmed intrinsic
// US 5 still determines referral. A broad lower range cannot prescribe subtype surveillance.
for (const fluid of ["none", "qualifying_other_cause", "uncertain"]) {
  const followup = { ...exam, us_finding: "classic_benign", us_size: "8", us_ascites: fluid };
  assert.equal(confirmedRange.showIf(followup), false);
  for (const range of ["low_baseline", "eligible_baseline"]) {
    const retained = { ...followup, us_morphology_baseline: range };
    assert.equal(confirmedRange.showIf(retained), true);
    deferred(ORADS.compute(retained));
  }
  highRisk(ORADS.compute({ ...followup, us_morphology_baseline: "high_baseline" }),
    fluidField.opts.find(({ value }) => value === fluid).label);
}
console.log("O-RADS ultrasound sources and calculator agree on simple cyst boundaries, US 0 observations and morphology-dependent peritoneal decisions.");
