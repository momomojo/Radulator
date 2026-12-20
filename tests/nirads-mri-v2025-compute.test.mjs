import assert from "node:assert/strict";
import {
  NIRADS,
  LEGACY_2018_MODALITY_REQUIRED_ERROR,
  LEGACY_2018_MRI_ERROR,
  MRI_2025_MANAGEMENT,
  MRI_2025_PATTERN_DEFINITIONS,
  classifyNiradsMri2025,
} from "../src/components/calculators/NIRADS.jsx";

const primary = {
  version: "mri_2025",
  assessment_site: "primary",
  during_treatment: false,
  assessable: true,
  primary_tumor_status: "known",
  prior_status: "available",
};

const neck = {
  version: "mri_2025",
  assessment_site: "neck",
  during_treatment: false,
  assessable: true,
  prior_status: "available",
};

const vectors = [
  ["p0-known-pending-prior", { ...primary, prior_status: "known_pending", timepoint: "new_baseline", pattern_ids: [] }, { status: "classified", category: "0", management_key: "primary.0" }],
  ["p-unknown-primary", { ...primary, primary_tumor_status: "unknown", prior_status: "unavailable_not_pending", pattern_ids: [] }, { status: "not_assessed", assessment_code: "P-unknown primary", category: null }],
  ["invalid-primary-category-0-without-new-baseline", { ...primary, prior_status: "known_pending", timepoint: "subsequent_posttreatment", pattern_ids: [] }, { status: "error", error: "category_0_requires_new_baseline" }],
  ["p1-diffuse-linear", { ...primary, pattern_ids: ["p1_diffuse_linear_mucosa"] }, { status: "classified", category: "1", management_key: "primary.1" }],
  ["p2a-focal-reduced-diffusion", { ...primary, pattern_ids: ["p2a_focal_reduced_diffusion"] }, { status: "classified", category: "2a", management_key: "primary.2a", delta_2018: "DWI-only descriptor has no source-literal CT/PET-CT equivalent; do not auto-assign a 2018 category" }],
  ["p2b-deep-intermediate-t2", { ...primary, pattern_ids: ["p2b_intermediate_t2_enhancement"] }, { status: "classified", category: "2b", management_key: "primary.2b" }],
  ["p2b-perineural-baseline", { ...primary, pattern_ids: ["p2b_baseline_thin_smooth_perineural"], post_radiation: "yes" }, { status: "classified", category: "2b", management_key: "primary.2b" }],
  ["p2b-progressive-perineural-without-nodularity", { ...primary, pattern_ids: ["p2b_progressive_perineural_non_nodular"], post_radiation: "yes" }, { status: "classified", category: "2b", management_key: "primary.2b" }],
  ["p3-discrete-matching-mass", { ...primary, pattern_ids: ["p3_discrete_matching_mass"], original_features_match: "yes" }, { status: "classified", category: "3", management_key: "primary.3" }],
  ["p3-persistent-growing-mismatch", { ...primary, pattern_ids: ["p3_persistent_growing_mismatch_mass"], original_features_match: "no" }, { status: "classified", category: "3", management_key: "primary.3" }],
  ["p4-definitive-progression", { ...primary, pattern_ids: ["p4_definitive_recurrence"] }, { status: "classified", category: "4", management_key: "primary.4" }],
  ["n0-known-pending-prior", { ...neck, prior_status: "known_pending", timepoint: "new_baseline", pattern_ids: [] }, { status: "classified", category: "0", management_key: "neck.0" }],
  ["invalid-neck-category-0-without-new-baseline", { ...neck, prior_status: "known_pending", timepoint: "subsequent_posttreatment", pattern_ids: [] }, { status: "error", error: "category_0_requires_new_baseline" }],
  ["n1-no-abnormal-nodes", { ...neck, pattern_ids: ["n1_no_abnormal_nodes"] }, { status: "classified", category: "1", management_key: "neck.1" }],
  ["n1-residual-hypo-no-fdg", { ...neck, pattern_ids: ["n1_residual_hypo_no_fdg"], node_temporal_status: "residual" }, { status: "classified", category: "1", management_key: "neck.1" }],
  ["n2-residual-heterogeneous", { ...neck, pattern_ids: ["n2_residual_heterogeneous"], node_temporal_status: "residual" }, { status: "classified", category: "2", management_key: "neck.2" }],
  ["n2-new-enlarging-no-definitive-morphology", { ...neck, pattern_ids: ["n2_new_enlarging_no_definitive_morphology"], node_temporal_status: "new_or_enlarging" }, { status: "classified", category: "2", management_key: "neck.2" }],
  ["n2-pet-mri-discordance", { ...neck, pattern_ids: ["n2_pet_mri_discordance"], original_tumor_fdg_avid: "yes" }, { status: "classified", category: "2", management_key: "neck.2" }],
  ["n3-new-necrosis", { ...neck, pattern_ids: ["n3_new_enlarging_necrosis_cystic"], node_temporal_status: "new_or_enlarging" }, { status: "classified", category: "3", management_key: "neck.3" }],
  ["n3-residual-intense-fdg", { ...neck, pattern_ids: ["n3_residual_intense_fdg"], node_temporal_status: "residual" }, { status: "classified", category: "3", management_key: "neck.3" }],
  ["n4-definitive-progression", { ...neck, pattern_ids: ["n4_definitive_recurrence"] }, { status: "classified", category: "4", management_key: "neck.4" }],
  ["p-x-technical-unassessable", { ...primary, assessable: false, technical_reason: "artifact", pattern_ids: [] }, { status: "not_assessed", assessment_code: "P-x", category: null }],
  ["n-x-outside-fov", { ...neck, assessable: false, technical_reason: "outside_fov", pattern_ids: [] }, { status: "not_assessed", assessment_code: "N-x", category: null }],
  ["invalid-during-treatment", { ...primary, during_treatment: true, pattern_ids: ["p1_expected_changes"] }, { status: "error", error: "out_of_scope_during_treatment" }],
  ["invalid-version-mismatch", { ...primary, version: "ct_pet_2018", pattern_ids: ["p2a_focal_reduced_diffusion"] }, { status: "error", error: "version_mismatch" }],
  ["invalid-missing-pattern", { ...primary, pattern_ids: [] }, { status: "error", error: "insufficient_pattern" }],
  ["invalid-conflicting-patterns", { ...primary, pattern_ids: ["p2b_deep_ill_defined", "p3_discrete_matching_mass"] }, { status: "error", error: "conflicting_patterns" }],
  ["invalid-discordance-with-nonavid-original", { ...neck, pattern_ids: ["n2_pet_mri_discordance"], original_tumor_fdg_avid: "no" }, { status: "error", error: "discordance_rule_requires_original_fdg_avid" }],
  ["invalid-discordance-with-unknown-original-fdg-avidity", { ...neck, pattern_ids: ["n2_pet_mri_discordance"], original_tumor_fdg_avid: "unknown" }, { status: "error", error: "discordance_rule_requires_original_fdg_avid" }],
  ["invalid-discordance-with-missing-original-fdg-avidity", { ...neck, pattern_ids: ["n2_pet_mri_discordance"] }, { status: "error", error: "discordance_rule_requires_original_fdg_avid" }],
  ["invalid-n1-rule-on-new-node", { ...neck, pattern_ids: ["n1_residual_hypo_no_fdg"], node_temporal_status: "new_or_enlarging" }, { status: "error", error: "residual_node_pattern_requires_residual_status" }],
];

