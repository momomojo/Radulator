/**
 * BI-RADS Calculator
 *
 * Breast Imaging Reporting and Data System for mammography, ultrasound, and MRI.
 * Standardized classification with management recommendations.
 *
 * Primary Sources:
 * - ACR BI-RADS Atlas, 5th Edition (2013)
 * - ACR BI-RADS Atlas Fifth Edition Quick Reference
 */

const STRUCTURED_FINDING_TYPES = Object.freeze([
  "mass",
  "calcifications",
  "architectural_distortion",
  "asymmetry",
  "associated_features",
]);
const FINDING_TYPES = Object.freeze([
  "negative",
  "benign",
  ...STRUCTURED_FINDING_TYPES,
]);

const hasStructuredFinding = (vals) =>
  STRUCTURED_FINDING_TYPES.includes(vals.finding_type);
const hasActiveFinding = (vals) =>
  vals.additional_needed !== "yes" && vals.study_context !== "known_cancer";
const isMass = (vals) =>
  hasActiveFinding(vals) && vals.finding_type === "mass";
const isMammographicFinding = (vals, type) =>
  hasActiveFinding(vals) &&
  vals.modality === "mammography" &&
  vals.finding_type === type;
const isDevelopingAsymmetry = (vals) =>
  isMammographicFinding(vals, "asymmetry") && vals.asymmetry_type === "developing";

// Use the same choices for display, modality transitions and direct scoring.
// These two option lists depend only on modality.
const acceptsOption = (id, value, modality) => {
  if (!value) return true;
  const field = BIRADS.fields.find((field) => field.id === id);
  return field.opts.some(
    (option) =>
      option.value === value && (!option.showIf || option.showIf({ modality })),
  );
};

const MAMMOGRAPHY_ONLY_INPUTS = Object.freeze([
  "mass_density",
  "calc_morphology",
  "calc_distribution",
  "asymmetry_type",
]);
const clearForModality = (vals, nextValue) => {
  const clear = ["suspicion_level"];
  // Another modality cannot confirm a completed diagnostic mammogram.
  if (nextValue === "mammography" && vals.study_context === "diagnostic" && vals.additional_needed === "no") {
    clear.push("additional_needed");
  }
  for (const id of ["finding_type", "mass_margin"]) {
    if (!acceptsOption(id, vals[id], nextValue)) clear.push(id);
  }
  if (nextValue !== "mammography") {
    clear.push(...MAMMOGRAPHY_ONLY_INPUTS);
  }
  return clear;
};

const FINDING_DETAILS = Object.freeze([
  "mass_shape",
  "mass_margin",
  ...MAMMOGRAPHY_ONLY_INPUTS,
  "suspicion_level",
]);
const FINDING_INPUT_IDS = Object.freeze(["finding_type", ...FINDING_DETAILS]);
const clearFindingInputs = (_vals, nextValue) =>
  nextValue === "yes" ? FINDING_INPUT_IDS : [];
// Preserve descriptors when moving between screening and diagnostic exams.
// Negative and benign findings are themselves final assessments.
const clearForStudyContext = (vals, nextValue) => {
  if (nextValue === "known_cancer") return ["additional_needed", ...FINDING_INPUT_IDS];
  return hasStructuredFinding(vals)
    ? ["additional_needed", "suspicion_level"]
    : ["additional_needed", ...FINDING_INPUT_IDS];
};
const assessment = ["suspicion_level"];

// The 2013 ACR mammography reporting chapter, p. 137, distinguishes
// stand-alone screening from a completed diagnostic evaluation.
const screeningCategory3 = (vals) =>
  vals.modality === "mammography" &&
  vals.study_context === "screening" &&
  vals.additional_needed === "no" &&
  hasStructuredFinding(vals) &&
  vals.suspicion_level === "probably_benign" &&
  (vals.finding_type !== "asymmetry" ||
    (Boolean(vals.asymmetry_type) && !isDevelopingAsymmetry(vals)));
const screeningScope =
  "Screening mammography alone is insufficient for Category 3. The selected assessment and interval are conditional references. After a complete diagnostic workup, select the diagnostic exam and reassess. If more imaging is needed, use the incomplete assessment pathway. ACR BI-RADS, 5th ed., Mammography, p. 137.";
const developingAsymmetrySelectionNote =
  "For a new or increasing asymmetry, reassess prior examinations and complete diagnostic evaluation. ACR advises against Category 3 for a new or growing finding (BI-RADS, 5th ed., Mammography, p. 137).";
