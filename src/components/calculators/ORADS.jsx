/**
 * O-RADS Calculator
 *
 * Ovarian-Adnexal Reporting and Data System for ultrasound and MRI.
 * Standardized risk stratification of adnexal lesions.
 *
 * Primary Sources:
 * - ACR O-RADS US v2022 Assessment Categories (selected US pathways)
 * - Andreotti RF, et al. Radiology. 2020 (O-RADS US)
 * - Thomassin-Naggara I, et al. Radiology. 2022 (O-RADS MRI)
 * - ACR O-RADS Resources
 */

import {
  assessNonSimpleUS,
  componentLabels,
  diameter,
  hasSolid,
  isCyst,
  needsColorScore,
  sizeCorrection,
  validColor,
} from "./orads-us-morphology.js";

function confirmFindingChange(vals, next) {
  const { us_finding: current } = vals;
  if (current === next || !nonSimple(current)) return;
  const cyst = isCyst(current);
  const retainsTissue = cyst && isCyst(next);
  const findings = discardedUSFindings(vals, next);
  if (current === "solid") {
    findings.push(vals.us_solid_contour === "irregular"
      ? "a solid lesion with an irregular outer contour"
      : "a solid lesion");
  }
  // A correction to normal can follow an incomplete edit with no final score.
  if (next === "normal" && !findings.length) {
    const size = diameter(vals.us_size);
    const label = current === "classic_benign" ? "classic benign lesion" : current + " cyst";
    findings.push(label + (size ? ` (${size} cm)` : ""));
  }
  const prior = assessNonSimpleUS(vals);
  if (!findings.length && !(cyst && !retainsTissue && prior.Management)) return;
  return [
    "Review before changing the lesion type.",
    findings.length ? "Previously recorded " + findings.join(", ") + "." : prior.Morphology,
    prior["O-RADS Category"] || prior.Morphology || prior.Reassessment || prior.Error,
    prior.Management,
    "Choose Cancel to keep these findings. Choose OK only if this is a correction and the previous description no longer applies. For a new exam use Reset.",
  ].filter(Boolean).join("\n");
}

// A recorded CS 4 belongs to the same lesion across size, wall and outer
// contour edits, even when color is no longer needed to assign the grade.
// Finding changes clear incompatible observations in usFindingChange.
function hasRecordedHighFlow(vals) {
  if (vals.us_color_score !== "4") return false;
  if (vals.us_finding === "solid") {
    return ["smooth", "irregular"].includes(vals.us_solid_contour);
  }
  return (
    vals.us_finding === "multilocular" ||
    (vals.us_finding === "bilocular" && hasSolid(vals.us_solid_component))
  );
}

function discardedUSFindings(vals, next) {
  const clear = usFindingChange(vals, next);
  const findings = [];
  if (clear.includes("us_solid_component") && hasSolid(vals.us_solid_component)) {
    findings.push(componentLabels[vals.us_solid_component]);
  }
  // The irregular wall remains a positive observation even while tissue is
  // being re-checked after adding a septum.
  if (clear.includes("us_inner_wall") && vals.us_inner_wall === "irregular") {
    findings.push("an irregular inner wall or septum");
  }
  if (clear.includes("us_color_score") && hasRecordedHighFlow(vals)) {
    findings.push("very strong Doppler flow (CS 4)");
  }
  return findings;
}

function usFindingChange(vals, next) {
  const cystToCyst = isCyst(vals.us_finding) && isCyst(next);
  const preserveColor =
    validColor(vals.us_color_score) &&
    cystToCyst &&
    hasSolid(vals.us_solid_component);
  const clear = ["us_attribution", "us_shadowing", "us_solid_contour"];
  if (!preserveColor) clear.push("us_color_score");
  // Recheck negative answers when a new septum enters the assessment.
  if (!cystToCyst || !hasSolid(vals.us_solid_component)) clear.push("us_solid_component");
  if (!cystToCyst || vals.us_inner_wall !== "irregular") clear.push("us_inner_wall");
  return clear;
}

