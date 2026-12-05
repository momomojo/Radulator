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
const MRI_ORDERED_COMPARISONS = ["below", "equal", "above"];
const MRI_HIGH_RISK = "O-RADS MRI 5 - High Risk";
const MRI_POSITIVE_PERITONEUM = "Peritoneal disease is present (peritoneal, mesenteric or omental nodules or irregular thickening).";
const MRI_FINDINGS_REQUIRING_TARGET = new Set(["unilocular_simple_no_solid", "unilocular_nonsimple_nonlipid", "paraovarian"]);
const MRI_CYSTIC_SOLID_TISSUE_FINDINGS = new Set(["unilocular_nonsimple_nonlipid", "multilocular_nonlipid"]);
const LEGACY_FINDING_PROMPTS = {
  us: {
    classic_ovarian: "Select the typical ovarian lesion subtype (hemorrhagic cyst, dermoid or endometrioma).",
    classic_extraovarian: "Select the specific extraovarian pattern and confirm its anatomy before assigning a category or follow-up.",
    simple_cyst: "Confirm the simple cyst is ovarian in origin or select the corresponding extraovarian finding.",
    solid: "Confirm the lesion is at least 80% solid or select its cystic morphology.",
    multilocular: "Confirm the number of locules. Select bilocular (2) or multilocular (3 or more).",
  },
  mri: {
    unilocular_simple: "Confirm the simple-fluid unilocular cyst has no enhancing solid tissue or select the appropriate enhancing-tissue finding.",
    lipid: "Confirm macroscopic lipid before selecting the lipid-containing lesion pathway.",
  },
};
const MRI_EXTRAOVARIAN_PATTERNS = [
  { value: "paraovarian_thin_smooth", label: "Paraovarian cyst, any fluid, thin smooth wall with or without enhancement", score: 2 },
  { value: "tubal_simple_thin", label: "Dilated tube, simple fluid, enhancement of the thin smooth wall or endosalpingeal folds", score: 2 },
  { value: "tubal_nonsimple_thin", label: "Dilated tube, non-simple fluid, thin wall or folds", score: 3 },
  { value: "tubal_simple_thick", label: "Dilated tube, simple fluid, thick smooth wall or folds", score: 3 },
];
const US_LOW_RISK_MANAGEMENT = "Gynecologist evaluation. If not surgically excised, consider follow-up ultrasound within 6 months.";
const US_HIGH_RISK_MANAGEMENT = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const US_CLARIFY_PERITONEAL_CAUSE = "Clarify the peritoneal findings and consider other causes before assigning a category or follow-up.";
const US_CYST_LOCULE_LABELS = {
  unilocular: "Unilocular",
  bilocular: "Bilocular",
  multilocular_3_plus: "Multilocular",
};
const US_POSITIVE_CYST_COMPONENTS = ["nonpapillary", "papillary_1_3", "papillary_4_plus", "solid"];
const US_EXCLUDES_IRREGULAR_WALL = new Set(["normal_ovary", "physiologic_follicle", "simple_ovarian_cyst", "simple_paraovarian", "typical_endometrioma"]);
const US_MANAGEMENT_CONTEXT = "Initial management guidance is for average-risk patients without acute symptoms.";
const US_LESION_FIELDS = ["us_size", "us_postmenopause_timing", "us_solid_component", "us_inner_wall", "us_solid_contour", "us_color_score", "us_flow_location", "us_shadowing", "peritoneal"];
const US_PHYSIOLOGIC = ["physiologic_follicle", "physiologic_corpus_luteum"];
const US_LEGACY_NORMAL = ["normal", "normal_or_premenopausal_physiologic"];
const US_CLASSIC_OVARIAN = {
  typical_hemorrhagic_cyst: "Typical hemorrhagic cyst",
  typical_dermoid: "Typical dermoid cyst",
  typical_endometrioma: "Typical endometrioma",
};
const US_EXTRAOVARIAN_PATTERNS = [
  { value: "simple_paraovarian", label: "Simple paraovarian cyst separate from the ovary (unilocular, anechoic and smooth)" },
  { value: "peritoneal_inclusion", label: "Peritoneal inclusion cyst conforming to adjacent pelvic organs, with the ovary at its margin or suspended within it" },
  { value: "hydrosalpinx", label: "Hydrosalpinx with an anechoic, fluid-filled tubular shape, with or without incomplete septa or endosalpingeal folds" },
];
const US_EXTRAOVARIAN_FINDINGS = US_EXTRAOVARIAN_PATTERNS.map(({ value }) => value);
const US_FLOW_LOCATION_FINDINGS = new Set([...US_PHYSIOLOGIC, "simple_ovarian_cyst", ...Object.keys(US_CLASSIC_OVARIAN), "classic_ovarian", ...US_EXTRAOVARIAN_FINDINGS]);
const US_POSITIVE_FLOW_LOCATIONS = ["wall_peripheral", "circumferential_peripheral", "septa", "internal", "uncertain"];
const US_FINDINGS_WITHOUT_SOLID_TISSUE = new Set([
  "normal_ovary", ...US_PHYSIOLOGIC, "simple_ovarian_cyst",
  ...Object.keys(US_CLASSIC_OVARIAN), "classic_ovarian", ...US_EXTRAOVARIAN_FINDINGS,
]);
const MRI_TIC_FIELDS = ["mri_tic", "mri_myometrial_reference", "mri_tic_slope", "mri_nondce_reference", "mri_nondce_comparison"];
const MRI_ACQUISITION_FIELDS = ["mri_dce_interval_s", "mri_nondce_delay_s", ...MRI_TIC_FIELDS];
const MRI_EXAM_FIELDS = ["mri_population", "mri_protocol", "mri_prior_us", ...MRI_ACQUISITION_FIELDS];
const MRI_WALL_FIELDS = ["mri_nonphysiologic_wall", "mri_wall_enhancement"];
const MRI_LESION_FIELDS = ["mri_solid_tissue", ...MRI_WALL_FIELDS, "mri_nonsimple_fluid", "mri_multilocular_pattern", "mri_lipid_solid", "mri_extraovarian_pattern", ...MRI_TIC_FIELDS, "peritoneal"];
const MRI_CATEGORY_PPVS = {
  "O-RADS MRI 2 - Almost Certainly Benign": "<0.5%",
  "O-RADS MRI 3 - Low Risk": "~5%",
  "O-RADS MRI 4 - Intermediate Risk": "~50%",
  [MRI_HIGH_RISK]: "~90%",
};

function hasMRITarget(vals) {
  return !MRI_FINDINGS_REQUIRING_TARGET.has(vals.mri_finding) || vals.mri_target === "confirmed";
}

function usesMRITIC(vals) {
  return vals.modality === "mri" && vals.study_complete === "yes" && hasMRITarget(vals) &&
    (vals.mri_finding === "nonlipid_solid_enhancing" ||
      (MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(vals.mri_finding) && vals.mri_solid_tissue === "enhancing_non_dark"));
}

function hasAdequateDCEInterval(vals) {
  return parsePositiveDecimal(vals.mri_dce_interval_s) <= 15;
}

function usesDCE(vals) {
  return vals.mri_protocol === "acr_dce" || vals.mri_protocol === "dce_other";
}

function hasTimedNonDCEPhase(vals) {
  const delay = parsePositiveDecimal(vals.mri_nondce_delay_s);
  return delay >= 30 && delay <= 40;
}

function hasMixedAcquisitions(vals) {
  if (usesDCE(vals) && vals.mri_nondce_reference === "adequate_on_timed_phase") return true;
  const otherMethodFields = vals.mri_protocol === "acr_non_dce"
    ? [vals.mri_dce_interval_s, vals.mri_tic, vals.mri_tic_slope]
    : [vals.mri_nondce_delay_s, vals.mri_nondce_comparison];
  return otherMethodFields.some((value) => value != null && value !== "");
}

function canCharacterizeMRICurve(vals) {
  return usesMRITIC(vals) && usesDCE(vals) && hasAdequateDCEInterval(vals);
}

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
• Category 2: Almost certainly benign
• Category 3: Low risk
• Category 4: Intermediate risk
• Category 5: High risk

