const MRI_ORDERED_COMPARISONS = ["below", "equal", "above"];
const MRI_HIGH_RISK = "O-RADS MRI 5 - High Risk";
const MRI_POSITIVE_PERITONEUM = "Peritoneal disease is present (peritoneal, mesenteric or omental nodules or irregular thickening).";
const MRI_FINDINGS_REQUIRING_TARGET = new Set(["unilocular_simple_no_solid", "unilocular_nonsimple_nonlipid", "paraovarian"]);
const MRI_CYSTIC_SOLID_TISSUE_FINDINGS = new Set(["unilocular_nonsimple_nonlipid", "multilocular_nonlipid"]);
const MRI_EXTRAOVARIAN_PATTERNS = [
  { value: "paraovarian_thin_smooth", label: "Paraovarian cyst, any fluid, thin smooth wall with or without enhancement", score: 2 },
  { value: "tubal_simple_thin", label: "Dilated tube, simple fluid, enhancement of the thin smooth wall or endosalpingeal folds", score: 2 },
  { value: "tubal_nonsimple_thin", label: "Dilated tube, non-simple fluid, thin wall or folds", score: 3 },
  { value: "tubal_simple_thick", label: "Dilated tube, simple fluid, thick smooth wall or folds", score: 3 },
];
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

export const mriFields = [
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
];

export function clearMRIExam({ peritoneal }) {
  return ["mri_target", ...MRI_EXAM_FIELDS, ...(peritoneal === "mri_nodules_or_thickening" ? [] : ["peritoneal"])];
}

function peritonealAssessment(answer) {
  if (!answer || answer === "uncertain") return answer;
  if (answer === "mri_no_nodules_or_thickening") return "none";
  if (answer === "mri_nodules_or_thickening") return "present";
  return "unconfirmed";
}

function peritonealObservation(peritoneal) {
  if (peritoneal === "unconfirmed") return "Reconfirm the peritoneal findings using the current MRI criteria.";
  return peritoneal === "present" ? MRI_POSITIVE_PERITONEUM : "";
}

function assessmentError(reason, peritoneal, discrepancy = "") {
  return { Error: [peritonealObservation(peritoneal), reason, discrepancy].filter(Boolean).join(" ") };
}

const legacyFindings = {
  unilocular_simple: "Confirm the simple-fluid unilocular cyst has no enhancing solid tissue or select the appropriate enhancing-tissue finding.",
  lipid: "Confirm macroscopic lipid before selecting the lipid-containing lesion pathway.",
};

export function assessMRIExam(vals) {
  const peritoneal = peritonealAssessment(vals.peritoneal);
  const anatomyConflict = mriReferenceAnatomyConflict(vals);
  if (vals.study_complete === "no") {
    const observation = peritonealObservation(peritoneal);
    return {
      "O-RADS Category": "O-RADS MRI 0 - Incomplete",
      Management: "Additional imaging required for complete evaluation",
      ...(observation && { "Peritoneal findings": observation }),
      ...(anatomyConflict && { "Enhancement findings": anatomyConflict }),
      _severity: "info",
    };
  }
  if (vals.study_complete !== "yes") return assessmentError("Please select exam completeness.", peritoneal, anatomyConflict);
  const scope = mriScopeError(vals, peritoneal);
  if (scope) return assessmentError(scope, peritoneal, anatomyConflict);
  const finding = vals.mri_finding;
  const { opts } = mriFields.find(({ id }) => id === "mri_finding");
  if (!opts.some(({ value }) => value === finding)) {
    const reason = Object.hasOwn(legacyFindings, finding) ? legacyFindings[finding] : "Please select the primary MRI finding.";
    return assessmentError(reason, peritoneal, anatomyConflict);
  }
  return reportMRIPPV(vals, assessMRI(vals, peritoneal, anatomyConflict));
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
    if (conflict) return assessmentError(conflict, peritoneal);
    if (peritoneal === "present") {
      return assessmentError("No nonphysiologic adnexal lesion was identified. Evaluate the peritoneal abnormality and its origin before assigning an adnexal risk score.", peritoneal);
    }
    if (peritoneal !== "none") {
      return assessmentError(peritoneal === "unconfirmed" ? "There is no confirmed nonphysiologic adnexal lesion." : "Clarify the peritoneal findings before reporting a normal MRI assessment.", peritoneal);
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
    return assessmentError(conflict ? `${reason} ${conflict}` : reason, peritoneal);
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
    if (curveConflict) return assessmentError(conflict, peritoneal);
    const lesion = MRI_CYSTIC_SOLID_TISSUE_FINDINGS.has(finding) ? "Nonlipid cyst with enhancing solid tissue" : "Enhancing solid tissue";
    const enhancement = tissueUncontested && usesMRITIC(vals) ? classifyEnhancement(vals, lesion) : null;
    if (enhancement?.["O-RADS Category"] !== MRI_HIGH_RISK) return assessmentError(conflict, peritoneal);
    baseline = { ...enhancement, "Lesion morphology": conflict };
  } else {
    baseline = computeORADSMRI(vals);
  }
  if (baseline.Error) return assessmentError(baseline.Error, peritoneal);
  if (referenceConflict) baseline = { ...baseline, "Enhancement findings": referenceConflict };
  if (peritoneal === "none") return baseline;
  const qualifier = peritoneal === "uncertain" ? "Uncertain" : peritoneal === "unconfirmed" ? "Unconfirmed" : "Unassessed";
  if (baseline["O-RADS Category"] === MRI_HIGH_RISK) {
    return { ...baseline, "Peritoneal findings": `${qualifier}. The lesion independently meets category 5 criteria.` };
  }
  return assessmentError(peritoneal === "unconfirmed" ? "" : `${qualifier} peritoneal findings. Clarify the peritoneal findings before assigning an MRI score.`, peritoneal);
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
