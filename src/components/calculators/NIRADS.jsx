/**
 * NI-RADS Calculator
 *
 * Neck Imaging Reporting and Data System for post-treatment head and neck cancer surveillance.
 * Provides separate categories for primary site and neck nodes with management recommendations.
 *
 * Primary Sources:
 * - Aiken AH, et al. J Am Coll Radiol. 2018 (NI-RADS White Paper)
 * - Krieger DA, et al. AJNR Am J Neuroradiol. 2017 (Validation Study)
 * - Bunch PM, et al. J Am Coll Radiol. 2025 (NI-RADS MRI v2025)
 */

/**
 * The 2018 ACR NI-RADS paradigm covers contrast-enhanced CT and FDG PET/CT only
 * (Bunch 2025). The legacy path needs one of these modalities before it assigns a
 * 2018 category or recurrence rate.
 */
const LEGACY_2018_MODALITIES = new Set(["cect", "pet_ct"]);
const LEGACY_PRIMARY_PET_FINDINGS = new Set([
  "none",
  "physiologic",
  "mild_focal",
  "mild_deep",
  "moderate_deep",
  "intense_focal",
  "focal_no_correlate",
]);
const LEGACY_NECK_PET_FINDINGS = new Set([
  "none",
  "mild_moderate",
  "intense_focal",
]);
const LEGACY_PET_TIMING = new Set(["initial_baseline", "subsequent_surveillance"]);
export const LEGACY_2018_MRI_ERROR =
  "The 2018 NI-RADS system covers CT and PET/CT only. For MRI, choose 2025 MRI under NI-RADS Modality / Version.";
export const LEGACY_2018_MODALITY_REQUIRED_ERROR =
  "Please select the imaging modality (Contrast-Enhanced CT or PET/CT).";
export const LEGACY_2018_PRIOR_REQUIRED_ERROR =
  "Select the prior-imaging status before assigning a 2018 NI-RADS category.";

const LEGACY_TREATMENT_SCOPE_ERROR =
  "NI-RADS is for surveillance after definitive or curative treatment, not during treatment.";

function isLegacyPrimaryPetDiscordance(ctFinding, petFinding) {
  return (
    // The table qualifies little to no uptake. Treat low/borderline uptake
    // conservatively where that wording overlaps the primary flowchart.
    (ctFinding === "discrete_mass" && ["none", "physiologic", "mild_deep"].includes(petFinding)) ||
    (ctFinding === "expected" && petFinding === "focal_no_correlate")
  );
}

function isLegacyNeckPetDiscordance(ctFinding, petFinding) {
  return ctFinding === "residual_new_enlarging" && petFinding === "none";
}

const LEGACY_TEMPORAL_PRIMARY_FINDINGS = new Set(["discrete_mass"]);
const LEGACY_TEMPORAL_NECK_FINDINGS = new Set([
  "residual_stable",
  "residual_heterogeneous",
  "residual_new_enlarging",
  "new_necrosis",
]);

function legacyTemporalBasisRequired(values) {
  return (
    values.prior_available === "no_unavailable" &&
    (LEGACY_TEMPORAL_PRIMARY_FINDINGS.has(values.primary_ct_finding) ||
      LEGACY_TEMPORAL_NECK_FINDINGS.has(values.neck_ct_finding) ||
      (values.primary_bone === "yes" &&
        values.primary_ct_finding !== "definite_recurrence"))
  );
}

// The app stores the two sites separately. Direct callers may pass a single
// site assessment using the original field names in the reviewed MRI packet.
function siteValue(values, site, key) {
  return values[`${site}_${key}`] ?? values[key];
}

// ACR PET/CT table (January 2021). Only primary-site 2a calls for
// inspection. PET is an alternative to short follow-up after CT alone.
function legacyManagement(category, subcat, isPET) {
  switch (category) {
    case "1":
      return "Routine surveillance";
    case "2":
      if (subcat === "a") return "Direct visual inspection (laryngoscopy/endoscopy)";
      return isPET
        ? "Short-interval follow-up imaging (3 months)"
        : "Short-interval follow-up imaging (3 months) or PET after CT alone";
    case "3":
      return "Image-guided or clinical biopsy if clinically indicated";
    case "4":
      return "Clinical management or treatment of disease, with or without biopsy";
  }
}

/**
 * MRI v2025 source patterns translated into concise, independently authored
 * UI wording. Categories and management are bound to the reviewed ACR packet;
 * the public source does not define a numeric ADC cutoff.
 */
export const MRI_2025_PATTERN_DEFINITIONS = Object.freeze({
  p0_known_pending_prior: {
    site: "primary",
    category: "0",
    label: "New baseline with a known prior study still pending",
  },
  p1_expected_changes: {
    site: "primary",
    category: "1",
    label: "Expected post-treatment change",
  },
  p1_diffuse_linear_mucosa: {
    site: "primary",
    category: "1",
    label: "Diffuse thin linear mucosal enhancement or submucosal edema",
  },
  p1_low_t1_t2_scar: {
    site: "primary",
    category: "1",
    label: "Low T1/T2 signal compatible with scar or fibrosis",
  },
  p1_t2_hyperintense_nonmass_edema: {
    site: "primary",
    category: "1",
    label: "Non-mass distortion with T2-hyperintense edema/inflammation",
  },
  p1_baseline_resolved: {
    site: "primary",
    category: "1",
    label: "First baseline: tumor resolved without focal mass-like tissue",
  },
  p1_baseline_decreased_perineural: {
    site: "primary",
    category: "1",
    label: "First baseline: skull-base/perineural abnormality has decreased",
  },
  p1_followup_stable_or_decreased: {
    site: "primary",
    category: "1",
    label: "Later study: no new mass and deep/perineural change is stable or decreased",
  },
  p2a_focal_nonmass_mucosa: {
    site: "primary",
    category: "2a",
    label: "Focal non-mass-like mucosal enhancement",
  },
  p2a_focal_reduced_diffusion: {
    site: "primary",
    category: "2a",
    label: "Focal reduced diffusion at a superficial or mucosal site",
  },
  p2b_deep_ill_defined: {
    site: "primary",
    category: "2b",
    label: "Deep ill-defined nonnodular soft tissue",
  },
  p2b_mismatch_original: {
    site: "primary",
    category: "2b",
    label: "Tissue differs from the original tumor on DWI, enhancement, or T1/T2 signal",
  },
  p2b_intermediate_t2_enhancement: {
    site: "primary",
    category: "2b",
    label: "Intermediate T2 signal with intermediate enhancement",
  },
  p2b_baseline_partial_resolution: {
    site: "primary",
    category: "2b",
    label: "First baseline: partial tumor resolution",
  },
  p2b_baseline_perineural_unchanged: {
    site: "primary",
    category: "2b",
    label: "First baseline: unchanged same-profile skull-base/perineural tissue",
  },
  p2b_baseline_thin_smooth_perineural: {
    site: "primary",
    category: "2b",
    label: "First baseline: new thin smooth skull-base/perineural enhancement in the radiation field without increased tissue or effacement",
  },
  p2b_progressive_perineural_non_nodular: {
    site: "primary",
    category: "2b",
    label: "Isolated increase in smooth skull-base/perineural enhancement after radiation, without nodularity, increased soft tissue or worsening fat-plane/foraminal effacement",
  },
  p3_discrete_matching_mass: {
    site: "primary",
    category: "3",
    label: "Discrete new/enlarging mass matching the original tumor's MRI features",
  },
  p3_persistent_growing_mismatch_mass: {
    site: "primary",
    category: "3",
    label: "Discrete mass continues to enlarge despite MRI feature mismatch",
  },
  p3_intense_focal_fdg: {
    site: "primary",
    category: "3",
    label: "Intense focal FDG uptake when PET is available",
  },
  p3_progressive_perineural: {
    site: "primary",
    category: "3",
    label: "Progressive skull-base/perineural enhancement with nodular or mass-like tissue",
  },
  p3_perineural_structural_progression: {
    site: "primary",
    category: "3",
    label: "Increasing skull-base/perineural soft tissue or worsening fat-plane or foraminal effacement on precontrast T1, even with smooth enhancement",
  },
  p4_definitive_recurrence: {
    site: "primary",
    category: "4",
    label: "Pathologically proven recurrence or definite radiologic and clinical progression",
  },
  n0_known_pending_prior: {
    site: "neck",
    category: "0",
    label: "New baseline with a known prior study still pending",
  },
  n1_no_abnormal_nodes: {
    site: "neck",
    category: "1",
    label: "No abnormal cervical nodes",
  },
  n1_residual_hypo_no_fdg: {
    site: "neck",
    category: "1",
    label: "Residual treated nodal tissue is hypoenhancing, with no FDG uptake if PET is available",
  },
  n2_residual_heterogeneous: {
    site: "neck",
    category: "2",
    label: "Residual nodal tissue has persistent heterogeneous enhancement",
  },
  n2_residual_mild_mod_fdg: {
    site: "neck",
    category: "2",
    label: "Residual nodal tissue has mild or moderate FDG uptake",
  },
  n2_new_enlarging_no_definitive_morphology: {
    site: "neck",
    category: "2",
    label: "New/enlarging node without high-suspicion morphology",
  },
  n2_pet_mri_discordance: {
    site: "neck",
    category: "2",
    label: "PET/MRI discordance when the original tumor was FDG avid",
  },
  n3_residual_intense_fdg: {
    site: "neck",
    category: "3",
    label: "Residual nodal tissue has intense FDG uptake",
  },
  n3_residual_definite_enlargement_enhancement: {
    site: "neck",
    category: "3",
    label: "Residual nodal tissue definitely enlarges or enhances more",
  },
  n3_new_enlarging_necrosis_cystic: {
    site: "neck",
    category: "3",
    label: "New/enlarging node develops necrosis or cystic change",
  },
  n3_new_enlarging_irregular_ene: {
    site: "neck",
    category: "3",
    label: "New/enlarging node has irregular borders or gross extranodal extension",
  },
  n3_new_enlarging_intense_fdg: {
    site: "neck",
    category: "3",
    label: "New/enlarging node has intense focal FDG uptake",
  },
  n4_definitive_recurrence: {
    site: "neck",
    category: "4",
    label: "Pathologically proven recurrence or definite radiologic and clinical progression",
  },
});