function usSolidComponentChange(vals, next) {
  const clear = [];
  // A positive irregular wall remains an observation while tissue is being
  // reassessed; smooth/blank wall answers must be re-asked when tissue is
  // removed. Color remains valid for every multilocular tissue edit and for
  // subtype-to-subtype edits in any cyst.
  if (vals.us_inner_wall !== "irregular") {
    clear.push("us_inner_wall");
  }
  const preserveColor =
    validColor(vals.us_color_score) &&
    (vals.us_finding === "multilocular" ||
      (hasSolid(vals.us_solid_component) && hasSolid(next)));
  if (!preserveColor) clear.push("us_color_score");
  return clear;
}

function usColorScoreChange(vals, next) {
  // Broad/diffuse shadowing remains pertinent only for smooth solid lesions at
  // CS 2–3. Preserve it across that same-lesion CS edit; clear it when leaving
  // the range so an obsolete answer cannot affect a later score.
  if (
    vals.us_finding === "solid" &&
    vals.us_solid_contour === "smooth" &&
    ["2", "3"].includes(vals.us_color_score) &&
    ["2", "3"].includes(next)
  ) {
    return [];
  }
  return ["us_shadowing"];
}

function usInnerWallChange(vals) {
  // CS 4 remains a referral-driving observation while the same multilocular
  // lesion's wall is reassessed. Lower color scores are re-asked after a wall
  // edit so a hidden value cannot influence an unrelated path.
  if (
    vals.us_finding === "multilocular" &&
    vals.us_color_score === "4"
  ) {
    return [];
  }
  return ["us_color_score"];
}

function usSolidContourChange(vals) {
  // CS 4 independently drives US 5 for a smooth solid lesion and should stay
  // available if the same lesion is temporarily marked irregular. Shadowing
  // is contour-specific and is always re-asked.
  const clear = ["us_shadowing"];
  if (vals.us_color_score !== "4") clear.push("us_color_score");
  return clear;
}

const describeIncompleteUS = (vals) => {
  const concerns = [];
  const findingLabels = {
    classic_benign: "classic benign lesion subtype",
    unilocular: "unilocular non-simple cyst",
    bilocular: "bilocular cyst",
    multilocular: "multilocular cyst",
    solid: "solid lesion",
  };
  if (findingLabels[vals.us_finding]) {
    concerns.push(`Primary finding: ${findingLabels[vals.us_finding]}`);
  }
  const size = diameter(vals.us_size);
  if (size && (vals.us_finding === "simple_cyst" || nonSimple(vals.us_finding))) {
    concerns.push(`Largest diameter: ${size} cm`);
  }
  if (isCyst(vals.us_finding) && hasSolid(vals.us_solid_component)) {
    concerns.push(
      `Solid component: ${componentLabels[vals.us_solid_component]}`,
    );
  }
  if (isCyst(vals.us_finding) && vals.us_inner_wall === "irregular") {
    concerns.push("Irregular inner wall or septation");
  }
  if (vals.us_finding === "solid" && vals.us_solid_contour === "irregular") {
    concerns.push("Irregular outer contour");
  }
  if (vals.peritoneal === "present") {
    concerns.push("Ascites or peritoneal nodules");
    if (!["lesion", "other"].includes(vals.us_attribution)) {
      concerns.push("Peritoneal attribution unresolved");
    }
  }
  if (hasRecordedHighFlow(vals) || needsColorScore(vals)) {
    concerns.push(
      validColor(vals.us_color_score)
        ? `Doppler color score: ${vals.us_color_score}`
        : "Doppler color score unresolved",
    );
  }
  return concerns;
};

const diagnosticUS = (vals) =>
  vals.modality === "us" && vals.study_complete === "yes";
const nonSimple = (finding) =>
  isCyst(finding) || finding === "solid" || finding === "classic_benign";

const simpleCystSource =
  "ACR O-RADS US v2022, Assessment Categories, p. 1. See the first reference for surveillance guidance.";

