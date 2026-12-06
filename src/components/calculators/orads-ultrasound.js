const QUALIFYING_PERITONEUM = "us_unexplained_ascites_or_nodules";
const HIGH_RISK = "O-RADS US 5 - High Risk";
const HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const SIMPLE = "simple_ovarian_cyst";
const FINDINGS = ["normal", SIMPLE, "classic_benign", "unilocular", "multilocular", "solid"];
const OBSERVATIONS = {
  [QUALIFYING_PERITONEUM]: "Ascites or peritoneal nodules are present with no other identified cause.",
  other_cause: "Ascites or peritoneal nodules have a confirmed separate cause.",
  uncertain: "The peritoneal findings or their cause are uncertain.",
  unconfirmed: "Reconfirm the ultrasound peritoneal findings. The earlier answer does not establish their cause.",
};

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
    if (size >= 10) return "eligible";
    return Number.isFinite(size) && !simpleCystConflict(vals) ? "low" : "";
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

export function needsUSMorphologyConfirmation(vals) {
  return vals.modality === "us" && vals.study_complete === "yes" && vals.us_peritoneal === QUALIFYING_PERITONEUM &&
    FINDINGS.includes(vals.us_finding) && vals.us_finding !== SIMPLE && !peritonealBaseline(vals, positiveSize(vals.us_size));
}

function peritonealAnswer(vals) {
  const answer = vals.us_peritoneal;
  if (answer) return answer === "none" || Object.hasOwn(OBSERVATIONS, answer) ? answer : "unconfirmed";
  // The shared old negative meant neither finding; "present" did not record
  // another cause or establish whether the adnexal lesion qualified for US 5.
  if (vals.peritoneal === "none") return "none";
  return vals.peritoneal ? "unconfirmed" : "";
}

export function assessUltrasound(vals, computeOtherMorphology) {
  const answer = peritonealAnswer(vals);
  const observation = OBSERVATIONS[answer] || "";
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
  if (range === "high" || (answer === QUALIFYING_PERITONEUM && range === "eligible")) {
    const high = {
      "O-RADS Category": HIGH_RISK, "Malignancy Risk": "≥50%", Management: HIGH_RISK_MANAGEMENT,
      Guideline: "ACR O-RADS US v2022", "Management context": MANAGEMENT_CONTEXT, _severity: "danger",
    };
    if (range === "high") {
      return { ...high, Lesion: vals.us_finding === "multilocular" ? `Septated cyst with a solid component and CS ${vals.us_color_score}` : baseline.Lesion, "Peritoneal findings": [observation, "The lesion independently meets US 5 criteria."].filter(Boolean).join(" ") };
    }
    if (vals.us_finding === SIMPLE) {
      high.Lesion = baseline.Error ? `Ovarian lesion ${size} cm` : baseline.Lesion;
      if (baseline.Error) high["Lesion morphology"] = baseline.Error;
    }
    return { ...high, "Critical Finding": `${observation} The qualifying adnexal lesion meets US 5 criteria.` };
  }
  if (answer === QUALIFYING_PERITONEUM || answer === "uncertain") {
    if (answer === QUALIFYING_PERITONEUM && !range) {
      return error(baseline.Error || "Confirm the morphology category before using the peritoneal finding to assign a risk category.");
    }
    return error("Clarify the peritoneal findings and evaluate other causes before assigning a category or follow-up.");
  }
  if (baseline.Error) return error(baseline.Error);
  if (!answer || answer === "unconfirmed") return error("Select the current ultrasound peritoneal findings before assigning a category or follow-up.");
  return observation ? { ...baseline, "Peritoneal findings": observation } : baseline;
}