assert.equal(vectors.length, 31, "the complete independently reviewed vector set is present");
for (const [id, inputs, expected] of vectors) {
  assert.deepEqual(classifyNiradsMri2025(inputs), expected, id);
}

const comparisonDependentPatterns = [
  "p1_baseline_resolved",
  "p1_baseline_decreased_perineural",
  "p1_followup_stable_or_decreased",
  "p2b_mismatch_original",
  "p2b_baseline_thin_smooth_perineural",
  "p3_discrete_matching_mass",
  "p3_persistent_growing_mismatch_mass",
  "p3_progressive_perineural",
  "p3_perineural_structural_progression",
  "p2b_baseline_partial_resolution",
  "p2b_baseline_perineural_unchanged",
  "p2b_progressive_perineural_non_nodular",
];
for (const pattern_id of comparisonDependentPatterns) {
  assert.deepEqual(
    classifyNiradsMri2025({
      ...primary,
      prior_status: "unavailable_not_pending",
      pattern_ids: [pattern_id],
      post_radiation: "yes",
    }),
    {
      status: "error",
      error: "comparison_dependent_pattern_requires_available_prior",
    },
    `${pattern_id} requires an available comparison`,
  );
}
assert.deepEqual(
  classifyNiradsMri2025({
    ...primary,
    pattern_ids: ["p2b_progressive_perineural_non_nodular"],
    post_radiation: "no",
  }),
  { status: "error", error: "post_radiation_required" },
  "increased nonnodular perineural enhancement requires post-radiation confirmation",
);
for (const pattern_id of [
  "p2b_baseline_thin_smooth_perineural",
  "p2b_progressive_perineural_non_nodular",
]) {
  assert.deepEqual(
    classifyNiradsMri2025({ ...primary, pattern_ids: [pattern_id], post_radiation: "no" }),
    { status: "error", error: "post_radiation_required" },
    `${pattern_id} honors a negative radiation history`,
  );
  assert.deepEqual(
    classifyNiradsMri2025({ ...primary, pattern_ids: [pattern_id], post_radiation: "unknown" }),
    { status: "error", error: "post_radiation_required" },
    `${pattern_id} rejects an unknown radiation history`,
  );
}

