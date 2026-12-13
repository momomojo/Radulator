/**
 * O-RADS Calculator
 *
 * Ovarian-Adnexal Reporting and Data System for ultrasound and MRI.
 * Standardized risk stratification of adnexal lesions.
 *
 * Primary Sources:
 * - Andreotti RF, et al. Radiology. 2020 (O-RADS US)
 * - Thomassin-Naggara I, et al. Radiology. 2022 (O-RADS MRI)
 * - ACR O-RADS Resources
 */

import { isClassicUS, menopauseFallbackAt50, positiveNumber } from "./orads-us-inputs.js";
import {
  classicConfirmationField,
  classicFieldIds,
  classicManagementFields,
  classicMenopauseFields,
  classicSubtypeFields,
  clearClassicConfirmationOnChange,
  showsClassicSize,
} from "./orads-us-classic-benign.js";
import { confirmedCystTissue } from "./orads-us-cyst-tissue.js";
import {
  assessReclassifiedUS,
  canSelectClassicPlan,
  assessSimpleOvarianCyst,
  classicCombinedPeritoneal,
  confirmedSimpleMorphologyCode,
  currentUSLesionNumber,
  hasClearFluidAssessment,
  hasConfirmedSimpleAssessment,
  hasLegacyUSFinding,
  hasScopeToReview,
  hasUSExamContext,
  identifyUSLesion,
  isExpectedUnseenOvary,
  isReclassifiedUS,
  isSimpleFinding,
  isSimpleUS,
  keepsUnnumberedSizeTarget,
  lesionNumber,
  lesionNumberInUse,
  menopauseRule,
  resolvedScope,
  retainNumberedSizeDecision,
  retainUSExamContext,
  retainUSFindingContext,
  retainUSLesionFinding,
  retainUSStudyContext,
  scopeDescriptorApplies,
  scopeDescriptorIds,
  scopeReviewContext,
  simpleApplicability,
  simpleMorphology,
  simplePeritonealFields,
  technicalScopeResolution,
  usesScopedUSExam,
} from "./orads-simple-ovarian-cyst.js";

const cystDescriptors = scopeDescriptorIds;
const priorLesionFindings = "us_prior_lesion_findings";
const genericUnilocularRow = "us_unilocular_management_row";
const newLesionFields = ["us_finding", "us_simple_applicability", simpleMorphology.id, genericUnilocularRow, ...classicFieldIds, ...cystDescriptors];
const legacyUSDescriptors = vals => vals.modality === "us" && !isSimpleUS(vals) && !isClassicUS(vals) && !hasUSExamContext(vals);
const legacyUSScope = { "Ultrasound scope": "Legacy ultrasound pathway. Use the ACR O-RADS US v2022 assessment table to confirm the category and management." };
const classicPeritonealAlert = {
  Assessment: "Lesion assessment pending clarification of peritoneal findings",
  "Legacy high-risk alert": "O-RADS US 5 - High Risk",
  "Critical Finding": "The legacy combined answer records ascites, peritoneal nodularity, or both. Confirm whether each finding meets ACR criteria, evaluate other causes, and establish attribution before using this observation to assign O-RADS US 5 to a lesion. Assess the current lesion from its documented morphology and findings.",
  Management: "Referral to gynecologic oncologist",
};
const hasClassicPeritonealHistory = vals => vals.modality === "us" && vals.us_peritoneal === classicCombinedPeritoneal;
function classicPeritonealReview(vals) {
  // The combined answer belongs to the examination, even when a different target is selected.
  const fluidClear = hasClearFluidAssessment(vals);
  if (!fluidClear && vals.us_ascites !== "qualifying_unexplained") return "";
  const nodules = vals.us_peritoneal_nodules;
  if (nodules === "lesion_attributed") {
    const source = lesionNumber(vals.us_nodule_target);
    return source ? `The earlier combined entry was clarified. Peritoneal nodules are attributed to lesion #${source}. Arrange specialist clinical and imaging review of the nodules together with that lesion.` : "";
  }
  if (nodules !== "unexplained" && !["none", "other_cause"].includes(nodules)) return "";
  return fluidClear && nodules !== "unexplained"
    ? "The earlier combined entry was corrected after separate review. No unexplained qualifying finding from that entry remains."
    : "The earlier combined entry was clarified. Investigate other causes of the unexplained peritoneal findings and assess each lesion with the current findings.";
}

function keepClassicPeritonealReview(vals, report) {
  if (!hasClassicPeritonealHistory(vals)) return report;
  const review = classicPeritonealReview(vals);
  if (review) return { ...report, "Earlier combined finding review": review };
  return {
    ...report,
    "Legacy high-risk alert": classicPeritonealAlert["Legacy high-risk alert"],
    "Critical Finding": classicPeritonealAlert["Critical Finding"],
    Management: [report.Management, "Retain the earlier referral to a gynecologic oncologist while the combined finding is clarified. Verify the source before attributing this referral to the currently selected lesion."].filter(Boolean).join(" "),
    _severity: "danger",
  };
}