export const MRI_2025_MANAGEMENT = Object.freeze({
  "primary.0": "Add the score in an addendum when the known prior imaging becomes available.",
  "primary.1": "Routine surveillance.",
  "primary.2a": "Direct visual inspection.",
  "primary.2b": "Short-interval MRI or PET; MRI is preferred for perineural or skull-base concern.",
  "primary.3":
    "Image-guided or clinical biopsy if clinically indicated; multidisciplinary discussion can guide next steps when perineural biopsy is infeasible.",
  "primary.4": "Clinical management or treatment of disease, with or without biopsy.",
  "neck.0": "Add the score in an addendum when the known prior imaging becomes available.",
  "neck.1": "Routine surveillance.",
  "neck.2": "Short-interval MRI or PET.",
  "neck.3": "Image-guided or clinical biopsy if clinically indicated.",
  "neck.4": "Clinical management or treatment of disease, with or without biopsy.",
});

const MRI_2025_CATEGORY_LABELS = Object.freeze({
  0: "Incomplete",
  1: "No Evidence of Recurrence",
  "2a": "Low Suspicion",
  "2b": "Low Suspicion",
  2: "Low Suspicion",
  3: "High Suspicion",
  4: "Definitive Recurrence",
});

const RESIDUAL_NODE_PATTERNS = new Set([
  "n1_residual_hypo_no_fdg",
  "n2_residual_heterogeneous",
  "n2_residual_mild_mod_fdg",
  "n3_residual_intense_fdg",
  "n3_residual_definite_enlargement_enhancement",
]);

const NEW_NODE_PATTERNS = new Set([
  "n2_new_enlarging_no_definitive_morphology",
  "n3_new_enlarging_necrosis_cystic",
  "n3_new_enlarging_irregular_ene",
  "n3_new_enlarging_intense_fdg",
]);

function asBoolean(value) {
  if (typeof value === "boolean") return value;
  if (value === "yes" || value === "true") return true;
  if (value === "no" || value === "false") return false;
  return null;
}

function selectedPatternIds(inputs) {
  if (Array.isArray(inputs.pattern_ids)) return inputs.pattern_ids.filter(Boolean);
  return inputs.pattern_id ? [inputs.pattern_id] : [];
}

// A change from baseline or a match to the original tumor cannot be
// established by treating an unavailable comparison as a negative study.
const MRI_COMPARISON_DEPENDENT_PATTERNS = new Set([
  "p1_baseline_resolved",
  "p1_baseline_decreased_perineural",
  "p1_followup_stable_or_decreased",
  "p2b_mismatch_original",
  "p2b_baseline_partial_resolution",
  "p2b_baseline_perineural_unchanged",
  "p2b_baseline_thin_smooth_perineural",
  "p2b_progressive_perineural_non_nodular",
  "p3_discrete_matching_mass",
  "p3_persistent_growing_mismatch_mass",
  "p3_progressive_perineural",
  "p3_perineural_structural_progression",
]);

// Neck descriptors that rely on knowing whether tissue is residual or has
// changed during surveillance need either an available comparison or an
// explicitly documented temporal basis. Current-exam features that are not
// interval-dependent, such as residual intense FDG, remain independently assessable.
const MRI_NECK_TEMPORAL_BASIS_PATTERNS = new Set([
  "n1_residual_hypo_no_fdg",
  "n2_residual_heterogeneous",
  "n2_residual_mild_mod_fdg",
  "n2_new_enlarging_no_definitive_morphology",
  "n3_new_enlarging_necrosis_cystic",
  "n3_residual_definite_enlargement_enhancement",
]);

const showNeckMriPattern = (vals) =>
  vals.nirads_version === "mri_2025" &&
  vals.assessment_site === "neck" &&
  siteValue(vals, "neck", "assessable") === "yes" &&
  ["available", "unavailable_not_pending"].includes(siteValue(vals, "neck", "prior_status"));

const showPrimaryMriPattern = (vals) =>
  vals.nirads_version === "mri_2025" &&
  vals.assessment_site === "primary" &&
  vals.primary_tumor_status === "known" &&
  siteValue(vals, "primary", "assessable") === "yes" &&
  Boolean(siteValue(vals, "primary", "prior_status")) &&
  siteValue(vals, "primary", "prior_status") !== "known_pending";

/**
 * Deterministic MRI-v2025 classifier bound to the independently reviewed
 * packet. It returns source-stable machine keys so the UI and regression
 * vectors exercise the same fail-closed path.
 */
