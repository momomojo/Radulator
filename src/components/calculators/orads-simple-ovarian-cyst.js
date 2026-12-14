import { isClassicUS, menopauseFallbackAt50, positiveNumber } from "./orads-us-inputs.js";
import { assessClassicBenignUS, classicAnatomy, classicHistory, reassessClassicHistory } from "./orads-us-classic-benign.js";
import { hasConfirmedTissue, hasIntralesionalColor, retainedCystTissue } from "./orads-us-cyst-tissue.js";

// ACR O-RADS US v2022 assessment table, p. 1, and US lexicon, pp. 1 and 3.
export const isSimpleFinding = finding => finding === "simple_ovarian_cyst" || finding === "simple_cyst";
export const isSimpleUS = vals => vals.modality === "us" && isSimpleFinding(vals.us_finding);

const otherUSFindings = ["normal", "classic_benign", "unilocular", "multilocular", "solid"];
export const hasLegacyUSFinding = finding => otherUSFindings.includes(finding);
export const usesScopedUSExam = vals => isSimpleUS(vals) || (vals.modality === "us" &&
  (vals.study_complete === "us_simple_technical" || vals.study_complete === "no"));

const classicCombinedPeritoneal = "classic_combined_present";
const rawCombined = vals => vals.modality === "us" && ["present", "yes"].includes(vals.peritoneal);
const positiveHistory = new Set([classicCombinedPeritoneal, "us_unexplained_ascites_or_nodules", "present", "yes"]);

// Once the controls change, the earlier combined answer is only history.
// Do not interpret an unqualified observation as a documented referral.
export const retainCombinedObservation = vals => rawCombined(vals)
  ? { peritoneal: "", us_peritoneal: classicCombinedPeritoneal } : undefined;
export const hasUSPeritonealFindings = vals => vals.modality === "us" && Boolean(vals.us_ascites || vals.us_peritoneal_nodules);
export const hasUSExamContext = vals => vals.modality === "us" && Boolean(hasUSPeritonealFindings(vals) ||
  (vals.us_finding === "normal" && rawCombined(vals)) ||
  vals.us_exam_context === true || vals.us_prior_lesion_findings?.length || vals.us_scope_history?.length || vals.us_simple_applicability || vals.us_simple_morphology || vals.us_peritoneal || vals.us_lesion_number ||
  vals.us_scope_decision_target || vals.us_unilocular_management_row || hasConfirmedTissue(vals) || hasIntralesionalColor(vals));
export const isReclassifiedUS = vals => vals.study_complete === "yes" &&
  (isClassicUS(vals) || (hasLegacyUSFinding(vals.us_finding) && hasUSExamContext(vals)));
const showSeparateFindings = vals => usesScopedUSExam(vals) || isClassicUS(vals) || hasUSExamContext(vals);
export const hasCombinedHistory = vals => showSeparateFindings(vals) &&
  (rawCombined(vals) || positiveHistory.has(vals.us_peritoneal));

export function lesionNumber(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value.trim()))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

const technicalTargets = [
  { value: "technical_ovarian", anatomy: "ovarian", label: "Ovarian lesion, confirmed or suspected. Malignancy risk assessment is intended." },
  { value: "technical_expected_ovary", anatomy: "expected_ovary", label: "An ovary expected to be visualized for this examination indication could not be seen. Assess this ovary separately from any numbered lesion." },
  { value: "technical_tubal", anatomy: "tubal", label: "Fallopian-tube lesion, confirmed or suspected. Malignancy risk assessment is intended." },
  { value: "technical_paraovarian", anatomy: "paraovarian", label: "Paraovarian cyst. Malignancy risk assessment is intended." },
];
const isTechnicalUS = vals => vals.modality === "us" && vals.study_complete === "us_simple_technical";
const technicalTarget = vals => isTechnicalUS(vals) && technicalTargets.find(option => option.value === vals.us_simple_applicability);
const diagnosticAnatomy = finding => finding === "simple_ovarian_cyst" ? "ovarian"
  : isSimpleFinding(finding) || hasLegacyUSFinding(finding) ? "lesion" : "";
const storedAnatomy = value => ["lesion", "peritoneal"].includes(value) || technicalTargets.some(option => option.anatomy === value) ? value : "";

// An unspecified lesion can be resolved to a particular lesion type. An
// expected unseen ovary has no observed lesion to identify in this way.
const compatibleAnatomy = (previous, current) => !previous || !current || previous === current ||
  ((previous === "lesion" || current === "lesion") && previous !== "expected_ovary" && current !== "expected_ovary");

export const menopauseRule = "Postmenopause means at least 1 year of amenorrhea. If status is uncertain or the uterus is surgically absent, use the postmenopausal pathway when age is greater than 50 years.";
const scopeReasons = [
  { value: "pid", label: "Pelvic inflammatory disease explains the finding" },
  { value: "ectopic", label: "Ectopic pregnancy explains the finding" },
  { value: "normal_ovary_torsion", label: "Torsion of a normal ovary explains the finding" },
  { value: "nonovarian_nontubal", label: "Confirmed nonovarian and nontubal origin, such as a uterine myoma" },
  { value: "no_assessable_target", label: "Ovary absent or not expected to be visualized, with no other assessable ovary or adnexal lesion" },
  { value: "other_adnexal", label: "Another adnexal target, such as a paraovarian cyst or tubal lesion", showIf: vals => !isTechnicalUS(vals) && !isReclassifiedUS(vals) },
  { value: "other_inapplicable", label: "Another known condition for which O-RADS US malignancy assessment does not apply" },
  { value: "uncertain", label: "The origin or applicability is uncertain" },
];
const scopeReason = value => scopeReasons.find(option => option.value === value);
export const scopeDescriptorIds = ["us_size", "us_inner_wall", "us_solid_component", "us_solid_contour", "us_color_score", "us_shadowing"];
// Unilocular cyst rows do not use Doppler to distinguish papillary risk categories.
export const scopeDescriptorApplies = (vals, id) =>
  id !== "us_color_score" || vals.us_finding !== "unilocular" || !isReclassifiedUS(vals);
export const resolvedScope = value => ["corrected_applicable", "diagnostic_corrected_applicable", "different_target_applicable", "diagnostic_adnexal"].includes(value);

function targetIdentity(vals) {
  const lesion = currentUSLesionNumber(vals);
  const descriptors = Object.fromEntries(scopeDescriptorIds.flatMap(id => {
    const value = vals[id];
    if (!scopeDescriptorApplies(vals, id) || value === undefined || value === "" || value === null) return [];
    if (id !== "us_size") return [[id, String(value)]];
    const diameter = positiveNumber(value);
    return Number.isFinite(diameter) ? [[id, diameter]] : [];
  }));
  return { lesion, finding: vals.us_finding || "", study: vals.study_complete || "", descriptors,
    ...(technicalTarget(vals) && { anatomy: vals.us_simple_applicability }),
    ...((technicalTarget(vals) || isReclassifiedUS(vals)) && !lesion && { context: unnumberedContext(vals) }) };
}
function previousScopes(vals) {
  return Array.isArray(vals.us_scope_history) ? vals.us_scope_history.filter(row => row && scopeReason(row.scope)) : [];
}
function previousLesionFindings(vals) {
  return Array.isArray(vals.us_prior_lesion_findings)
    ? vals.us_prior_lesion_findings.filter(row => row && typeof row.description === "string") : [];
}
const unnumberedContext = vals => lesionNumber(vals.us_unnumbered_context) || 1;
const matchingUnnumberedContext = (row, vals) => row.lesion === null && row.context === unnumberedContext(vals);

function recordedAnatomy(row) {
  // Older snapshots recorded only "lesion" even for a specific classic site.
  const classic = row.finding === "classic_benign" && classicAnatomy(row.classic?.subtype, row.classic?.confidence);
  return classic || storedAnatomy(row.anatomy) || diagnosticAnatomy(row.finding);
}

function historicalContextAnatomy(vals) {
  const history = [...previousScopes(vals), ...previousLesionFindings(vals)];
  const anatomies = history.filter(row => matchingUnnumberedContext(row, vals)).reverse().map(recordedAnatomy).filter(Boolean);
  return anatomies.find(anatomy => anatomy !== "lesion") || anatomies[0] || "";
}

function currentTargetAnatomy(vals) {
  const classic = isClassicUS(vals) && classicAnatomy(vals.us_classic_subtype, vals.us_classic_confidence);
  const selected = isTechnicalUS(vals) ? technicalTarget(vals)?.anatomy : classic || diagnosticAnatomy(vals.us_finding);
  const retained = storedAnatomy(vals.us_technical_target_kind);
  if (selected && selected !== "lesion") return selected;
  if (retained && retained !== "lesion") return retained;
  return historicalContextAnatomy(vals) || selected || retained;
}

export const isExpectedUnseenOvary = vals => isTechnicalUS(vals) && currentTargetAnatomy(vals) === "expected_ovary";
export const currentUSLesionNumber = vals => isExpectedUnseenOvary(vals) ? null : lesionNumber(vals.us_lesion_number);

const sameScopeTarget = (row, vals) => {
  const current = currentUSLesionNumber(vals);
  if (current) return lesionNumber(row.lesion) === current;
  if (!matchingUnnumberedContext(row, vals)) return false;
  // Revising a proposed diagnosis does not establish a second lesion.
  if (isClassicUS(vals) && row.classicRevision) return true;
  // Older saved records may share a context across anatomically distinct targets.
  const earlier = recordedAnatomy(row) || historicalContextAnatomy(vals);
  return compatibleAnatomy(earlier, currentTargetAnatomy(vals));
};

function scopeRecords(vals) {
  const history = previousScopes(vals);
  const scope = vals.us_simple_applicability;
  if (!scopeReason(scope)) return history;
  if (history.some(row => row.scope === scope && sameScopeTarget(row, vals))) {
    return history.map(row => row.scope === scope && sameScopeTarget(row, vals) && row.disposition === "corrected"
      ? { ...row, disposition: "open" } : row);
  }
  const lesion = currentUSLesionNumber(vals);
  const anatomy = currentTargetAnatomy(vals);
  return [...history, { scope, lesion, ...(!lesion && { context: unnumberedContext(vals), ...(anatomy && { anatomy }) }) }];
}

// An earlier nonovarian adnexal designation redirects the simple-cyst pathway,
// but is compatible with technical assessment of a confirmed tubal/paraovarian target.
const needsScopeResolution = (row, vals) => row.scope !== "other_adnexal" ||
  (!(isReclassifiedUS(vals) && vals.us_finding !== "normal") &&
   !(isTechnicalUS(vals) && ["technical_tubal", "technical_paraovarian"].includes(vals.us_simple_applicability)));
const hasRelevantScopeHistory = vals => scopeRecords(vals).some(row => needsScopeResolution(row, vals));
function reviewableScopes(vals) {
  return scopeRecords(vals).filter(row => needsScopeResolution(row, vals) && sameScopeTarget(row, vals));
}
export const hasScopeToReview = vals => Boolean(previousScopes(vals).length || scopeReason(vals.us_simple_applicability));
const canConfirmSeparateOvary = vals => isTechnicalUS(vals) && vals.us_simple_applicability === "technical_expected_ovary" &&
  hasScopeToReview(vals) && !reviewableScopes(vals).length;

// Correcting a prior exclusion of this ovary requires verifying its presence and the exam indication.
const technicalCorrectionFor = vals => vals.us_simple_applicability === "technical_expected_ovary"
  ? "corrected_expected_ovary" : "corrected_applicable";

// Compare the clinical entries, independent of JSON property order or display order.
function reviewedOvaryScopes(history) {
  return history.map(row => JSON.stringify([row.scope, lesionNumber(row.lesion), row.context ?? null,
    recordedAnatomy(row), row.disposition === "corrected"])).sort();
}

function confirmedSeparateOvary(vals, history) {
  if (!canConfirmSeparateOvary(vals)) return false;
  const reviewed = vals.us_scope_decision_target?.separateOvaryScopes;
  // The former attestation referred only to numbered lesions.
  if (!Array.isArray(reviewed)) return history.every(row => lesionNumber(row.lesion));
  const current = reviewedOvaryScopes(history);
  return reviewed.length === current.length && current.every((entry, index) => entry === reviewed[index]);
}
const canConfirmDistinctTarget = vals => hasRelevantScopeHistory(vals) && Boolean(currentUSLesionNumber(vals)) && !reviewableScopes(vals).length;

