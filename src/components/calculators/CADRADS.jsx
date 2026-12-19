/**
 * CAD-RADS 2.0 Calculator
 *
 * Coronary Artery Disease Reporting and Data System for coronary CTA.
 * Standardized classification of coronary artery stenosis with management recommendations.
 *
 * Primary Sources:
 * - Cury RC, et al. JACC Cardiovasc Imaging. 2022 (CAD-RADS 2.0)
 * - Tables 1, 2, 4 and 6–8, sections 3.1–3.3 (stable symptoms).
 */

const evaluable = ({ study_quality }) =>
  study_quality === "diagnostic" || study_quality === "limited";
const gradedPlaque = (vals) =>
  evaluable(vals) && vals.max_stenosis && vals.max_stenosis !== "0";
const hasIntervention = ({ prior_intervention }) =>
  ["stent", "cabg", "both"].includes(prior_intervention);
// The stenosis maximum excludes bypassed native disease. Total plaque includes
// both grafts and native vessels, and can still be reliable in an N study.
const showBurden = (vals) =>
  evaluable(vals) && !!vals.max_stenosis &&
  (vals.max_stenosis !== "0" || vals.study_quality === "limited" || hasIntervention(vals));
const locationStenoses = ["50-69", "70-99"];

const clearAfterStenosisChange = (vals, value) => {
  const clear = ["physiology_target"];
  if (!locationStenoses.includes(value)) clear.push("severe_location");
  if (value !== "70-99") clear.push("three_vessel");
  if (!showBurden({ ...vals, max_stenosis: value })) clear.push("plaque_burden");
  if (value === "0") clear.push("hrp_features");
  return clear;
};

const grades = {
  0: "0",
  plaque_only: "1",
  "1-24": "1",
  "25-49": "2",
  "50-69": "3",
  "70-99": "4A",
  100: "5",
};

// CAD-RADS 2.0, Table 4. A non-evaluable segment replaces a grade below
// 50%, but modifies the numeric grade if obstruction is already visible.
function stenosisGrade(
  { max_stenosis, severe_location, three_vessel },
  limited,
) {
  const grade = grades[max_stenosis];
  if (limited && (!grade || ["0", "1", "2"].includes(grade))) return "N";
  if (severe_location === "lm_significant" || three_vessel === "yes")
    return "4B";
  return grade;
}

// Tables 6–7. A clinician interprets the target lesion and adjudicates any
// discordance. The calculator never converts a raw value into a modifier.
const physiology = {
  ffr_concordant: ["I+", "Concordant lesion-specific CT-FFR ≤0.75 in a vessel large enough for PCI"],
  ctp_concordant: ["I+", "Stress CTP with concordant reversible or peri-infarct ischemia"],
  negative: ["I-", "Negative study (lesion-specific CT-FFR >0.80 or no ischemia on stress CTP)"],
  fixed: ["I-", "Fixed infarct without inducible ischemia on CTP. Document the infarct separately."],
  borderline: ["I±", "Borderline lesion-specific CT-FFR 0.76–0.80 or equivocal stress CTP"],
  false_positive: ["I-", "Discordant CT-FFR or CTP judged a false positive"],
  indeterminate: ["I±", "Discordant CT-FFR or CTP judged indeterminate"],
};
const physiologyTargets = {
  standard: "Tested lesion 50–90% (may differ from the maximum stenosis)",
  proximal: "Selected proximal CAD-RADS 2 lesion (CT-FFR ≥40% or stress CTP >40%, both under 50%)",
};
const modifierText = {
  P1: "Mild plaque burden (1-2 segments)",
  P2: "Moderate plaque burden (3-4 segments)",
  P3: "Severe plaque burden (5-7 segments)",
  P4: "Extensive plaque burden (≥8 segments)",
  N: "Non-evaluable coronary segment(s)",
  HRP: "High-risk plaque features present (≥2 in a single plaque)",
  "I+": "CT evidence of ischemia",
  "I-": "No CT evidence of inducible ischemia after interpretation",
  "I±": "Borderline or indeterminate CT assessment for ischemia",
  S: "Stent(s) present",
  G: "Bypass graft(s) present",
};

