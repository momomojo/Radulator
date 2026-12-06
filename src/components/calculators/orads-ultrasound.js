const ALMOST_CERTAINLY_BENIGN = "O-RADS US 2 - Almost Certainly Benign";
const HIGH_RISK = "O-RADS US 5 - High Risk";
const LOW_RISK_MANAGEMENT = "Gynecologist evaluation. If not surgically excised, consider follow-up ultrasound within 6 months.";
const INTERMEDIATE_RISK_MANAGEMENT = "Gynecologist with gynecologic oncology consultation or referral to a gynecologic oncologist. Imaging options include specialist ultrasound if available, MRI with O-RADS MRI scoring, or imaging per gynecologic oncology protocol.";
const HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const MENOPAUSE_FOLLOWUP = "Confirm menopausal status to determine the initial follow-up recommendation.";
const SIMPLE = "simple_ovarian_cyst";
const SEPTATED = ["bilocular", "multilocular_3_plus", "septated_count_uncertain", "multilocular"];
export const isSeptated = finding => SEPTATED.includes(finding);
export const isSolidUS = finding => finding === "solid_confirmed";
const OTHER_LESIONS = ["classic_benign", "unilocular", ...SEPTATED, "solid_confirmed"];
const LESION_NAMES = {
  unilocular: "Unilocular non-simple cyst", bilocular: "Bilocular cyst",
  multilocular_3_plus: "Multilocular cyst (three or more locules)", multilocular: "Septated cyst", septated_count_uncertain: "Septated cyst (2 versus ≥3 locules on assessment)",
  solid_confirmed: "Confirmed primarily solid adnexal lesion",
};
// The same observation appears at selection and in the report. Record each
// finding separately so that the cause of fluid cannot explain away nodules.
export const ascitesOptions = [
  { value: "none", label: "No peritoneal fluid seen" },
  { value: "nonqualifying", label: "Fluid present below the threshold for O-RADS ascites" },
  { value: "qualifying_unexplained", label: "Qualifying ascites with no other identified cause" },
  { value: "qualifying_other_cause", label: "Qualifying ascites with a confirmed separate cause" },
  { value: "qualifying_cause_uncertain", label: "Qualifying ascites is present, but its cause is uncertain" },
  { value: "uncertain", label: "The presence or extent of ascites is uncertain" },
];

export const noduleOptions = [
  { value: "none", label: "No peritoneal nodules seen" },
  { value: "unexplained", label: "Peritoneal nodules with no other identified cause" },
  { value: "other_cause", label: "Peritoneal nodules with a confirmed separate cause" },
  { value: "present_cause_uncertain", label: "Peritoneal nodules are present, but their cause is uncertain" },
  { value: "uncertain", label: "The presence of peritoneal nodules is uncertain" },
];

function positiveSize(value) {
  const raw = typeof value === "string" ? value.trim() : value;
  if (typeof raw !== "number" && (typeof raw !== "string" || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))) return NaN;
  const cm = Number(raw);
  return Number.isFinite(cm) && cm > 0 ? cm : NaN;
}

function simpleCystConflict(vals) {
  // An old positive color score does not locate the flow, and "shadowing"
  // did not distinguish a true shadow from edge artifact. Request clarification.
  return (vals.us_solid_component && vals.us_solid_component !== "none") ||
    (vals.us_inner_wall && vals.us_inner_wall !== "smooth") || vals.us_solid_contour ||
    ["broad_diffuse", "yes", "uncertain"].includes(vals.us_shadowing) || ["2", "3", "4"].includes(String(vals.us_color_score));
}

function simpleCyst(vals, size) {
  if (!Number.isFinite(size)) return { Error: "Enter a positive lesion size in cm." };
  if (simpleCystConflict(vals)) {
    return { Error: "Recharacterize the ovarian lesion. Confirm the smooth wall and absence of solid tissue. If flow or shadowing was recorded, verify its location and source, then reselect the finding that describes this lesion." };
  }
  const details = { Lesion: `Simple ovarian cyst ${size} cm`, Guideline: "ACR O-RADS US v2022", "Management context": MANAGEMENT_CONTEXT };
  if (size >= 10) {
    return {
      ...details, "O-RADS Category": "O-RADS US 3 - Low Risk", "Malignancy Risk": "1% to <10%",
      Management: LOW_RISK_MANAGEMENT, _severity: "warning",
    };
  }
  const pre = vals.us_menopausal === "premenopausal";
  const menopauseUnknown = !pre && vals.us_menopausal !== "postmenopausal";
  if (size <= 3 && menopauseUnknown) return { Error: "Please select menopausal status." };
  if (pre && size <= 3) {
    return {
      ...details, Lesion: `Physiologic follicle ${size} cm`, "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "N/A", Management: "No routine imaging follow-up", _severity: "success",
    };
  }
  return {
    ...details, "O-RADS Category": ALMOST_CERTAINLY_BENIGN, "Malignancy Risk": "<1%",
    Management: size <= 5 && menopauseUnknown ? MENOPAUSE_FOLLOWUP
      : size > 5 || (!pre && size > 3) ? "Follow-up ultrasound in 12 months" : "No routine imaging follow-up",
    _severity: "success",
  };
}

