import assert from "node:assert/strict";
import test from "node:test";
import { NIRADS } from "../src/components/calculators/NIRADS.jsx";

// ACR NI-RADS Atlas p. 20 illustrates erosion with abnormal soft tissue
// and intense focal uptake. The January 2021 PET/CT table separates the
// primary site and neck, and requires assessment of discordant findings.
// https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/NI-RADS
const initial = {
  nirads_version: "ct_pet_2018",
  during_treatment: "no",
  modality: "cect",
  prior_available: "yes",
  primary_ct_finding: "discrete_mass",
  primary_bone: "yes",
  neck_ct_finding: "no_abnormal",
};
const bone = NIRADS.fields.find(({ id }) => id === "primary_bone");
const compute = (values) => NIRADS.compute({ ...initial, ...values });

function reviewOnly(result) {
  assert.match(result.Error, /reassess|reconcile/i);
  assert.match(result["Primary Site Review"], /bone erosion/i);
  for (const key of [
    "Primary Site NI-RADS",
    "Primary Site Management",
    "Overall Assessment",
    "Estimated Recurrence Risk",
  ])
    assert.equal(result[key], undefined, key);
}

test("a retained erosion answer stays visible and cannot drive a new primary biopsy", () => {
  for (const primary_ct_finding of [
    "expected",
    "focal_mucosal",
    "deep_soft_tissue",
  ]) {
    const current = { ...initial, primary_ct_finding };
    assert.equal(bone.showIf(current), true);
    const result = NIRADS.compute(current);
    reviewOnly(result);
    assert.equal(result["Neck NI-RADS"], "1 - No Evidence of Recurrence");
    assert.doesNotMatch(JSON.stringify(result), /biopsy/i);
    const reconciled = { ...current, primary_bone: "no" };
    assert.deepEqual(
      NIRADS.compute(reconciled),
      NIRADS.compute({ ...current, primary_bone: "" }),
    );
  }
});

test("an unresolved primary does not erase actionable neck findings", () => {
  const result = compute({
    primary_ct_finding: "expected",
    neck_ct_finding: "new_necrosis",
  });
  reviewOnly(result);
  assert.equal(result["Neck NI-RADS"], "3 - High Suspicion");
  assert.match(result["Neck Management"], /biopsy if clinically indicated/i);
  assert.equal(result._severity, "danger");
});

test("a PET/CT mass and erosion need concordant findings before the primary grade can issue", () => {
  for (const primary_pet_finding of [
    "",
    "none",
    "physiologic",
    "mild_deep",
    "mild_focal",
  ]) {
    const result = compute({ modality: "pet_ct", primary_pet_finding });
    reviewOnly(result);
    assert.match(result["Primary Site Review"], /FDG/);
  }
  const concordant = compute({
    modality: "pet_ct",
    primary_pet_finding: "intense_focal",
    neck_pet_finding: "none",
  });
  assert.equal(concordant["Primary Site NI-RADS"], "3 - High Suspicion");
  assert.match(concordant["Primary Site Management"], /biopsy if clinically indicated/i);
});

test("a qualifying mass on CT, proven disease and pending comparison retain their own pathways", () => {
  assert.equal(compute({})["Primary Site NI-RADS"], "3 - High Suspicion");
  assert.equal(
    compute({ primary_ct_finding: "definite_recurrence" })[
      "Primary Site NI-RADS"
    ],
    "4 - Known Recurrence",
  );
  assert.equal(
    compute({ prior_available: "no_pending", legacy_timepoint: "new_baseline" })[
      "Primary Site NI-RADS"
    ],
    "0 - Incomplete",
  );
  assert.equal(
    bone.showIf({ ...initial, prior_available: "no_pending" }),
    false,
  );
});

test("pathology remains actionable even when a stale erosion answer is retained", () => {
  const result = compute({
    prior_available: "no_unavailable",
    primary_ct_finding: "definite_recurrence",
    primary_bone: "yes",
    neck_ct_finding: "no_abnormal",
  });
  assert.equal(result["Primary Site NI-RADS"], "4 - Known Recurrence");
  assert.match(result["Primary Site Management"], /clinical management/i);
  assert.equal(result["Primary Site Review"], undefined);
});