// Record US 0 on leaving an eligible technical assessment, including a target
// that has never had a diagnostic finding. Its limitation is not morphology.
function retainTechnicalAssessment(vals) {
  const option = technicalTarget(vals);
  if (!option || !scopeAssessment(vals).eligible) return;
  const lesion = currentUSLesionNumber(vals);
  const row = { lesion, ...(!lesion && { context: unnumberedContext(vals) }),
    finding: "technical", anatomy: option.anatomy, description: option.label, technicallyLimited: true };
  const other = previousLesionFindings(vals).filter(previous =>
    previous.finding !== "technical" || !sameScopeTarget(previous, vals) || previous.anatomy !== row.anatomy);
  return [...other, row];
}

const priorDiagnoses = vals => previousLesionFindings(vals).filter(row => row.finding !== "technical");

// An unnumbered target can only be corrected within a continuous assessment.
// Numbered lesions remain identifiable after switching away and returning.
export function retainUSExamContext(vals, changesTarget = false, anatomy = "") {
  const history = scopeRecords(vals);
  const detachNumber = anatomy === "expected_ovary" || (changesTarget && anatomy && isTechnicalUS(vals)) ||
    (vals.us_lesion_number && isExpectedUnseenOvary(vals));
  const limited = retainTechnicalAssessment(vals);
  return { ...retainCombinedObservation(vals), us_exam_context: true, us_scope_decision_target: "",
    ...(limited && { us_prior_lesion_findings: limited }),
    ...(changesTarget && { us_unnumbered_context: unnumberedContext(vals) + 1, us_technical_scope_resolution: "", us_technical_target_kind: "",
      us_expected_ovary_context: "", us_expected_ovary_link: "" }),
    ...(detachNumber && { us_lesion_number: "", us_first_lesion_number: "", us_first_lesion_action: "" }),
    ...(history.length && { us_scope_history: history }) };
}

// Only the immediately preceding eligible unseen ovary is available for
// identification. Selecting another target breaks that link.
function earlierUnseenOvary(vals) {
  const context = lesionNumber(vals.us_expected_ovary_context);
  if (vals.modality !== "us" || vals.study_complete !== "yes" || !context ||
      unnumberedContext(vals) !== context + 1) return;
  return previousLesionFindings(vals).findLast(row => row.finding === "technical" && row.technicallyLimited &&
    row.anatomy === "expected_ovary" && row.lesion === null && row.context === context);
}

export const expectedOvaryLink = {
  id: "us_expected_ovary_link", label: "Is this the previously unseen ovary?",
  type: "radio", showIf: vals => Boolean(earlierUnseenOvary(vals)),
  subLabel: "Keep the earlier imaging plan until the same ovary is identified and adequately characterized.",
  opts: [
    { value: "same_ovary", label: "I confirm this is the same ovary, now visualized." },
    { value: "different_target", label: "This is a different target or the relationship is uncertain." },
  ],
};

export function retainUSStudyContext(vals, next) {
  const becomingTechnical = vals.study_complete === "yes" && next === "us_simple_technical";
  const anatomy = currentTargetAnatomy(vals);
  const becomingDiagnostic = vals.study_complete === "us_simple_technical" && next === "yes" && !isExpectedUnseenOvary(vals);
  const existingDiagnosticTarget = becomingTechnical && !lesionNumber(vals.us_lesion_number) &&
    (vals.us_finding || vals.us_simple_applicability || previousScopes(vals).some(row => matchingUnnumberedContext(row, vals)));
  // Imaging adequacy alone does not select a different lesion.
  const context = retainUSExamContext(vals, !becomingTechnical && !becomingDiagnostic);
  const unseen = next === "yes" && isExpectedUnseenOvary(vals) && context.us_prior_lesion_findings;
  return { ...context, us_expected_ovary_link: "", us_expected_ovary_context: unseen ? unnumberedContext(vals) : "",
    us_technical_scope_resolution: "", us_technical_target_kind: existingDiagnosticTarget ? (anatomy || "lesion") : becomingDiagnostic ? anatomy : "" };
}

export function retainUSFindingContext(vals, next) {
  const previous = currentTargetAnatomy(vals);
  const chosen = diagnosticAnatomy(next);
  const changesTarget = !lesionNumber(vals.us_lesion_number) && !compatibleAnatomy(previous, chosen);
  const anatomy = chosen === "lesion" && !changesTarget ? (previous || chosen) : chosen;
  return { ...retainUSExamContext(vals, changesTarget), us_technical_target_kind: anatomy };
}

export function lesionNumberInUse(vals, value) {
  const number = lesionNumber(value);
  return Boolean(number && (
    [vals.us_lesion_number, vals.us_nodule_target, vals.us_scope_decision_target?.lesion].some(value => lesionNumber(value) === number) ||
    [vals.us_scope_history, vals.us_prior_lesion_findings].some(history => Array.isArray(history) &&
      history.some(row => lesionNumber(row?.lesion) === number))));
}

export function identifyUSLesion(vals, next, action) {
  const previous = currentUSLesionNumber(vals);
  const number = lesionNumber(next);
  if (previous === number) return;
  if (action === "assign_current" && (!number || isExpectedUnseenOvary(vals) || lesionNumberInUse(vals, number))) return;
  if (previous || action === "new_target" || (action !== "assign_current" && earlierUnseenOvary(vals))) {
    return retainUSExamContext(vals, true);
  }
  if (number && action === "assign_current") {
    const history = scopeRecords(vals).map(row => sameScopeTarget(row, vals) ? { ...row, lesion: number } : row);
    const findings = previousLesionFindings(vals).map(row => sameScopeTarget(row, vals) ? { ...row, lesion: number } : row);
    const stamp = vals.us_scope_decision_target;
    return {
      ...retainUSExamContext(vals),
      ...(history.length && { us_scope_history: history }),
      // Number assignment keeps the active assessment open.
      ...((findings.length || technicalTarget(vals)) && { us_prior_lesion_findings: findings }),
      ...(matchesScopeTarget(vals, targetIdentity(vals), stamp) && { us_scope_decision_target: { ...stamp, lesion: number } }),
    };
  }
}

function scopeRowLabel(row) {
  const number = lesionNumber(row.lesion);
  return `${number ? `Lesion #${number}` : "Earlier unnumbered target"}: ${scopeReason(row.scope).label}.`;
}

function scopeDisposition(row, sameTarget) {
  if (row.disposition === "corrected") return `${scopeRowLabel(row)} This entry was explicitly corrected for its target.`;
  return sameTarget ? `${scopeRowLabel(row)} Review this unresolved entry and address it under the appropriate clinical pathway.`
    : `${scopeRowLabel(row)} Address this earlier finding under its own clinical pathway.`;
}

export const scopeReviewContext = {
  id: "us_scope_review_context", label: "Earlier assessments to review", type: "derived",
  showIf: vals => vals.modality === "us" && hasRelevantScopeHistory(vals),
  derive: vals => {
    const records = scopeRecords(vals).filter(row => needsScopeResolution(row, vals));
    const same = records.filter(row => sameScopeTarget(row, vals));
    const other = records.filter(row => !sameScopeTarget(row, vals));
    const number = currentUSLesionNumber(vals);
    const finding = vals.study_complete === "us_simple_technical" ? "technically limited assessment" : (typeof vals.us_finding === "string" ? vals.us_finding.replaceAll("_", " ") : "");
    const size = positiveNumber(vals.us_size);
    const details = [finding, Number.isFinite(size) && vals.study_complete === "yes" && `${size} cm`].filter(Boolean).join(", ");
    const current = number ? `Lesion #${number}` : isExpectedUnseenOvary(vals) ? "Current expected unseen ovary"
      : `Current unnumbered target in this uninterrupted assessment${details ? ` (${details})` : ""}`;
    return [`${current}. ${same.length ? "Review every matching entry before correcting this target: " + same.map(row => scopeDisposition(row, true)).join(" ") : "No matching earlier exclusion can be corrected for this target."}`,
      other.length && `Separate earlier assessments: ${other.map(row => scopeDisposition(row, false)).join(" ")}`].filter(Boolean).join(" ");
  },
};

function matchesScopeTarget(vals, target, stamp) {
  return stamp && stamp.lesion === target.lesion && stamp.finding === target.finding &&
    stamp.study === target.study && stamp.anatomy === target.anatomy &&
    (!target.context || stamp.context === target.context) &&
    Object.entries(stamp.descriptors || {}).every(([id, value]) => !scopeDescriptorApplies(vals, id) || target.descriptors[id] === value);
}

// A diameter correction does not change a numbered diagnostic target.
export function retainNumberedSizeDecision(vals, next) {
  const stamp = vals.us_scope_decision_target;
  if (vals.modality !== "us" || vals.study_complete !== "yes" || !stamp ||
    !lesionNumber(vals.us_lesion_number) || !resolvedScope(vals.us_simple_applicability) ||
    !scopeAssessment(vals).eligible) return;
  const descriptors = { ...stamp.descriptors };
  const diameter = positiveNumber(next);
  if (Number.isFinite(diameter)) descriptors.us_size = diameter;
  else delete descriptors.us_size;
  return { ...stamp, descriptors };
}

// A size edit on a confirmed and explicitly corrected unnumbered cyst still
// needs reconfirmation, but it does not identify a different lesion.
export function keepsUnnumberedSizeTarget(vals) {
  if (vals.study_complete !== "yes" || vals.us_finding !== "simple_ovarian_cyst") return false;
  const scopes = reviewableScopes(vals);
  if (!scopes.length || scopes.some(row => row.disposition !== "corrected")) return false;
  const previous = priorDiagnoses(vals).filter(row => sameScopeTarget(row, vals)).at(-1);
  return hasConfirmedSimpleAssessment(vals) || Boolean(previous && recordedAssessmentStatus(previous) === "confirmed" && hasExplicitSimpleMorphology(previous));
}

const excludesTarget = row => row.disposition !== "corrected" && !["uncertain", "other_adnexal"].includes(row.scope);

function scopeAssessment(vals) {
  const history = scopeRecords(vals);
  const anatomy = technicalTarget(vals);
  const technical = isTechnicalUS(vals);
  const scope = technical ? vals.us_technical_scope_resolution : vals.us_simple_applicability;
  const target = targetIdentity(vals);
  const stamp = vals.us_scope_decision_target;
  const matchesTarget = (!technical || anatomy) && matchesScopeTarget(vals, target, stamp);
  const scopeHistory = history.filter(row => needsScopeResolution(row, vals));
  const same = scopeHistory.filter(row => sameScopeTarget(row, vals));
  const reviewed = stamp?.reviewedScopes;
  const correctionRecorded = technical ? scope === technicalCorrectionFor(vals) &&
    (scope !== "corrected_expected_ovary" || stamp?.verifiedOvaryIndication === true)
    : scope === "diagnostic_corrected_applicable" && stamp?.diagnosticEligibility === true;
  const corrected = correctionRecorded && matchesTarget && same.length > 0 &&
    (target.lesion || stamp.context === unnumberedContext(vals)) && Array.isArray(reviewed) &&
    same.length === reviewed.length && same.every(row => row.disposition === "corrected" && reviewed.includes(row.scope));
  const different = matchesTarget && ((scope === "different_target_applicable" && canConfirmDistinctTarget(vals)) ||
    (scope === "separate_expected_ovary" && confirmedSeparateOvary(vals, history)));
  const direct = isReclassifiedUS(vals) ? scope === "diagnostic_adnexal" && matchesTarget && stamp.diagnosticEligibility === true : isSimpleUS(vals) && scope === "applicable";
  // Eligibility for a technical examination requires an identified current target,
  // even when an earlier exclusion has been corrected.
  const eligible = technical
    ? Boolean(anatomy) && (!scopeHistory.length || Boolean(corrected || different))
    : vals.study_complete === "yes" && (scopeHistory.length ? Boolean(corrected || different) : Boolean(direct));
  const unresolvedUnseenOvary = !eligible && anatomy?.anatomy === "expected_ovary" && !same.length &&
    (scope === "unresolved_expected_ovary" || history.some(row => !lesionNumber(row.lesion)));
  const earlier = history.map(row => needsScopeResolution(row, vals) || !sameScopeTarget(row, vals)
    ? scopeDisposition(row, sameScopeTarget(row, vals)) : `${scopeRowLabel(row)} This earlier designation is compatible with the current adnexal target.`);
  if (different) earlier.push(target.lesion ? `Eligibility was confirmed separately for lesion #${target.lesion}.` : "Eligibility was confirmed separately for the expected unseen ovary.");
  else if (unresolvedUnseenOvary) earlier.push("The relationship between the earlier finding and the expected unseen ovary remains uncertain.");
  else if (scopeHistory.length && !corrected) earlier.push(anatomy?.anatomy === "expected_ovary"
    ? "Use the eligibility question for the expected unseen ovary to resolve its relationship to the earlier assessment."
    : "Confirm eligibility for the currently assessed target. Review any matching earlier entries or establish eligibility for a distinct numbered target.");
  const outstanding = same.filter(excludesTarget);
  return { eligible, earlier: earlier.join(" "), outstanding, unresolvedUnseenOvary };
}