Key concepts:
• US uses color score (1-4) for vascularity assessment
• MRI risk percentages are category-level positive predictive values
• Eligible enhancing solid tissue can be assessed with a DCE curve or a separately acquired non-DCE phase at 30–40 seconds.
• On MRI, solid tissue must be enhancing (not clot, fat, or debris)
• Qualifying peritoneal findings can indicate category 5`,
    link: {
      label: "View ACR O-RADS Resources",
      url: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-RADS",
    },
  },

  fields: [
    // MODALITY SELECTION
    {
      id: "modality",
      label: "Imaging Modality",
      type: "radio",
      clearOnChange: () => ORADS.fields.map(({ id }) => id).filter((id) => id !== "modality"),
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
      clearOnChange: ({ modality, peritoneal }) => [
        "mri_target", ...MRI_EXAM_FIELDS,
        ...(modality === "us" || peritoneal === "mri_nodules_or_thickening" ? [] : ["peritoneal"]),
      ],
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
      clearOnChange: ({ us_finding, us_menopausal }, next) => {
        const confirmsFirstSelection = !us_menopausal && next === "premenopausal" && US_PHYSIOLOGIC.includes(us_finding);
        if (!confirmsFirstSelection && [...US_PHYSIOLOGIC, ...US_LEGACY_NORMAL, "classic_ovarian"].includes(us_finding)) {
          return ["us_finding", ...US_LESION_FIELDS];
        }
        return ["us_postmenopause_timing"];
      },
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
      helpText: "Choose the typical benign ovarian or extraovarian option when its classic features are present. Use the other cystic and solid lesion options for nonclassic lesions. For a solid lesion, at least 80% of the lesion is solid. Exclude blood products and dermoid contents from the solid portion.",
      type: "radio",
      clearOnChange: US_LESION_FIELDS,
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes",
      opts: [
        { value: "normal_ovary", label: "Visualized normal ovary, no focal lesion" },
        { value: "physiologic_follicle", label: "Physiologic follicle (simple unilocular, anechoic, smooth cyst ≤3 cm in premenopause)" },
        { value: "physiologic_corpus_luteum", label: "Physiologic ovarian corpus luteum (thick walls with a smooth or crenulated inner margin, or apposed thick walls without visible central fluid), with circumferential peripheral flow and no internal flow, typically ≤3 cm in premenopause" },
        {
          value: "simple_ovarian_cyst",
          label: "Simple ovarian cyst (unilocular, anechoic, smooth thin wall)",
        },
        { value: "typical_hemorrhagic_cyst", label: "Typical hemorrhagic cyst (unilocular, no internal flow, fine intersecting fibrin strands or an avascular retractile clot with straight, concave or angular margins)" },
        { value: "typical_dermoid", label: "Typical ovarian dermoid (≤3 locules, no internal flow, with shadowing hyperechoic material, hyperechoic lines and dots, or floating echogenic spheres)" },
        { value: "typical_endometrioma", label: "Typical ovarian endometrioma (≤3 locules, homogeneous ground-glass echoes, no internal flow, all inner walls and septations smooth)" },
        ...US_EXTRAOVARIAN_PATTERNS,
        { value: "extraovarian_other", label: "Other or uncertain extraovarian morphology" },
        { value: "unilocular", label: "Unilocular non-simple cyst (one locule)" },
        { value: "bilocular", label: "Bilocular cyst (2 locules)" },
        { value: "multilocular_3_plus", label: "Multilocular cyst (≥3 locules)" },
        { value: "solid_80_percent", label: "Solid lesion (≥80% solid)" },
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
        vals.us_finding !== "normal_ovary" && !US_LEGACY_NORMAL.includes(vals.us_finding),
    },
    {
      id: "us_postmenopause_timing",
      label: "Time since menopause for the hemorrhagic cyst pattern",
      helpText: "Postmenopause begins after 1 year of amenorrhea. If timing is uncertain or the uterus is surgically absent, ACR uses age >50 and <55 years for early postmenopause and age ≥55 years for late postmenopause.",
      type: "radio",
      showIf: ({ modality, study_complete, us_finding, us_menopausal }) =>
        modality === "us" && study_complete === "yes" && us_finding === "typical_hemorrhagic_cyst" && us_menopausal === "postmenopausal",
      opts: [
        { value: "early_lt5", label: "Early postmenopause (<5 years)" },
        { value: "late_ge5", label: "Late postmenopause (≥5 years)" },
        { value: "unknown", label: "Timing cannot be established" },
      ],
    },

    // US CYST MORPHOLOGY
    {
      id: "us_solid_component",
      label: "Solid Component (≥3 mm)",
      helpText: "Exclude blood products and dermoid contents. A papillary projection is surrounded by fluid on three sides.",
      type: "radio",
      clearOnChange: ["us_inner_wall", "us_color_score", "us_flow_location", "peritoneal"],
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
      helpText: "Assess all inner walls and every septum. A typical endometrioma requires smooth inner walls and smooth septations. For atypical morphology select the actual locule count and characterize any solid component under Primary US Finding.",
      type: "radio",
      clearOnChange: ({ us_finding }) => us_finding === "typical_endometrioma" ? ["peritoneal"] : ["us_color_score", "us_flow_location", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding, us_solid_component, us_inner_wall }) =>
        modality === "us" && study_complete === "yes" &&
        (us_finding === "typical_endometrioma" || (US_FINDINGS_WITHOUT_SOLID_TISSUE.has(us_finding) && unresolvedUSWall(us_inner_wall)) ||
          (Object.hasOwn(US_CYST_LOCULE_LABELS, us_finding) && us_solid_component === "none")),
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular (<3 mm in height)" },
        { value: "other", label: "Other, uncertain or a protrusion ≥3 mm" },
      ],
    },
    {
      id: "us_solid_contour",
      label: "Solid Lesion Outer Contour",
      type: "radio",
      clearOnChange: ["us_color_score", "us_flow_location", "us_shadowing", "peritoneal"],
      showIf: ({ modality, study_complete, us_finding }) =>
        modality === "us" && study_complete === "yes" && us_finding === "solid_80_percent",
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular" },
      ],
    },
    {
      id: "us_color_score",
      label: "Color Score (Doppler Vascularity)",
      helpText: "Score flow within the lesion, including its wall or septa. Exclude flow in surrounding ovarian tissue. For a typical benign cyst, a recorded positive color score also needs its flow location.",
      type: "radio",
      clearOnChange: ["us_flow_location", "us_shadowing", "peritoneal"],
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes" &&
        (US_FLOW_LOCATION_FINDINGS.has(vals.us_finding) || usUsesColorScore(vals) || (vals.us_color_score && vals.us_flow_location) ||
          ((vals.us_finding === "normal_ovary" || US_LEGACY_NORMAL.includes(vals.us_finding)) && (vals.us_color_score || vals.us_flow_location))),
      opts: [
        { value: "1", label: "CS 1 - No flow" },
        { value: "2", label: "CS 2 - Minimal flow" },
        { value: "3", label: "CS 3 - Moderate flow" },
        { value: "4", label: "CS 4 - Very strong flow" },
      ],
    },
    {
      id: "us_flow_location",
      label: "Location of Doppler flow",
      helpText: "For a dermoid or endometrioma, flow can be confined to the wall or intervening septa. A typical hemorrhagic cyst has no flow in the clot or fibrin strands. A typical corpus luteum requires circumferential peripheral flow on color or power Doppler without internal flow, including when apposed walls make it appear solid.",
      type: "radio",
      clearOnChange: ["peritoneal"],
      showIf: ({ modality, study_complete, us_finding, us_flow_location }) =>
        modality === "us" && study_complete === "yes" && (US_FLOW_LOCATION_FINDINGS.has(us_finding) || Boolean(us_flow_location)),
      opts: [
        { value: "none", label: "No flow in the lesion (flow in surrounding ovarian tissue alone is excluded)" },
        { value: "wall_peripheral", label: "Flow confined to the lesion wall or periphery, focal or with an unconfirmed circumferential pattern" },
        { value: "circumferential_peripheral", label: "Confirmed circumferential peripheral flow on color or power Doppler, with no internal flow" },
        { value: "septa", label: "Flow confined to intervening septa, with or without wall flow" },
        { value: "internal", label: "Flow in the contents or internal tissue beyond the wall or septa" },
        { value: "uncertain", label: "Flow is present, but its location is uncertain" },
      ],
    },
    {
      id: "us_shadowing",
      label: "Acoustic Shadowing",
      helpText: "Only broad or diffuse shadowing qualifies. Exclude refractive artifact.",
      type: "radio",
      showIf: ({ modality, study_complete, us_finding, us_solid_contour, us_color_score }) =>
        modality === "us" && study_complete === "yes" && us_finding === "solid_80_percent" &&
        us_solid_contour === "smooth" && ["2", "3"].includes(String(us_color_score)),
      opts: [
        { value: "broad_diffuse", label: "Broad or diffuse acoustic shadowing" },
        { value: "no", label: "No broad or diffuse acoustic shadowing (includes refractive artifact)" },
      ],
    },

    // ========== MRI FIELDS ==========
    {
      id: "mri_population",
      label: "Clinical eligibility for O-RADS MRI",
      type: "radio",
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes",
      opts: [
        { value: "average_nonacute", label: "Average risk for ovarian cancer and no acute symptoms" },
        { value: "acute", label: "Acute symptoms are present" },
        { value: "increased_risk", label: "Increased risk for ovarian cancer" },
        { value: "unknown", label: "Risk or acute symptom status is unknown" },
      ],
    },
    {
      id: "mri_protocol",
      label: "MRI acquisition protocol",
      helpText: "Confirm lesion coverage, image quality, T2, T1 fat characterization, diffusion and contrast acquisitions against item 6 of the ACR MRI Governing Concepts.",
      type: "radio",
      clearOnChange: MRI_ACQUISITION_FIELDS,
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes",
      opts: [
        { value: "acr_dce", label: "DCE with the ACR minimum sequences and acquisition parameters confirmed; enter the temporal resolution" },
        { value: "dce_other", label: "DCE acquired, but other minimum technical requirements are unmet or unverified" },
        { value: "acr_non_dce", label: "Separate non-DCE matched pre- and postcontrast fat-suppressed 3D T1 acquisitions; enter the postcontrast phase time" },
        { value: "unknown", label: "Other protocol or acquisition method unknown" },
      ],
    },
    // MRI FINDING TYPE
    {
      id: "mri_finding",
      label: "Primary MRI Finding",
      helpText: "O-RADS MRI assesses adnexal findings in average-risk patients without acute symptoms. Choose the lipid-containing pathway for macroscopic fat. Nonenhancing clot or debris is cyst content. Assess the underlying cyst when there is no enhancing solid tissue.",
      type: "radio",
      clearOnChange: ["mri_target", "mri_prior_us", ...MRI_LESION_FIELDS],
      showIf: (vals) =>
        vals.modality === "mri" && vals.study_complete === "yes",
      opts: [
        { value: "no_lesion", label: "Normal adnexa without a focal lesion" },
        { value: "physiologic", label: "Physiologic observation only: premenopausal follicle, hemorrhagic cyst, or corpus luteum ≤3 cm" },
        { value: "unilocular_simple_no_solid", label: "Unilocular cyst with simple fluid and no enhancing solid tissue" },
        {
          value: "unilocular_nonsimple_nonlipid",
          label: "Unilocular cyst with non-simple fluid and no macroscopic lipid",
        },
        { value: "multilocular_nonlipid", label: "Multilocular adnexal cyst without macroscopic lipid" },
        { value: "macroscopic_lipid", label: "Adnexal lesion containing macroscopic lipid (e.g., dermoid)" },
        {
          value: "nonlipid_enhancing_dark_t2_dwi",
          label: "Adnexal lesion without macroscopic lipid: enhancing solid tissue (papillary projection, mural nodule, irregular wall or septum, or larger solid portion), all homogeneously dark on both T2 and high-b-value DWI",
        },
        { value: "nonlipid_solid_enhancing", label: "Adnexal lesion with enhancing solid tissue and no macroscopic lipid, with a portion that is not homogeneously dark on both T2 and high-b-value DWI" },
        { value: "paraovarian", label: "Paraovarian cyst or dilated fallopian tube" },
      ],
    },
    {
      id: "mri_prior_us",
      label: "Does this lesion match the population studied for the category PPV?",
      helpText: "The validation cohort comprised women older than 18 referred for MRI to characterize a sonographically indeterminate adnexal mass. Pregnancy and contraindications to MRI were excluded. This answer affects the numeric estimate only.",
      type: "radio",
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" && vals.mri_finding &&
        !["no_lesion", "physiologic", "normal"].includes(vals.mri_finding),
      opts: [
        { value: "indeterminate", label: "This same mass was indeterminate on preceding ultrasound and prompted MRI referral (age over 18, not pregnant, no MRI contraindication)" },
        { value: "first_mri", label: "First detected on MRI or no preceding ultrasound of this mass" },
        { value: "characterized", label: "Prior ultrasound did not classify this mass as indeterminate" },
        { value: "outside_cohort", label: "Outside the studied population (age 18 or younger, pregnancy, or MRI contraindication)" },
        { value: "unknown", label: "Prior ultrasound findings or cohort eligibility unknown" },
      ],
    },
    {
      id: "mri_target",
      label: "Is a nonphysiologic adnexal lesion confirmed?",
      helpText: "A premenopausal follicle, hemorrhagic cyst, or corpus luteum ≤3 cm is a physiologic observation.",
      type: "radio",
      clearOnChange: MRI_LESION_FIELDS,
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" &&
        MRI_FINDINGS_REQUIRING_TARGET.has(vals.mri_finding),
      opts: [
        { value: "confirmed", label: "Confirmed nonphysiologic adnexal lesion in a nonacute presentation" },
        { value: "uncertain", label: "Uncertain whether a nonphysiologic adnexal lesion is present" },
        { value: "acute", label: "Dilated tube with acute symptoms", showIf: ({ mri_finding }) => mri_finding === "paraovarian" },
      ],
    },

    // MRI SOLID TISSUE
    {
      id: "mri_solid_tissue",
      label: "Enhancing Solid Tissue",
      helpText: "Solid tissue enhances and has the morphology of a papillary projection, mural nodule, irregular septum or wall, or a larger solid portion. Nonenhancing clot or debris is cyst content. Select None if there is no enhancing solid tissue.",
      type: "radio",
      clearOnChange: [...MRI_TIC_FIELDS, ...MRI_WALL_FIELDS, "mri_nonsimple_fluid", "mri_multilocular_pattern"],
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" &&
        MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(vals.mri_finding) && hasMRITarget(vals),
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
      label: "Wall enhancement of the cyst without enhancing solid tissue",
      type: "radio",
      clearOnChange: ["mri_wall_enhancement", "mri_nonsimple_fluid"],
      showIf: (vals) => canAnswerMRICystQuestion("mri_nonphysiologic_wall", vals),
      opts: [
        { value: "none", label: "No wall enhancement" },
        { value: "smooth", label: "Smooth wall enhancement" },
        { value: "uncertain", label: "Wall enhancement indeterminate or other morphology" },
      ],
    },
    {
      id: "mri_nonsimple_fluid",
      label: "Fluid in the smooth-walled unilocular cyst",
      type: "radio",
      showIf: (vals) => canAnswerMRICystQuestion("mri_nonsimple_fluid", vals),
      opts: [
        { value: "endometriotic", label: "Endometriotic" },
        { value: "proteinaceous_hemorrhagic_mucinous", label: "Proteinaceous, hemorrhagic, or mucinous" },
        { value: "uncertain", label: "Indeterminate or other fluid" },
      ],
    },

    {
      id: "mri_multilocular_pattern",
      label: "Wall and septa of the multilocular cyst",
      helpText: "Confirm true septa. Adjacent endometriomas can mimic a multilocular cyst.",
      type: "radio",
      showIf: (vals) => canAnswerMRICystQuestion("mri_multilocular_pattern", vals),
      opts: [
        { value: "nonlipid_smooth_enhancing", label: "Both wall and septa are smooth and enhance; no lipid" },
        { value: "other", label: "Other morphology or uncertain enhancement" },
      ],
    },
    {
      id: "mri_lipid_solid",
      label: "Enhancing solid tissue in the lipid-containing lesion",
      type: "radio",
      showIf: (vals) => canAnswerMRICystQuestion("mri_lipid_solid", vals),
      opts: [
        { value: "none_or_minimal_rokitansky", label: "None, or only minimal enhancement of a Rokitansky nodule" },
        { value: "present", label: "Large-volume enhancing solid tissue" },
        { value: "other", label: "Other or indeterminate enhancing tissue" },
      ],
    },
    {
      id: "mri_extraovarian_pattern",
      label: "Paraovarian or tubal lesion morphology",
      helpText: "The four fluid and wall patterns require absence of enhancing solid tissue.",
      type: "radio",
      showIf: (vals) => canAnswerMRICystQuestion("mri_extraovarian_pattern", vals),
      opts: [
        ...MRI_EXTRAOVARIAN_PATTERNS,
        { value: "other", label: "Enhancing solid tissue (e.g., a mural nodule), other morphology (e.g., a thick irregular wall), or indeterminate features" },
      ],
    },

    {
      id: "mri_dce_interval_s",
      label: "DCE acquisition interval (seconds)",
      helpText: "Enter the time between successive dynamic contrast-enhanced acquisitions. TIC scoring permits 15 seconds or less. Numeric category PPVs use the stricter interval below 15 seconds in the ACR Governing Concepts technical table.",
      type: "number",
      step: "any",
      clearOnChange: ["mri_tic", "mri_myometrial_reference", "mri_tic_slope"],
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" && usesDCE(vals),
    },
    {
      id: "mri_nondce_delay_s",
      label: "Non-DCE phase time after the end of contrast injection (seconds)",
      type: "number",
      step: "any",
      clearOnChange: ["mri_nondce_reference", "mri_nondce_comparison"],
      showIf: (vals) => vals.modality === "mri" && vals.study_complete === "yes" && vals.mri_protocol === "acr_non_dce",
    },
    {
      id: "mri_nondce_reference",
      label: "Is the outer myometrium an adequate reference on this timed non-DCE phase?",
      helpText: "Confirm the reference on this acquisition. Resolve any earlier unavailable reference by checking whether it concerned a different acquisition or needs correction.",
      type: "radio",
      clearOnChange: ["mri_nondce_comparison"],
      showIf: (vals) => usesMRITIC(vals) && vals.mri_protocol === "acr_non_dce" && hasTimedNonDCEPhase(vals),
      opts: [
        { value: "adequate_on_timed_phase", label: "Adequate outer myometrium confirmed on this timed non-DCE phase" },
        { value: "inadequate_or_uncertain", label: "Timed-phase reference inadequate, absent or uncertain" },
      ],
    },
    {
      id: "mri_nondce_comparison",
      label: "Enhancing solid tissue compared with outer myometrium on the timed non-DCE phase",
      type: "radio",
      showIf: (vals) => usesMRITIC(vals) && vals.mri_protocol === "acr_non_dce" && hasTimedNonDCEPhase(vals) &&
        vals.mri_nondce_reference === "adequate_on_timed_phase",
      opts: [
        { value: "below", label: "Less enhancement than the adequate outer myometrium reference" },
        { value: "equal", label: "Equal enhancement to the adequate outer myometrium reference" },
        { value: "above", label: "Greater enhancement than the adequate outer myometrium reference" },
        { value: "indeterminate", label: "Comparison indeterminate or outer myometrium reference unavailable" },
      ],
    },
    {
      id: "mri_tic",
      label: "Enhancement pattern on the time-intensity curve (TIC)",
      helpText: "A low-risk curve rises gradually without a shoulder or plateau, slower than the outer myometrium when a reference is available. A steady rise without a shoulder or plateau can identify low risk after hysterectomy.",
      type: "radio",
      clearOnChange: ["mri_tic_slope"],
      showIf: canCharacterizeMRICurve,
      opts: [
        { value: "gradual_no_shoulder", label: "Gradual, steady rise without a shoulder or plateau" },
        { value: "shoulder_plateau", label: "Initial rise with a shoulder followed by a plateau" },
        { value: "unavailable", label: "Curve unavailable or indeterminate" },
      ],
    },
    {
      id: "mri_myometrial_reference",
      label: "Is an adequate outer myometrium reference available for DCE curve analysis?",
      helpText: "Compare the initial slope with the outer myometrium when available. After hysterectomy, a gradual steady rise without a shoulder or plateau can identify low risk. A shoulder and plateau cannot distinguish intermediate from high risk without a reference.",
      type: "radio",
      clearOnChange: ["mri_tic_slope"],
      showIf: canCharacterizeMRICurve,
      opts: [
        { value: "available", label: "Adequate outer myometrium reference available" },
        { value: "uterus_absent", label: "Uterus absent (after hysterectomy)" },
        { value: "dce_unavailable", label: "DCE curve reference inadequate or unavailable for another or unknown reason" },
      ],
    },
    {
      id: "mri_tic_slope",
      label: "Initial enhancement slope compared with outer myometrium",
      type: "radio",
      showIf: (vals) => canCharacterizeMRICurve(vals) && ["gradual_no_shoulder", "shoulder_plateau"].includes(vals.mri_tic) &&
        vals.mri_myometrial_reference === "available",
      opts: [
        { value: "below", label: "Slower than the outer myometrium" },
        { value: "equal", label: "Equal to the outer myometrium" },
        { value: "above", label: "Faster than the outer myometrium" },
        { value: "indeterminate", label: "Relative slope indeterminate" },
      ],
    },

    // ========== COMMON FIELD ==========
    // PERITONEAL FINDINGS
    {
      id: "peritoneal",
      label: "Peritoneal/Omental Findings",
      type: "radio",
      helpText: "For US, consider other malignant and nonmalignant causes of ascites or peritoneal nodules.",
      showIf: (vals) => vals.modality === "us" || vals.modality === "mri",
      opts: [
        { value: "none", label: "No ascites or peritoneal nodules", showIf: ({ modality }) => modality === "us" },
        {
          value: "mri_no_nodules_or_thickening",
          label: "No peritoneal, mesenteric, or omental nodules or irregular thickening (includes isolated ascites)",
          showIf: ({ modality }) => modality === "mri",
        },
        {
          value: "us_unexplained_ascites_or_nodules",
          label: "Ascites or peritoneal nodules with no other identified cause",
          showIf: ({ modality }) => modality === "us",
        },
        {
          value: "mri_nodules_or_thickening",
          label: "Peritoneal, mesenteric, or omental nodules or irregular thickening, with or without ascites",
          showIf: ({ modality }) => modality === "mri",
        },
        {
          value: "other_cause",
          label: "Ascites or peritoneal nodules with a confirmed separate cause",
          showIf: ({ modality }) => modality === "us",
        },
        {
          value: "uncertain",
          label: "Findings or cause are uncertain",
          showIf: ({ modality }) => modality === "us",
        },
        {
          value: "uncertain",
          label: "Uncertain whether qualifying nodules or irregular thickening are present",
          showIf: ({ modality }) => modality === "mri",
        },
      ],
    },
  ],

  compute: (vals) => {
    const { modality = "", study_complete = "" } = vals;

    if (modality !== "us" && modality !== "mri") {
      return { Error: "Please select imaging modality (US or MRI)." };
    }

    const peritoneal = peritonealAssessment(modality, vals.peritoneal);
    const anatomyConflict = modality === "mri" ? mriReferenceAnatomyConflict(vals) : "";
    // Category 0: Incomplete
    if (study_complete === "no") {
      const observation = peritonealObservation(modality, peritoneal);
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 0 - Incomplete`,
        Management: "Additional imaging required for complete evaluation",
        ...(observation && { "Peritoneal findings": observation }),
        ...(anatomyConflict && { "Enhancement findings": anatomyConflict }),
        _severity: "info",
      };
    }

    if (study_complete !== "yes") {
      return assessmentError("Please select exam completeness.", modality, peritoneal, anatomyConflict);
    }

    const findingId = `${modality}_finding`;
    const finding = vals[findingId];
    if (modality === "mri") {
      const scope = mriScopeError(vals, peritoneal);
      if (scope) return assessmentError(scope, modality, peritoneal, anatomyConflict);
    }
    const { opts } = ORADS.fields.find(({ id }) => id === findingId);
    if (modality === "us" && US_LEGACY_NORMAL.includes(finding)) {
      let reason = "Confirm a normal ovary without a focal lesion, or select the current follicle, corpus luteum or other lesion. The combined normal or physiologic answer cannot identify the current finding.";
      if (vals.us_size != null && vals.us_size !== "") reason += " Reconfirm the recorded lesion measurement.";
      if (["2", "3", "4"].includes(String(vals.us_color_score)) || US_POSITIVE_FLOW_LOCATIONS.includes(vals.us_flow_location)) {
        reason += " Reconfirm the recorded lesion flow for the current finding.";
      }
      return assessmentError(reason, modality, peritoneal);
    }
    const legacyUS = modality === "us" && finding === "classic_ovarian";
    if (!legacyUS && !opts.some(({ value }) => value === finding)) {
      const prompts = LEGACY_FINDING_PROMPTS[modality];
      const reason = Object.hasOwn(prompts, finding) ? prompts[finding] : `Please select the primary ${modality.toUpperCase()} finding.`;
      return assessmentError(reason, modality, peritoneal, anatomyConflict);
    }

    return modality === "us" ? assessUltrasound(vals, peritoneal) : reportMRIPPV(vals, assessMRI(vals, peritoneal, anatomyConflict));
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
      t: "Wengert GJ, et al. O-RADS MRI Classification of Indeterminate Adnexal Lesions: Time-Intensity Curve Analysis Is Better Than Visual Assessment. Radiology. 2022.",
      u: "https://doi.org/10.1148/radiol.210342",
    },
    {
      t: "ACR O-RADS Ultrasound Resources.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-RADS/Ultrasound",
    },
    {
      t: "ACR O-RADS US v2022 lexicon. Cystic lesions, solid lesions and external contour.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Lexicon.pdf",
    },
    {
      t: "ACR O-RADS MRI assessment categories and non-DCE criteria.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-MRI-Risk-Score-Assessment.pdf",
    },
    {
      t: "ACR O-RADS MRI Governing Concepts, items 1 and 6: clinical population and minimum technical requirements.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-MRI-Risk-Score-Governing-Concepts.pdf",
    },
    {
      t: "Thomassin-Naggara I, et al. Prospective O-RADS MRI validation in sonographically indeterminate adnexal masses. JAMA Network Open. 2020;3(1):e1919896.",
      u: "https://pubmed.ncbi.nlm.nih.gov/31977064/",
    },
  ],
};

