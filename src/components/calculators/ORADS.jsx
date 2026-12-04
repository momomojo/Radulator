/**
 * O-RADS Calculator
 *
 * Ovarian-Adnexal Reporting and Data System for ultrasound and MRI.
 * Standardized risk stratification of adnexal lesions.
 *
 * Primary Sources:
 * - Andreotti RF, et al. Radiology. 2020 (O-RADS US)
 * - Sadowski EA, et al. Radiology. 2022 (O-RADS MRI)
 * - ACR O-RADS Resources
 */

const US_ALMOST_BENIGN = "O-RADS US 2 - Almost Certainly Benign";
const US_LOW_RISK = "O-RADS US 3 - Low Risk";
const US_INTERMEDIATE_RISK = "O-RADS US 4 - Intermediate Risk";
const US_HIGH_RISK = "O-RADS US 5 - High Risk";
const MRI_HIGH_RISK = "O-RADS MRI 5 - High Risk";
const MRI_CYSTIC_SOLID_TISSUE_FINDINGS = new Set(["unilocular_nonsimple", "multilocular"]);
const US_LOW_RISK_MANAGEMENT = "Gynecologist evaluation. If not surgically excised, consider follow-up ultrasound within 6 months.";
const US_HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const US_CYST_LOCULE_LABELS = {
  unilocular: "Unilocular",
  bilocular: "Bilocular",
  multilocular_3_plus: "Multilocular",
};
const US_MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const US_LESION_FIELDS = ["us_size", "us_solid_component", "us_inner_wall", "us_solid_contour", "us_color_score", "us_shadowing", "peritoneal"];

