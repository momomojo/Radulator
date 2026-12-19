/**
 * LI-RADS v2018 Calculator
 * Liver Imaging Reporting and Data System
 *
 * LI-RADS is a comprehensive standardized system developed by the ACR for the
 * interpretation and reporting of liver imaging in patients at risk for HCC.
 * It assigns categories (LR-1 through LR-5, LR-M, LR-TIV) based on imaging features.
 *
 * Primary Sources:
 * - Chernyak V, et al. Radiology. 2018;289(3):816-830 (LI-RADS v2018)
 * - Cerny M, et al. RadioGraphics. 2018;38(7):1973-2001 (Ancillary Features)
 * - Marrero JA, et al. Hepatology. 2018;68(2):723-750 (AASLD Guidelines)
 *
 * Categorization order follows the ACR CT/MRI LI-RADS v2018 Core, Step 1
 * (printed p. 8): LR-NC, LR-TIV, LR-1, LR-2, LR-M, then the diagnostic table;
 * Step 2 ancillary features (p. 9); Step 3 tiebreaking (p. 10). LR-M criteria
 * are on printed p. 22. See docs/evidence/lirads-lrm-order.md.
 */

// LR-M criteria (v2018 Core, printed p. 22). A targetoid mass is LR-M. A
// nontargetoid mass is LR-M only if it has one of these features AND does not
// meet LR-5 criteria (tumor in vein is already LR-TIV earlier in Step 1).
const TARGETOID_LRM_FEATURES = [
  ["lrm_rim_aphe", "Rim APHE"],
  ["lrm_peripheral_washout", "Peripheral washout"],
  ["lrm_delayed_central_enhancement", "Delayed central enhancement"],
  ["lrm_targetoid_restriction", "Targetoid restriction on DWI"],
  ["lrm_targetoid_hbp", "Targetoid transitional/HBP appearance"],
];
const NONTARGETOID_LRM_FEATURES = [
  ["lrm_infiltrative", "Infiltrative appearance"],
  ["lrm_marked_restriction", "Marked diffusion restriction"],
  ["lrm_necrosis", "Necrosis/severe ischemia"],
  ["lrm_other", "Other non-HCC malignancy features"],
];

const COMPARISON_DEPENDENT_ANCILLARY = new Set([
  "subthreshold_growth",
  "size_stability",
  "size_reduction",
]);
const PATHOLOGY_REMINDER =
  "For a path-proven hepatocellular benign or precursor observation, report the LI-RADS category together with the pathology diagnosis, pathology acquisition date, relevant imaging features, and change since prior. If the pathology diagnosis and LI-RADS category are discordant, state the discordance and briefly explain why; consider multidisciplinary review of the histology, imaging, and other clinical data. For LR-NC, also report which imaging features could not be characterized, why, and the repeat or alternative imaging plan.";
const TREATED_OBSERVATION_ERROR =
  "This diagnostic calculator does not assess treated observations. Check CT/MRI Treatment Response (LR-TR) eligibility for locoregional therapy or recurrence at a surgical margin. Do not use LR-TR for systemic-therapy-only treatment, noncontrast or single-phase studies. Use caution with combined systemic and locoregional therapy. For an eligible multiphase study that cannot be assessed, report LR-TR Nonevaluable and the technical limitation.";
const GROWTH_COMPARISON_NOTE =
  "Threshold growth and subthreshold growth require different comparisons. Only threshold growth is counted until separate intervals are confirmed.";
const BLOOD_PRODUCTS_NOTE =
  "Blood products in mass are counted as an ancillary feature only when the hemorrhage is spontaneous and not related to biopsy, trauma, or intervention.";
const SIZE_REDUCTION_NOTE =
  "Step 4 final check: confirm that size reduction is unequivocally spontaneous and not due to artifact, measurement or technique differences, resorption of blood products, or interim treatment. If the assigned category is not reasonable and appropriate, reevaluate.";
const CAPSULE_SUBTYPE_NOTE =
  "Enhancing and nonenhancing capsule are mutually exclusive subtypes. If a border is visible on both enhanced and unenhanced images, characterize it as an enhancing capsule. Only the enhancing capsule was counted. Reconcile the selections before finalizing.";
const OBSERVATION_CONTEXT_LABELS = {
  untreated_unproven: "Untreated observation without pathologic proof",
  path_proven_hepatocellular_benign:
    "Path-proven hepatocellular benign or precursor observation",
};
const DISTINCTIVE_NODULE =
  "Distinctive solid nodule <20 mm with an imaging appearance different from background nodules";
const ANCILLARY_GROUPS = [
  ["ancillary_malignancy", "Favoring malignancy"],
  ["ancillary_hcc", "Favoring HCC"],
  ["ancillary_benign", "Favoring benignity"],
];

const isStudyAdequate = (value) => value === true || value === "adequate";
const isStudyInadequate = (value) => value === false || value === "inadequate";
const isDiagnosticObservationContext = (value) =>
  value === "untreated_unproven" || value === "path_proven_hepatocellular_benign";
const isExcludedObservationContext = (value) =>
  value === "treated" ||
  value === "path_proven_malignancy" ||
  value === "path_proven_nonhepatocellular_benign";

// Visibility chain. Each predicate includes its parents' conditions, so a
// field is shown only while every field it depends on is shown.
const reachesLrmStep = (vals) =>
  Boolean(vals.high_risk_population) &&
  isStudyAdequate(vals.study_adequate) &&
  isDiagnosticObservationContext(vals.observation_context) &&
  !vals.tumor_in_vein &&
  ["indeterminate", "distinctive_nodule"].includes(vals.benign_status);

const showsLrmFeatureList = (vals) =>
  reachesLrmStep(vals) && Boolean(vals.has_lrm_features);

const hasTargetoidLrmFeature = (vals) =>
  showsLrmFeatureList(vals) &&
  TARGETOID_LRM_FEATURES.some(([id]) => Boolean(vals[id]));

// Major features stay visible unless a targetoid feature already makes the
// mass LR-M: nontargetoid LR-M features need them to check LR-5 criteria.
const showsMajorFeatures = (vals) =>
  reachesLrmStep(vals) && !hasTargetoidLrmFeature(vals);