test("MRI ignores CT/PET-CT erosion and does not expose the legacy question", () => {
  const mri = {
    nirads_version: "mri_2025",
    during_treatment: "no",
    assessment_site: "primary",
    primary_tumor_status: "known",
    assessable: "yes",
    prior_status: "available",
    primary_pattern_id: "p1_expected_changes",
  };
  assert.equal(bone.showIf({ ...initial, ...mri }), false);
  assert.deepEqual(compute(mri), NIRADS.compute(mri));
});

test("PET/CT requires each unconfirmed site descriptor and preserves the other site's action", () => {
  const missingPrimary = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "discrete_mass",
    neck_ct_finding: "new_necrosis",
    neck_pet_finding: "intense_focal",
  });
  assert.match(missingPrimary.Error, /primary site/i);
  assert.match(missingPrimary["Primary Site Review"], /unanswered/i);
  assert.equal(missingPrimary["Neck NI-RADS"], "3 - High Suspicion");
  assert.match(missingPrimary["Neck Management"], /biopsy if clinically indicated/i);

  const missingNeck = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "expected",
    primary_pet_finding: "none",
    neck_ct_finding: "new_necrosis",
  });
  assert.match(missingNeck.Error, /neck nodes/i);
  assert.equal(missingNeck["Primary Site NI-RADS"], "1 - No Evidence of Recurrence");
  assert.equal(missingNeck["Primary Site Management"], "Routine surveillance");
  assert.equal(missingNeck["Overall Assessment"], undefined);
  assert.equal(missingNeck["Estimated Recurrence Risk"], undefined);
});

test("PET/CT does not claim incorporation for unanswered or invalid enum values", () => {
  for (const pet of [
    { primary_pet_finding: "", neck_pet_finding: "none" },
    { primary_pet_finding: "unknown", neck_pet_finding: "none" },
    { primary_pet_finding: "none", neck_pet_finding: "unknown" },
  ]) {
    const result = NIRADS.compute({
      nirads_version: "ct_pet_2018",
      during_treatment: "no",
      modality: "pet_ct",
      prior_available: "yes",
      primary_ct_finding: "expected",
      neck_ct_finding: "no_abnormal",
      ...pet,
    });
    assert.match(result.Error, /Reconcile|unanswered|not recognized/i);
    assert.doesNotMatch(result["Clinical Notes"] || "", /PET findings incorporated/i);
    assert.equal(result["Overall Assessment"], undefined);
  }
});

test("invalid PET does not erase a pathologic recurrence action", () => {
  const result = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "definite_recurrence",
    primary_pet_finding: "unknown",
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "none",
  });
  assert.equal(result["Primary Site NI-RADS"], "4 - Known Recurrence");
  assert.match(result["Primary Site Management"], /clinical management/i);
  assert.match(result["Primary Site Review"], /not recognized/i);
  assert.doesNotMatch(result["Clinical Notes"] || "", /PET findings incorporated/i);
});

test("PET/CT discordance never silently downgrades and distinguishes residual nodes", () => {
  const unresolved = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "discrete_mass",
    primary_pet_finding: "none",
    primary_bone: "no",
    neck_ct_finding: "residual_new_enlarging",
    neck_pet_finding: "none",
  });
  assert.match(unresolved.Error, /reconcile/i);
  assert.match(unresolved["Primary Site Review"], /original tumor was FDG avid/i);
  assert.match(unresolved["Neck Site Review"], /original tumor was FDG avid/i);
  assert.equal(unresolved["Primary Site NI-RADS"], undefined);
  assert.equal(unresolved["Neck NI-RADS"], undefined);

  const resolved = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "discrete_mass",
    primary_pet_finding: "none",
    primary_bone: "no",
    neck_ct_finding: "residual_stable",
    neck_pet_finding: "intense_focal",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.equal(resolved["Primary Site NI-RADS"], "2b - Low Suspicion (Deep)");
  assert.equal(resolved["Neck NI-RADS"], "3 - High Suspicion");
  assert.match(resolved["Neck Management"], /biopsy if clinically indicated/i);

  const staleNodeEdit = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "expected",
    primary_pet_finding: "none",
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "intense_focal",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.equal(staleNodeEdit["Neck NI-RADS"], undefined);
  assert.match(staleNodeEdit["Neck Site Review"], /node/i);
});

