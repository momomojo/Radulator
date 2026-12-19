import assert from "node:assert/strict";
import test from "node:test";

import { CADRADS } from "../src/components/calculators/CADRADS.jsx";

// Cury et al., CAD-RADS 2.0 (2022), Tables 1–4 and §§3.1, 3.3.1–3.3.5.
// https://doi.org/10.1016/j.jcmg.2022.07.002
const routine = {
  study_quality: "diagnostic",
  max_stenosis: "50-69",
  severe_location: "non_lm",
  prior_intervention: "none",
  plaque_burden: "P2",
  hrp_features: "none",
};

const compute = (values) => CADRADS.compute({ ...routine, ...values });
const classification = (values) => compute(values)["CAD-RADS Classification"];

function applyFieldChange(values, fieldId, value) {
  const field = CADRADS.fields.find((candidate) => candidate.id === fieldId);
  assert.ok(field, `unknown CAD-RADS field ${fieldId}`);
  const clearOnChange =
    typeof field.clearOnChange === "function"
      ? field.clearOnChange(values, value)
      : field.clearOnChange || [];
  return {
    ...values,
    ...Object.fromEntries(clearOnChange.map((id) => [id, ""])),
    [fieldId]: value,
  };
}

test("left main ≥50% takes precedence over ordinary 50–69% and 70–99% bands", () => {
  for (const max_stenosis of ["50-69", "70-99"]) {
    const result = compute({ max_stenosis, severe_location: "lm_significant" });
    assert.equal(result["CAD-RADS Classification"], "CAD-RADS 4B/P2");
    assert.match(result.Management, /invasive coronary angiography/i);
    assert.doesNotMatch(result.Management, /functional testing/i);
  }
  assert.equal(classification({ severe_location: "lm_mild" }), "CAD-RADS 3/P2");
  assert.equal(
    classification({ max_stenosis: "70-99", three_vessel: "no" }),
    "CAD-RADS 4A/P2",
  );
  assert.equal(
    classification({ max_stenosis: "70-99", three_vessel: "yes" }),
    "CAD-RADS 4B/P2",
  );
  assert.equal(
    classification({ max_stenosis: "100", severe_location: "lm_significant" }),
    "CAD-RADS 5/P2",
  );
});

test("three-vessel disease conflicts with a segment involvement score of 1–2", () => {
  // Table 2 and §3.2. SIS counts each plaque-bearing segment once.
  const three = { max_stenosis: "70-99", three_vessel: "yes" };
  const conflict = compute({ ...three, plaque_burden: "P1" });
  assert.match(conflict.Error, /at least three segments/i);
  assert.equal(conflict["CAD-RADS Classification"], undefined);
  assert.equal(classification({ ...three, plaque_burden: "none" }), "CAD-RADS 4B");
  assert.equal(classification({ ...three, plaque_burden: "P2" }), "CAD-RADS 4B/P2");
  // Left-main disease does not erase a reported three-vessel/SIS conflict.
  const leftMainConflict = compute({
    ...three,
    severe_location: "lm_significant",
    plaque_burden: "P1",
  });
  assert.match(leftMainConflict.Error, /at least three segments/i);
  assert.equal(
    classification({ severe_location: "lm_significant", plaque_burden: "P1" }),
    "CAD-RADS 4B/P1",
  );
});

test("incomplete classification inputs cannot be read as negative", () => {
  for (const input of [
    { study_quality: "" },
    { severe_location: "" },
    { max_stenosis: "70-99" },
    { prior_intervention: "stent" },
    { max_stenosis: "unexpected" },
    { hrp_features: "present" }, // Former option did not establish two features.
  ]) {
    assert.ok(compute(input).Error, JSON.stringify(input));
  }
});

test("non-evaluable relevant segments replace the grade below 50% and modify it at ≥50%", () => {
  for (const [max_stenosis, expected] of [
    ["0", "N/P2"],
    ["1-24", "N/P2"],
    ["25-49", "N/P2"],
    ["50-69", "3/P2/N"],
    ["70-99", "4A/P2/N"],
    ["100", "5/P2/N"],
  ]) {
    const result = compute({
      study_quality: "limited",
      max_stenosis,
      three_vessel: "no",
    });
    assert.equal(result["CAD-RADS Classification"], "CAD-RADS " + expected);
    assert.doesNotMatch(
      JSON.stringify(result),
      /No further workup|Excellent prognosis|No CAD/,
    );
  }
  assert.equal(
    classification({
      study_quality: "limited",
      severe_location: "lm_significant",
    }),
    "CAD-RADS 4B/P2/N",
  );
  assert.equal(
    classification({ study_quality: "non_diagnostic" }),
    "CAD-RADS N",
  );
});

