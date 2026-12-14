import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDocument, version, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import "./register-jsx-loader.mjs";

const { ORADS } = await import("../src/components/calculators/ORADS.jsx");
const cdn = "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/";
const compact = text => text.normalize("NFKC").replace(/\s+/gu, "");
const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
assert.equal(version, lock.packages["node_modules/pdfjs-dist"].version);
assert.equal(version, "4.10.38");

async function checkPdf(file, length, digest, passages, checkLayout) {
  const response = await fetch(new URL(file, cdn), { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, file);
  assert.equal(response.headers.get("content-type")?.split(";")[0], "application/pdf", file);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, length, file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, file);
  const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS });
  const located = {};
  try {
    const pdf = await task.promise;
    for (const [page, claims] of Object.entries(passages)) {
      const { items } = await (await pdf.getPage(Number(page))).getTextContent();
      const text = compact(items.map(item => item.str).join(" "));
      for (const claim of claims) assert.ok(text.includes(compact(claim)), file + " p. " + page + " " + claim);
      if (checkLayout) located[page] = checkLayout(items, Number(page), pdf.numPages);
    }
  } finally {
    await task.destroy();
  }
  console.log(file, "pages", Object.keys(passages).join(", "), "SHA-256", digest);
  return located;
}

const simple = { modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst" };
const current = { ...simple, us_simple_applicability: "applicable", us_simple_morphology: "confirmed_v2022_no_septa" };
const clear = { us_ascites: "none", us_peritoneal_nodules: "none" };
const evaluate = (us_size, us_menopausal, observations = clear) => ORADS.compute({ ...current, us_size, us_menopausal, ...observations });
function category(report, expected) {
  assert.match(report["O-RADS Category"] ?? "", new RegExp("O-RADS US " + expected + "\\b"), JSON.stringify(report));
}
function pending(report) {
  assert.equal(report["O-RADS Category"], undefined, JSON.stringify(report));
  assert.equal(report["Malignancy Risk"], undefined);
}

// Coordinates are PDF points on p. 1 (origin at lower left). The postmenopausal
// surveillance cell spans both size bands above 3 and below 10 cm.
function checkTable(items) {
  function cell(left, right, bottom, top) {
    return compact(items.filter(({ transform: [, , , , x, y] }) =>
      left <= x && x < right && bottom <= y && y < top).map(item => item.str).join(" "));
  }
  const classicSmall = cell(149, 403, 493, 511);
  const classicExtraovarian = cell(149, 403, 474, 491);
  const classicLarge = cell(149, 403, 460, 470);
  assert.equal(classicSmall, compact("Typical benign ovarian lesion (see “Classic Benign Lesions” table) <10 cm"));
  assert.equal(classicExtraovarian, compact("Typical benign extraovarian lesion (see “Classic Benign Lesions” table) Any size"));
  assert.equal(classicLarge, compact("Typical benign ovarian lesion (see “Classic Benign Lesions” table), ≥10 cm"));
  const pre = (lo, hi) => cell(403, 508, lo, hi);
  const post = (lo, hi) => cell(508, 588, lo, hi);
  assert.equal(pre(675, 697).toLowerCase(), "pre-menopausal");
  assert.equal(post(675, 697).toLowerCase(), "post-menopausal");
  assert.equal(cell(40, 65, 652, 660), "0");
  assert.equal(cell(149, 403, 650, 666), compact("Lesion features relevant for risk stratification cannot be accurately characterized due to technical factors"));
  assert.equal(cell(403, 588, 650, 666), compact("Repeat US study or MRI"));
  assert.equal(cell(40, 65, 240, 250), "5");
  assert.equal(cell(70, 148, 236, 244), compact("[≥50%]"));
  assert.equal(cell(149, 403, 265, 274), compact("Unilocular cyst, ≥4 pps, any size, any CS"));
  assert.equal(cell(149, 403, 254, 263), compact("Bi- or multilocular cyst with solid component(s), any size, CS 3–4"));
  assert.equal(cell(149, 403, 242, 250), compact("Solid lesion, ± shadowing, smooth, any size, CS 4"));
  assert.equal(cell(149, 403, 230, 238), compact("Solid lesion, irregular, any size, any CS"));
  assert.equal(cell(149, 403, 217, 226), compact("Ascites and/or peritoneal nodules††"));
  assert.equal(cell(32, 588, 57, 64), compact("†† Not due to other malignant or non-malignant etiologies; specifically, must consider other etiologies of ascites in categories 1–2."));
  assert.equal(cell(403, 588, 246, 254), compact("Imaging: Per gyn-oncologist protocol"));
  assert.equal(cell(403, 588, 237, 245), compact("Clinical: Gyn-oncologist"));
  assert.equal(cell(150, 295, 562, 610), "Simplecyst");
  assert.equal(cell(40, 65, 620, 630), "1");
  assert.equal(cell(149, 403, 613, 638), compact("No ovarian lesion Physiologic cyst: follicle (≤3 cm) or corpus luteum (typically ≤3 cm)"));
  assert.equal(cell(403, 588, 613, 638), "None");
  assert.equal(cell(40, 65, 536, 546), "2");
  const twelve = "Follow-up US in 12 months*";
  const actions = new Map([
    [compact("N/A (see follicle)"), [1, /no (?:routine |imaging )?follow-up|no routine imaging/i]],
    ["None", [2, /no (?:routine |imaging )?follow-up|no routine imaging/i]],
    [compact(twelve), [2, /(?:US|ultrasound) in 12 months/i]],
  ]);
  const sharedPost = post(562, 594);
  assert.equal(sharedPost, compact(twelve));
  for (const [label, y1, y2, left, right, sizes] of [
    ["≤3 cm", 596, 607, pre(596, 607), post(596, 607), [2.99, 3]],
    [">3 cm to 5 cm", 579, 591, pre(579, 591), sharedPost, [3.01, 5]],
    [">5 cm but <10 cm", 564, 574, pre(564, 574), sharedPost, [5.01, 8, 9.99]],
  ]) {
    assert.equal(cell(295, 403, y1, y2), compact(label));
    for (const [status, source] of [["premenopausal", left], ["postmenopausal", right]]) {
      assert.ok(actions.has(source), "Unrecognized management cell for " + status + " " + label);
      const [grade, action] = actions.get(source);
      for (const size of sizes) {
        const report = evaluate(size, status);
        category(report, grade);
        assert.match(report.Management, action);
      }
    }
  }
  // The adjacent non-simple row includes incomplete septations. Its shared
  // 6-month management cell applies across both menopausal columns.
  assert.equal(cell(149, 295, 534, 559),
    compact("Unilocular, smooth, non–simple cyst (internal echoes and/or incomplete septations)"));
  assert.equal(cell(295, 403, 523, 531), compact(">3 cm but <10 cm"));
  assert.equal(cell(403, 588, 523, 531), compact("Follow-up US in 6 months*"));
  assert.equal(cell(40, 65, 425, 435), "3");
  assert.equal(cell(70, 148, 420, 427), compact("[1 – <10%]"));
  assert.equal(cell(149, 400, 447, 453), compact("Uni- or bilocular cyst, smooth, ≥10 cm"));
  assert.ok(cell(403, 588, 435, 458).includes(compact("If not surgically excised, consider follow-up US within 6 months")));
  assert.ok(cell(403, 588, 408, 433).includes(compact(
    "If solid, may consider US specialist (if available) or MRI (with O-RADS MRI score)")));
  assert.equal(cell(403, 588, 399, 406), compact("Clinical: Gynecologist"));
  assert.equal(cell(149, 403, 393, 400), compact("Solid lesion, shadowing, smooth, any size, CS 2–3"));
  assert.equal(cell(40, 65, 327, 335), "4");
  assert.equal(cell(70, 148, 319, 326), compact("[10 – <50%]"));
  assert.equal(cell(149, 403, 280, 288), compact("Solid lesion, non-shadowing Smooth, any size, CS 2–3"));
  assert.equal(cell(149, 295, 312, 330), compact("Unilocular cyst with solid component(s)"));
  assert.equal(cell(296, 403, 310, 330), compact("<4 pps or solid component(s) not considered a pp; any size"));
  assert.equal(cell(149, 295, 292, 309), compact("Bi- or multilocular cyst with solid component(s)"));
  assert.equal(cell(296, 403, 292, 309), compact("Any size, CS 1–2"));
  const imagingOptions = cell(403, 588, 324, 348);
  for (const option of ["US specialist (if available)", "MRI (with O–RADS MRI score)", "Per gyn–oncologist protocol"])
    assert.ok(imagingOptions.includes(compact(option)));
  assert.equal(cell(403, 588, 297, 313), compact("Clinical: Gynecologist with gyn–oncologist consultation or solely by gyn–oncologist"));
  for (const size of [10, 10.01]) {
    for (const status of ["premenopausal", "postmenopausal", ""]) {
      const report = evaluate(size, status);
      category(report, 3);
      assert.match(report.Management, /gynecolog/i);
      assert.match(report.Management, /if not (?:surgically )?excised.*within 6 months/i);
    }
  }
  return {
    smallGrade: Number(cell(40, 65, 536, 546)),
    largeGrade: Number(cell(40, 65, 425, 435)),
    highGrade: Number(cell(40, 65, 240, 250)),
    largeFrom: Number(classicLarge.match(/≥(\d+)cm$/u)[1]),
    largePlanMonths: Number(cell(403, 588, 435, 458).match(/within(\d+)months/i)[1]),
  };
}

// Separate each p. 2 descriptor and management cell so a nearby row cannot
// satisfy a check for a different subtype or menopausal stage.
function checkClassicTable(items) {
  const cell = (left, right, bottom, top) => compact(items.filter(({ transform: [, , , , x, y] }) =>
    left <= x && x < right && bottom <= y && y < top).map(item => item.str).join(" "));
  const check = (region, claims) => {
    const contents = cell(...region);
    for (const claim of claims) assert.ok(contents.includes(compact(claim)), "ACR classic table: " + claim);
    return contents;
  };

  check([120, 330, 665, 700], ["follow-up exam, use other lexicon descriptors"]);
  const suggestive = check([330, 590, 665, 700], ["overall assessment is uncertain", "consider follow-up US within 3 months"]);
  check([120, 330, 545, 610], ["Unilocular cyst, no internal vascularity", "Reticular pattern", "Retractile clot"]);
  const hemorrhagicPre = check([330, 590, 612, 655], ["Premenopausal:", "≤5 cm: None", ">5 cm but <10 cm: Follow-up US in 2–3 months"]);
  const hemorrhagicEarly = check([330, 590, 556, 612], ["Early postmenopausal (<5 years)", "<10 cm, options to confirm include",
    "Follow-up US in 2–3 months", "US specialist", "MRI"]);
  check([330, 590, 505, 556], ["Late postmenopausal (≥5 years)", "recategorize using other lexicon descriptors"]);
  check([120, 330, 423, 490], ["≤3 locules", "no internal vascularity", "with shadowing",
    "Hyperechoic lines and dots", "Floating echogenic spherical structures"]);
  const dermoid = check([330, 590, 423, 490], ["≤3 cm: May consider follow-up US in 12 months",
    ">3 cm but <10 cm: If not surgically excised, follow-up US in 12 months"]);
  check([120, 330, 310, 365], ["≤3 locules", "no internal vascularity", "ground glass echoes", "smooth inner walls"]);
  const endometriomaPre = check([330, 590, 365, 405], ["Premenopausal:", "<10 cm: If not surgically excised, follow-up US in 12 months"]);
  const endometriomaPost = check([330, 590, 280, 365], ["Postmenopausal:", "<10 cm and initial exam", "Follow–up US in 2–3 months",
    "US specialist", "MRI", "Then, if not surgically excised, recommend follow-up US in 12 months"]);
  check([120, 330, 215, 245], ["Simple cyst separate from the ovary"]);
  check([330, 590, 215, 245], ["Imaging: None", "Clinical: Gynecologist"]);
  check([120, 330, 173, 210], ["ovary at margin or suspended", "conforms to adjacent pelvic organs"]);
  check([120, 330, 116, 160], ["fluid–filled tubular structure", "Incomplete septation(s)", "Endosalpingeal folds"]);
  check([330, 590, 116, 210], ["Imaging: None", "Clinical: Gynecologist"]);
  return {
    suggestiveMonths: Number(suggestive.match(/within(\d+)months/i)[1]),
    hemorrhagicNoFollowupThrough: Number(hemorrhagicPre.match(/≤(\d+)cm:None/u)[1]),
    hemorrhagicInterval: hemorrhagicEarly.match(/(\d+–\d+)months/)[1],
    dermoidOptionalThrough: Number(dermoid.match(/≤(\d+)cm/u)[1]),
    dermoidMonths: Number(dermoid.match(/in(\d+)months/i)[1]),
    endometriomaPreMonths: Number(endometriomaPre.match(/in(\d+)months/i)[1]),
    endometriomaPostMonths: Number(endometriomaPost.match(/in(\d+)months/i)[1]),
    endometriomaTableConfirmationBelow: Number(endometriomaPost.match(/<(\d+)cmandinitialexam/i)[1]),
    endometriomaConfirmationInterval: endometriomaPost.match(/(\d+–\d+)months/)[1],
  };
}

const [committeeSource, assessmentSource] = await Promise.all([
  checkPdf("https://x-ray.ca/wp-content/uploads/2026/02/O-RADS.pdf", 12102440,
    "b13e8a7f75e22a15aff31130a5669bc14b7f6b37c36d2c5f7b388144112beb50",
    { 1: ["O-RADS US v2022: An Update from the American College of Radiology’s Ovarian-Adnexal Reporting and Data System US Committee",
      "Lori M. Strachowski", "Priyanka Jha", "Catherine H. Phillips", "Misty M. Blanchette Porter",
      "Wouter Froyman", "Phyllis Glanc", "Yang Guo", "Maitray D. Patel", "Caroline Reinhold",
      "Elizabeth J. Suh-Burgmann", "Dirk Timmerman", "Rochelle F. Andreotti",
      "Radiology 2023; 308(3):e230685", "https://doi.org/10.1148/radiol.230685"],
      3: ["determine menopausal status that is unknown or cannot be de- termined by using a patient age of 50 years or older"],
      6: ["Table 1: Summary of Major Updates to the Governing",
        "When menopausal status is uncertain or uterus absent, use age ≥50 years to manage per the postmenopausal category"],
      10: ["Incomplete septations do not contribute to the nomenclature for cyst locularity."],
      14: ["The follow-up interval is decreased to 6 months for unilocular nonsimple smooth cysts >3 cm but <10 cm",
        "regardless of meno- pausal status."],
      15: ["when a suspected endometrioma of ≤10 cm is first detected after menopause"],
      16: ["with US within 6 months if not surgically excised", "O-RADS US 3 lesions may be managed by gynecol- ogy"],
      21: ["Figure 18:"] },
    (items, page, pageCount) => {
      assert.equal(pageCount, 23);
      if (page === 15) {
        const confirmation = compact(items.filter(({ transform: [, , , , x, y] }) =>
          x >= 300 && x < 550 && y >= 195 && y < 236).map(item => item.str).join(" "));
        const details = confirmation.match(/suspectedendometriomaof≤(\d+)cmisfirstdetectedaftermenopause.*repeatUSin(\d+–\d+)months.*re-evaluationbyaUSspecialist.*MRIexamination.*toconfirmthe/u);
        assert.ok(details, "committee article p. 15, postmenopausal endometrioma confirmation locator");
        return { confirmThrough: Number(details[1]), confirmationInterval: details[2] };
      }
      if (page !== 21) return;
      // Printed Figure 18 caption, in PDF points from the lower-left corner.
      const caption = compact(items.filter(({ transform: [, , , , x, y] }) =>
        x >= 80 && x < 550 && y >= 140 && y < 225).map(item => item.str).join(" "));
      assert.ok(caption.startsWith("Figure18:"), "committee article p. 21, Figure 18 caption");
      assert.ok(caption.includes(compact("cysts with numerous papillary projections (four or more)")));
      const ascitesRule = caption.split(".").find(sentence => sentence.includes(compact("presence of ascites")));
      assert.match(ascitesRule, /ascites.*notattributabletoanothercause.*coexistentO-RADSUS3–5lesion.*warrantinganO-RADSUS5score/i);
      assert.ok(caption.includes(compact("When either ascites or peritoneal nodules are seen with an O-RADS US 1 or 2 lesion, other causes must be considered.")),
        "Figure 18 explicitly applies the other-cause assessment to each finding with US 1/2");
      return {
        investigateOtherCauses: /(?:investigat|evaluat|consider|assess).*other.*caus/i,
        upgrade: /gynecologic oncologist.*imaging.*oncology protocol/i,
      };
    }),
  checkPdf("O-RADS--Ultrasound-v2022-Assessment-Categories.pdf", 260436,
    "bf1bb1ef9c181db59357bd0ecb0c0f3c4d65886618ffb49755fafef613df2ddb",
    { 1: ["cannot be accurately characterized due to technical factors Repeat US study or MRI",
      "must consider other etiologies of ascites in categories 1–2",
      "Shadowing: must be diffuse or broad to qualify; excludes refractive artifact",
      "if uncertain or uterus surgically absent, use age >50 years (early = >50 yrs but <55 yrs, late = ≥55 yrs)",
      "Imaging: Per gyn-oncologist protocol Clinical: Gyn-oncologist",
      "Typical benign ovarian lesion (see “Classic Benign Lesions” table) <10 cm",
      "Typical benign extraovarian lesion (see “Classic Benign Lesions” table) Any size",
      "Typical benign ovarian lesion (see “Classic Benign Lesions” table), ≥10 cm"],
      2: ["O-RADS™ US v2022 — Classic Benign Lesions", "Excludes vascularity in walls or intervening septation(s)",
        "If stable, consider US follow-up at 24 months from initial exam, then as clinically indicated.",
        "increased risk of malignancy in endometriomas following menopause and those present greater than 10 years."] },
    (items, page) => page === 1 ? checkTable(items) : checkClassicTable(items)),
  checkPdf("O-RADS-Ultrasound-v2022-Governing-Concepts.pdf", 152505,
    "93f746a69e0fcfc960af1afa8facff5da21cc9760bbfde496109baf57353738d",
    { 1: ["lesions involving (or suspected to involve) the ovaries and/or fallopian tubes, and paraovarian cysts, when the intent is to stratify risk of malignancy",
      "when O-RADS does not apply include (but are not limited to): pelvic inflammatory disease, ectopic pregnancy, torsion of a normal ovary, and those lesions clearly identified as non-ovarian/non-tubal in origin",
      "Most nonvisualized and all absent ovaries are classified as “O-RADS: not applicable”",
      "when ovarian visualization is expected based on the indication for the exam but is not seen",
      "In cases of multiple or bilateral lesions, each lesion should be separately characterized, and management driven by the lesion with the highest O-RADS score.",
      "Separate recommendations should be provided when management of one lesion is independent of the other.",
      "Some O-RADS US management recommendations include the involvement of a physician whose practice includes a focus on ultrasound assessment of adnexal lesions",
      "The postmenopausal category is defined as amenorrhea ≥1 year",
      "If uncertain or the uterus is absent, manage as per the postmenopausal status if age is >50",
      "When uncertain about feature selection, (eg, smooth versus irregular, color score, etc.) use the higher risk category to score the lesion.",
      "average risk and no acute symptoms"] }),
  checkPdf("O-RADS-Ultrasound-v2022-Lexicon.pdf", 226627,
    "965f0bc8f92fb71968b55c042e7f7494b8baa507bbc3558ecfc834c0fbc593d9",
    { 1: ["Cystic lesion with a single locule (no complete septa)", "Simple cyst: anechoic and smooth inner walls",
        "Non-simple cyst: smooth inner walls and internal echoes or incomplete septa",
        "Maximum diameter Largest diameter regardless of the plane in which it is obtained",
        "Lesion with at least 80% solid tissue (based on echogenicity and echotexture)"],
      2: ["Focal wall or septal thickening < 3 mm in height", "Focal wall thickening or solid tissue arising from cyst wall/septation that protrudes into cyst cavity ≥ 3 mm in height",
        "Excludes blood products and dermoid cyst contents",
        "Papillary projection As above and surrounded by fluid on 3 sides Number important for risk stratification (< 4 vs. ≥ 4)",
        "Numeric overall subjective assessment of lesion vascularity on color or power Doppler",
        "Does not include flow in surrounding ovarian parenchyma"],
      3: ["pouch of Douglas and below uterine fundus when anteverted/anteflexed", "between uterus and urinary bladder when retroverted/retroflexed",
        "beyond pouch of Douglas or cul-de-sac and above uterine fundus when anteverted/anteflexed",
        "anterior/superior to uterus when retroverted/retroflexed", "peritoneal lining or along the serosal surface of bowel"] }),
  checkPdf("O-RADS-Ultrasound-v2022-Report-Template.pdf", 279818,
    "5fdc5adf3f2a0416d077240aec794b37e4e4ac76f3338cfc5f6d09d9d3090f7d",
    { 1: ["Ascites: [None / Small / Moderate / Large] Peritoneal nodules: [None / Present]"],
      2: ["Ovary/ovaries not seen (O-RADS 0 uncommon)",
        "incomplete due to technical factors. As the indication for this exam requires ovarian visualization, recommend [repeat US examination / MRI evaluation]."],
      5: ["O-RADS 3 Management (surveillance parameters are optional; for unexplained ascites or peritoneal nodules, upgrade to O-RADS 5.)",
        "3, low risk. If not surgically excised, consider US follow-up within 6 months."],
      6: ["Premenopausal > 5 cm but <10cm or Postmenopausal >3 cm but <10cm 2, almost certainly benign. Recommend US follow-up in 12 months or sooner as clinically indicated."],
      7: ["5, high risk. Recommend referral to gyn-oncologist for imaging recommendations and clinical management."] }),
]);

const usHelp = ORADS.info.text.split(/^MRI\s*\(/m)[0].split("\n");
const categoryHelp = grade => usHelp.find(line => new RegExp("Category " + grade + "\\b", "i").test(line)) || "";
assert.match(categoryHelp(0), /technic/i);
assert.match(categoryHelp(1), /normal ovar(?:y|ies)/i);
assert.match(categoryHelp(1), /physiolog|follicle/i);
assert.doesNotMatch(categoryHelp(1), /normal premenopausal ovar/i);
for (const [grade, low, high] of [[3, 1, 10], [4, 10, 50]]) {
  assert.match(categoryHelp(grade), new RegExp(low + "%?\\s*(?:to|[-–−])\\s*(?:<|less than)\\s*" + high + "%", "i"));
}
const fluidField = ORADS.fields.find(field => field.id === "us_ascites");
const noduleField = ORADS.fields.find(field => field.id === "us_peritoneal_nodules");
const choice = ORADS.fields.find(field => field.id === "us_finding").opts.find(option => option.value === current.us_finding);
assert.match(choice?.label, /simple ovarian cyst/i);
const septationField = ORADS.fields.find(field => field.id === "us_simple_morphology");
const trueSimpleChoice = septationField?.opts.find(option => option.value === current.us_simple_morphology);
for (const criterion of [/ovarian origin/i, /single anechoic locule/i, /smooth thin inner wall/i,
  /no complete or incomplete septations/i, /no solid tissue/i, /no internal Doppler flow/i]) {
  assert.match(trueSimpleChoice?.label ?? "", criterion);
}
const diameterPrompt = ORADS.fields.find(field => field.id === "us_size");
assert.match([diameterPrompt.label, diameterPrompt.subLabel, septationField.subLabel].join(" "), /largest.*diameter.*cm/i);
assert.ok(fluidField?.showIf(current) && noduleField?.showIf(current), "separate peritoneal answers on the current ultrasound");
const instructions = [fluidField.subLabel, fluidField.helpText].join(" ");
assert.match(instructions, /anteverted.{0,250}(?:above|superior to) the fundus/i);
assert.match(instructions, /retroverted.{0,250}anterior and superior to the uterus/i);
assert.match([noduleField.subLabel, noduleField.helpText].join(" "), /peritoneal lining.*(?:serosa|bowel)/i);

// Applicability is a separate clinical decision, including on a technically limited exam.
const scopeField = ORADS.fields.find(field => field.id === "us_simple_applicability");
assert.ok(scopeField?.showIf(simple), "scope must be selectable before the first grade");
const diagnosticSimpleOption = scopeField.opts.find(option => option.value === "applicable");
assert.ok(diagnosticSimpleOption.showIf(simple));
assert.match(diagnosticSimpleOption.label, /confirm.*current target.*ovarian cyst.*diagnostic examination.*malignancy risk/i);
assert.doesNotMatch(diagnosticSimpleOption.label, /expected|unseen|not visualized/i);
const unseenOvaryOption = scopeField.opts.find(option => option.value === "technical_expected_ovary");
assert.ok(!unseenOvaryOption.showIf(simple));
assert.ok(unseenOvaryOption.showIf({ ...simple, study_complete: "us_simple_technical" }));
assert.ok(!diagnosticSimpleOption.showIf({ ...simple, study_complete: "us_simple_technical" }));
pending(evaluate(8, "premenopausal", { ...clear, us_simple_applicability: "technical_expected_ovary" }));
const eligibleEightCm = evaluate(8, "premenopausal");
category(eligibleEightCm, 2);
assert.match(eligibleEightCm.Management, /follow.up ultrasound in 12 months/i);
assert.equal(scopeField.showIf({ ...simple, us_finding: "multilocular" }), false);
assert.equal(scopeField.showIf({ ...simple, modality: "mri" }), false);
const positive = { us_peritoneal_nodules: "unexplained" };
for (const [value, label] of [["pid", /pelvic inflammatory disease/i], ["ectopic", /ectopic pregnancy/i],
  ["normal_ovary_torsion", /torsion of (?:a |the )?normal ovary/i], ["nonovarian_nontubal", /non.?ovarian.*non.?tubal/i],
  ["other_inapplicable", /other/i]]) {
  assert.match(scopeField.opts.find(option => option.value === value)?.label, label);
  for (const study_complete of ["yes", "us_simple_technical"]) {
    const excluded = ORADS.compute({ ...simple, study_complete, us_size: 10, ...positive, us_simple_applicability: value });
    pending(excluded);
    assert.match(excluded.Assessment, /not applicable/i);
    assert.match(excluded["Peritoneal findings"], /nodules.*no other identified cause/i);
    assert.equal(excluded["Conditional cyst plan"], undefined);
    assert.equal(excluded["Morphology malignancy risk"], undefined);
    assert.doesNotMatch(excluded.Management || "", /(?:6|12) months|oncology protocol/i);
  }
}
const excludedHistory = ORADS.compute({ ...simple, us_simple_applicability: "ectopic", us_size: 8, peritoneal: "present" });
pending(excludedHistory);
assert.match(excludedHistory["Peritoneal findings"], /earlier.*ascites or nodules/i);
assert.doesNotMatch(excludedHistory.Management || "", /6 months|12 months|oncology protocol/i);
for (const status of [undefined, "uncertain", "unrecognized"]) {
  const unchecked = ORADS.compute({ ...simple, us_simple_applicability: status, us_size: 10, ...positive });
  pending(unchecked);
  assert.match(unchecked.Assessment + " " + unchecked.Management, /applicab|scope|eligib|appropriate for O-RADS/i);
  assert.match(unchecked["Peritoneal findings"], /nodules.*no other identified cause/i);
}
const otherAdnexal = ORADS.compute({ ...simple, us_size: 10, us_simple_applicability: "other_adnexal", ...positive });
pending(otherAdnexal);
assert.match(scopeField.opts.find(option => option.value === "other_adnexal")?.label, /paraovarian|tubal/i);
assert.match(otherAdnexal.Management, /(?:applicable|appropriate|other).*(?:adnexal|O-RADS).*pathway/i);
assert.match(otherAdnexal["Peritoneal findings"], /nodules.*no other identified cause/i);

// The standalone table glossary and Governing Concept 4 govern the age fallback.
// Their threshold differs from the committee publication at exactly 50 years.
const fallback = { ...current, ...clear, us_size: 5, us_menopausal: "uncertain_or_uterus_absent" };
const ageField = ORADS.fields.find(field => field.id === "us_simple_age");
assert.ok(ageField?.showIf(fallback), "age guide on current uncertain-menopause/absent-uterus choice");
const menopauseField = ORADS.fields.find(field => field.id === "us_menopausal" && (!field.showIf || field.showIf(fallback)));
const visibleOptions = menopauseField.opts.filter(option => !option.showIf || option.showIf(fallback));
assert.ok(visibleOptions.some(option => option.value === fallback.us_menopausal));
const guidance = [menopauseField.subLabel, menopauseField.helpText, ageField.label, ageField.subLabel, ageField.helpText,
  ...visibleOptions.map(option => option.label)].filter(Boolean).join(" ");
assert.match(guidance, /(?:amenorrhea|no (?:menstrual )?periods?).{0,60}(?:≥|at least).{0,5}(?:1 year|12 months)|(?:≥|at least).{0,5}(?:1 year|12 months).{0,60}(?:amenorrhea|without (?:menstrual )?periods?)/i);
assert.match(guidance, /(?:over|older than|greater than|>)\s*50/i);
assert.match(guidance, /(?:absent|removed).*uterus|uterus.*(?:absent|removed)|hysterectomy/i);
for (const status of ["", "premenopausal", "postmenopausal"]) {
  assert.equal(ageField.showIf({ ...fallback, us_menopausal: status }), false);
}
for (const age of [49.99, 50, "", "unrecorded", 50.01, 52]) {
  const report = ORADS.compute({ ...fallback, us_simple_age: age });
  category(report, 2);
  if (Number(age) > 50) assert.match(report.Management, /(?:US|ultrasound) in 12 months/i);
  else if (age !== 50) {
    assert.match(report.Management, /confirm|clarify|determine|need/i);
    assert.doesNotMatch(report.Management, /in 12 months|no routine imaging/i);
  }
}
const fiftyAtThree = ORADS.compute({ ...fallback, us_size: 3, us_simple_age: "50" });
const fiftyAtFive = ORADS.compute({ ...fallback, us_size: 5, us_simple_age: "50" });
for (const report of [fiftyAtThree, fiftyAtFive]) {
  const menopausalAssessment = report["Menopausal assessment"];
  assert.match(menopausalAssessment, /(?:standalone|assessment table|governing concepts).*(?:>\s*50|greater than 50)/i);
  assert.match(menopausalAssessment, /committee (?:update|publication).*(?:≥\s*50|50 (?:years )?or older|at least 50)/i);
  assert.match(report.Management, /confirm menopausal status/i);
}
pending(fiftyAtThree);
assert.match(fiftyAtThree["Morphology assessment"], /US 1 if a premenopausal follicle; US 2 if postmenopausal/i);
assert.match(fiftyAtThree.Management, /neither category requires routine imaging follow-up/i);
category(fiftyAtFive, 2);
actionFor(fiftyAtFive.Management, /(?:US|ultrasound) in 12 months/i, /if postmenopausal/i);
actionFor(fiftyAtFive.Management, /no routine imaging follow-up/i, /if premenopausal/i);
const threeAfterFifty = ORADS.compute({ ...fallback, us_size: 3, us_simple_age: "50.01" });
category(threeAfterFifty, 2);
assert.match(threeAfterFifty.Management, /no routine imaging follow-up/i);
const oldAge = { ...clear, us_simple_age: 52 };
assert.match(evaluate(5, "premenopausal", oldAge).Management, /no routine imaging/i);
assert.match(evaluate(5, "", oldAge).Management, /confirm menopausal status/i);

for (const historical of [{}, { peritoneal: "none" }, { peritoneal: "present" }, { us_peritoneal: "other_cause" }]) {
  for (const unresolved of [{}, { us_ascites: "none" }, { us_peritoneal_nodules: "none" },
    { us_ascites: "qualifying_cause_uncertain", us_peritoneal_nodules: "none" }]) {
    const report = evaluate(10, "", { ...historical, ...unresolved });
    pending(report);
    assert.match(Object.values(report).join(" "), /ascites|peritoneal|nodules/i);
    assert.match(report["Morphology assessment"], /US 3\b/);
    assert.match(report.Management, /peritoneal|ascites|nodules/i);
    assert.match(report["Conditional cyst plan"], /if.*gynecolog/i);
    assert.match(report["Conditional cyst plan"], /if not (?:surgically )?excised.*within 6 months/i);
    assert.doesNotMatch(report.Management, /^(?:follow.up |refer.*oncolog)/i);
  }
  category(evaluate(10, "", { ...historical, ...clear }), 3);
  for (const [positive, observation] of [[{ us_ascites: "qualifying_unexplained" }, /ascites/i],
    [{ us_peritoneal_nodules: "unexplained" }, /nodul/i]]) {
    const high = evaluate(10, "", { ...historical, ...positive });
    category(high, 5);
    assert.match(Object.values(high).join(" "), observation);
    assert.match(high.Management, /(?:referral|refer).*gynecologic oncolog/i);
    assert.match(high.Management, /imaging.*(?:oncolog.*protocol|protocol.*oncolog)/i);
    assert.equal(high["Conditional cyst plan"], undefined);
    const low = evaluate(8, "premenopausal", { ...historical, ...clear, ...positive });
    if (positive.us_peritoneal_nodules) {
      pending(low);
      assert.match(low["Morphology assessment"], /US 2\b/);
    } else {
      category(low, 2);
      assert.equal(low["Morphology malignancy risk"], "<1%");
    }
    assert.equal(low["Malignancy Risk"], undefined);
    assert.match(low.Management, /(?:investigat|evaluat|consider|clarif).*?(?:other causes?|attribution|cause of)/i);
    assert.match(low["Conditional cyst plan"], /if.*(?:independently|separately).*US\s*2.*(?:US|ultrasound) in 12 months/i);
    assert.ok(Object.keys(low).indexOf("Management") < Object.keys(low).indexOf("Conditional cyst plan"));
  }
}
category(evaluate(10, "", { us_ascites: "qualifying_other_cause", us_peritoneal_nodules: "none" }), 3);
category(evaluate(10, "", { us_ascites: "qualifying_other_cause", us_peritoneal_nodules: "unexplained" }), 5);
// A single otherwise unexplained nodule qualifies with US 3 morphology (template p. 5).
// At US 1/2, Figure 18 first calls for consideration of other causes. Preserve the
// morphology separately until the relationship to that low-risk finding is resolved.
for (const [size, grade] of [[3, 1], [8, 2]]) {
  const assessNodules = value => evaluate(size, "premenopausal", {
    us_ascites: "none", us_peritoneal_nodules: value,
    ...(value === "lesion_attributed" ? { us_lesion_number: "1", us_nodule_target: "1" } : {}),
  });
  const independent = assessNodules("other_cause");
  category(independent, grade);
  assert.match([independent.Management, independent["Separate peritoneal care"]].join(" "), /(?:manage|evaluat).*separate cause/i);
  assert.equal(independent["Conditional cyst plan"], undefined);
  assert.match(independent.Management, grade === 2 ? /12 months/i : /no routine imaging/i);
  for (const value of [undefined, "uncertain", "unexplained", "present_cause_uncertain", "lesion_attributed"]) {
    const report = assessNodules(value);
    pending(report);
    assert.match(report["Morphology assessment"], new RegExp("US " + grade + "\\b"));
    assert.match(report["Peritoneal findings"], /nodules/i);
    if (value === "lesion_attributed") {
      assert.match(report.Management, /specialist|oncolog/i);
      assert.match(report.Management, /reconcil|recharacteriz/i);
    }
    if (grade === 2) assert.match(report["Conditional cyst plan"], /if.*US 2.*12 months/i);
  }
}
// The table footnote and Figure 18 require an action for each anomaly. Merely
// listing a finding among the observations cannot satisfy its management check.
const consider = /investigat|evaluat|consider|clarif|determine|assess/i;
const independent = /(?:manag|evaluat|address|continue).*separate cause/i;
function actionFor(management, observation, action) {
  assert.ok(management.split(/[.!?]+/u).some(sentence => observation.test(sentence) && action.test(sentence)),
    "Missing " + observation + " action " + action + " in " + management);
}
for (const [fluid, nodules, fluidAction, noduleAction] of [
  ["qualifying_unexplained", "unexplained", consider, consider],
  ["qualifying_unexplained", "lesion_attributed", consider, /specialist/i],
  ["qualifying_cause_uncertain", "other_cause", consider, independent],
  ["qualifying_other_cause", "present_cause_uncertain", independent, consider],
  ["qualifying_other_cause", "other_cause", independent, independent],
]) {
  const report = evaluate(8, "premenopausal", { us_ascites: fluid, us_peritoneal_nodules: nodules,
    us_lesion_number: "1", us_nodule_target: nodules === "lesion_attributed" ? "1" : "" });
  assert.match(report["Peritoneal findings"], /ascites.*nodules/i);
  const independentCauses = fluid === "qualifying_other_cause" && nodules === "other_cause";
  if (!independentCauses) assert.equal(report["Malignancy Risk"], undefined);
  if (nodules === "other_cause") category(report, 2);
  else {
    pending(report);
    assert.match(report["Morphology assessment"], /US 2\b/);
  }
  const peritonealCare = [report.Management, report["Separate peritoneal care"]].join(" ");
  actionFor(peritonealCare, /ascites/i, fluidAction);
  actionFor(peritonealCare, /nodules/i, noduleAction);
  if (independentCauses) {
    assert.match(report.Management, /12 months/i);
    assert.equal(report["Conditional cyst plan"], undefined);
  } else assert.match(report["Conditional cyst plan"], /if.*US 2.*12 months/i);
}
const attributedHigh = evaluate(10, "", { us_ascites: "none", us_peritoneal_nodules: "lesion_attributed", us_lesion_number: "1", us_nodule_target: "1" });
category(attributedHigh, 5);
assert.match(attributedHigh.Management, /referr?al.*oncolog.*imaging.*protocol/i);
const managementContext = /average.risk.*without acute symptoms/i;
const smallCystUnknownMenopause = evaluate(3, "");
pending(smallCystUnknownMenopause);
assert.match(smallCystUnknownMenopause.Management, /neither category requires routine imaging follow.up/i);
assert.match(smallCystUnknownMenopause["Management context"], managementContext);
const unknownMenopause = evaluate(4, "");
category(unknownMenopause, 2);
assert.match(unknownMenopause.Management, /confirm menopausal status/i);
assert.doesNotMatch(unknownMenopause.Management, /in 12 months|no routine imaging/i);
// Enter through the same visible radio options and clearing rules used by the form.
// A technically limited exam need never assert a complete study, a simple cyst or its size.
function setField(state, id, value) {
  // Existing vectors that give an unnumbered assessment its first number keep
  // its current target. The explicit new-target route has its own cases below.
  if (id === "us_lesion_number" && value && ORADS.fields.find(field => field.id === "us_first_lesion_number")?.showIf(state)) {
    const staged = setField(state, "us_first_lesion_number", value);
    return setField(staged, "us_first_lesion_action", "assign_current");
  }
  const field = ORADS.fields.find(field => field.id === id && (!field.showIf || field.showIf(state)));
  assert.ok(field, id + " is hidden for " + JSON.stringify(state));
  if (field.type === "radio") {
    assert.ok(field.opts.some(option => option.value === value && (!option.showIf || option.showIf(state))),
      id + "=" + value + " is unreachable from " + JSON.stringify(state));
  } else {
    assert.equal(field.type, "number");
  }
  const cleared = typeof field.clearOnChange === "function" ? field.clearOnChange(state, value) : field.clearOnChange;
  return { ...state, ...Object.fromEntries((cleared || []).map(key => [key, ""])),
    ...field.updatesOnChange?.(state, value), [id]: value };
}
// The reviewed PDF cells supply the thresholds and intervals used by these
// executable comparisons. Enter via the actual form eligibility callback.
function checkClassicRuntime(scoring, management, article, peritoneal) {
  const enter = (subtype, details = []) => {
    const state = [
      ["modality", "us"], ["study_complete", "yes"], ["us_finding", "classic_benign"],
      ["us_classic_subtype", subtype], ["us_classic_confidence", "typical"], ...details,
      ["us_ascites", "none"], ["us_peritoneal_nodules", "none"],
      ["us_simple_applicability", "diagnostic_adnexal"],
    ].reduce((draft, [field, value]) => setField(draft, field, value), {});
    assert.equal(state.us_scope_decision_target?.diagnosticEligibility, true);
    return state;
  };
  const follow = months => new RegExp("(?:US|ultrasound).*" + months + " months", "i");
  const confirmation = interval => new RegExp(
    interval.replace("–", "[–-]") + " months.*(?:US|ultrasound) specialist.*MRI", "i");
  const noFollowUp = /no (?:routine )?(?:imaging|follow.up)/i;
  const premenopausal = ["us_menopausal", "premenopausal"];
  const postmenopausal = ["us_menopausal", "postmenopausal"];

  for (const [size, action] of [
    [management.hemorrhagicNoFollowupThrough, noFollowUp],
    [management.hemorrhagicNoFollowupThrough + 0.01, follow(management.hemorrhagicInterval)],
  ]) {
    const report = ORADS.compute(enter("hemorrhagic", [premenopausal, ["us_size", String(size)]]));
    category(report, scoring.smallGrade);
    assert.match(report.Management, action);
  }
  const early = enter("hemorrhagic", [postmenopausal, ["us_size", "8"], ["us_classic_postmenopause", "early"]]);
  const selected = ORADS.compute(setField(early, "us_classic_confirmation_plan", "mri"));
  category(selected, scoring.smallGrade);
  assert.match(selected.Management, confirmation(management.hemorrhagicInterval));
  assert.match(selected["Selected confirmation plan"], /MRI with an O-RADS MRI score/i);
  const late = ORADS.compute(setField(early, "us_classic_postmenopause", "late"));
  pending(late);
  assert.match(late.Management, /reassess.*lexicon/i);
  const suggestive = ORADS.compute(setField(early, "us_classic_confidence", "suggestive"));
  pending(suggestive);
  assert.match(suggestive.Management, follow(management.suggestiveMonths));

  for (const menopause of [premenopausal, postmenopausal]) {
    const dermoid = size => ORADS.compute(enter("dermoid", [menopause, ["us_size", String(size)]]));
    const optional = dermoid(management.dermoidOptionalThrough);
    const surveillance = dermoid(management.dermoidOptionalThrough + 0.01);
    category(optional, scoring.smallGrade);
    category(surveillance, scoring.smallGrade);
    assert.match(optional.Management, /may consider/i);
    assert.match(optional.Management, follow(management.dermoidMonths));
    assert.match(surveillance.Management, /if not (?:surgically )?excised/i);
    assert.match(surveillance.Management, follow(management.dermoidMonths));
  }
  for (const subtype of ["paraovarian", "peritoneal_inclusion", "hydrosalpinx"]) {
    const report = ORADS.compute(enter(subtype));
    category(report, scoring.smallGrade);
    assert.match(report.Management, noFollowUp);
  }

  const preEndometrioma = ORADS.compute(enter("endometrioma", [premenopausal, ["us_size", "8"]]));
  category(preEndometrioma, scoring.smallGrade);
  assert.match(preEndometrioma.Management, follow(management.endometriomaPreMonths));
  assert.doesNotMatch(preEndometrioma.Management, confirmation(management.endometriomaConfirmationInterval));

  // The standalone table controls the grade at the cutoff. The committee
  // article retains a separate diagnostic confirmation option at that size.
  assert.equal(management.endometriomaTableConfirmationBelow, scoring.largeFrom);
  assert.equal(article.confirmThrough, scoring.largeFrom);
  function checkIndependentClinicalCare(text) {
    const clinical = text.search(/Gynecologist evaluation\./i);
    const imaging = text.search(confirmation(article.confirmationInterval));
    const surveillance = text.search(new RegExp(
      "once confirmed, if not surgically excised, consider follow-up ultrasound within " + scoring.largePlanMonths + " months", "i"));
    assert.ok(clinical >= 0 && clinical < imaging && imaging < surveillance,
      "US 3 gynecology evaluation is independent of confirmation and optional surveillance");
  }
  for (const size of [scoring.largeFrom - 0.01, scoring.largeFrom, scoring.largeFrom + 0.01]) {
    let state = enter("endometrioma", [postmenopausal, ["us_size", String(size)]]);
    if (size <= article.confirmThrough) {
      state = setField(state, "us_classic_endometrioma_exam", "initial");
      state = setField(state, "us_classic_confirmation_plan", "mri");
    }
    const report = ORADS.compute(state);
    const confirmationRule = confirmation(size < scoring.largeFrom
      ? management.endometriomaConfirmationInterval : article.confirmationInterval);
    if (size <= article.confirmThrough) {
      assert.match(report.Management, confirmationRule);
      assert.match(report["Selected confirmation plan"], /MRI with an O-RADS MRI score/i);
    } else {
      assert.doesNotMatch(report.Management, confirmationRule);
      assert.equal(report["Selected confirmation plan"], undefined);
    }
    const annual = follow(management.endometriomaPostMonths);
    if (size < scoring.largeFrom) {
      category(report, scoring.smallGrade);
      assert.match(report.Management, annual);
      assert.ok(report.Management.search(confirmationRule) < report.Management.indexOf(management.endometriomaPostMonths + " months"));
    } else {
      category(report, scoring.largeGrade);
      assert.match(report.Management, /^Gynecologist evaluation\./i);
      if (size === article.confirmThrough) checkIndependentClinicalCare(report.Management);
      assert.match(report.Management, new RegExp(
        "if not (?:surgically )?excised.*within " + scoring.largePlanMonths + " months", "i"));
      assert.doesNotMatch(report.Management, annual);
    }
  }

  // Assessment table p. 1 footnote and Figure 18 apply to qualifying findings.
  // A combined selection alone cannot establish that qualification or a referral.
  const fromCombined = diameter => [
    ["modality", "us"], ["study_complete", "yes"], premenopausal,
    ["us_finding", "unilocular"], ["peritoneal", "present"], ["us_finding", "classic_benign"],
    ["us_classic_subtype", "dermoid"], ["us_classic_confidence", "typical"], ["us_size", String(diameter)],
    ["us_simple_applicability", "diagnostic_adnexal"],
  ].reduce((state, [id, value]) => setField(state, id, value), {});
  for (const fluid of ["nonqualifying", "qualifying_other_cause"]) {
    const observed = setField(setField(fromCombined(8), "us_ascites", fluid), "us_peritoneal_nodules", "uncertain");
    const report = ORADS.compute(observed);
    pending(report);
    assert.match(report["Morphology assessment"], new RegExp("O-RADS US " + scoring.smallGrade));
    assert.match(report["Earlier combined finding review"], /unverified.*clarify.*attribution/i);
    assert.doesNotMatch(JSON.stringify(report), /oncolog|US 5/i);
    const referral = setField(setField(observed, "us_prior_referral_reason", "nodules"), "us_prior_referral_target", "1");
    const { ["Documented prior referral"]: documented, ...current } = ORADS.compute(referral);
    assert.match(documented, /gynecologic oncology.*peritoneal nodules.*lesion #1/i);
    assert.deepEqual(current, report);
    category(ORADS.compute(setField(observed, "us_peritoneal_nodules", "none")), scoring.smallGrade);
  }
  const reviewed = setField(setField(fromCombined(scoring.largeFrom), "us_ascites", "none"), "us_peritoneal_nodules", "none");
  category(ORADS.compute(reviewed), scoring.largeGrade);
  const elevated = ORADS.compute(setField(reviewed, "us_ascites", "qualifying_unexplained"));
  category(elevated, scoring.highGrade);
  assert.match(elevated.Management, peritoneal.upgrade);
  assert.equal(elevated["Documented prior referral"], undefined);
  const detour = [
    ["modality", "us"], ["study_complete", "yes"], postmenopausal,
    ["us_finding", "unilocular"], ["peritoneal", "present"], ["study_complete", "us_simple_technical"],
    ["us_simple_applicability", "technical_ovarian"], ["study_complete", "yes"],
    ["us_finding", "classic_benign"], ["us_classic_subtype", "hemorrhagic"],
    ["us_classic_confidence", "typical"], ["us_size", "8"], ["us_classic_postmenopause", "early"],
    ["us_simple_applicability", "diagnostic_adnexal"], ["us_ascites", "none"], ["us_peritoneal_nodules", "none"],
    ["us_classic_confirmation_plan", "interval_us"],
  ].reduce((state, [id, value]) => setField(state, id, value), {});
  const resolved = ORADS.compute(detour);
  category(resolved, scoring.smallGrade);
  assert.match(resolved.Management, confirmation(management.hemorrhagicInterval));
  assert.match(resolved["Selected confirmation plan"], follow(management.hemorrhagicInterval));
  assert.equal(resolved["Documented prior referral"], undefined);
  const documented = setField(setField(detour, "us_prior_referral_reason", "ascites"), "us_prior_referral_target", "4");
  const { ["Documented prior referral"]: prior, ...unchanged } = ORADS.compute(documented);
  assert.match(prior, /ascites.*lesion #4/i);
  assert.deepEqual(unchanged, resolved);
  console.log("Verified combined observations, documented history and independent current assessment.");

  for (const size of [8, scoring.largeFrom]) {
    const state = enter("dermoid", [postmenopausal, ["us_size", String(size)]]);
    for (const fluid of ["none", "nonqualifying", "qualifying_other_cause", "qualifying_unexplained"]) {
      const report = ORADS.compute(setField(state, "us_ascites", fluid));
      const escalates = size >= scoring.largeFrom && fluid === "qualifying_unexplained";
      category(report, escalates ? scoring.highGrade : size >= scoring.largeFrom ? scoring.largeGrade : scoring.smallGrade);
      const care = [report.Management, report["Separate peritoneal care"]].join(" ");
      if (escalates) assert.match(care, peritoneal.upgrade);
      else assert.doesNotMatch(care, /gynecologic oncologist/i);
      if (size < scoring.largeFrom && fluid === "qualifying_unexplained") {
        assert.match(care, peritoneal.investigateOtherCauses);
      }
    }
  }
  // Governing Concept 3 requires independent recommendations when indicated.
  // Exercise the actual lesion-number control to establish both targets.
  for (const diameter of [8, scoring.largeFrom]) {
    const entered = enter("endometrioma", [postmenopausal, ["us_size", String(diameter)]]);
    const numbered = setField(entered, "us_lesion_number", "1");
    const initial = setField(numbered, "us_classic_endometrioma_exam", "initial");
    const selected = setField(initial, "us_classic_confirmation_plan", "interval_us");
    const first = ORADS.compute(selected);
    const large = diameter >= scoring.largeFrom;
    const interval = large ? article.confirmationInterval : management.endometriomaConfirmationInterval;
    const surveillance = large
      ? new RegExp("gynecologist.*within " + scoring.largePlanMonths + " months", "i")
      : follow(management.endometriomaPostMonths);
    category(first, large ? scoring.largeGrade : scoring.smallGrade);
    assert.match(first.Management, confirmation(interval));
    assert.match(first.Management, surveillance);
    const separate = selectSimpleCyst(setField(selected, "us_lesion_number", "2"));
    const second = setField(setField(separate, "us_size", "3"), "us_simple_applicability", "applicable");
    const report = ORADS.compute(second);
    category(report, scoring.smallGrade);
    assert.equal(report["Assessed lesion number"], "2");
    assert.match(report.Management, noFollowUp);
    assert.equal(report["Selected confirmation plan"], undefined);
    const plan = report["Separate lesion follow-up"];
    assert.match(plan, new RegExp("lesion #1.*endometrioma.*" + diameter + " cm.*independent", "i"));
    assert.match(plan, confirmation(interval));
    assert.match(plan, surveillance);
    if (large) checkIndependentClinicalCare(plan);
    assert.ok(plan.includes("Selected confirmation plan: " + first["Selected confirmation plan"]));
    const followUpMonths = large ? scoring.largePlanMonths : management.endometriomaPostMonths;
    assert.ok(plan.search(confirmation(interval)) < plan.indexOf(followUpMonths + " months"));
    for (const field of ["us_ascites", "us_peritoneal_nodules"]) {
      const pendingFirst = ORADS.compute(setField(second, field, "uncertain"));
      const conditional = pendingFirst["Separate lesion conditional plan"];
      assert.match(conditional, /lesion #1.*endometrioma.*peritoneal/i);
      assert.match(conditional, confirmation(interval));
      assert.match(conditional, surveillance);
      if (large) {
        assert.match(conditional, new RegExp("US " + scoring.largeGrade + " by lesion morphology.*before assigning the final category", "i"));
        assert.match(conditional, /plan if peritoneal assessment confirms US 3/i);
        checkIndependentClinicalCare(conditional);
      }
      assert.doesNotMatch(conditional, /selected confirmation plan|gynecologic oncology referral/i);
      assert.equal(pendingFirst["Separate lesion follow-up"], undefined);
    }
    const revised = large ? setField(second, "us_ascites", "qualifying_unexplained")
      : setField(setField(second, "us_peritoneal_nodules", "lesion_attributed"), "us_nodule_target", "1");
    const changed = ORADS.compute(revised);
    assert.match(changed["Separate lesion referral"], large
      ? /lesion #1.*gynecologic oncology referral.*protocol imaging/i : /specialist.*lesion #1/i);
    assert.doesNotMatch(JSON.stringify(changed), /selected confirmation plan|within 6 months|in 12 months/i);
  }
  console.log("Verified independent management after numbered classic-to-simple lesion changes.");

  // The assessment table differentiates ovarian and extraovarian targets.
  // Governing Concept 3 still applies when a second lesion is incomplete.
  const ovarian = enter("endometrioma", [premenopausal, ["us_size", String(scoring.largeFrom)]]);
  const indicated = setField(ovarian, "us_ascites", "qualifying_unexplained");
  category(ORADS.compute(indicated), scoring.highGrade);
  const limited = setField(indicated, "study_complete", "us_simple_technical");
  for (const kind of ["technical_ovarian", "technical_tubal", "technical_paraovarian"]) {
    const selected = setField(limited, "us_simple_applicability", kind);
    const same = kind === "technical_ovarian";
    for (const state of [selected, setField(selected, "us_lesion_number", "2")]) {
      const report = ORADS.compute(state);
      category(report, 0);
      assert.match(report.Management, /repeat ultrasound or MRI/i);
      assert.match(report[same ? "Earlier lesion referral" : "Separate lesion referral"],
        /gynecologic oncology referral and protocol imaging/i);
      assert.equal(report[same ? "Separate lesion referral" : "Earlier lesion referral"], undefined);
      if (!same) assert.match(report["Separate lesion referral"], /earlier unnumbered lesion.*endometrioma/i);
    }
  }
  console.log("Verified lesion-specific recommendations across technical reassessment and numbering.");
  console.log("Verified executable classic benign subtype, menopause, confirmation, size, and peritoneal source vectors.");
}

checkClassicRuntime(assessmentSource[1], assessmentSource[2], committeeSource[15], committeeSource[21]);

function selectSimpleCyst(state) {
  return setField(setField(state, "us_finding", "simple_ovarian_cyst"),
    "us_simple_morphology", "confirmed_v2022_no_septa");
}
// Anechoic contents and one locule do not rule out an incomplete septum.
// Restored applicable answers and newly characterized lesions both require
// a current, explicit absence of complete and incomplete septations.
for (const [size, menopause, routineAction] of [
  ["4", "premenopausal", /no routine imaging follow-up/i],
  ["4", "postmenopausal", /ultrasound in 12 months/i],
  ["8", "premenopausal", /ultrasound in 12 months/i],
  ["8", "postmenopausal", /ultrasound in 12 months/i],
]) {
  const diagnosticDraft = [
    ["modality", "us"], ["study_complete", "yes"], ["us_finding", "simple_ovarian_cyst"],
    ["us_size", size], ["us_menopausal", menopause], ["us_ascites", "none"], ["us_peritoneal_nodules", "none"],
  ].reduce((state, [field, value]) => setField(state, field, value), {});
  const priorApplicable = { ...diagnosticDraft, us_simple_applicability: "applicable" };
  const missing = ORADS.compute(priorApplicable);
  pending(missing);
  assert.match(missing.Management, /septat/i);
  assert.equal(missing["Conditional cyst plan"], undefined);

  assert.ok(septationField.showIf(diagnosticDraft));
  const verified = setField(setField(diagnosticDraft, "us_simple_morphology", trueSimpleChoice.value),
    "us_simple_applicability", "applicable");
  const positiveReport = ORADS.compute(verified);
  category(positiveReport, 2);
  assert.match(positiveReport.Management, routineAction);

  for (const morphology of ["septations_present", "septations_uncertain"]) {
    const unchecked = setField(priorApplicable, "us_simple_morphology", morphology);
    const report = ORADS.compute(unchecked);
    pending(report);
    assert.match(report.Management, /septat/i);
    assert.match(report.Management, /non.simple|characteriz|reassess|confirm/i);
    assert.doesNotMatch(report.Management, /no routine imaging|(?:6|12) months/i);
    assert.equal(report["Conditional cyst plan"], undefined);
    const withNodules = ORADS.compute(setField(unchecked, "us_peritoneal_nodules", "unexplained"));
    pending(withNodules);
    assert.match(withNodules["Peritoneal findings"], /nodules.*no other identified cause/i);
    assert.equal(withNodules["Conditional cyst plan"], undefined);
  }
  pending(ORADS.compute({ ...verified, us_finding: "simple_cyst" }));
}
const freshUS = setField({}, "modality", "us");
const completeness = ORADS.fields.find(field => field.id === "study_complete");
const legacyIncomplete = completeness.opts.find(option => option.value === "no");
assert.ok(!legacyIncomplete || (legacyIncomplete.showIf && !legacyIncomplete.showIf(freshUS)),
  "a new ultrasound cannot bypass the technical and applicability decisions with a generic incomplete answer");
pending(ORADS.compute({ ...freshUS, study_complete: "no", us_peritoneal_nodules: "unexplained" }));
// Marking a restored exam diagnostic establishes neither the nature of the old
// combined peritoneal finding nor a malignancy-assessment target.
for (const numbered of [{}, { us_lesion_number: "1" }]) {
  const restored = { ...freshUS, study_complete: "no", us_finding: "unilocular", peritoneal: "present", ...numbered };
  const nowDiagnostic = setField(restored, "study_complete", "yes");
  assert.ok(!nowDiagnostic.us_finding);
  for (const state of [restored, structuredClone(nowDiagnostic)]) {
    const report = ORADS.compute(state);
    noLesionDirectedAdvice(report);
    assert.match(report["Peritoneal findings"], /earlier.*ascites or nodules/i);
    assert.doesNotMatch(report.Management, /referr?al.*oncol|imaging.*oncology protocol/i);
  }
  const relabelled = setField(nowDiagnostic, "us_finding", "unilocular");
  noLesionDirectedAdvice(ORADS.compute(relabelled));
  const partial = setField(relabelled, "us_ascites", "none");
  assert.match(ORADS.compute(partial)["Peritoneal findings"], /earlier.*ascites or nodules/i);
  const clearPair = ORADS.compute(setField(partial, "us_peritoneal_nodules", "none"));
  noLesionDirectedAdvice(clearPair);
  assert.match(clearPair["Peritoneal findings"], /no peritoneal fluid.*no peritoneal nodules/i);
  assert.match(clearPair["Peritoneal findings"], /supersede/i);
}
for (const us_finding of ["normal", "classic_benign", "unilocular", "multilocular", "solid"]) {
  const saved = { ...freshUS, study_complete: "no", us_finding };
  const report = ORADS.compute(saved);
  pending(report);
  assert.match(report.Management, /confirm|reassess/i);
  const excluded = ORADS.compute({ ...saved, us_simple_applicability: "ectopic" });
  pending(excluded);
  assert.match(JSON.stringify(excluded), /ectopic pregnancy/i);
  const limited = setField(saved, "study_complete", "us_simple_technical");
  category(ORADS.compute(setField(limited, "us_simple_applicability", "technical_tubal")), 0);
}
const technical = setField(freshUS, "study_complete", "us_simple_technical");
const technicalReviewField = ORADS.fields.find(field => field.id === "us_technical_scope_resolution");
function noTechnicalGrade(state) {
  const report = ORADS.compute(state);
  pending(report);
  assert.doesNotMatch([report.Management, report["Lesion management"]].join(" "), /repeat (?:US|ultrasound)(?: study)? or MRI/i);
  assert.equal(report["Conditional cyst plan"], undefined);
  return report;
}
// Diagnostic scope, or a review decision without an identified technical target,
// cannot establish the US 0 row. Include records saved by the previous form.
const diagnosticCyst = selectSimpleCyst(setField(freshUS, "study_complete", "yes"));
const diagnosed = setField(setField(diagnosticCyst, "us_simple_applicability", "applicable"), "us_peritoneal_nodules", "unexplained");
const nowLimited = setField(diagnosed, "study_complete", "us_simple_technical");
assert.ok(!nowLimited.us_simple_applicability);
assert.match(noTechnicalGrade(nowLimited)["Peritoneal findings"], /nodules.*no other identified cause/i);
for (const saved of [undefined, "applicable", "corrected_applicable", "diagnostic_corrected_applicable", "diagnostic_adnexal", "different_target_applicable", "separate_expected_ovary", "unknown"]) {
  noTechnicalGrade({ ...nowLimited, us_simple_applicability: saved });
}
const noTarget = setField(setField(technical, "us_peritoneal_nodules", "unexplained"), "us_simple_applicability", "no_assessable_target");
assert.ok(!technicalReviewField.showIf(noTarget));
for (const decision of ["corrected_applicable", "diagnostic_corrected_applicable", "different_target_applicable", "separate_expected_ovary"]) {
  assert.ok(!canSelectScope(noTarget, decision));
  const replayed = noTechnicalGrade({ ...noTarget, us_technical_scope_resolution: decision });
  assert.match(replayed["Peritoneal findings"], /nodules.*no other identified cause/i);
  actionFor(replayed.Management, /nodules/i, consider);
}
// Governing Concept 1 includes suspected tubal lesions and paraovarian cysts.
// The US 0 table row depends on technical inadequacy, without an ovarian size grade.
const technicalOption = completeness.opts.find(option => option.value === "us_simple_technical");
assert.match(technicalOption.label, /adnexal|tubal|fallopian|paraovarian/i);
assert.doesNotMatch(technicalOption.label, /simple (?:ovarian )?cyst only/i);
const findingField = ORADS.fields.find(field => field.id === "us_finding");
const sizeField = ORADS.fields.find(field => field.id === "us_size");
assert.ok(!findingField.showIf(technical) && !sizeField.showIf(technical));
for (const [scope, target] of [["technical_ovarian", /ovarian|ovary/i], ["technical_expected_ovary", /ovary.*expected|expected.*ovary/i],
  ["technical_tubal", /tubal|fallopian[ -]tube/i], ["technical_paraovarian", /paraovarian cyst/i]]) {
  const option = scopeField.opts.find(option => option.value === scope);
  assert.match(option?.label, target);
  const allowed = setField(technical, "us_simple_applicability", scope);
  const withFindings = setField(setField(allowed, "us_ascites", "qualifying_other_cause"), "us_peritoneal_nodules", "unexplained");
  for (const exam of [allowed, withFindings]) {
    const result = ORADS.compute(exam);
    category(result, 0);
    assert.match(result["Technical target"], target);
    assert.match(result.Management, /repeat (?:US|ultrasound).*MRI/i);
    assert.equal(result["Malignancy Risk"], undefined);
    assert.equal(result["Conditional cyst plan"], undefined);
    assert.doesNotMatch(result.Management, /6 months|12 months|oncology protocol/i);
  }
  // Assessment table row 0 and Governing Concepts 2–3 also apply when
  // the incomplete target came first and has no prior diagnostic record.
  const second = [
    ["us_first_lesion_number", "2"], ["us_first_lesion_action", "new_target"],
    ["study_complete", "yes"], ["us_finding", "simple_ovarian_cyst"], ["us_menopausal", "postmenopausal"],
    ["us_size", "3"], ["us_simple_morphology", "confirmed_v2022_no_septa"], ["us_simple_applicability", "applicable"],
    ["us_ascites", "none"], ["us_peritoneal_nodules", "none"],
  ].reduce((state, [id, value]) => setField(state, id, value), allowed);
  const separate = ORADS.compute(second);
  category(separate, 2);
  assert.match(separate.Management, /no routine imaging follow-up/i);
  assert.match(separate["Separate lesion follow-up"] ?? "", /O-RADS US 0.*repeat ultrasound or MRI/i);
  assert.doesNotMatch(separate["Separate lesion follow-up"], /lesion #2/i);

  const retained = ORADS.compute(withFindings);
  assert.match(retained["Peritoneal findings"], /ascites.*separate cause.*nodules.*no other identified cause/i);
  actionFor(retained.Management, /ascites/i, independent);
  actionFor(retained.Management, /nodules/i, consider);
  const diagnosticAgain = setField(withFindings, "study_complete", "yes");
  assert.ok(!diagnosticAgain.us_finding && !diagnosticAgain.us_simple_applicability);
  const diagnosticReport = ORADS.compute(diagnosticAgain);
  pending(diagnosticReport);
  assert.match(diagnosticReport["Peritoneal findings"], /nodules.*no other identified cause/i);
  const newlySimple = selectSimpleCyst(diagnosticAgain);
  pending(ORADS.compute({ ...newlySimple, us_size: "10", us_simple_applicability: scope }));
  assert.ok(option.showIf && !option.showIf(newlySimple), "technical eligibility cannot authorize ovarian size scoring");
}
// A new anatomical description does not resolve an explicit ectopic exclusion.
const firstTechnical = setField(setField(technical, "us_lesion_number", "1"), "us_simple_applicability", "ectopic");
for (const [number, decision, prior] of [["1", "corrected_applicable", /explicitly corrected/i],
  ["2", "different_target_applicable", /clinical pathway/i]]) {
  const current = setField(setField(firstTechnical, "us_lesion_number", number), "us_simple_applicability", "technical_tubal");
  pending(ORADS.compute(current));
  const reviewed = setField(current, "us_technical_scope_resolution", decision);
  const qualified = ORADS.compute(reviewed);
  category(qualified, 0);
  assert.match(qualified["Technical target"], /tubal|fallopian[ -]tube/i);
  assert.match(qualified["Earlier target assessment"], /ectopic pregnancy/i);
  assert.match(qualified["Earlier target assessment"], prior);
  const ovarian = setField(reviewed, "us_simple_applicability", "technical_ovarian");
  pending(ORADS.compute(ovarian));
  category(ORADS.compute(setField(ovarian, "us_technical_scope_resolution", decision)), 0);
}
const unnumberedOvary = setField(setField(firstTechnical, "us_lesion_number", ""), "us_simple_applicability", "technical_expected_ovary");
pending(ORADS.compute(unnumberedOvary));
const affirmedSeparateOvary = setField(unnumberedOvary, "us_technical_scope_resolution", "separate_expected_ovary");
const separateOvary = ORADS.compute(affirmedSeparateOvary);
category(separateOvary, 0);
assert.match(separateOvary["Earlier target assessment"], /ectopic pregnancy.*clinical pathway/i);
const savedNumberedOvaryDecision = { ...affirmedSeparateOvary, us_scope_decision_target: {
  ...affirmedSeparateOvary.us_scope_decision_target, separateOvaryScopes: undefined,
} };
category(ORADS.compute(savedNumberedOvaryDecision), 0);
const excludedOvary = setField(setField(technical, "us_simple_applicability", "no_assessable_target"), "us_simple_applicability", "technical_expected_ovary");
const separateOption = technicalReviewField.opts.find(option => option.value === "separate_expected_ovary");
const technicalCorrection = technicalReviewField.opts.find(option => option.value === "corrected_applicable");
assert.equal(separateOption.showIf(excludedOvary), false);
assert.equal(technicalCorrection.showIf(excludedOvary), false);
for (const decision of ["separate_expected_ovary", "corrected_applicable"]) {
  noTechnicalGrade({ ...excludedOvary,
    ...technicalReviewField.updatesOnChange(excludedOvary, decision), us_technical_scope_resolution: decision });
}
noTechnicalGrade(excludedOvary);
const indicationReview = technicalReviewField.opts.find(option => option.value === "corrected_expected_ovary");
assert.ok(indicationReview.showIf(excludedOvary));
assert.match(indicationReview.label, /examination record.*expected/i);
const correctedIndication = setField(excludedOvary, "us_technical_scope_resolution", "corrected_expected_ovary");
const correctedExpectedOvary = ORADS.compute(correctedIndication);
category(correctedExpectedOvary, 0);
assert.match(correctedExpectedOvary.Management, /repeat ultrasound or MRI/i);
assert.match(correctedExpectedOvary["Earlier target assessment"], /not expected.*explicitly corrected/i);
assert.equal(correctedExpectedOvary["Assessed lesion number"], undefined);
noTechnicalGrade({ ...correctedIndication, us_scope_decision_target: {
  ...correctedIndication.us_scope_decision_target, verifiedOvaryIndication: undefined,
} });
// Selecting an expected unseen ovary does not establish that it is the
// earlier unnumbered PID target that the clinician intends to correct.
const unnumberedPid = setField(diagnosticCyst, "us_simple_applicability", "pid");
const pidOnTechnicallyLimitedStudy = setField(unnumberedPid, "study_complete", "us_simple_technical");
const unseenAfterPid = setField(pidOnTechnicallyLimitedStudy, "us_simple_applicability", "technical_expected_ovary");
assert.ok(technicalReviewField.showIf(unseenAfterPid) && separateOption.showIf(unseenAfterPid));
assert.equal(technicalCorrection.showIf(unseenAfterPid), false);
assert.match(separateOption.label, /examination record.*(?:separate|distinct)/i);
const replayedPidCorrection = { ...unseenAfterPid,
  ...technicalReviewField.updatesOnChange(unseenAfterPid, "corrected_applicable"),
  us_technical_scope_resolution: "corrected_applicable" };
const affirmedUnseenAfterPid = setField(unseenAfterPid, "us_technical_scope_resolution", "separate_expected_ovary");
const unresolvedUnseenAfterPid = setField(unseenAfterPid, "us_technical_scope_resolution", "unresolved_expected_ovary");
const oldUnseenDecision = { ...affirmedUnseenAfterPid, us_scope_decision_target: {
  ...affirmedUnseenAfterPid.us_scope_decision_target, separateOvaryScopes: undefined,
} };
for (const exam of [unseenAfterPid, replayedPidCorrection, unresolvedUnseenAfterPid, oldUnseenDecision]) {
  const report = noTechnicalGrade(exam);
  assert.match(report["Earlier target assessment"], /pelvic inflammatory disease.*address.*its own clinical pathway/i);
  assert.doesNotMatch(report["Earlier target assessment"], /explicitly corrected/i);
  assert.match(report["Earlier target assessment"], /relationship between the earlier finding and the expected unseen ovary remains uncertain/i);
  assert.match(report.Management, /review the examination record or consult the interpreting clinician/i);
  assert.match(report.Management, /defer[^.!?]*category[^.!?]*relationship remains uncertain/i);
  for (const guidance of [report.Management, report["Earlier target assessment"]]) {
    assert.doesNotMatch(guidance, /(?:enter|assign|provide)[^.!?]*lesion number|establish eligibility for a distinct numbered target/i);
  }
  assert.ok(exam.us_scope_history.some(row => row.scope === "pid" && row.disposition !== "corrected"));
}

const independentlyUnseenOvary = ORADS.compute(affirmedUnseenAfterPid);
category(independentlyUnseenOvary, 0);
assert.match(independentlyUnseenOvary.Management, /repeat ultrasound or MRI/i);
assert.match(independentlyUnseenOvary["Earlier target assessment"], /pelvic inflammatory disease.*its own clinical pathway/i);
assert.match(independentlyUnseenOvary["Earlier target assessment"], /confirmed separately.*expected unseen ovary/i);
assert.doesNotMatch(independentlyUnseenOvary["Earlier target assessment"], /explicitly corrected|remains uncertain/i);
assert.equal(independentlyUnseenOvary["Assessed lesion number"], undefined);
assert.deepEqual(affirmedUnseenAfterPid.us_scope_history, unseenAfterPid.us_scope_history);
// Serializers can reorder object properties without changing the clinical evidence.
const reorderedOvaryRecord = affirmedUnseenAfterPid.us_scope_history.map(row => Object.fromEntries(Object.entries(row).reverse()));
category(ORADS.compute({ ...affirmedUnseenAfterPid, us_scope_history: reorderedOvaryRecord }), 0);
const revokedOvaryIndependence = setField(affirmedUnseenAfterPid, "us_technical_scope_resolution", "unresolved_expected_ovary");
assert.match(noTechnicalGrade(revokedOvaryIndependence)["Earlier target assessment"], /pelvic inflammatory disease.*its own clinical pathway/i);
const changedEarlierScope = { ...affirmedUnseenAfterPid, us_scope_history: affirmedUnseenAfterPid.us_scope_history.map(row =>
  row.scope === "pid" ? { ...row, scope: "ectopic" } : row) };
assert.match(noTechnicalGrade(changedEarlierScope)["Earlier target assessment"], /ectopic pregnancy.*its own clinical pathway/i);

const samePidTarget = setField(pidOnTechnicallyLimitedStudy, "us_simple_applicability", "technical_ovarian");
const correctedPid = ORADS.compute(setField(samePidTarget, "us_technical_scope_resolution", "corrected_applicable"));
category(correctedPid, 0);
assert.match(correctedPid["Earlier target assessment"], /pelvic inflammatory disease.*explicitly corrected/i);

const numberedPid = setField(unnumberedPid, "us_lesion_number", "1");
const technicallyLimitedPid = setField(numberedPid, "study_complete", "us_simple_technical");
assert.equal(technicallyLimitedPid.us_lesion_number, "1");
const numberedOvarianTarget = setField(technicallyLimitedPid, "us_simple_applicability", "technical_ovarian");
const correctedNumberedPid = ORADS.compute(setField(numberedOvarianTarget,
  "us_technical_scope_resolution", "corrected_applicable"));
category(correctedNumberedPid, 0);
assert.equal(correctedNumberedPid["Assessed lesion number"], "1");
assert.match(correctedNumberedPid["Earlier target assessment"], /lesion #1.*pelvic inflammatory disease.*explicitly corrected/i);

const separatelyExpectedOvary = setField(technicallyLimitedPid, "us_simple_applicability", "technical_expected_ovary");
assert.ok(!separatelyExpectedOvary.us_lesion_number);
assert.ok(!technicalReviewField.showIf(separatelyExpectedOvary) || !technicalCorrection.showIf(separatelyExpectedOvary));
const replayedNumberedCorrection = { ...separatelyExpectedOvary,
  ...technicalReviewField.updatesOnChange(separatelyExpectedOvary, "corrected_applicable"),
  us_technical_scope_resolution: "corrected_applicable" };
for (const exam of [separatelyExpectedOvary, replayedNumberedCorrection,
  { ...replayedNumberedCorrection, us_lesion_number: "1" }]) {
  const report = noTechnicalGrade(exam);
  assert.equal(report["Assessed lesion number"], undefined);
  assert.match(report["Earlier target assessment"], /eligibility question for the expected unseen ovary/i);
  assert.doesNotMatch(report["Earlier target assessment"], /establish eligibility for a distinct numbered target/i);
  assert.match(report["Earlier target assessment"], /lesion #1.*pelvic inflammatory disease.*its own clinical pathway/i);
  assert.ok(exam.us_scope_history.some(row => row.scope === "pid" && row.lesion === 1 && row.disposition !== "corrected"));
}
const unrelatedPid = ORADS.compute(setField(separatelyExpectedOvary, "us_technical_scope_resolution", "separate_expected_ovary"));
category(unrelatedPid, 0);
assert.equal(unrelatedPid["Assessed lesion number"], undefined);
assert.match(unrelatedPid["Earlier target assessment"], /lesion #1.*pelvic inflammatory disease.*clinical pathway/i);
assert.doesNotMatch(unrelatedPid["Earlier target assessment"], /explicitly corrected/i);

for (const scope of ["pid", "ectopic", "normal_ovary_torsion", "nonovarian_nontubal", "no_assessable_target", "uncertain"]) {
  const patient = setField(setField(technical, "us_simple_applicability", scope), "us_peritoneal_nodules", "unexplained");
  const ungraded = ORADS.compute(patient);
  pending(ungraded);
  assert.match(ungraded["Peritoneal findings"], /nodules.*no other identified cause/i);
  assert.equal(ungraded["Conditional cyst plan"], undefined);
}
const earlierAdnexal = ORADS.compute({ ...technical, us_simple_applicability: "other_adnexal" });
pending(earlierAdnexal);
assert.match(earlierAdnexal.Management, /confirm|clarify|identify|select/i);
const seenNodules = setField(setField(technical, "us_ascites", "none"), "us_peritoneal_nodules", "unexplained");
const eligibleOption = scopeField.opts.find(option => option.value === "technical_expected_ovary");
assert.doesNotMatch(eligibleOption.label, /I confirm.*simple cyst|confirmed simple (?:cyst|features)|confirm.*diagnostic study/i);
const eligibleTechnical = setField(seenNodules, "us_simple_applicability", "technical_expected_ovary");
assert.ok(!eligibleTechnical.us_finding && !eligibleTechnical.us_size);
const limited = ORADS.compute(eligibleTechnical);
category(limited, 0);
assert.match(limited.Management, /repeat (?:US|ultrasound).*MRI/i);
assert.match(limited["Management context"], managementContext);
assert.match(limited["Peritoneal findings"], /nodules.*no other identified cause/i);
assert.equal(limited["Malignancy Risk"], undefined);
const nowDiagnostic = setField(eligibleTechnical, "study_complete", "yes");
assert.equal(nowDiagnostic.us_peritoneal_nodules, "unexplained");
assert.ok(!nowDiagnostic.us_finding, "resolving the technical limitation does not identify a simple cyst");
pending(ORADS.compute(nowDiagnostic));
// The observations belong to the exam. Changing the target requires the clinician
// to see them, to reassess any lesion-specific attribution and to get that result in the report.
const diagnostic = setField(freshUS, "study_complete", "yes");
const previouslyUnilocular = setField(diagnostic, "us_finding", "unilocular");
const technicalReview = setField(previouslyUnilocular, "study_complete", "us_simple_technical");
category(ORADS.compute(setField(technicalReview, "us_simple_applicability", "technical_tubal")), 0);
const initialCyst = setField(selectSimpleCyst(diagnostic), "us_simple_applicability", "applicable");
const unnumberedCyst = { ...initialCyst, ...clear, us_size: "10" };
category(ORADS.compute(unnumberedCyst), 3);
const stagedNumber = setField(unnumberedCyst, "us_first_lesion_number", "2");
assert.notEqual(ORADS.compute(stagedNumber)["Assessed lesion number"], "2");
const assigned = ORADS.compute(setField(stagedNumber, "us_first_lesion_action", "assign_current"));
category(assigned, 3);
assert.equal(assigned["Assessed lesion number"], "2");
assert.match(assigned.Lesion, /10 cm/i);
const newTarget = setField(stagedNumber, "us_first_lesion_action", "new_target");
assert.equal(newTarget.us_lesion_number, "2");
assert.ok(!newTarget.us_finding && !newTarget.us_size && !newTarget.us_simple_applicability);
assert.equal(newTarget.us_ascites, "none");
assert.equal(newTarget.us_peritoneal_nodules, "none");
pending(ORADS.compute(newTarget));
const enteredNewTarget = setField(selectSimpleCyst(newTarget), "us_size", "8");
pending(ORADS.compute(enteredNewTarget));
const newAssessment = ORADS.compute(setField(enteredNewTarget, "us_simple_applicability", "applicable"));
category(newAssessment, 2);
assert.equal(newAssessment["Assessed lesion number"], "2");
assert.match(newAssessment.Lesion, /8 cm/i);

// Explicitly starting a different lesion must preserve actionable care for an
// earlier assessment even when the clinician did not number that target.
const unnumberedWithAscites = setField(setField(setField(initialCyst, "us_size", "10"),
  "us_ascites", "qualifying_unexplained"), "us_peritoneal_nodules", "none");
const unnumberedAscitesReport = ORADS.compute(unnumberedWithAscites);
category(unnumberedAscitesReport, 5);
assert.equal(unnumberedAscitesReport["Assessed lesion number"], undefined);
requireOncology(unnumberedAscitesReport.Management);
const nextNumber = setField(unnumberedWithAscites, "us_first_lesion_number", "2");
const newLesionAfterAscites = setField(nextNumber, "us_first_lesion_action", "new_target");
const separateEight = setField(setField(selectSimpleCyst(newLesionAfterAscites),
  "us_size", "8"), "us_simple_applicability", "applicable");
const separateEightReport = ORADS.compute(separateEight);
category(separateEightReport, 2);
assert.equal(separateEightReport["Assessed lesion number"], "2");
assert.match(separateEightReport["Conditional cyst plan"], /US 2.*12 months/i);
actionFor(separateEightReport.Management, /ascites/i, consider);
assert.doesNotMatch(separateEightReport.Management, /oncology|protocol/i);
assert.match(separateEightReport["Separate lesion referral"] ?? "",
  /earlier unnumbered (?:target|lesion).*10 cm.*oncology.*protocol imaging/i);
assert.match(separateEightReport["Separate lesion referral"], /review|arrange/i);
assert.match(newAssessment["Separate lesion referral"], /earlier unnumbered (?:target|lesion).*gynecologist evaluation/i);
assert.doesNotMatch(newAssessment["Separate lesion referral"], /oncology|protocol/i);

// Reclassifying the same lesion keeps each observation actionable without
// reusing its simple-cyst category or surveillance interval.
function reassessment(report) {
  pending(report);
  assert.match(report.Assessment, /^O-RADS US reassessment required$/i);
  assert.match(report.Management, /reassess|confirm/i);
  assert.match(report["Management context"], managementContext);
  for (const key of ["Lesion malignancy risk", "Morphology malignancy risk", "Morphology assessment",
    "ACR criteria met", "Conditional cyst plan"])
    assert.equal(report[key], undefined, JSON.stringify(report));
  const handoff = Object.values(report).join(" ").replace(
    /(If reassessment confirms a primarily solid lesion[^.]*?)consider follow-up ultrasound within 6 months if the lesion is not surgically excised/gi, "$1");
  assert.doesNotMatch(handoff, /(?:6|12) months|no routine imaging follow.up/i);
}
function requireOncology(plan) {
  assert.match(plan, /(?:refer|management by|managed by|clinical.{0,8})[^.]{0,70}(?:gynecologic|gyn)[ -]?oncolog|(?:gynecologic|gyn)[ -]?oncolog[^.]{0,45}referr?al/i);
  assert.match(plan, /imaging[^.]{0,65}protocol|protocol[^.]{0,50}imaging/i);
}
function referralText(report) {
  return [report.Management, report["Gynecologic oncology care"], report["Lesion referral"]].filter(Boolean).join(" ");
}
const initialLimited = setField(technical, "us_simple_applicability", "technical_ovarian");
const legacyCombined = ORADS.fields.find(field => field.id === "peritoneal");
const priorSimple = setField(setField({ ...initialCyst, ...clear,
  us_menopausal: "premenopausal", us_size: "8" }, "us_lesion_number", "1"),
  "us_peritoneal_nodules", "unexplained");
for (const [finding, morphology] of [["normal", /normal|physiologic/i], ["classic_benign", /classic|benign/i],
  ["unilocular", /unilocular/i], ["multilocular", /multilocular/i], ["solid", /solid/i]]) {
  const changed = setField(setField(priorSimple, "us_ascites", "qualifying_other_cause"), "us_finding", finding);
  assert.ok(fluidField.showIf(changed) && noduleField.showIf(changed));
  assert.ok(!legacyCombined.showIf(changed));
  const unchecked = ORADS.compute(changed);
  noLesionDirectedAdvice(unchecked);
  assert.match(unchecked["Peritoneal findings"], /ascites.*confirmed separate cause.*nodules.*no other identified cause/i);

  const reviewed = setField(changed, "us_simple_applicability", "diagnostic_adnexal");
  const report = ORADS.compute(reviewed);
  reassessment(report);
  assert.equal(report["Assessed lesion number"], "1");
  assert.match(report.Lesion, morphology);
  assert.match(report["Peritoneal findings"], /ascites.*confirmed separate cause.*nodules.*no other identified cause/i);
  const care = [report.Management, report["Separate peritoneal care"]].join(" ");
  actionFor(care, /ascites/i, independent);
  actionFor(care, /nodules/i, consider);
}

const largeSimple = setField(priorSimple, "us_size", "10");
category(ORADS.compute(largeSimple), 5);
const reviewedSolid = setField(setField(largeSimple, "us_finding", "solid"),
  "us_simple_applicability", "diagnostic_adnexal");
const earlierOncology = ORADS.compute(reviewedSolid);
reassessment(earlierOncology);
requireOncology(referralText(earlierOncology));

const lowRiskLarge = setField(largeSimple, "us_peritoneal_nodules", "none");
category(ORADS.compute(lowRiskLarge), 3);
const sameLesion = setField(setField(lowRiskLarge, "us_finding", "solid"),
  "us_simple_applicability", "diagnostic_adnexal");
const retainedReferral = ORADS.compute(sameLesion);
reassessment(retainedReferral);
assert.match(retainedReferral["Lesion referral"], /gynecolog/i);
assert.match(retainedReferral["Lesion referral"], /earlier|previous|prior/i);
// Correcting a diameter does not discard eligibility or an independent referral
// for the same numbered lesion, including a saved non-simple description.
const restoredPapillae = setField({ ...setField(lowRiskLarge, "us_finding", "unilocular"),
  us_size: "8", us_solid_component: "papillae_4_plus_confirmed" }, "us_simple_applicability", "diagnostic_adnexal");
const diameterField = ORADS.fields.find(field => field.id === "us_size");
assert.equal(diameterField.showIf(restoredPapillae), false);
const clearedOnRemeasurement = diameterField.clearOnChange(restoredPapillae, "8.2");
const remeasuredPapillae = { ...restoredPapillae, ...Object.fromEntries(clearedOnRemeasurement.map(id => [id, ""])),
  ...diameterField.updatesOnChange(restoredPapillae, "8.2"), us_size: "8.2" };
const remeasuredReport = ORADS.compute(remeasuredPapillae);
reassessment(remeasuredReport);
assert.match(remeasuredReport.Lesion, /8\.2 cm/i);
requireOncology(referralText(remeasuredReport));
assert.match(remeasuredReport["Gynecologic oncology care"], /^the confirmed finding.*papillary/i);

// Confirming diagnostic eligibility does not reconcile competing tissue
// descriptions. Keep the possible escalation actionable and conditional.
function restoreConflictingPapillae(previous) {
  const unilocular = setField(previous, "us_finding", "unilocular");
  return setField({ ...unilocular, us_solid_component: "papillae_4_plus_confirmed",
    us_solid_contour: "smooth" }, "us_simple_applicability", "diagnostic_adnexal");
}
const disputedMorphology = ORADS.compute(restoreConflictingPapillae(lowRiskLarge));
reassessment(disputedMorphology);
assert.match(disputedMorphology.Lesion, /4 or more true papillary/i);
assert.match(disputedMorphology["Competing solid finding"], /contour.*conflicts/i);
assert.match(disputedMorphology["Competing solid finding"], /promptly reconcile/i);
const conditionalPapillaryReferral = /\bif (?=[^.!?]*four or more)(?=[^.!?]*confirm)[^.!?]*refer/i;
const conditionalOncology = disputedMorphology["Gynecologic oncology care"];
assert.match(conditionalOncology ?? "", conditionalPapillaryReferral);
assert.match(conditionalOncology, /promptly refer/i);
assert.doesNotMatch(conditionalOncology, /the confirmed finding|[.!?]\s*(?:refer|arrange)/i);
requireOncology(conditionalOncology);

const disputedAfterReferral = ORADS.compute(restoreConflictingPapillae(largeSimple));
reassessment(disputedAfterReferral);
assert.match(disputedAfterReferral["Gynecologic oncology care"], /earlier assessment[^.!?]*support(?:ed)?[^.!?]*oncology[^.!?]*protocol imaging/i);
assert.match(disputedAfterReferral["Gynecologic oncology care"], conditionalPapillaryReferral);

const distinctLesion = setField(setField(setField(sameLesion, "us_lesion_number", "2"), "us_finding", "solid"),
  "us_simple_applicability", "diagnostic_adnexal");
const distinctReport = ORADS.compute(distinctLesion);
assert.equal(distinctReport["Assessed lesion number"], "2");
assert.equal(distinctReport["Lesion referral"], undefined);
assert.equal(distinctReport["Earlier lesion assessment"], undefined);
const staleDecision = ORADS.compute({ ...distinctLesion,
  us_scope_decision_target: sameLesion.us_scope_decision_target });
noLesionDirectedAdvice(staleDecision);
assert.match(staleDecision.Assessment, /eligibility pending/i);
assert.equal(staleDecision["Gynecologic oncology care"], undefined);

// Restored non-simple descriptors can justify a handoff even though this
// release does not calculate the new lesion's category.
for (const [finding, descriptors, morphology] of [
  ["unilocular", { us_solid_component: "papillae_4_plus_confirmed" }, /4 or more true papillary/i],
  ["multilocular", { us_solid_component: "nonpapillary_confirmed", us_color_score: "lesion_3" }, /solid component.*(?:color|flow|vascular)/i],
  ["unilocular", { us_size: "11", us_inner_wall: "smooth", us_solid_component: "none",
    us_unilocular_management_row: "generic_confirmed", us_ascites: "qualifying_unexplained" }, /11 cm.*smooth/i],
]) {
  const state = setField(setField(priorSimple, "us_finding", finding), "us_peritoneal_nodules", "none");
  const restored = { ...state, ...descriptors };
  const report = ORADS.compute(setField(restored, "us_simple_applicability", "diagnostic_adnexal"));
  reassessment(report);
  assert.match(report.Lesion, morphology);
  requireOncology(referralText(report));

  const excluded = ORADS.compute(setField(restored, "us_simple_applicability", "ectopic"));
  noLesionDirectedAdvice(excluded);
  assert.match(excluded.Management, /ectopic pregnancy/i);
  assert.doesNotMatch(referralText(excluded), /oncology protocol/i);
}

const historicalPapillae = { ...setField(priorSimple, "us_finding", "unilocular"), ...clear,
  us_solid_component: "papillary_4_plus" };
const uncertainTissue = ORADS.compute(setField(historicalPapillae, "us_simple_applicability", "diagnostic_adnexal"));
reassessment(uncertainTissue);
assert.match(referralText(uncertainTissue), conditionalPapillaryReferral);
requireOncology(referralText(uncertainTissue));

// Governing Concepts 1–3 define scope and separate lesion assessment. A change of
// description alone cannot correct an earlier exclusion, nor assign an old positive
// shared by US/MRI to this target. Check the visible report at each transition.
const scopeReasons = [
  ["pid", /pelvic inflammatory disease/i],
  ["ectopic", /ectopic pregnancy/i],
  ["normal_ovary_torsion", /torsion of (?:a |the )?normal ovary/i],
  ["nonovarian_nontubal", /non.?ovarian and non.?tubal/i],
  ["no_assessable_target", /ovary absent|ovary is absent|usually nonvisualized/i],
  ["other_adnexal", /paraovarian(?: cyst)? or tubal/i],
  ["other_inapplicable", /another known condition|another condition/i],
  ["uncertain", /origin or applicability is uncertain|uncertain (?:origin|applicability)/i],
];
function checkScopeContext(state, reason, history) {
  const report = ORADS.compute(state);
  pending(report);
  assert.match(Object.values(report).join(" "), reason, JSON.stringify(report));
  assert.equal(report["Conditional cyst plan"], undefined);
  noLesionDirectedAdvice(report);
  if (history) {
    const observation = report["Peritoneal findings"] ?? "";
    assert.match(observation, /earlier.*ascites or nodules/i);
    assert.match(observation, /reconfirm.*(?:ascites|nodules)|separate.*assess/i);
    assert.match(report.Management ?? "", /evaluat|clarif|reassess|review|confirm/i);
  }
  return report;
}
// Describing a cyst or solid lesion is still factual. Apply this check to fields
// that actually direct care, including the separately rendered lesion plan.
function noLesionDirectedAdvice(report) {
  pending(report);
  assert.equal(report["Lesion management"], undefined);
  assert.equal(report["Conditional cyst plan"], undefined);
  for (const advice of [/ACR.{0,55}(?:table|row)/i, /use the current lesion morphology to determine management/i,
    /no lesion-directed management/i, /(?:follow.up|surveillance).{0,30}(?:months|weeks)|oncology protocol/i])
    assert.doesNotMatch(report.Management || "", advice);
  assert.equal(report["Morphology malignancy risk"], undefined);
  assert.equal(report["Lesion malignancy risk"], undefined);
}
const historicalEntries = [{}, { peritoneal: "present" }, { us_peritoneal: "us_unexplained_ascites_or_nodules" }];
const destinations = ["normal", "unilocular", "multilocular", "solid", "classic_benign", "simple_ovarian_cyst"];
for (const [scope, reason] of scopeReasons) {
  for (const entry of [technical, selectSimpleCyst(diagnostic)]) {
    if (entry === technical && scope === "other_adnexal") continue; // Stored-only on a technical exam; tested above.
    for (const restored of historicalEntries) {
      for (const partial of [undefined, "us_ascites", "us_peritoneal_nodules"]) {
        // Only the historical entry was restored. All ensuing decisions go through the form.
        let state = setField({ ...entry, ...restored }, "us_simple_applicability", scope);
        if (partial) state = setField(state, partial, "none");
        const hasHistory = Object.keys(restored).length > 0;
        checkScopeContext(state, reason, hasHistory);
        if (state.study_complete === "us_simple_technical") state = setField(state, "study_complete", "yes");
        for (const target of destinations) {
          const next = setField(state, "us_finding", target);
          const report = checkScopeContext(next, reason, hasHistory);
          if (partial) assert.match(report["Peritoneal findings"],
            partial === "us_ascites" ? /no peritoneal fluid/i : /no peritoneal nodules/i);
          assert.ok(scopeField.showIf(next), "review applicability after switching to " + target);
          if (hasHistory) {
            assert.ok(fluidField.showIf(next) && noduleField.showIf(next));
            assert.ok(!legacyCombined.showIf(next), "reconfirm each finding on this examination");
          }
        }
      }
    }
  }
}
// Historical positivity also needs review when the prior target was eligible.
for (const origin of [initialCyst, initialLimited]) {
  for (const saved of historicalEntries.slice(1)) {
    let transfer = { ...origin, ...saved };
    if (transfer.study_complete === "us_simple_technical") transfer = setField(transfer, "study_complete", "yes");
    for (const finding of ["normal", "unilocular"]) {
      let currentTarget = setField(transfer, "us_finding", finding);
      for (const separate of [undefined, "us_ascites", "us_peritoneal_nodules"]) {
        if (separate) currentTarget = setField(currentTarget, separate, "none");
        const report = ORADS.compute(currentTarget);
        pending(report);
        const peritoneum = report["Peritoneal findings"];
        if (separate === "us_peritoneal_nodules") {
          assert.match(peritoneum, /no peritoneal fluid.*no peritoneal nodules/i);
          assert.match(peritoneum, /supersede/i);
        } else {
          assert.match(peritoneum, /earlier.*ascites or nodules/i);
          assert.match(peritoneum, /reconfirm|separat/i);
        }
      }
    }
  }
}

function canSelectScope(state, value) {
  const option = scopeField.opts.find(option => option.value === value);
  return Boolean(scopeField.showIf(state) && option && (!option.showIf || option.showIf(state)));
}
// A corrupted or older record can contain a choice hidden by the current form.
// Bypass only option visibility to verify that the current form callback and
// calculator also reject an ineligible value when replayed.
function replayHiddenScope(state, value) {
  assert.equal(canSelectScope(state, value), false);
  return { ...state, ...scopeField.updatesOnChange(state, value), us_simple_applicability: value };
}
// A previous exclusion is reviewable after correction. Recording no ascites/nodules,
// changing the primary name, or merely assigning the next lesion a number cannot clear it.
for (const [scope, reason] of scopeReasons) {
  for (const origin of [technical, selectSimpleCyst(diagnostic)]) {
    if (origin === technical && scope === "other_adnexal") continue;
    let selected = setField(setField({ ...origin, peritoneal: "present" }, "us_lesion_number", "1"), "us_simple_applicability", scope);
    if (selected.study_complete === "us_simple_technical") selected = setField(selected, "study_complete", "yes");
    const handoff = setField(selected, "us_finding", "normal");
    const observedNodules = setField(handoff, "us_peritoneal_nodules", "unexplained");
    assert.match(checkScopeContext(observedNodules, reason, true)["Peritoneal findings"], /nodules.*no other identified cause/i);
    const noneSeen = setField(setField(handoff, "us_ascites", "none"), "us_peritoneal_nodules", "none");
    checkScopeContext(noneSeen, reason, false);
    const same = setField(selectSimpleCyst(noneSeen), "us_size", "10");
    checkScopeContext(same, reason, false);
    checkScopeContext({ ...same, us_simple_applicability: "applicable" }, reason, false);
    checkScopeContext(replayHiddenScope(same, "different_target_applicable"), reason, false);
    const correctedState = setField(same, "us_simple_applicability", "diagnostic_corrected_applicable");
    const corrected = ORADS.compute(correctedState);
    category(corrected, 3);
    const priorStamp = { ...correctedState.us_scope_decision_target };
    delete priorStamp.diagnosticEligibility;
    for (const saved of ["corrected_applicable", "diagnostic_corrected_applicable"])
      noLesionDirectedAdvice(ORADS.compute({ ...correctedState, us_simple_applicability: saved, us_scope_decision_target: priorStamp }));
    assert.match(corrected["Earlier target assessment"], reason);
    assert.match(corrected["Peritoneal findings"], /no peritoneal fluid.*no peritoneal nodules/i);
    const newlyLimited = setField(correctedState, "study_complete", "us_simple_technical");
    checkScopeContext(newlyLimited, reason, false);
    assert.ok(!canSelectScope(newlyLimited, "corrected_applicable"));
    noTechnicalGrade(replayHiddenScope(newlyLimited, "corrected_applicable"));
    const namedTechnical = setField(newlyLimited, "us_simple_applicability", "technical_ovarian");
    noTechnicalGrade(namedTechnical);
    const reconfirmed = ORADS.compute(setField(namedTechnical, "us_technical_scope_resolution", "corrected_applicable"));
    category(reconfirmed, 0);
    assert.match(reconfirmed["Earlier target assessment"], reason);
    assert.match(reconfirmed.Management, /repeat (?:US|ultrasound).*MRI/i);
    const correctedOther = ORADS.compute(setField(noneSeen, "us_simple_applicability", "diagnostic_corrected_applicable"));
    pending(correctedOther);
    assert.match(correctedOther["Earlier target assessment"], reason);
    reassessment(correctedOther);

    const nextNumber = setField(noneSeen, "us_lesion_number", "2");
    const nextSimple = setField(selectSimpleCyst(nextNumber), "us_size", "10");
    checkScopeContext(nextSimple, reason, false);
    checkScopeContext(replayHiddenScope(nextSimple, "diagnostic_corrected_applicable"), reason, false);
    const eligibleTarget = setField(nextSimple, "us_simple_applicability", "different_target_applicable");
    // Even a fresh stamp with #2's actual identity and measurements cannot make
    // the exclusion on #1 a correction for #2.
    checkScopeContext({ ...eligibleTarget, us_simple_applicability: "diagnostic_corrected_applicable",
      us_scope_decision_target: { ...eligibleTarget.us_scope_decision_target, reviewedScopes: [scope] } }, reason, false);
    const valid = ORADS.compute(eligibleTarget);
    category(valid, 3);
    assert.match(valid["Earlier target assessment"], reason);
    assert.match(valid["Earlier target assessment"], /(?:address|continue|manage|evaluate).{0,120}(?:clinical pathway|care|management)/i);
    const positiveTarget = ORADS.compute(setField(eligibleTarget, "us_peritoneal_nodules", "unexplained"));
    category(positiveTarget, 5);
    assert.match(positiveTarget["Earlier target assessment"], reason);
    assert.match(positiveTarget.Management, /referr?al.*oncolog.*imaging.*protocol/i);
    const originalNumber = setField(eligibleTarget, "us_lesion_number", "1");
    const originalTarget = setField(selectSimpleCyst(originalNumber), "us_size", "10");
    checkScopeContext(originalTarget, reason, false);

    const mri = setField(handoff, "modality", "mri");
    const normalMRI = setField(setField(mri, "study_complete", "yes"), "mri_finding", "normal");
    assert.match(ORADS.compute(normalMRI)["O-RADS Category"], /MRI 1\b/);
    const restarted = setField(setField(mri, "modality", "us"), "study_complete", "yes");
    const clean = ORADS.compute(setField(restarted, "us_finding", "normal"));
    category(clean, 1);
    assert.equal(clean["Earlier target assessment"], undefined);
    assert.doesNotMatch(Object.values(clean).join(" "), /earlier.*ascites or nodules/i);
  }
}
function rowFor(report, number) {
  const row = report["Earlier target assessment"].split(/(?=Lesion #\d+:)/i).find(part => part.startsWith("Lesion #" + number + ":"));
  assert.ok(row, JSON.stringify(report));
  return row;
}
// Two outstanding clinical indications must never be resolved together by a
// correction for one numbered lesion. Start each resolution from the same exam.
const firstNumbered = setField(setField({ ...initialCyst, ...clear }, "us_lesion_number", "1"), "us_simple_applicability", "ectopic");
const excludedAdnexal = setField(setField(firstNumbered, "us_peritoneal_nodules", "unexplained"), "us_simple_applicability", "other_adnexal");
const activeEctopic = ORADS.compute(excludedAdnexal);
noLesionDirectedAdvice(activeEctopic);
assert.match(activeEctopic["Earlier target assessment"], /ectopic pregnancy/i);
assert.match(activeEctopic.Management, /ectopic pregnancy/i);
assert.doesNotMatch(activeEctopic.Management, /(?:assess|use|refer).{0,70}O-RADS.{0,35}pathway/i);
actionFor(activeEctopic.Management, /nodules/i, consider);
const redirected = setField(setField(initialCyst, "us_lesion_number", "1"), "us_simple_applicability", "other_adnexal");
const tubalCyst = setField(setField(redirected, "us_finding", "unilocular"), "us_peritoneal_nodules", "unexplained");
for (const state of [tubalCyst, { ...tubalCyst, us_simple_applicability: "other_adnexal" }]) {
  const report = ORADS.compute(state);
  noLesionDirectedAdvice(report);
  assert.doesNotMatch(report.Assessment, /O-RADS US not applicable/i);
  assert.match(report["Earlier target assessment"], /tubal|paraovarian/i);
  actionFor(report.Management, /nodules/i, consider);
}
const applicableAdnexal = ORADS.compute(setField(tubalCyst, "us_simple_applicability", "diagnostic_adnexal"));
pending(applicableAdnexal);
reassessment(applicableAdnexal);
assert.match(applicableAdnexal.Lesion, /unilocular/i);
assert.match(applicableAdnexal["Earlier target assessment"], /tubal|paraovarian/i);
assert.doesNotMatch(applicableAdnexal["Earlier target assessment"], /explicitly corrected/i);
const actualEctopic = setField(tubalCyst, "us_simple_applicability", "ectopic");
assert.equal(canSelectScope(actualEctopic, "diagnostic_adnexal"), false);
noLesionDirectedAdvice(ORADS.compute(actualEctopic));
assert.match(ORADS.compute(actualEctopic).Management, /ectopic pregnancy/i);
for (const primary of ["unilocular", "solid"]) {
  const relabelled = setField(setField(firstNumbered, "us_finding", primary), "us_peritoneal_nodules", "unexplained");
  const excluded = ORADS.compute(relabelled);
  noLesionDirectedAdvice(excluded);
  assert.match(excluded.Lesion, primary === "solid" ? /solid/i : /unilocular/i);
  assert.match(excluded["Earlier target assessment"], /ectopic pregnancy/i);
  actionFor(excluded.Management, /nodules/i, consider);
  const separatelyIdentified = setField(setField(relabelled, "us_lesion_number", "2"), "us_finding", primary);
  noLesionDirectedAdvice(ORADS.compute(separatelyIdentified));
  const eligible = ORADS.compute(setField(separatelyIdentified, "us_simple_applicability", "different_target_applicable"));
  pending(eligible);
  reassessment(eligible);
  assert.match(eligible["Earlier target assessment"], /ectopic pregnancy.*clinical pathway/i);
  assert.match(eligible["Peritoneal findings"], /nodules.*no other identified cause/i);
  actionFor([eligible.Management, eligible["Separate peritoneal care"]].join(" "), /nodules/i, consider);
}
const secondNumbered = selectSimpleCyst(setField(firstNumbered, "us_lesion_number", "2"));
const secondExcluded = setField(secondNumbered, "us_simple_applicability", "pid");
const twoHistories = setField(secondExcluded, "us_finding", "unilocular");
for (const [currentId, otherId, otherReason] of [["1", "2", /pelvic inflammatory disease/i], ["2", "1", /ectopic pregnancy/i]]) {
  const sameExam = setField(selectSimpleCyst(setField(twoHistories, "us_lesion_number", currentId)), "us_size", "10");
  assert.equal(canSelectScope(sameExam, "diagnostic_corrected_applicable"), true);
  assert.equal(canSelectScope(sameExam, "different_target_applicable"), false);
  const context = ORADS.fields.find(field => field.id === "us_scope_review_context");
  assert.ok(context?.showIf(sameExam));
  const displayed = context.derive(sameExam);
  assert.match(displayed, new RegExp("matching entr(?:y|ies).*lesion #" + currentId, "i"));
  assert.match(displayed, new RegExp("separate earlier assessments.*lesion #" + otherId, "i"));
  const correctedOne = ORADS.compute(setField(sameExam, "us_simple_applicability", "diagnostic_corrected_applicable"));
  category(correctedOne, 3);
  assert.match(correctedOne.Management, /gynecologist.*within 6 months/i);
  assert.match(rowFor(correctedOne, currentId), /was explicitly corrected/i);
  const separate = rowFor(correctedOne, otherId);
  assert.match(separate, otherReason);
  assert.match(separate, /(?:address|continue|manage|evaluate).*(?:clinical pathway|clinical care|independent care)/i);
  assert.doesNotMatch(separate, /was explicitly corrected/i);
}
// A correction belongs to the historical entry as well as to the current
// assessment. Moving to another lesion must keep its corrected disposition.
function assessNumberedCyst(state, number) {
  return setField(selectSimpleCyst(setField(state, "us_lesion_number", number)), "us_size", "10");
}
const singleCorrection = setField(setField(firstNumbered, "us_size", "10"), "us_simple_applicability", "diagnostic_corrected_applicable");
const secondAfterCorrection = assessNumberedCyst(singleCorrection, "2");
const reviewPanel = ORADS.fields.find(field => field.id === "us_scope_review_context");
const priorOnly = ORADS.compute(secondAfterCorrection)["Earlier target assessment"];
assert.match(priorOnly, /ectopic pregnancy.*explicitly corrected/i);
assert.doesNotMatch(priorOnly, /address.*clinical pathway|continue.*care/i);
if (reviewPanel.showIf(secondAfterCorrection)) {
  const text = reviewPanel.derive(secondAfterCorrection);
  assert.match(text, /ectopic pregnancy.*corrected|corrected.*ectopic pregnancy/i);
  assert.doesNotMatch(text, /require their own clinical pathways|address.*clinical pathway/i);
}
const numberOne = assessNumberedCyst(twoHistories, "1");
const correctedEctopic = setField(numberOne, "us_simple_applicability", "diagnostic_corrected_applicable");
const numberThree = assessNumberedCyst(correctedEctopic, "3");
const newDecision = setField(numberThree, "us_simple_applicability", "different_target_applicable");
const thirdReport = ORADS.compute(newDecision);
category(thirdReport, 3);
const resolvedEctopic = rowFor(thirdReport, "1");
assert.match(resolvedEctopic, /ectopic pregnancy.*explicitly corrected/i);
assert.doesNotMatch(resolvedEctopic, /address.*clinical pathway|continue.*care/i);
assert.match(rowFor(thirdReport, "2"), /pelvic inflammatory disease.*(?:address|continue).*clinical pathway/i);
const reopened = setField(assessNumberedCyst(newDecision, "1"), "us_simple_applicability", "ectopic");
pending(ORADS.compute(reopened));
const afterReentry = ORADS.compute(assessNumberedCyst(reopened, "3"));
const openEctopic = rowFor(afterReentry, "1");
assert.match(openEctopic, /ectopic pregnancy.*(?:address|continue).*clinical pathway/i);
assert.doesNotMatch(openEctopic, /was explicitly corrected/i);

// Transfer only the saved decision, never the rows from a legitimately
// corrected history. Neither a wrong target nor a wrong set of reasons can
// convert a still-open exclusion into a durable correction on the next edit.
const openNumberTwo = assessNumberedCyst(twoHistories, "2");
const validStamp = correctedEctopic.us_scope_decision_target;
const replayedAfterReopening = { ...reopened, us_simple_applicability: "diagnostic_corrected_applicable", us_scope_decision_target: validStamp };
pending(ORADS.compute(replayedAfterReopening));
assert.doesNotMatch(rowFor(ORADS.compute(assessNumberedCyst(replayedAfterReopening, "3")), "1"), /was explicitly corrected/i);
for (const stale of [validStamp, { ...validStamp, lesion: 2, reviewedScopes: ["ectopic"] }]) {
  const invalidDecision = { ...openNumberTwo, us_simple_applicability: "diagnostic_corrected_applicable", us_scope_decision_target: stale };
  pending(ORADS.compute(invalidDecision));
  const moved = ORADS.compute(assessNumberedCyst(invalidDecision, "3"));
  for (const number of ["1", "2"]) {
    const entry = rowFor(moved, number);
    assert.match(entry, /(?:address|continue).*clinical pathway/i);
    assert.doesNotMatch(entry, /was explicitly corrected/i);
  }
}
const unidentified = { ...current, ...clear, us_size: "10", us_scope_history: [{ scope: "ectopic", lesion: null }] };
checkScopeContext(replayHiddenScope(unidentified, "diagnostic_corrected_applicable"), /ectopic pregnancy/i, false);
const freshFollicle = evaluate(3, "premenopausal");
category(freshFollicle, 1);
assert.match(freshFollicle.Management, /no routine imaging follow.up/i);
assert.doesNotMatch(freshFollicle.Management, /specialist|referral|oncolog/i);

// An unnumbered corrected target may still need its first measurement. Once a
// descriptor is observed, a material edit may describe a different lesion.
const excludedCyst = setField({ ...initialCyst, ...clear }, "us_simple_applicability", "ectopic");
const firstMeasurement = setField(setField(excludedCyst, "us_simple_applicability", "diagnostic_corrected_applicable"), "us_size", "8");
category(ORADS.compute(firstMeasurement), 2);
category(ORADS.compute(setField(firstMeasurement, "us_size", "8.00")), 2);
checkScopeContext(setField(firstMeasurement, "us_size", "10"), /ectopic pregnancy/i, false);
const measuredCorrection = setField(setField(excludedCyst, "us_size", "8"), "us_simple_applicability", "diagnostic_corrected_applicable");
category(ORADS.compute({ ...measuredCorrection, us_size: "8.0" }), 2);
checkScopeContext({ ...measuredCorrection, us_size: "10" }, /ectopic pregnancy/i, false);
// Governing Concept 3 requires separate characterization of each lesion on the exam.
const numbered = setField({ ...initialCyst, us_size: "8" }, "us_lesion_number", "1");
const linkedStart = setField(setField(numbered, "us_ascites", "none"), "us_peritoneal_nodules", "lesion_attributed");
const linkedCyst = setField(linkedStart, "us_nodule_target", "1");
const lowLinked = ORADS.compute(linkedCyst);
pending(lowLinked);
assert.match(lowLinked["Morphology assessment"], /US 2\b/);
assert.match(lowLinked.Management, /specialist/i);

function checkUnlinked(state) {
  const report = ORADS.compute(state);
  pending(report);
  assert.match(report["Peritoneal findings"], /nodules/i);
  assert.match(Object.values(report).join(" "), /(?:reconfirm|reassess|confirm|unresolved|determine).{0,100}(?:lesion|target|attribution|relationship)/i);
}
const confirmed = setField(setField(linkedCyst, "us_size", "10"), "us_nodule_target", "1");
category(ORADS.compute(confirmed), 5);
const correctedDiameter = setField(confirmed, "us_size", "10.1");
const correctedReport = ORADS.compute(correctedDiameter);
category(correctedReport, 5);
assert.equal(correctedReport["Assessed lesion number"], "1");
assert.match(correctedReport.Lesion, /10\.1 cm/i);
assert.match(correctedReport["Peritoneal findings"], /nodules.*this adnexal lesion.*lesion #1/i);
requireOncology(correctedReport.Management);
const emptiedDiameter = setField(correctedDiameter, "us_size", "");
pending(ORADS.compute(emptiedDiameter));
const retypedReport = ORADS.compute(setField(emptiedDiameter, "us_size", "10.1"));
category(retypedReport, 5);
assert.match(retypedReport["Peritoneal findings"], /nodules.*this adnexal lesion.*lesion #1/i);
requireOncology(retypedReport.Management);
const smallerReport = ORADS.compute(setField(correctedDiameter, "us_size", "8"));
pending(smallerReport);
assert.match(smallerReport["Morphology assessment"], /US 2\b/);
assert.match(smallerReport["Peritoneal findings"], /nodules.*this adnexal lesion.*lesion #1/i);
assert.match(smallerReport.Management, /specialist/i);
assert.doesNotMatch(smallerReport.Management, /oncology protocol/i);
// The proposed number identifies a separate cyst. A current-lesion assignment
// cannot take the earlier lesion's imaging attribution along with its number.
const firstEleven = setField(confirmed, "us_size", "11");
const separateTen = setField(setField(selectSimpleCyst(setField(firstEleven, "us_lesion_number", "")), "us_size", "10"), "us_simple_applicability", "applicable");
const stagedOccupied = setField(separateTen, "us_first_lesion_number", "1");
const lesionNumberAction = ORADS.fields.find(field => field.id === "us_first_lesion_action");
const assignCurrent = lesionNumberAction.opts.find(option => option.value === "assign_current");
const returnToEarlier = lesionNumberAction.opts.find(option => option.value === "new_target" && /return/i.test(option.label));
assert.equal(assignCurrent.showIf(stagedOccupied), false);
assert.ok(returnToEarlier.showIf(stagedOccupied));
const numberConflict = ORADS.fields.find(field => field.id === "us_lesion_number_in_use");
assert.ok(numberConflict.showIf(stagedOccupied));
assert.match(numberConflict.derive(stagedOccupied), /lesion #1.*already in use/i);
const assignmentReplay = { ...stagedOccupied, ...lesionNumberAction.updatesOnChange(stagedOccupied, "assign_current"),
  us_first_lesion_action: "assign_current" };
assert.deepEqual(lesionNumberAction.clearOnChange(stagedOccupied, "assign_current"), []);
const occupiedReport = ORADS.compute(assignmentReplay);
assert.equal(occupiedReport["Assessed lesion number"], undefined);
assert.match(occupiedReport.Lesion, /simple ovarian cyst 10 cm/i);
assert.doesNotMatch(occupiedReport["O-RADS Category"] ?? "", /US 5/i);
assert.match(occupiedReport["Separate lesion referral"], /lesion #1.*oncology referral and protocol imaging/i);

const unusedNumber = setField(stagedOccupied, "us_first_lesion_number", "2");
const newlyAssigned = ORADS.compute(setField(unusedNumber, "us_first_lesion_action", "assign_current"));
category(newlyAssigned, 3);
assert.equal(newlyAssigned["Assessed lesion number"], "2");
assert.match(newlyAssigned.Lesion, /10 cm/i);
assert.match(newlyAssigned["Separate lesion referral"], /lesion #1.*oncology referral and protocol imaging/i);
const deliberatelyReturned = setField(stagedOccupied, "us_first_lesion_action", "new_target");
assert.equal(deliberatelyReturned.us_lesion_number, "1");
assert.equal(deliberatelyReturned.us_nodule_target, "1");
assert.ok(!deliberatelyReturned.us_finding && !deliberatelyReturned.us_size);
pending(ORADS.compute(deliberatelyReturned));
const restoredEleven = setField(setField(selectSimpleCyst(deliberatelyReturned),
  "us_size", "11"), "us_simple_applicability", "applicable");
category(ORADS.compute(restoredEleven), 5);

const unidentifiedSource = setField(setField(confirmed, "us_nodule_target", ""), "us_size", "10.1");
checkUnlinked(unidentifiedSource);
assert.match(ORADS.compute(unidentifiedSource)["Morphology assessment"], /US 3\b/);
category(ORADS.compute(setField(unidentifiedSource, "us_ascites", "qualifying_unexplained")), 5);

// The next lesion may share all descriptors and the same diameter. Its numerical
// reference comes from the examination, independent of the former lesion's appearance.
const second = setField(confirmed, "us_lesion_number", "2");
pending(ORADS.compute(second));
assert.ok(!second.us_finding && !second.us_size);
assert.equal(second.us_nodule_target, "1");
const secondSimple = setField(setField(selectSimpleCyst(second),
  "us_simple_applicability", "applicable"), "us_size", "10");
const separateNodules = ORADS.compute(secondSimple);
category(separateNodules, 3);
assert.equal(separateNodules["Assessed lesion number"], "2");
assert.match(separateNodules["Peritoneal findings"], /attributed on imaging to lesion #1.*current assessment is for lesion #2/i);
assert.match([separateNodules.Management, separateNodules["Separate peritoneal care"]].join(" "),
  /assess lesion #1.*nodules separately from lesion #2/i);
// Unexplained ascites establishes its own qualifying basis for referral on the
// first lesion, even when no nodules are seen. The next lesion has its own plan.
const firstWithAscites = setField(setField(confirmed, "us_peritoneal_nodules", "none"),
  "us_ascites", "qualifying_unexplained");
const firstAscitesReport = ORADS.compute(firstWithAscites);
category(firstAscitesReport, 5);
requireOncology(firstAscitesReport.Management);
function assessSecondCyst(first, applicability = "applicable") {
  const next = setField(first, "us_lesion_number", "2");
  const defined = setField(selectSimpleCyst(next), "us_size", "8");
  return setField(defined, "us_simple_applicability", applicability);
}
// A persistently linked nodule discordance still warrants specialist review
// on the original low-risk lesion while the separate cyst is assessed.
const secondAfterDiscordance = assessSecondCyst(linkedCyst);
const discordanceReport = ORADS.compute(secondAfterDiscordance);
category(discordanceReport, 2);
assert.equal(discordanceReport["Assessed lesion number"], "2");
assert.match(discordanceReport.Management, /ultrasound in 12 months/i);
assert.doesNotMatch(discordanceReport.Management, /specialist|oncology/i);
assert.match(discordanceReport["Separate lesion referral"] ?? "", /specialist clinical and imaging review for lesion #1.*reconcil/i);
assert.doesNotMatch(discordanceReport["Separate lesion referral"], /US 5|oncology|protocol/i);
for (const [nodules, source] of [["other_cause"], ["lesion_attributed", "3"]]) {
  let separated = setField(secondAfterDiscordance, "us_peritoneal_nodules", nodules);
  if (source) separated = setField(separated, "us_nodule_target", source);
  const report = ORADS.compute(separated);
  category(report, 2);
  assert.doesNotMatch(report["Separate lesion referral"] ?? "", /specialist clinical and imaging review for lesion #1/i);
}

// Confirming the source of the same nodules refines the finding, while an// Confirming the source of the same nodules refines the finding, while an
// alternative explanation can remove the basis for peritoneal escalation.
const firstWithNodules = setField(setField(firstWithAscites, "us_ascites", "none"),
  "us_peritoneal_nodules", "unexplained");
const firstNoduleReport = ORADS.compute(firstWithNodules);
category(firstNoduleReport, 5);
requireOncology(firstNoduleReport.Management);
for (const [nodules, source, beforeAscites, afterAscites, reason] of [
  ["lesion_attributed", "1", "none", "none", /nodules attributed on imaging to lesion #1/i],
  ["lesion_attributed", "3", "none", "none", null],
  ["other_cause", "", "none", "none", null],
  ["other_cause", "", "qualifying_unexplained", "qualifying_unexplained", /unexplained qualifying ascites/i],
  ["lesion_attributed", "1", "qualifying_unexplained", "qualifying_other_cause", /nodules attributed on imaging to lesion #1/i],
]) {
  const first = setField(firstWithNodules, "us_ascites", beforeAscites);
  let second = setField(setField(assessSecondCyst(first), "us_peritoneal_nodules", nodules), "us_ascites", afterAscites);
  if (source) second = setField(second, "us_nodule_target", source);
  const report = ORADS.compute(second);
  category(report, 2);
  assert.equal(report["Assessed lesion number"], "2");
  assert.doesNotMatch(report.Management, /oncology|protocol/i);
  assert.match(afterAscites === "qualifying_unexplained" ? report["Conditional cyst plan"] : report.Management,
    /ultrasound in 12 months/i);
  if (source) assert.match(report["Peritoneal findings"], new RegExp("to lesion #" + source, "i"));
  else actionFor([report.Management, report["Separate peritoneal care"]].join(" "), /nodules/i, independent);
  const referral = report["Separate lesion referral"];
  assert.match(referral, /lesion #1/i);
  if (reason) {
    assert.match(referral, /oncology referral and protocol imaging/i);
    assert.match(referral, reason);
  } else {
    assert.match(referral, /gynecologist evaluation/i);
    assert.doesNotMatch(referral, /oncology|protocol/i);
  }
}

// The earlier target's size and eligibility are established, but qualifying
// peritoneal observations can first be documented while another lesion is active.
// Clearing an unnumbered diameter invalidates the current attestation, but
// does not erase a referral already issued for that assessment.
const attestedTenUnnumbered = [
  ["modality", "us"], ["study_complete", "yes"], ["us_finding", "simple_ovarian_cyst"], ["us_size", "10"],
  ["us_simple_morphology", "confirmed_v2022_no_septa"], ["us_simple_applicability", "applicable"],
  ["us_menopausal", "premenopausal"], ["us_ascites", "none"], ["us_peritoneal_nodules", "none"],
].reduce((state, [field, value]) => setField(state, field, value), {});
const attestedTenReport = ORADS.compute(attestedTenUnnumbered);
category(attestedTenReport, 3);
assert.match(attestedTenReport.Management, /gynecologist evaluation/i);
const blankUnnumberedDiameter = setField(attestedTenUnnumbered, "us_size", "");
pending(ORADS.compute(blankUnnumberedDiameter));
const retypedUnnumberedDiameter = setField(blankUnnumberedDiameter, "us_size", "10");
pending(ORADS.compute(retypedUnnumberedDiameter));
const septaAfterRetyping = ORADS.compute(setField(retypedUnnumberedDiameter, "us_simple_morphology", "septations_present"));
pending(septaAfterRetyping);
assert.match(septaAfterRetyping.Management, /complete or incomplete septation/i);
assert.doesNotMatch(septaAfterRetyping.Management, /gynecologist evaluation|(?:6|12) months|no routine imaging/i);
assert.equal(septaAfterRetyping["Conditional cyst plan"], undefined);
assert.equal(septaAfterRetyping["Separate lesion referral"], undefined);
assert.match(septaAfterRetyping["Earlier lesion assessment"], /simple ovarian cyst.*10 cm/i);
assert.match(septaAfterRetyping["Earlier lesion referral"], /gynecologist evaluation.*historical/i);

const confirmedSmaller = setField(setField(blankUnnumberedDiameter, "us_size", "4"),
  "us_simple_morphology", "confirmed_v2022_no_septa");
const confirmedSmallerReport = ORADS.compute(confirmedSmaller);
category(confirmedSmallerReport, 2);
assert.match(confirmedSmallerReport.Lesion, /simple ovarian cyst 4 cm/i);
assert.match(confirmedSmallerReport.Management, /no routine imaging follow-up/i);
assert.equal(confirmedSmallerReport["Earlier lesion referral"], undefined);
const revisedSmallerReport = ORADS.compute(setField(confirmedSmaller, "us_simple_morphology", "septations_present"));
pending(revisedSmallerReport);
assert.doesNotMatch(revisedSmallerReport["Earlier lesion referral"] ?? "", /gynecologist evaluation/i);

// Editing only the diameter of an explicitly corrected unnumbered target
// requires renewed confirmation without reassigning the target or its history.
const correctedUnnumbered = setField(setField(attestedTenUnnumbered, "us_simple_applicability", "uncertain"),
  "us_simple_applicability", "diagnostic_corrected_applicable");
category(ORADS.compute(correctedUnnumbered), 3);
for (const diameter of ["", "0", "8"]) {
  const edited = setField(correctedUnnumbered, "us_size", diameter);
  const report = ORADS.compute(edited);
  pending(report);
  assert.ok(canSelectScope(edited, "diagnostic_corrected_applicable"));
  assert.equal(report["Separate lesion referral"], undefined);
  assert.match(report["Earlier lesion assessment"], /simple ovarian cyst.*10 cm/i);
  assert.match(report["Earlier lesion referral"], /gynecologist evaluation.*historical/i);
  assert.doesNotMatch(report.Management, /gynecologist evaluation|(?:6|12) months/i);
  if (diameter === "8") {
    const reconfirmed = setField(setField(edited, "us_simple_morphology", "confirmed_v2022_no_septa"),
      "us_simple_applicability", "diagnostic_corrected_applicable");
    const currentReport = ORADS.compute(reconfirmed);
    category(currentReport, 2);
    assert.match(currentReport.Management, /ultrasound in 12 months/i);
    assert.equal(currentReport["Earlier lesion referral"], undefined);
  }
}

const firstWithoutPeritonealFindings = setField(firstWithAscites, "us_ascites", "none");
category(ORADS.compute(firstWithoutPeritonealFindings), 3);
// Revising the morphology suspends the old simple plan, but the documented
// referral belongs to the earlier assessment of the same numbered lesion.
for (const [earlier, grade, action] of [
  [firstWithoutPeritonealFindings, 3, /gynecologist evaluation/i],
  [firstWithAscites, 5, /gynecologic oncology referral and protocol imaging/i],
]) {
  const established = ORADS.compute(earlier);
  category(established, grade);
  assert.match(established.Management, grade === 3 ? action : /referral.*oncolog.*protocol/i);
  for (const [morphology, observation] of [
    ["septations_present", /complete or incomplete septation/i],
    ["septations_uncertain", /septations cannot be reliably assessed/i],
  ]) {
    const revised = setField(earlier, "us_simple_morphology", morphology);
    const report = ORADS.compute(revised);
    pending(report);
    assert.equal(report["Assessed lesion number"], "1");
    assert.equal(report["Conditional cyst plan"], undefined);
    assert.match(report.Management, observation);
    assert.doesNotMatch(report.Management, /(?:in|within) (?:6|12) months|no routine imaging|oncology protocol/i);
    const earlierCare = report["Earlier lesion referral"] ?? "";
    assert.match(earlierCare, action);
    assert.match(earlierCare, /historical.*reconcile/i);

    const next = ORADS.compute(assessSecondCyst(revised));
    category(next, 2);
    assert.equal(next["Assessed lesion number"], "2");
    assert.doesNotMatch(next.Management, /gynecologist evaluation|oncology protocol/i);
    assert.match(grade === 3 ? next.Management : next["Conditional cyst plan"], /ultrasound in 12 months/i);
    const separate = next["Separate lesion referral"] ?? "";
    assert.match(separate, /lesion #1/i);
    assert.match(separate, observation);
    assert.match(separate, action);
    assert.match(separate, /historical.*reconcile/i);
  }
}
// An unusable numbered measurement cannot supply a current category. Retain
// its last established finding and referral when the same lesion is reclassified.
function reassessAsSolid(state) {
  return setField(setField(state, "us_finding", "solid"), "us_simple_applicability", "diagnostic_adnexal");
}
for (const [first, grade, field, historicalAction] of [
  [firstWithoutPeritonealFindings, 3, "Lesion referral", /gynecologist evaluation.*historical/i],
  [firstWithAscites, 5, "Gynecologic oncology care", /oncology referral and protocol imaging.*historical/i],
]) {
  category(ORADS.compute(first), grade);
  assert.match(ORADS.compute(reassessAsSolid(first))[field], historicalAction);
  // Malformed restored input exercises the same callback as clearing or zero.
  for (const invalidDiameter of ["", "0", "size unavailable", "0xA"]) {
    const invalid = setField(first, "us_size", invalidDiameter);
    pending(ORADS.compute(invalid));
    const reclassified = reassessAsSolid(invalid);
    const result = ORADS.compute(reclassified);
    reassessment(result);
    assert.equal(result["Assessed lesion number"], "1");
    assert.match(result["Earlier lesion assessment"], /simple ovarian cyst.*10 cm/i);
    assert.match(result[field] ?? "", historicalAction);
    assert.doesNotMatch(result.Management, /oncology protocol/i);
    if (/gynecologist evaluation/i.test(result.Management)) {
      actionFor(result.Management, /gynecologist evaluation/i, /if reassessment confirms a primarily solid lesion/i);
    }

    if (invalidDiameter === "") {
      const next = ORADS.compute(assessSecondCyst(reclassified));
      category(next, 2);
      assert.equal(next["Assessed lesion number"], "2");
      assert.match(grade === 3 ? next.Management : next["Conditional cyst plan"], /ultrasound in 12 months/i);
      assert.doesNotMatch(next.Management, /gynecologist evaluation|oncology protocol/i);
      assert.match(next["Separate lesion referral"], /lesion #1/i);
      assert.match(next["Separate lesion referral"], historicalAction);
    }
  }
  const validEight = setField(setField(first, "us_size", ""), "us_size", "8");
  const validEightReport = ORADS.compute(validEight);
  category(validEightReport, 2);
  assert.match(grade === 3 ? validEightReport.Management : validEightReport["Conditional cyst plan"], /ultrasound in 12 months/i);
  const newHandoff = ORADS.compute(reassessAsSolid(validEight));
  reassessment(newHandoff);
  assert.match(newHandoff["Earlier lesion assessment"], /simple ovarian cyst.*8 cm/i);
  assert.doesNotMatch(newHandoff[field] ?? "", /historical/i);
}

// A different qualifying finding does not retroactively sustain a referral
// based on the now absent ascites.
const replacedAscites = setField(setField(setField(firstWithAscites, "us_size", ""),
  "us_ascites", "none"), "us_peritoneal_nodules", "unexplained");
const afterChangingQualifyingFinding = ORADS.compute(reassessAsSolid(replacedAscites));
reassessment(afterChangingQualifyingFinding);
assert.equal(afterChangingQualifyingFinding["Assessed lesion number"], "1");
assert.match(afterChangingQualifyingFinding["Peritoneal findings"], /no peritoneal fluid.*nodules.*no other identified cause/i);
assert.match(afterChangingQualifyingFinding["Lesion referral"], /gynecologist evaluation.*historical/i);
assert.match(afterChangingQualifyingFinding["Gynecologic oncology care"],
  /if reassessment confirms[^.!?]*unexplained peritoneal nodules[^.!?]*oncology protocol/i);
assert.doesNotMatch(afterChangingQualifyingFinding["Gynecologic oncology care"], /unexplained qualifying ascites|historical advice/i);

// A missing measurement requires reassessment. It does not erase the
// established need to reconcile nodules attributed to the prior low-risk cyst.
const lowerRiskLinked = setField(confirmed, "us_size", "8");
const linkedDiscordance = ORADS.compute(lowerRiskLinked);
pending(linkedDiscordance);
assert.match(linkedDiscordance.Management, /specialist clinical and imaging review/i);
const anotherAfterBlank = assessSecondCyst(setField(lowerRiskLinked, "us_size", ""));
const earlierNoduleDiscordance = ORADS.compute(anotherAfterBlank);
category(earlierNoduleDiscordance, 2);
assert.equal(earlierNoduleDiscordance["Assessed lesion number"], "2");
assert.match(earlierNoduleDiscordance.Management, /ultrasound in 12 months/i);
assert.doesNotMatch(earlierNoduleDiscordance.Management, /specialist|oncology protocol/i);
assert.match(earlierNoduleDiscordance["Separate lesion referral"],
  /specialist clinical and imaging review for lesion #1[^.!?]*reconcil[^.!?]*nodules/i);
assert.match(earlierNoduleDiscordance["Separate lesion referral"], /earlier recorded finding[^.!?]*simple ovarian cyst.*8 cm/i);
assert.match(earlierNoduleDiscordance["Separate lesion referral"], /confirm its current largest diameter/i);
assert.doesNotMatch(earlierNoduleDiscordance["Separate lesion referral"], /supported[^.!?]*oncology referral/i);
for (const [nodules, source] of [["other_cause"], ["lesion_attributed", "3"]]) {
  let alternative = setField(anotherAfterBlank, "us_peritoneal_nodules", nodules);
  if (source) alternative = setField(alternative, "us_nodule_target", source);
  const report = ORADS.compute(alternative);
  category(report, 2);
  assert.doesNotMatch(report["Separate lesion referral"] ?? "", /specialist clinical and imaging review for lesion #1/i);
}

const earlierSmall = setField(firstWithoutPeritonealFindings, "us_size", "8");
const earlierExcluded = setField(firstWithoutPeritonealFindings, "us_simple_applicability", "ectopic");
const ascitesReferral = /unexplained qualifying ascites/i;
const noduleReferral = /nodules attributed on imaging to lesion #1/i;
for (const [earlier, fluid, nodules, source, referral] of [
  [firstWithoutPeritonealFindings, "qualifying_unexplained", "none", "", ascitesReferral],
  [firstWithNodules, "qualifying_unexplained", "other_cause", "", ascitesReferral],
  [firstWithAscites, "qualifying_other_cause", "lesion_attributed", "1", noduleReferral],
  [firstWithoutPeritonealFindings, "none", "lesion_attributed", "1", noduleReferral],
  [firstWithoutPeritonealFindings, "none", "lesion_attributed", "3", /gynecologist evaluation/i],
  [earlierSmall, "qualifying_unexplained", "none", "", null],
  [earlierExcluded, "qualifying_unexplained", "none", "", null],
]) {
  const second = assessSecondCyst(earlier, earlier === earlierExcluded ? "different_target_applicable" : "applicable");
  let current = setField(setField(second, "us_ascites", fluid), "us_peritoneal_nodules", nodules);
  if (source) current = setField(current, "us_nodule_target", source);
  const report = ORADS.compute(current);
  category(report, 2);
  assert.equal(report["Assessed lesion number"], "2");
  assert.doesNotMatch(report.Management, /oncology|protocol/i);
  assert.match(fluid === "qualifying_unexplained" ? report["Conditional cyst plan"] : report.Management,
    /ultrasound in 12 months/i);
  if (source) assert.match(report["Peritoneal findings"], new RegExp("to lesion #" + source, "i"));
  const separate = report["Separate lesion referral"] ?? "";
  if (referral) {
    assert.match(separate, /lesion #1/i);
    assert.match(separate, referral);
  } else assert.equal(separate, "");
  if (referral === ascitesReferral || referral === noduleReferral) {
    assert.match(separate, /oncology referral and protocol imaging/i);
    assert.doesNotMatch(separate, referral === ascitesReferral ? /(?:unexplained|attributed).*nodules/i : /unexplained qualifying ascites/i);
  } else assert.doesNotMatch(separate, /oncology|protocol/i);
  if (earlier === earlierExcluded) assert.match(report["Earlier target assessment"], /lesion #1.*ectopic pregnancy/i);
}

// A newer unresolved description controls the handoff of a numbered lesion.
// Its conditional care must survive the switch, even with clear peritoneum.
const earlierConflict = restoreConflictingPapillae(earlierSmall);
const afterConflict = ORADS.compute(assessSecondCyst(earlierConflict));
category(afterConflict, 2);
assert.equal(afterConflict["Assessed lesion number"], "2");
assert.match(afterConflict.Management, /ultrasound in 12 months/i);
assert.doesNotMatch(afterConflict.Management, /oncology|papilla|reconcil/i);
const earlierConflictCare = afterConflict["Separate lesion referral"] ?? "";
assert.match(earlierConflictCare, /lesion #1/i);
assert.match(earlierConflictCare, /4 or more true papillary projections|four or more true papillary projections/i);
assert.match(earlierConflictCare, /smooth.*contour|contour.*smooth/i);
assert.match(earlierConflictCare, /prompt.*reconcil|reconcil.*prompt/i);
assert.match(earlierConflictCare, conditionalPapillaryReferral);
assert.match(earlierConflictCare, /imaging[^.!?]*protocol|protocol imaging/i);
assert.doesNotMatch(earlierConflictCare, /US 5|(?:6|12) months|the confirmed finding/i);

const earlierNormal = setField(setField(firstWithoutPeritonealFindings, "us_finding", "normal"),
  "us_simple_applicability", "diagnostic_adnexal");
reassessment(ORADS.compute(earlierNormal));
const secondAfterNormal = assessSecondCyst(earlierNormal);
const beforeLateAscites = ORADS.compute(secondAfterNormal);
assert.doesNotMatch(beforeLateAscites["Separate lesion referral"] ?? "", /oncology|protocol/i);
const afterNormal = ORADS.compute(setField(secondAfterNormal, "us_ascites", "qualifying_unexplained"));
category(afterNormal, 2);
assert.equal(afterNormal["Assessed lesion number"], "2");
assert.match(afterNormal["Conditional cyst plan"], /US 2.*12 months/i);
actionFor(afterNormal.Management, /ascites/i, consider);
assert.doesNotMatch(afterNormal.Management, /oncology|protocol/i);
const reconciledCare = afterNormal["Separate lesion referral"] ?? "";
assert.match(reconciledCare, /lesion #1/i);
assert.match(reconciledCare, /normal ovary|physiologic/i);
assert.match(reconciledCare, /10 cm/i);
assert.match(reconciledCare, /gynecologist evaluation/i);
assert.match(reconciledCare, /historical/i);
assert.match(reconciledCare, /prompt[^.!?]*(?:reconcil|reassess)/i);
assert.match(reconciledCare, /if [^.!?]*confirm[^.!?]*US 3[^.!?]*refer[^.!?]*oncolog[^.!?]*protocol/i);
assert.doesNotMatch(reconciledCare, /(?:ascites|10 cm)[^.!?]*support[^.!?]*oncology referral/i);

// A newer confirmed low-risk morphology supersedes the disputed care; an
// explicit exclusion preserves its own clinical pathway without oncology.
const returnedToSimple = setField(setField(selectSimpleCyst(earlierConflict),
  "us_size", "8"), "us_simple_applicability", "applicable");
const afterCorrection = ORADS.compute(assessSecondCyst(returnedToSimple));
category(afterCorrection, 2);
assert.doesNotMatch(afterCorrection["Separate lesion referral"] ?? "", /reassess|oncology|protocol/i);
const excludedConflict = setField(earlierConflict, "us_simple_applicability", "ectopic");
const afterExclusion = ORADS.compute(assessSecondCyst(excludedConflict, "different_target_applicable"));
category(afterExclusion, 2);
assert.match(afterExclusion["Earlier target assessment"], /lesion #1.*ectopic pregnancy/i);
assert.doesNotMatch(afterExclusion["Separate lesion referral"] ?? "", /oncology|protocol/i);

const unnumberedConflict = restoreConflictingPapillae(setField(unnumberedCyst, "us_size", "8"));
const numberedAfterConflict = setField(setField(unnumberedConflict, "us_first_lesion_number", "2"),
  "us_first_lesion_action", "new_target");
const secondAfterUnnumbered = setField(setField(selectSimpleCyst(numberedAfterConflict),
  "us_size", "8"), "us_simple_applicability", "applicable");
const unnumberedConflictReport = ORADS.compute(secondAfterUnnumbered);
category(unnumberedConflictReport, 2);
assert.match(unnumberedConflictReport["Separate lesion referral"] ?? "", /earlier unnumbered (?:target|lesion)/i);
assert.match(unnumberedConflictReport["Separate lesion referral"], conditionalPapillaryReferral);

// A saved older conclusion can retain its observations, but only expressly
// attested simple morphology can support a new definitive escalation.
const laterAscites = setField(assessSecondCyst(firstWithoutPeritonealFindings), "us_ascites", "qualifying_unexplained");
const beforeSeptaAttestation = laterAscites.us_prior_lesion_findings.map(row => {
  const older = { ...row };
  if (older.finding === "simple_ovarian_cyst") delete older.simpleMorphology;
  return older;
});
const legacyAscitesReport = ORADS.compute({ ...laterAscites, us_prior_lesion_findings: beforeSeptaAttestation });
category(legacyAscitesReport, 2);
assert.match(legacyAscitesReport["Conditional cyst plan"], /US 2.*12 months/i);
const legacyAscitesCare = legacyAscitesReport["Separate lesion referral"];
assert.match(legacyAscitesCare, /lesion #1.*10 cm/i);
assert.match(legacyAscitesCare, /absence of complete and incomplete septations/i);
assert.match(legacyAscitesCare, /if reassessment confirms[^.!?]*US 3[^.!?]*oncology protocol/i);
assert.doesNotMatch(legacyAscitesCare, /current finding of[^.!?]*support gynecologic oncology referral/i);

// Technical limitations preserve the earlier assessment for the same known
// anatomy. A different technical anatomy must not inherit that lesion's care.
const unnumberedTwelve = setField(setField(unnumberedWithAscites, "us_size", "12"),
  "us_simple_morphology", "confirmed_v2022_no_septa");
category(ORADS.compute(unnumberedTwelve), 5);
const incompleteUnnumbered = setField(unnumberedTwelve, "study_complete", "us_simple_technical");
const technicalAnatomies = ["technical_ovarian", "technical_tubal", "technical_paraovarian", "technical_expected_ovary"];
for (const target of technicalAnatomies) {
  const report = ORADS.compute(setField(incompleteUnnumbered, "us_simple_applicability", target));
  category(report, 0);
  assert.equal(report["Assessed lesion number"], undefined);
  assert.match(report.Management, /repeat (?:ultrasound|US) or MRI/i);
  actionFor(report.Management, /ascites/i, consider);
  if (target === "technical_ovarian") {
    assert.equal(report["Separate lesion referral"], undefined);
    assert.match(report["Earlier lesion assessment"], /simple ovarian cyst.*12 cm/i);
    assert.match(report["Earlier lesion referral"], /earlier assessment.*oncology referral and protocol imaging/i);
    assert.match(report["Earlier lesion referral"], /reconcile.*technical limitations/i);
  } else {
    assert.equal(report["Earlier lesion referral"], undefined);
    assert.match(report["Separate lesion referral"] ?? "",
      /earlier unnumbered lesion.*simple ovarian cyst.*12 cm.*oncology referral and protocol imaging/i);
  }
}

const uncertainOrigin = setField({ ...previouslyUnilocular, us_exam_context: true }, "us_simple_applicability", "uncertain");
const limitedUncertainOrigin = setField(uncertainOrigin, "study_complete", "us_simple_technical");
for (const target of technicalAnatomies) {
  const report = noTechnicalGrade(setField(limitedUncertainOrigin, "us_simple_applicability", target));
  assert.match(report["Earlier target assessment"], /origin or applicability is uncertain/i);
  assert.doesNotMatch(report["Earlier target assessment"], /explicitly corrected/i);
  assert.equal(report["Earlier lesion referral"], undefined);
  assert.equal(report["Separate lesion referral"], undefined);
}

const limitedPriorPid = setField(setField(unnumberedTwelve, "us_simple_applicability", "pid"),
  "study_complete", "us_simple_technical");
for (const target of technicalAnatomies) {
  const technicalTargetWithPriorPid = setField(limitedPriorPid, "us_simple_applicability", target);
  const report = noTechnicalGrade(technicalTargetWithPriorPid);
  const canCorrect = technicalReviewField.showIf(technicalTargetWithPriorPid) && technicalCorrection.showIf(technicalTargetWithPriorPid);
  assert.equal(canCorrect, target === "technical_ovarian", target);
  assert.match(report["Earlier target assessment"], /pelvic inflammatory disease.*clinical pathway/i);
  assert.doesNotMatch(report["Earlier target assessment"], /explicitly corrected/i);
}

// Older records could share a context between a known ovarian lesion and a
// saved expected unseen ovary. An exclusion entered on the latter must stay
// separate when diagnostic assessment resumes.
const savedExpectedOvary = { ...incompleteUnnumbered, us_simple_applicability: "technical_expected_ovary" };
delete savedExpectedOvary.us_technical_target_kind;
const savedEarlierOvarianTarget = savedExpectedOvary.us_prior_lesion_findings[0];
const newPidExclusion = setField(savedExpectedOvary, "us_simple_applicability", "pid");
const savedPid = newPidExclusion.us_scope_history.find(row => row.scope === "pid");
assert.notEqual(savedPid.context, savedEarlierOvarianTarget.context);
const diagnosticAfterPid = ORADS.compute(setField(newPidExclusion, "study_complete", "yes"));
pending(diagnosticAfterPid);
assert.match(diagnosticAfterPid["Earlier target assessment"], /pelvic inflammatory disease.*its own clinical pathway/i);
assert.doesNotMatch(diagnosticAfterPid["Earlier target assessment"], /explicitly corrected/i);
assert.doesNotMatch(diagnosticAfterPid.Management, /unresolved earlier exclusion for this target.*pelvic inflammatory disease/i);
assert.match(diagnosticAfterPid["Separate lesion referral"] ?? "",
  /earlier unnumbered lesion.*simple ovarian cyst.*12 cm.*oncology referral and protocol imaging/i);

const nowTechnicallyLimited = setField(firstWithNodules, "study_complete", "us_simple_technical");
const unconfirmedTechnicalTarget = ORADS.compute(nowTechnicallyLimited);
pending(unconfirmedTechnicalTarget);
assert.doesNotMatch(unconfirmedTechnicalTarget.Management, /repeat (?:ultrasound|US) or MRI/i);
const qualifiedTechnicalTarget = setField(nowTechnicallyLimited, "us_simple_applicability", "technical_ovarian");
const sameTargetTechnicalReport = ORADS.compute(qualifiedTechnicalTarget);
category(sameTargetTechnicalReport, 0);
assert.equal(sameTargetTechnicalReport["Assessed lesion number"], "1");
assert.equal(sameTargetTechnicalReport["Malignancy Risk"], undefined);
assert.match(sameTargetTechnicalReport.Management, /repeat (?:ultrasound|US) or MRI/i);
assert.match(sameTargetTechnicalReport["Peritoneal findings"], /nodules with no other identified cause/i);
assert.match(sameTargetTechnicalReport["Earlier lesion assessment"] ?? "", /simple ovarian cyst.*10 cm/i);
assert.match(sameTargetTechnicalReport["Earlier lesion referral"] ?? "", /oncology referral and protocol imaging/i);
assert.match(sameTargetTechnicalReport["Earlier lesion referral"], /review|reconcile/i);

// Selecting an expected unseen ovary from the same form is a distinct
// indication, even if the preceding visualized lesion was still numbered.
assert.equal(nowTechnicallyLimited.us_lesion_number, "1");
const expectedAfterNumberedCyst = setField(nowTechnicallyLimited, "us_simple_applicability", "technical_expected_ovary");
assert.ok(!expectedAfterNumberedCyst.us_lesion_number);
const unseenAfterNumberedCyst = ORADS.compute(expectedAfterNumberedCyst);
category(unseenAfterNumberedCyst, 0);
assert.equal(unseenAfterNumberedCyst["Assessed lesion number"], undefined);
assert.equal(unseenAfterNumberedCyst["Earlier lesion referral"], undefined);
assert.equal(unseenAfterNumberedCyst["Earlier lesion assessment"], undefined);
assert.match(unseenAfterNumberedCyst["Technical target"], /expected.*(?:not be seen|not visualized)/i);
assert.match(unseenAfterNumberedCyst.Management, /repeat (?:ultrasound|US) or MRI/i);
assert.match(unseenAfterNumberedCyst["Separate lesion referral"], /lesion #1[^.!?]*oncology referral and protocol imaging/i);
const restoredUnseenWithNumber = ORADS.compute({ ...expectedAfterNumberedCyst, us_lesion_number: "1" });
assert.equal(restoredUnseenWithNumber["Assessed lesion number"], undefined);
assert.equal(restoredUnseenWithNumber["Earlier lesion referral"], undefined);
assert.match(restoredUnseenWithNumber["Separate lesion referral"], /lesion #1[^.!?]*oncology referral and protocol imaging/i);

const correctedTechnicalReport = ORADS.compute(setField(qualifiedTechnicalTarget, "us_peritoneal_nodules", "other_cause"));
category(correctedTechnicalReport, 0);
assert.doesNotMatch(correctedTechnicalReport["Earlier lesion referral"] ?? "", /oncology|protocol/i);
assert.match(correctedTechnicalReport["Historical recommendation"], /lesion #1.*oncology referral.*based on unexplained peritoneal nodules/i);
const changedAttribution = setField(setField(qualifiedTechnicalTarget, "us_peritoneal_nodules", "lesion_attributed"), "us_nodule_target", "1");
const revisedAttribution = ORADS.compute(changedAttribution);
category(revisedAttribution, 0);
assert.match(revisedAttribution["Historical recommendation"], /unexplained peritoneal nodules/i);
assert.match(revisedAttribution["Earlier lesion reassessment"], /evaluate peritoneal nodules attributed on imaging to lesion #1/i);
assert.doesNotMatch(revisedAttribution["Earlier lesion referral"] ?? "", /current finding of unexplained peritoneal nodules/i);
const anotherTechnicalTarget = setField(setField(setField(firstWithNodules, "us_lesion_number", "2"),
  "study_complete", "us_simple_technical"), "us_simple_applicability", "technical_ovarian");
const distinctTechnicalReport = ORADS.compute(anotherTechnicalTarget);
category(distinctTechnicalReport, 0);
assert.equal(distinctTechnicalReport["Assessed lesion number"], "2");
assert.equal(distinctTechnicalReport["Earlier lesion referral"], undefined);
assert.match(distinctTechnicalReport["Separate lesion referral"], /lesion #1[^.]*oncology referral and protocol imaging/i);

// Starting an unnumbered lesion must not erase a documented source that
// belongs to the earlier numbered lesion.
const unnumberedB = setField(setField(selectSimpleCyst(setField(confirmed, "us_lesion_number", "")), "us_size", "4"), "us_simple_applicability", "applicable");
const unnumberedBReport = ORADS.compute(unnumberedB);
assert.equal(unnumberedB.us_nodule_target, "1");
assert.equal(unnumberedBReport["Assessed lesion number"], undefined);
assert.match(unnumberedBReport.Lesion, /simple ovarian cyst 4 cm/i);
assert.match(unnumberedBReport["Peritoneal findings"], /nodules attributed on imaging to lesion #1/i);
assert.doesNotMatch(unnumberedBReport["Peritoneal findings"], /nodules attributed on imaging to this adnexal lesion/i);
assert.doesNotMatch(unnumberedBReport["O-RADS Category"] ?? "", /US 5/i);
assert.match(unnumberedBReport["Separate lesion referral"], /lesion #1.*oncology referral and protocol imaging/i);
const retypedB = setField(setField(unnumberedB, "us_size", ""), "us_size", "4");
const revisedBReport = ORADS.compute(setField(retypedB, "us_simple_morphology", "septations_present"));
pending(revisedBReport);
assert.equal(revisedBReport["Earlier lesion referral"], undefined);
assert.equal(revisedBReport["Separate lesion referral"], unnumberedBReport["Separate lesion referral"]);
const limitedUnnumberedB = setField(setField(unnumberedB, "study_complete", "us_simple_technical"),
  "us_simple_applicability", "technical_ovarian");
const limitedUnnumberedReport = ORADS.compute(limitedUnnumberedB);
category(limitedUnnumberedReport, 0);
assert.equal(limitedUnnumberedReport["Assessed lesion number"], undefined);
assert.match(limitedUnnumberedReport["Separate lesion referral"], /lesion #1.*oncology referral and protocol imaging/i);
assert.doesNotMatch(limitedUnnumberedReport["Earlier lesion referral"] ?? "", /oncology|protocol/i);

const stagedReturn = setField(unnumberedB, "us_first_lesion_number", "1");
const returnedFirst = setField(setField(selectSimpleCyst(setField(stagedReturn, "us_first_lesion_action", "new_target")), "us_size", "10"), "us_simple_applicability", "applicable");
const returnedFirstReport = ORADS.compute(returnedFirst);
category(returnedFirstReport, 5);
assert.equal(returnedFirstReport["Assessed lesion number"], "1");
requireOncology(returnedFirstReport.Management);
const limitedReturned = ORADS.compute(setField(setField(returnedFirst, "study_complete", "us_simple_technical"),
  "us_simple_applicability", "technical_ovarian"));
category(limitedReturned, 0);
assert.match(limitedReturned["Earlier lesion assessment"], /simple ovarian cyst.*10 cm/i);
assert.match(limitedReturned["Earlier lesion referral"], /oncology referral and protocol imaging/i);
assert.match(limitedReturned.Management, /repeat (?:ultrasound|US) or MRI/i);

const secondWithAscites = assessSecondCyst(firstWithAscites);
const secondAscitesReport = ORADS.compute(secondWithAscites);
category(secondAscitesReport, 2);
assert.equal(secondAscitesReport["Assessed lesion number"], "2");
assert.match(secondAscitesReport["Peritoneal findings"], /qualifying ascites.*no other identified cause.*no peritoneal nodules/i);
actionFor(secondAscitesReport.Management, /ascites/i, consider);
assert.match(secondAscitesReport["Conditional cyst plan"], /US 2.*12 months/i);
assert.doesNotMatch(secondAscitesReport.Management, /oncology protocol/i);
assert.match(secondAscitesReport["Separate lesion referral"], /lesion #1[^.]*oncology[^.]*protocol imaging/i);
assert.match(secondAscitesReport["Separate lesion referral"], /review|arrange|refer/i);
const separateAscitesReport = ORADS.compute(setField(secondWithAscites, "us_ascites", "qualifying_other_cause"));
category(separateAscitesReport, 2);
assert.match(separateAscitesReport["Separate lesion referral"], /lesion #1[^.]*gynecologist evaluation/i);
assert.doesNotMatch(separateAscitesReport["Separate lesion referral"], /oncology|protocol/i);
actionFor(separateAscitesReport["Separate peritoneal care"], /ascites/i, independent);

// Referrals based on lesion #1 morphology also remain separate from the
// independently established surveillance plan for #2.
const firstWithClearPeritoneum = setField(confirmed, "us_peritoneal_nodules", "none");
const firstRestoredPapillae = { ...setField(firstWithClearPeritoneum, "us_finding", "unilocular"),
  us_solid_component: "papillae_4_plus_confirmed" };
const firstWithPapillae = setField(firstRestoredPapillae, "us_simple_applicability", "diagnostic_adnexal");
// A redirected simple-cyst assessment can be compatible with a later eligible
// adnexal assessment. A true exclusion still owns a separate clinical pathway.
const redirectedToAdnexa = setField(firstWithClearPeritoneum, "us_simple_applicability", "other_adnexal");
const eligibleAdnexa = setField({ ...setField(redirectedToAdnexa, "us_finding", "unilocular"),
  us_solid_component: "papillae_4_plus_confirmed" }, "us_simple_applicability", "diagnostic_adnexal");
requireOncology(referralText(ORADS.compute(eligibleAdnexa)));
const secondAfterAdnexa = ORADS.compute(assessSecondCyst(eligibleAdnexa, "different_target_applicable"));
category(secondAfterAdnexa, 2);
assert.equal(secondAfterAdnexa["Assessed lesion number"], "2");
assert.match(secondAfterAdnexa.Management, /ultrasound in 12 months/i);
assert.doesNotMatch(secondAfterAdnexa.Management, /oncology|protocol/i);
assert.match(secondAfterAdnexa["Separate lesion referral"], /lesion #1.*oncology referral and protocol imaging/i);
const excludedAdnexa = setField(eligibleAdnexa, "us_simple_applicability", "ectopic");
const secondAfterTrueExclusion = ORADS.compute(assessSecondCyst(excludedAdnexa, "different_target_applicable"));
category(secondAfterTrueExclusion, 2);
assert.match(secondAfterTrueExclusion["Earlier target assessment"], /lesion #1.*ectopic pregnancy/i);
assert.doesNotMatch(secondAfterTrueExclusion["Separate lesion referral"] ?? "", /oncology|protocol/i);
const firstPapillaryReport = ORADS.compute(firstWithPapillae);
reassessment(firstPapillaryReport);
requireOncology(referralText(firstPapillaryReport));
category(ORADS.compute(firstWithClearPeritoneum), 3);
for (const [first, referral] of [
  [firstWithPapillae, /lesion #1[^.]*oncology[^.]*protocol imaging/i],
  [firstWithClearPeritoneum, /lesion #1[^.]*gynecologist evaluation/i],
]) {
  const report = ORADS.compute(assessSecondCyst(first));
  category(report, 2);
  assert.equal(report["Assessed lesion number"], "2");
  assert.match(report.Management, /ultrasound in 12 months/i);
  assert.doesNotMatch(report.Management, /oncology|gynecologist|protocol/i);
  assert.match(report["Separate lesion referral"], referral);
  assert.match(report["Separate lesion referral"], /review|arrange|refer/i);
}

// ACR assessment table p. 1 splits smooth primarily solid CS 2–3 by
// qualifying shadowing. Scoped reassessment gives only conditional care.
const earlierSolid = setField(earlierSmall, "us_finding", "solid");
const oncologyConsultation = /gynecologist with gynecologic oncology consultation or by a gynecologic oncologist/i;
const solidReassessment = (shadowing, color, contour = "smooth") => setField({ ...earlierSolid,
  us_solid_contour: contour, us_shadowing: shadowing, us_color_score: color,
}, "us_simple_applicability", "diagnostic_adnexal");
for (const [shadowing, color, ascites, gynecology, consultation] of [
  ["no", "lesion_2", "none", false, true],
  ["edge_only", "lesion_3", "none", false, true],
  ["broad_diffuse", "lesion_2", "none", true, false],
  ["yes", "lesion_2", "none", true, true],
  ["uncertain", "lesion_2", "none", false, true],
  ["no", "2", "none", true, true],
  ["no", "lesion_3", "qualifying_unexplained", false, false],
]) {
  const solidTarget = solidReassessment(shadowing, color);
  const report = ORADS.compute(setField(solidTarget, "us_ascites", ascites));
  reassessment(report);
  assert.equal(report["Assessed lesion number"], "1");
  assert.match(report.Management, /at least 80% true solid tissue[^.]*excluding blood products and dermoid contents/i);
  assert.match(report.Management, color === "2" ? /verify.*recorded CS 2.*flow within the lesion/i : /confirm the intralesional[^.]*color score/i);
  const oncologicCare = report["Gynecologic oncology care"] ?? "";
  if (gynecology) {
    actionFor(report.Management, /gynecologist evaluation/i, /if reassessment confirms.*smooth.*intralesional/i);
    actionFor(report.Management, /consider follow-up ultrasound within 6 months if the lesion is not surgically excised/i,
      /if reassessment confirms.*smooth.*intralesional/i);
    assert.match(report.Management, /specialist ultrasound if available or MRI with an O-RADS MRI score/i);
    if (shadowing !== "no") assert.match(report.Management, /intralesional CS 2–3 with broad or diffuse shadowing/i);
  } else assert.doesNotMatch(report.Management, /gynecologist evaluation/i);
  if (consultation) {
    actionFor(oncologicCare, oncologyConsultation, /if reassessment confirms.*primarily solid.*smooth.*intralesional CS 2–3/i);
    assert.match(oncologicCare, shadowing === "uncertain" ? /shadowing.*remains equivocal after assessment/i : /no broad or diffuse shadowing/i);
    assert.match(oncologicCare, /specialist ultrasound if available.*MRI with an O-RADS MRI score.*gynecologic oncology protocol/i);
  } else assert.doesNotMatch(oncologicCare, oncologyConsultation);
  assert.doesNotMatch(oncologicCare, /^the confirmed finding|^refer/i);
  if (ascites === "qualifying_unexplained") {
    assert.match(oncologicCare, /qualifying ascites/i);
    requireOncology(oncologicCare);
  }
  if (shadowing === "no" && color === "lesion_2") {
    const secondCyst = ORADS.compute(assessSecondCyst(solidTarget));
    category(secondCyst, 2);
    assert.equal(secondCyst["Assessed lesion number"], "2");
    assert.match(secondCyst.Management, /ultrasound in 12 months/i);
    assert.doesNotMatch(secondCyst.Management, /oncology/i);
    assert.match(secondCyst["Separate lesion referral"], /lesion #1/i);
    assert.match(secondCyst["Separate lesion referral"], oncologyConsultation);
  }
}

// Qualifying fluid adds a reason for escalation without making independent
// high-risk solid descriptors depend on that fluid remaining unexplained.
for (const [contour, color, feature] of [["irregular", "lesion_2", /irregular outer contour/i],
  ["smooth", "lesion_4", /very strong intralesional flow/i],
  ["irregular", "lesion_4", /irregular outer contour or very strong intralesional flow/i]]) {
  const solidTarget = solidReassessment("no", color, contour);
  for (const ascites of ["none", "qualifying_unexplained"]) {
    const report = ORADS.compute(setField(solidTarget, "us_ascites", ascites));
    reassessment(report);
    const care = report["Gynecologic oncology care"];
    actionFor(care, feature, /if reassessment confirms.*promptly refer/i);
    requireOncology(care);
    assert.equal(care.match(/\brefer to a gynecologic oncologist\b/gi)?.length, 1);
    assert.doesNotMatch(care, oncologyConsultation);
    assert.doesNotMatch(report.Management, /gynecologist evaluation/i);
  }
}

// Confirmed tissue alone does not resolve the ACR table discriminator. A
// localized score or assessed count can justify care that a missing answer cannot.
const unassessedCare = {
  multilocular: [/confirm the intralesional color score/i,
    /if intralesional CS 1–2 is confirmed[^.!?]*oncology consultation/i,
    /if intralesional CS 3–4 is confirmed[^.!?]*oncology protocol/i],
  unilocular: [/confirm the number of true papillary projections/i,
    /if there are fewer than four[^.!?]*oncology consultation/i,
    /if four or more true papillary projections are confirmed[^.!?]*oncology protocol/i],
};
for (const [finding, tissue, color, level] of [
  ["multilocular", "tissue_confirmed", "", "unassessed"],
  ["multilocular", "tissue_confirmed", "2", "unassessed"],
  ["multilocular", "tissue_confirmed", "3", "unassessed"],
  ["multilocular", "tissue_confirmed", "lesion_2", "consultation"],
  ["multilocular", "tissue_confirmed", "lesion_3", "oncology"],
  ["unilocular", "tissue_confirmed", "", "unassessed"],
  ["unilocular", "papillae_1_3_confirmed", "", "consultation"],
  ["unilocular", "papillae_4_plus_confirmed", "", "oncology"],
  ["unilocular", "papillae_threshold_equivocal", "", "oncology"],
]) {
  const saved = { ...setField(earlierSmall, "us_finding", finding),
    us_solid_component: tissue, ...(color && { us_color_score: color }) };
  const eligible = setField(saved, "us_simple_applicability", "diagnostic_adnexal");
  const report = ORADS.compute(eligible);
  reassessment(report);
  const care = report["Gynecologic oncology care"];
  if (level === "unassessed") {
    for (const requirement of unassessedCare[finding]) assert.match(care, requirement);
    assert.doesNotMatch(care, /^Evaluation by a gynecologist|the confirmed finding supports oncology/i);
    if (!color) {
      const qualified = ORADS.compute(setField(eligible, "us_ascites", "qualifying_unexplained"));
      reassessment(qualified);
      assert.match(qualified["Gynecologic oncology care"], /^the confirmed finding of unexplained qualifying ascites/i);
      requireOncology(qualified["Gynecologic oncology care"]);
    }
  } else if (level === "consultation") {
    assert.match(care, /^Evaluation by a gynecologist with gynecologic oncology consultation/i);
    assert.doesNotMatch(care, /promptly confirm|the confirmed finding.*supports oncology/i);
  } else {
    assert.match(care, /^the confirmed finding.*supports oncology care/i);
    requireOncology(care);
    assert.doesNotMatch(care, /promptly confirm /i);
    if (tissue === "papillae_threshold_equivocal") assert.match(care, /assessed count equivocal/i);
  }
}

// A legacy solid answer is evidence to verify. Treat neither historic color
// nor tissue as confirmed, and require the discriminator for lower-intensity care.
function checkLegacySeptatedCare(care, peritonealReason) {
  assert.match(care, /confirm[^.!?]*true solid tissue/i);
  assert.match(care, /confirm[^.!?]*intralesional color score/i);
  assert.match(care, /adjacent ovarian tissue|surrounding ovarian parenchyma/i);
  const actions = care.split(/[.!?]+/u).map(sentence => sentence.trim());
  const consultation = actions.filter(sentence => /oncology consultation/i.test(sentence));
  const escalation = actions.filter(sentence => /refer to a gynecologic oncologist.*oncology protocol/i.test(sentence));
  assert.equal(escalation.length, 1, care);
  if (peritonealReason) {
    assert.equal(consultation.length, 0, care);
    const priority = actions.findIndex(sentence => peritonealReason.test(sentence) && /takes precedence/i.test(sentence));
    assert.notEqual(priority, -1);
    assert.match(actions[priority], /if reassessment confirms.*a cyst with a true solid component/i);
    assert.equal(actions[priority + 1], escalation[0]);
    assert.match(escalation[0], /in that case.*oncology protocol.*without waiting for the intralesional color score/i);
    return;
  }
  assert.equal(consultation.length, 1, care);
  assert.match(consultation[0], /^if.*true solid tissue.*CS 1–2/i);
  assert.match(consultation[0], /no (?:qualifying|independent|other high-risk)/i);
  assert.match(escalation[0], /^if.*true solid tissue.*CS 3–4/i);
}
for (const color of ["", "2"]) {
  for (const [fluid, nodules, reason] of [
    ["none", "none", null],
    ["qualifying_other_cause", "other_cause", null],
    ["qualifying_unexplained", "none", /unexplained qualifying ascites/i],
    ["none", "unexplained", /unexplained peritoneal nodules/i],
  ]) {
    const saved = { ...setField(earlierSmall, "us_finding", "multilocular"),
      us_solid_component: "solid", ...(color && { us_color_score: color }) };
    const eligible = setField(saved, "us_simple_applicability", "diagnostic_adnexal");
    const withFindings = setField(setField(eligible, "us_ascites", fluid), "us_peritoneal_nodules", nodules);
    const currentReport = ORADS.compute(withFindings);
    reassessment(currentReport);
    checkLegacySeptatedCare(currentReport["Gynecologic oncology care"] ?? "", reason);
    const second = ORADS.compute(assessSecondCyst(withFindings));
    assert.equal(second["Assessed lesion number"], "2");
    if (nodules === "unexplained") pending(second);
    else category(second, 2);
    assert.doesNotMatch(second.Management, /oncology|protocol/i);
    assert.match(second["Separate lesion referral"], /lesion #1/i);
    checkLegacySeptatedCare(second["Separate lesion referral"], reason);
  }
}

const localizedLegacyTissue = setField({ ...setField(earlierSmall, "us_finding", "multilocular"),
  us_solid_component: "solid", us_color_score: "lesion_2" }, "us_simple_applicability", "diagnostic_adnexal");
const localizedLegacyReport = ORADS.compute(localizedLegacyTissue);
reassessment(localizedLegacyReport);
const localizedLegacyCare = localizedLegacyReport["Gynecologic oncology care"] ?? "";
assert.match(localizedLegacyCare, /if.*true solid tissue.*CS 1–2[^.!?]*oncology consultation/i);
assert.doesNotMatch(localizedLegacyCare, /^evaluation by a gynecologist|the confirmed finding/i);

// Correcting an intervening exclusion does not erase the earlier documented
// recommendation. A new eligible description still needs its own morphology.
const equivocalBeforePid = setField({
  modality: "us", study_complete: "yes", us_finding: "unilocular", us_exam_context: true,
  us_solid_component: "papillae_threshold_equivocal", ...clear,
}, "us_simple_applicability", "diagnostic_adnexal");
assert.equal(equivocalBeforePid.us_technical_target_kind, undefined);
requireOncology(ORADS.compute(equivocalBeforePid)["Gynecologic oncology care"]);
const limitedBeforePid = setField(setField(equivocalBeforePid, "study_complete", "us_simple_technical"),
  "us_simple_applicability", "technical_ovarian");
const reopenedBeforePid = setField(setField(limitedBeforePid, "study_complete", "yes"), "us_finding", "unilocular");
const pidAfterReopening = setField(reopenedBeforePid, "us_simple_applicability", "pid");
const excludedByPid = ORADS.compute(pidAfterReopening);
pending(excludedByPid);
assert.match(excludedByPid.Assessment, /not applicable/i);
assert.equal(excludedByPid["Gynecologic oncology care"], undefined);
assert.match(excludedByPid["Earlier lesion referral"], /oncology referral and protocol imaging.*historical/i);

const limitedAfterPid = setField(setField(pidAfterReopening, "study_complete", "us_simple_technical"),
  "us_simple_applicability", "technical_ovarian");
const technicalPidCorrection = setField(limitedAfterPid, "us_technical_scope_resolution", "corrected_applicable");
const correctedTechnicalPidReport = ORADS.compute(technicalPidCorrection);
category(correctedTechnicalPidReport, 0);
assert.match(correctedTechnicalPidReport["Earlier target assessment"], /pelvic inflammatory disease.*explicitly corrected/i);
assert.match(correctedTechnicalPidReport["Earlier lesion referral"], /oncology referral and protocol imaging.*historical/i);

const reopenedAfterCorrection = setField(setField(technicalPidCorrection, "study_complete", "yes"),
  "us_finding", "unilocular");
const diagnosticPidCorrection = setField(reopenedAfterCorrection,
  "us_simple_applicability", "diagnostic_corrected_applicable");
const correctedDiagnosticPidReport = ORADS.compute(diagnosticPidCorrection);
reassessment(correctedDiagnosticPidReport);
assert.match(correctedDiagnosticPidReport["Earlier target assessment"], /pelvic inflammatory disease.*explicitly corrected/i);
const earlierPapillaryCare = [correctedDiagnosticPidReport["Earlier lesion referral"],
  correctedDiagnosticPidReport["Gynecologic oncology care"]].filter(Boolean).join(" ");
assert.match(earlierPapillaryCare, /oncology referral and protocol imaging.*assessed count equivocal across four/i);
assert.match(earlierPapillaryCare, /historical.*reconcile/i);
assert.doesNotMatch(earlierPapillaryCare, /the confirmed finding/i);

// A corrected PID decision does not establish why an archived assessment
// was excluded or resolve another documented reason for that assessment.
const excludedPidSnapshot = diagnosticPidCorrection.us_prior_lesion_findings.find(row => row.assessmentStatus === "excluded");
assert.deepEqual(excludedPidSnapshot.exclusions, ["pid"]);
for (const originalReasons of [null, ["ectopic"]]) {
  const archivedSnapshot = { ...excludedPidSnapshot };
  if (originalReasons) archivedSnapshot.exclusions = originalReasons;
  else delete archivedSnapshot.exclusions;
  const archivedHistory = diagnosticPidCorrection.us_prior_lesion_findings.map(row =>
    row === excludedPidSnapshot ? archivedSnapshot : row);
  const archivedReport = ORADS.compute({ ...diagnosticPidCorrection, us_prior_lesion_findings: archivedHistory });
  reassessment(archivedReport);
  assert.match(archivedReport["Earlier target assessment"], /pelvic inflammatory disease.*explicitly corrected/i);
  assert.match(archivedReport["Earlier lesion assessment"], /papillary projections.*remains equivocal/i);
  assert.doesNotMatch([referralText(archivedReport), archivedReport["Earlier lesion referral"],
    archivedReport["Separate lesion referral"]].join(" "), /oncology referral and protocol imaging/i);
  if (!originalReasons) assert.match(archivedReport["Earlier lesion assessment"],
    /earlier exclusion has no recorded reason.*review the original assessment before carrying forward an earlier referral/i);
}

// Confirmed tissue keeps its own consultation indication when separate ascites
// no longer justifies escalation to the oncology protocol.
const firstWithTissue = setField({ ...firstRestoredPapillae, us_solid_component: "papillae_1_3_confirmed" },
  "us_simple_applicability", "diagnostic_adnexal");
const escalatedTissue = setField(firstWithTissue, "us_ascites", "qualifying_unexplained");
requireOncology(referralText(ORADS.compute(escalatedTissue)));
const secondAfterTissue = assessSecondCyst(escalatedTissue);
assert.match(ORADS.compute(secondAfterTissue)["Separate lesion referral"], /lesion #1[^.]*oncology[^.]*protocol imaging/i);
const tissueWithSeparateCause = ORADS.compute(setField(secondAfterTissue, "us_ascites", "qualifying_other_cause"));
category(tissueWithSeparateCause, 2);
assert.match(tissueWithSeparateCause["Separate lesion referral"], /lesion #1[^.]*gynecologic oncology consultation/i);
assert.doesNotMatch(tissueWithSeparateCause["Separate lesion referral"], /protocol imaging/i);

// GC3 assigns the score and surveillance to the assessed lesion. Nodules
// attributed to another numbered lesion still require separate assessment.
for (const [size, grade] of [["8", 2], ["10", 3]]) {
  const target = setField(setField(setField(initialCyst, "us_lesion_number", "2"), "us_size", size), "us_ascites", "none");
  const observed = setField(target, "us_peritoneal_nodules", "lesion_attributed");
  checkUnlinked(observed);
  const same = ORADS.compute(setField(observed, "us_nodule_target", "2"));
  if (grade === 3) {
    category(same, 5);
    assert.match(same.Management, /referr?al.*oncolog.*imaging.*protocol/i);
  } else {
    pending(same);
    assert.match(same.Management, /specialist/i);
  }
  const separate = setField(observed, "us_nodule_target", "1");
  for (const fluid of ["none", "nonqualifying", "qualifying_other_cause"]) {
    const report = ORADS.compute(setField(separate, "us_ascites", fluid));
    category(report, grade);
    assert.match(report["O-RADS Category"], /lesion #2/i);
    assert.match(report["Lesion malignancy risk"], grade === 2 ? /^<1%$/ : /^1% to <10%$/);
    assert.equal(report["Malignancy Risk"], undefined);
    assert.equal(report["Assessed lesion number"], "2");
    assert.match(report["Peritoneal findings"], /nodules.*lesion #1.*current.*lesion #2/i);
    assert.match(report.Management, grade === 2 ? /ultrasound in 12 months/i : /gynecologist.*if not (?:surgically )?excised.*within 6 months/i);
    assert.equal(report["Conditional cyst plan"], undefined);
    assert.match(report["Separate peritoneal care"], /assess|evaluat|manage/i);
    assert.match(report["Separate peritoneal care"], /lesion #1/i);
    assert.match(report["Overall management"], /highest.*(?:score|category)|highest.scoring/i);
    assert.doesNotMatch(report["Overall management"] + " " + report["Separate peritoneal care"], /lesion #1.{0,30}(?:US [1-5]\b|[0-9]+%)/i);
    if (fluid === "qualifying_other_cause") actionFor(report["Separate peritoneal care"], /ascites/i, independent);
  }
  for (const fluid of ["qualifying_unexplained", "qualifying_cause_uncertain"]) {
    const report = ORADS.compute(setField(separate, "us_ascites", fluid));
    if (grade === 3 && fluid === "qualifying_unexplained") {
      category(report, 5);
      assert.match(report.Management, /referr?al.*oncolog.*imaging.*protocol/i);
    } else {
      if (grade === 3) pending(report);
      else category(report, 2);
      assert.match(report["Conditional cyst plan"], grade === 2 ? /12 months/i : /within 6 months/i);
    }
    assert.match(report["Peritoneal findings"], /lesion #1.*current.*lesion #2/i);
    assert.match(report["Overall management"], /highest/i);
    actionFor([report.Management, report["Separate peritoneal care"]].join(" "), /ascites/i, consider);
  }
  const withoutFluid = { ...separate };
  delete withoutFluid.us_ascites;
  const unassessedFluid = ORADS.compute(withoutFluid);
  if (grade === 3) pending(unassessedFluid);
  else category(unassessedFluid, 2);
  assert.match(unassessedFluid["Conditional cyst plan"], grade === 2 ? /12 months/i : /within 6 months/i);
  assert.match(unassessedFluid["Peritoneal findings"], /confirm whether qualifying ascites is present/i);
  assert.match(unassessedFluid["Overall management"], /highest/i);
}
const uncertainMenopause = evaluate(5, "", { us_lesion_number: "2", us_ascites: "none", us_peritoneal_nodules: "lesion_attributed", us_nodule_target: "1" });
category(uncertainMenopause, 2);
assert.match(uncertainMenopause.Management, /confirm menopausal status/i);
assert.doesNotMatch(uncertainMenopause.Management, /12 months|no routine imaging/i);
assert.equal(uncertainMenopause["Conditional cyst plan"], undefined);
category(ORADS.compute(setField(secondSimple, "us_nodule_target", "2")), 5);
category(ORADS.compute(setField(secondSimple, "us_peritoneal_nodules", "unexplained")), 5);
for (const unusable of [{ us_nodule_target: "confirmed_current" }, { us_nodule_target: "0" },
  { us_lesion_number: "", us_nodule_target: "2" }]) {
  checkUnlinked({ ...secondSimple, ...unusable });
}

const reclassified = setField(linkedCyst, "us_finding", "unilocular");
const unconfirmedReclassification = ORADS.compute(reclassified);
noLesionDirectedAdvice(unconfirmedReclassification);
assert.match(unconfirmedReclassification.Assessment, /eligibility pending/i);
const reassessLinked = ORADS.compute(setField(reclassified, "us_simple_applicability", "diagnostic_adnexal"));
reassessment(reassessLinked);
assert.match(reassessLinked["Peritoneal findings"], /nodules.*this adnexal lesion.*lesion #1/i);
actionFor(reassessLinked["Separate peritoneal care"], /nodules/i, /specialist/i);
const returned = setField(selectSimpleCyst(reclassified), "us_size", "8");
const unconfirmedReturn = ORADS.compute(returned);
pending(unconfirmedReturn);
assert.match(unconfirmedReturn.Management, /eligib|applicab|appropriate/i);
const confirmedReturn = ORADS.compute(setField(returned, "us_simple_applicability", "applicable"));
pending(confirmedReturn);
assert.match(confirmedReturn["Morphology assessment"], /US 2\b/);
assert.match(confirmedReturn["Peritoneal findings"], /nodules.*this adnexal lesion.*lesion #1/i);
assert.match(confirmedReturn.Management, /specialist/i);

for (const scope of ["pid", "no_assessable_target", "uncertain", undefined]) {
  const report = ORADS.compute(scope ? setField(seenNodules, "us_simple_applicability", scope) : seenNodules);
  pending(report);
  assert.match(report["Peritoneal findings"], /nodules.*no other identified cause/i);
  assert.equal(report["Conditional cyst plan"], undefined);
  if (scope === "pid" || scope === "no_assessable_target") assert.match(report.Assessment, /not applicable/i);
}
pending(ORADS.compute({ ...current, ...clear, us_size: 10, study_complete: "no" }));
for (const input of [{ us_size: "" }, { us_size: 0 }, { us_size: "10 cm" }, { us_size: 8, us_finding: "simple_cyst" }]) {
  pending(ORADS.compute({ ...current, ...clear, us_menopausal: "premenopausal", ...input }));
}
const conflicting = evaluate(10, "", { us_solid_component: "papillary_1_3", us_peritoneal_nodules: "unexplained" });
pending(conflicting);
assert.match(conflicting["Peritoneal findings"], /nodules.*no other identified cause/i);
console.log("Verified the ACR criteria for classic benign lesions and the confirmed simple ovarian cyst pathway.");
