const HIGH_RISK = "O-RADS US 5 - High Risk";
const HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const SIMPLE = "simple_ovarian_cyst";
const OTHER_LESIONS = ["classic_benign", "unilocular", "multilocular", "solid"];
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
    vals.us_shadowing === "yes" || ["2", "3", "4"].includes(String(vals.us_color_score));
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
      Management: "Gynecologist evaluation. If not surgically excised, consider follow-up ultrasound within 6 months.", _severity: "warning",
    };
  }
  const pre = vals.us_menopausal === "premenopausal";
  if (size <= 5 && !pre && vals.us_menopausal !== "postmenopausal") return { Error: "Please select menopausal status." };
  if (pre && size <= 3) {
    return {
      ...details, Lesion: `Physiologic follicle ${size} cm`, "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "N/A", Management: "No routine imaging follow-up", _severity: "success",
    };
  }
  return {
    ...details, "O-RADS Category": "O-RADS US 2 - Almost Certainly Benign", "Malignancy Risk": "<1%",
    Management: size > 5 || (!pre && size > 3) ? "Follow-up ultrasound in 12 months" : "No routine imaging follow-up",
    _severity: "success",
  };
}

function normalOvary(vals, size) {
  let finding = "Normal ovary with no adnexal lesion";
  const recorded = value => value !== undefined && value !== null && value !== "";
  const morphology = [vals.us_inner_wall, vals.us_solid_component, vals.us_solid_contour, vals.us_color_score, vals.us_shadowing];
  if (vals.us_finding === "no_lesion") {
    if ([vals.us_size, vals.us_physiologic_pattern, vals.us_morphology_baseline, ...morphology].some(recorded)) {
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
    if (vals.us_morphology_baseline || vals.us_solid_contour ||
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

// Group the fully characterized v2022 rows only as far as needed for the
// peritoneal decision. Historical septated cysts can be bi- or multilocular.
function peritonealBaseline(vals, size) {
  const { us_finding: finding, us_solid_component: component, us_inner_wall: wall, us_solid_contour: contour } = vals;
  const color = String(vals.us_color_score ?? "");
  if (finding === SIMPLE) {
    if (!Number.isFinite(size) || simpleCystConflict(vals)) return "";
    return size >= 10 ? "eligible" : "low";
  }
  if (finding === "no_lesion" || finding === "physiologic") return "low";
  if (finding === "solid") {
    if (component || wall) return "";
    if (contour === "irregular" || (contour === "smooth" && color === "4")) return "high";
    return contour === "smooth" && ["1", "2", "3"].includes(color) ? "eligible" : "";
  }
  if ((finding !== "unilocular" && finding !== "multilocular") || contour || vals.us_shadowing) return "";
  const unilocular = finding === "unilocular";
  if (["solid", "papillary_1_3", "papillary_4_plus"].includes(component)) {
    if (unilocular) return component === "papillary_4_plus" ? "high" : "eligible";
    if (["3", "4"].includes(color)) return "high";
    return ["1", "2"].includes(color) ? "eligible" : "";
  }
  if (component !== "none") return "";
  if (unilocular && color && color !== "1") return "";
  if (wall === "irregular") return "eligible";
  if (wall !== "smooth" || !Number.isFinite(size)) return "";
  if (size >= 10) return "eligible";
  return unilocular ? "low" : "";
}

function peritonealAssessment(vals) {
  const { us_ascites: fluid, us_peritoneal_nodules: nodules } = vals;
  const earlier = [vals.us_peritoneal, vals.peritoneal].filter(Boolean);
  const priorAbnormalOrUnknown = earlier.some(value => value !== "none");
  const reconfirm = vals.us_peritoneal === "other_cause"
    ? "The earlier answer recorded a separate cause without identifying which finding it explained. Reconfirm ascites and peritoneal nodules separately."
    : "The earlier answer does not establish which finding qualified or its cause. Reconfirm ascites and peritoneal nodules separately.";

  if (!fluid && !nodules) {
    if (earlier.length === 0) return { state: "missing", observation: "" };
    if (priorAbnormalOrUnknown) return { state: "unconfirmed", observation: reconfirm };
    return { state: "clear", observation: "No ascites or peritoneal nodules were recorded." };
  }

  const fluidText = fluid === "cul_de_sac_only" ? "Fluid confined to the cul-de-sac (does not meet the O-RADS ascites definition)"
    : ascitesOptions.find(({ value }) => value === fluid)?.label ?? "Confirm whether qualifying ascites is present and its cause";
  const noduleText = noduleOptions.find(({ value }) => value === nodules)?.label ?? "Confirm whether peritoneal nodules are present and their cause";
  const observation = `${fluidText}. ${noduleText}.`;
  if (fluid === "qualifying_unexplained" || nodules === "unexplained") return { state: "positive", observation };

  const clear = ["none", "nonqualifying", "cul_de_sac_only", "qualifying_other_cause"].includes(fluid) && ["none", "other_cause"].includes(nodules);
  const earlierPositive = earlier.includes("present") || earlier.includes("us_unexplained_ascites_or_nodules");
  if (earlierPositive || (priorAbnormalOrUnknown && (!fluid || !nodules))) {
    return { state: "unconfirmed", observation: `${observation} ${reconfirm}` };
  }
  return { state: clear ? "clear" : "uncertain", observation };
}

function canConfirmMorphology(vals, state, range) {
  const recorded = ["low_baseline", "us3_4", "eligible_baseline", "high_baseline", "unconfirmed"].includes(vals.us_morphology_baseline);
  return vals.modality === "us" && vals.study_complete === "yes" && (state === "positive" || recorded) &&
    OTHER_LESIONS.includes(vals.us_finding) && !range;
}

export function needsUSMorphologyConfirmation(vals) {
  return canConfirmMorphology(vals, peritonealAssessment(vals).state, peritonealBaseline(vals, positiveSize(vals.us_size)));
}

export function assessUltrasound(vals, computeOtherMorphology) {
  const { state, observation } = peritonealAssessment(vals);
  const error = (reason) => ({ Error: [observation, reason].filter(Boolean).join(" ") });
  if (vals.study_complete === "no") {
    return {
      "O-RADS Category": "O-RADS US 0 - Incomplete", Management: "Additional imaging required. Repeat ultrasound or MRI.",
      ...(observation && { "Peritoneal findings": observation }), _severity: "info",
    };
  }
  if (vals.study_complete !== "yes") return error("Please select exam completeness.");
  if (vals.us_finding === "simple_cyst") return error("Confirm ovarian origin. Reselect a simple ovarian cyst or the appropriate alternate finding.");
  const peritonealConcern = state === "positive" || state === "uncertain";
  const clarify = vals.us_peritoneal_nodules === "unexplained" ? "Review the peritoneal nodules with the interpreting radiologist and" : "Clarify the peritoneal findings and";
  const investigate = `${clarify} evaluate other causes before assigning a category or follow-up.`;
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
  const baseline = normal ? normalOvary(vals, size) : vals.us_finding === SIMPLE ? simpleCyst(vals, size) : computeOtherMorphology(vals);
  if (normal && baseline.Error) return errorWithFindings(baseline.Error);
  let range = peritonealBaseline(vals, size);
  const manual = canConfirmMorphology(vals, state, range);
  if (manual) {
    if (vals.us_morphology_baseline === "high_baseline") range = "high";
    if (["us3_4", "eligible_baseline"].includes(vals.us_morphology_baseline)) range = "eligible";
    if (vals.us_morphology_baseline === "low_baseline") range = "low";
  }
  if (range === "high" || (state === "positive" && range === "eligible")) {
    const high = {
      "O-RADS Category": HIGH_RISK, "Malignancy Risk": "≥50%", Management: HIGH_RISK_MANAGEMENT,
      Guideline: "ACR O-RADS US v2022", "Management context": MANAGEMENT_CONTEXT, _severity: "danger",
    };
    if (range === "high") {
      const lesion = manual ? "US 5 confirmed on morphology after reassessment"
        : vals.us_finding === "multilocular" ? `Septated cyst with a solid component and CS ${vals.us_color_score}` : baseline.Lesion;
      return { ...high, Lesion: lesion, "Peritoneal findings": [observation, "The lesion independently meets US 5 criteria."].filter(Boolean).join(" ") };
    }
    if (vals.us_finding === SIMPLE) high.Lesion = baseline.Lesion;
    return { ...high, "Critical Finding": `${observation} The qualifying adnexal lesion meets US 5 criteria.` };
  }
  if (manual && state !== "positive") {
    const recorded = vals.us_morphology_baseline === "us3_4" ? "US 3 or 4 was recorded on morphology."
      : range === "eligible" ? "US 3 or higher was recorded in the earlier morphology assessment. Reconfirm whether it independently meets US 5."
      : range === "low" ? "US 1 or 2 was recorded on morphology." : "The morphology category remains unconfirmed.";
    return error(`${recorded} Select the primary lesion descriptors that apply after reassessment. Use the ACR assessment table for the exact category and management when these inputs cannot distinguish them.`);
  }
  if (state === "positive" && !range) {
    if (vals.us_finding === "classic_benign") {
      return error("Confirm the morphology category using the ACR criteria for the specific lesion. Reassess atypical features or a presumed hemorrhagic cyst in late postmenopause using its actual morphology.");
    }
    return error(baseline.Error || "Confirm the morphology category before using the peritoneal finding to assign a risk category.");
  }
  if (peritonealConcern) return error(normal ? `${baseline.Finding}. ${investigate}` : investigate);
  if (baseline.Error) return error(baseline.Error);
  if (state !== "clear") return error("Select the current ultrasound peritoneal findings before assigning a category or follow-up.");
  return observation ? { ...baseline, "Peritoneal findings": observation } : baseline;
}