const menopauseApplies = vals => isSimpleUS(vals) || isClassicUS(vals);
const canNumberUSLesion = vals => vals.modality === "us" &&
  (usesScopedUSExam(vals) || isClassicUS(vals) || hasUSExamContext(vals) || Boolean(vals.us_lesion_number));
const needsFirstLesionAction = vals => canNumberUSLesion(vals) && !currentUSLesionNumber(vals) &&
  Boolean(vals.us_finding || vals.us_simple_applicability ||
    cystDescriptors.some(id => vals[id] !== undefined && vals[id] !== null && vals[id] !== ""));
const proposedNumberInUse = vals => lesionNumberInUse(vals, vals.us_first_lesion_number);

// A confirmed nodule association describes one lesion as documented on imaging.
const descriptorChanged = (vals, id, next) => scopeDescriptorApplies(vals, id) &&
  !(id === "us_size" && positiveNumber(vals[id]) === positiveNumber(next)) &&
  String(vals[id] ?? "") !== String(next ?? "");
const newUnnumberedContext = (vals, id, next) => !lesionNumber(vals.us_lesion_number) && vals[id] && descriptorChanged(vals, id, next) &&
  hasScopeToReview(vals) && !(id === "us_size" && keepsUnnumberedSizeTarget(vals));
const invalidatesSimpleMorphology = (vals, id) => id !== "us_size" || (!lesionNumber(vals.us_lesion_number) && vals.us_size);
const keepDescriptorHistory = id => (vals, next) => {
  if (!descriptorChanged(vals, id, next)) return;
  const context = newUnnumberedContext(vals, id, next) ? retainUSExamContext(vals, true) : undefined;
  const losesDiameter = id === "us_size" && !Number.isFinite(positiveNumber(next));
  return (invalidatesSimpleMorphology(vals, id) || losesDiameter) && hasConfirmedSimpleAssessment(vals)
    ? retainFindingWithContext(vals, context || {}) : context;
};
const clearOnDescriptorChange = id => (vals, next) => {
  if (!descriptorChanged(vals, id, next)) return [];
  const number = lesionNumber(vals.us_lesion_number);
  const source = lesionNumber(vals.us_nodule_target);
  const clear = [genericUnilocularRow];
  if (invalidatesSimpleMorphology(vals, id)) clear.push(simpleMorphology.id);
  if (source && number === source && id !== "us_size") clear.push("us_nodule_target");
  const keepsScope = id === "us_size" && retainNumberedSizeDecision(vals, next);
  if (newUnnumberedContext(vals, id, next) || (vals[id] && resolvedScope(vals.us_simple_applicability) && !keepsScope)) {
    clear.push("us_simple_applicability", "us_scope_decision_target");
  }
  return clear.filter(key => vals[key]);
};

function clearOnPrimaryChange(vals, next) {
  const wasScoped = isSimpleFinding(vals.us_finding) || hasUSExamContext(vals);
  if (vals.us_finding === next) return [];
  if (!wasScoped && !isSimpleFinding(next)) {
    return vals.us_finding === "classic_benign" || next === "classic_benign" ? [...classicFieldIds, ...cystDescriptors] : [];
  }
  // The scoped observations belong to the same US exam and survive a change of lesion description.
  // Earlier combined answers remain available as history in the scoped assessment.
  const scoped = ["us_simple_applicability", simpleMorphology.id, genericUnilocularRow, ...classicFieldIds];
  if (!isSimpleFinding(next)) return [...scoped, ...cystDescriptors];
  const descriptors = vals.us_finding === "simple_cyst" ? cystDescriptors.filter(id => id !== "us_size") : cystDescriptors;
  return [...scoped, ...descriptors];
}

// Qualifiers supplied by a documented reassessment are more specific than the legacy yes/no field.
const documentedShadowing = new Map([
  ["broad_diffuse", "Broad or diffuse acoustic shadowing"],
  ["edge_only", "Refractive edge artifact only"],
  ["uncertain", "Uncertain between broad or diffuse shadowing and edge artifact"],
]);