// The ACR US 2 rows share management for smooth non-simple unilocular and bilocular cysts.
function smoothCyst(vals, size) {
  const management = size > 3 ? "Follow-up ultrasound in 6 months"
    : vals.us_menopausal === "premenopausal" ? "No routine imaging follow-up"
    : vals.us_menopausal === "postmenopausal" ? "Follow-up ultrasound in 12 months" : MENOPAUSE_FOLLOWUP;
  return { "O-RADS Category": ALMOST_CERTAINLY_BENIGN, "Malignancy Risk": "<1%",
    Lesion: `${LESION_NAMES[vals.us_finding]} ${size} cm`, Management: management, Guideline: "ACR O-RADS US v2022",
    "Management context": MANAGEMENT_CONTEXT, _severity: "success" };
}

function normalOvary(vals, size) {
  let finding = "Visualized normal ovary with no adnexal lesion";
  const recorded = value => value !== undefined && value !== null && value !== "";
  const morphology = [vals.us_inner_wall, vals.us_solid_component, vals.us_solid_contour, vals.us_color_score, vals.us_shadowing];
  if (vals.us_finding === "no_lesion") {
    if ([vals.us_size, vals.us_physiologic_pattern, ...morphology].some(recorded)) {
      return { Error: "A lesion measurement, descriptor or assessment was also recorded. Reconcile it with the no-lesion finding. If an adnexal lesion is present, select its primary finding before grading." };
    }
  } else {
    if (vals.us_menopausal !== "premenopausal") return { Error: "Confirm premenopausal status before classifying a physiologic ovarian finding. Otherwise select the actual primary finding." };
    if (vals.us_physiologic_pattern !== "follicle" && vals.us_physiologic_pattern !== "corpus_luteum") {
      return { Error: "Confirm the typical follicle or corpus luteum pattern, or select the actual primary lesion descriptors." };
    }
    if (!Number.isFinite(size)) return { Error: "Enter a positive largest diameter in cm for the physiologic finding." };
    if (size > 3) return { Error: "This diameter exceeds 3 cm. Reassess the primary finding. A corpus luteum can occasionally be larger and needs individual characterization." };
    const follicle = vals.us_physiologic_pattern === "follicle";
    const color = String(vals.us_color_score ?? "");
    if (!follicle && color) return { Error: "A separate Doppler color score was recorded. Confirm whether flow was circumferential and peripheral or internal before classifying a corpus luteum." };
    if (vals.us_solid_contour ||
        (vals.us_inner_wall && vals.us_inner_wall !== "smooth") ||
        (vals.us_solid_component && vals.us_solid_component !== "none") ||
        (vals.us_shadowing && vals.us_shadowing !== "no") || (follicle && color && color !== "1")) {
      return { Error: "Reconcile the recorded lesion morphology and Doppler findings with the selected physiologic pattern. Select the actual primary lesion if the findings are atypical." };
    }
    finding = `${follicle ? "Physiologic follicle" : "Typical corpus luteum"} ${size} cm`;
  }
  return { "O-RADS Category": "O-RADS US 1 - Normal/Physiologic", "Malignancy Risk": "N/A",
    Finding: finding, Management: "No routine imaging follow-up", Guideline: "ACR O-RADS US v2022",
    "Management context": MANAGEMENT_CONTEXT, _severity: "success" };
}

const ELIGIBLE_MORPHOLOGY = {
  us3: "O-RADS US 3 on morphology.",
  us4: "O-RADS US 4 on morphology.",
  us3_4: "US 3 or 4 on morphology. The exact category needs further characterization.",
  us4_5: "US 4 or 5 on morphology. Additional descriptors are needed for the exact category.",
  us3_5: "US 3, 4 or 5 on morphology. Additional descriptors are needed for the exact category.",
  us3_or_5: "US 3 or 5 on morphology. Additional descriptors are needed for the exact category.",
};