export function classifyNiradsMri2025(inputs = {}) {
  if (inputs.version !== "mri_2025") {
    return { status: "error", error: "version_mismatch" };
  }

  const site = inputs.assessment_site;
  const siteAssessable = siteValue(inputs, site, "assessable");
  const sitePriorStatus = siteValue(inputs, site, "prior_status");
  const siteTechnicalReason = siteValue(inputs, site, "technical_reason");
  const siteTimepoint = siteValue(inputs, site, "timepoint");
  const siteTemporalStatus =
    site === "neck"
      ? siteValue(inputs, "neck", "node_temporal_status")
      : inputs.node_temporal_status;
  const siteTemporalBasis =
    site === "neck"
      ? siteValue(inputs, "neck", "node_temporal_basis")
      : inputs.node_temporal_basis;
  const duringTreatment = asBoolean(inputs.during_treatment);
  const assessable = asBoolean(siteAssessable);
  const patternIds = selectedPatternIds(inputs);

  if (duringTreatment === null) {
    return { status: "error", error: "insufficient_input" };
  }
  if (duringTreatment) {
    return { status: "error", error: "out_of_scope_during_treatment" };
  }
  if (
    !["primary", "neck"].includes(site) ||
    assessable === null
  ) {
    return { status: "error", error: "insufficient_input" };
  }

  if (site === "primary") {
    if (!['known', 'unknown'].includes(inputs.primary_tumor_status)) {
      return { status: "error", error: "insufficient_primary_tumor_status" };
    }
    if (inputs.primary_tumor_status === "unknown") {
      if (!assessable || patternIds.length > 0) {
        return { status: "error", error: "conflicting_status_inputs" };
      }
      return {
        status: "not_assessed",
        assessment_code: "P-unknown primary",
        category: null,
      };
    }
  }

  if (!assessable) {
    if (!siteTechnicalReason) {
      return { status: "error", error: "insufficient_technical_reason" };
    }
    return {
      status: "not_assessed",
      assessment_code: site === "primary" ? "P-x" : "N-x",
      category: null,
    };
  }

  if (!['available', 'known_pending', 'unavailable_not_pending'].includes(sitePriorStatus)) {
    return { status: "error", error: "insufficient_prior_status" };
  }
  if (sitePriorStatus === "known_pending") {
    if (siteTimepoint !== "new_baseline") {
      return { status: "error", error: "category_0_requires_new_baseline" };
    }
    return {
      status: "classified",
      category: "0",
      management_key: `${site}.0`,
    };
  }

  if (patternIds.length === 0) {
    return { status: "error", error: "insufficient_pattern" };
  }

  if (
    site === "primary" &&
    patternIds.some((id) => MRI_COMPARISON_DEPENDENT_PATTERNS.has(id)) &&
    sitePriorStatus !== "available"
  ) {
    return {
      status: "error",
      error: "comparison_dependent_pattern_requires_available_prior",
    };
  }

  const definitions = patternIds.map((id) => MRI_2025_PATTERN_DEFINITIONS[id]);
  if (definitions.some((definition) => !definition)) {
    return { status: "error", error: "invalid_pattern" };
  }
  if (definitions.some((definition) => definition.site !== site)) {
    return { status: "error", error: "pattern_site_mismatch" };
  }
  if (
    definitions.some((definition) => definition.category === "0") &&
    sitePriorStatus !== "known_pending"
  ) {
    return { status: "error", error: "category_0_requires_new_baseline" };
  }

  if (
    site === "neck" &&
    sitePriorStatus !== "available" &&
    patternIds.some((id) => MRI_NECK_TEMPORAL_BASIS_PATTERNS.has(id)) &&
    siteTemporalBasis !== "documented"
  ) {
    return {
      status: "error",
      error: "neck_temporal_basis_required",
    };
  }

  if (
    site === "primary" &&
    patternIds.some((id) =>
      [
        "p2b_baseline_thin_smooth_perineural",
        "p2b_progressive_perineural_non_nodular",
      ].includes(id),
    ) &&
    asBoolean(inputs.post_radiation) !== true
  ) {
    return { status: "error", error: "post_radiation_required" };
  }

  const categories = new Set(definitions.map((definition) => definition.category));
  if (categories.size > 1) {
    return { status: "error", error: "conflicting_patterns" };
  }

  if (
    patternIds.includes("n2_pet_mri_discordance") &&
    inputs.original_tumor_fdg_avid !== "yes"
  ) {
    return {
      status: "error",
      error: "discordance_rule_requires_original_fdg_avid",
    };
  }
  if (
    patternIds.some((id) => RESIDUAL_NODE_PATTERNS.has(id)) &&
    siteTemporalStatus !== "residual"
  ) {
    return {
      status: "error",
      error: "residual_node_pattern_requires_residual_status",
    };
  }
  if (
    patternIds.some((id) => NEW_NODE_PATTERNS.has(id)) &&
    siteTemporalStatus !== "new_or_enlarging"
  ) {
    return {
      status: "error",
      error: "new_node_pattern_requires_new_or_enlarging_status",
    };
  }
  // A node declared new or enlarging is at least neck 2 (a new/enlarging node without high-suspicion
  // morphology is neck 2), so a finding that would classify it as neck 1, such as "no abnormal nodes",
  // contradicts the timing and fails closed. Neck 2-4 findings (for example definitive recurrence) stay
  // valid. Neck only: the timing field is hidden for the primary site, where a stale value must not
  // block classification.
  if (
    site === "neck" &&
    siteTemporalStatus === "new_or_enlarging" &&
    definitions.some((definition) => definition.category === "1")
  ) {
    return {
      status: "error",
      error: "new_or_enlarging_node_below_category_2",
    };
  }
  if (
    patternIds.includes("p3_discrete_matching_mass") &&
    inputs.original_features_match !== "yes"
  ) {
    return { status: "error", error: "matching_pattern_requires_feature_match" };
  }
  if (
    (patternIds.includes("p2b_mismatch_original") ||
      patternIds.includes("p3_persistent_growing_mismatch_mass")) &&
    inputs.original_features_match !== "no"
  ) {
    return { status: "error", error: "mismatch_pattern_requires_feature_mismatch" };
  }

  const category = definitions[0].category;
  const result = {
    status: "classified",
    category,
    management_key: `${site}.${category}`,
  };
  if (patternIds.includes("p2a_focal_reduced_diffusion")) {
    result.delta_2018 =
      "DWI-only descriptor has no source-literal CT/PET-CT equivalent; do not auto-assign a 2018 category";
  }
  return result;
}

function patternOptions(site) {
  return Object.entries(MRI_2025_PATTERN_DEFINITIONS)
    .filter(([, definition]) => definition.site === site && definition.category !== "0")
    .map(([value, definition]) => ({
      value,
      label: `NI-RADS ${definition.category}: ${definition.label}`,
    }));
}

const MRI_ERROR_MESSAGES = Object.freeze({
  version_mismatch: "The selected inputs do not belong to the 2025 MRI path.",
  insufficient_input: "Select the assessment site, treatment status, and whether the site is assessable.",
  out_of_scope_during_treatment: "MRI v2025 is for surveillance after definitive or curative treatment, not during treatment.",
  insufficient_primary_tumor_status: "Select whether the primary tumor site is known.",
  conflicting_status_inputs: "Unknown-primary and technical/finding inputs conflict. Reconcile the assessment state.",
  insufficient_technical_reason: "Select why the site cannot be assessed.",
  insufficient_prior_status: "Select the prior-imaging status.",
  category_0_requires_new_baseline: "NI-RADS 0 requires a new baseline and a known prior examination that is still pending.",
  insufficient_pattern: "Select one MRI finding pattern.",
  comparison_dependent_pattern_requires_available_prior:
    "This MRI pattern requires comparison. Confirm the relevant pretreatment or earlier post-treatment study, or select a finding assessable on this exam alone. Review suspicious findings directly even if the comparison is unavailable.",
  neck_temporal_basis_required:
    "This finding depends on the node’s prior appearance. Confirm a comparison or documented temporal basis before assigning a neck category. Review concerning morphology directly while obtaining the comparison.",
  post_radiation_required:
    "This radiation-dependent perineural MRI pattern requires confirmation that the MRI follows radiation therapy before assigning NI-RADS 2b.",
  invalid_pattern: "The selected MRI finding pattern is not recognized.",
  pattern_site_mismatch: "The selected finding belongs to the other assessment site.",
  conflicting_patterns: "Findings from different NI-RADS categories conflict. Reconcile them before assigning a category.",
  discordance_rule_requires_original_fdg_avid: "PET/MRI discordance can be used only when the original tumor was FDG avid.",
  residual_node_pattern_requires_residual_status: "This finding applies only to residual treated nodal tissue.",
  new_node_pattern_requires_new_or_enlarging_status: "This finding applies only to a new or enlarging node.",
  new_or_enlarging_node_below_category_2:
    "A new or enlarging node is at least NI-RADS 2. Choose the finding that fits it, or change Neck Node Timing.",
  matching_pattern_requires_feature_match: "Confirm that the mass matches the original tumor's MRI features.",
  mismatch_pattern_requires_feature_mismatch: "Confirm that the tissue differs from the original tumor's MRI features.",
});