const descriptions = {
  0: "No plaque or stenosis in graded segments",
  1: "Minimal Non-Obstructive CAD (1-24% or plaque without stenosis)",
  2: "Mild Non-Obstructive CAD (25-49%)",
  3: "Moderate Stenosis (50-69%)",
  "4A": "Severe Stenosis (70-99%)",
  "4B": "Left Main ≥50% or 3-Vessel Disease (≥70% each)",
  5: "Total Occlusion (100%)",
  N: "Non-Diagnostic",
};

function stableManagement(grade, ischemia) {
  switch (grade) {
    case "N":
      return "Obstructive CAD cannot be excluded. Further evaluation is needed.";
    case "0":
    case "1":
    case "2":
      if (ischemia === "I+" || ischemia === "I±")
        return "Reconcile the CT ischemia finding with symptoms and anatomy before deciding on further assessment.";
      return "No further cardiac investigation based on stenosis alone. Consider non-atherosclerotic causes of symptoms.";
    case "3":
    case "4A":
      if (ischemia === "I+")
        return "Consider invasive coronary angiography, especially for persistent symptoms despite medical therapy.";
      if (ischemia === "I-")
        return "Optimize medical therapy and integrate the negative ischemia result with anatomy and symptoms before considering invasive evaluation.";
      if (ischemia === "I±")
        return "Review the borderline or indeterminate ischemia result with symptoms and lesion location to decide on invasive coronary angiography.";
      return grade === "3"
        ? "Consider functional testing if it would change management, particularly for persistent symptoms despite medical therapy."
        : "Consider invasive coronary angiography or functional assessment based on anatomy and symptoms.";
    case "4B":
      return "Invasive coronary angiography is recommended. Consider revascularization in the appropriate clinical context.";
    case "5":
      return "Consider invasive coronary angiography, functional assessment and/or viability testing. Evaluate acuity in clinical context.";
  }
}