// The old shared positive did not establish either current criterion. The old
// negative excludes ascites and peritoneal nodularity on US but not MRI thickening.
function peritonealAssessment(modality, answer) {
  if (!answer || answer === "uncertain") return answer;
  if (modality === "us") {
    if (answer === "none" || answer === "other_cause") return answer;
    if (answer === "us_unexplained_ascites_or_nodules") return "present";
  } else {
    if (answer === "mri_no_nodules_or_thickening") return "none";
    if (answer === "mri_nodules_or_thickening") return "present";
  }
  return "unconfirmed";
}

function peritonealObservation(modality, peritoneal) {
  if (peritoneal === "unconfirmed") return `Reconfirm the peritoneal findings using the current ${modality.toUpperCase()} criteria.`;
  if (modality === "mri") return peritoneal === "present" ? MRI_POSITIVE_PERITONEUM : "";
  return {
    present: "Ascites or peritoneal nodules are present.",
    uncertain: "The peritoneal findings are uncertain.",
    other_cause: "Ascites or peritoneal nodules have a confirmed separate cause.",
  }[peritoneal] || "";
}

function assessmentError(reason, modality, peritoneal, discrepancy = "") {
  const observation = peritonealObservation(modality, peritoneal);
  return { Error: [observation, reason, discrepancy].filter(Boolean).join(" ") };
}