function scopeUpdates(vals, next) {
  const technical = isTechnicalUS(vals);
  const kind = technical ? technicalTargets.find(option => option.value === next)?.anatomy : "";
  const previous = currentTargetAnatomy(vals);
  // Detach a restored assessment from an incompatible older context before
  // recording a new scope answer for its selected technical target.
  const restoredMismatch = technical && (kind || scopeReason(next)) &&
    !compatibleAnatomy(historicalContextAnatomy(vals), previous);
  const number = currentUSLesionNumber(vals);
  // A number can survive a change in imaging adequacy, but it must not
  // silently move a confirmed lesion to a different anatomic site.
  const numbered = number && kind && previousLesionFindings(vals).findLast(row => lesionNumber(row.lesion) === number &&
    (row.technicallyLimited || recordedAssessmentStatus(row) === "confirmed") && recordedAnatomy(row) !== "lesion");
  // With a prior scope decision, switching sites requires fresh explicit
  // confirmation. Without it, a new site must start a separate assessment.
  const active = number && kind && technicalTarget(vals);
  const otherSite = (numbered && !compatibleAnatomy(recordedAnatomy(numbered), kind)) ||
    (active && active.anatomy !== kind && !hasRelevantScopeHistory(vals));
  const changesTarget = number ? kind === "expected_ovary" || otherSite : !compatibleAnatomy(previous, kind) || restoredMismatch;
  const updates = retainUSExamContext(vals, changesTarget, kind);
  if (technical) updates.us_technical_target_kind = kind || previous;
  if (scopeReason(next)) {
    // Re-entering a previously corrected diagnosis reopens only that target's record.
    updates.us_scope_history = scopeRecords({ ...vals, ...updates, us_simple_applicability: next });
  } else if (next === "diagnostic_adnexal" && isReclassifiedUS(vals) && !hasRelevantScopeHistory(vals)) {
    updates.us_scope_decision_target = { ...targetIdentity(vals), diagnosticEligibility: true };
  } else if ((isTechnicalUS(vals) ? next === technicalCorrectionFor(vals) && technicalTarget(vals) : next === "diagnostic_corrected_applicable" && vals.study_complete === "yes") && reviewableScopes(vals).length) {
    updates.us_scope_history = updates.us_scope_history.map(row => sameScopeTarget(row, vals) && needsScopeResolution(row, vals) ? { ...row, disposition: "corrected" } : row);
    updates.us_scope_decision_target = { ...targetIdentity(vals), context: unnumberedContext(vals), reviewedScopes: reviewableScopes(vals).map(row => row.scope),
      ...(next === "corrected_expected_ovary" && { verifiedOvaryIndication: true }),
      ...(!isTechnicalUS(vals) && { diagnosticEligibility: true }) };
  } else if (next === "separate_expected_ovary" && canConfirmSeparateOvary(vals)) {
    updates.us_scope_decision_target = { ...targetIdentity(vals), separateOvaryScopes: reviewedOvaryScopes(previousScopes(vals)) };
  } else if (next === "different_target_applicable" && canConfirmDistinctTarget(vals)) {
    updates.us_scope_decision_target = targetIdentity(vals);
  }
  return updates;
}

const scopeResolutionOptions = [
  { value: "corrected_applicable", label: "I reviewed every matching entry, including any earlier corrections. I confirm the prior exclusion or uncertainty does not apply and this target is eligible for O-RADS US malignancy risk assessment.", showIf: vals => reviewableScopes(vals).length > 0 && technicalCorrectionFor(vals) === "corrected_applicable" },
  { value: "different_target_applicable", label: "I independently confirmed O-RADS US applies to a different numbered target. The earlier finding remains a separate clinical assessment.", showIf: canConfirmDistinctTarget },
];

export const technicalScopeResolution = {
  id: "us_technical_scope_resolution", label: "Eligibility of this technical target after reviewing earlier findings", type: "radio",
  subLabel: "Keep the target selected above. Review a matching earlier assessment, or confirm that the current lesion or expected ovary is a distinct target.",
  showIf: vals => Boolean(technicalTarget(vals) && hasRelevantScopeHistory(vals) &&
    (reviewableScopes(vals).length || canConfirmDistinctTarget(vals) || canConfirmSeparateOvary(vals))),
  opts: [...scopeResolutionOptions, { value: "corrected_expected_ovary",
    label: "I verified the examination record for this same ovary. It is present, visualization was expected for this indication, and the earlier exclusion or uncertainty does not apply.",
    showIf: vals => technicalCorrectionFor(vals) === "corrected_expected_ovary" && reviewableScopes(vals).length > 0
  }, { value: "unresolved_expected_ovary",
    label: "The examination record does not establish that this ovary is a separate target. Defer its category until the earlier finding is reconciled.",
    showIf: canConfirmSeparateOvary }, { value: "separate_expected_ovary",
    label: "I reviewed the examination record and indication. This ovary was expected to be seen and is separate from every earlier target listed here. Each earlier finding retains its own assessment.",
    showIf: canConfirmSeparateOvary }],
  updatesOnChange: (vals, next) => technicalTarget(vals) && vals.us_technical_scope_resolution !== next ? scopeUpdates(vals, next) : undefined,
};

export const simpleApplicability = {
  id: "us_simple_applicability", label: "Does O-RADS US apply to this finding?", type: "radio",
  showIf: vals => usesScopedUSExam(vals) || isReclassifiedUS(vals) || (vals.modality === "us" && hasScopeToReview(vals)),
  subLabel: "Identify the intended target and any known alternative diagnosis. An ovary expected for this indication can be assessed for technical adequacy even when it is not visualized. For a diagnostic assessment, confirm the current ovarian, suspected ovarian or tubal, or paraovarian target and the intent to assess malignancy risk. For a different lesion, select its distinct number first.",
  clearOnChange: (vals, next) => vals.us_simple_applicability !== next ? ["us_technical_scope_resolution"] : [],
  updatesOnChange: (vals, next) => {
    if (vals.us_simple_applicability === next) return;
    if (isTechnicalUS(vals) && resolvedScope(next)) return retainUSExamContext(vals);
    return scopeUpdates(vals, next);
  },
  opts: [
    { value: "applicable", label: "I confirm that the current target is an ovarian cyst and that this diagnostic examination is intended to assess its malignancy risk.", showIf: vals => vals.study_complete === "yes" && isSimpleUS(vals) && !hasScopeToReview(vals) },
    { value: "diagnostic_adnexal", label: "I confirm that the current diagnostic assessment concerns the ovary, a lesion involving or suspected to involve the ovary or fallopian tube, or a paraovarian cyst, and that malignancy risk assessment is intended.", showIf: vals => isReclassifiedUS(vals) && !hasRelevantScopeHistory(vals) },
    ...technicalTargets.map(option => ({ ...option, showIf: isTechnicalUS })),
    ...scopeResolutionOptions.map(option => ({ ...option,
      ...(option.value === "corrected_applicable" ? { value: "diagnostic_corrected_applicable",
        label: "I reviewed every matching earlier entry and confirm that the exclusion or uncertainty does not apply to this current target. The current target is within O-RADS US anatomic scope and malignancy risk assessment is intended." }
        : { label: "I independently confirm that this distinct numbered diagnostic target is within O-RADS US anatomic scope and malignancy risk assessment is intended. The earlier target remains a separate assessment." }),
      showIf: vals => vals.study_complete === "yes" && (isSimpleUS(vals) || isReclassifiedUS(vals)) && option.showIf(vals) })),
    ...scopeReasons,
  ],
};

export const confirmedSimpleMorphologyCode = "confirmed_v2022_no_septa";
export const simpleMorphology = {
  id: "us_simple_morphology", label: "Simple ovarian cyst morphology", type: "radio",
  showIf: vals => vals.modality === "us" && vals.study_complete === "yes" && vals.us_finding === "simple_ovarian_cyst",
  subLabel: "A cyst can have one locule and still contain an incomplete septation. Assess for both complete and incomplete septations. Use the largest diameter in cm.",
  opts: [
    { value: confirmedSimpleMorphologyCode, label: "I confirm ovarian origin, a single anechoic locule, a smooth thin inner wall, no complete or incomplete septations, no solid tissue, and no internal Doppler flow." },
    { value: "septations_present", label: "A complete or incomplete septation is present." },
    { value: "septations_uncertain", label: "Septations cannot be reliably assessed." },
  ],
};

function simpleMorphologyReview(value) {
  if (value === "septations_present") return "A complete or incomplete septation is recorded. Characterize the cyst beyond the simple ovarian cyst pathway with the interpreting clinician.";
  if (value === "septations_uncertain") return "Septations cannot be reliably assessed. Reassess the cyst with the interpreting clinician before assigning a category.";
  return "Explicitly confirm the simple ovarian cyst morphology, including the absence of complete and incomplete septations, before assigning a category.";
}

const fluidOptions = [
  { value: "none", label: "No peritoneal fluid seen" },
  { value: "nonqualifying", label: "Fluid present below the threshold for O-RADS ascites" },
  { value: "qualifying_unexplained", label: "Qualifying ascites with no other identified cause" },
  { value: "qualifying_other_cause", label: "Qualifying ascites with a confirmed separate cause" },
  { value: "qualifying_cause_uncertain", label: "Qualifying ascites is present, but its cause is uncertain" },
  { value: "uncertain", label: "The presence or extent of ascites is uncertain" },
];
const noduleOptions = [
  { value: "none", label: "No peritoneal nodules seen" },
  { value: "lesion_attributed", label: "Peritoneal nodules attributed on imaging to an adnexal lesion after other causes were considered — identify the source lesion below" },
  { value: "unexplained", label: "Peritoneal nodules with no other identified cause" },
  { value: "other_cause", label: "Peritoneal nodules with a confirmed separate cause" },
  { value: "present_cause_uncertain", label: "Peritoneal nodules are present, but their cause is uncertain" },
  { value: "uncertain", label: "The presence of peritoneal nodules is uncertain" },
];
export const simplePeritonealFields = [
  {
    id: "us_ascites", label: "Peritoneal fluid and ascites on ultrasound", type: "radio",
    subLabel: "For an anteverted or anteflexed uterus, fluid confined to the cul-de-sac below the fundus can be physiologic. Qualifying ascites extends beyond the cul-de-sac above the fundus. With a retroverted or retroflexed uterus, fluid confined between the uterus and urinary bladder can be physiologic. Qualifying ascites extends anterior and superior to the uterus. Select uncertain if the extent cannot be assessed.",
    opts: fluidOptions, showIf: showSeparateFindings,
  },
  {
    id: "us_peritoneal_nodules", label: "Peritoneal nodules on ultrasound", type: "radio",
    subLabel: "Look for nodularity or focal thickening along the peritoneal lining or the serosal surface of the bowel.",
    opts: noduleOptions, showIf: showSeparateFindings,
    clearOnChange: (vals, next) => vals.us_peritoneal_nodules === next ? [] : ["us_nodule_target"],
  },
  {
    id: "us_nodule_target", label: "Lesion number to which peritoneal nodules are attributed on imaging", type: "number", min: 1, step: 1,
    subLabel: "Enter the source lesion’s number from the imaging assessment, even when it differs from the currently assessed lesion. Leave blank when attribution is unconfirmed.",
    showIf: vals => vals.modality === "us" && vals.us_peritoneal_nodules === "lesion_attributed" &&
      (isTechnicalUS(vals) || (vals.study_complete === "yes" && Boolean(vals.us_finding && currentUSLesionNumber(vals)))),
  },
];