const showsObservationSize = (vals) =>
  showsMajorFeatures(vals) && vals.aphe !== "rim";

const showsNonrimFeatures = (vals) =>
  showsMajorFeatures(vals) && vals.aphe !== "rim";

// Core p. 8 applies this rule to a feature assessed as uncertain, never
// to an unanswered form field. Preserve the distinction in exported results.
const uncertainFeature = {
  value: "uncertain",
  label: "Uncertain after assessment (counts as absent)",
};
const majorFeatureOptions = [
  { value: "absent", label: "Absent" },
  { value: "present", label: "Present" },
  uncertainFeature,
];
const capsuleFeatureOptions = [
  { value: "absent", label: "Absent" },
  { value: "present", label: "Present (enhancing capsule)" },
  {
    value: "uncertain",
    label:
      "Uncertain after assessment (counts as absent; use nonenhancing ancillary if enhancement is uncertain)",
  },
];

function measurementInMm(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return { display: String(value), whole: Math.floor(value) };
  }
  if (typeof value !== "string" || /[\r\n\t]/.test(value)) return null;
  const text = value.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const numeric = Number(text);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;

  // Both cutoffs are whole millimeters. Keep 9.9999999999999999 below 10
  // even if converting the full decimal to a Number would round it up.
  return { display: text, whole: Number(text.split(".", 1)[0]) };
}

function featureStatus(value) {
  if (value === "uncertain") return "Uncertain (counted as absent)";
  if (value === "no_prior") return "No adequate prior CT/MRI (not counted)";
  return value === "present" || value === "nonrim" ? "Present" : "Absent";
}

function withPathologyReminder(result, observationContext) {
  const contextualResult = OBSERVATION_CONTEXT_LABELS[observationContext]
    ? {
        ...result,
        "Observation Context": OBSERVATION_CONTEXT_LABELS[observationContext],
      }
    : result;
  return observationContext === "path_proven_hepatocellular_benign"
    ? { ...contextualResult, "Pathology Reminder": PATHOLOGY_REMINDER }
    : contextualResult;
}

// The report and the category adjustment use the same accepted features.
function assessAncillaryFeatures(features) {
  const selected = [];
  let hasFavoringMalignancy = false;
  let hasFavoringBenignity = false;
  for (const [id, group] of ANCILLARY_GROUPS) {
    const value = features[id];
    if (value === undefined || value === "" || value === "none") continue;
    const field = LIRADS.fields.find((candidate) => candidate.id === id);
    const option = field.opts.find((candidate) => candidate.value === value);
    if (!option) return null;
    selected.push(group + " — " + option.label);
    if (id === "ancillary_benign") hasFavoringBenignity = true;
    else hasFavoringMalignancy = true;
  }
  return { summary: selected.join(" · "), hasFavoringMalignancy, hasFavoringBenignity };
}

const lrmResult = (features, basis, clinicalNotes = []) => ({
  "LI-RADS Category": "LR-M (Probably/Definitely Malignant, Not HCC-Specific)",
  "Malignancy Probability": "93-100%",
  "HCC Probability": "29-44%",
  Definition: "Malignant features present but not specific for HCC",
  "LR-M Features Identified": features.join("; "),
  "LR-M Basis": basis,
  "Differential Diagnosis":
    "Atypical HCC, intrahepatic cholangiocarcinoma (iCCA), combined HCC-CCA, metastases",
  Recommendation: "Multidisciplinary discussion for tailored workup, which often includes biopsy",
  ...(clinicalNotes.length > 0 && { "Clinical Notes": clinicalNotes.join("; ") }),
  _severity: "danger",
});