function assessUltrasound(vals, peritoneal) {
  if (vals.us_menopausal !== "premenopausal" || !vals.us_postmenopause_timing) {
    return assessUSFinding(vals, peritoneal);
  }
  // Compare the clinical outputs under each reported history. A different
  // subtype description does not invalidate an independently shared disposition.
  const pre = assessUSFinding({ ...vals, us_postmenopause_timing: "" }, peritoneal);
  const post = assessUSFinding({ ...vals, us_menopausal: "postmenopausal" }, peritoneal);
  const warning = "Reconfirm menopausal status. The recorded postmenopausal interval conflicts with premenopause.";
  const outcomeFields = ["O-RADS Category", "Malignancy Risk", "Management", "Management context"];
  if (!pre["O-RADS Category"] || !pre.Management || !outcomeFields.every((field) => pre[field] === post[field])) {
    if (pre.Error && pre.Error === post.Error) return { Error: `${pre.Error} ${warning}` };
    return assessmentError(warning, "us", peritoneal, usFlowClarification(vals));
  }
  const report = Object.fromEntries(Object.entries(pre).filter(([field, value]) => post[field] === value));
  if (!report.Lesion && (pre.Lesion || post.Lesion)) report.Lesion = neutralUSLesion(vals);
  for (const field of ["Lesion morphology", "Doppler findings", "Peritoneal findings", "Critical Finding"]) {
    if (pre[field] === post[field]) continue;
    const first = pre[field] || "";
    const second = post[field] || "";
    if (first.includes(second)) report[field] = first;
    else if (second.includes(first)) report[field] = second;
    else report[field] = `${first} ${second}`;
  }
  return { ...report, "Menopausal history": warning };
}

function neutralUSLesion({ us_finding, us_size }) {
  const ovarian = us_finding === "simple_ovarian_cyst" || us_finding === "classic_ovarian" ||
    US_PHYSIOLOGIC.includes(us_finding) || Object.hasOwn(US_CLASSIC_OVARIAN, us_finding);
  const size = parsePositiveDecimal(us_size);
  return `${ovarian ? "Ovarian" : "Adnexal"} lesion${Number.isFinite(size) ? ` ${size} cm` : ""}`;
}

function unresolvedUSWall(wall) {
  return wall != null && wall !== "" && !["smooth", "irregular"].includes(wall);
}

function unresolvedUSComponent(component) {
  return component != null && component !== "" && component !== "none" && !US_POSITIVE_CYST_COMPONENTS.includes(component);
}

function assessUSFinding(vals, peritoneal) {
  const hasSolidContour = ["smooth", "irregular"].includes(vals.us_solid_contour);
  const hasCystDescriptor = ["none", ...US_POSITIVE_CYST_COMPONENTS].includes(vals.us_solid_component) ||
    (vals.us_inner_wall != null && vals.us_inner_wall !== "");
  const solidPrimary = vals.us_finding === "solid_80_percent";
  if (solidPrimary ? hasCystDescriptor : hasSolidContour) return reconcileUSLesionType(vals, peritoneal);
  const result = assessCoherentUSFinding(vals, peritoneal);
  if (solidPrimary && unresolvedUSComponent(vals.us_solid_component)) {
    const reason = "Clarify the recorded solid component status. Its meaning and any cystic architecture are unconfirmed.";
    return result["O-RADS Category"] === US_HIGH_RISK
      ? { ...result, "Lesion morphology": reason }
      : assessmentError(reason, "us", peritoneal);
  }
  return result;
}

function reconcileUSLesionType(vals, peritoneal) {
  const warning = "Reconcile the primary lesion type. Recharacterize the lesion because the recorded solid morphology conflicts with the other description.";
  const conditionalWall = (Object.hasOwn(US_CYST_LOCULE_LABELS, vals.us_finding) || vals.us_finding === "solid_80_percent") &&
    Boolean(vals.us_inner_wall) && (!vals.us_solid_component || unresolvedUSComponent(vals.us_solid_component));
  const unresolved = assessmentError(conditionalWall
    ? `${warning} Confirm whether a solid component is present before using the retained inner wall or septation.`
    : warning, "us", peritoneal);
  // A predominantly solid lesion has its own outer contour. A cystic projection
  // has no such descriptor in the US lexicon. Evaluate each plausible row separately.
  const contours = vals.us_solid_contour ? [vals.us_solid_contour] : ["smooth", "irregular"];
  let dopplerWarning;
  for (const contour of contours) {
    const solid = assessCoherentUSFinding({ ...vals, us_finding: "solid_80_percent", us_solid_contour: contour,
      us_solid_component: "", us_inner_wall: "" }, peritoneal);
    if (solid["O-RADS Category"] !== US_HIGH_RISK) return unresolved;
    if (solid["Doppler findings"]) dopplerWarning = solid["Doppler findings"];
  }
  const namedOvarian = vals.us_finding === "simple_ovarian_cyst" || Object.hasOwn(US_CLASSIC_OVARIAN, vals.us_finding);
  const atypicalOvarian = namedOvarian && (US_POSITIVE_CYST_COMPONENTS.includes(vals.us_solid_component) ||
    (vals.us_inner_wall === "irregular" && US_EXCLUDES_IRREGULAR_WALL.has(vals.us_finding)));
  const findings = vals.us_finding === "solid_80_percent" ? Object.keys(US_CYST_LOCULE_LABELS) : [vals.us_finding];
  if (atypicalOvarian) findings.push(...Object.keys(US_CYST_LOCULE_LABELS));
  let reportedCyst;
  let cystMorphologyWarning;
  for (const finding of findings) {
    // Only the recorded absence of a cystic solid component makes its wall
    // eligible. Let the ordinary cyst assessment handle unanswered descriptors.
    const genericCyst = Object.hasOwn(US_CYST_LOCULE_LABELS, finding);
    const innerWall = atypicalOvarian && finding === vals.us_finding ? "smooth" : vals.us_inner_wall;
    const cyst = assessCoherentUSFinding({ ...vals, us_finding: finding, us_solid_contour: "",
      us_inner_wall: innerWall, us_solid_component: genericCyst ? vals.us_solid_component : "" }, peritoneal);
    if (cyst["O-RADS Category"] !== US_HIGH_RISK) return unresolved;
    if (findings.length === 1) reportedCyst = cyst.Lesion;
    if (cyst["Lesion morphology"]) cystMorphologyWarning = cyst["Lesion morphology"];
    if (cyst["Doppler findings"]) dopplerWarning = cyst["Doppler findings"];
  }
  const lesion = reportedCyst ? `Reported cystic finding (${reportedCyst}) with a competing primarily solid description.` : "Adnexal lesion with competing cystic and primarily solid descriptions";
  const result = { ...usMorphologyResult(US_HIGH_RISK, lesion), "Lesion morphology": cystMorphologyWarning ? `${warning} ${cystMorphologyWarning}` : warning };
  if (dopplerWarning) result["Doppler findings"] = dopplerWarning;
  return peritoneal === "present"
    ? { ...result, "Critical Finding": "Peritoneal disease with a qualifying adnexal lesion." }
    : applyUSPeritoneal(result, peritoneal);
}

function assessCoherentUSFinding(vals, peritoneal) {
  const { us_finding } = vals;
  let discrepancy;
  if (US_FINDINGS_WITHOUT_SOLID_TISSUE.has(us_finding) && US_POSITIVE_CYST_COMPONENTS.includes(vals.us_solid_component)) {
    discrepancy = "Recorded solid morphology conflicts with the selected US finding. Recharacterize the lesion using current O-RADS descriptors.";
  } else if (US_FINDINGS_WITHOUT_SOLID_TISSUE.has(us_finding) && unresolvedUSComponent(vals.us_solid_component)) {
    discrepancy = "Clarify the recorded solid component status before using the selected US finding. Recharacterize any true tissue using current descriptors.";
  } else if (us_finding !== "typical_endometrioma" && US_FINDINGS_WITHOUT_SOLID_TISSUE.has(us_finding) && unresolvedUSWall(vals.us_inner_wall)) {
    discrepancy = "Clarify the recorded inner wall or septation before using the selected US finding. Determine whether there is a protrusion, measure its height and characterize any solid component.";
  } else if (us_finding === "normal_ovary" && vals.us_inner_wall === "smooth") {
    discrepancy = "A recorded smooth cyst wall conflicts with a normal ovary without a focal lesion. Reconfirm the current finding.";
  } else if (vals.us_shadowing === "broad_diffuse" && ["normal_ovary", ...US_PHYSIOLOGIC, "simple_ovarian_cyst", "simple_paraovarian"].includes(us_finding)) {
    discrepancy = "Reconcile the recorded broad or diffuse shadowing. Confirm which structure produces the shadow and recharacterize the finding before using the selected normal or cystic assessment.";
  } else if (us_finding === "physiologic_corpus_luteum" && vals.us_inner_wall === "irregular") {
    discrepancy = "Reconcile the recorded irregular inner wall with the suspected corpus luteum. Distinguish physiologic crenulation from focal wall or septal thickening before assigning a category.";
  } else if (us_finding !== "typical_endometrioma" && vals.us_inner_wall === "irregular" && US_EXCLUDES_IRREGULAR_WALL.has(us_finding)) {
    discrepancy = "The recorded irregular inner wall conflicts with the selected US finding. Recharacterize the lesion using current O-RADS descriptors.";
  }
  let baseline;
  if (discrepancy) {
    const ovarian = us_finding === "simple_ovarian_cyst" || us_finding === "classic_ovarian" || Object.hasOwn(US_CLASSIC_OVARIAN, us_finding);
    baseline = ovarian ? unresolvedOvarianPattern(discrepancy, parsePositiveDecimal(vals.us_size)) : { Error: discrepancy };
  } else {
    baseline = us_finding === "simple_ovarian_cyst" ? computeUSSimpleCyst(vals) : computeORADSUS(vals);
  }
  const result = applyUSPeritoneal(baseline, peritoneal);
  const flow = usFlowClarification(vals, baseline["O-RADS Category"]);
  if (!flow) return result;
  if (baseline.Error && result.Error) return { Error: `${result.Error} ${flow}` };
  if (result["O-RADS Category"] !== US_HIGH_RISK) return assessmentError(flow, "us", peritoneal);
  // A valid peritoneal criterion is independent of the exact color score on
  // US 3–5 rows. With no such criterion, confirm that every competing CS gives US 5.
  if (usUsesColorScore(vals) && peritoneal !== "present") {
    const alternatives = String(vals.us_color_score) === "1" ? ["2", "3", "4"] : ["1"];
    const allHigh = alternatives.every((score) => computeORADSUS({ ...vals, us_color_score: score })["O-RADS Category"] === US_HIGH_RISK);
    if (!allHigh) return assessmentError(flow, "us", peritoneal);
  }
  const lesion = US_FLOW_LOCATION_FINDINGS.has(us_finding) ? neutralUSLesion(vals) : "Adnexal lesion";
  return { ...result, Lesion: lesion, "Doppler findings": flow };
}