function lesionDescription(vals) {
  const description = ORADS.fields.flatMap(field => {
    const value = vals[field.id];
    if (!value || (field.id !== "us_finding" && !cystDescriptors.includes(field.id))) return [];
    if (field.id === "us_size") {
      const diameter = positiveNumber(value);
      return Number.isFinite(diameter) ? [`${diameter} cm`] : [];
    }
    const code = String(value);
    if (field.id === "us_shadowing" && documentedShadowing.has(code)) return [documentedShadowing.get(code)];
    const localizedScore = field.id === "us_color_score" && /^lesion_[1-4]$/.test(code);
    const option = field.opts.find(item => item.value === (localizedScore ? code.slice(-1) : code)) ||
      (field.id === "us_solid_component" && confirmedCystTissue.find(item => item.value === code));
    if (!option) return [];
    if (field.id === "us_finding") {
      return [value === "simple_ovarian_cyst" && vals.us_simple_morphology === confirmedSimpleMorphologyCode
        ? "Confirmed simple ovarian cyst" : option.label];
    }
    const earlier = (field.id === "us_solid_component" && ["papillary_1_3", "papillary_4_plus", "solid"].includes(value)) ||
      (field.id === "us_color_score" && /^[1-4]$/.test(value));
    return [`${earlier ? "Earlier " : ""}${field.label}: ${option.label}${localizedScore ? " within the lesion" : ""}`];
  });
  if (vals.us_finding === "simple_cyst") description.unshift("Earlier simple cyst description (ovarian origin and simple features unconfirmed)");
  if (vals.us_finding === "simple_ovarian_cyst") {
    if (vals.us_simple_morphology === confirmedSimpleMorphologyCode) description.push("No complete or incomplete septations");
    if (vals.us_simple_morphology === "septations_present") description.push("Complete or incomplete septations recorded");
    if (vals.us_simple_morphology === "septations_uncertain") description.push("Septations could not be reliably assessed");
  }
  if (vals.us_unilocular_management_row === "generic_confirmed") description.push("Generic unilocular cyst row was confirmed");
  if (vals.us_unilocular_management_row === "classic_possible") description.push("Typical benign diagnosis was possible or the applicable row was uncertain");
  return description.join(". ");
}

function retainOnPrimaryChange(vals, next) {
  if (vals.us_finding === next) return;
  // Only a preceding legacy pathway can have made a combined high-risk referral.
  if (next === "classic_benign" && legacyUSDescriptors(vals) && ["unilocular", "multilocular", "solid"].includes(vals.us_finding) &&
    ["present", "yes"].includes(vals.peritoneal)) return { peritoneal: "", us_peritoneal: classicCombinedPeritoneal };
  if (isSimpleFinding(vals.us_finding) || isSimpleFinding(next) || hasUSExamContext(vals)) {
    return retainFindingWithContext(vals, retainUSFindingContext(vals, next));
  }
}

function retainOnStudyChange(vals, next) {
  if (vals.modality !== "us" || vals.study_complete === next) return;
  if (vals.study_complete !== "no" && vals.study_complete !== "us_simple_technical" &&
    next !== "us_simple_technical" && !hasUSExamContext(vals) && !isSimpleUS(vals)) return;
  const context = retainUSStudyContext(vals, next);
  return vals.study_complete === "yes" && next === "us_simple_technical" ? retainFindingWithContext(vals, context) : context;
}

function retainFindingWithContext(vals, context) {
  return vals.study_complete === "yes" && vals.us_finding
    ? { ...context, [priorLesionFindings]: retainUSLesionFinding(vals, lesionDescription(vals)) }
    : context;
}

function changeUSLesionNumber(vals, next, action) {
  const updates = identifyUSLesion(vals, next, action);
  if (!updates || action === "assign_current") return updates;
  return retainFindingWithContext(vals, updates);
}