// Complete each unrecorded cyst descriptor with the applicable ACR rows. An exact
// score, or eligibility for a peritoneal upgrade, must hold for every remaining row.
function cystMorphology(vals, size) {
  const { us_finding: finding, us_inner_wall: wall, us_solid_component: component } = vals;
  const color = String(vals.us_color_score ?? "");
  const unilocular = finding === "unilocular";
  const grades = [];
  const mayBeSmall = !Number.isFinite(size) || size < 10;
  const mayBeLarge = !Number.isFinite(size) || size >= 10;
  if (!component || component === "none") {
    // Item 8 applies the higher risk row when the two counts were actually assessed.
    // The earlier grouped answer does not document that diagnostic comparison.
    const counts = finding === "multilocular" ? ["bilocular", "multilocular_3_plus"]
      : [finding === "septated_count_uncertain" ? "multilocular_3_plus" : finding];
    for (const count of counts) {
      if (wall !== "smooth") grades.push(unilocular ? 3 : 4);
      if (wall === "irregular") continue;
      if (count === "multilocular_3_plus") {
        if (mayBeSmall && color !== "4") grades.push(3);
        if (mayBeLarge || !color || color === "4") grades.push(4);
      } else {
        if (mayBeSmall) grades.push(2);
        if (mayBeLarge) grades.push(3);
      }
    }
  }
  if (component !== "none") {
    if (unilocular) {
      if (!["papillary_4_plus", "solid_type_uncertain"].includes(component)) grades.push(4);
      if (!component || ["solid", "papillary_4_plus", "solid_type_uncertain"].includes(component)) grades.push(5);
    } else {
      if (!color || ["1", "2"].includes(color)) grades.push(4);
      if (!color || ["3", "4"].includes(color)) grades.push(5);
    }
  }
  const low = Math.min(...grades);
  const high = Math.max(...grades);
  if (low === high) return { 2: "low", 3: "us3", 4: "us4", 5: "high" }[low];
  if (low === 2) return "";
  if (low === 3 && high === 5 && !grades.includes(4)) return "us3_or_5";
  return `us${low}_${high}`;
}

function peritonealBaseline(vals, size) {
  const { us_finding: finding, us_solid_contour: contour } = vals;
  if (finding === SIMPLE) {
    if (!Number.isFinite(size) || simpleCystConflict(vals)) return "";
    return size >= 10 ? "us3" : "low";
  }
  if (finding === "no_lesion" || finding === "physiologic") return "low";
  if (isSolidUS(finding)) {
    const color = String(vals.us_color_score ?? "");
    if (contour === "irregular" || color === "4") return "high";
    if (!contour) {
      if (color === "1" || vals.us_shadowing === "broad_diffuse") return "us3_or_5";
      if (color && ["no", "edge_only", "uncertain"].includes(vals.us_shadowing)) return "us4_5";
      return "us3_5";
    }
    if (color === "1") return "us3";
    if (!color) return vals.us_shadowing === "broad_diffuse" ? "us3_or_5" : "us3_5";
    if (vals.us_shadowing === "broad_diffuse") return "us3";
    if (["no", "edge_only", "uncertain"].includes(vals.us_shadowing)) return "us4";
    return "us3_4";
  }
  return cystMorphology(vals, size);
}

function peritonealAssessment(vals) {
  const { us_ascites: fluid, us_peritoneal_nodules: nodules } = vals;
  const earlier = [vals.us_peritoneal, vals.peritoneal].filter(Boolean);
  const hasHistory = earlier.length > 0;
  const priorFinding = hasHistory && earlier.every(value => value === "none")
    ? "The earlier combined negative is historical and is not linked to this ultrasound examination."
    : earlier.includes("other_cause")
    ? "The earlier answer recorded a separate cause without identifying which finding it explained."
    : earlier.some(value => ["present", "us_unexplained_ascites_or_nodules"].includes(value))
      ? "The earlier combined answer recorded ascites or nodules without separate assessments."
      : "The earlier answer does not establish which finding qualified or its cause.";

  if (!fluid && !nodules) {
    if (!hasHistory) return { state: "missing", observation: "" };
    return { state: "unconfirmed", observation: `${priorFinding} Reconfirm ascites and peritoneal nodules separately.` };
  }

  const fluidLabel = fluid === "cul_de_sac_only" ? "Fluid confined to the cul-de-sac (does not meet the O-RADS ascites definition)"
    : ascitesOptions.find(({ value }) => value === fluid)?.label;
  const noduleLabel = noduleOptions.find(({ value }) => value === nodules)?.label;
  const partialHistory = hasHistory && !(fluidLabel && noduleLabel);
  const current = `${fluidLabel || "Confirm whether qualifying ascites is present and its cause"}. ${noduleLabel || "Confirm whether peritoneal nodules are present and their cause"}.`;
  let observation = current;
  if (partialHistory) observation += ` ${priorFinding} Complete the remaining separate assessment.`;
  else if (hasHistory) observation += " The current separate assessments supersede the earlier combined entry.";
  if (fluid === "qualifying_unexplained" || nodules === "unexplained") return { state: "positive", observation };
  if (partialHistory) return { state: "unconfirmed", observation };
  const clear = ["none", "nonqualifying", "cul_de_sac_only", "qualifying_other_cause"].includes(fluid) && ["none", "other_cause"].includes(nodules);
  return { state: clear ? "clear" : "uncertain", observation };
}