function usUsesColorScore({ us_finding, us_solid_component, us_inner_wall, us_solid_contour }) {
  return (["bilocular", "multilocular_3_plus"].includes(us_finding) && US_POSITIVE_CYST_COMPONENTS.includes(us_solid_component)) ||
    (us_finding === "multilocular_3_plus" && us_solid_component === "none" && us_inner_wall === "smooth") ||
    (us_finding === "solid_80_percent" && us_solid_contour === "smooth");
}

function usFlowClarification(vals, category) {
  const { us_finding: finding, us_color_score, us_flow_location: location } = vals;
  const score = String(us_color_score ?? "");
  const positiveScore = ["2", "3", "4"].includes(score);
  const knownFlow = US_POSITIVE_FLOW_LOCATIONS.includes(location);
  if ((score === "1" && knownFlow) || (positiveScore && location === "none")) {
    return "Reconcile the Doppler color score and flow location. Both flow and no flow were recorded in the lesion.";
  }
  if (finding === "normal_ovary") {
    return positiveScore || knownFlow
      ? "Reconcile the recorded lesion flow with the normal or combined ovarian finding. Identify the lesion or correct the Doppler observation. Surrounding ovarian perfusion is excluded from the lesion color score." : "";
  }
  const named = US_FLOW_LOCATION_FINDINGS.has(finding);
  if (Object.hasOwn(US_CYST_LOCULE_LABELS, finding) && vals.us_solid_component === "none" && location === "internal") {
    return "Recharacterize the vascular tissue inside the cyst. Confirm its morphology and whether it protrudes at least 3 mm before using the cyst-without-solid-component assessment.";
  }
  if (!named && !usUsesColorScore(vals) && category !== US_HIGH_RISK) return "";
  if ((score && !["1", "2", "3", "4"].includes(score)) || (location && !knownFlow && location !== "none")) {
    return "Reconfirm the Doppler color score and flow location using the current choices.";
  }
  if (!named) return "";
  if (US_EXTRAOVARIAN_FINDINGS.includes(finding) && (location === "internal" || location === "uncertain" || (positiveScore && !location))) {
    return "Recharacterize the extraovarian finding. Confirm whether Doppler flow is confined to the wall, septa, or normal ovarian tissue within a peritoneal inclusion cyst, or arises in vascular lesion tissue.";
  }
  if (finding === "hydrosalpinx" && location === "septa") {
    return "Recharacterize the tubular finding. Confirm whether the recorded vascular structure is an endosalpingeal fold or a true intervening septum.";
  }
  if (finding === "simple_paraovarian" && location === "septa") {
    return "Recharacterize the extraovarian finding. A simple paraovarian cyst cannot contain a true intervening septum with flow.";
  }
  if ((positiveScore && !location) || location === "uncertain") {
    return "Confirm the Doppler flow location before using the selected ovarian finding. Exclude flow in surrounding ovarian tissue.";
  }
  if (location === "internal" || (location === "septa" && !["typical_dermoid", "typical_endometrioma", "peritoneal_inclusion"].includes(finding))) {
    return "The recorded Doppler flow location is incompatible with the selected ovarian finding. Recharacterize the lesion using its current morphology.";
  }
  if (finding === "physiologic_corpus_luteum" && location !== "circumferential_peripheral") {
    return "Confirm circumferential peripheral flow on color or power Doppler with no internal flow before classifying a physiologic corpus luteum.";
  }
  return "";
}

function applyUSPeritoneal(baseline, peritoneal) {
  const category = baseline["O-RADS Category"];
  const eligibleLesion = baseline.peritonealEligibleLesion ||
    ([US_LOW_RISK, US_INTERMEDIATE_RISK].includes(category) && baseline.Lesion);
  if (peritoneal === "present" && eligibleLesion) {
    return {
      ...usMorphologyResult(US_HIGH_RISK, eligibleLesion),
      "Critical Finding": "Peritoneal disease with a qualifying adnexal lesion.",
      ...(baseline.morphologyWarning && { "Lesion morphology": baseline.morphologyWarning }),
    };
  }
  if (baseline.Error) {
    const reason = peritoneal === "present" && baseline.onlyUS1Or2 ? US_CLARIFY_PERITONEAL_CAUSE : baseline.Error;
    return assessmentError(reason, "us", peritoneal);
  }
  if (peritoneal === "none") return baseline;
  if (peritoneal === "other_cause") {
    return { ...baseline, "Peritoneal findings": "Ascites or peritoneal nodules have a confirmed separate cause. Adnexal assessment is based on morphology." };
  }

  if (category === US_HIGH_RISK) {
    if (peritoneal === "uncertain") {
      return { ...baseline, "Peritoneal findings": "Uncertain. The lesion independently meets category 5 criteria." };
    }
    const observation = peritoneal === "present" ? "Present" : "Unconfirmed";
    return { ...baseline, "Peritoneal findings": `${observation}. The lesion independently meets US 5 criteria.` };
  }
  if (peritoneal !== "present" && peritoneal !== "uncertain") {
    return assessmentError(peritoneal === "unconfirmed" ? "" : "Select the peritoneal findings before assigning a category or follow-up.", "us", peritoneal);
  }
  const observation = peritoneal === "present" ? "Ascites or peritoneal nodules are present." : "The peritoneal findings are uncertain.";
  return { Error: `${observation} ${US_CLARIFY_PERITONEAL_CAUSE}` };
}

function mriScopeError(vals, peritoneal) {
  const recordedAcute = vals.mri_target === "acute" || vals.mri_extraovarian_pattern === "acute_symptoms";
  const observation = {
    none: "No qualifying nodules or irregular thickening were reported. ",
    uncertain: "Peritoneal findings are uncertain. ",
  }[peritoneal] || "";
  if (vals.mri_population === "acute" || recordedAcute) {
    const conflict = recordedAcute && vals.mri_population === "average_nonacute"
      ? " Reconcile the recorded acute symptoms with the nonacute selection." : "";
    return `${observation}Acute symptoms require clinical assessment outside O-RADS MRI scoring.${conflict}`;
  }
  if (vals.mri_population === "average_nonacute") return "";
  return observation + (vals.mri_population === "increased_risk"
    ? "Increased risk for ovarian cancer is outside the O-RADS MRI scoring population."
    : "Confirm average risk for ovarian cancer and no acute symptoms before assigning an O-RADS MRI score.");
}

function reportMRIPPV(vals, result) {
  const category = result["O-RADS Category"];
  if (!Object.hasOwn(MRI_CATEGORY_PPVS, category)) return result;
  const limitations = [];
  if (category === "O-RADS MRI 3 - Low Risk" && usesMRITIC(vals) && vals.mri_myometrial_reference === "uterus_absent") {
    limitations.push("The curve shape supports MRI 3 after hysterectomy. The calculator does not apply the overall category PPV to this shape-only assessment.");
  }
  if (result["Lesion morphology"] || result["Enhancement findings"]) {
    limitations.push("The lesion observations conflict. Reconcile them before applying a numeric category PPV.");
  }
  if (vals.mri_prior_us !== "indeterminate") {
    const reason = {
      first_mri: "The lesion was first detected on MRI or had no preceding ultrasound.",
      characterized: "The prior ultrasound did not classify this lesion as indeterminate.",
      outside_cohort: "The patient is outside the age, pregnancy or MRI eligibility criteria of the validation study.",
    };
    const observation = Object.hasOwn(reason, vals.mri_prior_us) ? reason[vals.mri_prior_us] : "The prior ultrasound or patient eligibility is unconfirmed.";
    limitations.push(`${observation} The sonographically indeterminate cohort PPV is not reported.`);
  }
  const seconds = parsePositiveDecimal(vals.mri_dce_interval_s);
  if (usesDCE(vals) && seconds === 15) {
    limitations.push("At exactly 15 seconds a DCE curve can be scored. ACR Governing Concepts item 6 permits 15 seconds in its text but specifies less than 15 seconds in its technical table. The numeric category PPV is not reported at this boundary.");
  }
  if (vals.mri_protocol === "acr_non_dce") {
    limitations.push("The validated DCE category PPV is not reported for this non-DCE acquisition.");
  } else if (vals.mri_protocol !== "acr_dce" || !hasAdequateDCEInterval(vals) || hasMixedAcquisitions(vals)) {
    limitations.push("The ACR minimum DCE protocol and temporal resolution are unmet, unverified or inconsistent. The category PPV is not reported.");
  }
  if (limitations.length) return { ...result, "PPV context": limitations.join(" ") };
  return {
    ...result,
    [category === MRI_HIGH_RISK ? "Category PPV" : "PPV"]: MRI_CATEGORY_PPVS[category],
    "PPV context": "Category-level estimate for borderline and invasive tumors in sonographically indeterminate adnexal masses, applied to average-risk patients without acute symptoms in the confirmed validation cohort using a DCE protocol meeting ACR minimum technical requirements.",
  };
}

// A retained answer carries only observations guaranteed by every form that
// offered that value. These same prerequisites control the current questions.
const MRI_CYST_QUESTIONS = {
  mri_nonphysiologic_wall: {
    findings: ["unilocular_simple_no_solid", "unilocular_nonsimple_nonlipid"],
    context: ["unilocular", "nonphysiologic", "noTissue", "nonlipid"],
    answers: { none: ["noWallEnhancement"], smooth: ["enhancingWall"], uncertain: [] },
  },
  mri_nonsimple_fluid: {
    findings: ["unilocular_nonsimple_nonlipid"],
    context: ["unilocular", "nonphysiologic", "noTissue", "nonlipid", "enhancingWall", "nonsimpleFluid"],
    answers: { endometriotic: [], proteinaceous_hemorrhagic_mucinous: [], uncertain: [] },
  },
  mri_multilocular_pattern: {
    findings: ["multilocular_nonlipid"],
    context: ["multilocular", "nonphysiologic", "noTissue", "nonlipid"],
    answers: { nonlipid_smooth_enhancing: ["enhancingWall"], other: [] },
  },
  mri_extraovarian_pattern: {
    findings: ["paraovarian"],
    context: ["extraovarian", "nonphysiologic"],
    answers: {
      paraovarian_thin_smooth: ["noTissue"],
      tubal_simple_thin: ["noTissue", "simpleFluid", "enhancingWallOrFolds"],
      tubal_nonsimple_thin: ["noTissue", "nonsimpleFluid"],
      tubal_simple_thick: ["noTissue", "simpleFluid"],
      other: [],
    },
  },
  mri_lipid_solid: {
    findings: ["macroscopic_lipid"],
    context: ["lipid", "nonphysiologic", "dermoidAssessment"],
    // The older "none" permitted a small nodule without quantifying enhancement.
    answers: { none: [], none_or_minimal_rokitansky: ["noTissue"], present: ["tissue"], other: [] },
  },
};

