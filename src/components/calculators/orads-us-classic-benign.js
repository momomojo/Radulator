import { isClassicUS, menopauseFallbackAt50, positiveNumber } from "./orads-us-inputs.js";

const subtypes = [
  { value: "hemorrhagic", label: "Hemorrhagic cyst", anatomy: "ovarian",
    features: "Unilocular ovarian cyst with no internal vascularity and a reticular fibrin pattern or a retractile clot with straight, concave or angular margins.", management: "Imaging depends on size and menopausal stage." },
  { value: "dermoid", label: "Dermoid cyst", anatomy: "ovarian",
    features: "Ovarian cystic lesion with up to 3 locules, no internal vascularity, and at least one of shadowing hyperechoic material, hyperechoic lines and dots, or floating echogenic spheres.", management: "Consider or recommend 12-month ultrasound depending on size for lesions under 10 cm." },
  { value: "endometrioma", label: "Endometrioma", anatomy: "ovarian",
    features: "Ovarian cystic lesion with up to 3 locules, no internal vascularity, homogeneous ground-glass echoes and smooth inner walls and septations. Peripheral punctate echogenic foci may be present.", management: "Postmenopausal diagnosis may require confirmation before surveillance." },
  { value: "paraovarian", label: "Paraovarian cyst", anatomy: "paraovarian",
    features: "Simple cyst separate from the ovary.", management: "Typical lesions need no imaging follow-up." },
  { value: "peritoneal_inclusion", label: "Peritoneal inclusion cyst", anatomy: "peritoneal",
    features: "Fluid collection that conforms to adjacent pelvic organs, with an ovary at its margin or suspended within it. Adhesions may form septations.", management: "Typical lesions need no imaging follow-up." },
  { value: "hydrosalpinx", label: "Hydrosalpinx", anatomy: "tubal",
    features: "Anechoic fluid-filled tubular structure, sometimes with incomplete septations or short rounded endosalpingeal folds.", management: "Typical lesions need no imaging follow-up." },
];

const classicPath = vals => isClassicUS(vals) && vals.study_complete === "yes";
const subtypeOf = vals => subtypes.find(({ value }) => value === vals.us_classic_subtype);
const isTypical = vals => vals.us_classic_confidence === "typical";
export const classicAnatomy = (subtype, confidence) => confidence === "typical"
  ? subtypes.find(option => option.value === subtype)?.anatomy : undefined;
export const showsClassicSize = vals => classicPath(vals) && classicAnatomy(vals.us_classic_subtype, vals.us_classic_confidence) === "ovarian";

const confirmationOptions = "Options to confirm include ultrasound in 2–3 months, evaluation by an ultrasound specialist if available, or MRI with an O-RADS MRI score.";
const stabilityFollowUp = "If stable, consider ultrasound at 24 months from the initial examination, then as clinically indicated.";
const endometriomaFollowUp = "If not surgically excised, follow up with ultrasound at 12 months from the initial examination.";
const recategorize = "Reassess with the interpreting clinician using other ACR O-RADS US lexicon descriptors and determine management from the reassessed morphology.";
const suggestivePlan = "If the ultrasound features are suggestive and the overall assessment remains uncertain, consider follow-up ultrasound within 3 months.";
const lateHemorrhagic = "A typical hemorrhagic cyst is not expected in late postmenopause.";
const postmenopausal = vals => vals.us_menopausal === "postmenopausal" ||
  (vals.us_menopausal === "uncertain_or_uterus_absent" && positiveNumber(vals.us_simple_age) > 50);
const hemorrhagicStage = vals => {
  if (vals.us_menopausal === "postmenopausal") return vals.us_classic_postmenopause;
  if (!postmenopausal(vals)) return;
  return positiveNumber(vals.us_simple_age) < 55 ? "early" : "late";
};
const suggestiveContext = vals => {
  if (vals.us_classic_subtype !== "hemorrhagic" || premenopausal(vals)) return "ordinary";
  const stage = hemorrhagicStage(vals);
  if (stage === "late") return "late";
  return stage === "early" ? "ordinary" : "uncertain";
};
const suggestiveGuidance = {
  ordinary: suggestivePlan,
  uncertain: `Clarify menopausal status and time since menopause. If premenopausal or less than 5 years postmenopausal, ${suggestivePlan} If 5 years or more postmenopausal, ${recategorize}`,
  late: `${lateHemorrhagic} ${recategorize}`,
};
const earlyLateRelevant = vals => classicPath(vals) && vals.us_classic_subtype === "hemorrhagic" &&
  ["typical", "suggestive"].includes(vals.us_classic_confidence) && vals.us_menopausal === "postmenopausal";