const unavailableNeck = {
  ...neck,
  prior_status: "unavailable_not_pending",
  node_temporal_status: "residual",
};
assert.deepEqual(
  classifyNiradsMri2025({
    ...unavailableNeck,
    pattern_ids: ["n2_residual_heterogeneous"],
  }),
  { status: "error", error: "neck_temporal_basis_required" },
  "residual neck category requires a comparison or documented temporal basis",
);
assert.deepEqual(
  classifyNiradsMri2025({
    ...unavailableNeck,
    node_temporal_basis: "documented",
    pattern_ids: ["n2_residual_heterogeneous"],
  }),
  { status: "classified", category: "2", management_key: "neck.2" },
  "documented residual neck status remains classifiable without image access",
);
assert.deepEqual(
  classifyNiradsMri2025({
    ...unavailableNeck,
    node_temporal_status: "new_or_enlarging",
    pattern_ids: ["n3_new_enlarging_necrosis_cystic"],
  }),
  { status: "error", error: "neck_temporal_basis_required" },
  "new necrosis cannot establish interval change without a prior or documented temporal basis",
);

assert.deepEqual(
  classifyNiradsMri2025({
    ...unavailableNeck,
    node_temporal_status: "new_or_enlarging",
    node_temporal_basis: "documented",
    pattern_ids: ["n3_new_enlarging_necrosis_cystic"],
  }),
  { status: "classified", category: "3", management_key: "neck.3" },
  "documented new necrosis keeps the biopsy pathway",
);

for (const node_temporal_basis of [undefined, "documented"]) {
  assert.deepEqual(
    classifyNiradsMri2025({
      ...neck,
      prior_status: "unavailable_not_pending",
      node_temporal_status: "not_applicable",
      node_temporal_basis,
      original_tumor_fdg_avid: "yes",
      pattern_ids: ["n2_pet_mri_discordance"],
    }),
    { status: "classified", category: "2", management_key: "neck.2" },
    "PET/MRI discordance is not unlocked by stale hidden temporal documentation",
  );
}

assert.deepEqual(
  classifyNiradsMri2025({
    ...primary,
    pattern_ids: ["p0_known_pending_prior"],
  }),
  { status: "error", error: "category_0_requires_new_baseline" },
  "a stale category-0 pattern cannot bypass the known-pending new-baseline guard",
);

const independentlyScopedSites = {
  ...primary,
  assessment_site: "neck",
  primary_assessable: "yes",
  primary_prior_status: "available",
  primary_pattern_id: "p3_discrete_matching_mass",
  original_features_match: "yes",
  neck_assessable: "no",
  neck_technical_reason: "outside_fov",
};
assert.equal(
  classifyNiradsMri2025(independentlyScopedSites).assessment_code,
  "N-x",
  "neck technical unassessability is site-scoped",
);
assert.deepEqual(
  classifyNiradsMri2025({
    ...independentlyScopedSites,
    assessment_site: "primary",
    pattern_ids: ["p3_discrete_matching_mass"],
  }),
  { status: "classified", category: "3", management_key: "primary.3" },
  "returning to the primary site does not reuse neck assessability",
);