export const ORADS = {
  id: "orads",
  showReset: true,
  category: "Women's Imaging",
  name: "ACR O-RADS",
  desc: "Ovarian-Adnexal Reporting and Data System for US and MRI",
  guidelineVersion:
    "ACR O-RADS US v2022 for simple cysts and selected non-simple lesions",
  keywords: ["ovarian", "ovary", "adnexal", "ovarian mass", "cyst"],
  tags: ["Women's Imaging", "Radiology", "Oncology"],
  metaDesc:
    "Free O-RADS Calculator. ACR risk stratification for ovarian/adnexal lesions using ultrasound or MRI with malignancy risk and management recommendations.",

  info: {
    text: `O-RADS (Ovarian-Adnexal Reporting and Data System) is the ACR standardized system for risk-stratifying adnexal lesions.

ULTRASOUND (O-RADS US):
• US v2022 guidance covers simple ovarian cysts and selected non-simple cystic and solid lesions. Use the ACR table on page 2 for classic benign subtypes.
• Category 0: Incomplete evaluation
• Category 1: Normal premenopausal ovary
• Category 2: Almost certainly benign (<1% malignancy)
• Category 3: Low risk (1 to <10% malignancy)
• Category 4: Intermediate risk (10 to <50% malignancy)
• Category 5: High risk (≥50% malignancy)

MRI (O-RADS MRI):
• Category 0: Incomplete examination
• Category 1: Normal ovaries
• Category 2: Almost certainly benign (<0.5% PPV)
• Category 3: Low risk (~5% PPV)
• Category 4: Intermediate risk (~50% PPV)
• Category 5: High risk (~90% PPV)

Key concepts:
• Assess each adnexal lesion separately. Exclude ectopic pregnancy, pelvic inflammatory disease, torsion of a normal ovary and lesions outside the O-RADS US scope.
• US management assumes an initial exam, average risk and no acute symptoms. For changing morphology, reassess the descriptors.
• US uses color score (1-4) for vascularity assessment
• MRI uses time-intensity curves (TIC) for solid tissue
• MRI solid tissue must be enhancing (not clot, fat, or debris)
• For simple ovarian cysts on US, Radulator requires “None” for peritoneal findings before giving routine guidance. If ascites or peritoneal nodules are present, assess other causes before considering category 5.`,
    link: {
      label: "View ACR O-RADS Resources",
      url: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-Rads",
    },
  },

  fields: [
    // MODALITY SELECTION
    {
      id: "modality",
      clearOnChange: ["us_attribution"],
      label: "Imaging Modality",
      type: "radio",
      opts: [
        { value: "us", label: "Ultrasound (O-RADS US)" },
        { value: "mri", label: "MRI (O-RADS MRI)" },
      ],
    },

    // STUDY COMPLETE
    {
      id: "study_complete",
      clearOnChange: ["us_attribution"],
      label: "Study Complete/Diagnostic",
      type: "radio",
      opts: [
        { value: "yes", label: "Yes - Complete evaluation" },
        { value: "no", label: "No - Incomplete (Category 0)" },
      ],
    },

    // ========== ULTRASOUND FIELDS ==========
    // MENOPAUSAL STATUS
    {
      id: "us_menopausal",
      label: "Menopausal Status",
      subLabel:
        "Postmenopausal if amenorrhea ≥1 year. If uncertain or the uterus is absent, manage as postmenopausal if age >50 years.",
      type: "radio",
      showIf: diagnosticUS,
      opts: [
        { value: "premenopausal", label: "Premenopausal" },
        { value: "postmenopausal", label: "Postmenopausal" },
      ],
    },

    // US FINDING TYPE
    {
      id: "us_finding",
      label: "Primary US Finding",
      subLabel:
        "Assess one lesion at a time. For equivocal features after adequate assessment, use the higher-risk descriptor.",
      confirmChange: confirmFindingChange,
      clearOnChange: usFindingChange,
      type: "radio",
      showIf: diagnosticUS,
      opts: [
        {
          value: "normal",
          label: "Normal ovary / physiologic follicle or corpus luteum ≤3cm",
        },
        {
          value: "simple_cyst",
          label:
            "Simple ovarian cyst (confirmed ovarian, not paraovarian; unilocular, anechoic, smooth thin wall)",
        },
        {
          value: "classic_benign",
          label:
            "Classic benign lesion (e.g. typical hemorrhagic cyst, dermoid, endometrioma or paraovarian cyst) — use the subtype table",
        },
        {
          value: "unilocular",
          label:
            "Unilocular non-simple cyst (one locule, e.g. internal echoes or incomplete septations)",
        },
        {
          value: "bilocular",
          label: "Bilocular cyst (two locules, one complete septum)",
        },
        { value: "multilocular", label: "Multilocular cyst (≥3 locules)" },
        {
          value: "solid",
          label:
            "Solid lesion (≥80% solid, excluding blood products and dermoid contents)",
        },
      ],
    },

    {
      id: "us_size",
      label: "Lesion Size (cm)",
      subLabel: "Single largest diameter",
      type: "text",
      inputMode: "decimal",
      showIf: (vals) =>
        diagnosticUS(vals) &&
        (vals.us_finding === "simple_cyst" || nonSimple(vals.us_finding)),
    },

    {
      id: "us_solid_component",
      label: "Solid Component",
      subLabel:
        "Protrudes ≥3 mm from wall or septum. Exclude blood products and dermoid contents. A papillary projection has fluid on three sides. With complete septa and solid tissue, Doppler determines the score regardless of projection count.",
      type: "radio",
      showIf: (vals) => diagnosticUS(vals) && isCyst(vals.us_finding),
      clearOnChange: usSolidComponentChange,
      opts: [
        { value: "none", label: "None" },
        {
          value: "solid",
          label: "Solid component without papillary projections",
        },
        { value: "papillary_1_3", label: "1–3 papillary projections" },
        { value: "papillary_4_plus", label: "≥4 papillary projections" },
      ],
    },
    {
      id: "us_inner_wall",
      label: "Inner Wall/Septation Morphology",
      type: "radio",
      clearOnChange: usInnerWallChange,
      showIf: (vals) =>
        diagnosticUS(vals) &&
        isCyst(vals.us_finding) &&
        (vals.us_solid_component === "none" ||
          (!vals.us_solid_component && Boolean(vals.us_inner_wall))),
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular (focal protrusion <3 mm)" },
      ],
    },

    // US SOLID CONTOUR
    {
      id: "us_solid_contour",
      label: "Solid Lesion Outer Contour",
      type: "radio",
      clearOnChange: usSolidContourChange,
      showIf: (vals) => diagnosticUS(vals) && vals.us_finding === "solid",
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular (includes lobular)" },
      ],
    },

    // US COLOR SCORE
    {
      id: "us_color_score",
      label: "Color Score (Doppler Vascularity)",
      type: "radio",
      subLabel:
        "Assess internal flow with optimized Doppler, excluding adjacent ovarian flow. If adequately assessed but equivocal, use the higher-risk score. Select Incomplete if technically inadequate.",
      showIf: (vals) => diagnosticUS(vals) && needsColorScore(vals),
      clearOnChange: usColorScoreChange,
      opts: [
        { value: "1", label: "CS 1 - No flow" },
        { value: "2", label: "CS 2 - Minimal flow" },
        { value: "3", label: "CS 3 - Moderate flow" },
        { value: "4", label: "CS 4 - Very strong flow" },
      ],
    },

    // US ACOUSTIC SHADOWING (for solid)
    {
      id: "us_shadowing",
      label: "Acoustic Shadowing",
      type: "radio",
      showIf: (vals) =>
        diagnosticUS(vals) &&
        vals.us_finding === "solid" &&
        vals.us_solid_contour === "smooth" &&
        ["2", "3"].includes(vals.us_color_score),
      subLabel:
        "Only broad or diffuse shadowing qualifies. Exclude refractive edge artifact.",
      opts: [
        { value: "yes", label: "Present" },
        { value: "no", label: "Absent" },
      ],
    },

    // ========== MRI FIELDS ==========
    // MRI FINDING TYPE
    {
      id: "mri_finding",
      label: "Primary MRI Finding",
      type: "radio",
      showIf: (vals) =>
        vals.modality === "mri" && vals.study_complete === "yes",
      opts: [
        { value: "normal", label: "Normal ovaries" },
        { value: "unilocular_simple", label: "Unilocular cyst - simple fluid" },
        {
          value: "unilocular_nonsimple",
          label:
            "Unilocular cyst - non-simple fluid (hemorrhagic/endometriotic)",
        },
        { value: "multilocular", label: "Multilocular cyst" },
        { value: "lipid", label: "Lipid-containing (dermoid)" },
        {
          value: "dark_t2_dwi",
          label: "T2 dark/DWI dark solid (fibroma-type)",
        },
        { value: "solid_enhancing", label: "Enhancing solid tissue" },
        { value: "paraovarian", label: "Paraovarian cyst / hydrosalpinx" },
      ],
    },

    // MRI WALL ENHANCEMENT
    {
      id: "mri_wall_enhancement",
      label: "Wall Enhancement",
      type: "radio",
      showIf: (vals) =>
        vals.modality === "mri" &&
        (vals.mri_finding === "unilocular_simple" ||
          vals.mri_finding === "unilocular_nonsimple"),
      opts: [
        { value: "none", label: "No wall enhancement" },
        { value: "smooth", label: "Smooth wall enhancement" },
      ],
    },

    // MRI SOLID TISSUE
    {
      id: "mri_solid_tissue",
      label: "Enhancing Solid Tissue",
      type: "radio",
      showIf: (vals) =>
        vals.modality === "mri" &&
        (vals.mri_finding === "unilocular_nonsimple" ||
          vals.mri_finding === "multilocular"),
      opts: [
        { value: "none", label: "None" },
        {
          value: "present",
          label:
            "Present (papillary projections, mural nodules, irregular wall)",
        },
      ],
    },

    // MRI LIPID SOLID TISSUE
    {
      id: "mri_lipid_solid",
      label: "Large Enhancing Solid Tissue in Dermoid",
      type: "radio",
      showIf: (vals) => vals.modality === "mri" && vals.mri_finding === "lipid",
      opts: [
        { value: "none", label: "None (small Rokitansky nodule OK)" },
        { value: "present", label: "Large-volume enhancing solid tissue" },
      ],
    },

    // MRI TIC TYPE
    {
      id: "mri_tic",
      label: "Time-Intensity Curve (TIC)",
      type: "radio",
      showIf: (vals) =>
        vals.modality === "mri" &&
        (vals.mri_solid_tissue === "present" ||
          vals.mri_finding === "solid_enhancing" ||
          vals.mri_finding === "dark_t2_dwi"),
      opts: [
        { value: "low", label: "Low-risk TIC (gradual, no plateau)" },
        {
          value: "intermediate",
          label: "Intermediate-risk TIC (slope ≤ myometrium, plateau)",
        },
        { value: "high", label: "High-risk TIC (slope > myometrium, plateau)" },
      ],
    },

    // ========== COMMON FIELD ==========
    // PERITONEAL FINDINGS
    {
      id: "peritoneal",
      clearOnChange: ["us_attribution"],
      label: "Peritoneal/Omental Findings",
      type: "radio",
      showIf: (vals) =>
        vals.study_complete === "yes" &&
        vals.modality &&
        ((vals.modality === "us" &&
          vals.us_finding &&
          (vals.us_finding !== "normal" || vals.peritoneal === "present")) ||
          (vals.modality === "mri" &&
            vals.mri_finding &&
            vals.mri_finding !== "normal")),
      opts: [
        { value: "none", label: "None" },
        { value: "present", label: "Ascites and/or peritoneal nodularity" },
      ],
    },
    {
      id: "us_attribution",
      label: "Attribution of Ascites or Peritoneal Nodules",
      subLabel:
        "Ascites extends beyond the cul-de-sac, above the fundus with anteversion or anteflexion, or anterior and superior to the uterus with retroversion or retroflexion. Check for other causes of each finding, including cirrhosis or third spacing for ascites.",
      type: "radio",
      showIf: (vals) =>
        diagnosticUS(vals) &&
        nonSimple(vals.us_finding) &&
        vals.peritoneal === "present",
      opts: [
        {
          value: "lesion",
          label:
            "At least one finding is attributable to this lesion after excluding other causes",
        },
        {
          value: "other",
          label: "All findings have confirmed separate causes",
        },
        { value: "uncertain", label: "Uncertain — reassessment needed" },
      ],
    },
  ],

  compute: (vals) => {
    const { modality = "", study_complete = "", peritoneal = "" } = vals;

    if (!modality) {
      return { Error: "Please select imaging modality (US or MRI)." };
    }

    // Category 0: Incomplete
    if (study_complete === "no") {
      const retained = modality === "us" ? describeIncompleteUS(vals) : [];
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 0 - Incomplete`,
        Management:
          modality === "us"
            ? "Additional imaging required for complete evaluation. Repeat US study or MRI for exam completion."
            : "Additional imaging required for complete evaluation",
        ...(retained.length > 0 && {
          "Retained Concerns": retained.join("; "),
          Reassessment:
            "Review these observations during completion. Keep any previously indicated specialist referral active pending reassessment.",
        }),
        ...(modality === "us" && {
          Source: "ACR O-RADS US v2022, Assessment Categories, p. 1; FAQ-221.",
        }),
        _severity: "info",
      };
    }

    if (modality === "us" && nonSimple(vals.us_finding)) {
      return assessNonSimpleUS(vals);
    }

    if (peritoneal === "present") {
      if (modality === "us" && vals.us_finding !== "simple_cyst") {
        return {
          "Critical Finding": "Ascites or peritoneal nodules remain recorded.",
          Reassessment:
            "Reconcile the peritoneal findings and primary US finding. Assess other causes before assigning a category.",
          Source: "ACR O-RADS US v2022, Assessment Categories, p. 1, note ††.",
          _severity: "danger",
        };
      }
      // The combined answer cannot establish attribution (ACR US v2022, ††).
      if (modality === "us" && vals.us_finding === "simple_cyst") {
        return {
          "Critical Finding":
            "Ascites or peritoneal nodules require assessment",
          Attribution:
            "Exclude other malignant and nonmalignant causes. In particular, consider other causes of ascites with an otherwise O-RADS US 1 or 2 finding.",
          Management:
            "If the findings are attributable to the adnexal lesion, classify as O-RADS US 5 (high risk, ≥50%) and refer to a gynecologic oncologist. If attribution is uncertain, reassess before assigning a category.",
          Source:
            "ACR O-RADS US v2022, Assessment Categories, p. 1, note †† (first reference).",
          _severity: "danger",
        };
      }

      // Preserve the existing MRI override.
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 5 - High Risk`,
        "Malignancy Risk": modality === "us" ? "≥50%" : "~90%",
        Management: "Referral to gynecologic oncologist",
        "Critical Finding":
          "Peritoneal disease (ascites/nodularity) indicates high malignancy risk",
        _severity: "danger",
      };
    }

    // ========== ULTRASOUND SCORING ==========
    if (modality === "us") {
      return computeORADSUS(vals);
    }

    // ========== MRI SCORING ==========
    if (modality === "mri") {
      return computeORADSMRI(vals);
    }

    return { Error: "Unable to compute O-RADS category." };
  },

  refs: [
    {
      t: "ACR O-RADS US v2022 Assessment Categories. US assessment and surveillance, page 1. Classic Benign Lesions, page 2.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf",
    },
    {
      t: "Andreotti RF, Timmerman D, Strachowski LM, et al. O-RADS US Risk Stratification and Management System. Radiology. 2020;294(1):168-185.",
      u: "https://pubmed.ncbi.nlm.nih.gov/31687921/",
    },
    {
      t: "Thomassin-Naggara I, Rockall A, Glanc P, et al. O-RADS MRI Risk Stratification System. Radiology. 2022;303(1):35-47.",
      u: "https://pubmed.ncbi.nlm.nih.gov/35040672/",
    },
    {
      t: "Strachowski LM, Jha P, Phillips CH, et al. O-RADS US v2022: An Update. Radiology. 2023;308(3):e230685.",
      u: "https://pubmed.ncbi.nlm.nih.gov/37698472/",
    },
    {
      t: "ACR O-RADS US v2022 Governing Concepts. Scope, measurement, equivocal descriptors and initial management.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Governing-Concepts.pdf",
    },
    {
      t: "ACR O-RADS US Lexicon Descriptors and Definitions. FAQs 209–216.",
      u: "https://radssupport.acr.org/support/solutions/articles/11000124644-lexicon-descriptors-and-definitions",
    },
    {
      t: "ACR O-RADS Ultrasound and MRI Resources.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-Rads",
    },
  ],
};