function computeNiradsMri2025Result(vals) {
  const unknownPrimary =
    vals.assessment_site === "primary" && vals.primary_tumor_status === "unknown";
  const patternId = unknownPrimary
    ? ""
    : vals.assessment_site === "neck"
      ? vals.neck_pattern_id || vals.pattern_id
      : vals.primary_pattern_id || vals.pattern_id;
  const classification = classifyNiradsMri2025({
    ...vals,
    primary_assessable: unknownPrimary ? true : vals.primary_assessable,
    pattern_id: patternId,
    version: "mri_2025",
  });
  const siteLabel = vals.assessment_site === "neck" ? "Neck Nodes" : "Primary Site";
  const common = {
    "Modality / Version": "2025 MRI",
    "Assessment Site": siteLabel,
  };

  if (classification.status === "error") {
    return {
      ...common,
      Error: MRI_ERROR_MESSAGES[classification.error] || "The MRI inputs could not be classified.",
      "Error Code": classification.error,
      _severity: "danger",
    };
  }

  if (classification.status === "not_assessed") {
    const notes = {
      "P-unknown primary": "The primary tumor is unknown; this is a nonnumeric status, not NI-RADS 0.",
      "P-x": "The known primary site cannot be assessed technically; this is not NI-RADS 0.",
      "N-x": "The neck cannot be assessed on this MRI; this is not NI-RADS 0.",
    };
    return {
      ...common,
      "NI-RADS Status": classification.assessment_code,
      Note: notes[classification.assessment_code],
      "Source / Limits": "ACR NI-RADS MRI v2025; source-provided framework, no numeric ADC cutoff.",
      _severity: "info",
    };
  }

  const resultKey = vals.assessment_site === "neck" ? "Neck NI-RADS" : "Primary Site NI-RADS";
  const result = {
    ...common,
    [resultKey]: `${classification.category} - ${MRI_2025_CATEGORY_LABELS[classification.category]}`,
    Management: MRI_2025_MANAGEMENT[classification.management_key],
    "Management Provenance": "ACR source-provided; ungraded.",
    "Source / Limits": "ACR NI-RADS MRI v2025; no numeric ADC cutoff is specified.",
  };

  if (
    classification.category === "2b" &&
    (patternId === "p2b_baseline_perineural_unchanged" ||
      patternId === "p2b_baseline_thin_smooth_perineural" ||
      patternId === "p2b_progressive_perineural_non_nodular")
  ) {
    result["MRI Follow-up Note"] = "MRI is preferred over PET for perineural or skull-base concern.";
  }
  if (
    classification.category === "3" &&
    ["p3_progressive_perineural", "p3_perineural_structural_progression"].includes(patternId)
  ) {
    result["Biopsy Note"] = "If perineural biopsy is infeasible, multidisciplinary discussion may determine the next step.";
  }
  if (classification.delta_2018) {
    result["2018 Comparison"] = classification.delta_2018;
  }

  const numericCategory = Number.parseInt(classification.category, 10);
  result._severity = numericCategory === 0 ? "info" : numericCategory === 1 ? "success" : numericCategory === 2 ? "warning" : "danger";
  return result;
}