const developingAsymmetryCategory3Error =
  "Developing asymmetry requires radiologist reassessment. A new or more conspicuous focal asymmetry is suspicious. Do not issue a routine Category 3 risk estimate or six-month surveillance recommendation. Review the finding and select the final assessment. This tool does not choose a replacement category. ACR BI-RADS, 5th ed., Mammography, p. 137 and v2025 Mammography Summary, p. 175.";
const screeningSuspiciousAssessmentContext =
  "The ACR discourages assigning Category 4 or 5 directly at mammographic screening, with rare exceptions. Confirm the workup and final assessment. The tissue diagnosis recommendation still applies (ACR BI-RADS, 5th ed., Mammography, p. 134).";

// A scope reminder does not infer a category from descriptors. In particular,
// a microlobulated US mass may represent clustered microcysts (ACRIN 6666).
function category3Applicability({ modality, finding_type, mass_margin }) {
  if (modality === "mammography") {
    return "Before relying on six-month surveillance, confirm a circumscribed noncalcified solid mass, focal asymmetry or a single group of punctate calcifications. Avoid Category 3 for new or enlarging findings or an increase in extent. A new or more conspicuous focal asymmetry is suspicious. Reassess other patterns. This form cannot establish stability (ACR BI-RADS, 5th ed., Mammography, p. 137 and v2025 Mammography Summary, p. 175).";
  }
  if (modality === "ultrasound" && finding_type === "mass") {
    const microcysts = mass_margin === "microlobulated"
      ? " The trial included microlobulated masses composed entirely of clustered microcysts. This form does not capture microcyst composition."
      : "";
    return "The ACRIN 6666 screening US study excluded suspicious features from Category 3 and required a nonpalpable finding." +
      microcysts +
      " Reassess any suspicious features before relying on surveillance (Barr et al., Radiology 2013, Materials and Methods, baseline screening criteria, doi:10.1148/radiol.13122829).";
  }
  return "";
}