function computeORADSUS(vals) {
  const {
    us_menopausal = "",
    us_finding = "",
    us_size = "",
    peritoneal = "",
  } = vals;

  if (!us_finding) {
    return { Error: "Please select the primary US finding." };
  }

  // Category 1: Normal
  if (us_finding === "normal") {
    return {
      "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "0%",
      Management: "No follow-up needed",
      _severity: "success",
    };
  }

  // Simple cyst: ACR O-RADS US v2022 assessment categories, simple cyst rows.
  // The result depends on size and menopausal status, so both are required.
  if (us_finding === "simple_cyst") {
    const premenopausal = us_menopausal === "premenopausal";
    if (!premenopausal && us_menopausal !== "postmenopausal") {
      return { Error: "Please select menopausal status." };
    }
    const size = diameter(us_size);
    if (!size) {
      const invalidEdit = us_size && !/^-?\d+$/.test(String(us_size));
      return { Error: invalidEdit ? sizeCorrection : "Please enter the lesion size in cm." };
    }
    // Radulator requires an explicit negative answer for routine guidance.
    // This is a tool safeguard. The ACR chart requires clinical attribution.
    if (peritoneal !== "none") {
      return { Error: "Please select peritoneal/omental findings." };
    }
    // What the rows assume: a simple cyst of the ovary (a simple cyst separate
    // from the ovary is a paraovarian cyst, managed in the classic benign
    // lesions table), the initial exam (the chart's * footnote covers follow-up
    // exams), average risk and no acute symptoms (governing concept 9), and
    // the single largest diameter (governing concept 7).
    const guidance = {
      "Guidance Assumes":
        "Initial exam of a confirmed ovarian simple cyst in an average-risk patient with no acute symptoms; size is the single largest diameter",
      Source: simpleCystSource,
    };
    // Uni- or bilocular cyst, smooth, >=10 cm: O-RADS US 3
    if (size >= 10) {
      return {
        "O-RADS Category": "O-RADS US 3 - Low Risk",
        "Malignancy Risk": "1 to <10%",
        Management:
          "Gynecologist evaluation; if not surgically excised, consider follow-up US within 6 months",
        Lesion: `Large simple cyst ${size}cm`,
        ...guidance,
        _severity: "warning",
      };
    }
    // Premenopausal simple cyst <=3 cm is a follicle: O-RADS US 1
    if (premenopausal && size <= 3) {
      return {
        "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
        "Malignancy Risk": "N/A",
        Management: "No follow-up needed",
        Lesion: `Follicle ${size}cm (simple cyst ≤3cm, premenopausal)`,
        ...guidance,
        _severity: "success",
      };
    }
    // O-RADS US 2: no imaging follow-up up to 5 cm premenopausal or 3 cm
    // postmenopausal; above that, follow-up US in 12 months (below 10 cm).
    return {
      "O-RADS Category": "O-RADS US 2 - Almost Certainly Benign",
      "Malignancy Risk": "<1%",
      Management:
        size <= (premenopausal ? 5 : 3)
          ? "No follow-up needed"
          : "Follow-up US in 12 months is the default. Consider earlier imaging if clinical factors warrant it.",
      Lesion: `Simple cyst ${size}cm`,
      ...guidance,
      _severity: "success",
    };
  }

  return { Error: "Unable to classify US finding." };
}