export const LIRADS = {
  id: "lirads",
  category: "Hepatology/Liver",
  name: "LI-RADS v2018",
  desc: "Liver Imaging Reporting and Data System for hepatocellular carcinoma risk stratification",
  guidelineVersion: "LI-RADS v2018",
  keywords: ["liver", "HCC", "hepatocellular carcinoma", "LR-5", "liver mass"],
  tags: ["Hepatology", "Radiology", "Oncology"],
  metaDesc:
    "Free LI-RADS v2018 Calculator. Standardized liver imaging classification for HCC risk in at-risk patients. CT/MRI features, categories LR-1 to LR-5, LR-M, LR-TIV with management recommendations.",

  info: {
    text: `LI-RADS (Liver Imaging Reporting and Data System) v2018 is the ACR standardized system for interpreting multiphase CT or MRI in adults at risk for hepatocellular carcinoma (HCC).

Applicable to adults (≥18 years) with:
• Cirrhosis (except vascular or congenital causes)
• Chronic hepatitis B viral infection
• Current or prior HCC

Categories:
• LR-1: Definitely benign (0% HCC)
• LR-2: Probably benign (~14% HCC)
• LR-3: Intermediate probability (38-40% HCC)
• LR-4: Probably HCC (67-74% HCC)
• LR-5: Definitely HCC (92-95% HCC)
• LR-M: Probably/definitely malignant, not HCC-specific
• LR-TIV: Tumor in vein

Major features used: Arterial phase hyperenhancement (APHE), size, washout, enhancing capsule, and threshold growth.

Note the diagnostic algorithm is for an untreated observation without pathologic proof. For a treated observation, check eligibility for the separate Treatment Response algorithm. This excludes systemic therapy alone. Assess new untreated observations outside the treatment zone separately. Path-proven malignancies and path-proven benign lesions of non-hepatocellular origin should be reported by pathology rather than assigned a diagnostic LI-RADS category; path-proven hepatocellular benign or precursor nodules (such as regenerative or dysplastic nodules) remain reportable with both the pathology diagnosis and a LI-RADS category.`,
    link: {
      label: "View ACR CT/MRI LI-RADS v2018 Core",
      url: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/LI-RADS/LI-RADS-CT-MRI-2018-Core.pdf",
    },
  },

  fields: [
    // SECTION 1: PATIENT ELIGIBILITY
    {
      id: "high_risk_population",
      label: "Patient in LI-RADS At-Risk Population",
      subLabel:
        "Adults (≥18 y) with cirrhosis, chronic hepatitis B, or current/prior HCC; excludes cirrhosis from congenital hepatic fibrosis or vascular disorders (required)",
      type: "checkbox",
    },

    // SECTION 2: STUDY QUALITY
    {
      id: "study_adequate",
      label: "Study Type and Technical Adequacy",
      subLabel:
        "For eligible observations, use LR-NC only if missing or degraded phases prevent assessment of major features and leave both low and high suspicion plausible. Unusual findings or missing ancillary features alone do not qualify.",
      type: "radio",
      required: true,
      opts: [
        {
          value: "adequate",
          label: "Multiphase contrast CT/MRI adequate for LI-RADS categorization",
        },
        {
          value: "inadequate",
          label:
            "Multiphase contrast CT/MRI with omission or degradation preventing meaningful categorization → LR-NC",
        },
        {
          value: "not_eligible",
          label: "Single-phase or noncontrast CT/MRI → not eligible for LI-RADS",
        },
      ],
      showIf: (vals) => vals.high_risk_population,
    },

    {
      id: "observation_context",
      label: "Observation Context",
      subLabel:
        "Diagnostic categories apply to an untreated observation without pathologic proof. Keep path-proven hepatocellular benign or precursor nodules in LI-RADS with the pathology diagnosis; for treated observations, check Treatment Response eligibility separately.",
      type: "radio",
      required: true,
      opts: [
        {
          value: "untreated_unproven",
          label: "Untreated and without pathologic proof → diagnostic LI-RADS",
        },
        {
          value: "path_proven_hepatocellular_benign",
          label: "Path-proven hepatocellular benign/precursor nodule → LI-RADS plus pathology",
        },
        {
          value: "treated",
          label: "Previously treated → check Treatment Response eligibility separately",
        },
        {
          value: "path_proven_malignancy",
          label: "Path-proven malignancy → report pathology, not a diagnostic category",
        },
        {
          value: "path_proven_nonhepatocellular_benign",
          label: "Path-proven benign non-hepatocellular lesion → report pathology, not a diagnostic category",
        },
      ],
      showIf: (vals) => vals.high_risk_population && vals.study_adequate !== "not_eligible",
    },

    // SECTION 3: TUMOR IN VEIN (LR-TIV)
    {
      id: "tumor_in_vein",
      label: "Definite Tumor in Vein (LR-TIV)",
      subLabel:
        "Unequivocal enhancing soft tissue within a vein, with or without a visible parenchymal mass; if unsure, leave unchecked",
      type: "checkbox",
      showIf: (vals) =>
        vals.high_risk_population &&
        isStudyAdequate(vals.study_adequate) &&
        isDiagnosticObservationContext(vals.observation_context),
    },

    // SECTION 4: BENIGN DETERMINATION
    {
      id: "benign_status",
      label: "Observation Benignity",
      type: "radio",
      opts: [
        {
          value: "indeterminate",
          label: "Indeterminate - Continue evaluation",
        },
        {
          value: "distinctive_nodule",
          label: DISTINCTIVE_NODULE,
        },
        {
          value: "definitely_benign",
          label: "Definitely benign (cyst, hemangioma, focal fat) → LR-1",
        },
        {
          value: "probably_benign",
          label:
            "Probably benign shortcut (use only for an already clinically assessed LR-2 observation) → LR-2",
        },
      ],
      showIf: (vals) =>
        vals.high_risk_population &&
        isStudyAdequate(vals.study_adequate) &&
        isDiagnosticObservationContext(vals.observation_context) &&
        !vals.tumor_in_vein,
    },

    // SECTION 5: LR-M FEATURES
    {
      id: "has_lrm_features",
      label: "LR-M Features Present",
      subLabel:
        "Targetoid mass, or a nontargetoid mass not meeting LR-5 criteria with infiltrative appearance, marked diffusion restriction, necrosis/severe ischemia, or another non-HCC feature",
      type: "checkbox",
      showIf: reachesLrmStep,
    },

    // LR-M Targetoid Features
    {
      id: "lrm_rim_aphe",
      label: "Rim arterial phase hyperenhancement",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_peripheral_washout",
      label: "Peripheral washout",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_delayed_central_enhancement",
      label: "Delayed central enhancement",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_targetoid_restriction",
      label: "Targetoid restriction on DWI",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_targetoid_hbp",
      label: "Targetoid transitional/hepatobiliary phase appearance",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },

    // LR-M Non-targetoid Features
    {
      id: "lrm_infiltrative",
      label: "Infiltrative appearance",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_marked_restriction",
      label: "Marked diffusion restriction",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_necrosis",
      label: "Necrosis or severe ischemia",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },
    {
      id: "lrm_other",
      label: "Other features suggesting non-HCC malignancy",
      type: "checkbox",
      showIf: showsLrmFeatureList,
    },

    // SECTION 6: MAJOR FEATURES (for diagnostic table)
    {
      id: "observation_size",
      label: "Observation Size (mm)",
      subLabel:
        "Use a period for decimals. Measure the largest outer-edge-to-outer-edge dimension, including the capsule if present. Choose the phase, sequence and plane with the clearest undistorted margins. Avoid arterial phase and DWI if other images clearly show the margins.",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      showIf: showsObservationSize,
    },

    {
      id: "aphe",
      label: "Arterial Phase Hyperenhancement (APHE)",
      subLabel:
        "Assess on the hepatic arterial phase; late arterial phase is preferred for HCC diagnosis and staging.",
      type: "radio",
      opts: [
        { value: "none", label: "No APHE" },
        {
          value: "nonrim",
          label: "Nonrim APHE (hyperenhancement greater than liver)",
        },
        { value: "rim", label: "Rim APHE → suggests LR-M" },
        uncertainFeature,
      ],
      showIf: showsMajorFeatures,
    },

    {
      id: "washout",
      label: 'Nonperipheral "Washout"',
      subLabel:
        "Temporal reduction relative to liver resulting in hypoenhancement in the extracellular phase: portal venous or delayed phase for extracellular agents/gadobenate, portal venous phase only for gadoxetate; do not substitute transitional/hepatobiliary hypointensity.",
      type: "radio",
      opts: majorFeatureOptions,
      showIf: showsNonrimFeatures,
    },

    {
      id: "capsule",
      label: 'Enhancing "Capsule"',
      subLabel:
        "Smooth, uniform, sharp rim around most or all of the observation, unequivocally thicker or more conspicuous than background fibrosis, and enhancing on portal venous, delayed, or transitional phase. If unsure whether a capsule is present, count it as absent; if unsure whether it enhances, assess it as a nonenhancing ancillary capsule.",
      helpText:
        "Enhancing and nonenhancing capsule are mutually exclusive. If the border is visible on enhanced and unenhanced images, select enhancing capsule; if enhancement is uncertain, use the nonenhancing capsule ancillary feature instead.",
      type: "radio",
      opts: capsuleFeatureOptions,
      showIf: showsNonrimFeatures,
    },

    {
      id: "threshold_growth",
      clearOnChange: ["separate_comparisons"],
      label: "Threshold Growth",
      subLabel:
        "Mass size increase ≥50% within ≤6 months on serial CT/MRI of an unequivocal mass, using the same phase, sequence, and plane where possible; do not use US/CEUS or apply it without a suitable prior. Subthreshold growth is unequivocal growth below threshold: <50% in ≤6 months, any unequivocal growth >6 months, or a new mass of any size at any interval (including ≥10 mm in ≤24 months). Once threshold growth is established, retain it as present on later exams even if the latest interval does not meet the threshold (ACR FAQ-092).",
      helpText:
        "If growth itself is uncertain, do not count it. If growth is definite but the threshold is uncertain, assess it as subthreshold growth. You can select that ancillary feature separately.",
      type: "radio",
      opts: [
        ...majorFeatureOptions,
        { value: "no_prior", label: "No adequate prior CT/MRI for comparison" },
      ],
      showIf: showsNonrimFeatures,
    },

    // SECTION 7: ANCILLARY FEATURES
    {
      id: "ancillary_malignancy",
      clearOnChange: ["separate_comparisons"],
      label: "Ancillary Features Favoring Malignancy",
      subLabel:
        "Select one applicable feature if present (optional, up to one category higher, maximum LR-4)",
      helpText:
        "Subthreshold growth requires a suitable prior CT/MRI and unequivocal growth below threshold (<50% within 6 months, any growth after 6 months, or a new mass of any size at any interval). Do not count the same comparison as both threshold and subthreshold growth.",
      type: "select",
      opts: [
        { value: "none", label: "None" },
        { value: "us_visible", label: "US visibility as discrete nodule" },
        {
          value: "subthreshold_growth",
          label: "Subthreshold growth (unequivocal on CT/MRI)",
        },
        { value: "corona", label: "Corona enhancement" },
        { value: "fat_sparing", label: "Fat sparing in focal fat" },
        { value: "restricted_diffusion", label: "Restricted diffusion" },
        {
          value: "t2_hyperintensity",
          label: "Mild-moderate T2 hyperintensity",
        },
        { value: "iron_sparing", label: "Iron sparing in siderotic liver" },
        {
          value: "transitional_hypo",
          label: "Transitional phase hypointensity",
        },
        { value: "hbp_hypo", label: "Hepatobiliary phase hypointensity" },
      ],
      showIf: showsNonrimFeatures,
    },

    {
      id: "separate_comparisons",
      label: "Do these growth findings refer to different CT/MRI intervals?",
      subLabel:
        "One interval cannot qualify for both. Confirm a separate comparison to count subthreshold growth as an ancillary feature.",
      type: "radio",
      showIf: (vals) =>
        showsNonrimFeatures(vals) &&
        vals.threshold_growth === "present" &&
        vals.ancillary_malignancy === "subthreshold_growth",
      opts: [
        { value: "confirmed", label: "Yes, distinct comparisons" },
        { value: "unconfirmed", label: "Same interval or uncertain" },
      ],
    },
    {
      id: "ancillary_hcc",
      label: "Ancillary Features Favoring HCC (for blood products, exclude biopsy, trauma, or intervention)",
      subLabel:
        "Select one applicable feature if present (optional, up to one category higher, maximum LR-4)",
      helpText:
        "Nonenhancing capsule is an ancillary feature only when the capsule is not visible as an enhancing rim; if both are visible, characterize it as an enhancing capsule. Blood products in mass must be spontaneous and unrelated to biopsy, trauma, or intervention.",
      type: "select",
      opts: [
        { value: "none", label: "None" },
        {
          value: "nonenhancing_capsule",
          label:
            "Nonenhancing capsule (only when no enhancing rim is visible)",
        },
        { value: "nodule_in_nodule", label: "Nodule-in-nodule architecture" },
        { value: "mosaic", label: "Mosaic architecture" },
        {
          value: "blood_products",
          label: "Spontaneous blood products in mass",
        },
        {
          value: "fat_in_mass",
          label: "Fat in mass (more than adjacent liver)",
        },
      ],
      showIf: showsNonrimFeatures,
    },

    {
      id: "ancillary_benign",
      label: "Ancillary Features Favoring Benignity",
      subLabel:
        "Select one applicable feature if present (optional, up to one category lower)",
      helpText:
        "Size reduction must be unequivocal spontaneous shrinkage, not attributable to artifact, measurement or technique differences, resorption of blood products, or interim treatment. If uncertain, leave it unselected.",
      type: "select",
      opts: [
        { value: "none", label: "None" },
        { value: "size_stability", label: "Size stability ≥2 years" },
        { value: "size_reduction", label: "Size reduction" },
        { value: "parallels_blood_pool", label: "Parallels blood pool" },
        { value: "undistorted_vessels", label: "Undistorted vessels" },
        { value: "iron_in_mass", label: "Iron in mass (more than liver)" },
        { value: "marked_t2", label: "Marked T2 hyperintensity" },
        { value: "hbp_iso", label: "Hepatobiliary phase isointensity" },
      ],
      showIf: showsNonrimFeatures,
    },
  ],

  compute: (vals) => {
    // Hidden fields keep their last values in form state. Read only the inputs
    // that the form currently shows (same showIf chain), so a stale hidden
    // value can never change the category.
    const shown = Object.fromEntries(
      LIRADS.fields
        .filter((field) => !field.showIf || field.showIf(vals))
        .map((field) => [field.id, vals[field.id]]),
    );
    const {
      high_risk_population,
      study_adequate,
      observation_context = "",
      tumor_in_vein = false,
      benign_status = "",
      has_lrm_features = false,
      observation_size = "",
      aphe = "",
      washout = "",
      capsule = "",
      threshold_growth = "",
      ancillary_malignancy = "none",
      ancillary_hcc = "none",
      ancillary_benign = "none",
    } = shown;
    const selected = (features) =>
      features.filter(([id]) => Boolean(shown[id])).map(([, label]) => label);
    const targetoidFeatures = selected(TARGETOID_LRM_FEATURES);
    const nontargetoidFeatures = selected(NONTARGETOID_LRM_FEATURES);

    // Step 1: Check if patient is in LI-RADS population
    if (high_risk_population === undefined) {
      return {
        Error:
          "Confirm whether the patient meets the LI-RADS at-risk population criteria before categorization.",
      };
    }
    if (!high_risk_population) {
      return {
        "LI-RADS Status":
          "LI-RADS not applicable - Patient must be in at-risk population",
        "At-Risk Criteria":
          "Cirrhosis (non-vascular), chronic hepatitis B, or current/prior HCC",
        Note: "LI-RADS should not be used for patients outside the at-risk population",
      };
    }

    // Step 2: Check study adequacy
    if (study_adequate === "not_eligible") {
      return {
        Error:
          "This single-phase or noncontrast study is not eligible for diagnostic LI-RADS. Report the best diagnosis or differential. Consider multiphase contrast CT or MRI if a category would guide management.",
      };
    }
    if (!isStudyAdequate(study_adequate) && !isStudyInadequate(study_adequate)) {
      return {
        Error:
          "Assess study adequacy explicitly. Choose the study type and whether technical limitations prevent categorization.",
      };
    }
    if (isExcludedObservationContext(observation_context)) {
      return {
        Error:
          observation_context === "treated"
            ? TREATED_OBSERVATION_ERROR
            : "This observation has a path-proven malignancy or benign non-hepatocellular diagnosis. Report the pathology diagnosis and relevant imaging change rather than assigning a diagnostic LI-RADS category.",
      };
    }
    if (!isDiagnosticObservationContext(observation_context)) {
      return {
        Error:
          "Select the observation context. A treated or path-proven observation may need a different pathway.",
      };
    }

    if (isStudyInadequate(study_adequate)) {
      return withPathologyReminder({
        "LI-RADS Category": "LR-NC (Not Categorizable)",
        Definition:
          "Image omission or degradation precludes adequate evaluation",
        Recommendation: "Repeat or obtain alternative diagnostic imaging within 3 months. Report the technical limitation and whether a change in modality or contrast could resolve it.",
        _severity: "info",
      }, observation_context);
    }

    // Step 3: Check for tumor in vein
    if (tumor_in_vein) {
      return withPathologyReminder({
        "LI-RADS Category": "LR-TIV (Tumor in Vein)",
        Definition: "Definite tumor in vein: unequivocal enhancing soft tissue in a vein, with or without a visible parenchymal mass",
        "Clinical Significance": "Indicates advanced disease stage",
        "Transplant Eligibility": "Contraindication to liver transplantation",
        Recommendation: "Multidisciplinary discussion required",
        "Diagnostic Criteria":
          "Unequivocal enhancing soft tissue within a vein",
        _severity: "danger",
      }, observation_context);
    }

    // Step 4: Check benign status
    if (benign_status === "definitely_benign") {
      return withPathologyReminder({
        "LI-RADS Category": "LR-1 (Definitely Benign)",
        "HCC Probability": "0%",
        Definition:
          "100% certainty benign (e.g., simple cyst, hemangioma, focal fat)",
        Recommendation: "Return to routine surveillance",
        _severity: "success",
      }, observation_context);
    }

    if (benign_status === "probably_benign") {
      return withPathologyReminder({
        "LI-RADS Category": "LR-2 (Probably Benign)",
        "HCC Probability": "~14%",
        Definition:
          "High probability benign; use this shortcut only for an observation already clinically assessed as LR-2",
        Recommendation:
          "Return to surveillance in 6 months; consider repeat diagnostic imaging in ≤6 months",
        _severity: "success",
      }, observation_context);
    }

    // LR-M and the diagnostic table apply only to an indeterminate observation;
    // until one is chosen, those inputs are hidden.
    const isDistinctiveSelection = benign_status === "distinctive_nodule";
    if (!isDistinctiveSelection && benign_status !== "indeterminate") {
      return {
        Error:
          "Select an Observation Benignity option to continue (Indeterminate opens the LR-M and major-feature inputs).",
      };
    }

    // Step 5: LR-M criteria (v2018 Core p. 22)
    if (
      has_lrm_features &&
      targetoidFeatures.length === 0 &&
      nontargetoidFeatures.length === 0
    ) {
      return {
        Error:
          '"LR-M Features Present" is checked but no LR-M feature is selected. Select each LR-M feature present, or uncheck "LR-M Features Present" to use the diagnostic table.',
      };
    }

    if (
      isDistinctiveSelection &&
      (targetoidFeatures.length > 0 ||
        nontargetoidFeatures.length > 0 ||
        aphe === "rim")
    ) {
      return {
        Error:
          "A distinctive solid nodule must have no LR-M features. Choose Indeterminate to evaluate an observation with LR-M features.",
      };
    }

    // A targetoid mass is LR-M whatever its major features.
    if (targetoidFeatures.length > 0) {
      return withPathologyReminder(
        lrmResult(
          [...targetoidFeatures, ...nontargetoidFeatures],
          "Targetoid mass",
        ),
        observation_context,
      );
    }

    // Check for rim APHE (redirects to LR-M): rim APHE is a targetoid appearance
    if (aphe === "rim") {
      return withPathologyReminder({
        "LI-RADS Category":
          "LR-M (Probably/Definitely Malignant, Not HCC-Specific)",
        "Malignancy Probability": "93-100%",
        "HCC Probability": "29-44%",
        Definition:
          "Rim arterial phase hyperenhancement suggests non-HCC malignancy",
        "Key Feature": "Rim APHE (peripheral > central enhancement)",
        ...(nontargetoidFeatures.length > 0 && {
          "LR-M Features Identified": nontargetoidFeatures.join("; "),
        }),
        "Differential Diagnosis":
          "Intrahepatic cholangiocarcinoma (iCCA), combined HCC-CCA, metastases",
        Recommendation: "Multidisciplinary discussion for tailored workup, which often includes biopsy",
        _severity: "danger",
      }, observation_context);
    }

    // Step 6: Apply diagnostic table
    if (!observation_size || !aphe) {
      if (nontargetoidFeatures.length > 0) {
        return {
          Error:
            "Nontargetoid LR-M features make the observation LR-M only if it does not meet LR-5 criteria. Complete observation size, APHE, washout, capsule and threshold growth so LR-5 criteria can be checked.",
        };
      }
      return {
        Error:
          "Please complete observation size and APHE assessment to determine LI-RADS category.",
      };
    }

    // Core p. 20. A real measurement and explicit assessments are required
    // before either the diagnostic table or the nontargetoid LR-M exception.
    const size = measurementInMm(observation_size);
    if (!size) {
      return { Error: "Enter a positive observation size in millimeters." };
    }
    const sizeLt10 = size.whole < 10;
    const sizeLt20 = size.whole < 20;
    if (isDistinctiveSelection && !sizeLt20) {
      return {
        Error:
          "The distinctive-nodule pathway requires a solid nodule smaller than 20 mm. Choose Indeterminate for a nodule ≥20 mm.",
      };
    }
    for (const field of LIRADS.fields) {
      if (!["aphe", "washout", "capsule", "threshold_growth"].includes(field.id)) {
        continue;
      }
      if (!field.opts.some((option) => option.value === shown[field.id])) {
        return { Error: "Complete the assessment for " + field.label + "." };
      }
    }

    const comparisonAncillary = [ancillary_malignancy, ancillary_benign].some(
      (value) => COMPARISON_DEPENDENT_ANCILLARY.has(value),
    );
    if (threshold_growth === "no_prior" && comparisonAncillary) {
      return {
        Error:
          "Subthreshold growth, size stability ≥2 years, and size reduction require a suitable prior CT/MRI comparison. Remove the comparison-dependent ancillary feature or select an appropriate prior assessment instead of ‘No adequate prior CT/MRI for comparison.’",
      };
    }
    const majorFeatures = [
      "Nonrim APHE: " + featureStatus(aphe),
      `Size: ${size.display} mm`,
      "Washout: " + featureStatus(washout),
      "Enhancing Capsule: " + featureStatus(capsule),
      "Threshold Growth: " + featureStatus(threshold_growth),
    ].join(" | ");
    const hasAPHE = aphe === "nonrim";
    const hasWashout = washout === "present";
    const hasCapsule = capsule === "present";
    const hasThresholdGrowth = threshold_growth === "present";
    const dualGrowth =
      hasThresholdGrowth && ancillary_malignancy === "subthreshold_growth";
    const deferSubthreshold = dualGrowth && shown.separate_comparisons !== "confirmed";
    const growthComparisonWarning = !dualGrowth
      ? ""
      : deferSubthreshold
        ? GROWTH_COMPARISON_NOTE
        : "Threshold and subthreshold growth were confirmed on different comparisons.";
    const bloodProductsNote =
      ancillary_hcc === "blood_products" ? BLOOD_PRODUCTS_NOTE : "";
    const sizeReductionNote =
      ancillary_benign === "size_reduction" ? SIZE_REDUCTION_NOTE : "";
    const conflictingCapsules = hasCapsule && ancillary_hcc === "nonenhancing_capsule";
    const ancillaryNotes = [
      growthComparisonWarning,
      bloodProductsNote,
      sizeReductionNote,
      conflictingCapsules ? CAPSULE_SUBTYPE_NOTE : "",
    ].filter(Boolean);
    const ancillary = assessAncillaryFeatures({
      ancillary_malignancy: deferSubthreshold ? "none" : ancillary_malignancy,
      ancillary_hcc: conflictingCapsules ? "none" : ancillary_hcc,
      ancillary_benign,
    });
    if (ancillary === null) {
      return { Error: "Select a listed ancillary feature or None for each applicable group." };
    }

    // Count additional major features (excluding APHE and size)
    const additionalFeatures = [
      hasWashout,
      hasCapsule,
      hasThresholdGrowth,
    ].filter(Boolean).length;

    if (
      isDistinctiveSelection &&
      (hasAPHE || additionalFeatures > 0)
    ) {
      return {
        Error:
          "The distinctive-nodule pathway requires no major HCC features. Choose Indeterminate to use the diagnostic table.",
      };
    }

    // The v2018 FAQ's distinctive-nodule pathway starts at LR-2 for an
    // explicitly selected solid nodule <20 mm with no major or LR-M features.
    // A malignant ancillary feature then upgrades it to LR-3; conflicting
    // ancillary features leave it at LR-2. The generic indeterminate path
    // remains on the ordinary diagnostic table.
    const distinctiveNodule =
      isDistinctiveSelection &&
      !hasAPHE &&
      sizeLt20 &&
      additionalFeatures === 0;

    let baseCategory = "";
    let categoryName = "";
    let hccProbability = "";

    // Apply LI-RADS diagnostic table algorithm
    if (!hasAPHE) {
      // WITHOUT nonrim APHE
      if (sizeLt20) {
        baseCategory = distinctiveNodule
          ? "LR-2"
          : additionalFeatures >= 2
            ? "LR-4"
            : "LR-3";
      } else {
        // >= 20mm
        baseCategory = additionalFeatures >= 1 ? "LR-4" : "LR-3";
      }
    } else {
      // WITH nonrim APHE
      if (sizeLt10) {
        baseCategory = additionalFeatures >= 1 ? "LR-4" : "LR-3";
      } else if (sizeLt20) {
        if (additionalFeatures >= 2) {
          baseCategory = "LR-5";
        } else if (hasWashout || hasThresholdGrowth) {
          baseCategory = "LR-5";
        } else if (hasCapsule && additionalFeatures === 1) {
          baseCategory = "LR-4";
        } else {
          baseCategory = "LR-3";
        }
      } else {
        // >= 20mm
        baseCategory = additionalFeatures >= 1 ? "LR-5" : "LR-4";
      }
    }

    // Step 5 (continued): a nontargetoid mass with an LR-M feature is LR-M
    // unless it meets LR-5 criteria. Decided in Step 1, so ancillary features
    // are not applied to it.
    if (nontargetoidFeatures.length > 0 && baseCategory !== "LR-5") {
      return withPathologyReminder(
        {
          ...lrmResult(
            nontargetoidFeatures,
            `Nontargetoid mass with LR-M feature(s); LR-5 criteria not met (diagnostic table: ${baseCategory})`,
            growthComparisonWarning
              ? [...ancillaryNotes, "The LR-M category is preserved regardless of ancillary features."]
              : ancillaryNotes,
          ),
          "Major Features": majorFeatures,
        },
        observation_context,
      );
    }

    // Set category details (LR-2 is reachable here only by the one-step
    // ancillary downgrade of LR-3; texts match the probably-benign result above).
    // Management wording follows the Core's management table (printed p. 14).
    const categoryDetails = {
      "LR-2": {
        name: "Probably Benign",
        hcc: "~14%",
        recommendation:
          "Return to surveillance in 6 months; consider repeat diagnostic imaging in ≤6 months",
      },
      "LR-3": {
        name: "Intermediate Probability",
        hcc: "38-40%",
        recommendation:
          "Repeat imaging in 3-6 months (same or alternate modality)",
      },
      "LR-4": {
        name: "Probably HCC",
        hcc: "67-74%",
        recommendation:
          "Multidisciplinary discussion; consider biopsy or short-term follow-up",
      },
      "LR-5": {
        name: "Definitely HCC",
        hcc: "92-95%",
        recommendation: "Multidisciplinary discussion for consensus management",
      },
    };

    categoryName = categoryDetails[baseCategory].name;
    hccProbability = categoryDetails[baseCategory].hcc;

    // Step 7: Apply ancillary feature adjustments
    let finalCategory = baseCategory;
    let ancillaryAdjustment = "";

    // Check for conflicting ancillary features
    const { hasFavoringMalignancy, hasFavoringBenignity } = ancillary;

    if (hasFavoringMalignancy && hasFavoringBenignity) {
      ancillaryAdjustment =
        "Conflicting ancillary features present - no category adjustment applied";
    } else if (hasFavoringMalignancy && !hasFavoringBenignity) {
      // Upgrade by 1, max LR-4 (cannot upgrade to LR-5)
      if (baseCategory === "LR-2") {
        finalCategory = "LR-3";
        ancillaryAdjustment =
          "Upgraded from LR-2 to LR-3 based on ancillary features favoring malignancy";
      } else if (baseCategory === "LR-3") {
        finalCategory = "LR-4";
        ancillaryAdjustment =
          "Upgraded from LR-3 to LR-4 based on ancillary features favoring malignancy";
      } else {
        ancillaryAdjustment =
          "Ancillary features favor malignancy but cannot upgrade beyond LR-4";
      }
    } else if (hasFavoringBenignity && !hasFavoringMalignancy) {
      // Downgrade by exactly 1 category (v2018 Core p. 9), including LR-3 to LR-2
      if (baseCategory === "LR-5") {
        finalCategory = "LR-4";
        ancillaryAdjustment =
          "Downgraded from LR-5 to LR-4 based on ancillary features favoring benignity";
      } else if (baseCategory === "LR-4") {
        finalCategory = "LR-3";
        ancillaryAdjustment =
          "Downgraded from LR-4 to LR-3 based on ancillary features favoring benignity";
      } else if (baseCategory === "LR-3") {
        finalCategory = "LR-2";
        ancillaryAdjustment =
          "Downgraded from LR-3 to LR-2 based on ancillary features favoring benignity";
      }
    }

    // Update category name and probability if changed
    if (finalCategory !== baseCategory) {
      categoryName = categoryDetails[finalCategory].name;
      hccProbability = categoryDetails[finalCategory].hcc;
    }

    // Build result object
    const result = {
      "LI-RADS Category": `${finalCategory} (${categoryName})`,
      "Ancillary Features": ancillary.summary ||
        (deferSubthreshold || conflictingCapsules ? "None counted (see Clinical Notes)" : "None selected"),
      "HCC Probability": hccProbability,
      "Major Features": majorFeatures,
      "Additional Major Features Count": `${additionalFeatures} of 3 (washout, capsule, threshold growth)`,
      Recommendation: categoryDetails[finalCategory].recommendation,
    };

    if (distinctiveNodule) {
      result["Distinctive Nodule Basis"] =
        DISTINCTIVE_NODULE + ". No qualifying major HCC or LR-M features. Initial category LR-2.";
    }

    // Preserve the adjustment decision in the portable report even when the
    // final category is unchanged (especially for conflicting ancillary
    // features, where ACR v2018 says not to adjust).
    if (finalCategory !== baseCategory) {
      result["Base Category (before ancillary)"] = baseCategory;
    }
    if (ancillaryAdjustment) {
      result["Ancillary Adjustment"] = ancillaryAdjustment;
    }

    // Nontargetoid LR-M features reach this point only when LR-5 criteria are met.
    if (nontargetoidFeatures.length > 0) {
      result["Nontargetoid LR-M Features"] =
        `${nontargetoidFeatures.join("; ")} (LR-M not assigned: LR-5 criteria met)`;
    }

    // Add clinical notes for specific findings
    const notes = [];

    if (nontargetoidFeatures.length > 0) {
      notes.push(
        "Nontargetoid LR-M features give LR-M only when LR-5 criteria are not met. If unsure between LR-M and this category, choose LR-M (v2018 tiebreaking: lower certainty of hepatocellular origin)",
      );
    }

    if (sizeLt10 && hasAPHE && additionalFeatures >= 2) {
      notes.push(
        "Observation <10mm cannot be categorized as LR-5 regardless of other features",
      );
    }

    if (
      !sizeLt10 &&
      sizeLt20 &&
      hasAPHE &&
      hasCapsule &&
      washout === "absent" &&
      threshold_growth === "absent"
    ) {
      notes.push(
        "At 10-19mm with APHE, capsule alone (without washout or threshold growth) yields LR-4, not LR-5",
      );
    }

    if (hasThresholdGrowth) {
      notes.push(
        "Threshold growth (v2018): ≥50% size increase of a mass within ≤6 months on serial CT/MRI. Once established, retain it as present on later exams even if the latest interval does not meet the threshold (ACR FAQ-092). Unequivocal growth below threshold is subthreshold growth: <50% in ≤6 months, any unequivocal growth >6 months, or a new mass of any size at any interval (including ≥10 mm in ≤24 months). Subthreshold growth is ancillary and can upgrade at most to LR-4",
      );
    }

    notes.push(...ancillaryNotes);

    if (finalCategory === "LR-5") {
      notes.push(
        "LR-5 is an imaging category; confirm consensus management in a multidisciplinary discussion",
      );
      notes.push(
        "Verify OPTN criteria separately if patient is a transplant candidate",
      );
    }

    if (notes.length > 0) {
      result["Clinical Notes"] = notes.join("; ");
    }

    result._severity =
      finalCategory === "LR-2"
        ? "success"
        : finalCategory === "LR-3"
          ? "warning"
          : "danger";
    return withPathologyReminder(result, observation_context);
  },

  refs: [
    {
      t: "Chernyak V, Fowler KJ, Kamaya A, et al. Liver Imaging Reporting and Data System (LI-RADS) Version 2018: Imaging of Hepatocellular Carcinoma in At-Risk Patients. Radiology. 2018;289(3):816-830.",
      u: "https://doi.org/10.1148/radiol.2018181494",
    },
    {
      t: "Cerny M, Chernyak V, Olivié D, et al. LI-RADS Version 2018 Ancillary Features at MRI. RadioGraphics. 2018;38(7):1973-2001.",
      u: "https://doi.org/10.1148/rg.2018180052",
    },
    {
      t: "Marrero JA, Kulik LM, Sirlin CB, et al. Diagnosis, Staging, and Management of Hepatocellular Carcinoma: 2018 Practice Guidance by AASLD. Hepatology. 2018;68(2):723-750.",
      u: "https://doi.org/10.1002/hep.29913",
    },
    {
      t: "Kang JH, Choi SH, Lee JS, et al. Interreader Agreement of Liver Imaging Reporting and Data System on MRI: A Systematic Review and Meta-Analysis. J Magn Reson Imaging. 2020;52(3):795-804.",
      u: "https://doi.org/10.1002/jmri.27065",
    },
    {
      t: "American College of Radiology. CT/MRI LI-RADS v2018 Core. Diagnostic table and uncertainty rule, p. 8. Major feature definitions, p. 20.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/LI-RADS/LI-RADS-CT-MRI-2018-Core.pdf#page=11",
    },
    {
      t: "American College of Radiology. LI-RADS CT/MRI Manual, Chapter 16: Imaging Features. Growth, threshold/subthreshold growth, size stability and size reduction.",
      u: "https://files.acr.org/media/LI-RADS%20Chapter%2016%20Imaging%20features.pdf",
    },
    {
      t: "American College of Radiology. LI-RADS Imaging Features FAQ-092: historical threshold growth remains present on subsequent exams.",
      u: "https://radssupport.acr.org/support/solutions/articles/11000079469-imaging-features",
    },
    {
      t: "American College of Radiology. LI-RADS CT/MRI Reporting, Chapter 14, pp. 14-12 and 14-16, including path-proven observations and LR-NC reporting.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/LI-RADS/Chapter-14-Reporting.pdf#page=17",
    },
    {
      t: "American College of Radiology. LI-RADS CT/MRI Treatment Response Assessment v2024 Core, p. 2; Treatment Response FAQs 095-098.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/LI-RADS/LI-RADS-CTMR-Nonradiation-TRA-v2024-Core.pdf#page=5",
    },
    {
      t: "American College of Radiology. LI-RADS Treatment Response FAQs 095-098: locoregional treatment scope, systemic therapy limitation and LR-TR Nonevaluable.",
      u: "https://radssupport.acr.org/support/solutions/articles/11000079470-treatment-response",
    },
    {
      t: "Lee S, Kim YY, Shin J, et al. LI-RADS Version 2018 Category 5 for Diagnosing Hepatocellular Carcinoma: An Updated Meta-Analysis. Eur Radiol. 2024;34(3):1502-1514.",
      u: "https://doi.org/10.1007/s00330-023-10134-z",
    },
    {
      t: "Bae JS, et al. LI-RADS Tumor in Vein at CT and Hepatobiliary MRI. Radiology. 2022;302(1):107-115.",
      u: "https://doi.org/10.1148/radiol.2021210215",
    },
    {
      t: "Hong CW, et al. A Multicenter Assessment of Interreader Reliability of LI-RADS Version 2018 for MRI and CT. Radiology. 2023;307(5):e222855.",
      u: "https://doi.org/10.1148/radiol.222855",
    },
    {
      t: "Elsayes KM, et al. LI-RADS: a conceptual and historical review from its beginning to its recent integration into AASLD clinical practice guidance. J Hepatocell Carcinoma. 2019;6:49-69.",
      u: "https://doi.org/10.2147/JHC.S186239",
    },
    {
      t: "ACR LI-RADS - Liver Imaging Reporting and Data System",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/LI-RADS",
    },
  ],
};