for (const [id, pattern_id] of [
  ["category-0-does-not-retain-perineural-note", "p2b_baseline_thin_smooth_perineural"],
  ["category-0-does-not-retain-biopsy-note", "p3_progressive_perineural"],
]) {
  const result = NIRADS.compute({
    nirads_version: "mri_2025",
    during_treatment: "no",
    assessment_site: "primary",
    primary_tumor_status: "known",
    assessable: "yes",
    prior_status: "known_pending",
    timepoint: "new_baseline",
    primary_pattern_id: pattern_id,
    post_radiation: "yes",
  });
  assert.equal(result["Primary Site NI-RADS"], "0 - Incomplete", id);
  assert.equal(result["MRI Follow-up Note"], undefined, id);
  assert.equal(result["Biopsy Note"], undefined, id);
}

const expectedPatternCategories = {
  p0_known_pending_prior: "0",
  p1_expected_changes: "1",
  p1_diffuse_linear_mucosa: "1",
  p1_low_t1_t2_scar: "1",
  p1_t2_hyperintense_nonmass_edema: "1",
  p1_baseline_resolved: "1",
  p1_baseline_decreased_perineural: "1",
  p1_followup_stable_or_decreased: "1",
  p2a_focal_nonmass_mucosa: "2a",
  p2a_focal_reduced_diffusion: "2a",
  p2b_deep_ill_defined: "2b",
  p2b_mismatch_original: "2b",
  p2b_intermediate_t2_enhancement: "2b",
  p2b_baseline_partial_resolution: "2b",
  p2b_baseline_perineural_unchanged: "2b",
  p2b_baseline_thin_smooth_perineural: "2b",
  p2b_progressive_perineural_non_nodular: "2b",
  p3_discrete_matching_mass: "3",
  p3_persistent_growing_mismatch_mass: "3",
  p3_intense_focal_fdg: "3",
  p3_progressive_perineural: "3",
  p3_perineural_structural_progression: "3",
  p4_definitive_recurrence: "4",
  n0_known_pending_prior: "0",
  n1_no_abnormal_nodes: "1",
  n1_residual_hypo_no_fdg: "1",
  n2_residual_heterogeneous: "2",
  n2_residual_mild_mod_fdg: "2",
  n2_new_enlarging_no_definitive_morphology: "2",
  n2_pet_mri_discordance: "2",
  n3_residual_intense_fdg: "3",
  n3_residual_definite_enlargement_enhancement: "3",
  n3_new_enlarging_necrosis_cystic: "3",
  n3_new_enlarging_irregular_ene: "3",
  n3_new_enlarging_intense_fdg: "3",
  n4_definitive_recurrence: "4",
};

assert.deepEqual(
  Object.fromEntries(
    Object.entries(MRI_2025_PATTERN_DEFINITIONS).map(([id, definition]) => [
      id,
      definition.category,
    ]),
  ),
  expectedPatternCategories,
  "every reviewed source pattern is implemented with the bound category",
);
assert.equal(
  JSON.stringify(MRI_2025_PATTERN_DEFINITIONS).match(/\b(?:1f|2f)\b/g),
  null,
  "MRI v2025 must not expose archived 1f/2f categories",
);
assert.equal(
  /ADC\s*(?:<|>|≤|≥|=)|\b\d+(?:\.\d+)?\s*(?:×\s*10|mm\^?2)/i.test(
    JSON.stringify(MRI_2025_PATTERN_DEFINITIONS),
  ),
  false,
  "MRI v2025 must not invent a numeric ADC cutoff",
);