export const ORADS = {
  id: "orads",
  category: "Women's Imaging",
  name: "ACR O-RADS",
  desc: "Ovarian-Adnexal Reporting and Data System for US and MRI",
  guidelineVersion: "ACR O-RADS US v2022 (simple ovarian cysts and classic benign lesions)",
  keywords: ["ovarian", "ovary", "adnexal", "ovarian mass", "cyst"],
  tags: ["Women's Imaging", "Radiology", "Oncology"],
  metaDesc:
    "Free O-RADS Calculator. ACR risk stratification for ovarian/adnexal lesions using ultrasound or MRI with malignancy risk and management recommendations.",

  info: {
    text: `O-RADS (Ovarian-Adnexal Reporting and Data System) is the ACR standardized system for risk-stratifying adnexal lesions.

ULTRASOUND:
This calculator applies the ACR O-RADS US v2022 table to confirmed simple ovarian cysts and typical classic benign lesions in the dedicated pathways. Other fresh ultrasound assessments use legacy calculator rules. Confirm those categories and recommendations using the current ACR assessment table.

ACR O-RADS US v2022 categories:
• Category 0: Technical limitations prevent characterization of the target, including an expected ovary that cannot be visualized.
• Category 1: Normal ovary without a lesion at either menopausal status, or an appropriate physiologic follicle or corpus luteum in a premenopausal patient.
• Category 2: Almost certainly benign (<1% malignancy)
• Category 3: Low risk (1% to <10% malignancy)
• Category 4: Intermediate risk (10% to <50% malignancy)
• Category 5: High risk (≥50% malignancy)

MRI (O-RADS MRI):
• Category 0: Incomplete examination
• Category 1: Normal ovaries
• Category 2: Almost certainly benign (<0.5% PPV)
• Category 3: Low risk (~5% PPV)
• Category 4: Intermediate risk (~50% PPV)
• Category 5: High risk (~90% PPV)

Key concepts:
• US uses color score (1-4) for vascularity assessment
• MRI uses time-intensity curves (TIC) for solid tissue
• Solid tissue must be enhancing (not clot, fat, or debris)
• With simple ovarian cyst or typical classic benign morphology, otherwise unexplained ascites or peritoneal nodules upgrade US 3 to US 5. With US 1 or 2 morphology, investigate other causes. Confirm nodule attribution before final grading and obtain specialist review for nodules attributed to a benign-appearing cyst.`,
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
      clearOnChange: (vals, next) => {
        if (vals.modality === next) return [];
        if (isSimpleFinding(vals.us_finding) || usesScopedUSExam(vals) || hasUSExamContext(vals) || vals.us_ascites || vals.us_peritoneal_nodules || vals.us_nodule_target || vals.us_exam_context || vals.us_scope_history || vals.us_scope_decision_target || vals.us_unnumbered_context || vals[priorLesionFindings]) return [...ORADS.fields.map(({ id }) => id), "us_peritoneal", "us_exam_context", "us_scope_history", "us_scope_decision_target", "us_unnumbered_context", "us_technical_target_kind", priorLesionFindings, genericUnilocularRow];
        if (isClassicUS(vals)) return ["us_finding", "us_size", "us_simple_age", ...classicFieldIds, "peritoneal", "us_peritoneal"];
        return vals.peritoneal || vals.us_peritoneal ? ["peritoneal", "us_peritoneal"] : [];
      },
      opts: [
        { value: "us", label: "Ultrasound (O-RADS US)" },
        { value: "mri", label: "MRI (O-RADS MRI)" },
      ],
    },

    // STUDY COMPLETE
    {
      id: "study_complete",
      updatesOnChange: retainOnStudyChange,
      label: "Study Complete/Diagnostic",
      type: "radio",
      clearOnChange: (vals, next) => {
        if (vals.modality !== "us" || vals.study_complete === next) return [];
        if (["no", "us_simple_technical"].includes(vals.study_complete) && next === "yes") return newLesionFields;
        const clear = next === "us_simple_technical" ? [...newLesionFields] : [];
        if (resolvedScope(vals.us_simple_applicability) || (!lesionNumber(vals.us_lesion_number) && hasScopeToReview(vals))) clear.push("us_simple_applicability");
        return clear;
      },
      opts: [
        { value: "yes", label: "Yes - Complete evaluation" },
        { value: "no", label: "No - Incomplete (Category 0)", showIf: vals => vals.modality === "mri" },
        { value: "us_simple_technical", label: "Technical factors prevent characterization of an ovarian or tubal lesion (including suspected involvement) or a paraovarian cyst, or an ovary expected for this indication cannot be visualized", showIf: vals => vals.modality === "us" },
      ],
    },

    // ========== ULTRASOUND FIELDS ==========
    {
      updatesOnChange: (vals, next) => changeUSLesionNumber(vals, next, needsFirstLesionAction(vals) ? "new_target" : undefined),
      id: "us_lesion_number", label: "Lesion number on this ultrasound examination", type: "number", min: 1, step: 1,
      subLabel: "Use a different positive whole number for each lesion. Changing a lesion’s number starts a separate assessment and clears its details. The exam’s ascites and nodules are retained.",
      showIf: vals => canNumberUSLesion(vals) && !needsFirstLesionAction(vals),
      clearOnChange: (vals, next) => {
        const previous = lesionNumber(vals.us_lesion_number);
        if (previous === lesionNumber(next)) return [];
        return [...(previous || needsFirstLesionAction(vals) ? newLesionFields : []), "us_first_lesion_number", "us_first_lesion_action"];
      },
    },
    {
      id: "us_first_lesion_number", label: "Lesion number on this ultrasound examination", type: "number", min: 1, step: 1,
      subLabel: "Use an unused positive whole number to keep this lesion’s details. Reopen an earlier number to start its assessment again.",
      showIf: needsFirstLesionAction,
      clearOnChange: ["us_first_lesion_action"],
    },
    {
      id: "us_lesion_number_in_use", label: "Lesion number already in use", type: "derived",
      showIf: vals => needsFirstLesionAction(vals) && proposedNumberInUse(vals),
      derive: vals => `Lesion #${lesionNumber(vals.us_first_lesion_number)} is already in use. Enter an unused number to keep the current lesion’s details, or return to the earlier target and reassess it.`,
    },
    {
      id: "us_first_lesion_action", label: "Which lesion does this number identify?", type: "radio",
      showIf: vals => needsFirstLesionAction(vals) && Boolean(lesionNumber(vals.us_first_lesion_number)),
      opts: [
        { value: "assign_current", label: "Number the current lesion and keep its entered details", showIf: vals => !isExpectedUnseenOvary(vals) && !proposedNumberInUse(vals) },
        { value: "new_target", label: "Start a different lesion and clear the current lesion’s details", showIf: vals => !proposedNumberInUse(vals) },
        { value: "new_target", label: "Return to the earlier lesion and clear the current lesion’s details", showIf: proposedNumberInUse },
      ],
      clearOnChange: (vals, action) => action === "new_target" && needsFirstLesionAction(vals) &&
        lesionNumber(vals.us_first_lesion_number) ? newLesionFields : [],
      updatesOnChange: (vals, action) => {
        const number = lesionNumber(vals.us_first_lesion_number);
        if (!number || !needsFirstLesionAction(vals) || !["assign_current", "new_target"].includes(action)) return;
        const updates = changeUSLesionNumber(vals, number, action);
        if (updates) return { ...updates, us_lesion_number: String(number), us_first_lesion_number: "" };
      },
    },

    // MENOPAUSAL STATUS
    {
      id: "us_menopausal",
      label: "Menopausal Status",
      type: "radio",
      clearOnChange: (vals, next) => vals.us_menopausal !== next && menopauseApplies(vals)
        ? ["us_simple_age", ...classicMenopauseFields] : [],
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes" && (isClassicUS(vals) || !isReclassifiedUS(vals)),
      opts: [
        { value: "premenopausal", label: "Premenopausal" },
        { value: "postmenopausal", label: "Postmenopausal" },
        { value: "uncertain_or_uterus_absent", label: `Status uncertain or uterus surgically absent — enter age. ${menopauseRule}`, showIf: menopauseApplies },
      ],
    },

    {
      id: "us_simple_age", label: "Age in years for the ACR menopause criterion", type: "number", min: 0, step: "any",
      subLabel: "Use the patient's age at this examination.",
      clearOnChange: (vals, next) => (positiveNumber(vals.us_simple_age) > 50) !== (positiveNumber(next) > 50)
        ? classicMenopauseFields : clearClassicConfirmationOnChange("us_simple_age")(vals, next),
      showIf: vals => menopauseApplies(vals) && vals.study_complete === "yes" &&
        vals.us_menopausal === "uncertain_or_uterus_absent",
    },

    {
      id: "us_age_guidance",
      label: "How age affects the assessment",
      type: "derived",
      showIf: vals => menopauseApplies(vals) && vals.study_complete === "yes" &&
        vals.us_menopausal === "uncertain_or_uterus_absent" &&
        Number.isFinite(positiveNumber(vals.us_simple_age)),
      derive: vals => {
        const age = positiveNumber(vals.us_simple_age);
        if (age > 50) {
          if (isClassicUS(vals) && vals.us_classic_subtype === "hemorrhagic") {
            return age < 55
              ? "Use the early postmenopausal pathway when age is the fallback and is over 50 but under 55."
              : "Use the late postmenopausal pathway when age is the fallback and is 55 or older.";
          }
          return "Use the ACR postmenopausal pathway when age is the fallback.";
        }
        if (age < 50) return "Confirm menopausal status. Age alone has not established which pathway applies.";
        const decision = isSimpleUS(vals)
          ? "For example, a confirmed 3 cm simple ovarian cyst needs no surveillance in either row. At 5 cm, the premenopausal row needs no surveillance and the postmenopausal row calls for ultrasound in 12 months."
          : "Clarify menopausal status before choosing a menopause-specific classic benign management row. For a suspected hemorrhagic cyst, also clarify time since menopause.";
        return `${menopauseFallbackAt50} ${decision}`;
      },
    },

    // US FINDING TYPE
    {
      id: "us_finding",
      label: "Primary US Finding",
      type: "radio",
      clearOnChange: clearOnPrimaryChange,
      updatesOnChange: retainOnPrimaryChange,
      showIf: (vals) => vals.modality === "us" && vals.study_complete === "yes",
      opts: [
        {
          value: "normal",
          label: "Normal ovary / physiologic follicle or corpus luteum ≤3cm",
        },
        {
          value: "simple_ovarian_cyst",
          label: "Check for a simple ovarian cyst",
        },
        {
          value: "classic_benign",
          label: "Assess for a classic benign lesion",
        },
        { value: "unilocular", label: "Unilocular non-simple cyst" },
        { value: "multilocular", label: "Multilocular cyst" },
        { value: "solid", label: "Solid lesion" },
      ],
    },

    scopeReviewContext,
    {
      ...simpleApplicability,
      clearOnChange: (vals, next) => [
        ...simpleApplicability.clearOnChange(vals, next),
        ...(vals.us_classic_confirmation_plan && vals.us_simple_applicability !== next ? [classicConfirmationField.id] : []),
      ],
    },
    technicalScopeResolution,
    {
      ...simpleMorphology,
      updatesOnChange: (vals, next) => next !== confirmedSimpleMorphologyCode && hasConfirmedSimpleAssessment(vals)
        ? retainFindingWithContext(vals, {}) : undefined,
    },

    ...classicSubtypeFields,

    // US CYST SIZE
    {
      id: "us_size",
      updatesOnChange: (vals, next) => {
        const history = keepDescriptorHistory("us_size")(vals, next);
        if (!descriptorChanged(vals, "us_size", next)) return history;
        const stamp = retainNumberedSizeDecision(vals, next);
        return stamp ? { ...history, us_scope_decision_target: stamp } : history;
      },
      clearOnChange: (vals, next) => [
        ...clearOnDescriptorChange("us_size")(vals, next),
        ...clearClassicConfirmationOnChange("us_size")(vals, next),
      ],
      label: "Lesion Size (cm)",
      type: "number",
      subLabel: "Largest diameter in centimeters.",
      step: "any",
      showIf: (vals) =>
        (isSimpleUS(vals) && vals.study_complete === "yes") || showsClassicSize(vals) ||
        (legacyUSDescriptors(vals) && vals.us_finding && vals.us_finding !== "normal"),
    },

    ...classicManagementFields,

    // US INNER WALL (for cystic lesions)
    {
      id: "us_inner_wall",
      updatesOnChange: keepDescriptorHistory("us_inner_wall"),
      clearOnChange: clearOnDescriptorChange("us_inner_wall"),
      label: "Inner Wall/Septation Morphology",
      type: "radio",
      showIf: (vals) =>
        legacyUSDescriptors(vals) && ["unilocular", "multilocular"].includes(vals.us_finding),
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular" },
      ],
    },

    // US SOLID COMPONENT
    {
      id: "us_solid_component",
      updatesOnChange: keepDescriptorHistory("us_solid_component"),
      clearOnChange: clearOnDescriptorChange("us_solid_component"),
      label: "Solid Component (≥3mm)",
      type: "radio",
      showIf: (vals) =>
        legacyUSDescriptors(vals) && ["unilocular", "multilocular"].includes(vals.us_finding),
      opts: [
        { value: "none", label: "None" },
        { value: "papillary_1_3", label: "Papillary projections (1-3)" },
        { value: "papillary_4_plus", label: "Papillary projections (≥4)" },
        { value: "solid", label: "Solid component present" },
      ],
    },

    // US SOLID CONTOUR
    {
      id: "us_solid_contour",
      updatesOnChange: keepDescriptorHistory("us_solid_contour"),
      clearOnChange: clearOnDescriptorChange("us_solid_contour"),
      label: "Solid Lesion Outer Contour",
      type: "radio",
      showIf: (vals) => legacyUSDescriptors(vals) && vals.us_finding === "solid",
      opts: [
        { value: "smooth", label: "Smooth" },
        { value: "irregular", label: "Irregular" },
      ],
    },

    // US COLOR SCORE
    {
      id: "us_color_score",
      updatesOnChange: keepDescriptorHistory("us_color_score"),
      clearOnChange: clearOnDescriptorChange("us_color_score"),
      label: "Color Score (Doppler Vascularity)",
      type: "radio",
      showIf: (vals) =>
        legacyUSDescriptors(vals) &&
        (vals.us_finding === "multilocular" ||
          vals.us_finding === "solid" ||
          (vals.us_solid_component && vals.us_solid_component !== "none")),
      opts: ["No", "Minimal", "Moderate", "Very strong"].map((flow, i) =>
        ({ value: String(i + 1), label: `CS ${i + 1} - ${flow} flow` })),
    },

    // US ACOUSTIC SHADOWING (for solid)
    {
      id: "us_shadowing",
      updatesOnChange: keepDescriptorHistory("us_shadowing"),
      clearOnChange: clearOnDescriptorChange("us_shadowing"),
      label: "Acoustic Shadowing",
      type: "radio",
      showIf: (vals) =>
        legacyUSDescriptors(vals) &&
        vals.us_finding === "solid" &&
        vals.us_solid_contour === "smooth",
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

    {
      id: "us_classic_peritoneal_review",
      label: "Review the earlier combined ascites or nodules entry",
      type: "derived",
      showIf: hasClassicPeritonealHistory,
      derive: vals => classicPeritonealReview(vals) ||
        `${classicPeritonealAlert["Critical Finding"]} ${classicPeritonealAlert.Management}. Record the fluid and nodule findings separately below to correct or clarify the earlier entry.`,
    },
    ...simplePeritonealFields.map(field => ({
      ...field,
      clearOnChange: (vals, next) => [
        ...(field.clearOnChange?.(vals, next) || []),
        ...(vals.us_classic_confirmation_plan && !canSelectClassicPlan({ ...vals, [field.id]: next })
          ? [classicConfirmationField.id] : []),
      ],
    })),

    // ========== COMMON FIELD ==========
    // PERITONEAL FINDINGS
    {
      id: "peritoneal",
      label: "Peritoneal/Omental Findings",
      type: "radio",
      clearOnChange: clearClassicConfirmationOnChange("peritoneal"),
      showIf: (vals) =>
        vals.study_complete === "yes" &&
        vals.modality &&
        ((legacyUSDescriptors(vals) &&
          vals.us_finding &&
          vals.us_finding !== "normal") ||
          (vals.modality === "mri" &&
            vals.mri_finding &&
            vals.mri_finding !== "normal")),
      opts: [
        { value: "none", label: "None" },
        { value: "present", label: "Ascites and/or peritoneal nodularity" },
      ],
    },
    {
      ...classicConfirmationField,
      showIf: vals => classicConfirmationField.showIf(vals) && canSelectClassicPlan(vals),
    },
    {
      id: "us_classic_next_step",
      label: "Management based on the entries so far",
      type: "derived",
      showIf: vals => isClassicUS(vals) && vals.study_complete === "yes" && Boolean(vals.us_classic_subtype),
      derive: vals => ORADS.compute(vals).Management,
    },
  ],

  compute: (vals) => {
    const { modality = "", study_complete = "", peritoneal = "" } = vals;

    if (!modality) {
      return { Error: "Please select imaging modality (US or MRI)." };
    }

    const retainedUS = hasUSExamContext(vals) || peritoneal === "present" || peritoneal === "yes";
    if (usesScopedUSExam(vals) || (modality === "us" && !hasLegacyUSFinding(vals.us_finding) && retainedUS)) {
      return keepClassicPeritonealReview(vals, assessSimpleOvarianCyst(vals));
    }

    if (isClassicUS(vals) && study_complete !== "yes") return { Error: "Please confirm the study is diagnostic." };
    if (isClassicUS(vals) || hasUSExamContext(vals)) {
      return keepClassicPeritonealReview(vals, assessReclassifiedUS(vals, lesionDescription(vals)));
    }

    // Category 0: Incomplete
    if (study_complete === "no") {
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 0 - Incomplete`,
        Management: "Additional imaging required for complete evaluation",
        ...(modality === "us" && legacyUSScope),
        _severity: "info",
      };
    }

    // Peritoneal disease -> Category 5
    if (peritoneal === "present") {
      return {
        "O-RADS Category": `O-RADS ${modality.toUpperCase()} 5 - High Risk`,
        "Malignancy Risk": modality === "us" ? "≥50%" : "~90%",
        Management: "Referral to gynecologic oncologist",
        "Critical Finding":
          "Peritoneal disease (ascites/nodularity) indicates high malignancy risk",
        ...(modality === "us" && legacyUSScope),
        _severity: "danger",
      };
    }

    // ========== ULTRASOUND SCORING ==========
    if (modality === "us") {
      const result = computeORADSUS(vals);
      return result.Error ? result : { ...result, ...legacyUSScope };
    }

    // ========== MRI SCORING ==========
    if (modality === "mri") {
      return computeORADSMRI(vals);
    }

    return { Error: "Unable to compute O-RADS category." };
  },

  refs: [
    {
      t: "ACR O-RADS US v2022 assessment categories, page 1. Simple ovarian cysts and peritoneal findings.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf",
    },
    {
      t: "ACR O-RADS US v2022 assessment categories, page 2. Classic benign lesions.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf#page=2",
    },
    {
      t: "ACR O-RADS US v2022 Governing Concepts, items 1, 3 and 4. Applicability, separate lesion assessment and menopausal status.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Governing-Concepts.pdf",
    },
    {
      t: "ACR O-RADS US FAQ-216. Ascites and uterine position.",
      u: "https://radssupport.acr.org/support/solutions/articles/11000124644-lexicon-descriptors-and-definitions",
    },
    {
      t: "Andreotti RF, Timmerman D, Strachowski LM, et al. O-RADS US Risk Stratification and Management System. Radiology. 2020;294(1):168-185.",
      u: "https://pubmed.ncbi.nlm.nih.gov/31687921/",
    },
    {
      t: "Strachowski LM, Jha P, Phillips CH, et al. O-RADS US v2022: An Update. Radiology. 2023;308(3):e230685.",
      u: "https://pubmed.ncbi.nlm.nih.gov/37698472/",
    },
    {
      t: "Thomassin-Naggara I, Rockall A, Glanc P, et al. O-RADS MRI Risk Stratification System. Radiology. 2022;303(1):35-47.",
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

  if (!us_finding) {
    return { Error: "Please select the primary US finding." };
  }

  const size = parseFloat(us_size) || 0;
  const cs = parseInt(us_color_score) || 1;

  // Category 1: Normal
  if (us_finding === "normal") {
    return {
      "O-RADS Category": "O-RADS US 1 - Normal/Physiologic",
      "Malignancy Risk": "0%",
      Management: "No follow-up needed",
      _severity: "success",
    };
  }

  // Unilocular non-simple
  if (us_finding === "unilocular") {
    if (us_solid_component === "papillary_4_plus") {
      return {
        "O-RADS Category": "O-RADS US 5 - High Risk",
        "Malignancy Risk": "≥50%",
        Management: "Gynecologic oncologist referral",
        Lesion: "Unilocular cyst with ≥4 papillary projections",
        _severity: "danger",
      };
    }
    if (us_solid_component === "papillary_1_3") {
      return {
        "O-RADS Category": "O-RADS US 4 - Intermediate Risk",
        "Malignancy Risk": "10-50%",
        Management: "Gynecologist with gyn-oncology consultation",
        Lesion: "Unilocular cyst with 1-3 papillary projections",
        _severity: "danger",
      };
    }
    if (us_inner_wall === "irregular" || size > 10) {
      return {
        "O-RADS Category": "O-RADS US 3 - Low Risk",
        "Malignancy Risk": "1-10%",
        Management: "6-month follow-up US or gynecologist evaluation",
        Lesion: `Unilocular cyst, ${us_inner_wall} wall, ${size}cm`,
        _severity: "warning",
      };
    }
    return {
      "O-RADS Category": "O-RADS US 2 - Almost Certainly Benign",
      "Malignancy Risk": "<1%",
      Management: "Consider follow-up if symptomatic",
      Lesion: `Unilocular cyst with smooth wall, ${size}cm`,
      _severity: "success",
    };
  }

  // Multilocular
  if (us_finding === "multilocular") {
    if (
      us_solid_component === "solid" ||
      us_solid_component === "papillary_4_plus"
    ) {
      if (cs >= 3) {
        return {
          "O-RADS Category": "O-RADS US 5 - High Risk",
          "Malignancy Risk": "≥50%",
          Management: "Gynecologic oncologist referral",
          Lesion: `Multilocular with solid component, CS ${cs}`,
          _severity: "danger",
        };
      } else {
        return {
          "O-RADS Category": "O-RADS US 4 - Intermediate Risk",
          "Malignancy Risk": "10-50%",
          Management: "Gynecologist with gyn-oncology consultation",
          Lesion: `Multilocular with solid component, CS ${cs}`,
          _severity: "danger",
        };
      }
    }
    if (us_inner_wall === "irregular" || size >= 10 || cs === 4) {
      return {
        "O-RADS Category": "O-RADS US 4 - Intermediate Risk",
        "Malignancy Risk": "10-50%",
        Management: "Gynecologist with gyn-oncology consultation; MRI may help",
        Lesion: `Multilocular cyst, ${us_inner_wall} walls, ${size}cm, CS ${cs}`,
        _severity: "danger",
      };
    }
    return {
      "O-RADS Category": "O-RADS US 3 - Low Risk",
      "Malignancy Risk": "1-10%",
      Management: "6-month follow-up US",
      Lesion: `Multilocular cyst with smooth walls, ${size}cm, CS ${cs}`,
      _severity: "warning",
    };
  }

  // Solid
  if (us_finding === "solid") {
    if (us_solid_contour === "irregular") {
      return {
        "O-RADS Category": "O-RADS US 5 - High Risk",
        "Malignancy Risk": "≥50%",
        Management: "Gynecologic oncologist referral",
        Lesion: "Solid lesion with irregular contour",
        _severity: "danger",
      };
    }
    if (cs === 4) {
      return {
        "O-RADS Category": "O-RADS US 5 - High Risk",
        "Malignancy Risk": "≥50%",
        Management: "Gynecologic oncologist referral",
        Lesion: "Solid smooth lesion with CS 4",
        _severity: "danger",
      };
    }
    if (cs === 1 || (us_shadowing === "yes" && cs < 4)) {
      return {
        "O-RADS Category": "O-RADS US 3 - Low Risk",
        "Malignancy Risk": "1-10%",
        Management: "6-month follow-up; may represent fibroma",
        Lesion: `Solid smooth lesion, CS ${cs}${us_shadowing === "yes" ? ", shadowing" : ""}`,
        _severity: "warning",
      };
    }
    return {
      "O-RADS Category": "O-RADS US 4 - Intermediate Risk",
      "Malignancy Risk": "10-50%",
      Management: "MRI for further characterization; gynecologist referral",
      Lesion: `Solid smooth lesion, CS ${cs}`,
      _severity: "danger",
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