const initialExamRelevant = vals => classicPath(vals) && isTypical(vals) &&
  vals.us_classic_subtype === "endometrioma" && postmenopausal(vals) && positiveNumber(vals.us_size) <= 10;
const classicConfirmationId = "us_classic_confirmation_plan";
export const classicMenopauseFields = ["us_classic_postmenopause", "us_classic_endometrioma_exam", classicConfirmationId];
const classicDetails = ["us_classic_confidence", ...classicMenopauseFields];
export const classicFieldIds = ["us_classic_subtype", ...classicDetails];

export const classicSubtypeFields = [
  {
    id: "us_classic_entry_guidance",
    label: "Choosing a classic benign lesion subtype",
    type: "derived",
    showIf: vals => isClassicUS(vals) && vals.study_complete === "yes",
    derive: vals => {
      if (suggestiveContext(vals) === "late") return suggestiveGuidance.late;
      return "Management depends on the lesion type and its features. For example, a typical 8 cm hemorrhagic cyst before menopause needs ultrasound in 2–3 months. A typical 8 cm dermoid managed without excision needs ultrasound in 12 months.";
    },
  },
  {
    id: "us_classic_subtype",
    label: "Classic benign lesion subtype",
    subLabel: "Choose the subtype suggested by site and morphology. No internal vascularity in the ovarian rows allows flow in the wall or intervening septations.",
    type: "radio",
    showIf: classicPath,
    clearOnChange: (vals, next) => vals.us_classic_subtype !== next ? classicDetails : [],
    opts: subtypes.map(({ value, label, features, management }) => ({ value, label: `${label} — ${features} ${management}` })),
  },
  {
    id: "us_classic_confidence",
    label: "How well do the ultrasound findings match?",
    type: "radio",
    showIf: vals => classicPath(vals) && Boolean(subtypeOf(vals)),
    clearOnChange: (vals, next) => vals.us_classic_confidence !== next
      ? ["us_classic_endometrioma_exam", classicConfirmationId] : [],
    opts: [
      { value: "typical", label: "Confirmed typical features with no atypical features." },
      ...Object.entries(suggestiveGuidance).map(([context, guidance]) => ({
        value: "suggestive",
        label: `Suggestive features with an uncertain overall assessment. ${guidance}`,
        showIf: vals => suggestiveContext(vals) === context,
      })),
      { value: "atypical", label: "Atypical features on initial or follow-up imaging. Reassess with the other ultrasound lexicon descriptors." },
    ],
  },
];

export const classicManagementFields = [
  {
    id: "us_classic_postmenopause",
    label: "Years since menopause for suspected hemorrhagic cyst",
    type: "radio",
    showIf: earlyLateRelevant,
    clearOnChange: clearClassicConfirmationOnChange("us_classic_postmenopause"),
    opts: [
      { value: "early", label: "Early postmenopause, less than 5 years. For typical morphology under 10 cm, confirm the diagnosis." },
      { value: "late", label: `Late postmenopause, 5 years or more. ${lateHemorrhagic} Reassess using the ultrasound lexicon.` },
      { value: "uncertain", label: "Time since menopause uncertain. Clarify whether menopause began less than 5 years ago before applying a classic hemorrhagic cyst row." },
    ],
  },
  {
    id: "us_classic_endometrioma_exam",
    label: "Postmenopausal endometrioma assessment",
    type: "radio",
    showIf: initialExamRelevant,
    clearOnChange: clearClassicConfirmationOnChange("us_classic_endometrioma_exam"),
    opts: [
      { value: "initial", label: `Initial examination. ${confirmationOptions}` },
      { value: "confirmed", label: "Diagnosis previously confirmed and morphology remains typical. Use the size-specific surveillance recommendation." },
      { value: "uncertain", label: "Confirmation history uncertain. Review prior imaging for a confirmed diagnosis or use an option to confirm." },
    ],
  },
];