export function diagnosticUS(vals) {
  return vals.modality === "us" && ["yes", "us_one_visualized"].includes(vals.study_complete);
}

const PRIOR_ASSESSMENTS = { low_baseline: "US 1 or 2", us2: "US 2", us3_4: "US 3 or 4",
  eligible_baseline: "US 3 or higher", high_baseline: "US 5", unconfirmed: "unconfirmed" };

function earlierSolidDetails(vals) {
  const parts = [];
  const size = positiveSize(vals.us_size);
  const lesion = Number.isFinite(size) ? `Earlier solid lesion entry, ${size} cm, composition unconfirmed` : "Earlier solid lesion entry, composition and diameter unconfirmed";
  if (vals.us_solid_contour) parts.push(["smooth", "irregular"].includes(vals.us_solid_contour) ? `${vals.us_solid_contour} outer contour` : "unrecognized outer contour");
  if (vals.us_color_score) parts.push(["1", "2", "3", "4"].includes(String(vals.us_color_score)) ? `Doppler CS ${vals.us_color_score}` : "unrecognized color score");
  const shadows = { yes: "shadowing present, type unconfirmed", no: "no shadowing", broad_diffuse: "broad or diffuse shadowing",
    edge_only: "refractive edge artifact only", uncertain: "uncertain between broad/diffuse shadowing and edge artifact" };
  if (vals.us_shadowing) parts.push(Object.hasOwn(shadows, vals.us_shadowing) ? shadows[vals.us_shadowing] : "unrecognized shadowing entry");
  if (vals.us_inner_wall) parts.push(["smooth", "irregular"].includes(vals.us_inner_wall) ? `${vals.us_inner_wall} cyst wall or septation` : "unrecognized cyst wall entry");
  const components = { excluded_contents: "only blood products or dermoid contents without qualifying solid tissue", none: "no cyst solid component", solid: "cyst solid component present", nonpapillary: "nonpapillary solid component",
    papillary_1_3: "1–3 papillary projections", papillary_4_plus: "at least 4 papillary projections", solid_type_uncertain: "papillary count uncertain" };
  if (vals.us_solid_component) parts.push(Object.hasOwn(components, vals.us_solid_component) ? components[vals.us_solid_component] : "unrecognized cyst solid-component entry");
  if (vals.us_physiologic_pattern) parts.push(["follicle", "corpus_luteum"].includes(vals.us_physiologic_pattern)
    ? `recorded physiologic pattern of ${vals.us_physiologic_pattern.replace("_", " ")}` : "unconfirmed physiologic pattern");
  return { Lesion: lesion, ...(parts.length > 0 && { "Earlier lesion descriptors": parts.join(". ") }) };
}

const QUALIFIED_COMPONENTS = { qualified_pp_1_3: "papillary_1_3", qualified_pp_4_plus: "papillary_4_plus",
  qualified_nonpapillary: "nonpapillary", qualified_solid: "solid", qualified_pp_uncertain: "solid_type_uncertain" };
const LESION_COLOR = { lesion_1: "1", lesion_2: "2", lesion_3: "3", lesion_4: "4", parenchymal_only: "1" };

// Earlier positive answers did not distinguish the ACR criteria from mimics.
// They can flag a discordant record, but cannot establish qualifying tissue or flow.
function readUSDescriptors(raw) {
  const vals = { ...raw };
  const history = [];
  const cyst = raw.us_finding === "unilocular" || isSeptated(raw.us_finding);
  const component = raw.us_solid_component;
  if (Object.hasOwn(QUALIFIED_COMPONENTS, component)) vals.us_solid_component = QUALIFIED_COMPONENTS[component];
  else if (component === "excluded_contents" && cyst) vals.us_solid_component = "none";
  else if (cyst && Object.values(QUALIFIED_COMPONENTS).includes(component)) {
    vals.us_solid_component = "";
    history.push("The earlier cyst component entry did not distinguish qualifying tissue from blood products or dermoid contents, or confirm the three-sided fluid criterion for papillae. Reassess the component.");
  }
  if (raw.us_inner_wall === "irregular_lt3") vals.us_inner_wall = "irregular";
  else if (cyst && raw.us_inner_wall === "irregular") {
    vals.us_inner_wall = "";
    if (component === "none") vals.us_solid_component = "";
    history.push("Reassess the earlier irregular wall or septum and measure the height of the focal thickening to distinguish irregularity from a qualifying solid component.");
  }
  if (Object.hasOwn(LESION_COLOR, raw.us_color_score)) vals.us_color_score = LESION_COLOR[raw.us_color_score];
  else if (["2", "3", "4"].includes(String(raw.us_color_score)) && (cyst || isSolidUS(raw.us_finding))) {
    // A positive color value retained on a unilocular record with no component
    // still requires reconciliation. It is never evidence for a higher score.
    if (raw.us_finding !== "unilocular" || (component && component !== "none" && component !== "excluded_contents")) vals.us_color_score = "";
    history.push(`Earlier CS ${raw.us_color_score} did not localize flow to the lesion. Reassess whole-lesion Doppler separately from surrounding ovarian blood flow.`);
  }
  return { vals, history };
}