test("mass-associated FDG uptake cannot silently become uptake without a CT correlate", () => {
  const pet = {
    modality: "pet_ct",
    primary_bone: "no",
    neck_pet_finding: "none",
    legacy_original_tumor_fdg_avid: "yes",
  };
  for (const primary_ct_finding of ["expected", "focal_mucosal", "deep_soft_tissue"]) {
    const result = compute({ ...pet, primary_ct_finding, primary_pet_finding: "intense_focal" });
    assert.match(result.Error, /reconcile/i);
    assert.match(result["Primary Site Review"], /discrete nodule or mass/);
    assert.equal(result["Primary Site NI-RADS"], undefined);
    assert.equal(result["Neck NI-RADS"], "1 - No Evidence of Recurrence");
  }
  const noCorrelate = {
    ...pet,
    primary_ct_finding: "expected",
    primary_pet_finding: "focal_no_correlate",
  };
  assert.match(compute(noCorrelate)["Primary Site NI-RADS"], /^2b /);
  for (const avid of ["no", "unknown", ""]) {
    const result = compute({ ...noCorrelate, legacy_original_tumor_fdg_avid: avid });
    assert.match(result["Primary Site Review"], /original tumor was FDG avid/);
    assert.equal(result["Primary Site NI-RADS"], undefined);
  }
  for (const primary_ct_finding of ["focal_mucosal", "deep_soft_tissue", "discrete_mass"]) {
    const result = compute({ ...noCorrelate, primary_ct_finding });
    assert.match(result.Error, /reconcile/i);
    assert.equal(result["Primary Site NI-RADS"], undefined);
  }
});

test("focal mucosal PET findings require timing and have an explicit supported path", () => {
  const unresolved = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "expected",
    primary_pet_finding: "mild_focal",
    neck_ct_finding: "residual_stable",
    neck_pet_finding: "mild_moderate",
  });
  assert.match(unresolved.Error, /primary site/i);
  assert.match(unresolved["Primary Site Review"], /timing/i);
  assert.equal(unresolved["Neck NI-RADS"], "2 - Low Suspicion");

  const resolved = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_ct_finding: "expected",
    primary_pet_finding: "mild_focal",
    primary_pet_timing: "initial_baseline",
    neck_ct_finding: "residual_stable",
    neck_pet_finding: "mild_moderate",
  });
  assert.equal(resolved["Primary Site NI-RADS"], "2a - Low Suspicion (Superficial)");
  assert.equal(resolved["Neck NI-RADS"], "2 - Low Suspicion");
});

test("restores the heterogeneous residual-node CT branch and its PET upgrades", () => {
  const cect = compute({
    primary_ct_finding: "expected",
    primary_bone: "no",
    neck_ct_finding: "residual_heterogeneous",
  });
  assert.equal(cect["Neck NI-RADS"], "2 - Low Suspicion");
  assert.match(cect["Neck Management"], /3 months.*PET/);

  const pet = NIRADS.compute({
    ...initial,
    modality: "pet_ct",
    primary_ct_finding: "expected",
    primary_bone: "no",
    primary_pet_finding: "none",
    neck_ct_finding: "residual_heterogeneous",
    neck_pet_finding: "mild_moderate",
  });
  assert.equal(pet["Neck NI-RADS"], "2 - Low Suspicion");

  const intense = NIRADS.compute({
    ...initial,
    modality: "pet_ct",
    primary_ct_finding: "expected",
    primary_bone: "no",
    primary_pet_finding: "none",
    neck_ct_finding: "residual_heterogeneous",
    neck_pet_finding: "intense_focal",
  });
  assert.equal(intense["Neck NI-RADS"], "3 - High Suspicion");
});