export const classicConfirmationField = {
  id: classicConfirmationId,
  label: "Confirmation plan (optional)",
  subLabel: "Choose a plan for this examination. The report includes all ACR options.",
  type: "radio",
  showIf: vals => classicPath(vals) && isTypical(vals) &&
    ((vals.us_classic_subtype === "hemorrhagic" && positiveNumber(vals.us_size) < 10 && hemorrhagicStage(vals) === "early") ||
      (initialExamRelevant(vals) && vals.us_classic_endometrioma_exam === "initial")),
  opts: [
    { value: "interval_us", label: "Follow-up ultrasound in 2–3 months" },
    { value: "specialist_us", label: "Evaluation by an ultrasound specialist if available" },
    { value: "mri", label: "MRI with an O-RADS MRI score" },
  ],
};

export function clearClassicConfirmationOnChange(id) {
  return (vals, next) => vals[classicConfirmationId] &&
    ((id === "us_size" && positiveNumber(vals.us_size) !== positiveNumber(next)) ||
      !classicConfirmationField.showIf({ ...vals, [id]: next })) ? [classicConfirmationId] : [];
}

const guideline = {
  Guideline: "ACR O-RADS US v2022. Classic benign lesions (assessment table, pages 1–2).",
  "Management context": "Initial management guidance is for average-risk patients without acute symptoms.",
};
const gynecology = "Gynecology management as needed for clinical issues.";
const premenopausal = vals => vals.us_menopausal === "premenopausal";
const hemorrhagicFollowUp = size => size <= 5
  ? "No imaging follow-up needed."
  : "Follow up with ultrasound in 2–3 months.";
const largeOvarianSurveillance = "not surgically excised, consider follow-up ultrasound within 6 months.";
const largeOvarianPlan = `If ${largeOvarianSurveillance}`;
const premenopausalHemorrhagicPlan = size => size >= 10 ? largeOvarianPlan : hemorrhagicFollowUp(size);

function classicImagingPlan(vals, subtype, size) {
  switch (subtype) {
    case "hemorrhagic":
      return premenopausal(vals) ? hemorrhagicFollowUp(size) : confirmationOptions;
    case "dermoid":
      return `${size <= 3 ? "May consider follow-up ultrasound in 12 months." :
        "If not surgically excised, follow up with ultrasound in 12 months."} ${stabilityFollowUp}`;
    case "endometrioma": {
      const confirmation = premenopausal(vals) || (postmenopausal(vals) && vals.us_classic_endometrioma_exam === "confirmed")
        ? "" : postmenopausal(vals) && vals.us_classic_endometrioma_exam === "initial"
          ? `${confirmationOptions} Once confirmed, `
          : `If postmenopausal and the diagnosis has yet to be confirmed, confirm it before starting surveillance. ${confirmationOptions} `;
      return `${confirmation}${endometriomaFollowUp} ${stabilityFollowUp}`;
    }
    default:
      return "No imaging follow-up needed.";
  }
}

// The assessment chart (p. 1) controls the score and surveillance at 10 cm.
// The committee update (p. 15) includes exactly 10 cm for initial confirmation.
function largeOvarianManagement(vals, size) {
  const plan = `Gynecologist evaluation. ${largeOvarianPlan}`;
  if (vals.us_classic_subtype !== "endometrioma" || size !== 10 || premenopausal(vals) ||
    (postmenopausal(vals) && vals.us_classic_endometrioma_exam === "confirmed")) return plan;
  const initial = postmenopausal(vals) && vals.us_classic_endometrioma_exam === "initial";
  const instruction = initial ? "Confirm the initial postmenopausal diagnosis before surveillance."
    : "Review menopausal status and prior imaging. If first detected after menopause, confirm the diagnosis before surveillance.";
  // The clinical recommendation is independent of imaging confirmation.
  return `Gynecologist evaluation. ${instruction} ${confirmationOptions} Once confirmed, if ${largeOvarianSurveillance}`;
}

// Keep only inputs. A stored instruction or a prior category cannot authorize
// today's recommendation after other findings on the examination have changed.
export function classicHistory(vals, assessment) {
  if (!assessment?.grade) return;
  return {
    subtype: vals.us_classic_subtype,
    confidence: vals.us_classic_confidence,
    menopause: vals.us_menopausal,
    age: positiveNumber(vals.us_simple_age) || undefined,
    stage: earlyLateRelevant(vals) ? vals.us_classic_postmenopause : undefined,
    exam: initialExamRelevant(vals) ? vals.us_classic_endometrioma_exam : undefined,
    plan: assessment["Selected confirmation plan"] ? vals[classicConfirmationId] : undefined,
  };
}

