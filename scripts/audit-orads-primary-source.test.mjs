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
async function checkPages(file, length, digest, pages, checkFirstPageLayout) {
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
      if (number === "1" && checkFirstPageLayout) checkFirstPageLayout(items);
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

// PDF points on the pinned US assessment table, page 1 (612 × 792, origin at bottom left).
// Read each column under its actual header. In the printed table a single postmenopausal
// cell spans the two bands above 3 cm and below 10 cm. The premenopausal cells are separate.
function checkAssessmentTable(items) {
  function cell(left, right, bottom, top) {
    const contents = items.filter(({ transform: [, , , , x, y] }) => left <= x && x < right && bottom <= y && y < top);
    return compact(contents.map(({ str }) => str).join(" "));
  }
  checkSimpleCystTable(cell);
  checkSmoothCystFollowup(cell);
  checkIntermediateRisk(cell);
}

function checkSimpleCystTable(cell) {
  const pre = (bottom, top) => cell(403, 508, bottom, top);
  const post = (bottom, top) => cell(508, 588, bottom, top);
  assert.equal(pre(675, 697).toLowerCase(), "pre-menopausal");
  assert.equal(post(675, 697).toLowerCase(), "post-menopausal");
  assert.equal(cell(150, 295, 562, 610), "Simplecyst");
  const normalScore = cell(40, 65, 620, 630);
  const cystScore = cell(40, 65, 536, 546);
  assert.deepEqual([normalScore, cystScore], ["1", "2"]);
  assert.equal(cell(150, 400, 629, 635), "Noovarianlesion");
  assert.equal(cell(403, 588, 620, 630), "None");

  const sourceActions = new Map([
    [compact("N/A (see follicle)"), [normalScore, /no routine imaging/i]],
    ["None", [cystScore, /no routine imaging/i]],
    [compact("Follow-up US in 12 months*"), [cystScore, /12 months/i]],
  ]);
  const sharedPost = post(562, 594);
  assert.equal(sharedPost, compact("Follow-up US in 12 months*"), "right-hand merged cell");
  for (const [band, sizeLabel, left, right, diameters] of [
    [cell(295, 403, 596, 607), "≤3 cm", pre(596, 607), post(596, 607), [2.99, 3]],
    [cell(295, 403, 579, 591), ">3 cm to 5 cm", pre(579, 591), sharedPost, [3.01, 5]],
    [cell(295, 403, 564, 574), ">5 cm but <10 cm", pre(564, 574), sharedPost, [5.01, 8, 9.99]],
  ]) {
    assert.equal(band, compact(sizeLabel), "simple-cyst size cell");
    for (const [status, managementCell] of [["premenopausal", left], ["postmenopausal", right]]) {
      assert.ok(sourceActions.has(managementCell), sizeLabel + " " + status + ": unrecognized management cell " + managementCell);
      const [score, action] = sourceActions.get(managementCell);
      for (const size of diameters) {
        const result = simpleCyst(size, status);
        assert.ok(result["O-RADS Category"]?.startsWith("O-RADS US " + score + " - "), JSON.stringify(result));
        assert.match(result.Management, action, size + " cm " + status);
        if (size === 8) {
          const withNodules = simpleCyst(size, status, "none", "unexplained");
          investigateLow(withNodules, Number(score), "nodules");
          conditionalCystPlan(withNodules, action);
        }
      }
    }
  }

  const largeScore = cell(40, 65, 425, 435);
  assert.equal(largeScore, "3");
  assert.equal(cell(149, 400, 447, 453), compact("Uni- or bilocular cyst, smooth, ≥10 cm"));
  const initial = cell(403, 588, 435, 458);
  assert.ok(initial.includes(compact("If not surgically excised, consider follow-up US within 6 months")));
  assert.equal(cell(403, 588, 399, 406), compact("Clinical: Gynecologist"));
  for (const size of [10, 10.01]) {
    for (const status of ["premenopausal", "postmenopausal", ""]) {
      const result = simpleCyst(size, status);
      assert.ok(result["O-RADS Category"]?.startsWith("O-RADS US " + largeScore + " - "), JSON.stringify(result));
      assert.match(result.Management, /gynecolog.*if not surgically excised.*within 6 months/i);
    }
  }
}

// These two named cyst types share the same US 2 management row, with separate
// menopause columns at ≤3 cm and a single merged cell above 3 and below 10 cm.
function checkSmoothCystFollowup(cell) {
  const findingCell = cell(149, 295, 515, 558);
  assert.ok(findingCell.includes(compact("Unilocular, smooth, non–simple cyst")));
  assert.ok(findingCell.includes(compact("Bilocular, smooth cyst")));
  const score = cell(40, 65, 536, 546);
  assert.equal(score, "2");
  const preSmall = cell(403, 508, 545, 560);
  const postSmall = cell(508, 588, 545, 560);
  const bothLarger = cell(403, 588, 521, 533);
  assert.equal(preSmall, "None");
  assert.equal(postSmall, compact("Follow-up US in 12 months*"));
  assert.equal(bothLarger, compact("Follow-up US in 6 months*"));
  const actions = new Map([
    [preSmall, /no routine|no imaging follow-up/i], [postSmall, /(?:US|ultrasound) in 12 months/i],
    [bothLarger, /(?:US|ultrasound) in 6 months/i],
  ]);
  for (const [band, label, pre, post, sizes] of [
    [cell(295, 403, 549, 556), "≤3 cm", preSmall, postSmall, [2.99, 3]],
    [cell(295, 403, 521, 533), ">3 cm but <10 cm", bothLarger, bothLarger, [3.01, 8, 9.99]],
  ]) {
    assert.equal(band, compact(label));
    for (const us_finding of ["unilocular", "bilocular"]) {
      for (const [us_menopausal, action] of [["premenopausal", pre], ["postmenopausal", post]]) {
        for (const us_size of sizes) {
          const cyst = { ...exam, us_finding, us_menopausal, us_size, us_solid_component: "none", us_inner_wall: "smooth" };
          const report = ORADS.compute(cyst);
          assert.ok(report["O-RADS Category"]?.startsWith("O-RADS US " + score + " - "), JSON.stringify(report));
          assert.match(report.Management, actions.get(action), us_finding + " " + us_size + " cm " + us_menopausal);
          if (us_size === 8) {
            const withNodules = ORADS.compute({ ...cyst, us_peritoneal_nodules: "unexplained" });
            investigateLow(withNodules, Number(score), "nodules");
            conditionalCystPlan(withNodules, actions.get(action));
          }
        }
      }
    }
  }
}

// Compare each numbered descriptor/management cell of US 4 with the report
// from that row. The alternative imaging and clinical paths must remain available.
function checkIntermediateRisk(cell) {
  const score = cell(40, 65, 328, 338);
  assert.equal(score, "4");
  const band = cell(68, 146, 316, 347);
  assert.equal(band, compact("Intermediate Risk [10 – <50%]"));
  const [, lower, upper] = band.match(/\[(\d+)–<(\d+)%\]/);
  const referral = cell(403, 588, 296, 315);
  assert.equal(referral, compact("Clinical: Gynecologist with gyn–oncologist consultation or solely by gyn–oncologist"));
  assert.equal(cell(403, 588, 350, 370), compact("Imaging: Options include:"));
  const imaging = [
    [cell(403, 588, 342, 349), "• US specialist (if available) or", /(?:specialist ultrasound|ultrasound specialist|US specialist)\s*\(?if available/i],
    [cell(403, 588, 332, 341), "• MRI (with O–RADS MRI score)† or", /MRI\s*\(?with (?:an? )?O-RADS MRI scor(?:e|ing)/i],
    [cell(403, 588, 323, 331), "• Per gyn–oncologist protocol", /(?:gynecologic oncology|gynecologic oncologist|gyn.oncolog\w*) (?:imaging )?protocol/i],
  ];
  for (const [actual, literal] of imaging) assert.equal(actual, compact(literal));
  for (const morphology of [
    { us_finding: "unilocular", us_solid_component: "qualified_nonpapillary" },
    { us_finding: "multilocular_3_plus", us_solid_component: "none", us_inner_wall: "smooth", us_size: 8, us_color_score: "lesion_4" },
    { us_finding: "solid_confirmed", us_solid_contour: "smooth", us_color_score: "lesion_2", us_shadowing: "no" },
    { us_finding: "solid_confirmed", us_solid_contour: "smooth", us_color_score: "lesion_3", us_shadowing: "uncertain" },
  ]) {
    const report = ORADS.compute({ ...exam, ...morphology });
    assert.ok(report["O-RADS Category"]?.startsWith("O-RADS US " + score + " - "), JSON.stringify(report));
    assert.equal(report["Malignancy Risk"], lower + "% to <" + upper + "%");
    assert.match(report.Management, /gynecologist with (?:gynecologic oncology|gyn.oncolog\w*) consultation or (?:referral to |care by |management by )?(?:a )?gynecologic oncologist/i);
    assert.match(report.Management, /(?:options include|options for imaging).+\bor\b.+protocol/i);
    for (const [, , output] of imaging) assert.match(report.Management, output);
  }
}

const exam = { modality: "us", study_complete: "yes", us_ascites: "none", us_peritoneal_nodules: "none" };

await Promise.all([
  checkPages("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb",
    {
      1: [
        "must consider other etiologies of ascites in categories 1–2",
        "Solid: excludes blood products and dermoid contents; solid lesion = ≥80% solid",
        "solid component = protrudes ≥3 mm (height) into cyst lumen off wall or septation",
        "pp = papillary projection; subtype of solid component surrounded by fluid on 3 sides",
        "CS = color score; degree of intralesional vascularity",
        { start: "0 Incomplete Evaluation", end: "1 Normal Ovary", claims: [
          "cannot be accurately characterized due to technical factors", "Repeat US study or MRI",
        ] },
        { start: "1 Normal Ovary", end: "2 Almost Certainly Benign", claims: ["No ovarian lesion", "follicle (≤3 cm)"] },
        { start: "2 Almost Certainly Benign", end: "3 Low Risk", claims: [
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
          "Premenopausal: • ≤5 cm: None • >5 cm but <10 cm: Follow-up US in 2–3 months",
          "Early postmenopausal (<5 years)", "Late postmenopausal (≥5 years): • Should not occur; recategorize using other lexicon descriptors",
        ] },
        { start: "Typical Dermoid Cyst", end: "Typical Endometrioma", claims: [
          "≤3 locules, no internal vascularity", "Hyperechoic lines and dots",
          ">3 cm but <10 cm: If not surgically excised, follow-up US in 12 months",
        ] },
        { start: "Typical Endometrioma", end: "Typical Paraovarian Cyst", claims: [
          "no internal vascularity", "homogeneous low–level/ground glass echoes", "smooth inner walls/septation(s)",
          "Postmenopausal: • <10 cm and initial exam, options to confirm include",
          "Follow–up US in 2–3 months or", "US specialist (if available) or", "MRI (with O-RADS MRI score)",
          "Then, if not surgically excised, recommend follow-up US in 12 months",
        ] },
        // The final management cell spans typical peritoneal inclusion cyst and hydrosalpinx.
        { start: "Typical Peritoneal Inclusion Cyst", end: "Endosalpingeal folds", claims: [
          "Imaging: None Clinical: Gynecologist", "Typical Hydrosalpinx Anechoic, fluid–filled tubular structure",
        ] },
      ],
    }, checkAssessmentTable),
  checkPages("O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf", 172542,
    "7a734e1894f70424e576078674869989d959075d7a6ba904bcc25010e52d2836",
    { 1: ["Solid/Solid-appearing Lesion ≥80% solid", "Bilocular = 2 locules; multilocular = ≥3 locules", "Shadowing: must be diffuse or broad to qualify; excludes refractive artifact",
      "not due to other malignant or non-malignant etiologies upgrades O-RADS 3 and 4",
      "consider other etiologies of ascites in O-RADS categories 1 and 2"] }),
  checkPages("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d",
    { 1: [
      { start: "1. O-RADS Ultrasound", end: "2. Most nonvisualized", claims: [
        "lesions involving (or suspected to involve) the ovaries and/or fallopian tubes, and paraovarian cysts",
        "clearly identified as non-ovarian/non-tubal in origin",
      ] },
      { start: "2. Most nonvisualized", end: "3. In cases of multiple", claims: [
        "Most nonvisualized and all absent ovaries are classified as “O-RADS: not applicable”",
        "When only one ovary is visualized, it may be assessed per lexicon descriptors",
        "when ovarian visualization is expected based on the indication for the exam but is not seen",
      ] },
      "7. Single largest diameter",
      { start: "8. Lexicon terminology", end: "9. Management recommendations", claims: [
        "When uncertain about feature selection, (eg, smooth versus irregular, color score, etc.) use the higher risk category to score the lesion.",
      ] },
      "average risk and no acute symptoms",
    ] }),
  checkPages("O-RADS-Ultrasound-v2022-Lexicon.pdf", 226627,
    "965f0bc8f92fb71968b55c042e7f7494b8baa507bbc3558ecfc834c0fbc593d9",
    { 1: [
      { start: "Physiologic (consistent with normal physiology)", end: "Lesion (not physiologic)", claims: [
        "Follicle Simple cyst (unilocular, anechoic, smooth) ≤3 cm in premenopausal group",
        "Thick-walled cyst typically ≤3 cm", "with peripheral flow in premenopausal group", "No internal flow",
      ] },
      "Solid (≥80%) Lesion with at least 80% solid tissue (based on echogenicity and echotexture)",
    ], 2: [
      "Focal wall or septal thickening <3 mm in height",
      { start: "Solid or Solid-Appearing Component", end: "Vascularity Color Score", claims: [
        "Focal wall thickening or solid tissue arising from cyst wall/septation that protrudes into cyst cavity ≥3 mm in height",
        "Excludes blood products and dermoid cyst contents", "May use term solid-appearing if no internal vascularity",
        "Papillary projection As above and surrounded by fluid on 3 sides",
      ] },
      { start: "Vascularity Color Score", end: "Peripheral flow Circumferential flow", claims: [
        "Numeric overall subjective assessment of lesion vascularity on color or power Doppler",
        "CS 1 = No flow", "CS 2 = Minimal flow", "CS 3 = Moderate flow", "CS 4 = Very strong flow",
        "Does not include flow in surrounding ovarian parenchyma",
      ] },
      "Peripheral flow Circumferential flow on color or power Doppler",
    ], 3: [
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
      5: ["O-RADS 0 Management 0, incomplete evaluation due to technical factors. Repeat US or MRI",
        "O-RADS 3 Management", "for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5"],
      6: [{ start: "Premenopausal > 5 cm but <10cm or Postmenopausal >3 cm but <10cm", end: "Unilocular Smooth Non-simple Cyst or Bilocular Smooth Cyst",
        claims: ["2, almost certainly benign. Recommend US follow-up in 12 months or sooner as clinically indicated."] }],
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

const ascites = "qualifying_unexplained";
const nodules = "unexplained";
for (const result of [
  simpleCyst("", "premenopausal"),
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
// A single current negative only describes one observation. Both separate current
// answers supersede an older combined answer for this exam, in either entry order.
function selectAnswer(state, field, value) {
  const cleared = typeof field.clearOnChange === "function" ? field.clearOnChange(state, value) : field.clearOnChange;
  return { ...state, ...Object.fromEntries((cleared || []).map(key => [key, ""])), [field.id]: value };
}
const priorFindings = [{ peritoneal: "present" }, { us_peritoneal: "us_unexplained_ascites_or_nodules" },
  { us_peritoneal: "other_cause" }, { peritoneal: "none" }, { us_peritoneal: "none" }];
for (const prior of priorFindings) {
  const before = { modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst", us_size: 10, ...prior };
  for (const [fluid, nodularity] of [["none", "none"], ["nonqualifying", "none"], ["qualifying_other_cause", "other_cause"],
    ["qualifying_cause_uncertain", "none"], ["none", "uncertain"], [ascites, "none"], ["qualifying_other_cause", nodules]]) {
    const clinical = simpleCyst(10, "", fluid, nodularity);
    const raw = ORADS.compute({ ...before, us_ascites: fluid, us_peritoneal_nodules: nodularity });
    const observationKey = raw["Critical Finding"] ? "Critical Finding" : "Peritoneal findings";
    const resolutionNote = / [^.]*supersede[^.]*earlier combined entry\./i;
    assert.match(raw[observationKey], resolutionNote);
    assert.deepEqual({ ...raw, [observationKey]: raw[observationKey].replace(resolutionNote, "") }, clinical,
      "two current observations resolve the earlier entry without changing their clinical interpretation");
    for (const [first, second] of [[[fluidField, fluid], [noduleField, nodularity]], [[noduleField, nodularity], [fluidField, fluid]]]) {
      const partial = selectAnswer(before, ...first);
      const result = ORADS.compute(partial);
      const partialFinding = result["Critical Finding"] ?? result["Peritoneal findings"];
      assert.match(partialFinding, /(?:earlier|historical).*complete the remaining separate assessment/i);
      assert.doesNotMatch(partialFinding, /supersede/i);
      if ([ascites, nodules].includes(first[1])) highRisk(result);
      else pendingGrade(result, /US 3\b/);
      assert.deepEqual(ORADS.compute(selectAnswer(partial, ...second)), raw, "fluid and nodule entry order");
    }
    if (fluid === ascites || nodularity === nodules) highRisk(clinical);
    else if (fluid.includes("uncertain") || nodularity.includes("uncertain")) pendingGrade(clinical, /US 3\b/);
    else {
      assert.match(clinical["O-RADS Category"], /US 3\b/);
      assert.match(clinical.Management, /gynecolog.*if not surgically excised.*within 6 months/i);
    }
  }
}
assert.equal(ORADS.fields.some(field => field.id === "us_morphology_baseline"), false,
  "The final assessment must be derived from the recorded morphology.");
const nodulePresent = noduleField.opts.find(({ value }) => value === nodules).label;
const ascitesPresent = fluidField.opts.find(({ value }) => value === ascites).label;
const cyst = (finding, component, wall, size) => ({
  us_finding: finding, us_solid_component: component, us_inner_wall: wall, us_size: size,
});
const solid = (contour, color) => ({ us_finding: "solid_confirmed", us_solid_contour: contour, us_color_score: color ? "lesion_" + color : "" });

// The old combined negative has no current US exam identifier. The template has
// separate current observations, either of which could change a US 3 or 4 lesion to US 5.
for (const [morphology, grade] of [[{ us_finding: "simple_ovarian_cyst", us_size: 10 }, 3],
  [cyst("unilocular", "qualified_pp_1_3", "", 8), 4]]) {
  for (const prior of [{ peritoneal: "none" }, { us_peritoneal: "none" }]) {
    const restored = { modality: "us", study_complete: "yes", ...morphology, ...prior };
    const earlier = ORADS.compute(restored);
    pendingGrade(earlier, new RegExp("US " + grade + "\\b"));
    assert.match(earlier["Peritoneal findings"], /earlier.*negative|historical.*negative/i);
    assert.match(earlier.Management + " " + earlier["Peritoneal findings"], /(?:confirm|assess|record).*ascites.*nodules/i);
    assert.doesNotMatch(earlier.Management, /within 6 months|referral to gynecologic oncologist/i);
    const current = ORADS.compute({ ...restored, us_ascites: "none", us_peritoneal_nodules: "none" });
    assert.match(current["O-RADS Category"], new RegExp("US " + grade + "\\b"));
    highRisk(ORADS.compute({ ...restored, us_ascites: ascites }), ascitesPresent);
    highRisk(ORADS.compute({ ...restored, us_peritoneal_nodules: nodules }), nodulePresent);
  }
}

function deferred(result) {
  assert.ok(result.Error, JSON.stringify(result));
  for (const key of ["O-RADS Category", "Malignancy Risk", "Management"]) assert.equal(result[key], undefined, key);
}

function pendingGrade(result, morphology) {
  assert.equal(result.Error, undefined, JSON.stringify(result));
  assert.equal(result["O-RADS Category"], undefined);
  assert.equal(result["Malignancy Risk"], undefined);
  assert.match(result["Morphology assessment"], morphology);
  assert.ok(result["Peritoneal findings"] && result.Management);
  assert.doesNotMatch(result.Management, /no routine imaging|follow-up ultrasound in 12 months/i);
}

function investigateLow(result, score, observed) {
  assert.ok(result["O-RADS Category"]?.startsWith("O-RADS US " + score + " - "), JSON.stringify(result));
  assert.equal(result.Error, undefined);
  assert.equal(result["Malignancy Risk"], undefined);
  assert.equal(result["Morphology malignancy risk"], score === 1 ? "N/A" : "<1%");
  assert.ok(result["Peritoneal findings"].includes(observed));
  assert.match(result.Management, /other causes|another cause|separate cause/i);
  assert.doesNotMatch(result.Management, /^(?:no routine|follow-up (?:US|ultrasound))|referral to gynecologic oncologist/i);
  if (score === 1) assert.equal(result["Conditional cyst plan"], undefined);
}

function conditionalCystPlan(result, action) {
  assert.match(result.Management, /^(?:investigate|assess|clarify|evaluate|review)/i, "address the peritoneal finding first");
  const plan = result["Conditional cyst plan"];
  assert.match(plan, /if.*(?:independently|separately).*US\s*2.*peritoneal evaluat/i);
  assert.match(plan, action, "retain the follow-up from the lesion's ACR table cell");
  const order = Object.keys(result);
  assert.ok(order.indexOf("Management") < order.indexOf("Conditional cyst plan"), "show the investigation before routine surveillance in the report");
}

function highRisk(result, observed) {
  assert.match(result["O-RADS Category"], /US 5\b/);
  assert.match(result.Management, /referral to gynecologic oncologist/i);
  assert.match(result.Management, /imaging per gynecologic oncology protocol/i);
  if (observed) assert.ok(Object.values(result).some(text => String(text).includes(observed)), JSON.stringify(result));
}

// Verify the clinical distinctions where they are actually selected, then apply
// those very answers to the same cyst so a label/value swap also breaks the audit.
const componentField = ORADS.fields.find(field => field.id === "us_solid_component");
const colorField = ORADS.fields.find(field => field.id === "us_color_score");
const controlText = field => [field.label, field.subLabel, field.helpText].filter(Boolean).join(" ");
const answerText = (field, value) => field.opts.find(option => option.value === value)?.label || "";
const wallField = ORADS.fields.find(field => field.id === "us_inner_wall");
assert.match(answerText(wallField, "irregular_lt3"), /<\s*3\s*mm/i);
const componentText = controlText(componentField);
assert.match(componentText, /(?:≥|at least)\s*3\s*mm/i);
assert.match(componentText, /wall.{0,30}sept(?:um|ation|a)/i);
assert.match(componentText, /(?:protru|project|extend).{0,125}(?:lumen|cavity)/i);
assert.match(componentText, /exclud.{0,60}(?:blood products|clot).{0,60}dermoid/i);
assert.match(componentText, /(?:surrounded|bordered) by fluid on (?:3|three) sides/i);
assert.match(controlText(colorField), /(?:lesion vascularity|vascularity (?:of|throughout|within) the (?:whole )?lesion|flow (?:in|within) the lesion|intralesional)/i);
assert.match(controlText(colorField), /(?:exclud|ignore|do not (?:include|count)).{0,55}(?:surrounding )?ovarian parenchym/i);
assert.match(answerText(componentField, "excluded_contents"), /(?:clot|blood products).*dermoid/i);
assert.match(answerText(colorField, "parenchymal_only"), /(?:surrounding|parenchym).*(?:only|flow)|(?:only|confined to).*(?:surrounding|parenchym)/i);
const unilocular = { ...exam, us_finding: "unilocular", us_size: 8, us_inner_wall: "smooth" };
for (const [component, grade, wording] of [["excluded_contents", 2, /clot|blood products/i],
  ["qualified_pp_1_3", 4, /1\s*[-–]\s*3|1 to 3/], ["qualified_pp_4_plus", 5, /≥\s*4|4 or more|at least 4/i]]) {
  assert.match(answerText(componentField, component), wording);
  const report = ORADS.compute({ ...unilocular, us_solid_component: component });
  assert.ok(report["O-RADS Category"]?.startsWith("O-RADS US " + grade + " - "), JSON.stringify(report));
  if (grade === 2) assert.match(report.Management, /in 6 months/i);
  if (grade === 5) highRisk(report);
}
const irregularNoTissue = ORADS.compute({ ...unilocular, us_inner_wall: "irregular_lt3", us_solid_component: "excluded_contents" });
assert.match(irregularNoTissue["O-RADS Category"], /US 3\b/);
highRisk(ORADS.compute({ ...unilocular, us_solid_component: "qualified_pp_4_plus", us_color_score: "lesion_1" }));
for (const [score, wording] of [["lesion_1", /no (?:lesion )?flow/i], ["lesion_2", /minimal/i],
  ["lesion_3", /moderate/i], ["lesion_4", /very strong/i]]) assert.match(answerText(colorField, score), wording);
const vascularLesion = { ...unilocular, us_finding: "bilocular", us_solid_component: "qualified_solid" };
for (const [color, grade] of [["parenchymal_only", 4], ["lesion_1", 4], ["lesion_2", 4], ["lesion_3", 5], ["lesion_4", 5]]) {
  const report = ORADS.compute({ ...vascularLesion, us_color_score: color });
  assert.ok(report["O-RADS Category"]?.startsWith("O-RADS US " + grade + " - "), JSON.stringify(report));
  if (color === "parenchymal_only") {
    assert.equal(colorField.showIf(vascularLesion), true);
    assert.match(report["Doppler assessment"], /no flow in the assessed lesion.*CS\s*1/i);
  }
  if (grade === 5) highRisk(report);
}
const orphan = { modality: "us", study_complete: "us_not_applicable", us_color_score: "parenchymal_only" };
assert.equal(colorField.showIf(orphan), false);
const orphanReport = ORADS.compute(orphan);
assert.match(orphanReport.Assessment, /applicability.*clarif/i);
assert.equal(orphanReport["O-RADS Category"], undefined);
assert.equal(orphanReport["Doppler assessment"], undefined, "a saved Doppler answer cannot identify a current assessable lesion");
assert.match(orphanReport["Unresolved US observations"], /parenchym.*(?:assessable lesion|reconcil)/i);
for (const input of [{ ...unilocular, us_solid_component: "papillary_4_plus" },
  { ...vascularLesion, us_color_score: "3" }, { ...unilocular, us_inner_wall: "irregular", us_solid_component: "none" }]) {
  const old = ORADS.compute(input);
  assert.equal(old["O-RADS Category"], undefined, JSON.stringify(old));
  assert.equal(old["Malignancy Risk"], undefined);
}

// A numeric score requires an applicable target or the explicit technical indication
// for US 0. The peritoneal observation is independently reportable in every case.
for (const [observation, description] of [
  [{ us_ascites: ascites }, ascitesPresent],
  [{ us_peritoneal_nodules: nodules }, nodulePresent],
  [{ us_ascites: "qualifying_cause_uncertain" }, fluidField.opts.find(({ value }) => value === "qualifying_cause_uncertain").label],
]) {
  for (const reason of ["us_technical", "us_expected_not_seen"]) {
    const incomplete = { ...exam, ...observation, study_complete: reason };
    assert.equal(fluidField.showIf(incomplete), true);
    assert.equal(noduleField.showIf(incomplete), true);
    const result = ORADS.compute(incomplete);
    assert.match(result["O-RADS Category"], /US 0\b/);
    assert.ok(result["Peritoneal findings"].includes(description));
    assert.match(result.Management, /repeat ultrasound|repeat US/i);
    assert.match(result.Management, /MRI/);
    assert.equal(result["Malignancy Risk"], undefined);
    assert.doesNotMatch(result.Management, /oncolog/i);
  }
  for (const reason of ["us_not_applicable", "us_indeterminate", "no", ""]) {
    const result = ORADS.compute({ ...exam, ...observation, study_complete: reason });
    assert.equal(result["O-RADS Category"], undefined);
    assert.equal(result["Malignancy Risk"], undefined);
    assert.ok(Object.values(result).some(text => String(text).includes(description)));
    if (reason === "us_not_applicable") assert.match(result.Assessment, /not applicable/i);
  }
}
const onlyVisualized = ORADS.compute({ ...exam, study_complete: "us_one_visualized", us_finding: "simple_ovarian_cyst", us_size: 8 });
assert.match(onlyVisualized["O-RADS Category"], /US 2\b/);
assert.match(onlyVisualized.Management, /12 months/i);
assert.match(onlyVisualized["Exam scope"], /visualized ovary/i);
investigateLow(ORADS.compute({ ...exam, study_complete: "us_one_visualized", us_finding: "simple_ovarian_cyst",
  us_size: 8, us_peritoneal_nodules: nodules }), 2, nodulePresent);
for (const result of [simpleCyst(4, ""), simpleCyst(5, "")]) {
  assert.match(result["O-RADS Category"], /US 2\b/);
  assert.match(result.Management, /confirm menopausal status/i);
  assert.doesNotMatch(result.Management, /no routine|12 months/i);
}
for (const [fluid, nodularity] of [["", ""], ["uncertain", "none"], ["", "other_cause"]]) {
  const result = simpleCyst(8, "", fluid, nodularity);
  assert.match(result["O-RADS Category"], /US 2\b/);
  assert.equal(result["Morphology malignancy risk"], "<1%");
  assert.ok(result["Peritoneal findings"]);
  assert.match(result.Management, /assess|clarify/i);
  assert.doesNotMatch(result.Management, /oncolog/i);
  conditionalCystPlan(result, /12 months/i);
}
// MRI continues to use its own pre-existing completeness control.
const oldMRI = ORADS.compute({ modality: "mri", study_complete: "no" });
assert.match(oldMRI["O-RADS Category"], /MRI 0\b/);
const completeness = ORADS.fields.find(field => field.id === "study_complete");
function visibleCompleteness(modality) {
  return completeness.opts.filter(option => !option.showIf || option.showIf({ modality })).map(option => option.value);
}
assert.deepEqual(visibleCompleteness("mri"), ["yes", "no"]);
assert.deepEqual(new Set(visibleCompleteness("us")), new Set(["yes", "us_one_visualized", "us_technical",
  "us_expected_not_seen", "us_not_applicable", "us_indeterminate"]));
for (const status of visibleCompleteness("us").filter(status => status !== "yes")) {
  deferred(ORADS.compute({ modality: "mri", study_complete: status, mri_finding: "normal" }));
}

const physiologicField = ORADS.fields.find(field => field.id === "us_physiologic_pattern");
const patterns = Object.fromEntries(physiologicField.opts.map(({ value, label }) => [value, label]));
assert.match(patterns.follicle, /unilocular.*anechoic.*smooth/i);
assert.match(patterns.corpus_luteum, /thick.wall.*circumferential peripheral flow and no internal flow/i);
assert.match(ORADS.info.text, /Category 1: Normal ovary with no lesion at any menopausal status/i);
function verifyNormal(input) {
  const result = ORADS.compute(input);
  assert.match(result["O-RADS Category"], /US 1\b/);
  assert.equal(result["Malignancy Risk"], "N/A");
  assert.match(result.Management, /no routine imaging/i);
}
for (const menopause of ["", "premenopausal", "postmenopausal"]) {
  verifyNormal({ ...exam, us_finding: "no_lesion", us_menopausal: menopause });
  deferred(ORADS.compute({ ...exam, us_finding: "normal", us_menopausal: menopause }));
}
for (const pattern of ["follicle", "corpus_luteum"]) {
  const typical = { ...exam, us_finding: "physiologic", us_physiologic_pattern: pattern, us_menopausal: "premenopausal", us_size: 3 };
  verifyNormal(typical);
  // The older color-score question did not identify where lesion flow was seen.
  deferred(ORADS.compute({ ...typical, us_color_score: "lesion_3" }));
  for (const discordant of [{ us_menopausal: "postmenopausal" }, { us_menopausal: "" }, { us_size: "" },
    { us_size: 3.01 }, { us_physiologic_pattern: "uncertain" }, { us_solid_component: "qualified_pp_4_plus" }]) {
    deferred(ORADS.compute({ ...typical, ...discordant }));
  }
}

const establishedLow = [
  cyst("unilocular", "none", "smooth", "9.99"),
];
const eligible = [
  cyst("unilocular", "none", "smooth", "10"),
  cyst("multilocular", "none", "smooth", "10"),
  cyst("unilocular", "none", "irregular_lt3", "8"),
  cyst("multilocular", "none", "irregular_lt3", "8"),
  cyst("unilocular", "qualified_pp_1_3", "", "8"),
  cyst("unilocular", "qualified_solid", "", "8"),
  ...["1", "2"].map(color => ({ ...cyst("multilocular", "qualified_solid", "", "8"), us_color_score: "lesion_" + color })),
  ...["1", "2", "3"].map(color => solid("smooth", color)),
];
// Table p. 1 and the algorithm distinguish two from ≥3 locules and broad/diffuse
// from refractive shadowing. An explained observation and a negative examination
// have the same morphology decision; either qualifying unexplained finding can escalate.
function checkPeritonealDecisions(morphology, grade) {
  for (const observations of [{}, { us_ascites: "qualifying_other_cause" }, { us_peritoneal_nodules: "other_cause" }]) {
    const clear = ORADS.compute({ ...exam, ...morphology, ...observations });
    assert.ok(clear["O-RADS Category"]?.startsWith("O-RADS US " + grade + " - "), JSON.stringify([morphology, clear]));
  }
  for (const [observations, label] of [[{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
    const result = ORADS.compute({ ...exam, ...morphology, ...observations });
    if (grade === 2) investigateLow(result, 2, label);
    else highRisk(result, label);
  }
}
for (const cs of ["2", "4"]) {
  for (const [size, bi, multi] of [[8, 2, cs === "2" ? 3 : 4],
    [9.99, 2, cs === "2" ? 3 : 4], [10, 3, 4], [10.01, 3, 4]]) {
    for (const [count, grade] of [["bilocular", bi], ["multilocular_3_plus", multi]]) {
      checkPeritonealDecisions({ ...cyst(count, "none", "smooth", size), us_color_score: "lesion_" + cs }, grade);
    }
  }
  for (const [observations, observed] of [[{}, ""], [{ us_ascites: "qualifying_other_cause" }, "confirmed separate cause"],
    [{ us_peritoneal_nodules: "other_cause" }, "confirmed separate cause"],
    [{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
    const legacy = ORADS.compute({ ...exam, ...cyst("multilocular", "none", "smooth", 8), us_color_score: "lesion_" + cs, ...observations });
    assert.equal(legacy["O-RADS Category"], undefined, JSON.stringify(legacy));
    assert.equal(legacy["Malignancy Risk"], undefined);
    const message = Object.values(legacy).join(" ");
    assert.match(message, /locul/i);
    if (observed) assert.ok(message.includes(observed), message);
  }
}
for (const us_color_score of ["2", "3"]) {
  for (const [us_shadowing, grade] of [["broad_diffuse", 3], ["edge_only", 4], ["no", 4], ["uncertain", 4]]) {
    checkPeritonealDecisions({ ...solid("smooth", us_color_score), us_shadowing }, grade);
  }
  for (const us_shadowing of ["yes", ""]) {
    const morphology = { ...solid("smooth", us_color_score), us_shadowing };
    pendingGrade(ORADS.compute({ ...exam, ...morphology }), /US 3 or 4/);
    highRisk(ORADS.compute({ ...exam, ...morphology, us_peritoneal_nodules: nodules }), nodulePresent);
  }
}
for (const us_shadowing of ["broad_diffuse", "edge_only", "no", "yes"]) {
  checkPeritonealDecisions({ ...solid("smooth", "1"), us_shadowing }, 3);
  checkPeritonealDecisions({ ...solid("smooth", "4"), us_shadowing }, 5);
}
// A current diagnostic examination with two plausible observed features takes
// the higher of those two categories. Unrecorded descriptors do not establish either.
for (const [size, color, grade] of [[8, "2", 3], [8, "4", 4], [10, "2", 4]]) {
  checkPeritonealDecisions({ ...cyst("septated_count_uncertain", "none", "smooth", size), us_color_score: "lesion_" + color }, grade);
}
const papillaryDoubt = cyst("unilocular", "qualified_pp_uncertain", "", 8);
checkPeritonealDecisions(papillaryDoubt, 5);
assert.match(Object.values(ORADS.compute({ ...exam, ...papillaryDoubt })).join(" "), /higher.risk|higher.*category/i);
for (const morphology of [solid("", "1"), { ...solid("smooth", ""), us_shadowing: "broad_diffuse" },
  { ...cyst("multilocular_3_plus", "", "smooth", 8), us_color_score: "lesion_3" }]) {
  const pending = ORADS.compute({ ...exam, ...morphology });
  pendingGrade(pending, /US 3 or 5|at least US 3|US 3 or higher/i);
  assert.doesNotMatch(pending["Morphology assessment"], /\b4\b/);
  highRisk(ORADS.compute({ ...exam, ...morphology, us_peritoneal_nodules: nodules }), nodulePresent);
}
const uncertainShadow = { ...exam, ...solid("smooth", "2"), us_shadowing: "uncertain" };
const technical = ORADS.compute({ ...uncertainShadow, study_complete: "us_technical", us_peritoneal_nodules: nodules });
assert.match(technical["O-RADS Category"], /US 0\b/);
assert.equal(technical["Malignancy Risk"], undefined);
assert.ok(technical["Peritoneal findings"].includes(nodulePresent));
assert.doesNotMatch(technical.Management, /oncolog/i);
const unknownPeritoneum = ORADS.compute({ ...uncertainShadow, us_peritoneal_nodules: "uncertain" });
pendingGrade(unknownPeritoneum, /US 4 on morphology/);

checkPeritonealDecisions(cyst("unilocular", "qualified_nonpapillary", "", 8), 4);
for (const count of ["bilocular", "multilocular_3_plus", "multilocular"]) {
  for (const [cs, grade] of [["2", 4], ["3", 5]]) {
    checkPeritonealDecisions({ ...cyst(count, "qualified_nonpapillary", "", 8), us_color_score: "lesion_" + cs }, grade);
  }
}

const independentlyHigh = [
  cyst("unilocular", "qualified_pp_4_plus", "", "8"),
  ...["3", "4"].map(color => ({ ...cyst("multilocular", "qualified_solid", "", "8"), us_color_score: "lesion_" + color })),
  solid("irregular", "1"),
  solid("smooth", "4"),
  solid("", "4"), // Smooth CS 4 and irregular at any color score both independently establish US 5.
];

for (const [positive, observed] of [[{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
  function assess(morphology, range) {
    return ORADS.compute({ ...exam, ...morphology, ...positive, us_morphology_baseline: range });
  }
  for (const finding of ["no_lesion", "physiologic", "normal"]) {
    for (const menopause of ["", "premenopausal", "postmenopausal"]) {
      const target = { ...exam, ...positive, us_finding: finding, us_menopausal: menopause,
        ...(finding === "physiologic" && { us_size: 3, us_physiologic_pattern: "follicle" }) };
      for (const range of [undefined, "us3_4", "eligible_baseline", "high_baseline"]) {
        const input = { ...target, us_morphology_baseline: range };
        const result = ORADS.compute(input);
        if (finding === "no_lesion" || (finding === "physiologic" && menopause === "premenopausal")) {
          investigateLow(result, 1, observed);
        } else {
          deferred(result);
          assert.ok(result.Error.includes(observed));
          assert.match(result.Error, /other causes/i);
        }
      }
    }
  }
  for (const [size, status, score] of [[3, "premenopausal", 1], [3, "postmenopausal", 2],
    [3.01, "", 2], [5, "", 2], [8, "premenopausal", 2], [9.99, "postmenopausal", 2]]) {
    investigateLow(assess({ us_finding: "simple_ovarian_cyst", us_size: size, us_menopausal: status }), score, observed);
  }
  // At ≤3 cm the missing menopausal status really does leave US 1 versus US 2 unresolved.
  const uncertainCohort = assess({ us_finding: "simple_ovarian_cyst", us_size: 3 });
  assert.equal(uncertainCohort["O-RADS Category"], undefined);
  assert.ok(Object.values(uncertainCohort).some(text => String(text).includes(observed)));
  for (const morphology of establishedLow) {
    investigateLow(assess(morphology), 2, observed);
  }
  for (const morphology of [...eligible, ...independentlyHigh]) {
    highRisk(assess(morphology), observed);
  }

  for (const historical of [undefined, "us2", "us3_4", "eligible_baseline", "high_baseline"]) {
    // Every source row for a ≥10 cm unilocular non-simple cyst is US 3, 4 or 5.
    // No old score can supply its component/wall, but all give 5 with this positive criterion.
    highRisk(assess(cyst("unilocular", "", "", 10), historical), observed);
    const smooth = cyst("unilocular", "none", "smooth", 8);
    const low = assess(smooth, historical);
    investigateLow(low, 2, observed);
    if (historical) assert.ok(low["Historical morphology entry"], "retain prior input separately from current morphology");
    const leftoverColor = assess({ ...smooth, us_color_score: "lesion_3" }, historical);
    assert.ok(Object.values(leftoverColor).join(" ").includes(observed));
    if (leftoverColor["O-RADS Category"]) investigateLow(leftoverColor, 2, observed);
    else {
      assert.equal(leftoverColor["Malignancy Risk"], undefined);
      assert.doesNotMatch(leftoverColor.Management || "", /oncolog/i);
      assert.match(Object.values(leftoverColor).join(" "), /reconcil|doppler|vascular|flow|color score/i);
    }
    const clear = ORADS.compute({ ...exam, ...cyst("unilocular", "", "", 10), us_morphology_baseline: historical });
    assert.equal(clear["O-RADS Category"], undefined);
    assert.equal(clear["Malignancy Risk"], undefined);

    const contradiction = assess({ ...cyst("unilocular", "qualified_pp_1_3", "", 8), us_solid_contour: "smooth" }, historical);
    assert.equal(contradiction["O-RADS Category"], undefined);
    assert.equal(contradiction["Malignancy Risk"], undefined);
    const observations = Object.values(contradiction).join(" ");
    assert.ok(observations.includes(observed));
    assert.match(observations, /papillar/i);
    assert.match(observations, /reconcil|conflict|disagree|inconsisten/i);
  }
}
// The confirmed ≥80% solid branch has only US 3/4/5 source rows. Each independently
// qualifying peritoneal observation therefore fixes US 5 even with all three secondary
// descriptors absent. A historical unqualified primary did not establish the same threshold.
const primaryChoices = ORADS.fields.find(field => field.id === "us_finding").opts;
assert.equal(primaryChoices.some(({ value }) => value === "solid"), false, "the historical solid primary is not a current examination answer");
const confirmedSolid = primaryChoices.find(({ value }) => value === "solid_confirmed");
assert.match(confirmedSolid?.label || "", /(?:≥|at least)\s*80%/i);
assert.match(confirmedSolid.label, /exclud.*blood products.*dermoid/i);
const solidTarget = { us_finding: "solid_confirmed", us_size: 8 };
for (const [observations, label] of [[{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
  const result = ORADS.compute({ ...exam, ...solidTarget, ...observations });
  highRisk(result, label);
  assert.match(result.Lesion, /solid/i);
  assert.match(result.Lesion, /8\s*cm/i);
  assert.match(result["Morphology assessment"], /US 3, 4 or 5/);
  const previous = ORADS.compute({ ...exam, ...solidTarget, ...observations, us_finding: "solid" });
  assert.equal(previous["O-RADS Category"], undefined);
  assert.ok(Object.values(previous).join(" ").includes(label));
  const technical = ORADS.compute({ ...exam, ...solidTarget, ...observations, study_complete: "us_technical" });
  assert.match(technical["O-RADS Category"], /US 0\b/);
  assert.ok(technical["Peritoneal findings"].includes(label));
  assert.doesNotMatch(technical.Management, /oncolog/i);
  const absent = ORADS.compute({ ...exam, ...observations, study_complete: "us_not_applicable" });
  assert.equal(absent["O-RADS Category"], undefined);
  assert.match(absent.Assessment, /not applicable/i);
}
// Contour, Doppler score and shadowing describe a lesion. None measures its solid
// proportion or excludes clot/dermoid contents. Changing only the primary answer
// demonstrates which examination actually established the ACR solid-lesion definition.
for (const [features, observations, observed, currentGrade] of [
  [{ us_solid_contour: "smooth" }, { us_peritoneal_nodules: nodules }, nodulePresent, 5],
  [{ us_solid_contour: "smooth", us_color_score: "lesion_2", us_shadowing: "broad_diffuse" }, { us_ascites: ascites }, ascitesPresent, 5],
  [{ us_solid_contour: "irregular" }, {}, "", 5],
  [{ us_color_score: "lesion_4" }, {}, "", 5],
  [{ us_solid_contour: "smooth", us_color_score: "lesion_2", us_shadowing: "broad_diffuse" }, {}, "", 3],
  [{ us_solid_contour: "smooth", us_color_score: "lesion_2", us_shadowing: "no" }, {}, "", 4],
]) {
  const input = { ...exam, ...solidTarget, ...features, ...observations };
  const current = ORADS.compute(input);
  assert.match(current["O-RADS Category"], new RegExp("US " + currentGrade + "\\b"));
  if (currentGrade === 5) highRisk(current, observed);
  for (const us_morphology_baseline of [undefined, "high_baseline"]) {
    const pending = ORADS.compute({ ...input, us_finding: "solid", us_morphology_baseline });
    assert.equal(pending["O-RADS Category"], undefined, JSON.stringify(pending));
    assert.equal(pending["Malignancy Risk"], undefined);
    assert.equal(pending["Morphology malignancy risk"], undefined);
    assert.match([pending.Assessment, pending.Management].join(" "), /confirm|reselect/i);
    assert.match(pending.Management, /(?:≥|at least)\s*80%/i);
    assert.doesNotMatch(pending.Management, /oncolog|surveillance|no routine imaging/i);
    if (observed) {
      assert.ok(pending["Peritoneal findings"]?.includes(observed));
      assert.match(pending.Management, /investigat.*other causes|evaluat.*peritoneal|peritoneal.*evaluat/i);
    }
  }
}
for (const observations of [{}, { us_ascites: "qualifying_other_cause" }, { us_peritoneal_nodules: "uncertain" }]) {
  const pending = ORADS.compute({ ...exam, ...solidTarget, ...observations });
  pendingGrade(pending, /US 3, 4 or 5/);
  assert.doesNotMatch(pending.Management, /oncolog/i);
}
// The ACR morphology row is fixed even if the cause of fluid or nodules is unresolved.
// The reported grade is final only after determining whether the peritoneal criterion applies.
for (const [grade, morphology] of [
  [3, cyst("unilocular", "none", "smooth", 10)], [3, cyst("unilocular", "none", "smooth", 10.01)],
  [3, cyst("unilocular", "none", "irregular_lt3", 8)],
  [4, cyst("multilocular", "none", "irregular_lt3", 8)], [4, cyst("unilocular", "qualified_pp_1_3", "", 8)],
  [4, { ...cyst("multilocular", "qualified_solid", "", 8), us_color_score: "lesion_2" }],
  [3, solid("smooth", "1")], [4, { ...solid("smooth", "2"), us_shadowing: "no" }],
]) {
  for (const finding of [{ us_ascites: "qualifying_cause_uncertain" }, { us_peritoneal_nodules: "present_cause_uncertain" }]) {
    const pending = ORADS.compute({ ...exam, ...morphology, ...finding });
    pendingGrade(pending, new RegExp("US " + grade + " on morphology\\b"));
    assert.doesNotMatch(pending["Morphology assessment"], /range|[345] (?:to|or) [345]/i);
    assert.match(pending["Lesion management"], grade === 3 ? /gynecologist evaluation.*if US 3.*within 6 months/i : /involve gynecologic oncology.*consultation.*for US 5.*protocol imaging/i);
  }
  const clear = ORADS.compute({ ...exam, ...morphology });
  assert.ok(clear["O-RADS Category"]?.startsWith("O-RADS US " + grade + " -"), JSON.stringify([morphology, clear]));
  assert.equal(clear["Malignancy Risk"], grade === 3 ? "1% to <10%" : "10% to <50%");
  if (grade === 3) assert.match(clear.Management, /gynecolog.*if not surgically excised.*within 6 months/i);
  else assert.match(clear.Management, /gynecologic oncology consultation|gynecologic oncologist/i);
  highRisk(ORADS.compute({ ...exam, ...morphology, us_ascites: ascites }), ascitesPresent);
}
// These stored descriptions span two ACR rows. Clearing the peritoneal concern
// cannot establish locularity, the type of shadow, or the number of papillary projections.
for (const [morphology, possible, discriminator] of [
  [cyst("multilocular", "none", "smooth", 10), /US 3 or 4/, /locules/i],
  [{ ...solid("smooth", "2"), us_shadowing: "yes" }, /US 3 or 4/, /broad or diffuse.*artifact/i],
  [cyst("unilocular", "qualified_solid", "", 8), /US 4 or 5/, /papillary projections/i],
]) {
  const clear = ORADS.compute({ ...exam, ...morphology });
  pendingGrade(clear, possible);
  assert.match(clear.Management, discriminator);
}
for (const morphology of independentlyHigh) {
  for (const fluid of ["none", "uncertain"]) {
    const result = ORADS.compute({ ...exam, ...morphology, us_ascites: fluid });
    highRisk(result, fluidField.opts.find(({ value }) => value === fluid).label);
    assert.match(Object.values(result).join(" "), /independently|morphology alone/i);
  }
}
// These actual grouped records cannot distinguish an ovarian lesion from a
// typical hydrosalpinx, confirm classic features or select the appropriate follow-up.
for (const [size, menopause] of [["", "postmenopausal"], [8, "postmenopausal"], [8, "premenopausal"], [11, "postmenopausal"]]) {
  for (const [obs, label] of [[{}, "No peritoneal"], [{ us_ascites: "qualifying_other_cause" }, "confirmed separate cause"],
    [{ us_ascites: ascites }, ascitesPresent], [{ us_peritoneal_nodules: nodules }, nodulePresent]]) {
    for (const old of [undefined, "us2", "us3_4", "high_baseline"]) {
      const result = ORADS.compute({ ...exam, ...obs, us_finding: "classic_benign", us_size: size, us_menopausal: menopause, us_morphology_baseline: old });
      assert.equal(result["O-RADS Category"], undefined, JSON.stringify(result));
      assert.equal(result["Malignancy Risk"], undefined);
      assert.equal(result["Morphology malignancy risk"], undefined);
      assert.ok(result["Peritoneal findings"]?.includes(label), JSON.stringify(result));
      assert.match([result.Assessment, result.Management].join(" "), /subtype|characteriz|specific lesion|descriptors/i);
      assert.doesNotMatch(result.Management, /no (routine |imaging )?follow-up|in (?:6|12) months|referral to gynecologic oncologist/i);
      if (size === "") assert.doesNotMatch(result.Lesion || "", /\b0 cm/);
    }
  }
}
console.log("O-RADS ultrasound sources and calculator agree on simple cyst boundaries, US 0 observations and morphology-dependent peritoneal decisions.");