export const BIRADS = {
  id: "birads",
  category: "Breast Imaging",
  name: "BI-RADS Assessment Calculator (Legacy 2013)",
  desc: "Interactive 2013-era assessment assistant for mammography, ultrasound, and MRI",
  guidelineVersion:
    "Legacy ACR BI-RADS 5th Ed. (2013) with public 2025 assessment-summary constraints",
  keywords: [
    "breast",
    "mammography",
    "ultrasound",
    "MRI",
    "breast cancer",
    "mammogram",
    "BI-RADS",
    "BIRADS",
  ],
  tags: ["Breast", "Radiology", "Oncology"],
  metaDesc:
    "Temporary legacy BI-RADS assessment assistant for mammography, ultrasound, and MRI with modality-gated descriptors and source-literal category boundaries.",

  info: {
    text: `Temporary legacy calculator: this page restores the 2013-era fifth-edition workflow while Radulator's sixth-edition implementation is under source review. It does not implement the 2025 sixth edition.

This is an interactive assessment assistant, not image interpretation. The radiologist selects the assessment level after interpreting the examination; descriptors only structure the finding summary and never derive a category or patient-specific probability. Apply current institutional policy, clinical context, prior examinations, and radiologic-pathologic concordance.

The legacy fifth-edition quick-reference identifies descriptor groups by modality. This bounded temporary workflow exposes selected descriptors without claiming full manual coverage. Current public ACR modality summary forms independently constrain the category structure, source-literal probability endpoints, and management wording while the full sixth-edition implementation remains under review.

BI-RADS (Breast Imaging Reporting and Data System) is the ACR standardized system for breast imaging interpretation and reporting.

Categories apply to mammography, ultrasound, and MRI:
• Category 0: Incomplete - need additional imaging
• Category 1: Negative
• Category 2: Benign finding
• Category 3: Probably benign (>0% to ≤2% for mammography/ultrasound; the MRI summary prints ≥0% to ≤2%)
• Category 4: Suspicious (>2% to <95% for ultrasound/MRI)
  - Mammography 4A: >2% to ≤10%
  - Mammography 4B: >10% to ≤50%
  - Mammography 4C: 50% to <95%
  - Ultrasound and MRI use Category 4 without A-C subdivisions in this source-gated temporary workflow
• Category 5: Highly suggestive of malignancy (≥95%)
• Category 6: Known biopsy-proven malignancy

Management wording follows the linked modality summary form: routine screening for categories 1-2, short-interval follow-up or continued surveillance for category 3, tissue diagnosis for categories 4-5, and surgeon/oncologist follow-up with definitive local therapy (usually surgery) when clinically appropriate for category 6.

BI-RADS emphasizes standardized lexicon terms for mass shape, margin, density, and associated features.`,
    link: {
      label: "View ACR BI-RADS Resources",
      url: "https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/Bi-Rads",
    },
  },

  fields: [
    // MODALITY
    {
      id: "modality",
      label: "Imaging Modality",
      type: "radio",
      clearOnChange: clearForModality,
      opts: [
        { value: "mammography", label: "Mammography" },
        { value: "ultrasound", label: "Ultrasound" },
        { value: "mri", label: "MRI" },
      ],
    },

    // STUDY CONTEXT
    {
      id: "study_context",
      label: "Study Context",
      type: "radio",
      clearOnChange: clearForStudyContext,
      opts: [
        { value: "screening", label: "Screening examination" },
        { value: "diagnostic", label: "Diagnostic examination" },
        { value: "known_cancer", label: "Known biopsy-proven malignancy" },
      ],
    },

    // ADDITIONAL IMAGING NEEDED
    {
      id: "additional_needed",
      label: "Additional Imaging/Assessment Needed",
      subLabel: "For diagnostic mammography, select No only after completing the diagnostic imaging workup.",
      type: "radio",
      showIf: (vals) => vals.study_context !== "known_cancer",
      clearOnChange: clearFindingInputs,
      opts: [
        { value: "no", label: "No - assessment complete" },
        { value: "yes", label: "Yes - need additional imaging evaluation" },
      ],
    },

    // FINDING PRESENT
    {
      id: "finding_type",
      label: "Finding Type",
      subLabel: "Changing the finding type clears its descriptors and the previous assessment.",
      type: "radio",
      showIf: hasActiveFinding,
      clearOnChange: FINDING_DETAILS,
      opts: [
        { value: "negative", label: "Negative - no findings" },
        {
          value: "benign",
          label:
            "Benign finding (cyst, calcified fibroadenoma, fat-containing lesion, implant)",
        },
        { value: "mass", label: "Mass" },
        {
          value: "calcifications",
          label: "Calcifications (without mass)",
          showIf: (vals) =>
            vals.modality === "mammography" || vals.modality === "ultrasound",
        },
        {
          value: "architectural_distortion",
          label: "Architectural distortion",
          showIf: (vals) =>
            vals.modality === "mammography" || vals.modality === "ultrasound",
        },
        {
          value: "asymmetry",
          label: "Asymmetry",
          showIf: (vals) => vals.modality === "mammography",
        },
        {
          value: "associated_features",
          label: "Associated features only",
        },
      ],
    },

    // MASS SHAPE (for mass finding)
    {
      id: "mass_shape",
      label: "Mass Shape",
      type: "radio",
      showIf: isMass,
      clearOnChange: assessment,
      opts: [
        { value: "oval", label: "Oval" },
        { value: "round", label: "Round" },
        { value: "irregular", label: "Irregular" },
      ],
    },

    // MASS MARGIN
    {
      id: "mass_margin",
      label: "Mass Margin",
      type: "radio",
      showIf: isMass,
      clearOnChange: assessment,
      opts: [
        { value: "circumscribed", label: "Circumscribed" },
        {
          value: "obscured",
          label: "Obscured",
          showIf: (vals) => vals.modality === "mammography",
        },
        {
          value: "microlobulated",
          label: "Microlobulated",
          showIf: (vals) => ["mammography", "ultrasound"].includes(vals.modality),
        },
        {
          value: "indistinct",
          label: "Indistinct",
          showIf: (vals) => ["mammography", "ultrasound"].includes(vals.modality),
        },
        {
          value: "angular",
          label: "Angular",
          showIf: (vals) => vals.modality === "ultrasound",
        },
        {
          value: "irregular_margin",
          label: "Irregular margin",
          showIf: (vals) => vals.modality === "mri",
        },
        { value: "spiculated", label: "Spiculated" },
      ],
    },

    // MASS DENSITY (mammography specific)
    {
      id: "mass_density",
      label: "Mass Density",
      type: "radio",
      showIf: (vals) => isMammographicFinding(vals, "mass"),
      clearOnChange: assessment,
      opts: [
        { value: "fat", label: "Fat-containing (radiolucent)" },
        { value: "low", label: "Low density" },
        { value: "equal", label: "Equal density" },
        { value: "high", label: "High density" },
      ],
    },

    // CALCIFICATION TYPE
    {
      id: "calc_morphology",
      label: "Calcification Morphology",
      type: "radio",
      showIf: (vals) =>
        isMammographicFinding(vals, "calcifications"),
      clearOnChange: assessment,
      opts: [
        {
          value: "typically_benign",
          label:
            "Typically benign (skin, vascular, coarse, large rod-like, round, rim, dystrophic, milk of calcium, suture)",
        },
        { value: "amorphous", label: "Amorphous" },
        { value: "coarse_heterogeneous", label: "Coarse heterogeneous" },
        { value: "fine_pleomorphic", label: "Fine pleomorphic" },
        { value: "fine_linear", label: "Fine linear or fine-linear branching" },
      ],
    },

    // CALCIFICATION DISTRIBUTION
    {
      id: "calc_distribution",
      label: "Calcification Distribution",
      type: "radio",
      showIf: (vals) =>
        isMammographicFinding(vals, "calcifications") &&
        vals.calc_morphology !== "typically_benign",
      clearOnChange: assessment,
      opts: [
        { value: "diffuse", label: "Diffuse" },
        { value: "regional", label: "Regional" },
        { value: "grouped", label: "Grouped (clustered)" },
        { value: "linear", label: "Linear" },
        { value: "segmental", label: "Segmental" },
      ],
    },

    // ASYMMETRY TYPE
    {
      id: "asymmetry_type",
      label: "Asymmetry Type",
      type: "radio",
      showIf: (vals) => isMammographicFinding(vals, "asymmetry"),
      clearOnChange: assessment,
      opts: [
        { value: "asymmetry", label: "Asymmetry (one view only)" },
        { value: "global", label: "Global asymmetry" },
        { value: "focal", label: "Focal asymmetry" },
        {
          value: "developing",
          label: "Developing asymmetry (new or increased)",
        },
      ],
    },
    {
      id: "developing_asymmetry_reassessment",
      label: "Developing Asymmetry Reassessment",
      type: "derived",
      showIf: isDevelopingAsymmetry,
      derive: () => developingAsymmetrySelectionNote,
    },

    // RADIOLOGIST-ASSIGNED ASSESSMENT
    {
      id: "suspicion_level",
      label: "Radiologist-Assigned Assessment",
      subLabel:
        "Required explicit category selection; the finding type and descriptors do not assign a category",
      helpText:
        "Choose the assessment already assigned after integrating all imaging and clinical findings.",
      type: "radio",
      showIf: (vals) => hasActiveFinding(vals) && Boolean(vals.finding_type),
      opts: [
        {
          value: "negative",
          label: "Negative (Category 1)",
          showIf: (vals) => vals.finding_type === "negative",
        },
        {
          value: "benign",
          label: "Benign (Category 2)",
          showIf: (vals) => vals.finding_type === "benign",
        },
        {
          value: "probably_benign",
          label: "Probably benign (Category 3)",
          showIf: hasStructuredFinding,
        },
        {
          value: "low_suspicion",
          label: "Low suspicion (Category 4A; >2% to ≤10%)",
          showIf: (vals) =>
            vals.modality === "mammography" && hasStructuredFinding(vals),
        },
        {
          value: "moderate_suspicion",
          label: "Moderate suspicion (Category 4B; >10% to ≤50%)",
          showIf: (vals) =>
            vals.modality === "mammography" && hasStructuredFinding(vals),
        },
        {
          value: "high_suspicion",
          label: "High suspicion (Category 4C; 50% to <95%)",
          showIf: (vals) =>
            vals.modality === "mammography" && hasStructuredFinding(vals),
        },
        {
          value: "suspicious",
          label: "Suspicious (Category 4; >2% to <95%)",
          showIf: (vals) =>
            vals.modality !== "mammography" && hasStructuredFinding(vals),
        },
        {
          value: "highly_suggestive",
          label: "Highly suggestive (Category 5; ≥95%)",
          showIf: hasStructuredFinding,
        },
      ],
    },
    {
      id: "screening_category_3_scope",
      label: "Category 3 Scope",
      type: "derived",
      showIf: screeningCategory3,
      derive: () => screeningScope,
    },
  ],

  compute: (vals) => {
    const {
      modality = "",
      study_context = "",
      additional_needed = "",
      finding_type = "",
      mass_shape = "",
      mass_margin = "",
      mass_density = "",
      calc_morphology = "",
      calc_distribution = "",
      asymmetry_type = "",
      suspicion_level = "",
    } = vals;

    if (!["mammography", "ultrasound", "mri"].includes(modality)) {
      return { Error: "Please select imaging modality." };
    }
    if (!["screening", "diagnostic", "known_cancer"].includes(study_context)) {
      return { Error: "Please select the study context." };
    }
    if (
      study_context !== "known_cancer" &&
      !["yes", "no"].includes(additional_needed)
    ) {
      return {
        Error: "Please indicate whether additional imaging is needed.",
      };
    }

    const routineScreeningManagement =
      {
        mammography: "Routine mammography screening",
        ultrasound: "Routine screening",
        mri: "Routine breast screening, including MRI if appropriate according to major guidelines",
      }[modality] || "Routine screening";
    const modalityLabel =
      {
        mammography: "mammography",
        ultrasound: "ultrasound",
        mri: "breast MRI",
      }[modality] || "the selected modality";

    // Known cancer (Category 6)
    if (study_context === "known_cancer") {
      return {
        "BI-RADS Category": "6 - Known Biopsy-Proven Malignancy",
        Management:
          "Clinical follow-up with surgeon and/or oncologist, and definitive local therapy (usually surgery) when clinically appropriate",
        Note: modality === "mammography"
          ? "For this legacy mammography assessment, confirm biopsy-proven disease before complete surgical excision and that no additional abnormality requires evaluation (ACR BI-RADS, 5th ed., Mammography, p. 138)."
          : "Category 6 is used for known biopsy-proven malignancy.",
        _severity: "danger",
      };
    }

    // Category 0: Incomplete
    if (additional_needed === "yes") {
      return {
        "BI-RADS Category": "0 - Incomplete",
        Management: "Recall for additional imaging",
        _severity: "info",
      };
    }

    if (!finding_type) {
      return { Error: "Please select the finding type." };
    }
    if (!FINDING_TYPES.includes(finding_type)) {
      return { Error: "Please select a valid finding type." };
    }

    if (!acceptsOption("finding_type", finding_type, modality)) {
      return {
        Error:
          "The selected finding type is not available for this modality in the bounded temporary workflow. Choose a modality-appropriate finding type.",
      };
    }

    if (
      finding_type === "mass" &&
      mass_shape &&
      !["oval", "round", "irregular"].includes(mass_shape)
    ) {
      return { Error: "Please select a valid mass shape." };
    }
    if (
      finding_type === "mass" &&
      modality === "mammography" &&
      mass_density &&
      !["fat", "low", "equal", "high"].includes(mass_density)
    ) {
      return { Error: "Please select a valid mammographic mass density." };
    }
    if (
      finding_type === "calcifications" &&
      modality === "mammography" &&
      calc_morphology &&
      ![
        "typically_benign",
        "amorphous",
        "coarse_heterogeneous",
        "fine_pleomorphic",
        "fine_linear",
      ].includes(calc_morphology)
    ) {
      return { Error: "Please select a valid calcification morphology." };
    }
    if (
      finding_type === "calcifications" &&
      modality === "mammography" &&
      calc_morphology !== "typically_benign" &&
      calc_distribution &&
      !["diffuse", "regional", "grouped", "linear", "segmental"].includes(
        calc_distribution,
      )
    ) {
      return { Error: "Please select a valid calcification distribution." };
    }
    if (
      finding_type === "asymmetry" &&
      asymmetry_type &&
      !["asymmetry", "global", "focal", "developing"].includes(asymmetry_type)
    ) {
      return { Error: "Please select a valid asymmetry type." };
    }

    if (
      finding_type === "mass" &&
      mass_margin &&
      !acceptsOption("mass_margin", mass_margin, modality)
    ) {
      return {
        Error:
          "The selected mass margin is not available for this modality in the source-gated temporary workflow.",
      };
    }

    if (!suspicion_level) {
      return {
        Error: "Please select the radiologist-assigned assessment.",
      };
    }

    if (
      (finding_type === "negative" && suspicion_level !== "negative") ||
      (finding_type !== "negative" && suspicion_level === "negative")
    ) {
      return {
        Error:
          "The selected Category 1 assessment is inconsistent with the finding type. Reconfirm the radiologist-assigned assessment.",
      };
    }
    if (
      (finding_type === "benign" && suspicion_level !== "benign") ||
      (finding_type !== "benign" && suspicion_level === "benign")
    ) {
      return {
        Error:
          "The selected Category 2 assessment is inconsistent with the finding type. Reconfirm the radiologist-assigned assessment.",
      };
    }

    if (finding_type === "asymmetry" && suspicion_level === "probably_benign") {
      if (!asymmetry_type) {
        return { Error: "Select the asymmetry type before assessing Category 3." };
      }
      if (isDevelopingAsymmetry(vals)) {
        return { Error: developingAsymmetryCategory3Error };
      }
    }

    // Category 1: explicit radiologist-assigned negative assessment
    if (suspicion_level === "negative") {
      return {
        "BI-RADS Category": "1 - Negative",
        "Malignancy Likelihood": "Essentially 0% likelihood of malignancy",
        Management: routineScreeningManagement,
        Note: `No suspicious imaging finding identified on ${modalityLabel}; manage any persistent clinical concern separately from this imaging assessment.`,
        _severity: "success",
      };
    }

    // Category 2: explicit radiologist-assigned benign assessment
    if (suspicion_level === "benign") {
      return {
        "BI-RADS Category": "2 - Benign",
        "Malignancy Likelihood": "Essentially 0% likelihood of malignancy",
        Management: routineScreeningManagement,
        Note: "Benign finding described for completeness.",
        _severity: "success",
      };
    }

    let category = "";
    let subCategory = "";
    let malignancyRisk = "";
    let management = "";
    let findingDesc = "";

    // Build finding description
    if (finding_type === "mass") {
      findingDesc = `Mass: ${mass_shape || "shape not specified"}, ${mass_margin || "margin not specified"}`;
      if (modality === "mammography" && mass_density) {
        findingDesc += `, ${mass_density} density`;
      }
    } else if (finding_type === "calcifications") {
      findingDesc = "Calcifications";
      if (modality === "mammography") {
        findingDesc += `: ${calc_morphology || "morphology not specified"}`;
        if (calc_morphology !== "typically_benign" && calc_distribution) {
          findingDesc += `, ${calc_distribution} distribution`;
        }
      }
    } else if (finding_type === "asymmetry") {
      findingDesc = `Asymmetry: ${asymmetry_type || "type not specified"}`;
    } else if (finding_type === "architectural_distortion") {
      findingDesc = "Architectural distortion";
    } else if (finding_type === "associated_features") {
      // The generic finding-type choice does not establish which associated
      // feature is present, so the output must not invent a specific feature.
      findingDesc = "Associated features";
    }

    // Determine category based on suspicion level
    switch (suspicion_level) {
      case "probably_benign":
        category = "3";
        malignancyRisk =
          modality === "mri" ? "≥0% to ≤2%" : ">0% to ≤2%";
        management =
          modality === "mammography"
            ? "Short-interval (6-month) follow-up or continued surveillance mammography"
            : "Short-interval (6-month) follow-up or continued surveillance (12 months)";
        break;
      case "low_suspicion":
        if (modality !== "mammography") {
          return {
            Error:
              "Ultrasound and MRI use Category 4 without A-C subdivisions in the source-gated temporary workflow.",
          };
        }
        category = "4";
        subCategory = "A";
        malignancyRisk = ">2% to ≤10%";
        management = "Tissue diagnosis";
        break;
      case "moderate_suspicion":
        if (modality !== "mammography") {
          return {
            Error:
              "Ultrasound and MRI use Category 4 without A-C subdivisions in the source-gated temporary workflow.",
          };
        }
        category = "4";
        subCategory = "B";
        malignancyRisk = ">10% to ≤50%";
        management = "Tissue diagnosis";
        break;
      case "high_suspicion":
        if (modality !== "mammography") {
          return {
            Error:
              "Ultrasound and MRI use Category 4 without A-C subdivisions in the source-gated temporary workflow.",
          };
        }
        category = "4";
        subCategory = "C";
        malignancyRisk = "50% to <95%";
        management = "Tissue diagnosis";
        break;
      case "suspicious":
        if (modality === "mammography") {
          return {
            Error:
              "Use the mammography Category 4A-C assessment options for mammography.",
          };
        }
        category = "4";
        malignancyRisk = ">2% to <95%";
        management = "Tissue diagnosis";
        break;
      case "highly_suggestive":
        category = "5";
        malignancyRisk = "≥95%";
        management = "Tissue diagnosis";
        break;
    }

    if (!category) {
      return { Error: "Please select a modality-appropriate assessment level." };
    }

    // Build category string and description inline
    const categoryStr = subCategory ? `${category}${subCategory}` : category;
    const categoryDescriptions = {
      3: "Probably Benign",
      "4A": "Low Suspicion for Malignancy",
      "4B": "Moderate Suspicion for Malignancy",
      "4C": "High Suspicion for Malignancy",
      4: "Suspicious",
      5: "Highly Suggestive of Malignancy",
    };
    const categoryDesc = categoryDescriptions[categoryStr] || "Suspicious";
    const category3Note = category === "3" ? category3Applicability(vals) : "";
    const screeningSuspicious =
      modality === "mammography" &&
      study_context === "screening" &&
      ["4", "5"].includes(category);

    // Build result
    const result = {
      "BI-RADS Category": `${categoryStr} - ${categoryDesc}`,
      Exam: `${study_context} ${modalityLabel}`,
      ...(screeningCategory3(vals) && { "Category 3 Scope": screeningScope }),
      ...(category3Note && { "Category 3 Applicability": category3Note }),
      ...(screeningSuspicious && {
        "Screening Assessment Context": screeningSuspiciousAssessmentContext,
      }),
      "Malignancy Likelihood": malignancyRisk,
      Management: screeningCategory3(vals)
        ? `Conditional reference only after a complete diagnostic workup confirms Category 3 — ${management}`
        : management,
      "Finding Description": findingDesc,
    };

    if (["4B", "4C"].includes(categoryStr)) {
      result["Published Boundary Note"] =
        "The public mammography summary form prints Category 4B as >10% to ≤50% and Category 4C as 50% to <95%, creating a source-literal overlap at exactly 50%. This assistant preserves the selected radiologist-assigned category and does not normalize that boundary.";
    }

    result._severity = category === "3" ? "warning" : "danger";
    return result;
  },

  refs: [
    {
      t: "American College of Radiology. ACR BI-RADS Atlas Fifth Edition Quick Reference: mammography, ultrasound, MRI, and assessment categories.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BIRADS-Poster.pdf",
    },
    {
      t: "American College of Radiology. BI-RADS Atlas, 5th ed. Mammography reporting, p. 137 (screening and Category 6 context across pp. 134–138). Diagnostic evaluation and validated findings before a Category 3 assessment.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/Mammography-Reporting.pdf#page=17",
    },
    {
      t: "American College of Radiology. BI-RADS v2025 Mammography Summary: assessment structure, source-literal likelihood endpoints, and management wording.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Mammography.pdf",
    },
    {
      t: "American College of Radiology. BI-RADS v2025 Ultrasound Summary: assessment structure, likelihood endpoints, and management wording.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-Ultrasound.pdf",
    },
    {
      t: "American College of Radiology. BI-RADS v2025 MRI Summary: unsplit Category 4 structure, likelihood endpoints, and management wording.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/BI-RADS/BI-RADS-Summary-Form-MRI.pdf",
    },
    {
      t: "D'Orsi CJ, Sickles EA, Mendelson EB, Morris EA. ACR BI-RADS Atlas, Breast Imaging Reporting and Data System. 5th ed. American College of Radiology; 2013.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/BI-RADS",
    },
    {
      t: "Barr RG, Zhang Z, Cormack JB, Mendelson EB, Berg WA. Probably Benign Lesions at Screening Breast US in a Population with Elevated Risk: Prevalence and Rate of Malignancy in the ACRIN 6666 Trial. Radiology. 2013;269(3):701-712.",
      u: "https://doi.org/10.1148/radiol.13122829",
    },
    {
      t: "Sickles EA. Periodic mammographic follow-up of probably benign lesions: results in 3,184 consecutive cases. Radiology. 1991;179(2):463-468.",
      u: "https://doi.org/10.1148/radiology.179.2.2014293",
    },
    {
      t: "ACR Mammography Lay Report Letters.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Screening-Resources/Breast-Imaging-Resources/Lay-Report-Letters",
    },
  ],
};