const preserved2018Cases = [
  ["incomplete", { modality: "cect", prior_available: "no_pending", legacy_timepoint: "new_baseline" }, { "Primary Site NI-RADS": "0 - Incomplete", "Neck NI-RADS": "0 - Incomplete", Management: "Obtain prior imaging for comparison, then reassign category", Note: "Prior imaging unavailable but will be procured. Reassign after review.", _severity: "info" }],
  ["category1", { modality: "cect", prior_available: "yes", primary_ct_finding: "expected", neck_ct_finding: "no_abnormal" }, { "Primary Site NI-RADS": "1 - No Evidence of Recurrence", "Primary Site Management": "Routine surveillance", "Neck NI-RADS": "1 - No Evidence of Recurrence", "Neck Management": "Routine surveillance", _severity: "success" }],
  ["category2a", { modality: "cect", prior_available: "yes", primary_ct_finding: "focal_mucosal", neck_ct_finding: "no_abnormal" }, { "Primary Site NI-RADS": "2a - Low Suspicion (Superficial)", "Primary Site Management": "Direct visual inspection (laryngoscopy/endoscopy)", "Neck NI-RADS": "1 - No Evidence of Recurrence", "Neck Management": "Routine surveillance", "Clinical Notes": "Primary site and neck categories differ - both reported separately", _severity: "warning" }],
  ["category2b", { modality: "cect", prior_available: "yes", primary_ct_finding: "deep_soft_tissue", neck_ct_finding: "residual_new_enlarging" }, { "Primary Site NI-RADS": "2b - Low Suspicion (Deep)", "Primary Site Management": "Short-interval follow-up imaging (3 months) or PET after CT alone", "Neck NI-RADS": "2 - Low Suspicion", "Neck Management": "Short-interval follow-up imaging (3 months) or PET after CT alone", _severity: "warning" }],
  ["pet-discordance", { modality: "pet_ct", prior_available: "yes", primary_ct_finding: "discrete_mass", primary_bone: "no", primary_pet_finding: "none", neck_ct_finding: "residual_new_enlarging", neck_pet_finding: "none", legacy_original_tumor_fdg_avid: "yes" }, { "Primary Site NI-RADS": "2b - Low Suspicion (Deep)", "Primary Site Management": "Short-interval follow-up imaging (3 months)", "Neck NI-RADS": "2 - Low Suspicion", "Neck Management": "Short-interval follow-up imaging (3 months)", "Clinical Notes": "PET findings incorporated using concordance rules", _severity: "warning" }],
  ["category3", { modality: "cect", prior_available: "yes", primary_ct_finding: "discrete_mass", primary_bone: "yes", neck_ct_finding: "new_necrosis" }, { "Primary Site NI-RADS": "3 - High Suspicion", "Primary Site Management": "Image-guided or clinical biopsy if clinically indicated", "Neck NI-RADS": "3 - High Suspicion", "Neck Management": "Image-guided or clinical biopsy if clinically indicated", _severity: "danger" }],
  ["category4-unavailable-prior", { modality: "cect", prior_available: "no_unavailable", primary_ct_finding: "definite_recurrence", neck_ct_finding: "definite_recurrence" }, { "Primary Site NI-RADS": "4 - Known Recurrence", "Primary Site Management": "Clinical management or treatment of disease, with or without biopsy", "Neck NI-RADS": "4 - Known Recurrence", "Neck Management": "Clinical management or treatment of disease, with or without biopsy", "Clinical Notes": "Categories assigned without prior comparison (prior unavailable)", _severity: "danger" }],
  ["missing-primary", { modality: "cect", prior_available: "yes", neck_ct_finding: "no_abnormal" }, { Error: "Please select primary site findings." }],
  ["missing-neck", { modality: "cect", prior_available: "yes", primary_ct_finding: "expected" }, { Error: "Please select neck lymph node findings." }],
];

for (const [id, findings, expected] of preserved2018Cases) {
  const inputs = { ...findings, during_treatment: "no" };
  assert.deepEqual(NIRADS.compute(inputs), expected, `${id} implicit legacy dispatch`);
  assert.deepEqual(
    NIRADS.compute({ ...inputs, nirads_version: "ct_pet_2018" }),
    expected,
    `${id} explicit 2018 dispatch`,
  );
}