export function reassessClassicHistory(row, vals, allowSelection) {
  const saved = row.classic;
  const status = vals.us_menopausal || saved.menopause;
  const age = vals.us_simple_age ?? saved.age;
  const unchanged = status === saved.menopause &&
    (status !== "uncertain_or_uterus_absent" || Object.is(positiveNumber(age), positiveNumber(saved.age)));
  return assessClassicBenignUS({
    modality: "us", study_complete: "yes", us_finding: "classic_benign",
    us_classic_subtype: saved.subtype, us_classic_confidence: saved.confidence,
    us_size: row.descriptors?.us_size, us_menopausal: status, us_simple_age: age,
    us_classic_postmenopause: unchanged ? saved.stage : undefined,
    us_classic_endometrioma_exam: unchanged ? saved.exam : undefined,
    [classicConfirmationId]: unchanged ? saved.plan : undefined,
  }, allowSelection);
}

export function assessClassicBenignUS(vals, allowSelection) {
  if (!classicPath(vals)) return;
  const subtype = subtypeOf(vals);
  const size = positiveNumber(vals.us_size);
  const lesion = subtype ? { Lesion: `${subtype.label}${subtype.anatomy === "ovarian" && Number.isFinite(size) ? `, ${size} cm` : ""}` } : {};
  const hemorrhagic = subtype?.value === "hemorrhagic";
  const stage = hemorrhagicStage(vals);
  const age = positiveNumber(vals.us_simple_age);
  const useAge = vals.us_menopausal === "uncertain_or_uterus_absent";
  let menopauseNote;
  if (useAge && age === 50 && (hemorrhagic || subtype?.value === "endometrioma")) {
    menopauseNote = menopauseFallbackAt50;
  } else if (useAge && age > 50 && hemorrhagic) {
    menopauseNote = `Age ${age} years meets the ACR ${stage} postmenopausal fallback.`;
  }
  const pending = (Assessment, Management) => ({
    Assessment, ...lesion, ...guideline, ...(menopauseNote && { "Menopausal assessment": menopauseNote }), Management, _severity: "warning",
  });

  if (!subtype) return pending("Classic benign subtype needed", "Identify the lesion subtype and confirm its ultrasound features before using a classic benign surveillance recommendation.");
  if (hemorrhagic && stage === "late") {
    return pending("O-RADS US reassessment required", suggestiveGuidance.late);
  }
  if (vals.us_classic_confidence === "atypical") return pending("O-RADS US reassessment required", recategorize);
  if (vals.us_classic_confidence === "suggestive") {
    return pending("Suspected classic benign lesion", suggestiveGuidance[suggestiveContext(vals)]);
  }
  if (!isTypical(vals)) return pending("Classic benign morphology confirmation needed", "Confirm whether the ultrasound findings are typical, suggestive, or atypical before selecting a management row.");
  if (subtype.anatomy === "ovarian" && !Number.isFinite(size)) return pending("Classic benign lesion measurement needed", "Enter the largest positive lesion diameter in centimeters.");

  if (hemorrhagic && !premenopausal(vals) && stage !== "early") {
    const pre = postmenopausal(vals) ? "" : `Premenopausal: ${premenopausalHemorrhagicPlan(size)} `;
    const earlyPlan = size >= 10 ? largeOvarianPlan : confirmationOptions;
    return pending("Menopause information needed for a hemorrhagic cyst",
      `Clarify menopausal status and, when postmenopausal, time since menopause. ${pre}Early postmenopause (less than 5 years): ${earlyPlan} Late postmenopause (5 years or more): ${recategorize}`);
  }

  const largeOvarian = subtype.anatomy === "ovarian" && size >= 10;
  const management = largeOvarian
    ? largeOvarianManagement(vals, size)
    : `${classicImagingPlan(vals, subtype.value, size)} ${gynecology}`;
  const selectedPlan = allowSelection && classicConfirmationField.showIf(vals) &&
    classicConfirmationField.opts.find(({ value }) => value === vals[classicConfirmationId]);
  return {
    grade: largeOvarian ? 3 : 2,
    ...lesion,
    ...guideline,
    ...(menopauseNote && { "Menopausal assessment": menopauseNote }),
    Management: management,
    ...(selectedPlan && { "Selected confirmation plan": selectedPlan.label }),
    ...(subtype.value === "endometrioma" && {
      "Clinical context": "Risk is increased after menopause and in endometriomas that have been present for more than 10 years.",
    }),
  };
}