export const NIRADS = {
  id: "nirads",
  category: "Neuroradiology",
  name: "ACR NI-RADS",
  desc: "Neck Imaging Reporting and Data System for post-treatment head and neck cancer surveillance",
  guidelineVersion: "ACR NI-RADS 2018 / MRI v2025",
  keywords: [
    "neck imaging",
    "head and neck",
    "squamous cell",
    "SCC",
    "recurrence",
  ],
  tags: ["Neuroradiology", "Oncology", "Head & Neck"],
  metaDesc:
    "Free NI-RADS Calculator with separate ACR 2018 CT/PET-CT and 2025 MRI surveillance paths for treated head and neck cancer.",

  info: {
    text: `NI-RADS (Neck Imaging Reporting and Data System) is the ACR standardized system for reporting surveillance imaging in treated head and neck cancer patients.

The system assigns separate categories for:
• PRIMARY TUMOR SITE (with 2a/2b subcategories)
• CERVICAL LYMPH NODES

Categories:
• NI-RADS 0: Incomplete (new baseline with known prior imaging still pending)
• NI-RADS 1: No evidence of recurrence
• NI-RADS 2a: Low suspicion - superficial/mucosal (direct visualization)
• NI-RADS 2b: Low suspicion - deep (short-term follow-up)
• NI-RADS 3: High suspicion (biopsy if clinically indicated)
• NI-RADS 4: Known/definite recurrence

Legacy NI-RADS recurrence rates by category (Krieger et al., AJNR 2017; positive disease across 618 primary-site and neck targets):
• NI-RADS 1: ~4%
• NI-RADS 2: ~17%
• NI-RADS 3: ~59%

These rates come from a 2017 study that predates MRI v2025, so they are not MRI v2025 estimates. They apply to individual primary-site or neck targets and are not patient-level pooled estimates. MRI v2025 results in this calculator show no estimated recurrence risk.

Use after definitive or curative treatment. For CT/PET-CT, the ACR table uses a 3-month short interval for primary 2b or neck 2. Timing may differ with histology or local surveillance protocols. MRI v2025 has separate guidance and does not specify a numeric ADC cutoff.

Note: Management text is source-provided and ungraded; NI-RADS supports, but does not replace, radiologist judgment.`,
    link: {
      label: "View ACR NI-RADS Resources",
      url: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/NI-RADS",
    },
  },

  fields: [
    {
      id: "nirads_version",
      label: "NI-RADS Modality / Version",
      subLabel: "Choose the source-specific pathway before entering findings",
      type: "radio",
      section: "Modality / Version",
      opts: [
        { value: "ct_pet_2018", label: "2018 CT/PET-CT" },
        { value: "mri_2025", label: "2025 MRI" },
      ],
    },

    {
      id: "during_treatment",
      label: "Is imaging being performed during active treatment?",
      type: "radio",
      section: "Treatment Scope",
      opts: [
        { value: "no", label: "No — post-treatment surveillance" },
        { value: "yes", label: "Yes — during treatment (outside scope)" },
      ],
    },

    // IMAGING MODALITY
    {
      id: "modality",
      label: "Imaging Modality",
      type: "radio",
      section: "2018 CT/PET-CT",
      // The 2018 ACR NI-RADS paradigm covers CT and FDG PET/CT only; MRI is assessed with MRI v2025.
      subLabel: "CT or PET/CT only. For MRI, choose 2025 MRI under NI-RADS Modality / Version.",
      showIf: (vals) => vals.nirads_version !== "mri_2025",
      opts: [
        { value: "cect", label: "Contrast-Enhanced CT" },
        { value: "pet_ct", label: "PET/CT" },
      ],
    },

    // PRIOR IMAGING
    {
      id: "prior_available",
      label: "Prior Imaging Available for Comparison",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) => vals.nirads_version !== "mri_2025",
      opts: [
        { value: "yes", label: "Yes - prior available" },
        { value: "no_pending", label: "No - will be obtained" },
        { value: "no_unavailable", label: "No - cannot be obtained" },
      ],
    },
    {
      id: "legacy_timepoint",
      label: "Post-treatment Timepoint When Prior Imaging Is Pending",
      subLabel: "NI-RADS 0 is reserved for a new post-treatment baseline with known prior imaging still pending.",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available === "no_pending",
      opts: [
        { value: "new_baseline", label: "New post-treatment baseline" },
        {
          value: "subsequent_surveillance",
          label: "Subsequent surveillance study",
        },
      ],
    },
    {
      id: "legacy_primary_temporal_basis",
      label: "Documented Temporal Basis for Primary Finding",
      subLabel:
        "If prior images cannot be obtained, confirm that the primary interval change or erosion is documented from treatment records or a prior report.",
      type: "radio",
      section: "2018 CT/PET-CT — Qualifiers",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available === "no_unavailable" &&
        (LEGACY_TEMPORAL_PRIMARY_FINDINGS.has(vals.primary_ct_finding) ||
          (vals.primary_bone === "yes" &&
            vals.primary_ct_finding !== "definite_recurrence")),
      opts: [
        {
          value: "documented",
          label: "Yes — documented temporal basis is available",
        },
        {
          value: "not_documented",
          label: "No — no relevant comparison or documented basis",
        },
      ],
    },
    {
      id: "legacy_neck_temporal_basis",
      label: "Documented Temporal Basis for Neck Finding",
      subLabel:
        "If prior images cannot be obtained, confirm that the residual, new/enlarging, or stable nodal description is documented from treatment records or a prior report.",
      type: "radio",
      section: "2018 CT/PET-CT — Qualifiers",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available === "no_unavailable" &&
        LEGACY_TEMPORAL_NECK_FINDINGS.has(vals.neck_ct_finding),
      opts: [
        {
          value: "documented",
          label: "Yes — documented temporal basis is available",
        },
        {
          value: "not_documented",
          label: "No — no relevant comparison or documented basis",
        },
      ],
    },

    // ========== PRIMARY SITE SECTION ==========
    {
      id: "primary_heading",
      label: "PRIMARY SITE ASSESSMENT",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) => vals.nirads_version !== "mri_2025",
      opts: [{ value: "header", label: "--- Primary Tumor Site Findings ---" }],
    },

    // PRIMARY CT FINDINGS
    {
      id: "primary_ct_finding",
      clearOnChange: ["legacy_primary_temporal_basis"],
      label: "Primary Site CT Finding",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available !== "no_pending",
      opts: [
        {
          value: "expected",
          label:
            "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
        },
        {
          value: "focal_mucosal",
          label: "Focal mucosal abnormality (non-masslike enhancement)",
        },
        {
          value: "deep_soft_tissue",
          label:
            "Ill-defined deep soft tissue with mild differential enhancement",
        },
        {
          value: "discrete_mass",
          label:
            "New or enlarging discrete nodule/mass with intense enhancement",
        },
        {
          value: "definite_recurrence",
          label: "Definite recurrence (pathologically proven)",
        },
      ],
    },

    // PRIMARY PET FINDINGS (conditional)
    {
      id: "primary_pet_finding",
      label: "Primary Site FDG Uptake (PET)",
      subLabel: "For a discrete mass, low uptake can overlap the ACR table’s discordance rule. Confirm original FDG avidity in that case. Clearly moderate uptake follows the primary flowchart. No numeric cutoff is specified.",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.modality === "pet_ct" &&
        vals.prior_available !== "no_pending",
      opts: [
        { value: "none", label: "No abnormal uptake" },
        {
          value: "physiologic",
          label: "Physiologic or radiation mucositis pattern",
        },
        { value: "mild_focal", label: "Mild focal mucosal uptake" },
        { value: "mild_deep", label: "Low uptake at deep tissue or a mass (little, mild or borderline)" },
        { value: "moderate_deep", label: "Clearly moderate uptake at deep tissue or a mass" },
        {
          value: "intense_focal",
          label: "Intense focal uptake to discrete nodule/mass",
        },
        {
          value: "focal_no_correlate",
          label: "Focal nonmucosal uptake without a corresponding CT abnormality",
        },
      ],
    },
    {
      id: "primary_pet_timing",
      label: "Timing of Mild Focal Mucosal FDG Finding",
      subLabel: "Confirm the post-treatment timing before using the focal-mucosal pathway.",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.modality === "pet_ct" &&
        vals.prior_available !== "no_pending" &&
        vals.primary_ct_finding === "expected" &&
        vals.primary_pet_finding === "mild_focal",
      opts: [
        {
          value: "initial_baseline",
          label: "Initial post-treatment baseline",
        },
        {
          value: "subsequent_surveillance",
          label: "Subsequent surveillance study",
        },
      ],
    },

    // PRIMARY BONE EROSION
    {
      id: "primary_bone",
      clearOnChange: ["legacy_primary_temporal_basis"],
      label: "New Bone Erosion at Primary Site",
      subLabel: "Correlate erosion with the current soft tissue and PET findings. Review any discrepancy before grading.",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available !== "no_pending" &&
        (vals.primary_ct_finding === "discrete_mass" ||
          ["yes", "no"].includes(vals.primary_bone)),
      opts: [
        { value: "no", label: "No new bone erosion" },
        { value: "yes", label: "Yes - new bone erosion" },
      ],
    },

    // ========== NECK NODE SECTION ==========
    {
      id: "neck_heading",
      label: "NECK LYMPH NODE ASSESSMENT",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) => vals.nirads_version !== "mri_2025",
      opts: [
        { value: "header", label: "--- Cervical Lymph Node Findings ---" },
      ],
    },

    // NECK CT FINDINGS
    {
      id: "neck_ct_finding",
      clearOnChange: ["legacy_neck_temporal_basis"],
      label: "Neck Node CT Finding",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.prior_available !== "no_pending",
      opts: [
        { value: "no_abnormal", label: "No abnormal lymph nodes" },
        {
          value: "residual_stable",
          label: "Residual nodal tissue - hypoenhancing, stable",
        },
        {
          value: "residual_heterogeneous",
          label: "Residual nodal tissue - persistent heterogeneous enhancement",
        },
        {
          value: "residual_new_enlarging",
          label:
            "New or enlarging node without definitive abnormal morphology",
        },
        {
          value: "new_necrosis",
          label: "New/enlarging node WITH necrosis or extranodal extension",
        },
        {
          value: "definite_recurrence",
          label: "Definite nodal recurrence (pathologically proven)",
        },
      ],
    },

    // NECK PET FINDINGS (conditional)
    {
      id: "neck_pet_finding",
      label: "Neck Node FDG Uptake (PET)",
      type: "radio",
      section: "2018 CT/PET-CT",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.modality === "pet_ct" &&
        vals.prior_available !== "no_pending",
      opts: [
        { value: "none", label: "No abnormal nodal uptake" },
        {
          value: "mild_moderate",
          label: "Mild to moderate uptake without discrete mass",
        },
        {
          value: "intense_focal",
          label: "Intense focal uptake in a residual, new or enlarging node",
        },
      ],
    },
    {
      id: "legacy_original_tumor_fdg_avid",
      label: "Was the Original Tumor FDG Avid?",
      subLabel: "Check the original scan before using the ACR PET/CT discordance rule. For a new or enlarging node without FDG uptake, the table uses category 2 when the original tumor was avid. The nodal flowchart also describes possible downgrade after PET. Reconcile morphology and interval change before applying this rule.",
      type: "radio",
      section: "2018 CT/PET-CT — Qualifiers",
      showIf: (vals) =>
        vals.nirads_version !== "mri_2025" &&
        vals.modality === "pet_ct" &&
        vals.prior_available !== "no_pending" &&
        (isLegacyPrimaryPetDiscordance(
          vals.primary_ct_finding,
          vals.primary_pet_finding,
        ) ||
          isLegacyNeckPetDiscordance(
            vals.neck_ct_finding,
            vals.neck_pet_finding,
          )),
      opts: [
        { value: "yes", label: "Yes — FDG avid" },
        { value: "no", label: "No — not FDG avid" },
        { value: "unknown", label: "Unknown / cannot determine" },
      ],
    },

    // ========== MRI v2025 PATH ==========
    {
      id: "assessment_site",
      label: "MRI Assessment Site",
      subLabel: "Assign primary-site and neck-node assessments separately",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" && vals.during_treatment === "no",
      opts: [
        { value: "primary", label: "Primary Site" },
        { value: "neck", label: "Neck Nodes" },
      ],
    },
    {
      id: "primary_tumor_status",
      label: "Primary Tumor Site Status",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.during_treatment === "no" &&
        vals.assessment_site === "primary",
      opts: [
        { value: "known", label: "Known primary site" },
        { value: "unknown", label: "Unknown primary (P-unknown primary)" },
      ],
    },
    {
      id: "primary_assessable",
      label: "Can this site be assessed on the MRI?",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.during_treatment === "no" &&
        vals.assessment_site === "primary" &&
        vals.primary_tumor_status === "known",
      opts: [
        { value: "yes", label: "Yes — assessable" },
        { value: "no", label: "No — technically not assessed" },
      ],
    },
    {
      id: "primary_technical_reason",
      label: "Reason Site Is Not Assessed",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "primary" &&
        siteValue(vals, "primary", "assessable") === "no" &&
        vals.primary_tumor_status === "known",
      opts: [
        { value: "artifact", label: "Artifact" },
        { value: "motion", label: "Motion" },
        { value: "outside_fov", label: "Outside field of view" },
        { value: "other", label: "Other technical limitation" },
      ],
    },
    {
      id: "primary_prior_status",
      label: "Prior Imaging Status",
      type: "radio",
      section: "2025 MRI — Comparison",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "primary" &&
        siteValue(vals, "primary", "assessable") === "yes" &&
        vals.primary_tumor_status === "known",
      opts: [
        { value: "available", label: "Available now" },
        { value: "known_pending", label: "Known to exist and pending" },
        { value: "unavailable_not_pending", label: "Unavailable and not pending" },
      ],
    },
    {
      id: "primary_timepoint",
      label: "Post-treatment Timepoint",
      type: "radio",
      section: "2025 MRI — Comparison",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "primary" &&
        vals.primary_tumor_status === "known" &&
        siteValue(vals, "primary", "assessable") === "yes" &&
        siteValue(vals, "primary", "prior_status") === "known_pending",
      opts: [
        { value: "new_baseline", label: "New post-treatment baseline" },
        { value: "subsequent_posttreatment", label: "Subsequent post-treatment study" },
      ],
    },
    {
      id: "neck_timepoint",
      label: "Post-treatment Timepoint",
      type: "radio",
      section: "2025 MRI — Comparison",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "neck" &&
        siteValue(vals, "neck", "assessable") === "yes" &&
        siteValue(vals, "neck", "prior_status") === "known_pending",
      opts: [
        { value: "new_baseline", label: "New post-treatment baseline" },
        { value: "subsequent_posttreatment", label: "Subsequent post-treatment study" },
      ],
    },
    {
      id: "neck_assessable",
      label: "Can this site be assessed on the MRI?",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.during_treatment === "no" &&
        vals.assessment_site === "neck",
      opts: [
        { value: "yes", label: "Yes — assessable" },
        { value: "no", label: "No — technically not assessed" },
      ],
    },
    {
      id: "neck_technical_reason",
      label: "Reason Site Is Not Assessed",
      type: "radio",
      section: "2025 MRI — Scope",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "neck" &&
        siteValue(vals, "neck", "assessable") === "no",
      opts: [
        { value: "artifact", label: "Artifact" },
        { value: "motion", label: "Motion" },
        { value: "outside_fov", label: "Outside field of view" },
        { value: "other", label: "Other technical limitation" },
      ],
    },
    {
      id: "neck_prior_status",
      label: "Prior Imaging Status",
      type: "radio",
      section: "2025 MRI — Comparison",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "neck" &&
        siteValue(vals, "neck", "assessable") === "yes",
      opts: [
        { value: "available", label: "Available now" },
        { value: "known_pending", label: "Known to exist and pending" },
        { value: "unavailable_not_pending", label: "Unavailable and not pending" },
      ],
    },
    {
      id: "neck_node_temporal_status",
      clearOnChange: ["neck_node_temporal_basis"],
      label: "Neck Node Timing",
      subLabel: "Used to keep residual-node and new/enlarging-node rules separate",
      type: "radio",
      section: "2025 MRI — Findings",
      showIf: showNeckMriPattern,
      opts: [
        { value: "residual", label: "Residual treated nodal tissue" },
        { value: "new_or_enlarging", label: "New or enlarging node" },
        { value: "not_applicable", label: "No temporal qualifier needed" },
      ],
    },
    {
      id: "neck_node_temporal_basis",
      label: "Documented Temporal Basis for Neck Finding",
      subLabel:
        "If prior MRI is unavailable, confirm that residual or interval change is documented from treatment records or a prior report.",
      type: "radio",
      section: "2025 MRI — Qualifiers",
      showIf: (vals) =>
        vals.nirads_version === "mri_2025" &&
        vals.assessment_site === "neck" &&
        siteValue(vals, "neck", "assessable") === "yes" &&
        siteValue(vals, "neck", "prior_status") === "unavailable_not_pending" &&
        ["residual", "new_or_enlarging"].includes(
          siteValue(vals, "neck", "node_temporal_status"),
        ) &&
        MRI_NECK_TEMPORAL_BASIS_PATTERNS.has(vals.neck_pattern_id),
      opts: [
        {
          value: "documented",
          label: "Yes — documented temporal basis is available",
        },
        {
          value: "not_documented",
          label: "No — no relevant comparison or documented basis",
        },
      ],
    },
    {
      id: "primary_pattern_id",
      label: "Primary Site MRI Finding Pattern",
      subLabel: "For perineural findings, compare soft tissue and fat planes on precontrast T1. Worsening effacement can indicate high suspicion even without nodularity.",
      type: "radio",
      section: "2025 MRI — Findings",
      showIf: showPrimaryMriPattern,
      opts: patternOptions("primary"),
    },
    {
      id: "neck_pattern_id",
      clearOnChange: ["neck_node_temporal_basis"],
      label: "Neck Node MRI Finding Pattern",
      type: "radio",
      section: "2025 MRI — Findings",
      showIf: showNeckMriPattern,
      opts: patternOptions("neck"),
    },
    {
      id: "post_radiation",
      label: "Was this MRI obtained after radiation therapy?",
      subLabel:
        "Required for these baseline or progressive nonnodular perineural enhancement patterns.",
      type: "radio",
      section: "2025 MRI — Qualifiers",
      showIf: (vals) =>
        showPrimaryMriPattern(vals) &&
        [
          "p2b_baseline_thin_smooth_perineural",
          "p2b_progressive_perineural_non_nodular",
        ].includes(vals.primary_pattern_id),
      opts: [
        { value: "yes", label: "Yes — post-radiation" },
        { value: "no", label: "No — surgery or other treatment only" },
        { value: "unknown", label: "Unknown" },
      ],
    },
    {
      id: "original_features_match",
      label: "Relationship to Original Tumor MRI Features",
      subLabel: "Compare DWI, enhancement, and T1/T2 signal",
      type: "radio",
      section: "2025 MRI — Qualifiers",
      showIf: (vals) =>
        showPrimaryMriPattern(vals) &&
        [
          "p2b_mismatch_original",
          "p3_discrete_matching_mass",
          "p3_persistent_growing_mismatch_mass",
        ].includes(vals.primary_pattern_id),
      opts: [
        { value: "yes", label: "Matches original tumor features" },
        { value: "no", label: "Differs from original tumor features" },
        { value: "unknown", label: "Unknown / cannot determine" },
      ],
    },
    {
      id: "original_tumor_fdg_avid",
      label: "Was the Original Tumor FDG Avid?",
      subLabel: "Required for the PET/MRI discordance rule",
      type: "radio",
      section: "2025 MRI — Qualifiers",
      showIf: (vals) =>
        showNeckMriPattern(vals) && vals.neck_pattern_id === "n2_pet_mri_discordance",
      opts: [
        { value: "yes", label: "Yes — FDG avid" },
        { value: "no", label: "No — not FDG avid" },
        { value: "unknown", label: "Unknown" },
      ],
    },
  ],

  compute: (vals) =>
    vals.nirads_version === "mri_2025"
      ? computeNiradsMri2025Result(vals)
      : NIRADS._compute2018(vals),

  // Preserve CT/PET-CT dispatch for callers that omit the version.
  _compute2018: (vals) => {
    const {
      modality = "",
      prior_available = "",
      legacy_timepoint = "",
      during_treatment = "",
      primary_ct_finding = "",
      primary_pet_finding = "",
      primary_pet_timing = "",
      primary_bone = "",
      neck_ct_finding = "",
      neck_pet_finding = "",
      legacy_original_tumor_fdg_avid = "",
      legacy_primary_temporal_basis: primaryTemporalBasis,
      legacy_neck_temporal_basis: neckTemporalBasis,
    } = vals;

    // The 2018 ACR NI-RADS paradigm is specific to CT and FDG PET/CT.
    if (!modality) {
      return { Error: LEGACY_2018_MODALITY_REQUIRED_ERROR };
    }
    if (!LEGACY_2018_MODALITIES.has(modality)) {
      return { Error: LEGACY_2018_MRI_ERROR };
    }
    const treatmentActive = asBoolean(during_treatment);
    if (treatmentActive) return { Error: LEGACY_TREATMENT_SCOPE_ERROR };
    if (treatmentActive === null) {
      return { Error: "Confirm that this is post-treatment surveillance before scoring." };
    }
    if (!["yes", "no_pending", "no_unavailable"].includes(prior_available)) {
      return { Error: LEGACY_2018_PRIOR_REQUIRED_ERROR };
    }

    // NI-RADS 0 is limited to a new post-treatment baseline when a known prior
    // study is pending. A pending prior alone is not enough to infer this state.
    if (prior_available === "no_pending") {
      if (legacy_timepoint !== "new_baseline") {
        return {
          Error:
            "Confirm that this is a new post-treatment baseline before assigning NI-RADS 0.",
          "Error Code": "incomplete_requires_new_baseline",
          _severity: "info",
        };
      }
      return {
        "Primary Site NI-RADS": "0 - Incomplete",
        "Neck NI-RADS": "0 - Incomplete",
        Management:
          "Obtain prior imaging for comparison, then reassign category",
        Note: "Prior imaging unavailable but will be procured. Reassign after review.",
        _severity: "info",
      };
    }

    // Validate required fields
    if (!primary_ct_finding) {
      return { Error: "Please select primary site findings." };
    }
    if (!neck_ct_finding) {
      return { Error: "Please select neck lymph node findings." };
    }
    if (
      ![
        "expected",
        "focal_mucosal",
        "deep_soft_tissue",
        "discrete_mass",
        "definite_recurrence",
      ].includes(primary_ct_finding)
    ) {
      return { Error: "Reassess the primary site findings." };
    }
    if (
      ![
        "no_abnormal",
        "residual_stable",
        "residual_heterogeneous",
        "residual_new_enlarging",
        "new_necrosis",
        "definite_recurrence",
      ].includes(neck_ct_finding)
    ) {
      return { Error: "Reassess the neck lymph node findings." };
    }

    const isPET = modality === "pet_ct";

    // ========== PRIMARY SITE CATEGORY ==========
    let primaryCategory = "";
    let primarySubcat = "";

    // Determine primary category based on CT
    switch (primary_ct_finding) {
      case "expected":
        primaryCategory = "1";
        break;
      case "focal_mucosal":
        primaryCategory = "2";
        primarySubcat = "a";
        break;
      case "deep_soft_tissue":
        primaryCategory = "2";
        primarySubcat = "b";
        break;
      case "discrete_mass":
        primaryCategory = "3";
        break;
      case "definite_recurrence":
        primaryCategory = "4";
        break;
    }

    let primaryReview = "";
    let neckReview = "";
    let petIncorporated = false;

    if (isPET) {
      const primaryPetValid = LEGACY_PRIMARY_PET_FINDINGS.has(primary_pet_finding);
      const neckPetValid = LEGACY_NECK_PET_FINDINGS.has(neck_pet_finding);
      if (primary_ct_finding !== "definite_recurrence" && !primary_pet_finding) {
        primaryReview =
          "PET/CT was selected, but primary-site FDG uptake is unanswered. Complete this site descriptor; do not infer a negative PET result.";
      }
      if (neck_ct_finding !== "definite_recurrence" && !neck_pet_finding) {
        neckReview =
          "PET/CT was selected, but neck-node FDG uptake is unanswered. Complete this site descriptor; do not infer a negative PET result.";
      }
      if (primary_pet_finding && !primaryPetValid) {
        primaryReview =
          "The primary-site FDG uptake value is not recognized. Re-enter a supported PET finding; do not infer a negative result.";
      }
      if (neck_pet_finding && !neckPetValid) {
        neckReview =
          "The neck-node FDG uptake value is not recognized. Re-enter a supported PET finding; do not infer a negative result.";
      }

      if (
        primary_ct_finding === "expected" &&
        primary_pet_finding === "mild_focal" &&
        !LEGACY_PET_TIMING.has(primary_pet_timing)
      ) {
        primaryReview =
          "Mild focal mucosal FDG uptake needs the post-treatment timing confirmed before assigning a category; correlate with direct visual inspection.";
      }

      // ACR PET/CT table (2021), primary-site rows 2a, 2b and 3.
      // An answer tied to a discrete mass is not evidence of no CT correlate.
      if (
        primary_pet_finding === "intense_focal" &&
        !["discrete_mass", "definite_recurrence"].includes(primary_ct_finding)
      ) {
        primaryReview =
          "The selected uptake describes a discrete nodule or mass. Confirm the matching CT finding and site. If there is no CT correlate, choose the applicable uptake pattern.";
      } else if (
        primary_pet_finding === "focal_no_correlate" &&
        !["expected", "definite_recurrence"].includes(primary_ct_finding)
      ) {
        primaryReview =
          "A focal CT finding is selected alongside uptake without a CT correlate. Recheck the site and assess separate abnormalities individually.";
      } else if (
        (["expected", "focal_mucosal"].includes(primary_ct_finding) &&
          ["mild_deep", "moderate_deep"].includes(primary_pet_finding)) ||
        (["deep_soft_tissue", "discrete_mass"].includes(primary_ct_finding) &&
          primary_pet_finding === "mild_focal")
      ) {
        primaryReview =
          "Check that the deep and mucosal findings describe the same site. Assess separate lesions individually.";
      } else if (isLegacyPrimaryPetDiscordance(primary_ct_finding, primary_pet_finding)) {
        if (legacy_original_tumor_fdg_avid !== "yes") {
          primaryReview =
            "Reconcile the primary PET/CT discordance. The ACR discordance rule applies only when the original tumor was FDG avid.";
        } else {
          primaryCategory = "2";
          primarySubcat = "b";
        }
      } else if (primary_ct_finding === "deep_soft_tissue" && primary_pet_finding === "none") {
        // In the ACR primary flowchart, ill-defined tissue without uptake
        // follows a different path from a discrete CT mass without uptake.
        primaryCategory = "1";
        primarySubcat = "";
      } else if (primary_ct_finding === "discrete_mass" && primary_pet_finding === "moderate_deep") {
        primaryCategory = "2";
        primarySubcat = "b";
      } else if (
        primary_ct_finding === "expected" &&
        primary_pet_finding === "mild_focal" &&
        primary_pet_timing
      ) {
        primaryCategory = "2";
        primarySubcat = "a";
      }

      petIncorporated =
        LEGACY_PRIMARY_PET_FINDINGS.has(primary_pet_finding) &&
        LEGACY_NECK_PET_FINDINGS.has(neck_pet_finding) &&
        Boolean(primary_pet_finding && neck_pet_finding) &&
        !primaryReview &&
        !neckReview;
    }

    // ========== NECK NODE CATEGORY ==========
    let neckCategory = "";

    switch (neck_ct_finding) {
      case "no_abnormal":
      case "residual_stable":
        neckCategory = "1";
        break;
      case "residual_heterogeneous":
      case "residual_new_enlarging":
        neckCategory = "2";
        break;
      case "new_necrosis":
        neckCategory = "3";
        break;
      case "definite_recurrence":
        neckCategory = "4";
        break;
    }

    if (isPET) {
      if (
        neck_ct_finding === "no_abnormal" &&
        ["mild_moderate", "intense_focal"].includes(neck_pet_finding)
      ) {
        neckReview =
          "FDG uptake is selected with no abnormal nodes on CT. Reconcile the node, morphology and uptake before scoring.";
      } else if (["residual_stable", "residual_heterogeneous"].includes(neck_ct_finding)) {
        if (neck_pet_finding === "mild_moderate") neckCategory = "2";
        if (neck_pet_finding === "intense_focal") neckCategory = "3";
      } else if (
        neck_ct_finding === "residual_new_enlarging" &&
        neck_pet_finding === "intense_focal"
      ) {
        neckCategory = "3";
      } else if (
        isLegacyNeckPetDiscordance(neck_ct_finding, neck_pet_finding)
      ) {
        if (legacy_original_tumor_fdg_avid !== "yes") {
          neckReview =
            "Reconcile the neck PET/CT discordance. The ACR discordance rule applies only when the original tumor was FDG avid.";
        } else {
          neckCategory = "2";
        }
      }
    }

    // Management is site-specific; the ACR tables do not define a pooled
    // patient-level category or recurrence percentage from the higher site grade.
    const neckResult = {
      "Neck NI-RADS": `${neckCategory} - ${getCategoryDescription(neckCategory, "")}`,
      "Neck Management": legacyManagement(neckCategory, "", isPET),
    };

    const primaryCatStr = primarySubcat
      ? `${primaryCategory}${primarySubcat}`
      : primaryCategory;
    const primaryResult = {
      "Primary Site NI-RADS": `${primaryCatStr} - ${getCategoryDescription(primaryCategory, primarySubcat)}`,
      "Primary Site Management": legacyManagement(primaryCategory, primarySubcat, isPET),
    };

    if (legacyTemporalBasisRequired(vals)) {
      if (
        (LEGACY_TEMPORAL_PRIMARY_FINDINGS.has(primary_ct_finding) ||
          (primary_bone === "yes" &&
            primary_ct_finding !== "definite_recurrence")) &&
        primaryTemporalBasis !== "documented"
      ) {
        primaryReview = [
          primaryReview,
          "The primary finding describes interval change, but prior imaging is unavailable. Confirm a relevant comparison or documented temporal basis before assigning a primary category.",
        ]
          .filter(Boolean)
          .join(" ");
      }
      if (
        LEGACY_TEMPORAL_NECK_FINDINGS.has(neck_ct_finding) &&
        neckTemporalBasis !== "documented"
      ) {
        neckReview = [
          neckReview,
          "The neck finding describes residual, stable, or new/enlarging tissue, but prior imaging is unavailable. Confirm a relevant comparison or documented temporal basis before assigning a neck category.",
        ]
          .filter(Boolean)
          .join(" ");
      }
    }

    const petDowngradeNeedsBoneAssessment =
      isPET &&
      primary_ct_finding === "discrete_mass" &&
      primaryCategory === "2" &&
      !["yes", "no"].includes(primary_bone);
    if (petDowngradeNeedsBoneAssessment) {
      primaryReview = [
        primaryReview,
        "A PET-based downgrade of a discrete primary mass requires an explicit bone-erosion assessment before grading.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    const erosionNeedsReview =
      primary_bone === "yes" &&
      primary_ct_finding !== "definite_recurrence" &&
      (primary_ct_finding !== "discrete_mass" ||
        (isPET && primary_pet_finding !== "intense_focal"));
    if (erosionNeedsReview) {
      primaryReview = [
        primaryReview,
        primary_ct_finding !== "discrete_mass"
          ? "New bone erosion is still selected. Review it with the current primary site finding. If both are accurate, assess the primary site separately."
          : "Review new bone erosion with the mass and its FDG uptake before assigning a primary category.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    // A confirmed pathologic recurrence remains actionable even if a stale or
    // malformed PET value is present. Preserve that site's management action,
    // while holding only findings whose category depends on the unresolved PET.
    const primaryReviewRequiresHold =
      Boolean(primaryReview) && primary_ct_finding !== "definite_recurrence";
    const neckReviewRequiresHold =
      Boolean(neckReview) && neck_ct_finding !== "definite_recurrence";
    const holdMessages = new Set();
    if (primaryReviewRequiresHold) holdMessages.add("primary site");
    if (neckReviewRequiresHold) holdMessages.add("neck nodes");

    if (holdMessages.size > 0) {
      const held = {
        Error: `Reconcile the ${Array.from(holdMessages).join(" and ")} before assigning a definitive NI-RADS category.`,
      };
      if (primaryReview) held["Primary Site Review"] = primaryReview;
      if (neckReview) held["Neck Site Review"] = neckReview;
      if (!primaryReviewRequiresHold) Object.assign(held, primaryResult);
      if (!neckReviewRequiresHold) Object.assign(held, neckResult);
      held._severity =
        (!neckReviewRequiresHold && ["3", "4"].includes(neckCategory)) ||
        (!primaryReviewRequiresHold && ["3", "4"].includes(primaryCategory))
          ? "danger"
          : "warning";
      return held;
    }

    // Keep primary and neck results separate. Do not synthesize an overall
    // category or patient-level recurrence risk from the higher site grade.
    const result = {
      ...primaryResult,
      ...neckResult,
    };
    if (primaryReview && !primaryReviewRequiresHold) {
      result["Primary Site Review"] = primaryReview;
    }
    if (neckReview && !neckReviewRequiresHold) {
      result["Neck Site Review"] = neckReview;
    }

    // Add notes
    const notes = [];

    if (petIncorporated) {
      notes.push("PET findings incorporated using concordance rules");
      if (primary_ct_finding === "expected" && primary_pet_finding === "mild_focal" &&
          primary_pet_timing === "subsequent_surveillance") {
        notes.push("If a new mucosal finding is nodular or mass-like, reassess for category 3.");
      }
    }

    if (primaryCategory !== neckCategory) {
      notes.push(
        "Primary site and neck categories differ - both reported separately",
      );
    }

    if (prior_available === "no_unavailable") {
      notes.push(
        "Categories assigned without prior comparison (prior unavailable)",
      );
    }

    if (notes.length > 0) {
      result["Clinical Notes"] = notes.join("; ");
    }

    const highestSiteCategory = Math.max(
      Number.parseInt(primaryCategory, 10),
      Number.parseInt(neckCategory, 10),
    );
    result._severity =
      highestSiteCategory <= 1
        ? "success"
        : highestSiteCategory <= 2
          ? "warning"
          : "danger";

    return result;
  },

  refs: [
    {
      t: "American College of Radiology. ACR Neck Imaging Reporting and Data System (NI-RADS) Resources.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/NI-RADS",
    },
    {
      t: "American College of Radiology. NI-RADS PET/CT Category Descriptors, Imaging Findings, and Management. January 2021.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-PET-CT-Management-Table.pdf",
    },
    {
      t: "American College of Radiology. NI-RADS MRI v2025 Assessment Categories (updated August 2025).",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-MRI-2025-Assessment-Categories.pdf",
    },
    {
      t: "American College of Radiology. NI-RADS Primary Site Category and Management. CT and PET/CT algorithm, page 1.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-Primary-Site-Categories-and-Management.pdf#page=1",
    },
    {
      t: "American College of Radiology. NI-RADS MRI v2025 Primary Site Assessment Categories Algorithm. November 2025.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NI-RADS-MRI-v2025-Primary-Site-Assessment-Categories-Algorithm.pdf",
    },
    {
      t: "Aiken AH, Rath TJ, Anzai Y, et al. ACR Neck Imaging Reporting and Data Systems (NI-RADS): A White Paper of the ACR NI-RADS Committee. J Am Coll Radiol. 2018;15(8):1097-1108.",
      u: "https://pubmed.ncbi.nlm.nih.gov/29983244/",
    },
    {
      t: "Krieger DA, Hudgins PA, Nayak GK, et al. Initial Performance of NI-RADS to Predict Residual or Recurrent Head and Neck Squamous Cell Carcinoma. AJNR Am J Neuroradiol. 2017;38(6):1193-1199. Site-level rates only; no patient-level pooled risk.",
      u: "https://pubmed.ncbi.nlm.nih.gov/28364010/",
    },
    {
      t: "Bunch PM, Aiken AH, Baugnon KL, et al. ACR Neck Imaging Reporting and Data System for MRI Version 2025. J Am Coll Radiol. 2025;22(11):1325-1336.",
      u: "https://pubmed.ncbi.nlm.nih.gov/40754125/",
    },
    {
      t: "American College of Radiology. An Atlas of NI-RADS Categories for Head and Neck Cancer. Primary site example, page 20.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-Atlas.pdf#page=20",
    },
  ],
};

function getCategoryDescription(category, subcat) {
  const descriptions = {
    0: "Incomplete",
    1: "No Evidence of Recurrence",
    2: subcat === "a" ? "Low Suspicion (Superficial)" : subcat === "b" ? "Low Suspicion (Deep)" : "Low Suspicion",
    3: "High Suspicion",
    4: "Known Recurrence",
  };
  return descriptions[category] || "Unknown";
}