// MRI v2025 results never carry an estimated recurrence risk: the legacy rates (Krieger 2017) are
// not MRI v2025 estimates, and the information text says so.
for (const [id, inputs] of [
  ["mri-primary-1", { nirads_version: "mri_2025", during_treatment: "no", assessment_site: "primary", primary_tumor_status: "known", assessable: "yes", prior_status: "available", primary_pattern_id: "p1_expected_changes" }],
  ["mri-neck-1", { nirads_version: "mri_2025", during_treatment: "no", assessment_site: "neck", assessable: "yes", prior_status: "available", neck_pattern_id: "n1_no_abnormal_nodes", node_temporal_status: "not_applicable" }],
]) {
  const result = NIRADS.compute(inputs);
  assert.ok(result["Primary Site NI-RADS"] || result["Neck NI-RADS"], `${id} classifies`);
  assert.equal(result["Estimated Recurrence Risk"], undefined, `${id} carries no estimated recurrence risk`);
  assert.ok(
    !Object.values(result).some((value) => typeof value === "string" && /~\d+%/.test(value)),
    `${id} shows no legacy percentage`,
  );
}

// The 2018 CT/PET-CT classifier never accepts MRI (Bunch 2025: the 2018 paradigm is CT/FDG PET-CT only).
const legacyModality = NIRADS.fields.find((field) => field.id === "modality");
assert.deepEqual(legacyModality.opts.map((option) => option.value), ["cect", "pet_ct"], "legacy modality offers CT and PET/CT only");
for (const [id, inputs] of [
  ["legacy-implicit-mri", { modality: "mri", prior_available: "yes", primary_ct_finding: "expected", neck_ct_finding: "no_abnormal" }],
  ["legacy-explicit-mri", { nirads_version: "ct_pet_2018", modality: "mri", prior_available: "yes", primary_ct_finding: "discrete_mass", neck_ct_finding: "new_necrosis" }],
  ["legacy-unknown-modality", { modality: "ultrasound", prior_available: "yes", primary_ct_finding: "expected", neck_ct_finding: "no_abnormal" }],
]) {
  const result = NIRADS.compute(inputs);
  assert.deepEqual(result, { Error: LEGACY_2018_MRI_ERROR }, `${id} fails closed without 2018 categories or risk`);
}
// With no modality selected there is no evidence the study was CT or PET/CT, so the legacy path
// asks for one instead of returning a 2018 category or rate (Codex review of #307).
for (const [id, inputs] of [
  ["legacy-implicit-no-modality", { prior_available: "yes", primary_ct_finding: "expected", neck_ct_finding: "no_abnormal" }],
  ["legacy-explicit-no-modality", { nirads_version: "ct_pet_2018", prior_available: "yes", primary_ct_finding: "expected", neck_ct_finding: "no_abnormal" }],
  ["legacy-empty-modality", { modality: "", prior_available: "yes", primary_ct_finding: "discrete_mass", neck_ct_finding: "new_necrosis" }],
  ["legacy-no-modality-pending-prior", { nirads_version: "ct_pet_2018", prior_available: "no_pending" }],
]) {
  const result = NIRADS.compute(inputs);
  assert.deepEqual(result, { Error: LEGACY_2018_MODALITY_REQUIRED_ERROR }, `${id} asks for CT or PET/CT without 2018 categories or risk`);
}

// ACR NI-RADS MRI v2025 neck 1: hypoenhancing residual nodal tissue, with no FDG uptake *if PET is
// available*; MRI-only surveillance without PET still reaches neck 1 (verification judge, a26fd24).
assert.match(
  MRI_2025_PATTERN_DEFINITIONS.n1_residual_hypo_no_fdg.label,
  /hypoenhancing, with no FDG uptake if PET is available/,
);
assert.deepEqual(
  classifyNiradsMri2025({ ...neck, pattern_ids: ["n1_residual_hypo_no_fdg"], node_temporal_status: "residual" }),
  { status: "classified", category: "1", management_key: "neck.1" },
);

// ACR NI-RADS MRI v2025 management caveats (assessment-categories table and primary-site algorithm).
assert.match(MRI_2025_MANAGEMENT["primary.2b"], /MRI is preferred for perineural or skull-base concern/);
assert.match(MRI_2025_MANAGEMENT["primary.3"], /^Image-guided or clinical biopsy if clinically indicated;/);
assert.match(MRI_2025_MANAGEMENT["primary.3"], /multidisciplinary discussion can guide next steps when perineural biopsy is infeasible/);
assert.equal(MRI_2025_MANAGEMENT["neck.3"], "Image-guided or clinical biopsy if clinically indicated.");
assert.equal(MRI_2025_MANAGEMENT["neck.2"], "Short-interval MRI or PET.");