// These lesion questions became available only after selecting nonlipid,
// enhancing tissue with a non-dark component. An indeterminate answer retains
// that assessment context without documenting a measured slope or comparison.
// Exam timing, protocol and the presence of a uterine reference are separate.
const MRI_TISSUE_ASSESSMENT_ANSWERS = {
  mri_tic: ["gradual_no_shoulder", "shoulder_plateau", "unavailable"],
  mri_tic_slope: [...MRI_ORDERED_COMPARISONS, "indeterminate"],
  mri_nondce_comparison: [...MRI_ORDERED_COMPARISONS, "indeterminate"],
};

function canAnswerMRICystQuestion(field, vals) {
  const question = MRI_CYST_QUESTIONS[field];
  if (vals.modality !== "mri" || vals.study_complete !== "yes" ||
      !question.findings.includes(vals.mri_finding) || !hasMRITarget(vals)) return false;
  if (question.context.includes("noTissue") &&
      vals.mri_finding !== "unilocular_simple_no_solid" && vals.mri_solid_tissue !== "none") return false;
  return !question.context.includes("enhancingWall") || vals.mri_nonphysiologic_wall === "smooth";
}

const MRI_PRIMARY_OBSERVATIONS = {
  no_lesion: ["noLesion"],
  physiologic: ["physiologic"],
  unilocular_simple_no_solid: ["unilocular", "simpleFluid", "noTissue", "nonlipid"],
  unilocular_nonsimple_nonlipid: ["unilocular", "nonsimpleFluid", "nonlipid"],
  multilocular_nonlipid: ["multilocular", "nonlipid"],
  macroscopic_lipid: ["lipid"],
  nonlipid_enhancing_dark_t2_dwi: ["nonlipid", "tissue", "dark"],
  nonlipid_solid_enhancing: ["nonlipid", "tissue", "nonDark"],
  paraovarian: ["extraovarian"],
};

function hasComparedDCESlope(vals) {
  // The former intermediate/high curve labels explicitly compared the slope
  // with myometrium. The former low label described only a gradual rise.
  return MRI_ORDERED_COMPARISONS.includes(vals.mri_tic_slope) || ["intermediate", "high"].includes(vals.mri_tic);
}

// A measured comparison to outer myometrium requires a uterus, irrespective
// of lesion morphology, exam completeness or the selected grading method.
function mriReferenceAnatomyConflict(vals) {
  if (vals.mri_myometrial_reference !== "uterus_absent") return "";
  if (vals.mri_nondce_reference === "adequate_on_timed_phase" || MRI_ORDERED_COMPARISONS.includes(vals.mri_nondce_comparison)) {
    return "Reconcile the myometrial reference. A non-DCE comparison or adequate timed-phase reference was recorded despite the recorded absence of the uterus.";
  }
  if (hasComparedDCESlope(vals)) {
    return "Reconcile the myometrial reference. A measured DCE slope relative to the outer myometrium conflicts with the recorded absence of the uterus.";
  }
  return "";
}

function mriReferenceTechniqueConflict(vals) {
  if (MRI_ORDERED_COMPARISONS.includes(vals.mri_nondce_comparison) && vals.mri_nondce_reference !== "adequate_on_timed_phase") {
    return "Reconcile the myometrial reference. Confirm an adequate outer myometrium reference on this timed non-DCE phase before grading tissue enhancement.";
  }
  if ((vals.mri_tic === "intermediate" && vals.mri_tic_slope === "above") ||
      (vals.mri_tic === "high" && ["below", "equal"].includes(vals.mri_tic_slope))) {
    return "Reconcile the enhancement slope. The earlier curve description and the recorded slope give opposing comparisons with the outer myometrium.";
  }
  if (["unavailable", "dce_unavailable"].includes(vals.mri_myometrial_reference) && hasComparedDCESlope(vals)) {
    return "Reconcile the myometrial reference. A relative enhancement slope was recorded despite an absent or inadequate outer myometrium reference.";
  }
  return "";
}

function mriCurveConflict(vals, referenceConflict) {
  if (!usesMRITIC(vals)) return "";
  if (referenceConflict) return referenceConflict;
  if (!usesDCE(vals)) return "";
  const slope = vals.mri_tic_slope;
  if (vals.mri_tic === "gradual_no_shoulder" && ["equal", "above"].includes(slope)) {
    return "Reconcile the enhancement slope. A low-risk curve rises more slowly than the outer myometrium when a comparison is available.";
  }
  return "";
}

function reconcileMRIMorphology(vals) {
  const facts = new Set(MRI_PRIMARY_OBSERVATIONS[vals.mri_finding] || []);
  for (const [field, { context, answers }] of Object.entries(MRI_CYST_QUESTIONS)) {
    if (!Object.hasOwn(answers, vals[field])) continue;
    for (const fact of [...context, ...answers[vals[field]]]) facts.add(fact);
  }

  // The original unilocular wall question allowed enhancing tissue. The
  // original cyst tissue choices had no requirement to establish lipid content.
  if (["none", "smooth"].includes(vals.mri_wall_enhancement)) {
    facts.add("unilocular");
    facts.add(vals.mri_wall_enhancement === "none" ? "noWallEnhancement" : "enhancingWall");
  }
  const tissue = vals.mri_solid_tissue;
  if (tissue === "none") facts.add("noTissue");
  if (["present", "dark_t2_dwi", "enhancing_non_dark"].includes(tissue)) facts.add("tissue");
  if (["dark_t2_dwi", "enhancing_non_dark"].includes(tissue)) {
    facts.add("nonlipid");
    facts.add(tissue === "dark_t2_dwi" ? "dark" : "nonDark");
  }

  // These facts can reveal a competing description. Scoring still requires
  // the current primary finding, target and solid-tissue characterization.
  const assessedEnhancement = Object.entries(MRI_TISSUE_ASSESSMENT_ANSWERS)
    .some(([field, answers]) => answers.includes(vals[field]));
  if (assessedEnhancement) {
    facts.add("nonlipid");
    facts.add("tissue");
    facts.add("nonDark");
  }
  // Historic curves could be entered for a solid-appearing dark lesion. They
  // describe a focal finding without establishing the modern tissue criteria.
  const historicCurve = ["low", "intermediate", "high"].includes(vals.mri_tic);

  const has = (fact) => facts.has(fact);
  const concerns = [];
  let tissueUncontested = true;
  const dispute = (message) => {
    concerns.push(message);
    tissueUncontested = false;
  };
  const abnormalTarget = has("nonphysiologic") || has("tissue") || ["confirmed", "uncertain"].includes(vals.mri_target);
  if (((has("noLesion") || has("physiologic")) && abnormalTarget) || (has("noLesion") && (has("unilocular") || historicCurve))) {
    dispute("Reconcile the normal or physiologic finding with the recorded adnexal lesion observations.");
  }
  if (has("dermoidAssessment") && vals.mri_finding !== "macroscopic_lipid") {
    dispute("Reconcile the recorded dermoid assessment with the selected MRI finding. Confirm whether the lesion contains macroscopic lipid.");
  }
  // The lipid facts here come from a separately selected cyst, dermoid or
  // enhancing-tissue pathway. A tube can itself contain nonlipid fluid.
  if (has("extraovarian") && (has("nonlipid") || has("lipid"))) {
    dispute("Reconcile the recorded lesion type, origin or lipid content with the selected MRI finding. A paraovarian or tubal assessment and a different lesion pathway were recorded. Confirm which observations describe the same lesion.");
  } else if (has("lipid") && has("nonlipid") && (!has("dermoidAssessment") || vals.mri_finding === "macroscopic_lipid")) {
    dispute("Reconcile the recorded lesion type, origin or lipid content with the selected MRI finding.");
  }
  if ((has("tissue") && has("noTissue")) || (has("dark") && has("nonDark"))) {
    dispute("Reconcile the conflicting observations about enhancing solid tissue in this lesion.");
  }
  if (has("nonsimpleFluid") && has("simpleFluid")) {
    dispute("Reconcile the simple and non-simple fluid observations.");
  }
  if (has("unilocular") && has("multilocular")) {
    concerns.push("Reconcile the unilocular and multilocular observations.");
  }
  if (has("noWallEnhancement") && has("enhancingWall")) {
    concerns.push("Reconcile the wall enhancement. Both absent wall enhancement and an enhancing wall were recorded.");
  } else if (has("noWallEnhancement") && has("enhancingWallOrFolds")) {
    concerns.push("Reconcile the wall enhancement. No wall enhancement was recorded. Confirm whether enhancement is confined to the endosalpingeal folds.");
  }
  if (assessedEnhancement && !tissueUncontested) {
    concerns.push("A lesion-specific enhancement assessment was recorded for non-dark enhancing solid tissue. Confirm which observations describe the same lesion.");
  }
  return { warning: concerns.join(" "), tissueUncontested };
}

function assessMRI(vals, peritoneal, anatomyConflict) {
  const { mri_finding: finding } = vals;
  const { warning: lesionConflict, tissueUncontested } = reconcileMRIMorphology(vals);
  const referenceConflict = mriReferenceTechniqueConflict(vals);
  const curveConflict = anatomyConflict || mriCurveConflict(vals, referenceConflict);
  const conflict = [lesionConflict, curveConflict || (lesionConflict && referenceConflict)].filter(Boolean).join(" ");
  if (finding === "no_lesion" || finding === "physiologic") {
    if (conflict) return assessmentError(conflict, "mri", peritoneal);
    if (peritoneal === "present") {
      return assessmentError("No nonphysiologic adnexal lesion was identified. Evaluate the peritoneal abnormality and its origin before assigning an adnexal risk score.", "mri", peritoneal);
    }
    if (peritoneal !== "none") {
      return assessmentError(peritoneal === "unconfirmed" ? "There is no confirmed nonphysiologic adnexal lesion." : "Clarify the peritoneal findings before reporting a normal MRI assessment.", "mri", peritoneal);
    }
    return {
      "O-RADS Category": "O-RADS MRI 1 - Normal",
      "Adnexal finding": finding === "physiologic" ? "Physiologic observation" : "No focal lesion",
      PPV: "N/A",
      _severity: "success",
    };
  }
  if (!hasMRITarget(vals) || vals.mri_target === "uncertain") {
    const reason = "Confirm a nonphysiologic adnexal lesion before assigning its MRI risk score.";
    return assessmentError(conflict ? `${reason} ${conflict}` : reason, "mri", peritoneal);
  }
  if (peritoneal === "present") {
    const result = mriHighRisk({ "Critical Finding": "Peritoneal disease with a nonphysiologic adnexal lesion meets the MRI 5 criterion. Peritoneal, mesenteric or omental nodules or irregular thickening are present." });
    if (lesionConflict) result["Lesion morphology"] = lesionConflict;
    if (curveConflict || referenceConflict) result["Enhancement findings"] = curveConflict || referenceConflict;
    return result;
  }
  let baseline;
  if (conflict) {
    // Wall enhancement and locule count do not define the signal or enhancement
    // of a separately established solid component. Its high-risk criterion can stand.
    if (curveConflict) return assessmentError(conflict, "mri", peritoneal);
    const lesion = MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(finding) ? "Nonlipid cyst with enhancing solid tissue" : "Enhancing solid tissue";
    const enhancement = tissueUncontested && usesMRITIC(vals) ? classifyEnhancement(vals, lesion) : null;
    if (enhancement?.["O-RADS Category"] !== MRI_HIGH_RISK) return assessmentError(conflict, "mri", peritoneal);
    baseline = { ...enhancement, "Lesion morphology": conflict };
  } else {
    baseline = computeORADSMRI(vals);
  }
  if (baseline.Error) return assessmentError(baseline.Error, "mri", peritoneal);
  if (referenceConflict) baseline = { ...baseline, "Enhancement findings": referenceConflict };
  if (peritoneal === "none") return baseline;
  const qualifier = peritoneal === "uncertain" ? "Uncertain" : peritoneal === "unconfirmed" ? "Unconfirmed" : "Unassessed";
  if (baseline["O-RADS Category"] === MRI_HIGH_RISK) {
    return { ...baseline, "Peritoneal findings": `${qualifier}. The lesion independently meets category 5 criteria.` };
  }
  return assessmentError(peritoneal === "unconfirmed" ? "" : `${qualifier} peritoneal findings. Clarify the peritoneal findings before assigning an MRI score.`, "mri", peritoneal);
}