export const ORADS = {
  id: "orads",
  category: "Women's Imaging",
  name: "ACR O-RADS",
  desc: "Ovarian-Adnexal Reporting and Data System for US and MRI",
  guidelineVersion: "ACR O-RADS US / MRI",
  keywords: ["ovarian", "ovary", "adnexal", "ovarian mass", "cyst"],
  tags: ["Women's Imaging", "Radiology", "Oncology"],
  metaDesc:
    "Free O-RADS Calculator. ACR risk stratification for ovarian/adnexal lesions using ultrasound or MRI with malignancy risk and management recommendations.",

  info: {
    text: `O-RADS (Ovarian-Adnexal Reporting and Data System) is the ACR standardized system for risk-stratifying adnexal lesions.

ULTRASOUND (O-RADS US v2022):
• Category 0: Incomplete evaluation
• Category 1: Normal ovary or premenopausal physiologic finding
• Category 2: Almost certainly benign (<1% malignancy)
• Category 3: Low risk (1% to <10% malignancy)
• Category 4: Intermediate risk (10% to <50% malignancy)
• Category 5: High risk (≥50% malignancy)

MRI (O-RADS MRI):
• Category 0: Incomplete examination
• Category 1: Normal ovaries or premenopausal physiologic finding
• Category 2: Almost certainly benign (<0.5% PPV)
• Category 3: Low risk (~5% PPV)
• Category 4: Intermediate risk (~50% PPV)
• Category 5: High risk (~90% PPV)

Key concepts:
• US uses color score (1-4) for vascularity assessment
• MRI uses time-intensity curves (TIC) for solid tissue
• Solid tissue must be enhancing (not clot, fat, or debris)
• Qualifying peritoneal findings can indicate category 5`,
    link: {
      label: "View ACR O-RADS Resources",
      url: "https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/O-RADS",
    },
  },

  fields: [
    // MODALITY SELECTION
    {
      id: "modality",
      label: "Imaging Modality",
      type: "radio",
      clearOnChange: ["us_finding", "mri_finding", ...US_LESION_FIELDS],
      opts: [
        { value: "us", label: "Ultrasound (O-RADS US)" },
        { value: "mri", label: "MRI (O-RADS MRI)" },
      ],
    },

    // STUDY COMPLETE
    {
      id: "study_complete",
      label: "Study Complete/Diagnostic",
      type: "radio",
      clearOnChange: ["peritoneal"],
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
      type: "radio",
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes",
      opts: [
        { value: "premenopausal", label: "Premenopausal" },
        { value: "postmenopausal", label: "Postmenopausal" },
      ],
    },

    // US FINDING TYPE
    {
      id: "us_finding",
      label: "Primary US Finding",
      type: "radio",
      clearOnChange: US_LESION_FIELDS,
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes",
      opts: [
        {
          value: "normal",
          label: "Normal ovary, or premenopausal follicle ≤3 cm or corpus luteum (typically ≤3 cm)",
        },
        {
          value: "simple_cyst",
          label: "Simple ovarian cyst (unilocular, anechoic, smooth thin wall)",
        },
        {
          value: "classic_ovarian",
          label:
            "Typical benign ovarian lesion (dermoid, endometrioma, or hemorrhagic cyst before menopause or <5 years after menopause)",
        },
        {
          value: "classic_extraovarian",
          label:
            "Typical benign extraovarian lesion (simple paraovarian cyst, peritoneal inclusion cyst, or hydrosalpinx)",
        },
        { value: "unilocular", label: "Unilocular non-simple cyst (one locule)" },
        { value: "bilocular", label: "Bilocular cyst (2 locules)" },
        { value: "multilocular_3_plus", label: "Multilocular cyst (≥3 locules)" },
        { value: "solid", label: "Solid lesion (≥80% solid)" },
      ],
    },

    // US CYST SIZE
    {
      id: "us_size",
      label: "Lesion Size (cm)",
      type: "number",
      helpText: "Enter the largest lesion diameter.",
      showIf: (vals) =>
        vals.modality === "us" &&
        vals.study_complete === "yes" &&
        vals.us_finding &&
        vals.us_finding !== "normal",
    },

    // US CYST MORPHOLOGY
    {
      id: "us_solid_component",
      label: "Solid Component (≥3 mm)",
      helpText: "Exclude blood products and dermoid contents. A papillary projection is surrounded by fluid on three sides.",
      type: "radio",
      clearOnChange: ["us_inner_wall", "us_color_score", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding }) =>
        modality === "us" && study_complete === "yes" && Object.hasOwn(US_CYST_LOCULE_LABELS, us_finding),
      opts: [
        { value: "none", label: "None" },
        { value: "nonpapillary", label: "Solid component(s) without papillary projections", showIf: ({ us_finding }) => us_finding === "unilocular" },
        { value: "papillary_1_3", label: "1–3 papillary projections", showIf: ({ us_finding }) => us_finding === "unilocular" },
        { value: "papillary_4_plus", label: "≥4 papillary projections", showIf: ({ us_finding }) => us_finding === "unilocular" },
        { value: "solid", label: "Solid component(s), including any papillary projections", showIf: ({ us_finding }) => ["bilocular", "multilocular_3_plus"].includes(us_finding) },
      ],
    },
    {
      id: "us_inner_wall",
      label: "Inner Wall/Septation Morphology",
      type: "radio",
      clearOnChange: ["us_color_score", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding, us_solid_component }) =>
        modality === "us" && study_complete === "yes" &&
        Object.hasOwn(US_CYST_LOCULE_LABELS, us_finding) && us_solid_component === "none",
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular (<3 mm in height)" },
      ],
    },
    {
      id: "us_solid_contour",
      label: "Solid Lesion Outer Contour",
      type: "radio",
      clearOnChange: ["us_color_score", "us_shadowing", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding }) =>
        modality === "us" && study_complete === "yes" && us_finding === "solid",
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular" },
      ],
    },
    {
      id: "us_color_score",
      label: "Color Score (Doppler Vascularity)",
      type: "radio",
      clearOnChange: ["us_shadowing", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding, us_solid_component, us_inner_wall, us_solid_contour }) =>
        modality === "us" && study_complete === "yes" &&
        ((["bilocular", "multilocular_3_plus"].includes(us_finding) && us_solid_component && us_solid_component !== "none") ||
          (us_finding === "multilocular_3_plus" && us_solid_component === "none" && us_inner_wall === "smooth") ||
          (us_finding === "solid" && us_solid_contour === "smooth")),
      opts: [
        { value: "1", label: "CS 1 - No flow" },
        { value: "2", label: "CS 2 - Minimal flow" },
        { value: "3", label: "CS 3 - Moderate flow" },
        { value: "4", label: "CS 4 - Very strong flow" },
      ],
    },
    {
      id: "us_shadowing",
      label: "Acoustic Shadowing",
      helpText: "Only broad or diffuse shadowing qualifies. Exclude refractive artifact.",
      type: "radio",
      showIf: ({ modality, study_complete, us_finding, us_solid_contour, us_color_score }) =>
        modality === "us" && study_complete === "yes" && us_finding === "solid" &&
        us_solid_contour === "smooth" && ["2", "3"].includes(String(us_color_score)),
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
      clearOnChange: ["mri_solid_tissue", "mri_nonphysiologic_wall", "mri_nonsimple_fluid", "mri_lipid_solid", "mri_tic", "peritoneal"],
      showIf: (vals) =>
        vals.modality === "mri" && vals.study_complete === "yes",
      opts: [
        { value: "no_lesion", label: "Normal adnexa without a focal lesion" },
        { value: "physiologic", label: "Physiologic observation only: premenopausal follicle, hemorrhagic cyst, or corpus luteum ≤3 cm" },
        { value: "unilocular_simple", label: "Unilocular cyst with simple fluid and no enhancing solid tissue" },
        {
          value: "unilocular_nonsimple",
          label: "Unilocular cyst with non-simple fluid",
        },
        { value: "multilocular", label: "Multilocular cyst" },
        { value: "lipid", label: "Lipid-containing (dermoid)" },
        {
          value: "dark_t2_dwi",
          label: "Homogeneously dark on T2 and high-b-value DWI (fibrous solid tissue)",
        },
        { value: "solid_enhancing", label: "Enhancing solid tissue (excluding homogeneously dark T2/dark DWI tissue)" },
        { value: "paraovarian", label: "Paraovarian cyst / hydrosalpinx" },
      ],
    },

    // MRI SOLID TISSUE
    {
      id: "mri_solid_tissue",
      label: "Enhancing Solid Tissue",
      helpText: "Examples include an enhancing papillary projection, mural nodule, irregular septum or wall, or a larger solid portion.",
      type: "radio",
      clearOnChange: ["mri_tic", "mri_nonphysiologic_wall", "mri_nonsimple_fluid"],
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" &&
        MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(vals.mri_finding),
      opts: [
        { value: "none", label: "None" },
        {
          value: "dark_t2_dwi",
          label: "All enhancing solid tissue is homogeneously dark on both T2 and high-b-value DWI",
        },
        {
          value: "enhancing_non_dark",
          label: "Enhancing solid tissue with a portion that does not meet the dark T2/dark DWI criterion",
        },
      ],
    },

    {
      id: "mri_nonphysiologic_wall",
      label: "Wall enhancement of a nonphysiologic cyst without enhancing solid tissue",
      helpText: "First exclude a premenopausal follicle, hemorrhagic cyst, or corpus luteum measuring 3 cm or less.",
      type: "radio",
      clearOnChange: ["mri_nonsimple_fluid"],
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" &&
        (vals.mri_finding === "unilocular_simple" ||
          (vals.mri_finding === "unilocular_nonsimple" && vals.mri_solid_tissue === "none")),
      opts: [
        { value: "none", label: "Nonphysiologic cyst, no wall enhancement" },
        { value: "smooth", label: "Nonphysiologic cyst, smooth wall enhancement" },
        { value: "uncertain", label: "Possibly physiologic, or wall or solid tissue characterization uncertain" },
      ],
    },
    {
      id: "mri_nonsimple_fluid",
      label: "Fluid in the smooth-walled unilocular cyst",
      type: "radio",
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" &&
        vals.mri_finding === "unilocular_nonsimple" && vals.mri_solid_tissue === "none" &&
        vals.mri_nonphysiologic_wall === "smooth",
      opts: [
        { value: "endometriotic", label: "Endometriotic" },
        { value: "proteinaceous_hemorrhagic_mucinous", label: "Proteinaceous, hemorrhagic, or mucinous" },
        { value: "uncertain", label: "Indeterminate or other fluid" },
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
        vals.modality === "mri" && vals.study_complete === "yes" &&
        (vals.mri_finding === "solid_enhancing" ||
          (MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(vals.mri_finding) &&
            vals.mri_solid_tissue === "enhancing_non_dark")),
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
      label: "Peritoneal/Omental Findings",
      type: "radio",
      helpText: "For US, consider other malignant and nonmalignant causes of ascites or peritoneal nodules.",
      showIf: (vals) =>
        vals.study_complete === "yes" &&
        ((vals.modality === "us" && vals.us_finding && vals.us_finding !== "normal") ||
          (vals.modality === "mri" && vals.mri_finding && vals.mri_finding !== "normal")),
      opts: [
        { value: "none", label: "None" },
        {
          value: "present",
          label: "Ascites or peritoneal nodules with no other identified cause",
          showIf: ({ modality }) => modality === "us",
        },
        {
          value: "present",
          label: "Peritoneal, mesenteric, or omental nodules or irregular thickening, with or without ascites",
          showIf: ({ modality }) => modality === "mri",
        },
        { value: "uncertain", label: "Uncertain or another cause is possible" },
      ],
    },
  ],

  compute: (vals) => {
    const { modality = "", study_complete = "", peritoneal = "" } = vals;

    if (modality !== "us" && modality !== "mri") {
      return { Error: "Please select imaging modality (US or MRI)." };
    }

    // Category 0: Incomplete
    if (study_complete === "no") {
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 0 - Incomplete`,
        Management: "Additional imaging required for complete evaluation",
        _severity: "info",
      };
    }

    if (study_complete !== "yes") {
      return { Error: "Please select exam completeness." };
    }

    const findingId = `${modality}_finding`;
    const finding = vals[findingId];
    if (modality === "us" && finding === "multilocular") {
      return { Error: "Confirm the number of locules. Select bilocular (2) or multilocular (3 or more)." };
    }
    const { opts } = ORADS.fields.find(({ id }) => id === findingId);
    if (!opts.some(({ value }) => value === finding)) {
      return { Error: `Please select the primary ${modality.toUpperCase()} finding.` };
    }

    const isUS = modality === "us";
    if (!isUS && (finding === "no_lesion" || finding === "physiologic")) {
      if (peritoneal === "present") {
        return { Error: "Peritoneal disease is present without an identified nonphysiologic adnexal lesion. Evaluate the peritoneal abnormality and its origin. An adnexal risk score cannot be assigned." };
      }
      if (peritoneal !== "none") {
        return { Error: "Clarify the peritoneal findings before reporting a normal MRI assessment." };
      }
      return {
        "O-RADS Category": "O-RADS MRI 1 - Normal",
        "Adnexal finding": finding === "physiologic" ? "Physiologic observation" : "No focal lesion",
        PPV: "N/A",
        _severity: "success",
      };
    }
    if (!isUS && peritoneal === "present") {
      const confirmedCyst = ["none", "smooth"].includes(vals.mri_nonphysiologic_wall);
      const confirmedTissue = ["dark_t2_dwi", "enhancing_non_dark"].includes(vals.mri_solid_tissue);
      if ((finding === "unilocular_simple" && !confirmedCyst) ||
          (finding === "unilocular_nonsimple" && !confirmedTissue && !(vals.mri_solid_tissue === "none" && confirmedCyst))) {
        return { Error: "Peritoneal disease is present. Confirm a nonphysiologic adnexal lesion before assigning its MRI risk score." };
      }
      return mriHighRisk({ "Critical Finding": "Peritoneal disease with a nonphysiologic adnexal lesion meets the MRI 5 criterion." });
    }

    const baseline = isUS
      ? (finding === "simple_cyst" ? computeUSSimpleCyst(vals) : computeORADSUS(vals))
      : computeORADSMRI(vals);
    if (baseline.Error || finding === "normal" || peritoneal === "none") return baseline;

    const category = baseline["O-RADS Category"];
    if (peritoneal === "uncertain" && (category === US_HIGH_RISK || category === MRI_HIGH_RISK)) {
      return { ...baseline, "Peritoneal findings": "Uncertain. The lesion independently meets category 5 criteria." };
    }
    if (isUS && category === US_HIGH_RISK) {
      return { ...baseline, "Peritoneal findings": peritoneal === "present"
        ? "Present. The lesion independently meets US 5 criteria."
        : "Unconfirmed. The lesion independently meets US 5 criteria." };
    }
    // The ACR US algorithm limits peritoneal upgrades to baseline US 3 or 4.
    if (isUS && peritoneal === "present" && (category === US_LOW_RISK || category === US_INTERMEDIATE_RISK)) {
      return {
        ...baseline,
        "O-RADS Category": US_HIGH_RISK,
        "Malignancy Risk": "≥50%",
        Management: US_HIGH_RISK_MANAGEMENT,
        "Critical Finding": "Peritoneal disease with a qualifying adnexal lesion.",
        _severity: "danger",
      };
    }
    if (peritoneal === "uncertain" || isUS) {
      return { Error: "Clarify the peritoneal findings and consider other causes before assigning a category or follow-up." };
    }
    return baseline;
  },

  refs: [
    {
      t: "Andreotti RF, Timmerman D, Strachowski LM, et al. O-RADS US Risk Stratification and Management System. Radiology. 2020;294(1):168-185.",
      u: "https://pubmed.ncbi.nlm.nih.gov/31687921/",
    },
    {
      t: "Strachowski LM, Jha P, Phillips CH, et al. O-RADS US v2022: An Update. Radiology. 2023;308(3):e230685.",
      u: "https://pubmed.ncbi.nlm.nih.gov/37698472/",
    },
    {
      t: "Sadowski EA, Thomassin-Naggara I, Rockall A, et al. O-RADS MRI Risk Stratification System. Radiology. 2022;303(1):35-47.",
      u: "https://pubmed.ncbi.nlm.nih.gov/35040672/",
    },
    {
      t: "ACR O-RADS Ultrasound Resources.",
      u: "https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/O-RADS/Ultrasound",
    },
    {
      t: "ACR O-RADS MRI Resources.",
      u: "https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/O-RADS/MRI",
    },
  ],
};

function mriHighRisk(findings) {
  return {
    "O-RADS Category": MRI_HIGH_RISK,
    "Category PPV": "~90%",
    ...findings,
    _severity: "danger",
  };
}

function parseUSSize(value) {
  const rawSize = typeof value === "string" ? value.trim() : value;
  const validDecimal = typeof rawSize === "number" ||
    (typeof rawSize === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(rawSize));
  const size = validDecimal ? Number(rawSize) : NaN;
  return Number.isFinite(size) && size > 0 ? size : NaN;
}

function computeUSSimpleCyst({ us_size, us_menopausal }) {
  const size = parseUSSize(us_size);
  if (!Number.isFinite(size)) {
    return { Error: "Enter a positive lesion size in cm." };
  }
  const isPremenopausal = us_menopausal === "premenopausal";
  if (!isPremenopausal && us_menopausal !== "postmenopausal") {
    return { Error: "Please select menopausal status." };
  }

  const details = {
    Lesion: `Simple ovarian cyst ${size} cm`,
    Guideline: "ACR O-RADS US v2022",
    "Management context": US_MANAGEMENT_CONTEXT,
  };

  if (isPremenopausal && size <= 3) {
    return {
      "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "N/A",
      Management: "No routine imaging follow-up",
      ...details,
      Lesion: `Physiologic follicle ${size} cm`,
      _severity: "success",
    };
  }
  if (size < 10) {
    const needsFollowUp = size > (isPremenopausal ? 5 : 3);
    return {
      "O-RADS Category": US_ALMOST_BENIGN,
      "Malignancy Risk": "<1%",
      Management: needsFollowUp
        ? "Follow-up ultrasound in 12 months"
        : "No routine imaging follow-up",
      ...details,
      _severity: "success",
    };
  }
  return {
    "O-RADS Category": US_LOW_RISK,
    "Malignancy Risk": "1% to <10%",
    Management: US_LOW_RISK_MANAGEMENT,
    ...details,
    _severity: "warning",
  };
}

function computeORADSUS(vals) {
  const {
    us_finding = "",
    us_size = "",
    us_inner_wall = "",
    us_solid_component = "",
    us_solid_contour = "",
    us_color_score = "",
    us_shadowing = "",
  } = vals;

  const size = parseUSSize(us_size);
  const cs = ["1", "2", "3", "4"].includes(String(us_color_score)) ? Number(us_color_score) : null;

  // Category 1: Normal
  if (us_finding === "normal") {
    return {
      "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "N/A",
      Management: "No follow-up needed",
      _severity: "success",
    };
  }

  // ACR O-RADS US v2022, Classic Benign Lesions: the 10 cm boundary is ovarian only.
  if (us_finding === "classic_ovarian" || us_finding === "classic_extraovarian") {
    const ovarian = us_finding === "classic_ovarian";
    const hasSize = us_size != null && String(us_size).trim() !== "";
    if (!Number.isFinite(size) && (ovarian || hasSize)) {
      return { Error: "Enter a positive lesion size in cm." };
    }
    const lesion = ovarian ? "Typical benign ovarian lesion" : "Typical benign extraovarian lesion";
    const details = {
      Lesion: hasSize ? `${lesion} ${size} cm` : lesion,
      Guideline: "ACR O-RADS US v2022",
      "Management context": US_MANAGEMENT_CONTEXT,
    };
    if (ovarian && size >= 10) {
      return {
        "O-RADS Category": US_LOW_RISK,
        "Malignancy Risk": "1% to <10%",
        Management: US_LOW_RISK_MANAGEMENT,
        ...details,
        _severity: "warning",
      };
    }
    return {
      "O-RADS Category": US_ALMOST_BENIGN,
      "Malignancy Risk": "<1%",
      Management: ovarian
        ? "Use the ACR O-RADS US v2022 Classic Benign Lesions table for follow-up specific to lesion type, size, and menopausal status."
        : "No routine imaging follow-up. Gynecologist evaluation as clinically needed.",
      ...details,
      _severity: "success",
    };
  }

  // ACR O-RADS US v2022 assessment table, page 1. Only require descriptors that distinguish rows.
  if (Object.hasOwn(US_CYST_LOCULE_LABELS, us_finding)) {
    const locularity = US_CYST_LOCULE_LABELS[us_finding];
    const unilocular = us_finding === "unilocular";
    const multilocular = us_finding === "multilocular_3_plus";
    if (unilocular && us_solid_component === "papillary_4_plus") {
      return usMorphologyResult(US_HIGH_RISK, "Unilocular cyst with ≥4 papillary projections");
    }
    if (unilocular && ["nonpapillary", "papillary_1_3"].includes(us_solid_component)) {
      const lesion = us_solid_component === "nonpapillary"
        ? "Unilocular cyst with a nonpapillary solid component"
        : "Unilocular cyst with 1–3 papillary projections";
      return usMorphologyResult(US_INTERMEDIATE_RISK, lesion);
    }
    if (!unilocular && ["solid", "papillary_1_3", "papillary_4_plus"].includes(us_solid_component)) {
      if (!cs) return { Error: "Please select the Doppler color score." };
      return usMorphologyResult(cs >= 3 ? US_HIGH_RISK : US_INTERMEDIATE_RISK, `${locularity} cyst with a solid component, CS ${cs}`);
    }
    if (us_solid_component !== "none") {
      return { Error: "Please characterize the solid component, including any papillary projections." };
    }
    if (us_inner_wall === "irregular") {
      return usMorphologyResult(unilocular ? US_LOW_RISK : US_INTERMEDIATE_RISK,
        unilocular ? "Unilocular cyst with an irregular inner wall" : `${locularity} cyst with irregular wall or septation`);
    }
    if (us_inner_wall !== "smooth") return { Error: "Please select inner wall or septation morphology." };

    if (multilocular && cs === 4) {
      return usMorphologyResult(US_INTERMEDIATE_RISK, "Smooth multilocular cyst with very strong flow (CS 4)");
    }
    if (!Number.isFinite(size)) return { Error: "Enter a positive lesion size in cm." };
    if (multilocular) {
      if (size < 10 && !cs) return { Error: "Please select the Doppler color score." };
      return usMorphologyResult(size >= 10 ? US_INTERMEDIATE_RISK : US_LOW_RISK,
        `Smooth multilocular cyst, ${size} cm${cs ? `, CS ${cs}` : ""}`);
    }

    const lesion = unilocular ? `Smooth unilocular non-simple cyst, ${size} cm` : `Smooth bilocular cyst, ${size} cm`;
    if (size >= 10) return usMorphologyResult(US_LOW_RISK, lesion);
    let management = "Follow-up ultrasound in 6 months";
    if (size <= 3) {
      if (!["premenopausal", "postmenopausal"].includes(vals.us_menopausal)) {
        return { Error: "Please select menopausal status." };
      }
      management = vals.us_menopausal === "premenopausal"
        ? "No routine imaging follow-up" : "Follow-up ultrasound in 12 months";
    }
    return {
      "O-RADS Category": US_ALMOST_BENIGN,
      "Malignancy Risk": "<1%",
      Management: management,
      Lesion: lesion,
      Guideline: "ACR O-RADS US v2022",
      "Management context": US_MANAGEMENT_CONTEXT,
      _severity: "success",
    };
  }

  if (us_finding === "solid") {
    if (us_solid_contour === "irregular") return usMorphologyResult(US_HIGH_RISK, "Solid lesion with irregular contour");
    if (us_solid_contour !== "smooth") return { Error: "Please select the solid lesion outer contour." };
    if (!cs) return { Error: "Please select the Doppler color score." };
    const lesion = `Solid smooth lesion, CS ${cs}`;
    if (cs === 4) return usMorphologyResult(US_HIGH_RISK, lesion);
    if (cs === 1) return usMorphologyResult(US_LOW_RISK, lesion, true);
    if (!["yes", "no"].includes(us_shadowing)) return { Error: "Please select whether broad or diffuse acoustic shadowing is present." };
    return usMorphologyResult(us_shadowing === "yes" ? US_LOW_RISK : US_INTERMEDIATE_RISK,
      `${lesion}, ${us_shadowing === "yes" ? "with" : "without"} shadowing`, true);
  }

  return { Error: "Unable to classify US finding." };
}

function usMorphologyResult(category, lesion, solid = false) {
  const details = {
    "O-RADS Category": category,
    Lesion: lesion,
    Guideline: "ACR O-RADS US v2022",
    "Management context": US_MANAGEMENT_CONTEXT,
  };
  if (category === US_HIGH_RISK) {
    return { ...details, "Malignancy Risk": "≥50%", Management: US_HIGH_RISK_MANAGEMENT, _severity: "danger" };
  }
  if (category === US_INTERMEDIATE_RISK) {
    return { ...details, "Malignancy Risk": "10% to <50%", Management: "Gynecologist with gynecologic oncology consultation, or management by a gynecologic oncologist. Imaging options include specialist ultrasound, O-RADS MRI, or the oncologist’s protocol.", _severity: "danger" };
  }
  const management = solid ? `${US_LOW_RISK_MANAGEMENT} Specialist ultrasound or O-RADS MRI may also be considered for a solid lesion.` : US_LOW_RISK_MANAGEMENT;
  return { ...details, "Malignancy Risk": "1% to <10%", Management: management, _severity: "warning" };
}

function unilocularMRIWithoutSolid({ mri_finding, mri_nonphysiologic_wall, mri_nonsimple_fluid, peritoneal }) {
  if (!["none", "smooth"].includes(mri_nonphysiologic_wall)) {
    return { Error: "Confirm a nonphysiologic cyst without enhancing solid tissue and characterize wall enhancement. Select the physiologic observation if its criteria are met." };
  }
  const needsFluidType = mri_finding === "unilocular_nonsimple" && mri_nonphysiologic_wall === "smooth";
  if (needsFluidType && !["endometriotic", "proteinaceous_hemorrhagic_mucinous"].includes(mri_nonsimple_fluid)) {
    return { Error: "Characterize the non-simple fluid before assigning an MRI score to this smooth enhancing cyst." };
  }
  if (peritoneal !== "none") {
    return { Error: "Clarify the peritoneal findings before assigning an MRI score." };
  }
  const lowRisk = needsFluidType && mri_nonsimple_fluid === "proteinaceous_hemorrhagic_mucinous";
  return {
    "O-RADS Category": lowRisk ? "O-RADS MRI 3 - Low Risk" : "O-RADS MRI 2 - Almost Certainly Benign",
    PPV: lowRisk ? "~5%" : "<0.5%",
    Lesion: `Nonphysiologic unilocular cyst with ${mri_nonphysiologic_wall === "none" ? "no wall enhancement" : "smooth wall enhancement"} and no enhancing solid tissue`,
    _severity: lowRisk ? "warning" : "success",
  };
}

function computeORADSMRI(vals) {
  const {
    mri_finding = "",
    mri_solid_tissue = "",
    mri_lipid_solid = "",
    mri_tic = "",
  } = vals;

  if (!mri_finding) {
    return { Error: "Please select the primary MRI finding." };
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

  if (mri_finding === "unilocular_simple") {
    return unilocularMRIWithoutSolid(vals);
  }

  const cystic = MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(mri_finding);
  if (mri_finding === "dark_t2_dwi" || (cystic && mri_solid_tissue === "dark_t2_dwi")) {
    return {
      "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
      PPV: "<0.5%",
      Lesion: "All enhancing solid tissue is homogeneously dark on T2 and high-b-value DWI.",
      _severity: "success",
    };
  }
  if (cystic && !["none", "enhancing_non_dark"].includes(mri_solid_tissue)) {
    return { Error: "Characterize the enhancing solid tissue on T2 and high-b-value DWI, or select None." };
  }

  // Unilocular non-simple
  if (mri_finding === "unilocular_nonsimple") {
    if (mri_solid_tissue === "none") {
      return unilocularMRIWithoutSolid(vals);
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

  // Enhancing solid tissue
  if (mri_finding === "solid_enhancing") {
    return computeByTIC(mri_tic, "Enhancing solid tissue");
  }

  return { Error: "Unable to classify MRI finding." };
}

function computeByTIC(tic, lesionDesc) {
  if (!["low", "intermediate", "high"].includes(tic)) {
    return { Error: "Select the time-intensity curve for the enhancing solid tissue." };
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
  return mriHighRisk({ Lesion: `${lesionDesc}, high-risk TIC` });
}