// A retained value is a current observation only if its question applies to
// this diagnostic target and the underlying assessment accepts its morphology.
function addObservationNotes(result, raw, vals) {
  const cyst = vals.us_finding === "unilocular" || isSeptated(vals.us_finding);
  const solid = isSolidUS(vals.us_finding);
  const current = diagnosticUS(vals) && (cyst || solid) && !result.Error && !result["Morphology discrepancy"];
  const unresolved = [];
  function note(applies, key, text, observation) {
    if (current && applies) result[key] = text;
    else unresolved.push(observation);
  }

  if (raw.us_solid_component === "excluded_contents") {
    note(cyst, "Cyst contents", "Only clot, other blood products or dermoid contents were recorded. The general morphology assessment assumes a typical classic benign lesion was considered separately.", "the cyst contents entry");
  }
  if (raw.us_color_score === "parenchymal_only") {
    note(acceptsUSColorScore(raw), "Doppler assessment", "No flow in the assessed lesion (CS 1). Flow is confined to the surrounding ovarian parenchyma.", "the surrounding-parenchymal Doppler entry");
  }
  const higher = " The higher-risk alternative is used when assigning the morphology category.";
  if (raw.us_finding === "septated_count_uncertain") {
    note(cyst, "Feature selection", "Two versus at least three locules could not be distinguished." + higher, "the uncertain locule count");
  }
  if (raw.us_solid_component === "qualified_pp_uncertain") {
    note(vals.us_finding === "unilocular", "Feature selection", "It is uncertain whether the solid component contains at least four papillary projections." + higher, "the uncertain papillary count");
  }
  if (raw.us_shadowing === "uncertain") {
    note(solid && vals.us_solid_contour === "smooth", "Feature selection", "Qualifying broad or diffuse shadowing could not be distinguished from edge artifact." + higher, "the uncertain shadowing entry");
  }
  if (unresolved.length) {
    const context = `Verify ${unresolved.join(" and ")} against a current assessable lesion before applying it.`;
    if (result.Error) result.Error += " " + context;
    else result["Unresolved US observations"] = context;
  }
}

export function acceptsUSColorScore(vals) {
  return diagnosticUS(vals) && (isSeptated(vals.us_finding) || isSolidUS(vals.us_finding) ||
    (vals.us_finding === "unilocular" && Object.hasOwn(QUALIFIED_COMPONENTS, vals.us_solid_component)));
}

export function assessUltrasound(raw) {
  const { vals, history } = readUSDescriptors(raw);
  const result = ultrasoundResult(vals);
  if (history.length) {
    if (result.Error) result.Error += " " + history.join(" ");
    else result["Earlier US descriptors"] = history.join(" ");
  }
  addObservationNotes(result, raw, vals);
  if (vals.us_finding === "solid") {
    // A surrounding-only answer on an unconfirmed target has no lesion CS.
    const earlier = earlierSolidDetails(raw.us_color_score === "parenchymal_only" ? { ...vals, us_color_score: "" } : vals);
    if (result.Error) result.Error += " " + Object.values(earlier).join(". ");
    else Object.assign(result, earlier);
  }
  const previous = vals.us_morphology_baseline;
  if (Object.hasOwn(PRIOR_ASSESSMENTS, previous)) {
    const history = `The earlier manual entry was ${PRIOR_ASSESSMENTS[previous]}. Reconcile it with the current imaging descriptors; it does not establish the current category.`;
    if (result.Error) result.Error += " " + history;
    else result["Historical morphology entry"] = history;
  }
  if (vals.study_complete === "us_one_visualized" && !result.Error) {
    result["Exam scope"] = "This assessment applies only to the visualized ovary or its assessable lesion.";
  }
  return result;
}