test("non-evaluable stents and grafts keep N before other modifiers", () => {
  const prior = {
    prior_intervention: "both",
    stent_status: "non_eval",
    graft_status: "patent",
  };
  assert.equal(
    classification({ ...prior, max_stenosis: "25-49" }),
    "CAD-RADS N/P2/S/G",
  );
  assert.equal(
    classification({
      ...prior,
      hrp_features: "two_or_more",
      ischemia_result: "ffr_concordant",
      physiology_target: "standard",
    }),
    "CAD-RADS 3/P2/N/HRP/I+/S/G",
  );
  assert.equal(
    classification({ prior_intervention: "cabg", graft_status: "non_eval" }),
    "CAD-RADS 3/P2/N/G",
  );
  assert.ok(
    compute({ prior_intervention: "stent", stent_status: "occluded" }).Error,
  );
  assert.ok(
    compute({
      prior_intervention: "cabg",
      graft_status: "stenosis",
      max_stenosis: "1-24",
    }).Error,
  );
});

test("a testing recommendation alone cannot assign an ischemia modifier", () => {
  assert.equal(classification({ ischemia_testing: "yes" }), "CAD-RADS 3/P2");
  for (const [ischemia_result, modifier] of [
    ["ffr_concordant", "I+"],
    ["negative", "I-"],
    ["borderline", "I±"],
  ]) {
    assert.equal(
      classification({ ischemia_result, physiology_target: "standard" }),
      "CAD-RADS 3/P2/" + modifier,
    );
  }
});

test("stale hidden branch answers cannot produce modifiers or intervention notes", () => {
  const result = compute({
    max_stenosis: "0",
    hrp_features: "two_or_more",
    physiology_target: "standard",
    stent_status: "occluded",
    graft_status: "non_eval",
  });
  assert.equal(result["CAD-RADS Classification"], "CAD-RADS 0");
  assert.equal(result.Modifiers, undefined);
  assert.equal(result["Prior Intervention Status"], undefined);
});

test("Table 4 footnote b includes positively remodeled plaque without stenosis", () => {
  assert.equal(
    classification({ max_stenosis: "plaque_only", plaque_burden: "P1" }),
    "CAD-RADS 1/P1",
  );
  assert.equal(classification({ max_stenosis: "0" }), "CAD-RADS 0");
});

test("the same prior intervention is retained for N without a stale status", () => {
  const result = compute({
    study_quality: "non_diagnostic",
    prior_intervention: "stent",
    stent_status: "occluded",
  });
  assert.equal(result["CAD-RADS Classification"], "CAD-RADS N/S");
  assert.equal(result["Prior Intervention Status"], undefined);
});

test("stenosis edits retain applicable plaque, HRP and ischemia findings", () => {
  const prior = {
    ...routine,
    max_stenosis: "25-49",
    severe_location: "non_lm",
    plaque_burden: "P3",
    hrp_features: "two_or_more",
    ischemia_result: "ffr_concordant",
    physiology_target: "proximal",
  };
  const revised = applyFieldChange(prior, "max_stenosis", "50-69");

  assert.equal(revised.plaque_burden, "P3");
  assert.equal(revised.hrp_features, "two_or_more");
  assert.equal(revised.ischemia_result, "ffr_concordant");
  assert.equal(revised.physiology_target, "");
  assert.match(compute(revised).Error, /physiology target/);
  assert.equal(
    classification({ ...revised, physiology_target: "standard" }),
    "CAD-RADS 3/P3/HRP/I+",
  );

  const noPlaque = applyFieldChange(revised, "max_stenosis", "0");
  assert.equal(noPlaque.plaque_burden, "");
  assert.equal(noPlaque.hrp_features, "");
  assert.equal(noPlaque.ischemia_result, "ffr_concordant");
  assert.equal(noPlaque.severe_location, "");
  assert.match(compute(noPlaque).Error, /manual review/);
  assert.equal(classification({ ...noPlaque, ischemia_result: "none" }), "CAD-RADS 0");
});

test("left-main edits retain three-vessel conflict for explicit SIS reconciliation", () => {
  const prior = {
    ...routine,
    max_stenosis: "70-99",
    severe_location: "non_lm",
    three_vessel: "yes",
    plaque_burden: "P1",
  };
  const revised = applyFieldChange(
    prior,
    "severe_location",
    "lm_significant",
  );

  assert.equal(revised.three_vessel, "yes");
  assert.match(compute(revised).Error, /at least three segments/i);
});

test("left-main 4B can be graded without an unassessed three-vessel answer", () => {
  assert.equal(
    classification({
      max_stenosis: "70-99",
      severe_location: "lm_significant",
      plaque_burden: "P2",
    }),
    "CAD-RADS 4B/P2",
  );
});