function computeORADSMRI(vals) {
  const {
    mri_finding = "",
    mri_wall_enhancement = "",
    mri_solid_tissue = "",
    mri_lipid_solid = "",
    mri_tic = "",
  } = vals;

  if (!mri_finding) {
    return { Error: "Please select the primary MRI finding." };
  }

  // Category 1: Normal
  if (mri_finding === "normal") {
    return {
      "O-RADS Category": "O-RADS MRI 1 - Normal",
      PPV: "0%",
      Management: "No follow-up needed",
      _severity: "success",
    };
  }

  // Paraovarian/Hydrosalpinx
  if (mri_finding === "paraovarian") {
    return {
      "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
      PPV: "<0.5%",
      Management: "No follow-up needed",
      Lesion: "Paraovarian cyst/hydrosalpinx",
      _severity: "success",
    };
  }

  // Unilocular simple
  if (mri_finding === "unilocular_simple") {
    if (mri_wall_enhancement === "none") {
      return {
        "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
        PPV: "<0.5%",
        Management: "No follow-up needed",
        Lesion: "Unilocular simple cyst without wall enhancement",
        _severity: "success",
      };
    }
    return {
      "O-RADS Category": "O-RADS MRI 3 - Low Risk",
      PPV: "~5%",
      Management: "Follow-up imaging recommended",
      Lesion: "Unilocular cyst with smooth wall enhancement",
      _severity: "warning",
    };
  }

  // Unilocular non-simple
  if (mri_finding === "unilocular_nonsimple") {
    if (mri_solid_tissue === "none") {
      return {
        "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
        PPV: "<0.5%",
        Management:
          "No follow-up needed for endometrioma/hemorrhagic cyst appearance",
        Lesion: "Unilocular cyst with non-simple fluid, no solid tissue",
        _severity: "success",
      };
    }
    // Has solid tissue - use TIC
    return computeByTIC(mri_tic, "Unilocular with solid tissue");
  }

  // Multilocular
  if (mri_finding === "multilocular") {
    if (mri_solid_tissue === "none") {
      return {
        "O-RADS Category": "O-RADS MRI 3 - Low Risk",
        PPV: "~5%",
        Management: "Follow-up imaging recommended",
        Lesion: "Multilocular cyst without solid tissue",
        _severity: "warning",
      };
    }
    return computeByTIC(mri_tic, "Multilocular with solid tissue");
  }

  // Lipid-containing (dermoid)
  if (mri_finding === "lipid") {
    if (mri_lipid_solid === "none") {
      return {
        "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
        PPV: "<0.5%",
        Management: "No follow-up needed; manage symptomatically",
        Lesion: "Dermoid without significant solid tissue",
        _severity: "success",
      };
    }
    return {
      "O-RADS Category": "O-RADS MRI 4 - Intermediate Risk",
      PPV: "~50%",
      Management: "Gynecologist with gyn-oncology consultation",
      Lesion:
        "Dermoid with large enhancing solid tissue - malignant transformation?",
      _severity: "danger",
    };
  }

  // T2 dark/DWI dark (fibroma-type)
  if (mri_finding === "dark_t2_dwi") {
    return {
      "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
      PPV: "<0.5%",
      Management: "No follow-up needed; consistent with fibroma/Brenner",
      Lesion: "T2 dark/DWI dark solid tissue (fibrous)",
      _severity: "success",
    };
  }

  // Enhancing solid tissue
  if (mri_finding === "solid_enhancing") {
    return computeByTIC(mri_tic, "Enhancing solid tissue");
  }

  return { Error: "Unable to classify MRI finding." };
}

function computeByTIC(tic, lesionDesc) {
  if (!tic) {
    return {
      "O-RADS Category": "O-RADS MRI 4 or 5 - TIC Needed",
      Management: "TIC analysis required for definitive categorization",
      Lesion: lesionDesc,
      _severity: "danger",
    };
  }

  if (tic === "low") {
    return {
      "O-RADS Category": "O-RADS MRI 3 - Low Risk",
      PPV: "~5%",
      Management: "Follow-up imaging or clinical management",
      Lesion: `${lesionDesc}, low-risk TIC`,
      _severity: "warning",
    };
  }
  if (tic === "intermediate") {
    return {
      "O-RADS Category": "O-RADS MRI 4 - Intermediate Risk",
      PPV: "~50%",
      Management: "Gynecologist with gyn-oncology consultation",
      Lesion: `${lesionDesc}, intermediate-risk TIC`,
      _severity: "danger",
    };
  }
  return {
    "O-RADS Category": "O-RADS MRI 5 - High Risk",
    PPV: "~90%",
    Management: "Gynecologic oncologist referral",
    Lesion: `${lesionDesc}, high-risk TIC`,
    _severity: "danger",
  };
}