export const CADRADS = {
  id: "cad-rads",
  category: "Cardiac Imaging",
  name: "CAD-RADS 2.0",
  desc: "Coronary Artery Disease Reporting and Data System for coronary CTA",
  guidelineVersion: "CAD-RADS 2.0 (2022)",
  keywords: ["coronary", "CCTA", "coronary CTA", "CAD", "stenosis"],
  tags: ["Cardiac", "Radiology"],
  metaDesc:
    "Free CAD-RADS 2.0 Calculator. Classify coronary CTA findings with plaque burden and modifiers. Management guidance is for stable chest pain.",

  info: {
    text: `CAD-RADS (Coronary Artery Disease Reporting and Data System) 2.0 is the standardized system for reporting coronary CTA findings. Management guidance here is for stable chest pain. Use a separate acute chest pain pathway for acute symptoms.

Stenosis Categories:
• CAD-RADS 0: 0% (No stenosis, no plaque)
• CAD-RADS 1: 1-24% or plaque with positive remodeling and no stenosis
• CAD-RADS 2: 25-49% (Mild stenosis)
• CAD-RADS 3: 50-69% (except left main ≥50%)
• CAD-RADS 4A: 70-99% (one or two vessels, left main <50%)
• CAD-RADS 4B: Left main ≥50% or 3-vessel ≥70%
• CAD-RADS 5: Total occlusion (100%)
• CAD-RADS N: Non-diagnostic

Modifiers (CAD-RADS 2.0):
• /P: Plaque burden (P1=mild, P2=moderate, P3=severe, P4=extensive)
• /N: Non-evaluable segment with ≥50% stenosis elsewhere. Use category N if no such stenosis is seen. A non-diagnostic CT-FFR or stress CTP study can add /N without changing the anatomic grade.
• /HRP: At least two high-risk features in one plaque
• /I+, /I-, /I±: Interpreted CT-FFR or stress CT perfusion. Reconcile findings with anatomy before coding.
• /S: Stent(s)
• /G: Bypass graft(s)
• /E: Non-atherosclerotic exceptions require separate assessment outside this calculator.

High-Risk Plaque Features:
• Positive remodeling (>10% vs reference)
• Low attenuation plaque (<30 HU)
• Napkin-ring sign
• Spotty calcification`,
    link: {
      label: "View CAD-RADS 2.0 Publication",
      url: "https://doi.org/10.1016/j.jcmg.2022.07.002",
    },
  },

  fields: [
    // STUDY QUALITY
    {
      id: "study_quality",
      label: "Study Quality",
      subLabel:
        "Assess coronary vessels >1.5 mm. Select limited if any relevant segment cannot be evaluated. Management below is for stable chest pain only.",
      clearOnChange: (vals, value) =>
        value === "non_diagnostic"
          ? [
              "max_stenosis",
              "severe_location",
              "three_vessel",
              "plaque_burden",
              "hrp_features",
              "physiology_target",
              "stent_status",
              "graft_status",
            ]
          : showBurden({ ...vals, study_quality: value }) ? [] : ["plaque_burden"],
      type: "radio",
      opts: [
        { value: "diagnostic", label: "Diagnostic quality" },
        {
          value: "limited",
          label: "Limited - some segments non-evaluable, others assessable",
        },
        {
          value: "non_diagnostic",
          label: "Non-diagnostic (CAD-RADS N) - no assessable segments",
        },
      ],
    },

    // MAXIMUM STENOSIS
    {
      id: "max_stenosis",
      label: "Maximum Coronary Stenosis",
      subLabel:
        "Use the worst relevant stenosis in evaluable segments, including stents, grafts, anastomoses and distal run-off. Exclude native disease bypassed by a fully patent graft.",
      clearOnChange: clearAfterStenosisChange,
      type: "radio",
      showIf: evaluable,
      opts: [
        { value: "0", label: "0% - No stenosis or plaque in segments used for grading" },
        {
          value: "plaque_only",
          label: "0% with plaque and positive remodeling",
        },
        { value: "1-24", label: "1-24% - Minimal non-obstructive" },
        { value: "25-49", label: "25-49% - Mild non-obstructive" },
        { value: "50-69", label: "50-69% - Moderate stenosis" },
        { value: "70-99", label: "70-99% - Severe stenosis" },
        { value: "100", label: "100% - Total occlusion" },
      ],
    },

    // LOCATION OF SEVERE DISEASE (for 4B classification)
    {
      id: "severe_location",
      label: "Left Main Stenosis",
      subLabel:
        "Assess the left main even if the most severe narrowing is elsewhere. Base the grade on evaluable segments.",
      type: "radio",
      showIf: (vals) =>
        evaluable(vals) && ["50-69", "70-99"].includes(vals.max_stenosis),
      opts: [
        {
          value: "non_lm",
          label: "No left main stenosis seen in evaluable segments",
        },
        { value: "lm_mild", label: "Left main 1-49%" },
        { value: "lm_significant", label: "Left main ≥50%" },
      ],
    },

    // THREE-VESSEL DISEASE
    {
      id: "three_vessel",
      label: "Three-Vessel Disease (≥70% in LAD, LCx, RCA)",
      type: "radio",
      showIf: (vals) =>
        evaluable(vals) &&
        vals.max_stenosis === "70-99",
      optional: (vals) => vals.severe_location === "lm_significant",
      opts: [
        { value: "no", label: "No - <3 vessels with ≥70% stenosis" },
        { value: "yes", label: "Yes - 3 major vessels each ≥70%" },
      ],
    },

    // PLAQUE BURDEN (P modifier)
    {
      id: "plaque_burden",
      label: "Plaque Burden (P Modifier)",
      subLabel:
        "Use reliable total segment involvement (SIS, 16-segment model). Include native plaque even when bypassed by a patent graft. Consider graft plaque in the combined assessment. Count each involved segment once. If unreliable, select Not assessed.",
      type: "radio",
      showIf: showBurden,
      optional: true,
      opts: [
        { value: "none", label: "Not assessed / No modifier" },
        { value: "absent", label: "No plaque identified - no P modifier" },
        { value: "P1", label: "P1 - Mild (1-2 segments)" },
        { value: "P2", label: "P2 - Moderate (3-4 segments)" },
        { value: "P3", label: "P3 - Severe (5-7 segments)" },
        { value: "P4", label: "P4 - Extensive (≥8 segments)" },
      ],
    },

    // HIGH-RISK PLAQUE FEATURES
    {
      id: "hrp_features",
      label: "High-Risk Plaque Features (HRP Modifier)",
      type: "radio",
      showIf: gradedPlaque,
      optional: true,
      opts: [
        { value: "none", label: "Fewer than two features in each plaque" },
        {
          value: "two_or_more",
          label:
            "At least two in one plaque (positive remodeling, low attenuation <30 HU, napkin-ring sign or spotty calcification)",
        },
      ],
    },

    {
      id: "ischemia_result",
      label: "CT Ischemia Result",
      subLabel:
        "Use a clinician-interpreted CT-FFR or stress CT perfusion (CTP) study. An isolated low distal value or a test recommendation does not establish ischemia. A positive result requires anatomic concordance. Adjudicate discordance explicitly.",
      type: "radio",
      showIf: (vals) =>
        vals.study_quality === "non_diagnostic" || (evaluable(vals) && !!vals.max_stenosis),
      clearOnChange: ["physiology_target"],
      optional: true,
      opts: [
        { value: "none", label: "No study performed" },
        { value: "nondiagnostic", label: "Non-diagnostic CT-FFR or stress CTP (/N)" },
        ...Object.entries(physiology).map(([value, [code, description]]) => ({
          value,
          label: description + " (" + code + ")",
        })),
        { value: "unresolved", label: "Unresolved findings or other scenario — manual review" },
      ],
    },
    {
      id: "physiology_target",
      label: "CT physiology target",
      subLabel: "Confirm the lesion evaluated. The maximum stenosis alone does not establish eligibility.",
      type: "radio",
      showIf: (vals) =>
        ["25-49", "50-69", "70-99"].includes(vals.max_stenosis) &&
        evaluable(vals) && Object.hasOwn(physiology, vals.ischemia_result),
      opts: [
        { value: "standard", label: physiologyTargets.standard },
        { value: "proximal", label: physiologyTargets.proximal },
        { value: "other", label: "Other or uncertain — manual review" },
      ],
    },

    // STENT/GRAFT ASSESSMENT
    {
      id: "prior_intervention",
      label: "Prior Coronary Intervention",
      clearOnChange: (vals, value) => [
        "stent_status",
        "graft_status",
        ...(showBurden({ ...vals, prior_intervention: value }) ? [] : ["plaque_burden"]),
      ],
      type: "radio",
      opts: [
        { value: "none", label: "No stents or bypass grafts" },
        { value: "stent", label: "Coronary stent(s) present" },
        { value: "cabg", label: "Bypass graft(s) present" },
        { value: "both", label: "Both stents and grafts" },
      ],
    },

    // STENT PATENCY
    {
      id: "stent_status",
      label: "Stent Status",
      type: "radio",
      showIf: (vals) =>
        evaluable(vals) && ["stent", "both"].includes(vals.prior_intervention),
      opts: [
        { value: "patent", label: "Patent (no significant in-stent stenosis)" },
        { value: "stenosis", label: "In-stent stenosis (≥50%)" },
        { value: "occluded", label: "Occluded stent" },
        { value: "non_eval", label: "Non-evaluable (blooming artifact)" },
      ],
    },

    // GRAFT PATENCY
    {
      id: "graft_status",
      label: "Bypass Graft Status",
      type: "radio",
      showIf: (vals) =>
        evaluable(vals) && ["cabg", "both"].includes(vals.prior_intervention),
      opts: [
        { value: "patent", label: "All grafts patent" },
        { value: "stenosis", label: "Graft stenosis (≥50%)" },
        { value: "occluded", label: "Occluded graft(s)" },
        { value: "non_eval", label: "Non-evaluable" },
      ],
    },
  ],

  compute: (vals) => {
    // Use the same visibility rules for grading and reporting. Ignore values
    // left behind by a prior branch, including obsolete testing requests.
    const shown = {};
    for (const field of CADRADS.fields) {
      if (field.showIf && !field.showIf(vals)) continue;
      const value = vals[field.id];
      const optional =
        typeof field.optional === "function" ? field.optional(vals) : field.optional;
      if (!value && optional) continue;
      if (!field.opts.some((option) => option.value === value)) {
        return {
          Error: "Please select the " + field.label.toLowerCase() + ".",
        };
      }
      shown[field.id] = value;
    }

    const {
      study_quality,
      max_stenosis,
      plaque_burden,
      hrp_features,
      ischemia_result,
      physiology_target,
      prior_intervention,
      stent_status,
      graft_status,
    } = shown;
    // Table 2 and §3.2. P1 by SIS covers at most two involved segments.
    if (shown.three_vessel === "yes" && plaque_burden === "P1") {
      return {
        Error:
          "Three-vessel atherosclerotic disease involves at least three segments. Recheck the three-vessel finding and plaque count. If SIS is unreliable, select Not assessed.",
      };
    }
    const status = [stent_status, graft_status];
    if (status.includes("occluded") && max_stenosis !== "100") {
      return {
        Error:
          "Reconcile the occluded stent or graft with the maximum stenosis before grading.",
      };
    }
    if (
      status.includes("stenosis") &&
      !["50-69", "70-99", "100"].includes(max_stenosis)
    ) {
      return {
        Error:
          "Include the ≥50% stent or graft stenosis in the maximum stenosis before grading.",
      };
    }

    const limited =
      study_quality !== "diagnostic" || status.includes("non_eval");
    const grade = stenosisGrade(shown, limited);
    const plaque = ["P1", "P2", "P3", "P4"].includes(plaque_burden)
      ? plaque_burden : null;
    if (plaque_burden === "absent" && max_stenosis !== "0") {
      return { Error: "Reconcile the reported disease with the absence of plaque before grading." };
    }
    if (grade === "0" && hasIntervention(shown) && plaque_burden !== "absent") {
      return {
        Error: (plaque || "Total plaque unassessed") +
          " with no disease in graded segments requires manual review. Category 0 requires absence of plaque. Retain the intervention and total plaque findings.",
      };
    }
    const hrp = hrp_features === "two_or_more";
    const [ischemia, interpretation] = physiology[ischemia_result] || [];
    const physiologyLimited = ischemia_result === "nondiagnostic";
    const eligibleTarget =
      (physiology_target === "standard" && ["3", "4A", "4B"].includes(grade)) ||
      (physiology_target === "proximal" && grade === "2");
    if (ischemia_result === "unresolved" || (ischemia && !eligibleTarget)) {
      return {
        Error: "Reconcile CT physiology with the anatomy. This tool covers a confirmed 50–90% target in CAD-RADS 3 or 4 and selected proximal CAD-RADS 2 lesions. Other or unresolved findings need manual review.",
      };
    }
    if (physiologyLimited && grade === "0") {
      return { Error: "Non-diagnostic CT physiology with no plaque or stenosis requires manual review. Confirm the examination and indication before coding." };
    }
    const modifiers = [
      plaque,
      (limited || physiologyLimited) && grade !== "N" && "N",
      hrp && "HRP",
      ischemia,
      ["stent", "both"].includes(prior_intervention) && "S",
      ["cabg", "both"].includes(prior_intervention) && "G",
    ].filter(Boolean);

    const result = {
      "CAD-RADS Classification": "CAD-RADS " + [grade, ...modifiers].join("/"),
      Category: "CAD-RADS " + grade + " - " + descriptions[grade],
      Management:
        "Stable chest pain only. " + stableManagement(grade, ischemia),
    };
    if (limited) {
      result["Quality Note"] =
        study_quality === "non_diagnostic"
          ? "No coronary segments were evaluable."
          : "Some coronary segments were non-evaluable. Interpret the grade in light of these limitations.";
    }
    if (showBurden(shown) && !plaque) {
      result["Total plaque"] = plaque_burden === "absent"
        ? "No plaque identified in assessed segments."
        : "Total SIS not assessed or unreliable. No P modifier assigned.";
    }
    if (ischemia) {
      result["CT physiology"] = interpretation + " — " + physiologyTargets[physiology_target];
    } else if (physiologyLimited) {
      result["CT physiology"] = "Non-diagnostic CT-FFR or stress CTP. Ischemia remains unresolved.";
      if (["1", "2", "3", "4A"].includes(grade)) {
        result.Management = "Stable chest pain only. Review symptoms and anatomy to decide on further evaluation after a non-diagnostic physiology study.";
      }
    }
    if (modifiers.length) {
      result.Modifiers = modifiers.map((code) =>
        code === "N" && !limited ? "Non-diagnostic CT physiology" : modifierText[code],
      ).join("; ");
    }

    const intervention = [];
    if (stent_status) {
      intervention.push(
        "Stent(s): " +
          {
            patent: "Patent",
            stenosis: "In-stent stenosis ≥50%",
            occluded: "Occluded",
            non_eval: "Non-evaluable",
          }[stent_status],
      );
    }
    if (graft_status) {
      intervention.push(
        "Graft(s): " +
          {
            patent: "Patent",
            stenosis: "Stenosis ≥50%",
            occluded: "Occluded",
            non_eval: "Non-evaluable",
          }[graft_status],
      );
    }
    if (intervention.length)
      result["Prior Intervention Status"] = intervention.join("; ");

    if (
      hrp ||
      ["P3", "P4"].includes(plaque) ||
      ["3", "4A", "4B", "5"].includes(grade)
    ) {
      result.Prevention =
        "Prioritize aggressive risk factor modification and preventive pharmacotherapy.";
    } else if (grade === "2" || (grade === "1" && plaque === "P2")) {
      result.Prevention =
        "Risk factor modification and preventive pharmacotherapy are recommended.";
    } else if (grade === "1") {
      result.Prevention =
        "Consider risk factor modification and preventive pharmacotherapy in light of plaque burden.";
    }
    if (hrp)
      result["Clinical Notes"] =
        "High-risk plaque is associated with increased cardiovascular event risk.";
    if (["4A", "4B", "5"].includes(grade)) result._severity = "danger";
    else if (
      ["2", "3", "N"].includes(grade) ||
      physiologyLimited ||
      hrp ||
      ["I+", "I±"].includes(ischemia) ||
      ["P3", "P4"].includes(plaque)
    )
      result._severity = "warning";
    else result._severity = "success";
    return result;
  },

  refs: [
    {
      t: "Cury RC, Leipsic J, Abbara S, et al. CAD-RADS 2.0 - 2022 Coronary Artery Disease-Reporting and Data System: An Expert Consensus Document. JACC Cardiovasc Imaging. 2022;15(11):1974-2001.",
      u: "https://doi.org/10.1016/j.jcmg.2022.07.002",
    },
    {
      t: "Cury RC, Abbara S, Achenbach S, et al. CAD-RADS™: Coronary Artery Disease – Reporting and Data System. J Cardiovasc Comput Tomogr. 2016;10(4):269-281.",
      u: "https://doi.org/10.1016/j.jcct.2016.04.005",
    },
    {
      t: "CAD-RADS 2.0 consensus tables and figures. J Cardiovasc Comput Tomogr. 2022.",
      u: "https://www.journalofcardiovascularct.com/article/S1934592522002404/pdf",
    },
  ],
};
