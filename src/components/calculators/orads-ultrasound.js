const HIGH_RISK = "O-RADS US 5 - High Risk";
const HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const SIMPLE = "simple_ovarian_cyst";
const FINDINGS = ["normal", SIMPLE, "classic_benign", "unilocular", "multilocular", "solid"];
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

// Only assert the category range when every interpretation of the available
// descriptors agrees. The historical classic and multilocular selections
// did not distinguish ovarian origin and two versus three locules.
function peritonealBaseline(vals, size) {
  const { us_finding: finding, us_solid_component: component, us_inner_wall: wall, us_solid_contour: contour } = vals;
  const color = String(vals.us_color_score);
  if (finding === SIMPLE) {
    if (!Number.isFinite(size) || simpleCystConflict(vals)) return "";
    return size >= 10 ? "eligible" : "low";
  }
  if (finding === "normal" || (finding === "classic_benign" && size < 10)) return "low";
  if (finding === "solid") {
    if (component || wall) return "";
    if (contour === "irregular" || (contour === "smooth" && color === "4")) return "high";
    return contour === "smooth" ? "eligible" : "";
  }
  if (finding !== "unilocular" && finding !== "multilocular") return "";
  const hasComponent = ["solid", "papillary_1_3", "papillary_4_plus"].includes(component);
  if (finding === "unilocular" && component === "papillary_4_plus" && !contour) return "high";
  if (finding === "multilocular" && hasComponent && ["3", "4"].includes(color) && !contour) return "high";
  if (size >= 10 || hasComponent || wall === "irregular") return "eligible";
  if (!contour && finding === "unilocular" && component === "none" && wall === "smooth" && Number.isFinite(size)) return "low";
  return "";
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

export function needsUSMorphologyConfirmation(vals) {
  return vals.modality === "us" && vals.study_complete === "yes" && peritonealAssessment(vals).state === "positive" &&
    FINDINGS.includes(vals.us_finding) && vals.us_finding !== SIMPLE && !peritonealBaseline(vals, positiveSize(vals.us_size));
}

export function assessUltrasound(vals, computeOtherMorphology) {
  const { state, observation } = peritonealAssessment(vals);
  const error = (reason) => ({ Error: [observation, reason].filter(Boolean).join(" ") });
  if (vals.study_complete === "no") {
    return {
      "O-RADS Category": "O-RADS US 0 - Incomplete", Management: "Additional imaging required for complete evaluation",
      ...(observation && { "Peritoneal findings": observation }), _severity: "info",
    };
  }
  if (vals.study_complete !== "yes") return error("Please select exam completeness.");
  if (vals.us_finding === "simple_cyst") return error("Confirm ovarian origin. Reselect a simple ovarian cyst or the appropriate alternate finding.");
  if (!FINDINGS.includes(vals.us_finding)) return error("Please select the primary US finding.");
  const size = positiveSize(vals.us_size);
  const baseline = vals.us_finding === SIMPLE ? simpleCyst(vals, size) : computeOtherMorphology(vals);
  let range = peritonealBaseline(vals, size);
  if (needsUSMorphologyConfirmation(vals)) {
    if (vals.us_morphology_baseline === "eligible_baseline") range = "eligible";
    if (vals.us_morphology_baseline === "low_baseline") range = "low";
  }
  if (range === "high" || (state === "positive" && range === "eligible")) {
    const high = {
      "O-RADS Category": HIGH_RISK, "Malignancy Risk": "≥50%", Management: HIGH_RISK_MANAGEMENT,
      Guideline: "ACR O-RADS US v2022", "Management context": MANAGEMENT_CONTEXT, _severity: "danger",
    };
    if (range === "high") {
      return { ...high, Lesion: vals.us_finding === "multilocular" ? `Septated cyst with a solid component and CS ${vals.us_color_score}` : baseline.Lesion, "Peritoneal findings": [observation, "The lesion independently meets US 5 criteria."].filter(Boolean).join(" ") };
    }
    if (vals.us_finding === SIMPLE) high.Lesion = baseline.Lesion;
    return { ...high, "Critical Finding": `${observation} The qualifying adnexal lesion meets US 5 criteria.` };
  }
  if (state === "positive" && !range) {
    return error(baseline.Error || "Confirm the morphology category before using the peritoneal finding to assign a risk category.");
  }
  if (state === "positive" || state === "uncertain") {
    const clarify = vals.us_peritoneal_nodules === "unexplained" ? "Review the peritoneal nodules with the interpreting radiologist and" : "Clarify the peritoneal findings and";
    return error(`${clarify} evaluate other causes before assigning a category or follow-up.`);
  }
  if (baseline.Error) return error(baseline.Error);
  if (state !== "clear") return error("Select the current ultrasound peritoneal findings before assigning a category or follow-up.");
  return observation ? { ...baseline, "Peritoneal findings": observation } : baseline;
}