test("requires temporal basis for interval-dependent findings without prior images", () => {
  const noBasis = NIRADS.compute({
    ...initial,
    prior_available: "no_unavailable",
    primary_ct_finding: "expected",
    primary_bone: "no",
    neck_ct_finding: "residual_stable",
  });
  assert.match(noBasis["Neck Site Review"], /documented temporal basis/i);
  assert.equal(noBasis["Neck NI-RADS"], undefined);
  assert.equal(noBasis["Primary Site NI-RADS"], "1 - No Evidence of Recurrence");

  const documented = NIRADS.compute({
    ...initial,
    prior_available: "no_unavailable",
    legacy_neck_temporal_basis: "documented",
    primary_ct_finding: "expected",
    primary_bone: "no",
    neck_ct_finding: "residual_heterogeneous",
  });
  assert.equal(documented["Neck NI-RADS"], "2 - Low Suspicion");

  const currentExam = NIRADS.compute({
    ...initial,
    prior_available: "no_unavailable",
    primary_ct_finding: "expected",
    primary_bone: "no",
    neck_ct_finding: "no_abnormal",
  });
  assert.equal(currentExam["Neck NI-RADS"], "1 - No Evidence of Recurrence");
});

test("requires bone assessment before a PET downgrade of a discrete mass", () => {
  const unanswered = NIRADS.compute({
    modality: "pet_ct",
    during_treatment: "no",
    prior_available: "yes",
    primary_ct_finding: "discrete_mass",
    primary_pet_finding: "none",
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "none",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.match(unanswered["Primary Site Review"], /bone-erosion assessment/i);
  assert.equal(unanswered["Primary Site NI-RADS"], undefined);
  assert.equal(unanswered["Neck NI-RADS"], "1 - No Evidence of Recurrence");

  const noErosion = NIRADS.compute({
    ...unanswered,
    during_treatment: "no",
    modality: "pet_ct",
    prior_available: "yes",
    primary_bone: "no",
    primary_ct_finding: "discrete_mass",
    primary_pet_finding: "none",
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "none",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.equal(noErosion["Primary Site NI-RADS"], "2b - Low Suspicion (Deep)");

  const erosion = NIRADS.compute({
    modality: "pet_ct",
    during_treatment: "no",
    prior_available: "yes",
    primary_ct_finding: "discrete_mass",
    primary_bone: "yes",
    primary_pet_finding: "none",
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "none",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.match(erosion["Primary Site Review"], /bone erosion/i);
  assert.equal(erosion["Primary Site NI-RADS"], undefined);
});

test("legacy treatment scope and pending-prior baseline are explicit", () => {
  const active = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    modality: "cect",
    during_treatment: "yes",
    prior_available: "yes",
    primary_ct_finding: "expected",
    neck_ct_finding: "no_abnormal",
  });
  assert.match(active.Error, /not during treatment/i);

  const pending = NIRADS.compute({
    nirads_version: "ct_pet_2018",
    during_treatment: "no",
    modality: "cect",
    prior_available: "no_pending",
  });
  assert.match(pending.Error, /new post-treatment baseline/i);
  assert.equal(
    NIRADS.compute({
      nirads_version: "ct_pet_2018",
      during_treatment: "no",
      modality: "cect",
      prior_available: "no_pending",
      legacy_timepoint: "new_baseline",
    })["Primary Site NI-RADS"],
    "0 - Incomplete",
  );
});

test("CT and PET/CT require a surveillance context even with implicit version selection", () => {
  for (const nirads_version of [undefined, "ct_pet_2018"]) {
    const r = compute({ nirads_version, during_treatment: "" });
    assert.match(r.Error ?? "", /confirm.*post-treatment/i);
    assert.equal(r["Primary Site NI-RADS"], undefined);
  }
});

// ACR January 2021 PET/CT table, 2b/2 and management, and primary flowchart p. 1.
test("deep tissue and node management depend on whether PET has been performed", () => {
  const deep = {
    primary_ct_finding: "deep_soft_tissue",
    primary_bone: "no",
    neck_ct_finding: "residual_new_enlarging",
  };
  const ct = compute(deep);
  assert.match(ct["Primary Site Management"], /3 months.*PET/);
  assert.equal(ct["Neck NI-RADS"], "2 - Low Suspicion");
  const pet = {
    ...deep,
    modality: "pet_ct",
    primary_pet_finding: "mild_deep",
    neck_ct_finding: "residual_stable",
    neck_pet_finding: "mild_moderate",
  };
  const evaluated = compute(pet);
  for (const key of ["Primary Site Management", "Neck Management"]) {
    assert.match(evaluated[key], /3 months/);
    assert.doesNotMatch(evaluated[key], /or PET/);
  }
  assert.match(compute({ ...pet, primary_pet_finding: "none" })["Primary Site NI-RADS"], /^1 /);
  const changed = compute({
    ...pet,
    primary_ct_finding: "expected",
    neck_pet_finding: "intense_focal",
  });
  assert.equal(changed["Primary Site NI-RADS"], undefined);
  assert.match(changed["Primary Site Review"], /deep/i);
  assert.match(changed["Neck NI-RADS"], /^3 /);
  const editedNode = compute({
    ...pet,
    neck_ct_finding: "no_abnormal",
    neck_pet_finding: "intense_focal",
    legacy_original_tumor_fdg_avid: "yes",
  });
  assert.equal(editedNode["Neck NI-RADS"], undefined);
  assert.match(editedNode["Neck Site Review"], /node/i);
  assert.match(editedNode["Primary Site NI-RADS"], /^2b /);
});

test("an independent PET hold preserves either confirmed recurrence with its warning", () => {
  for (const primary of [true, false]) {
    const result = compute({
      modality: "pet_ct",
      primary_ct_finding: primary ? "definite_recurrence" : "expected",
      primary_pet_finding: primary ? "unknown" : "",
      primary_bone: "no",
      neck_ct_finding: primary ? "no_abnormal" : "definite_recurrence",
      neck_pet_finding: primary ? "" : "unknown",
    });
    const confirmed = primary ? "Primary Site" : "Neck";
    const held = primary ? "Neck" : "Primary Site";
    assert.match(result.Error, primary ? /neck nodes/ : /primary site/);
    assert.match(result[primary ? "Primary Site Review" : "Neck Site Review"], /not recognized/i);
    assert.equal(result[confirmed + " NI-RADS"], "4 - Known Recurrence");
    assert.match(result[confirmed + " Management"], /clinical management/i);
    assert.equal(result[held + " NI-RADS"], undefined);
    assert.equal(result[held + " Management"], undefined);
    assert.equal(result._severity, "danger");
  }
});

// ACR PET/CT table, row 2b and discordance footnote, and primary flowchart p. 1.
// Low uptake can overlap "little". The flowchart covers clearly moderate uptake.
test("a discrete mass with borderline uptake requires original avidity before downgrade", () => {
  for (const avidity of ["", "no", "unknown", "yes"]) {
    const pet = {
      modality: "pet_ct",
      primary_bone: "no",
      neck_pet_finding: "none",
      legacy_original_tumor_fdg_avid: avidity,
    };
    const low = compute({ ...pet, primary_pet_finding: "mild_deep" });
    if (avidity === "yes") {
      assert.match(low["Primary Site NI-RADS"], /^2b /);
    } else {
      assert.match(low["Primary Site Review"], /original tumor was FDG avid/i);
      assert.equal(low["Primary Site NI-RADS"], undefined);
      assert.match(low["Neck NI-RADS"], /^1 /);
    }
    const moderate = compute({ ...pet, primary_pet_finding: "moderate_deep" });
    assert.match(moderate["Primary Site NI-RADS"], /^2b /);
    assert.match(moderate["Primary Site Management"], /3 months/);
  }
  for (const primary_ct_finding of ["expected", "focal_mucosal"]) {
    const conflict = compute({
      modality: "pet_ct", primary_bone: "no", primary_ct_finding,
      primary_pet_finding: "moderate_deep", neck_pet_finding: "none",
    });
    assert.match(conflict["Primary Site Review"], /same site/);
    assert.equal(conflict["Primary Site NI-RADS"], undefined);
  }
});