// Cury 2022 §§3.3.1 and 3.3.3. The segments used for stenosis grading
// and the native plus graft plaque assessment are different populations.
test("anatomic N retains reliable total SIS even at 0% in graded segments", () => {
  const graft = {
    study_quality: "limited",
    max_stenosis: "0",
    prior_intervention: "cabg",
    graft_status: "patent",
  };
  assert.equal(classification(graft), "CAD-RADS N/P2/G");
  assert.equal(classification({ ...graft, prior_intervention: "none" }), "CAD-RADS N/P2");
  for (const [plaque_burden, reason] of [
    ["absent", /no plaque identified/i],
    ["none", /not assessed/i],
  ]) {
    const result = compute({ ...graft, plaque_burden });
    assert.equal(result["CAD-RADS Classification"], "CAD-RADS N/G");
    assert.match(result["Total plaque"], reason);
  }
  const diagnostic = { ...graft, study_quality: "diagnostic" };
  assert.match(compute(diagnostic).Error, /P2.*manual review/i);
  assert.equal(classification({ ...diagnostic, plaque_burden: "absent" }), "CAD-RADS 0/G");
  assert.match(compute({ ...diagnostic, plaque_burden: "none" }).Error, /plaque/i);
  assert.match(compute({ plaque_burden: "absent" }).Error, /plaque/i);
});

test("SIS stays visible across a change to zero when total burden is assessable", () => {
  const prior = { ...routine, study_quality: "limited" };
  const zero = applyFieldChange(prior, "max_stenosis", "0");
  assert.equal(classification(zero), "CAD-RADS N/P2");
  const corrected = applyFieldChange(zero, "study_quality", "diagnostic");
  assert.equal(corrected.plaque_burden, "");
  assert.equal(classification(corrected), "CAD-RADS 0");
  assert.equal(classification(applyFieldChange(corrected, "study_quality", "limited")), "CAD-RADS N");
});

// Tables 6–7 and §§3.3.5.1–2. Never infer an I code from a positive test alone.
test("CT physiology requires an eligible target and explicit adjudication", () => {
  const valid = { ischemia_result: "ffr_concordant", physiology_target: "standard" };
  for (const input of [
    { ischemia_result: "positive" },
    { ischemia_result: "unresolved" },
    { ischemia_result: "ffr_concordant" },
    { ...valid, max_stenosis: "1-24" },
    { ...valid, max_stenosis: "25-49" },
    { ...valid, max_stenosis: "100" },
    { ...valid, max_stenosis: "70-99", three_vessel: "no", physiology_target: "other" },
  ]) {
    assert.deepEqual(Object.keys(compute(input)), ["Error"], JSON.stringify(input));
  }
  for (const [ischemia_result, code, explanation] of [
    ["ffr_concordant", "I+", /lesion-specific/i],
    ["ctp_concordant", "I+", /reversible/i],
    ["negative", "I-", /negative/i],
    ["fixed", "I-", /fixed infarct/i],
    ["borderline", "I±", /borderline/i],
    ["false_positive", "I-", /false positive/i],
    ["indeterminate", "I±", /indeterminate/i],
  ]) {
    const result = compute({ ...valid, ischemia_result });
    assert.equal(result["CAD-RADS Classification"], "CAD-RADS 3/P2/" + code);
    assert.match(result["CT physiology"], explanation);
  }
  const two = { ...valid, max_stenosis: "25-49", physiology_target: "proximal" };
  assert.equal(classification(two), "CAD-RADS 2/P2/I+");
  assert.equal(classification({ ...two, ischemia_result: "ctp_concordant" }), "CAD-RADS 2/P2/I+");
  const four = compute({ ...valid, severe_location: "lm_significant", ischemia_result: "negative" });
  assert.match(four.Management, /angiography is recommended/i);
});

test("nondiagnostic physiology adds one N without inventing a non-evaluable coronary segment", () => {
  const values = { ischemia_result: "nondiagnostic", physiology_target: "standard" };
  const result = compute(values);
  assert.equal(result["CAD-RADS Classification"], "CAD-RADS 3/P2/N");
  assert.match(result["CT physiology"], /non-diagnostic/i);
  assert.doesNotMatch(JSON.stringify(result), /non-evaluable coronary|negative CT|I[+±-]/i);
  const both = { ...values, study_quality: "limited", hrp_features: "two_or_more" };
  assert.equal(classification(both), "CAD-RADS 3/P2/N/HRP");
  assert.equal(classification({ ...both, max_stenosis: "25-49" }), "CAD-RADS N/P2/HRP");
});

test("changing anatomy cannot silently discard known physiology", () => {
  for (const ischemia_result of ["nondiagnostic", "unresolved", "ffr_concordant"]) {
    const input = { ...routine, ischemia_result, physiology_target: "standard" };
    const zero = applyFieldChange(input, "max_stenosis", "0");
    assert.equal(zero.ischemia_result, ischemia_result);
    assert.match(compute(zero).Error, /manual review/);
    assert.equal(classification({ ...zero, ischemia_result: "none" }), "CAD-RADS 0");
  }
  const limited = compute({
    study_quality: "limited", max_stenosis: "0", prior_intervention: "cabg",
    graft_status: "patent", ischemia_result: "nondiagnostic",
  });
  assert.equal(limited["CAD-RADS Classification"], "CAD-RADS N/P2/G");
  assert.match(limited["CT physiology"], /non-diagnostic/i);
});