function qualifyingPeritonealObservations(vals, lesion) {
  const observations = [];
  if (vals.us_ascites === "qualifying_unexplained") observations.push({ id: "ascites", cause: "unexplained" });
  if (vals.us_peritoneal_nodules === "unexplained") observations.push({ id: "nodules", cause: "unexplained" });
  const source = lesionNumber(vals.us_nodule_target);
  if (vals.us_peritoneal_nodules === "lesion_attributed" && source && source === lesion) {
    observations.push({ id: "nodules", cause: "attributed", source });
  }
  return observations;
}

function describePeritonealBasis(observations, includeSource = false) {
  return observations.map(({ id, cause, source }) => {
    if (id === "ascites") return "unexplained qualifying ascites";
    if (cause === "unexplained") return "unexplained peritoneal nodules";
    return includeSource ? `peritoneal nodules attributed on imaging to lesion #${source}` : "peritoneal nodules attributed to this lesion";
  }).join(" and ");
}

function oncologyReferral(record, qualifying) {
  if (record.oncologyMorphology && record.oncology) return { basis: record.oncology };
  // Older confirmed snapshots may record only the resulting escalation.
  const previouslyEscalated = record.confirmedMorphology && record.oncology &&
    Array.isArray(record.oncologyPeritoneal) && record.oncologyPeritoneal.length > 0;
  if (qualifying.length && (record.gynecology || record.consultation || record.peritonealEscalationEligible || previouslyEscalated)) {
    return { basis: describePeritonealBasis(qualifying, true), currentPeritonealEvidence: true };
  }
  return {};
}

function referralTarget(row) {
  const lesion = lesionNumber(row.lesion);
  if (lesion) return `lesion-${lesion}`;
  const context = row.lesion === null && lesionNumber(row.context);
  return context ? `unnumbered-${context}` : "";
}

function priorAssessmentLabel(row) {
  return row.lesion ? `The earlier assessment of lesion #${row.lesion}`
    : `The assessment of the earlier unnumbered lesion (${row.description})`;
}

function storedAssessmentStatus(row) {
  return row.assessmentStatus || (row.confirmedMorphology ? "confirmed" : "unresolved");
}

function hasExplicitSimpleMorphology(row) {
  return row.finding === "simple_ovarian_cyst" && row.simpleMorphology === confirmedSimpleMorphologyCode;
}

function recordedAssessmentStatus(row) {
  const status = storedAssessmentStatus(row);
  return status === "confirmed" && isSimpleFinding(row.finding) && !hasExplicitSimpleMorphology(row) ? "unresolved" : status;
}

function legacySimpleAssessment(row) {
  return isSimpleFinding(row.finding) && storedAssessmentStatus(row) === "confirmed" && !row.simpleMorphology;
}

function hasRecordedExclusions(record) {
  return Array.isArray(record.exclusions) && record.exclusions.length > 0;
}

function describeLesionHistory(history) {
  const descriptions = [...new Set(history.map(row => row.description).filter(Boolean))];
  if (history.some(row => recordedAssessmentStatus(row) === "excluded" && !hasRecordedExclusions(row))) {
    descriptions.push("An earlier exclusion has no recorded reason. Review the original assessment before carrying forward an earlier referral.");
  }
  return descriptions.join(". ");
}

function historicalAssessmentStatus(record, scopes) {
  const status = recordedAssessmentStatus(record);
  if (status !== "excluded" || !hasRecordedExclusions(record)) return status;
  const target = referralTarget(record);
  if (!target) return status;
  const matching = scopes.filter(row => referralTarget(row) === target &&
    (record.lesion || compatibleAnatomy(recordedAnatomy(record), recordedAnatomy(row))) &&
    !["uncertain", "other_adnexal"].includes(row.scope));
  const allCorrected = record.exclusions.every(scope => {
    const entries = matching.filter(row => row.scope === scope);
    return entries.length && entries.every(row => row.disposition === "corrected");
  });
  // Correcting an exclusion can reopen the assessment, but cannot verify its morphology.
  return allCorrected ? "unresolved" : status;
}

function reviewHistory(history, scopes) {
  const latest = history.at(-1);
  let earlier;
  for (const row of history.slice(0, -1).reverse()) {
    const status = historicalAssessmentStatus(row, scopes);
    if (status === "excluded") break;
    if (status === "confirmed" || legacySimpleAssessment(row) || (row.peritonealEscalationEligible && row.oncologyAtAssessment)) {
      earlier = row;
      break;
    }
  }
  return { latest, earlier: legacySimpleAssessment(latest) ? latest : earlier, status: historicalAssessmentStatus(latest, scopes) };
}

function referralPlan(row, qualifying) {
  const oncology = oncologyReferral(row, qualifying);
  if (oncology.basis) return { ...oncology, action: "gynecologic oncology referral and protocol imaging", kind: "oncology" };
  if (row.consultation) return {
    basis: row.consultation,
    action: `evaluation ${intermediateEvaluation}, with imaging options including ${intermediateImagingOptions}`,
    kind: "consultation",
  };
  if (row.gynecology) return { basis: row.gynecology, action: "gynecologist evaluation", kind: "gynecology" };
  const attributedNodules = qualifying.find(observation => observation.cause === "attributed");
  if (attributedNodules && row.finding === "simple_ovarian_cyst" && recordedAssessmentStatus(row) === "confirmed" &&
    positiveNumber(row.descriptors?.us_size) < 10) {
    return { kind: "reconciliation", action: `Arrange specialist clinical and imaging review for lesion #${attributedNodules.source} to reconcile its benign-appearing simple ovarian cyst morphology with the peritoneal nodules attributed to it on imaging.` };
  }
  return {};
}

function preservedOncologyBasis(earlier, qualifying) {
  if (!qualifying.length) return "";
  const source = lesionNumber(earlier.lesion);
  const remainsQualifying = observation => qualifying.some(current => observation?.id === current.id &&
    observation.cause === current.cause &&
    (observation.cause !== "attributed" || (source && lesionNumber(observation.source) === source && current.source === source)));
  if (Array.isArray(earlier.oncologyObservations)) {
    return describePeritonealBasis(earlier.oncologyObservations.filter(remainsQualifying), true);
  }
  // Older snapshots stored either these fixed labels or the observation IDs.
  const known = [{ id: "ascites", cause: "unexplained" }, { id: "nodules", cause: "unexplained" },
    ...(source ? [{ id: "nodules", cause: "attributed", source }] : [])];
  const saved = earlier.oncologyAtAssessment || earlier.oncology;
  const former = [...new Set([
    ...(typeof saved === "string" ? saved.split(" and ") : []),
    ...(Array.isArray(earlier.oncologyPeritoneal) ? earlier.oncologyPeritoneal : []),
  ])].flatMap(label => known.find(observation => label === observation.id ||
    label === describePeritonealBasis([observation], true)) || []);
  return describePeritonealBasis(former.filter(remainsQualifying), true);
}

// A technical reassessment cannot turn yesterday's attribution into today's.
function changedOncologyHistory(row, qualifying) {
  if (!row?.oncologyObservations?.length || !row.oncologyAtAssessment ||
      preservedOncologyBasis(row, qualifying) === row.oncologyAtAssessment) return "";
  const target = row.lesion ? "lesion #" + row.lesion : "the earlier unnumbered lesion";
  const basis = describePeritonealBasis(row.oncologyObservations, true);
  return `The earlier assessment of ${target} supported gynecologic oncology referral and protocol imaging based on ${basis}. This was a recommendation only. Reconcile it with the changed findings.`;
}

function historicalReferral(earlier, qualifying) {
  if (!earlier) return {};
  const plan = referralPlan(earlier, []);
  const previouslyEscalated = preservedOncologyBasis(earlier, qualifying);
  if (previouslyEscalated && plan.kind !== "oncology") return {
    kind: "oncology", text: `The earlier assessment of this lesion supported gynecologic oncology referral and protocol imaging based on ${previouslyEscalated}. This is historical advice. Reconcile it with the latest description.`,
  };
  if (!plan.action) return {};
  const text = plan.kind === "gynecology"
    ? `Gynecologist evaluation was indicated for this lesion based on ${plan.basis}.`
    : `The earlier assessment of this lesion supported ${plan.action} based on ${plan.basis}.`;
  return { kind: plan.kind, text: `${text} This is historical advice. Reconcile it with the latest description.` };
}

function unresolvedLesionActions(latest, earlier, qualifying, label) {
  const observed = { us_finding: latest.finding, ...latest.descriptors };
  const tissue = retainedCystTissue(observed);
  const contour = competingSolidContour(observed);
  const reviewedTissue = !latest.eligible && tissue ? { ...tissue, confirmed: false, confirmedHighRisk: false } : tissue;
  const qualifyingFindings = describePeritonealBasis(qualifying, true);
  const solid = latest.finding === "solid";
  const morphology = solid ? Object.values(conditionalSolidCare(observed, qualifyingFindings)).filter(Boolean)
    : conditionalMorphologyReferrals(observed, reviewedTissue, qualifyingFindings);
  if (isSimpleFinding(latest.finding) && !hasExplicitSimpleMorphology(latest)) {
    morphology.push(simpleMorphologyReview(latest.simpleMorphology));
  }
  if (!earlier && !contour && !morphology.length && !qualifying.length && latest.descriptors) return "";
  const reasons = [`${label} needs prompt reconciliation${!contour && !morphology.length ? ". Reassess the recorded morphology with the interpreting clinician." : "."}`];
  if (contour) reasons.push(competingContourReview(contour));
  else if (latest.description) reasons.push(`Latest recorded description: ${latest.description}.`);
  if (earlier && earlier.finding !== latest.finding) reasons.push(`Compare with the previous documented finding: ${earlier.description}.`);
  if (!latest.eligible) reasons.push("Confirm eligibility for O-RADS US malignancy risk assessment before applying these recommendations.");
  reasons.push(...morphology);
  if (earlier && latest.eligible && hasExplicitSimpleMorphology(latest) && !Number.isFinite(positiveNumber(latest.descriptors?.us_size))) {
    const { action, kind } = referralPlan(earlier, qualifying);
    if (kind === "reconciliation") reasons.push(`The earlier recorded finding was ${earlier.description}. ${action} Confirm its current largest diameter as part of that review.`);
  }
  if (!solid && qualifying.length && !reviewedTissue?.historical) {
    reasons.push(`Evaluate the current finding of ${qualifyingFindings} separately. If reassessment confirms O-RADS US 3–5 morphology, ${conditionalHighRiskCare}.`);
  } else if (!solid && !latest.descriptors && latest.finding !== "normal") {
    reasons.push(`If reassessment confirms high-risk morphology, ${conditionalHighRiskCare}.`);
  }
  return reasons.join(" ");
}

function technicalPeritonealReview(record, qualifying) {
  const review = `Promptly evaluate ${describePeritonealBasis(qualifying, true)}.`;
  return oncologyReferral(record, qualifying).currentPeritonealEvidence
    ? `${review} If reassessment confirms US 3–5 morphology with those findings, ${conditionalHighRiskCare}. For US 1 or 2 morphology, investigate other causes.`
    : `${review} Investigate other causes and reconcile the findings with this lesion on specialist clinical and imaging review.`;
}

function priorFindings(vals, row) {
  return peritonealFindings({ ...vals, study_complete: "yes", us_finding: row.finding, us_lesion_number: row.lesion });
}

// Report the same morphology, required clarification and conditional plan
// whether a lesion is currently selected or earlier on this examination.
function conditionalCare(label, report) {
  const morphology = report["Morphology assessment"] || report["O-RADS Category"];
  const plan = report["Conditional lesion plan"] || report["Conditional cyst plan"];
  return [`${label}, review the peritoneal findings.`, morphology, report.Management, plan].filter(Boolean).join(" ");
}

function separateClassicCare(vals, row, target, qualifying) {
  const findings = priorFindings(vals, row);
  const assessment = reassessClassicHistory(row, vals, findings.clearForCurrentLesion);
  const label = `For ${target} (${assessment.Lesion || "earlier classic finding"})`;
  if (!assessment.grade) return { referral: `${label}, reassess the prior findings. ${assessment.Management}` };
  if (assessment.grade === 3 && qualifying.length) {
    return { referral: `${label}, ${describePeritonealBasis(qualifying, true)} supports O-RADS US 5. Arrange gynecologic oncology referral and protocol imaging.` };
  }
  if (qualifying.some(observation => observation.cause === "attributed")) {
    return { referral: `Arrange specialist clinical and imaging review for ${target} to reconcile ${assessment.Lesion} with its attributed peritoneal nodules.` };
  }
  if (!findings.clearForCurrentLesion) {
    const report = gradeUSMorphology(assessment.grade, {}, assessment.Management, findings, true);
    return { conditional: conditionalCare(label, report) };
  }
  const choice = assessment["Selected confirmation plan"];
  const plan = `${label}, use this plan only if independently managed after evaluating the peritoneal findings. ${assessment.Management}`;
  return { followUp: choice ? `${plan} Selected confirmation plan: ${choice}.` : plan };
}