function mriHighRisk(findings) {
  return {
    "O-RADS Category": MRI_HIGH_RISK,
    ...findings,
    _severity: "danger",
  };
}

function parsePositiveDecimal(value) {
  const raw = typeof value === "string" ? value.trim() : value;
  const validDecimal = typeof raw === "number" ||
    (typeof raw === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw));
  const number = validDecimal ? Number(raw) : NaN;
  return Number.isFinite(number) && number > 0 ? number : NaN;
}

function computeUSSimpleCyst({ us_size, us_menopausal }) {
  const size = parsePositiveDecimal(us_size);
  if (!Number.isFinite(size)) {
    return { Error: "Enter a positive lesion size in cm." };
  }
  if (size >= 10) return usMorphologyResult(US_LOW_RISK, `Simple ovarian cyst ${size} cm`);
  const isPremenopausal = us_menopausal === "premenopausal";
  if (size <= 5 && !isPremenopausal && us_menopausal !== "postmenopausal") {
    return { Error: "Please select menopausal status.", onlyUS1Or2: true };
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
  const needsFollowUp = size > 5 || (!isPremenopausal && size > 3);
  return {
    "O-RADS Category": US_ALMOST_BENIGN,
    "Malignancy Risk": "<1%",
    Management: needsFollowUp ? "Follow-up ultrasound in 12 months" : "No routine imaging follow-up",
    ...details,
    _severity: "success",
  };
}

// Record a qualifying lesion only if every ACR row for the unanswered descriptor
// is US 3, 4 or 5. Invalid or obsolete answers still require recharacterization.
function pendingUSDescriptor(value, error, eligibleLesion) {
  return { Error: error, peritonealEligibleLesion: (value == null || value === "") && eligibleLesion };
}

// A confirmed ovarian lesion ≥10 cm qualifies with peritoneal disease even
// when its exact morphology is unresolved. The uncertain subtype adds no reassurance.
function unresolvedOvarianPattern(reason, size) {
  return { Error: reason, morphologyWarning: reason, peritonealEligibleLesion: size >= 10 && `Ovarian lesion ${size} cm` };
}

function classicOvarianUS({ us_finding, us_menopausal, us_postmenopause_timing, us_inner_wall }, size) {
  const pre = us_menopausal === "premenopausal";
  const post = us_menopausal === "postmenopausal";
  const hemorrhagic = us_finding === "typical_hemorrhagic_cyst";
  if (us_finding === "classic_ovarian") return unresolvedOvarianPattern(LEGACY_FINDING_PROMPTS.us.classic_ovarian, size);
  if (us_finding === "typical_endometrioma" && us_inner_wall !== "smooth") {
    const reason = us_inner_wall === "irregular"
      ? "The recorded irregular inner wall conflicts with a typical endometrioma. Recharacterize the cyst under Primary US Finding using its observed locule count and solid component status."
      : "Confirm that all inner walls and septations are smooth before using the typical endometrioma pathway. For other or uncertain morphology, select the observed locule count and characterize any solid component.";
    return unresolvedOvarianPattern(reason, size);
  }
  if (hemorrhagic && !pre) {
    let reason;
    if (!post) reason = "Confirm menopausal status before using the typical hemorrhagic cyst pathway, or recharacterize the lesion with other O-RADS descriptors.";
    else if (us_postmenopause_timing === "late_ge5") reason = "A typical hemorrhagic cyst is not expected in late postmenopause. Recharacterize the lesion using other O-RADS descriptors.";
    else if (us_postmenopause_timing !== "early_lt5") reason = "Confirm early postmenopause (<5 years) before using the typical hemorrhagic cyst pathway, or recharacterize the lesion with other O-RADS descriptors.";
    if (reason) return unresolvedOvarianPattern(reason, size);
  }
  if (!Number.isFinite(size)) return { Error: "Enter a positive lesion size in cm." };
  const lesion = `${US_CLASSIC_OVARIAN[us_finding]} ${size} cm`;
  if (size >= 10) return usMorphologyResult(US_LOW_RISK, lesion);
  if (us_finding === "typical_endometrioma" && !pre && !post) {
    return { Error: "Confirm menopausal status to select the initial imaging follow-up for a typical endometrioma.", onlyUS1Or2: true };
  }
  const confirm = "Options to confirm the diagnosis include ultrasound in 2–3 months, specialist ultrasound, or MRI with O-RADS MRI scoring.";
  const annual = "If not surgically excised, follow-up ultrasound in 12 months.";
  let management = annual;
  if (hemorrhagic) {
    management = size <= 5 ? "No routine imaging follow-up." : "Follow-up ultrasound in 2–3 months.";
    if (post) management = confirm;
  } else if (us_finding === "typical_dermoid" && size <= 3) {
    management = "May consider follow-up ultrasound in 12 months.";
  } else if (us_finding === "typical_endometrioma" && post) {
    management = "For an initial postmenopausal exam, confirm the diagnosis with ultrasound in 2–3 months, specialist ultrasound, or MRI with O-RADS MRI scoring. Once confirmed, if not surgically excised, follow-up ultrasound in 12 months.";
  }
  return {
    "O-RADS Category": US_ALMOST_BENIGN,
    "Malignancy Risk": "<1%",
    Management: `${management} Gynecologist evaluation as clinically needed.`,
    Lesion: lesion,
    Guideline: "ACR O-RADS US v2022",
    "Management context": US_MANAGEMENT_CONTEXT,
    _severity: "success",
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

  const size = parsePositiveDecimal(us_size);
  const cs = ["1", "2", "3", "4"].includes(String(us_color_score)) ? Number(us_color_score) : null;

  // Category 1: Normal
  if (us_finding === "normal_ovary" || US_PHYSIOLOGIC.includes(us_finding)) {
    const physiologic = US_PHYSIOLOGIC.includes(us_finding);
    const hasSize = us_size != null && us_size !== "";
    if (us_finding === "normal_ovary" && hasSize) return { Error: "A recorded lesion size conflicts with a normal ovary without a focal lesion. Reconfirm the US finding." };
    if (physiologic && vals.us_menopausal !== "premenopausal") {
      return { Error: "A physiologic follicle or corpus luteum requires confirmed premenopause. Select the lesion's current morphology." };
    }
    if (physiologic && !Number.isFinite(size)) return { Error: "Enter a positive lesion size in cm to assess the physiologic finding." };
    if (us_finding === "physiologic_follicle" && size > 3) return { Error: "A physiologic follicle is ≤3 cm. Select the lesion's current morphology." };
    if (us_finding === "physiologic_corpus_luteum" && size > 3) {
      return { Error: "A corpus luteum typically measures ≤3 cm. A morphologically typical corpus luteum can be slightly larger. Recharacterize this measured lesion before assigning a category or follow-up." };
    }
    const lesion = {
      normal_ovary: "No focal ovarian lesion",
      physiologic_follicle: "Physiologic follicle",
      physiologic_corpus_luteum: `Physiologic corpus luteum, ${size} cm, with circumferential peripheral flow on color or power Doppler and no internal flow`,
    }[us_finding];
    return {
      "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "N/A",
      Lesion: lesion,
      Management: "No routine imaging follow-up for the normal or physiologic ovarian finding.",
      Guideline: "ACR O-RADS US v2022",
      "Management context": US_MANAGEMENT_CONTEXT,
      _severity: "success",
    };
  }

  // ACR O-RADS US v2022, Classic Benign Lesions: the 10 cm boundary is ovarian only.
  if (Object.hasOwn(US_CLASSIC_OVARIAN, us_finding) || us_finding === "classic_ovarian") return classicOvarianUS(vals, size);
  if (us_finding === "extraovarian_other") return { Error: "Recharacterize the extraovarian finding. An atypical or uncertain pattern cannot receive a classic benign assessment." };
  if (US_EXTRAOVARIAN_FINDINGS.includes(us_finding)) {
    const hasSize = us_size != null && String(us_size).trim() !== "";
    if (!Number.isFinite(size) && hasSize) {
      return { Error: "Enter a positive lesion size in cm." };
    }
    const lesion = US_EXTRAOVARIAN_PATTERNS.find(({ value }) => value === us_finding).label;
    const details = {
      Lesion: hasSize ? `${lesion} ${size} cm` : lesion,
      Guideline: "ACR O-RADS US v2022",
      "Management context": US_MANAGEMENT_CONTEXT,
    };
    return {
      "O-RADS Category": US_ALMOST_BENIGN,
      "Malignancy Risk": "<1%",
      Management: "No routine imaging follow-up. Gynecologist evaluation as clinically needed.",
      ...details,
      _severity: "success",
    };
  }

  // ACR O-RADS US v2022 assessment table, page 1. Only require descriptors that distinguish rows.
  if (Object.hasOwn(US_CYST_LOCULE_LABELS, us_finding)) {
    const locularity = US_CYST_LOCULE_LABELS[us_finding];
    const unilocular = us_finding === "unilocular";
    const multilocular = us_finding === "multilocular_3_plus";
    const cyst = `${locularity} cyst${Number.isFinite(size) ? `, ${size} cm` : ""}`;
    const eligibleRegardlessOfWallOrSolid = (multilocular || size >= 10) && cyst;
    if (unilocular && us_solid_component === "papillary_4_plus") {
      return usMorphologyResult(US_HIGH_RISK, "Unilocular cyst with ≥4 papillary projections");
    }
    if (unilocular && ["nonpapillary", "papillary_1_3"].includes(us_solid_component)) {
      const lesion = us_solid_component === "nonpapillary"
        ? "Unilocular cyst with a nonpapillary solid component"
        : "Unilocular cyst with 1–3 papillary projections";
      return usMorphologyResult(US_INTERMEDIATE_RISK, lesion);
    }
    if (unilocular && us_solid_component === "solid") {
      return { Error: "Please characterize the solid component, including the number of papillary projections.",
        peritonealEligibleLesion: "Unilocular cyst with a confirmed solid component" };
    }
    if (!unilocular && US_POSITIVE_CYST_COMPONENTS.includes(us_solid_component)) {
      if (!cs) return pendingUSDescriptor(us_color_score, "Please select the Doppler color score.", `${locularity} cyst with a solid component`);
      return usMorphologyResult(cs >= 3 ? US_HIGH_RISK : US_INTERMEDIATE_RISK, `${locularity} cyst with a solid component, CS ${cs}`);
    }
    if (us_solid_component !== "none") {
      const reason = "Please characterize the solid component, including any papillary projections.";
      return { Error: reason, ...(unresolvedUSComponent(us_solid_component) && { morphologyWarning: reason }),
        peritonealEligibleLesion: eligibleRegardlessOfWallOrSolid };
    }
    if (us_inner_wall === "irregular") {
      return usMorphologyResult(unilocular ? US_LOW_RISK : US_INTERMEDIATE_RISK,
        unilocular ? "Unilocular cyst with an irregular inner wall" : `${locularity} cyst with irregular wall or septation`);
    }
    if (us_inner_wall !== "smooth") {
      const reason = unresolvedUSWall(us_inner_wall)
        ? "Clarify the recorded inner wall or septation. If there is a protrusion, measure its height and characterize any solid component."
        : "Please select inner wall or septation morphology.";
      return { Error: reason, morphologyWarning: reason, peritonealEligibleLesion: eligibleRegardlessOfWallOrSolid };
    }

    if (multilocular && cs === 4) {
      return usMorphologyResult(US_INTERMEDIATE_RISK, "Smooth multilocular cyst with very strong flow (CS 4)");
    }
    if (!Number.isFinite(size)) return pendingUSDescriptor(us_size, "Enter a positive lesion size in cm.", multilocular && "Smooth multilocular cyst");
    if (multilocular) {
      if (size < 10 && !cs) return pendingUSDescriptor(us_color_score, "Please select the Doppler color score.", `Smooth multilocular cyst, ${size} cm`);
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

  if (us_finding === "solid_80_percent") {
    if (us_solid_contour === "irregular") return usMorphologyResult(US_HIGH_RISK, "Solid lesion with irregular contour");
    if (us_solid_contour !== "smooth") return pendingUSDescriptor(us_solid_contour, "Please select the solid lesion outer contour.", "Solid lesion (≥80% solid)");
    if (!cs) return pendingUSDescriptor(us_color_score, "Please select the Doppler color score.", "Solid lesion with smooth contour");
    const lesion = `Solid smooth lesion, CS ${cs}`;
    if (cs === 4) return usMorphologyResult(US_HIGH_RISK, lesion);
    if (cs === 1) return usMorphologyResult(US_LOW_RISK, lesion, true);
    if (!["broad_diffuse", "no"].includes(us_shadowing)) {
      const shadowing = us_shadowing === "yes" ? "" : us_shadowing;
      return pendingUSDescriptor(shadowing, "Please select whether broad or diffuse acoustic shadowing is present.", lesion);
    }
    return usMorphologyResult(us_shadowing === "broad_diffuse" ? US_LOW_RISK : US_INTERMEDIATE_RISK,
      `${lesion}, ${us_shadowing === "broad_diffuse" ? "with" : "without"} shadowing`, true);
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

function unilocularMRIWithoutSolid({ mri_finding, mri_nonphysiologic_wall, mri_nonsimple_fluid }) {
  if (!["none", "smooth"].includes(mri_nonphysiologic_wall)) {
    return { Error: "Characterize wall enhancement before assigning an MRI score to this unilocular cyst." };
  }
  const needsFluidType = mri_finding === "unilocular_nonsimple_nonlipid" && mri_nonphysiologic_wall === "smooth";
  if (needsFluidType && !["endometriotic", "proteinaceous_hemorrhagic_mucinous"].includes(mri_nonsimple_fluid)) {
    return { Error: "Characterize the non-simple fluid before assigning an MRI score to this smooth enhancing cyst." };
  }
  const lowRisk = needsFluidType && mri_nonsimple_fluid === "proteinaceous_hemorrhagic_mucinous";
  return {
    "O-RADS Category": lowRisk ? "O-RADS MRI 3 - Low Risk" : "O-RADS MRI 2 - Almost Certainly Benign",
    Lesion: `Nonphysiologic unilocular cyst with ${mri_nonphysiologic_wall === "none" ? "no wall enhancement" : "smooth wall enhancement"} and no enhancing solid tissue`,
    _severity: lowRisk ? "warning" : "success",
  };
}

function computeORADSMRI(vals) {
  const {
    mri_finding = "",
    mri_solid_tissue = "",
    mri_lipid_solid = "",
  } = vals;

  if (!mri_finding) {
    return { Error: "Please select the primary MRI finding." };
  }

  if (mri_finding === "paraovarian") {
    const pattern = MRI_EXTRAOVARIAN_PATTERNS.find(({ value }) => value === vals.mri_extraovarian_pattern);
    if (!pattern) {
      return { Error: "Confirm an eligible paraovarian or tubal pattern, including the fluid, wall or folds and absence of enhancing solid tissue." };
    }
    return {
      "O-RADS Category": pattern.score === 2 ? "O-RADS MRI 2 - Almost Certainly Benign" : "O-RADS MRI 3 - Low Risk",
      Lesion: `${pattern.label}; no enhancing solid tissue`,
      _severity: pattern.score === 2 ? "success" : "warning",
    };
  }

  if (mri_finding === "unilocular_simple_no_solid") {
    return unilocularMRIWithoutSolid(vals);
  }

  const cystic = MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(mri_finding);
  if (mri_finding === "nonlipid_enhancing_dark_t2_dwi" || (cystic && mri_solid_tissue === "dark_t2_dwi")) {
    return {
      "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
      Lesion: "All enhancing solid tissue is homogeneously dark on T2 and high-b-value DWI.",
      _severity: "success",
    };
  }
  if (cystic && !["none", "enhancing_non_dark"].includes(mri_solid_tissue)) {
    return { Error: "Characterize the enhancing solid tissue on T2 and high-b-value DWI, or select None." };
  }

  // Unilocular non-simple
  if (mri_finding === "unilocular_nonsimple_nonlipid") {
    if (mri_solid_tissue === "none") {
      return unilocularMRIWithoutSolid(vals);
    }
    return classifyEnhancement(vals, "Unilocular with solid tissue");
  }

  // Multilocular
  if (mri_finding === "multilocular_nonlipid") {
    if (mri_solid_tissue === "none") {
      if (vals.mri_multilocular_pattern !== "nonlipid_smooth_enhancing") {
        return { Error: "Confirm a multilocular cyst without lipid, with smooth enhancing wall and septa, before assigning an MRI score." };
      }
      return {
        "O-RADS Category": "O-RADS MRI 3 - Low Risk",
        Lesion: "Multilocular cyst without lipid or enhancing solid tissue, with smooth enhancing wall and septa",
        _severity: "warning",
      };
    }
    return classifyEnhancement(vals, "Multilocular with solid tissue");
  }

  // Lipid-containing (dermoid)
  if (mri_finding === "macroscopic_lipid") {
    if (mri_lipid_solid === "none_or_minimal_rokitansky") {
      return {
        "O-RADS Category": "O-RADS MRI 2 - Almost Certainly Benign",
        Lesion: "Lipid-containing lesion without enhancing solid tissue or with only minimal Rokitansky nodule enhancement",
        _severity: "success",
      };
    }
    if (mri_lipid_solid !== "present") {
      return { Error: "Characterize enhancing solid tissue in the lipid-containing lesion before assigning an MRI score." };
    }
    return {
      "O-RADS Category": "O-RADS MRI 4 - Intermediate Risk",
      Lesion: "Lipid-containing lesion with large-volume enhancing solid tissue",
      _severity: "danger",
    };
  }

  // Enhancing solid tissue
  if (mri_finding === "nonlipid_solid_enhancing") {
    return classifyEnhancement(vals, "Enhancing solid tissue");
  }

  return { Error: "Unable to classify MRI finding." };
}

function classifyEnhancement(vals, lesionDesc) {
  if (hasMixedAcquisitions(vals)) {
    return { Error: "Reconcile the DCE and non-DCE acquisition data before grading enhancement." };
  }
  if (vals.mri_protocol === "acr_non_dce") {
    if (!hasTimedNonDCEPhase(vals)) {
      return { Error: "The separate non-DCE tissue criterion requires a phase at 30–40 seconds after the end of injection." };
    }
    const comparison = vals.mri_nondce_comparison;
    if (vals.mri_nondce_reference !== "adequate_on_timed_phase" || !MRI_ORDERED_COMPARISONS.includes(comparison)) {
      return { Error: "Confirm an adequate outer myometrium reference on the timed non-DCE phase and measure the tissue enhancement relative to it." };
    }
    const relative = { below: "less than", equal: "equal to", above: "greater than" }[comparison];
    const lesion = { Lesion: `${lesionDesc}, non-DCE enhancement ${relative} outer myometrium at ${vals.mri_nondce_delay_s} seconds` };
    return comparison === "above" ? mriHighRisk(lesion)
      : { "O-RADS Category": "O-RADS MRI 4 - Intermediate Risk", ...lesion, _severity: "danger" };
  }
  if (!usesDCE(vals)) {
    return { Error: "Confirm DCE or the separate timed non-DCE acquisition before grading enhancing solid tissue." };
  }
  const { mri_tic: tic, mri_myometrial_reference, mri_tic_slope } = vals;
  if (!hasAdequateDCEInterval(vals)) {
    return { Error: "TIC scoring requires a known DCE acquisition interval greater than zero and no more than 15 seconds. Consult the ACR MRI assessment table for the separate non-DCE criteria when applicable." };
  }
  if (tic === "unavailable") {
    return { Error: "A TIC-based score requires an interpretable dynamic contrast-enhanced MRI curve. Consult the ACR MRI assessment table for the separate non-DCE criteria when applicable." };
  }
  if (!["gradual_no_shoulder", "shoulder_plateau"].includes(tic)) {
    return { Error: "Select the time-intensity curve for the enhancing solid tissue." };
  }

  if (tic === "gradual_no_shoulder") {
    if (mri_myometrial_reference !== "uterus_absent") {
      if (mri_myometrial_reference !== "available") {
        return { Error: "Confirm an adequate outer myometrium reference or absence of the uterus before interpreting the gradual curve." };
      }
      if (mri_tic_slope !== "below") {
        return { Error: "Confirm that the initial enhancement slope is slower than the outer myometrium before assigning a low-risk TIC." };
      }
    }
    return {
      "O-RADS Category": "O-RADS MRI 3 - Low Risk",
      Lesion: `${lesionDesc}, low-risk TIC (${mri_myometrial_reference === "uterus_absent" ? "uterus absent, gradual rise without a shoulder or plateau" : "gradual rise without a shoulder or plateau, slower than the outer myometrium"})`,
      _severity: "warning",
    };
  }
  if (mri_myometrial_reference !== "available") {
    return { Error: "Distinguishing intermediate from high risk for a curve with a shoulder and plateau requires an adequate outer myometrium reference." };
  }
  if (!["below", "equal", "above"].includes(mri_tic_slope)) {
    return { Error: "Determine the initial enhancement slope relative to the outer myometrium before assigning a TIC-based score." };
  }
  if (mri_tic_slope !== "above") {
    return {
      "O-RADS Category": "O-RADS MRI 4 - Intermediate Risk",
      Lesion: `${lesionDesc}, intermediate-risk TIC`,
      _severity: "danger",
    };
  }
  return mriHighRisk({ Lesion: `${lesionDesc}, high-risk TIC` });
}