function ultrasoundResult(vals) {
  const { state, observation } = peritonealAssessment(vals);
  const observed = observation || "Peritoneal fluid and nodules were not assessed.";
  const workup = state === "positive" ? "Investigate other causes of the unexplained peritoneal findings with the interpreting radiologist."
    : state === "missing" ? "Assess peritoneal fluid and nodules separately before choosing follow-up."
    : "Clarify the separate peritoneal observations and investigate other causes of any abnormal findings before choosing follow-up.";

  const recordedConcern = ["positive", "uncertain", "unconfirmed"].includes(state);
  const error = (reason) => ({ Error: [observation, reason].filter(Boolean).join(" ") });
  if (["us_expected_not_seen", "us_not_applicable"].includes(vals.study_complete) &&
      [vals.us_finding, vals.us_size, vals.us_physiologic_pattern, vals.us_inner_wall, vals.us_solid_component,
        vals.us_solid_contour, vals.us_color_score, vals.us_shadowing].some(value => value !== "" && value != null)) {
    return { Assessment: "O-RADS US applicability needs clarification",
      "Assessment reason": "The exam status indicates an absent or unseen ovary, but a finding or measurement is recorded for this examination.",
      "Peritoneal findings": observed,
      Management: ["Reconcile the exam status with the observed anatomy. If one ovary or another adnexal lesion can be assessed, characterize that target.", recordedConcern && workup].filter(Boolean).join(" "), _severity: "warning" };
  }
  if (["us_technical", "us_expected_not_seen"].includes(vals.study_complete)) {
    const reason = vals.study_complete === "us_technical" ? "Technical factors prevent accurate characterization of lesion risk features."
      : "The ovary was expected to be visualized for the examination indication but could not be seen.";
    return { "O-RADS Category": "O-RADS US 0 - Incomplete", "Assessment reason": reason, "Peritoneal findings": observed,
      Management: ["Additional imaging required. Repeat ultrasound or MRI.", recordedConcern && workup].filter(Boolean).join(" "), _severity: "info" };
  }
  if (vals.study_complete === "us_not_applicable" || vals.study_complete === "us_indeterminate") {
    const inapplicable = vals.study_complete === "us_not_applicable";
    return { Assessment: inapplicable ? "O-RADS US not applicable" : "O-RADS US category undetermined",
      "Assessment reason": inapplicable ? "The ovary is absent or was not expected to be visualized, with no other assessable ovary or lesion."
        : "Required imaging descriptors are missing or unassessed; no specific pair of observed features or technical limitation has been established.",
      "Peritoneal findings": observed,
      Management: [inapplicable ? "Assess any separate clinical findings on their own merits." : "Review the images and confirm the applicable lesion descriptors.", recordedConcern && workup].filter(Boolean).join(" "),
      _severity: "info" };
  }
  if (!diagnosticUS(vals)) return error(vals.study_complete === "no" ? "The earlier incomplete answer does not establish technical inadequacy. Select the current ultrasound exam status." : "Please select exam completeness.");
  if (vals.us_finding === "solid") {
    const next = "Confirm the primarily solid adnexal target (at least 80% solid, excluding blood products and dermoid contents). Select the current primary finding and enter its applicable descriptors before grading.";
    return { Assessment: "Final O-RADS US category pending", "Peritoneal findings": observed,
      Management: [next, state !== "clear" && workup].filter(Boolean).join(" "), _severity: "warning" };
  }
  if (vals.us_finding === "simple_cyst") return error("Confirm ovarian origin. Reselect a simple ovarian cyst or the appropriate alternate finding.");
  const peritonealConcern = state === "positive" || state === "uncertain";
  const clarify = vals.us_peritoneal_nodules === "unexplained" ? "Review the peritoneal nodules with the interpreting radiologist and" : "Clarify the peritoneal findings and";
  const investigate = `${clarify} evaluate other causes of any abnormal findings.`;
  const errorWithFindings = reason => error([reason, peritonealConcern && investigate].filter(Boolean).join(" "));
  if (vals.us_finding === "normal") {
    return errorWithFindings("The earlier finding combined a normal ovary and physiologic cysts. Select no adnexal lesion, a confirmed physiologic finding, or the actual primary lesion before grading.");
  }
  const normal = vals.us_finding === "no_lesion" || vals.us_finding === "physiologic";
  if (!normal && vals.us_finding !== SIMPLE && !OTHER_LESIONS.includes(vals.us_finding)) return error("Please select the primary US finding.");
  const size = positiveSize(vals.us_size);
  if (!normal && ["follicle", "corpus_luteum"].includes(vals.us_physiologic_pattern)) {
    const sameFollicle = vals.us_finding === SIMPLE && vals.us_physiologic_pattern === "follicle" &&
      !normalOvary(vals, size).Error;
    if (!sameFollicle) return errorWithFindings("A physiologic ovarian pattern and a separate lesion description were both recorded. Reconcile the primary finding before grading.");
  }
  if (vals.us_finding === "classic_benign") {
    const next = "Confirm the specific subtype, ovarian versus extraovarian origin, typical features, measured diameter and relevant menopausal status. Use the ACR Classic Benign Lesions table (page 2) for the assessment and management. Recharacterize atypical findings, including a presumed hemorrhagic cyst in late postmenopause.";
    return { Assessment: "Suspected classic benign lesion — subtype-specific assessment needed",
      Lesion: Number.isFinite(size) ? `Suspected classic lesion, ${size} cm` : "Suspected classic lesion; diameter unconfirmed",
      "Peritoneal findings": observed, Management: [next, state !== "clear" && workup].filter(Boolean).join(" "), _severity: "warning" };
  }
  if (vals.us_finding === "unilocular" || isSeptated(vals.us_finding) || isSolidUS(vals.us_finding)) {
    const { us_finding: finding, us_solid_component: component, us_inner_wall: wall, us_solid_contour: contour } = vals;
    const color = String(vals.us_color_score ?? "");
    if ((color && !["1", "2", "3", "4"].includes(color)) || (wall && !["smooth", "irregular"].includes(wall)) ||
        (contour && !["smooth", "irregular"].includes(contour)) ||
        (component && !["none", "nonpapillary", "solid", "solid_type_uncertain", "papillary_1_3", "papillary_4_plus"].includes(component)) ||
        (vals.us_shadowing && !["no", "yes", "broad_diffuse", "edge_only", "uncertain"].includes(vals.us_shadowing))) {
      return errorWithFindings("Confirm the morphology category by reselecting the unrecognized lesion descriptors.");
    }
    const crossed = isSolidUS(finding) ? Boolean(component || wall) : Boolean(contour || vals.us_shadowing);
    const hiddenDoppler = finding === "unilocular" && (!component || component === "none") && color && color !== "1";
    if (crossed || hiddenDoppler) {
      let findingText = LESION_NAMES[finding];
      if (finding === "unilocular" && component === "papillary_1_3") findingText = "A unilocular cyst with 1–3 papillary projections is US 4 on cyst morphology.";
      const discrepancy = hiddenDoppler ? `A Doppler color score of ${color} was retained without a confirmed solid component. Reassess the location of flow.`
        : "Both cyst and primarily solid lesion descriptors were recorded. Reconcile which findings belong to the lesion.";
      return { Assessment: "O-RADS US morphology needs reconciliation", "Morphology assessment": findingText,
        "Morphology discrepancy": discrepancy, "Peritoneal findings": observed,
        Management: ["Recharacterize the lesion before final grading.", state !== "clear" && workup].filter(Boolean).join(" "), _severity: "warning" };
    }
  }
  const range = peritonealBaseline(vals, size);
  let baseline;
  if (normal) baseline = normalOvary(vals, size);
  else if (vals.us_finding === SIMPLE) baseline = simpleCyst(vals, size);
  else if (range === "low") baseline = smoothCyst(vals, size);
  if (baseline?.Error) return errorWithFindings(baseline.Error);
  const lesionName = [LESION_NAMES[vals.us_finding], Number.isFinite(size) && `${size} cm`].filter(Boolean).join(" ");
  const eligible = Object.hasOwn(ELIGIBLE_MORPHOLOGY, range);
  if (range === "high" || (state === "positive" && eligible)) {
    const high = {
      "O-RADS Category": HIGH_RISK, "Malignancy Risk": "≥50%", Management: HIGH_RISK_MANAGEMENT,
      Guideline: "ACR O-RADS US v2022", "Management context": MANAGEMENT_CONTEXT, _severity: "danger",
    };
    if (range === "high") {
      let lesion;
      if (isSeptated(vals.us_finding)) lesion = `${LESION_NAMES[vals.us_finding]} with a solid component and CS ${vals.us_color_score}`;
      else if (vals.us_finding === "unilocular") lesion = vals.us_solid_component === "solid_type_uncertain"
        ? "Unilocular cyst with a solid component; the higher-risk interpretation applies because ≥4 papillary projections could not be distinguished from fewer projections."
        : "Unilocular cyst with ≥4 papillary projections";
      else lesion = [lesionName, vals.us_solid_contour && `${vals.us_solid_contour} contour`, vals.us_color_score && `CS ${vals.us_color_score}`].filter(Boolean).join(", ");
      return { ...high, Lesion: lesion, "Peritoneal findings": [observation, "The lesion independently meets US 5 criteria."].filter(Boolean).join(" ") };
    }
    if (vals.us_finding === SIMPLE) high.Lesion = baseline.Lesion;
    if (isSolidUS(vals.us_finding)) {
      high.Lesion = lesionName;
      high["Morphology assessment"] = ELIGIBLE_MORPHOLOGY[range];
    }
    return { ...high, "Critical Finding": `${observation} The qualifying adnexal lesion meets US 5 criteria.` };
  }
  // An isolated US 1 or 2 morphology cannot be escalated by peritoneal findings.
  // Record both assessments; routine lesion surveillance alone does not address the separate observation.
  if (range === "low") {
    if (state === "clear") return { ...baseline, "Peritoneal findings": observed };
    const { "Malignancy Risk": risk, Management: lesionPlan, ...morphology } = baseline;
    const report = { ...morphology, "Morphology malignancy risk": risk, "Peritoneal findings": observed,
      Management: workup, "Assessment scope": "The category and risk describe the ovarian or adnexal morphology.", _severity: "warning" };
    if (baseline["O-RADS Category"] === ALMOST_CERTAINLY_BENIGN) {
      const condition = "If the cyst remains independently managed as US 2 after the peritoneal evaluation,";
      report["Conditional cyst plan"] = lesionPlan === MENOPAUSE_FOLLOWUP ? `${condition} confirm menopausal status before selecting follow-up.`
        : `${condition} the cyst-specific plan is ${lesionPlan.toLowerCase()}.`;
    }
    return report;
  }
  const unresolvedRange = eligible && range !== "us3" && range !== "us4";
  if (eligible && (unresolvedRange || state !== "clear")) {
    const sourceRange = ELIGIBLE_MORPHOLOGY[range];
    let refine = unresolvedRange ? "Confirm the missing lesion descriptors using the ACR assessment table to establish the final category and management." : "";
    if (range === "us3_4") refine = isSolidUS(vals.us_finding)
      ? "Distinguish broad or diffuse acoustic shadowing from edge artifact to establish the morphology category using the ACR assessment table."
      : vals.us_finding === "multilocular" ? "Count the locules to distinguish a bilocular cyst from a multilocular cyst with three or more locules."
      : "Confirm the largest diameter, wall or septal morphology, and Doppler color score to distinguish US 3 from US 4.";
    if (range === "us4_5") refine = vals.us_finding === "unilocular" ? "Determine whether a unilocular lesion has four or more papillary projections."
      : isSolidUS(vals.us_finding) ? "Confirm the solid lesion contour to establish the morphology category."
      : "Confirm whether a solid component is present and its Doppler color score to establish the morphology category.";
    const lesionPlan = range === "us3" ? "Arrange gynecologist evaluation. If US 3 is confirmed and the lesion is not excised, consider follow-up ultrasound within 6 months."
      : range === "us4" || range === "us4_5" ? "Involve gynecologic oncology while clarifying the final category. For US 4, evaluation is by a gynecologist with gynecologic oncology consultation or by a gynecologic oncologist. For US 5, refer to gynecologic oncology for evaluation and protocol imaging." : "";
    return { Assessment: "Final O-RADS US category pending", ...(isSolidUS(vals.us_finding) && { Lesion: lesionName }),
      "Morphology assessment": sourceRange, "Peritoneal findings": observed,
      ...(lesionPlan && { "Lesion management": lesionPlan }),
      Management: [state !== "clear" && workup, refine].filter(Boolean).join(" "), _severity: "warning" };
  }
  if (range === "us3" || range === "us4") {
    // A resolved peritoneal assessment leaves the directly established ACR row in force.
    const lowRisk = range === "us3";
    const lesion = vals.us_finding === SIMPLE ? baseline.Lesion : lesionName;
    const management = lowRisk ? [LOW_RISK_MANAGEMENT, isSolidUS(vals.us_finding) && "For a solid lesion, consider specialist ultrasound or MRI with O-RADS MRI scoring."].filter(Boolean).join(" ")
      : INTERMEDIATE_RISK_MANAGEMENT;
    return { "O-RADS Category": lowRisk ? "O-RADS US 3 - Low Risk" : "O-RADS US 4 - Intermediate Risk",
      "Malignancy Risk": lowRisk ? "1% to <10%" : "10% to <50%", Lesion: lesion, "Morphology assessment": ELIGIBLE_MORPHOLOGY[range],
      "Peritoneal findings": observed, Management: management, Guideline: "ACR O-RADS US v2022",
      "Management context": MANAGEMENT_CONTEXT, _severity: "warning" };
  }
  const detail = vals.us_finding === "multilocular" ? " Count the locules to distinguish a bilocular cyst from a cyst with three or more locules." : "";
  return { Assessment: "Final O-RADS US category pending", Lesion: LESION_NAMES[vals.us_finding],
    "Peritoneal findings": observed, Management: [`Confirm the morphology category using the applicable primary lesion descriptors.${detail}`, state !== "clear" && workup].filter(Boolean).join(" "),
    _severity: "warning" };
}