function separateSimpleCare(vals, row, target, plan) {
  // A confirmed attribution or escalation takes precedence over surveillance.
  if (plan.action && plan.kind !== "gynecology") return;
  const size = positiveNumber(row.descriptors?.us_size);
  if (!Number.isFinite(size)) return;
  const menopause = menopauseAssessment(vals);
  const report = confirmedSimpleReport(size, menopause, priorFindings(vals, row), {});
  const label = `For ${target} (${report.Lesion})`;
  if (report["Conditional cyst plan"] && (report.Assessment || !combinedObservationResolved(vals))) {
    return { conditional: conditionalCare(label, report) };
  }
  if (plan.action) return;
  const care = report.Assessment ? `${report["Morphology assessment"]} ${report.Management}` : simpleSurveillance(size, menopause);
  return { followUp: `${label}, use this plan only if independently managed after evaluating the peritoneal findings. ${care.endsWith(".") ? care : care + "."}` };
}

// A technical limitation survives incomplete edits. A diagnostic assessment
// resolves only its own target. An unseen ovary has no lesion number.
function incompleteTargets(vals, current, scopes) {
  const pending = new Map();
  const latest = new Map();
  for (const row of [...previousLesionFindings(vals), current]) {
    if (!row) continue;
    const key = referralTarget(row);
    if (!key) continue;
    latest.set(key, row);
    if (row.technicallyLimited) {
      pending.set(key, row);
    } else if (row.eligible && recordedAssessmentStatus(row) === "confirmed") {
      const site = recordedAnatomy(row);
      if (pending.has(key) && compatibleAnatomy(recordedAnatomy(pending.get(key)), site)) pending.delete(key);
    }
  }
  // Only the most recent assessment can confirm the link. A correction or
  // pending edit must not reuse a superseded visualization of the ovary.
  for (const row of latest.values()) {
    if (!row.resolvedOvaryContext || !row.eligible || recordedAssessmentStatus(row) !== "confirmed" ||
        recordedAnatomy(row) !== "ovarian") continue;
    const ovary = referralTarget({ lesion: null, context: row.resolvedOvaryContext });
    if (pending.get(ovary)?.anatomy === "expected_ovary") pending.delete(ovary);
  }
  for (const scope of scopes.filter(excludesTarget)) {
    const key = referralTarget(scope);
    const limit = pending.get(key);
    if (limit && (scope.lesion || compatibleAnatomy(recordedAnatomy(scope), recordedAnatomy(limit)))) pending.delete(key);
  }
  return pending;
}

function incompleteCare(row) {
  const site = recordedAnatomy(row);
  const target = site === "expected_ovary" ? "the earlier expected unseen ovary"
    : row.lesion ? `lesion #${row.lesion}` : "the earlier unnumbered lesion";
  const detail = site && site !== "expected_ovary" && site !== "lesion" ? ` (${site} target)` : "";
  return `For ${target}${detail}, the earlier O-RADS US 0 assessment remains incomplete due to technical limitations. Repeat ultrasound or MRI.`;
}

function separateLesionCare(vals, current) {
  const scopes = scopeRecords(vals);
  const incomplete = incompleteTargets(vals, current, scopes);
  const byTarget = new Map();
  const openScopes = scopes.filter(row => row.disposition !== "corrected");
  for (const row of priorDiagnoses(vals)) {
    const target = referralTarget(row);
    if (!target || sameScopeTarget(row, vals)) continue;
    if (!byTarget.has(target)) byTarget.set(target, []);
    byTarget.get(target).push(row);
  }
  const referrals = [];
  const conditional = [];
  const followUp = [];
  let earlierIncomplete;
  for (const row of incomplete.values()) {
    if (!sameScopeTarget(row, vals)) followUp.push(incompleteCare(row));
    else if (!technicalTarget(vals) || !scopeAssessment(vals).eligible) earlierIncomplete = incompleteCare(row);
  }
  for (const [target, history] of byTarget) {
    const { latest, earlier, status } = reviewHistory(history, scopes);
    const diagnosticTarget = { modality: "us", study_complete: "yes", us_finding: latest.finding, us_exam_context: true };
    if (status === "excluded" || openScopes.some(row =>
      referralTarget(row) === target && needsScopeResolution(row, diagnosticTarget))) continue;
    const qualifying = qualifyingPeritonealObservations(vals, lesionNumber(latest.lesion));
    const targetLabel = latest.lesion ? `lesion #${latest.lesion}` : "the earlier unnumbered lesion";
    const limitation = incomplete.get(target);
    const diagnosis = status === "confirmed" ? latest : earlier;
    // Some saved exams reused a context for an unseen ovary and a separate lesion.
    if (limitation && compatibleAnatomy(recordedAnatomy(limitation), recordedAnatomy(diagnosis || latest))) {
      const historical = historicalReferral(diagnosis, qualifying);
      if (historical.text) referrals.push(`For ${targetLabel}, review the previous recommendation. ${historical.text}`);
      const changed = changedOncologyHistory(diagnosis, qualifying);
      if (changed) referrals.push(`Historical recommendation: ${changed}`);
      if (qualifying.length) {
        referrals.push(`Review ${targetLabel}. ${technicalPeritonealReview(diagnosis || latest, qualifying)}`);
      }
      continue;
    }
    const plan = status === "confirmed" || (latest.eligible && latest.peritonealEscalationEligible) ? referralPlan(latest, qualifying) : {};
    if (status === "confirmed" && latest.eligible) {
      const care = latest.finding === "classic_benign" && latest.classic
        ? separateClassicCare(vals, latest, targetLabel, qualifying)
        : hasExplicitSimpleMorphology(latest) && separateSimpleCare(vals, latest, targetLabel, plan);
      if (care) {
        if (care.referral) referrals.push(care.referral);
        if (care.conditional) conditional.push(care.conditional);
        if (care.followUp) followUp.push(care.followUp);
        continue;
      }
    }
    if (status === "unresolved") {
      const label = latest.lesion ? `The latest assessment of lesion #${latest.lesion}` : priorAssessmentLabel(latest);
      const actions = unresolvedLesionActions(latest, earlier, plan.currentPeritonealEvidence ? [] : qualifying, label);
      const historical = historicalReferral(earlier, qualifying).text;
      if (actions) referrals.push(actions);
      if (historical) referrals.push(historical);
    }
    const { action, basis, currentPeritonealEvidence, kind } = plan;
    if (!action) continue;
    if (kind === "reconciliation") {
      referrals.push(action);
      continue;
    }
    const label = priorAssessmentLabel(latest);
    referrals.push(currentPeritonealEvidence
      ? `${label} and the current finding of ${basis} support ${action}. Review this recommendation promptly and separately.`
      : `${label} supported ${action} based on ${basis}. Review that recommendation separately.`);
    if (kind === "gynecology") {
      referrals.push(`If ${targetLabel} remains US 3 after reassessment and is not surgically excised, ${lowRiskImaging}`);
    }
  }
  return {
    ...(referrals.length && { "Separate lesion referral": referrals.join(" ") }),
    ...(conditional.length && { "Separate lesion conditional plan": conditional.join(" ") }),
    ...(followUp.length && { "Separate lesion follow-up": followUp.join(" ") }),
    ...(earlierIncomplete && { "Earlier incomplete assessment": earlierIncomplete }),
  };
}

export const hasClearFluidAssessment = vals =>
  ["none", "nonqualifying", "cul_de_sac_only", "qualifying_other_cause"].includes(vals.us_ascites);

export function combinedObservationResolved(vals) {
  if (!hasClearFluidAssessment(vals) && vals.us_ascites !== "qualifying_unexplained") return false;
  const nodules = vals.us_peritoneal_nodules;
  return ["none", "other_cause", "unexplained"].includes(nodules) ||
    (nodules === "lesion_attributed" && Boolean(lesionNumber(vals.us_nodule_target)));
}

function peritonealFindings(vals) {
  const { us_ascites: fluid, us_peritoneal_nodules: nodules } = vals;
  const fluidLabel = fluid === "cul_de_sac_only" ? "Fluid confined to the cul-de-sac (below the O-RADS ascites threshold)"
    : fluidOptions.find(option => option.value === fluid)?.label;
  const current = currentUSLesionNumber(vals);
  const unseenOvary = isExpectedUnseenOvary(vals);
  const source = lesionNumber(vals.us_nodule_target);
  const linked = nodules === "lesion_attributed" && current && source === current &&
    vals.study_complete === "yes" && Boolean(vals.us_finding);
  const otherLesion = nodules === "lesion_attributed" && current && source && source !== current;
  let noduleLabel = noduleOptions.find(option => option.value === nodules)?.label;
  if (nodules === "lesion_attributed") {
    if (linked) noduleLabel = `Peritoneal nodules attributed on imaging to this adnexal lesion (lesion #${source}) after other causes were considered`;
    else if (otherLesion) noduleLabel = `Peritoneal nodules attributed on imaging to lesion #${source}. The current assessment is for lesion #${current}`;
    else if (source && unseenOvary) noduleLabel = `Peritoneal nodules attributed on imaging to lesion #${source}. The expected unseen ovary is assessed separately`;
    else if (source) noduleLabel = `Peritoneal nodules attributed on imaging to lesion #${source}. Reconfirm the currently assessed lesion and its relationship to the nodules`;
    else noduleLabel = "Peritoneal nodules were attributed to an adnexal lesion. Reconfirm whether that attribution applies to the current finding";
  }
  const notes = [fluidLabel || "Confirm whether qualifying ascites is present and its cause", noduleLabel || "Confirm whether peritoneal nodules are present and their cause"];
  const earlier = [vals.peritoneal, vals.us_peritoneal].filter(Boolean);
  if (earlier.length) {
    if (fluidLabel && noduleLabel) {
      notes.push(!combinedObservationResolved(vals)
        ? "The current examination records the fluid and nodule assessments separately from the earlier combined entry"
        : "The current separate assessments supersede the earlier combined entry");
    } else {
      if (hasCombinedHistory(vals)) notes.push("An earlier combined answer recorded ascites or nodules");
      if (earlier.includes("other_cause")) notes.push("An earlier answer recorded a separate cause without identifying which finding it explained");
      if (earlier.includes("none")) notes.push("An earlier combined negative is historical and is not linked to this ultrasound examination");
      notes.push("Reconfirm ascites and peritoneal nodules separately");
    }
  }
  const qualifying = qualifyingPeritonealObservations(vals, linked ? current : null);
  const qualifyingFindings = describePeritonealBasis(qualifying);
  const nodulesClearForCurrentLesion = ["none", "other_cause"].includes(nodules) || otherLesion;
  const fluidActions = {
    none: "", nonqualifying: "", cul_de_sac_only: "",
    qualifying_unexplained: "Investigate other causes of the unexplained ascites with the interpreting clinician.",
    qualifying_other_cause: "Continue clinical evaluation and management of the confirmed separate cause of the ascites.",
    qualifying_cause_uncertain: "Investigate the cause of the documented ascites with the interpreting clinician.",
  };
  const fluidCare = Object.hasOwn(fluidActions, fluid) ? fluidActions[fluid] : "Clarify whether qualifying ascites is present and evaluate its cause if confirmed.";
  const noduleActions = {
    none: "",
    other_cause: "Continue clinical evaluation and management of the confirmed separate cause of the peritoneal nodules.",
    unexplained: "Promptly evaluate the peritoneal nodules with the interpreting clinician, investigate other causes and determine their relationship to the adnexal finding.",
    present_cause_uncertain: "Promptly evaluate the peritoneal nodules with the interpreting clinician to determine their cause and relationship to the adnexal finding.",
    lesion_attributed: linked ? "Arrange specialist clinical and imaging review to reconcile the adnexal lesion with the peritoneal nodules attributed to it."
      : otherLesion ? `Assess lesion #${source} and its attributed peritoneal nodules separately from lesion #${current}.`
      : source && unseenOvary ? `Assess lesion #${source} and its attributed peritoneal nodules separately from the expected unseen ovary.`
      : !current && source ? `Confirm whether the current lesion is the documented nodule source, lesion #${source}. If it is distinct, assign an unused lesion number.`
      : "Reconcile the peritoneal nodules with the interpreting clinician and confirm which lesion they are attributed to.",
  };
  const noduleCare = Object.hasOwn(noduleActions, nodules) ? noduleActions[nodules] : "Clarify whether peritoneal nodules are present and evaluate their cause if confirmed.";
  const peritonealCare = [fluidCare, noduleCare].filter(Boolean).join(" ");
  return { current, otherLesion, qualifying, qualifyingFindings, nodulesClearForCurrentLesion, clearForCurrentLesion: hasClearFluidAssessment(vals) && nodulesClearForCurrentLesion,
    observation: notes.join(". ") + ".", peritonealCare };
}