// A node declared new or enlarging is at least neck 2 (n2_new_enlarging_no_definitive_morphology), so a
// finding that would make it neck 1 fails closed instead of under-classifying (Codex review of promotion
// #308). Neck 2-4 findings stay valid for it, including definitive recurrence (Codex review of #309).
const newNodeTiming = { ...neck, node_temporal_status: "new_or_enlarging" };
for (const [id, inputs] of [
  ["new-node-timing-with-no-abnormal-nodes", { ...newNodeTiming, pattern_ids: ["n1_no_abnormal_nodes"] }],
  ["new-node-timing-with-single-pattern-id", { ...newNodeTiming, pattern_id: "n1_no_abnormal_nodes" }],
]) {
  assert.deepEqual(
    classifyNiradsMri2025(inputs),
    { status: "error", error: "new_or_enlarging_node_below_category_2" },
    `${id} fails closed`,
  );
}
for (const [id, inputs, category] of [
  ["new-node-with-definitive-recurrence", { ...newNodeTiming, pattern_ids: ["n4_definitive_recurrence"] }, "4"],
  ["new-node-with-discordance", { ...newNodeTiming, pattern_ids: ["n2_pet_mri_discordance"], original_tumor_fdg_avid: "yes" }, "2"],
  [
    "new-node-finding-with-same-category-discordance",
    { ...newNodeTiming, pattern_ids: ["n2_new_enlarging_no_definitive_morphology", "n2_pet_mri_discordance"], original_tumor_fdg_avid: "yes" },
    "2",
  ],
]) {
  assert.deepEqual(
    classifyNiradsMri2025(inputs),
    { status: "classified", category, management_key: `neck.${category}` },
    `${id} still classifies`,
  );
}
assert.deepEqual(
  classifyNiradsMri2025({ ...primary, pattern_ids: ["p1_diffuse_linear_mucosa"], node_temporal_status: "new_or_enlarging" }),
  { status: "classified", category: "1", management_key: "primary.1" },
  "a stale hidden neck timing never blocks a primary-site assessment",
);
const newNodeNormalResult = NIRADS.compute({
  nirads_version: "mri_2025",
  during_treatment: "no",
  assessment_site: "neck",
  assessable: "yes",
  prior_status: "available",
  node_temporal_status: "new_or_enlarging",
  neck_pattern_id: "n1_no_abnormal_nodes",
});
assert.equal(newNodeNormalResult["Error Code"], "new_or_enlarging_node_below_category_2");
assert.equal(newNodeNormalResult["Neck NI-RADS"], undefined, "no neck category for contradictory timing and finding");

console.log(
  `NI-RADS tests OK: ${vectors.length} reviewed MRI vectors, ${Object.keys(expectedPatternCategories).length} source patterns, ${preserved2018Cases.length} legacy regressions`,
);

// ACR MRI v2025 assessment table, primary row 3, and November algorithm.
// Increasing foraminal effacement can accompany smooth post-RT enhancement.
const structural = "p3_perineural_structural_progression";
const isolated = "p2b_progressive_perineural_non_nodular";
assert.deepEqual(
  classifyNiradsMri2025({ ...primary, post_radiation: "yes", pattern_ids: [isolated, structural] }),
  { status: "error", error: "conflicting_patterns" },
  "an entry describing both isolated enhancement and structural progression needs reconciliation",
);
const effacement = NIRADS.compute({
  ...primary, nirads_version: "mri_2025", primary_assessable: "yes",
  primary_prior_status: "available", post_radiation: "yes", primary_pattern_id: structural,
});
assert.match(effacement["Primary Site NI-RADS"], /^3 /);
assert.match(effacement.Management, /biopsy if clinically indicated/i);
assert.match(effacement["Biopsy Note"], /multidisciplinary discussion/);
assert.equal(effacement["MRI Follow-up Note"], undefined);