// A resolved historical observation cannot veto the current plan.
export const canSelectClassicPlan = (vals, scope = scopeAssessment(vals), findings = peritonealFindings(vals)) =>
  scope.eligible && findings.clearForCurrentLesion;

function excludedReport(vals, outstanding, info, peritonealCare) {
  if (!outstanding.length) return;
  const reasons = outstanding.map(row => scopeReason(row.scope).label).join(". ");
  const active = outstanding.some(row => row.scope === vals.us_simple_applicability);
  const care = outstanding.some(row => row.scope !== "no_assessable_target")
    ? `${active ? "Recorded exclusion" : "Unresolved earlier exclusion for this target"}: ${reasons}. Evaluate and manage the identified condition using its clinical pathway.`
    : "No assessable target has been established. Evaluate any separate clinical or peritoneal findings on their own merits.";
  const review = active ? "" : "If the prior exclusion was incorrect for this target, review the matching record and explicitly confirm current eligibility.";
  return { Assessment: active ? "O-RADS US not applicable" : "O-RADS US eligibility pending",
    "Assessment reason": reasons, ...info, Management: [care, review, peritonealCare].filter(Boolean).join(" "), _severity: "warning" };
}

function simpleMorphologyConflict(vals) {
  // Stored Doppler scores did not localize flow, and generic shadowing did not exclude edge artifact.
  return (vals.us_solid_component && vals.us_solid_component !== "none") ||
    (vals.us_inner_wall && vals.us_inner_wall !== "smooth") || vals.us_solid_contour ||
    (vals.us_shadowing && !["no", "edge_only"].includes(vals.us_shadowing)) ||
    (vals.us_color_score && !["1", "lesion_1", "parenchymal_only"].includes(String(vals.us_color_score)));
}


const managementContext = { "Management context": "Initial management guidance is for average-risk patients without acute symptoms." };
const lowRiskImaging = "consider follow-up ultrasound within 6 months.";
const lowRiskPlan = `Gynecologist evaluation. If not surgically excised, ${lowRiskImaging}`;
const intermediateImagingOptions = "specialist ultrasound if available, MRI with an O-RADS MRI score, or imaging per gynecologic oncology protocol";
const intermediateEvaluation = "by a gynecologist with gynecologic oncology consultation or by a gynecologic oncologist";
const intermediateRiskPlan = `Evaluation ${intermediateEvaluation}. Imaging options include ${intermediateImagingOptions}.`;
const conditionalIntermediateRiskCare = `arrange evaluation ${intermediateEvaluation}, and consider ${intermediateImagingOptions}.`;
const highRiskPlan = "Referral to gynecologic oncologist. Imaging per gynecologic oncology protocol.";
const conditionalHighRiskCare = "refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol";

const multipleLesionPlan = "This assessment covers one target. For multiple or bilateral lesions, record each eligible lesion’s own score and plan. Guide overall management by the lesion with the highest O-RADS US score and give separate recommendations when care is independent.";
const categories = {
  1: ["O-RADS US 1 - Normal/Physiologic", "N/A", "success"],
  2: ["O-RADS US 2 - Almost Certainly Benign", "<1%", "success"],
  3: ["O-RADS US 3 - Low Risk", "1% to <10%", "warning"],
  5: ["O-RADS US 5 - High Risk", "≥50%", "danger"],
};

// A stored affirmation of the generic row can support its established referral.
const hasConfirmedLargeUnilocular = vals => vals.us_finding === "unilocular" &&
  vals.us_unilocular_management_row === "generic_confirmed" && vals.us_inner_wall === "smooth" &&
  vals.us_solid_component === "none" && positiveNumber(vals.us_size) >= 10 && !vals.us_solid_contour;

function confirmedSimpleMorphology(vals) {
  return vals.us_finding === "simple_ovarian_cyst" && vals.us_simple_morphology === confirmedSimpleMorphologyCode &&
    Number.isFinite(positiveNumber(vals.us_size)) && !simpleMorphologyConflict(vals);
}

export function hasConfirmedSimpleAssessment(vals) {
  return vals.modality === "us" && vals.study_complete === "yes" &&
    confirmedSimpleMorphology(vals) && scopeAssessment(vals).eligible;
}

function morphologyReferralBasis(vals, classic) {
  const tissue = retainedCystTissue(vals);
  const simple = confirmedSimpleMorphology(vals) && positiveNumber(vals.us_size) >= 10;
  const largeUnilocular = hasConfirmedLargeUnilocular(vals);
  const competingContour = tissue && vals.us_solid_contour;
  const confirmedTissue = tissue?.confirmed && !competingContour;

  if (tissue?.confirmedHighRisk) return { oncology: tissue.highRiskFinding, oncologyMorphology: true };
  if (confirmedTissue && tissue.missingDiscriminator) return { peritonealEscalationEligible: true };
  if (!tissue && classic?.grade === 3) return { gynecology: `the confirmed large classic benign lesion (${classic.Lesion})` };
  return confirmedTissue ? { consultation: tissue.evidence }
    : (simple || largeUnilocular) ? { gynecology: simple ? "the earlier confirmed simple ovarian cyst measuring at least 10 cm"
      : "the confirmed large smooth unilocular cyst without a solid component" } : {};
}

function lesionAssessment(vals, description, { eligible, outstanding } = scopeAssessment(vals), classic) {
  const referral = eligible ? morphologyReferralBasis(vals, classic) : {};
  const confirmedMorphology = eligible && (confirmedSimpleMorphology(vals) || Boolean(classic?.grade || referral.oncology || referral.consultation || referral.gynecology));
  const assessmentStatus = outstanding.length ? "excluded" : confirmedMorphology ? "confirmed" : "unresolved";
  const lesion = lesionNumber(vals.us_lesion_number);
  const anatomy = currentTargetAnatomy(vals);
  const qualifying = qualifyingPeritonealObservations(vals, lesion);
  const oncology = oncologyReferral(referral, qualifying);
  const resolved = confirmedMorphology && anatomy === "ovarian" && vals.us_expected_ovary_link === "same_ovary"
    ? earlierUnseenOvary(vals) : null;
  return { lesion, ...(resolved && { resolvedOvaryContext: resolved.context }), ...(!lesion && { context: unnumberedContext(vals), ...(anatomy && { anatomy }) }), finding: vals.us_finding, description, assessmentStatus,
    eligible, descriptors: targetIdentity(vals).descriptors,
    ...(eligible && classic?.grade && !retainedCystTissue(vals) && { classic: classicHistory(vals, classic) }),
    ...(isSimpleUS(vals) && vals.us_simple_morphology && { simpleMorphology: vals.us_simple_morphology }),
    ...(outstanding.length && { exclusions: outstanding.map(row => row.scope) }),
    ...(oncology.currentPeritonealEvidence && { oncologyAtAssessment: oncology.basis, oncologyObservations: qualifying }), ...referral };
}

export function retainUSLesionFinding(vals, description, { classicRevision = false } = {}) {
  const classic = isClassicUS(vals) ? assessClassicBenignUS(vals, canSelectClassicPlan(vals)) : undefined;
  const assessment = lesionAssessment(vals, description, scopeAssessment(vals), classic);
  const history = previousLesionFindings(vals);
  if (classicRevision && assessment.classic) {
    assessment.classicRevision = true;
    assessment.description = classic.Lesion;
  }
  const sameObservation = row => sameScopeTarget(row, vals) && row.finding === assessment.finding &&
    row.anatomy === assessment.anatomy && row.description === assessment.description && row.assessmentStatus === assessment.assessmentStatus && row.eligible === assessment.eligible &&
    JSON.stringify(row.descriptors) === JSON.stringify(assessment.descriptors) && JSON.stringify(row.exclusions) === JSON.stringify(assessment.exclusions) &&
    JSON.stringify(row.oncologyObservations) === JSON.stringify(assessment.oncologyObservations) &&
    JSON.stringify(row.classic) === JSON.stringify(assessment.classic) &&
    ["resolvedOvaryContext", "simpleMorphology", "oncology", "oncologyAtAssessment", "consultation", "gynecology", "peritonealEscalationEligible"].every(key => row[key] === assessment[key]);
  return [...history.filter(row => !sameObservation(row)), assessment];
}

function earlierReferrals(vals, history, qualifying, currentAssessment) {
  if (!history.length) return {};
  const { latest, earlier, status } = reviewHistory(currentAssessment ? [...history, currentAssessment] : history, scopeRecords(vals));
  // New peritoneal findings cannot establish the current morphology on an
  // incomplete study. Preserve an existing referral if its basis still holds.
  if (!currentAssessment && isTechnicalUS(vals) && status !== "excluded" &&
      oncologyReferral(latest, qualifying).currentPeritonealEvidence) {
    const added = qualifying.filter(observation => !preservedOncologyBasis(latest, [observation]));
    const retained = preservedOncologyBasis(latest, qualifying);
    const reassess = added.length ? technicalPeritonealReview(latest, added) : "";
    if (retained) return {
      oncology: `The earlier assessment of this lesion and the current finding of ${retained} support gynecologic oncology referral and protocol imaging. Review this recommendation promptly with the current findings.`,
      reassess,
    };
    const historical = historicalReferral(status === "confirmed" ? latest : earlier, qualifying);
    return { ...(historical.kind && { [historical.kind]: historical.text }), reassess };
  }
  if (status !== "confirmed") {
    const historical = historicalReferral(earlier, status === "excluded" ? [] : qualifying);
    const independent = !currentAssessment && latest.eligible && latest.peritonealEscalationEligible && qualifying.length
      ? referralPlan(latest, qualifying) : {};
    const reassess = !currentAssessment && status === "unresolved"
      ? unresolvedLesionActions(latest, earlier, independent.currentPeritonealEvidence ? [] : qualifying, "The latest earlier assessment of this lesion") : "";
    if (independent.action) {
      return { oncology: `The earlier assessment of this lesion and the current finding of ${independent.basis} support ${independent.action}. Review this recommendation promptly with the current findings.`, reassess };
    }
    return { ...(historical.kind && { [historical.kind]: historical.text }), reassess };
  }
  if (currentAssessment) return {};
  const { kind, basis, action, currentPeritonealEvidence } = referralPlan(latest, qualifying);
  if (!kind) return {};
  if (kind === "reconciliation") return { reconciliation: action };
  if (currentPeritonealEvidence) return {
    oncology: `The earlier assessment of this lesion and the current finding of ${basis} support ${action}. Review this recommendation promptly with the current findings.`,
  };
  if (kind === "gynecology") return { gynecology: `Gynecologist evaluation was indicated for this lesion based on ${basis}. Review this recommendation with the reassessed morphology.` };
  return { [kind]: `The earlier assessment of this lesion supported ${action} based on ${basis}. Review this recommendation with the current findings.` };
}

function competingSolidContour(vals) {
  return ["unilocular", "multilocular"].includes(vals.us_finding) && vals.us_solid_contour;
}

function competingContourReview(contour) {
  return `A saved ${contour} solid-lesion outer contour conflicts with the cyst description. Promptly reconcile both observations for this lesion with the interpreting clinician.`;
}

function conditionalHistoricalTissueCare(tissue, qualifyingFindings) {
  const confirmTissue = "Confirm that the recorded component is true solid tissue measuring at least 3 mm into the cyst lumen, excluding clot and typical dermoid contents.";
  const discriminator = tissue.unilocular ? "papillary count" : "intralesional color score";
  const confirmation = tissue.unilocular ? "Promptly verify whether the projections are surrounded by fluid on three sides and count the true papillary projections."
    : tissue.localizedColor ? "Verify the recorded intralesional color score and exclude flow in adjacent ovarian tissue."
    : "Promptly confirm the intralesional color score and exclude flow in adjacent ovarian tissue.";
  if (qualifyingFindings) {
    const precedence = `The current finding of ${qualifyingFindings} takes precedence if reassessment confirms O-RADS US 3–5 morphology, including a cyst with a true solid component. In that case, promptly ${conditionalHighRiskCare} without waiting for the ${discriminator}. For US 1 or 2 morphology, investigate other causes.`;
    return [confirmTissue, precedence, confirmation].join(" ");
  }
  const lower = tissue.unilocular ? "fewer than four true papillary projections (or with nonpapillary solid tissue)" : "intralesional CS 1–2";
  const higher = tissue.unilocular ? "four or more true papillary projections in a unilocular cyst"
    : "true solid tissue in a bi- or multilocular cyst with intralesional CS 3–4";
  return [
    confirmTissue,
    confirmation,
    `If true solid tissue is confirmed with ${lower} and no independent high-risk finding is present, ${conditionalIntermediateRiskCare}`,
    `If reassessment confirms ${higher}, promptly ${conditionalHighRiskCare}.`,
  ].join(" ");
}

function conditionalSolidCare(vals, qualifyingFindings) {
  const contour = vals.us_solid_contour;
  const color = /^lesion_([1-4])$/.exec(vals.us_color_score)?.[1];
  const savedColor = /^[1-4]$/.exec(vals.us_color_score)?.[0];
  const broadShadowingRecorded = vals.us_shadowing === "broad_diffuse";
  const nonshadowingRecorded = ["no", "edge_only"].includes(vals.us_shadowing);
  const shadowingEquivocal = vals.us_shadowing === "uncertain";
  const colorVerification = savedColor ? `Verify that the recorded CS ${savedColor} reflects flow within the lesion.` : "Confirm the intralesional Doppler flow and its color score.";
  const verification = ["Verify that the lesion contains at least 80% true solid tissue (excluding blood products and dermoid contents). Confirm the outer contour.",
    colorVerification, "Assess whether shadowing is broad or diffuse. Exclude refractive artifact."].join(" ");
  const mainlySolid = "a primarily solid lesion";
  const documentedHighRisk = [contour === "irregular" && "an irregular outer contour",
    color === "4" && "very strong intralesional flow (CS 4)"].filter(Boolean).join(" or ");
  const highRiskCare = feature => `If reassessment confirms ${mainlySolid} with ${feature}, promptly ${conditionalHighRiskCare}.`;
  if (documentedHighRisk) return { review: verification,
    oncology: [highRiskCare(documentedHighRisk),
      qualifyingFindings && `The current finding of ${qualifyingFindings} also supports that referral if O-RADS US 3–5 morphology is confirmed.`].filter(Boolean).join(" ") };
  if (qualifyingFindings) return { review: verification,
    oncology: `If reassessment confirms O-RADS US 3–5 morphology with ${qualifyingFindings}, ${conditionalHighRiskCare}. For US 1 or 2 morphology, investigate other causes.` };

  const smoothSolid = `${mainlySolid} with a smooth outer contour`;
  const noQualifyingPeritoneal = "no qualifying ascites or peritoneal nodules";
  const possibleCS2or3 = !color || color === "2" || color === "3";
  const lowerRiskFlow = [(!color || color === "1") && "intralesional CS 1",
    possibleCS2or3 && !nonshadowingRecorded && !shadowingEquivocal && "intralesional CS 2–3 with broad or diffuse shadowing"].filter(Boolean).join(" or ");
  const lowerCare = lowerRiskFlow && `If reassessment confirms ${smoothSolid}, ${lowerRiskFlow}, and ${noQualifyingPeritoneal}, arrange gynecologist evaluation, consider follow-up ultrasound within 6 months if the lesion is not surgically excised, and consider specialist ultrasound if available or MRI with an O-RADS MRI score.`;
  const middleShadowing = shadowingEquivocal ? "no qualifying shadowing or shadowing that remains equivocal after assessment (ACR Governing Concept 8)"
    : "no broad or diffuse shadowing";
  const intermediateCare = possibleCS2or3 && !broadShadowingRecorded &&
    `If reassessment confirms ${smoothSolid}, ${middleShadowing}, intralesional CS 2–3, and ${noQualifyingPeritoneal}, ${conditionalIntermediateRiskCare}`;
  const missingHighRiskFeature = [contour !== "smooth" && "an irregular outer contour", !color && "very strong intralesional flow (CS 4)"].filter(Boolean).join(" or ");
  return { review: [verification, lowerCare].filter(Boolean).join(" "),
    oncology: [intermediateCare, missingHighRiskFeature && highRiskCare(missingHighRiskFeature)].filter(Boolean).join(" ") };
}

function conditionalMorphologyReferrals(vals, tissue, qualifyingFindings) {
  const findings = [];
  if (["unilocular", "multilocular"].includes(vals.us_finding) && vals.us_solid_contour === "irregular") {
    findings.push(`If a primarily solid lesion with an irregular outer contour is confirmed (at least 80% true solid tissue, excluding blood products and dermoid contents), ${conditionalHighRiskCare}.`);
  }
  if (tissue?.historical) {
    findings.push(conditionalHistoricalTissueCare(tissue, qualifyingFindings));
  } else if (tissue?.missingDiscriminator === "papillary_count") {
    findings.push("Promptly confirm the number of true papillary projections. " +
      `If there are fewer than four or the solid tissue is nonpapillary, and no independent high-risk finding is present, ${conditionalIntermediateRiskCare} If four or more true papillary projections are confirmed, promptly ${conditionalHighRiskCare}.`);
  } else if (tissue?.missingDiscriminator === "intralesional_color") {
    findings.push("Promptly confirm the intralesional color score and exclude flow in adjacent ovarian tissue. " +
      `If intralesional CS 1–2 is confirmed and no independent high-risk finding is present, ${conditionalIntermediateRiskCare} If intralesional CS 3–4 is confirmed, promptly ${conditionalHighRiskCare}.`);
  } else if (tissue?.highRiskFinding && !tissue.confirmedHighRisk) {
    const timing = vals.us_solid_contour ? "promptly " : "";
    findings.push(`If reassessment confirms ${tissue.highRiskFinding}, ${timing}${conditionalHighRiskCare}.`);
  } else if (tissue && (!tissue.confirmed || vals.us_solid_contour)) {
    findings.push(`If ${tissue.evidence} is confirmed, arrange gynecologic oncology consultation or evaluation by a gynecologic oncologist.`);
  }
  return findings;
}

function conditionalReferrals(vals, tissue, qualifyingFindings, clearForCurrentLesion) {
  const findings = conditionalMorphologyReferrals(vals, tissue, qualifyingFindings);
  if (qualifyingFindings && vals.us_finding !== "normal" && !tissue?.historical) {
    findings.push(`If reassessment confirms O-RADS US 3–5 morphology with ${qualifyingFindings}, ${conditionalHighRiskCare}. For US 1 or 2 morphology, investigate other causes.`);
  } else if (!clearForCurrentLesion && tissue?.confirmed && !vals.us_solid_contour && !tissue.confirmedHighRisk) {
    findings.push(`Clarify the qualifying peritoneal findings. If unexplained qualifying ascites or peritoneal nodules are confirmed for this lesion, ${conditionalHighRiskCare}.`);
  }
  return findings;
}

export function assessReclassifiedUS(vals, lesion) {
  const peritoneal = peritonealFindings(vals);
  const { current, qualifying, qualifyingFindings, clearForCurrentLesion, observation, peritonealCare } = peritoneal;
  const scope = scopeAssessment(vals);
  const { eligible, earlier, outstanding } = scope;
  const classic = assessClassicBenignUS(vals, canSelectClassicPlan(vals, scope, peritoneal));
  const history = priorDiagnoses(vals).filter(row => sameScopeTarget(row, vals));
  const assessment = lesionAssessment(vals, lesion, scope, classic);
  const previous = earlierReferrals(vals, history, qualifying, assessment);
  const info = { ...(current && { "Assessed lesion number": String(current) }), Lesion: lesion || "Current ultrasound finding needs characterization",
    ...(history.length && { "Earlier lesion assessment": describeLesionHistory(history) }),
    ...(earlier && { "Earlier target assessment": earlier }), "Peritoneal findings": observation,
    ...separateLesionCare(vals, assessment),
    Guideline: "ACR O-RADS US v2022", ...(eligible && managementContext) };
  const earlierCare = [previous.oncology, previous.consultation].filter(Boolean).join(" ");
  const urgent = classic && qualifyingFindings && [
    "Promptly reassess the lesion and reconcile the peritoneal findings with the interpreting clinician.",
    ...conditionalReferrals(vals, null, qualifyingFindings, clearForCurrentLesion),
  ].join(" ");
  if (!eligible) {
    const excluded = excludedReport(vals, outstanding, info, peritonealCare);
    const earlierReferral = [previous.gynecology, earlierCare].filter(Boolean).join(" ");
    if (excluded) return { ...excluded, ...(earlierReferral && { "Earlier lesion referral": earlierReferral }) };
    const next = "Reassess the current finding and confirm its eligibility for O-RADS US malignancy risk assessment." +
      (classic && !vals.us_classic_subtype ? " Identify the classic benign subtype." : "");
    return { Assessment: "O-RADS US eligibility pending", ...info, ...(earlierReferral && managementContext),
      Management: [next, earlierReferral && urgent, peritonealCare].filter(Boolean).join(" "),
      ...(classic && earlierReferral ? { "Earlier lesion referral": earlierReferral } : {
        ...(previous.gynecology && { "Lesion referral": previous.gynecology }),
        ...(earlierCare && { "Gynecologic oncology care": earlierCare }),
      }),
      _severity: "warning" };
  }
  // Keep the reassessment pathway for an untyped handoff from a prior target.
  if (classic && (vals.us_classic_subtype || !history.length) && !retainedCystTissue(vals)) {
    const { grade, Assessment, Management, ...details } = classic;
    // A second subtype edit can otherwise hide the reason for the earlier
    // escalation. Only the current morphology can trigger a new referral.
    const revised = !earlierCare && !assessment.oncologyAtAssessment &&
      history.findLast(row => !row.classicRevision || row.oncologyAtAssessment);
    const prior = revised?.classicRevision && historicalReferral(revised, qualifying);
    const referral = [previous.gynecology, earlierCare || (prior?.kind === "oncology" && prior.text),
      previous.reconciliation].filter(Boolean).join(" ");
    const context = { ...info, ...details, ...(referral && { "Earlier lesion referral": referral }),
      ...(previous.reassess && { "Earlier lesion reassessment": previous.reassess }) };
    if (!grade) {
      const next = urgent && vals.us_classic_confidence === "suggestive"
        ? "Defer routine follow-up until higher-risk morphology has been excluded." : Management;
      return { Assessment, ...context, Management: [urgent, next, peritonealCare].filter(Boolean).join(" ") };
    }
    return gradeUSMorphology(grade, context, Management, peritoneal, true);
  }
  const morphologyReferral = morphologyReferralBasis(vals);
  const { consultation, gynecology } = morphologyReferral;
  const oncology = oncologyReferral(morphologyReferral, qualifying).basis;
  const tissue = retainedCystTissue(vals);
  const solidCare = vals.us_finding === "solid" ? conditionalSolidCare(vals, qualifyingFindings) : null;
  const oncologyCare = [
    oncology ? `The confirmed finding of ${oncology} supports oncology care. ${highRiskPlan}` : earlierCare,
    !oncology && consultation && intermediateRiskPlan,
    ...(solidCare ? [solidCare.oncology] : conditionalReferrals(vals, tissue, oncology ? "" : qualifyingFindings, oncology || clearForCurrentLesion)),
  ].filter(Boolean).join(" ");
  const referral = gynecology ? `Arrange gynecologist evaluation for ${gynecology}.` : previous.gynecology;
  const conflictingContour = competingSolidContour(vals);
  const normal = vals.us_finding === "normal";
  const next = normal
    ? ["Confirm whether this is a normal ovary or a physiologic finding with the interpreting clinician. An established normal or physiologic finding requires no lesion-directed management.",
      qualifyingFindings && "If a normal ovary or physiologic finding is confirmed, investigate other causes of the peritoneal findings."].filter(Boolean).join(" ")
    : "Reassess the lesion with the interpreting clinician using the ACR O-RADS US lexicon and assessment table. Determine management from the reassessed morphology and peritoneal findings.";
  return { Assessment: "O-RADS US reassessment required", ...info, Management: [next, solidCare?.review].filter(Boolean).join(" "),
    ...(conflictingContour && { "Competing solid finding": competingContourReview(conflictingContour) }),
    ...(referral && !oncology && { "Lesion referral": referral }),
    ...(oncologyCare && { "Gynecologic oncology care": oncologyCare }),
    ...(peritonealCare && { "Separate peritoneal care": peritonealCare }),
    "Overall management": multipleLesionPlan, _severity: oncology ? "danger" : "warning" };
}

function priorSimpleAssessmentInfo(vals, current) {
  const history = priorDiagnoses(vals).filter(row => sameScopeTarget(row, vals));
  if (!history.length) return {};
  const info = { "Earlier lesion assessment": describeLesionHistory(history) };
  const currentAssessment = vals.study_complete === "yes" && vals.us_finding ? lesionAssessment(vals, "") : undefined;
  const qualifying = qualifyingPeritonealObservations(vals, current);
  const previous = earlierReferrals(vals, history, qualifying, currentAssessment);
  if (isTechnicalUS(vals)) {
    const changed = changedOncologyHistory(history.at(-1), qualifying);
    if (changed) info["Historical recommendation"] = changed;
  }
  const referral = previous.oncology || previous.consultation || previous.gynecology || previous.reconciliation;
  if (referral) {
    const context = isTechnicalUS(vals) ? "the current technical limitations" : "the current reassessment";
    info["Earlier lesion referral"] = `${referral} Reconcile the earlier recommendation with ${context}.`;
    const anatomy = currentTargetAnatomy(vals);
    if (!current && anatomy && anatomy !== "lesion" && recordedAnatomy(history.at(-1)) === "lesion") {
      info["Earlier lesion referral"] += " Confirm that the earlier unnumbered finding concerns this lesion before carrying forward its referral.";
    }
  }
  if (previous.reassess) info["Earlier lesion reassessment"] = previous.reassess;
  return info;
}

function menopauseAssessment(vals) {
  const pre = vals.us_menopausal === "premenopausal";
  const useAge = vals.us_menopausal === "uncertain_or_uterus_absent";
  const age = useAge ? positiveNumber(vals.us_simple_age) : NaN;
  const post = vals.us_menopausal === "postmenopausal" || (useAge && age > 50);
  const unknown = !pre && !post;
  return { pre, post, useAge, age, unknown };
}

function simpleSurveillance(size, { pre, useAge, age, unknown }) {
  if (size > 3 && size <= 5 && unknown) return useAge && age === 50
    ? "Confirm menopausal status. If premenopausal, no routine imaging follow-up. If postmenopausal, follow-up ultrasound in 12 months."
    : "Confirm menopausal status to determine the initial follow-up recommendation.";
  return size > 5 || (!pre && size > 3) ? "Follow-up ultrasound in 12 months" : "No routine imaging follow-up";
}

export function assessSimpleOvarianCyst(vals) {
  const peritoneal = peritonealFindings(vals);
  const { current, observation, peritonealCare } = peritoneal;
  const { earlier, eligible, outstanding, unresolvedUnseenOvary } = scopeAssessment(vals);
  const info = { ...(earlier && { "Earlier target assessment": earlier }), ...(current && { "Assessed lesion number": String(current) }),
    "Peritoneal findings": observation,
    ...separateLesionCare(vals, isSimpleUS(vals) ? lesionAssessment(vals, "") : null),
    Guideline: "ACR O-RADS US v2022", ...(eligible && managementContext) };
  const anatomy = technicalTarget(vals);
  if (anatomy) info["Technical target"] = anatomy.label;
  const scope = vals.us_simple_applicability;
  const blocked = !eligible && excludedReport(vals, outstanding, info, peritonealCare);
  if (blocked) return blocked;
  const pending = reason => ({ Assessment: "Final O-RADS US category pending", ...info,
    ...(!(eligible && confirmedSimpleMorphology(vals)) && priorSimpleAssessmentInfo(vals, current)),
    Management: [reason, peritonealCare].filter(Boolean).join(" "), _severity: "warning" });
  const excluded = scope === "other_adnexal";
  if (!excluded && vals.study_complete === "no") return pending("The earlier incomplete response did not establish technical inadequacy. Confirm whether the evaluation is diagnostic or technical limitations prevent characterization, then identify the intended target.");
  if (!excluded && !isTechnicalUS(vals) && !isSimpleFinding(vals.us_finding)) return pending("Confirm examination status and select the primary ultrasound finding before assigning a category.");
  if (!eligible) {
    if (unresolvedUnseenOvary) return pending("Review the examination record or consult the interpreting clinician to establish which target the earlier finding concerns and its relationship to the expected unseen ovary. Continue care for any unresolved earlier diagnosis under its own clinical pathway. If the record confirms that the expected ovary is a separate target, record that confirmation in the eligibility question. Defer the O-RADS US category while the relationship remains uncertain.");
    if (anatomy) return pending(technicalScopeResolution.showIf(vals)
      ? "Review the earlier findings, then confirm eligibility for this technical target using the separate eligibility question."
      : "Review the earlier clinical findings and establish which target this assessment concerns. For a distinct lesion, enter its lesion number. If the linkage remains uncertain, defer risk assessment.");
    if (!isTechnicalUS(vals) && technicalTargets.some(option => option.value === scope)) return pending("The saved technical target does not confirm a diagnostic simple ovarian cyst. Reassess the current lesion and select the appropriate diagnostic adnexal pathway.");
    if (isTechnicalUS(vals) && scope === "other_adnexal") return pending("The earlier grouped adnexal answer does not specify the technical target. Select the suspected tubal lesion, paraovarian cyst or other applicable target.");
    if (isTechnicalUS(vals) && !excluded) return pending("Select the current technical target: an ovarian lesion, tubal lesion, paraovarian cyst or an ovary expected but not visualized. Eligibility resolution alone does not identify the target.");
    if (!excluded) return pending("Confirm eligibility for O-RADS malignancy assessment of the intended target. Review an uncertain origin or alternate diagnosis with the interpreting clinician.");
    return { Assessment: "Simple ovarian cyst pathway not applicable", "Assessment reason": scopeReason(scope).label,
      ...info, Management: ["Assess the identified lesion using the appropriate O-RADS US adnexal pathway.", peritonealCare].filter(Boolean).join(" "), _severity: "warning" };
  }
  if (vals.study_complete === "us_simple_technical") {
    return { "O-RADS Category": "O-RADS US 0 - Incomplete", ...info, ...priorSimpleAssessmentInfo(vals, current),
      Management: ["Technical limitations prevented assessment of the target. Repeat ultrasound or MRI.", peritonealCare].filter(Boolean).join(" "), _severity: "info" };
  }
  if (vals.study_complete !== "yes") return pending("Confirm whether the evaluation is diagnostic or whether technical limitations prevent characterization.");
  info["Overall management"] = multipleLesionPlan;
  if (vals.us_finding === "simple_cyst") return pending("The earlier simple cyst entry did not establish ovarian origin or all simple features. Select the simple ovarian cyst assessment and confirm its morphology, or choose the applicable primary finding.");
  if (simpleMorphologyConflict(vals)) return pending("Recharacterize the lesion. Reconcile the recorded wall, tissue, Doppler or shadowing findings with a simple ovarian cyst before assigning a category.");
  if (vals.us_simple_morphology !== confirmedSimpleMorphologyCode) {
    const size = positiveNumber(vals.us_size);
    return { ...pending(simpleMorphologyReview(vals.us_simple_morphology)), ...(Number.isFinite(size) && { Lesion: `Ovarian cyst ${size} cm` }) };
  }
  const size = positiveNumber(vals.us_size);
  if (!Number.isFinite(size)) return pending("Enter a positive largest lesion diameter in cm.");
  const menopause = menopauseAssessment(vals);
  const { pre, useAge, age, post } = menopause;
  if (size <= 5) {
    let status = pre ? "Premenopausal status recorded." : post ? "Postmenopausal status recorded." : "Menopausal status is unconfirmed.";
    if (useAge && Number.isFinite(age)) status = age > 50 ? `Age ${age} years meets the ACR postmenopausal fallback.` : `Age ${age} years does not meet the ACR postmenopausal fallback. Confirm menopausal status.`;
    info["Menopausal assessment"] = useAge && age === 50
      ? menopauseFallbackAt50
      : `${status} ${menopauseRule}`;
  }
  return confirmedSimpleReport(size, menopause, peritoneal, info);
}

function confirmedSimpleReport(size, menopause, peritoneal, info) {
  const { pre, unknown } = menopause;
  const { clearForCurrentLesion, peritonealCare } = peritoneal;
  if (size <= 3 && unknown) {
    const next = "Confirm menopausal status to distinguish a physiologic follicle from a simple ovarian cyst.";
    return { Assessment: "Final O-RADS US category pending", ...info, _severity: "warning", Lesion: `Simple ovarian cyst ${size} cm`,
      "Morphology assessment": "US 1 if a premenopausal follicle; US 2 if postmenopausal.",
      ...(clearForCurrentLesion ? { Management: `${next} Neither category requires routine imaging follow-up at this size.`,
        ...(peritonealCare && { "Separate peritoneal care": peritonealCare }) } : peritonealCare && { Management: `${peritonealCare} ${next}`,
        "Conditional cyst plan": "If the cyst is independently managed after the peritoneal evaluation, neither category requires routine imaging follow-up at this size." }) };
  }

  const grade = size >= 10 ? 3 : (pre && size <= 3 ? 1 : 2);
  const Lesion = grade === 1 ? `Physiologic follicle ${size} cm` : `Simple ovarian cyst ${size} cm`;
  return gradeUSMorphology(grade, { ...info, Lesion }, grade === 3 ? lowRiskPlan : simpleSurveillance(size, menopause), peritoneal);
}

// ACR assessment table p. 1, footnote ††. A positive observation is not
// sufficient for escalation without the corresponding lesion morphology.
function gradeUSMorphology(morphology, info, plan, peritoneal, classic = false) {
  const { current, otherLesion, qualifyingFindings, nodulesClearForCurrentLesion, clearForCurrentLesion, peritonealCare } = peritoneal;
  const grade = morphology === 3 && qualifyingFindings ? 5 : morphology;
  const kind = classic ? "lesion" : "cyst";
  const planKey = `Conditional ${kind} plan`;
  const prefix = classic ? "Lesion-specific" : "Cyst-specific";
  if (grade === 3 && !clearForCurrentLesion) return {
    Assessment: "Final O-RADS US category pending", ...info,
    Management: `Resolve the outstanding peritoneal assessment before assigning the final category. ${peritonealCare}`,
    "Morphology assessment": `O-RADS US 3 by ${kind} morphology. The final category depends on the peritoneal assessment.`,
    [planKey]: `${prefix} plan if peritoneal assessment confirms US 3 — ${plan}`, _severity: "warning" };
  const management = grade === 5 ? highRiskPlan : plan;
  const [category, risk, severity] = categories[grade];
  const lesionCategory = otherLesion ? `${category} (lesion #${current})` : category;
  const riskLabel = otherLesion ? "Lesion malignancy risk" : (grade <= 2 && peritonealCare ? "Morphology malignancy risk" : "Malignancy Risk");
  if (grade <= 2 && !clearForCurrentLesion) {
    const conditional = `${prefix} plan if the ${classic ? "lesion" : "ovarian finding"} remains independently managed as US ${grade} after the peritoneal evaluation — ${management}`;
    if (!nodulesClearForCurrentLesion) return {
      Assessment: "Final O-RADS US category pending",
      "Morphology assessment": `${category} by ${classic ? "lesion" : "ovarian"} morphology alone. The overall assessment requires review of the peritoneal findings.`,
      ...info, Management: peritonealCare, [planKey]: conditional, _severity: "warning",
    };
    return { "O-RADS Category": lesionCategory, [riskLabel]: risk, ...info,
      Management: peritonealCare, [planKey]: conditional, _severity: "warning" };
  }
  return { "O-RADS Category": lesionCategory, [riskLabel]: risk, ...info, Management: management,
    ...(peritonealCare && { "Separate peritoneal care": peritonealCare }), _severity: grade <= 2 && peritonealCare ? "warning" : severity };
}
