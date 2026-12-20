import assert from "node:assert/strict";
import test from "node:test";

import { Fleischner } from "../src/components/calculators/Fleischner.jsx";

const eligibleIndeterminate = {
  guideline_applicability: "eligible",
  nodule_characterization: "indeterminate_thin_section",
};

function solidIncomplete(size, axes = {}) {
  return {
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_type: "solid",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: String(size),
    ...axes,
  };
}

function partSolidIncomplete(overrides = {}) {
  return {
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: "7",
    nodule_type: "part_solid",
    nodule_long_axis: "8",
    nodule_short_axis: "6",
    solid_component_size_mode: "measured_gt3",
    solid_component: "6",
    subsolid_temporal_state: "baseline_or_no_comparison",
    component_concern: "no",
    ...overrides,
  };
}

function pureGgoIncomplete(size, growthBasis, overrides = {}) {
  return {
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: String(size),
    nodule_type: "ground_glass",
    subsolid_temporal_state: "pure_ggo_growth",
    pure_ggo_growth_basis: growthBasis,
    ...overrides,
  };
}

for (const nodule_type of ["ground_glass", "part_solid"]) {
  test(`a solitary 5 mm ${nodule_type} nodule on limited CT needs additional context`, () => {
    const result = Fleischner.compute({
      ...solidIncomplete(5),
      nodule_type,
      subsolid_temporal_state: "baseline_or_no_comparison",
    });
    assert.match(result.Error, /solitary 5 mm subsolid nodule/);
    assert.ok(!Object.hasOwn(result, "Recommendation"));
  });
}

test("multiple small growing ground-glass nodules need individual review", () => {
  const result = Fleischner.compute(pureGgoIncomplete(5, "validated_volumetric", {
    nodule_count: "multiple", multiple_size_threshold: "all_lt6",
  }));
  assert.equal(result["Multiple-Nodule Threshold"], "Every nodule is <6 mm");
  assert.match(result.Recommendation, /determine the need and timing for complete chest CT/);
  assert.match(result.Recommendation, /Reassess for very suspicious features/);
});

test("growth with another nodule at least 6 mm retains the completion indication", () => {
  const result = Fleischner.compute(pureGgoIncomplete(5, "validated_volumetric", {
    nodule_count: "multiple", multiple_size_threshold: "any_ge6",
  }));
  assert.equal(result["Multiple-Nodule Threshold"], "At least one nodule is ≥6 mm");
  assert.match(result.Recommendation, /Determine timing for complete chest CT/);
  assert.match(result["Decision Boundary"], /cohort contains at least one nodule ≥6 mm/);
});

test("16 mm solid nodule on thin-section abdominal CT routes to complete chest CT", () => {
  const result = Fleischner.compute(
    solidIncomplete(16, { nodule_long_axis: "18", nodule_short_axis: "14" }),
  );

  assert.equal(result["Fleischner Applicability"], "Incomplete thoracic CT");
  assert.equal(
    result.Recommendation,
    "Proceed with complete chest CT without IV contrast, as appropriate, as early as possible before assigning a Fleischner table schedule",
  );
  assert.match(result["Thoracic Examination"], /incomplete thoracic CT/i);
  assert.match(result["Decision Boundary"], />8 mm/);
  assert.doesNotMatch(result.Recommendation, /PET\/CT|tissue sampling|3 months/i);
  assert.equal(result["Guideline Scope"], "No Fleischner table schedule was generated.");
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("incomplete thoracic coverage distinguishes 6–8 mm from large nodules", () => {
  const result = Fleischner.compute(solidIncomplete(7));

  assert.equal(
    result.Recommendation,
    "Complete chest CT without IV contrast, as appropriate, after an appropriate interval (3–12 months) to confirm stability and evaluate additional findings",
  );
  assert.match(result["Decision Boundary"], /6–8 mm/);
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("very suspicious incomplete part-solid morphology routes to complete chest CT first", () => {
  const result = Fleischner.compute(
    partSolidIncomplete({ component_concern: "yes" }),
  );

  assert.equal(
    result.Recommendation,
    "Proceed with complete chest CT without IV contrast, as appropriate, as early as possible before assigning a Fleischner table schedule",
  );
  assert.match(result["Decision Boundary"], /very suspicious morphology/i);
  assert.doesNotMatch(result.Recommendation, /3–12 months|PET\/CT/i);
});

test("confirmed solid-component growth on an incomplete 7 mm nodule routes to complete chest CT first", () => {
  const result = Fleischner.compute(
    partSolidIncomplete({
      subsolid_temporal_state: "new_or_growing_solid_component",
      solid_component_growth_basis: "linear_ge2",
    }),
  );

  assert.equal(
    result.Recommendation,
    "Proceed with complete chest CT without IV contrast, as appropriate, as early as possible before assigning a Fleischner table schedule",
  );
  assert.match(result["Decision Boundary"], /confirmed solid-component evolution/i);
});

test("established pure-ground-glass growth on incomplete thoracic CT routes to prompt complete-chest review", () => {
  for (const size of [5, 7]) {
    for (const growthBasis of ["linear_ge2", "validated_volumetric"]) {
      const result = Fleischner.compute(
        pureGgoIncomplete(size, growthBasis, {
          sub6_subsolid_context:
            size === 5 ? "selected_suspicious_near_6" : undefined,
        }),
      );

      assert.match(
        result.Recommendation,
        /review the images.*timing for complete chest CT without IV contrast/i,
      );
      assert.match(
        result["Decision Boundary"],
        /confirmed pure-ground-glass growth/i,
      );
      assert.match(
        result["Decision Boundary"],
        growthBasis === "linear_ge2"
          ? /Average diameter increased by ≥2 mm/
          : /validated volumetry/,
      );
      assert.doesNotMatch(
        result.Recommendation,
        /no further investigation|3–12 months|as early as possible/i,
      );
      assert.doesNotMatch(
        result["Decision Boundary"],
        /retrospective comparison/i,
      );
    }
  }
});

test("selected suspicious near-6-mm subsolid context is not treated as ordinary incomplete <6 mm", () => {
  for (const noduleType of ["ground_glass", "part_solid"]) {
    const result = Fleischner.compute({
      ...eligibleIndeterminate,
      thoracic_exam_coverage: "incomplete_nodule_visible",
      incomplete_exam_concern: "no",
      nodule_count: "single",
      size_mode: "measured",
      nodule_size: "5",
      nodule_type: noduleType,
      subsolid_temporal_state: "baseline_or_no_comparison",
      sub6_subsolid_context: "selected_suspicious_near_6",
    });

    assert.match(
      result.Recommendation,
      /review the images.*timing for complete chest CT without IV contrast/i,
    );
    assert.match(
      result["Decision Boundary"],
      /selected suspicious subsolid nodule close to 6 mm/i,
    );
    assert.doesNotMatch(
      result.Recommendation,
      /no further investigation|3–12 months|as early as possible/i,
    );
  }
});

test("a separate red flag keeps early chest CT and the pure-ground-glass growth basis", () => {
  const result = Fleischner.compute(
    pureGgoIncomplete(7, "validated_volumetric", { incomplete_exam_concern: "yes" }),
  );
  assert.match(result.Recommendation, /as early as possible/i);
  assert.match(result["Decision Boundary"], /validated volumetry/i);
  assert.doesNotMatch(result["Decision Boundary"], /retrospective comparison/i);
});

test("impossible solid component measurements are rejected before incomplete-coverage routing", () => {
  const result = Fleischner.compute(
    partSolidIncomplete({ solid_component: "12" }),
  );

  assert.match(result.Error, /cannot exceed the overall nodule maximum long axis/i);
});

test("a second nodule at least 6 mm prevents the selected 5 mm nodule from using the small-nodule route", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_count: "multiple",
    multiple_size_threshold: "any_ge6",
    nodule_type: "solid",
    size_mode: "measured",
    nodule_size: "5",
  });

  assert.equal(
    result.Recommendation,
    "Complete chest CT without IV contrast, as appropriate, after an appropriate interval (3–12 months) to confirm stability and evaluate additional findings",
  );
  assert.match(result["Decision Boundary"], /at least one nodule ≥6 mm/i);
  assert.doesNotMatch(result.Recommendation, /most nodules <6 mm/i);
});

test("explicit incomplete-study red flag takes precedence for a solid 7 mm nodule", () => {
  const result = Fleischner.compute({
    ...solidIncomplete(7),
    incomplete_exam_concern: "yes",
  });

  assert.match(result.Recommendation, /as early as possible/i);
  assert.match(result["Nodule Characteristics"], /selected nodule 7 mm/);
  assert.doesNotMatch(result.Recommendation, /3–12 months|PET\/CT/i);
});

test("explicit incomplete-study red flag covers an unmeasured second nodule over 8 mm", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "yes",
    nodule_count: "multiple",
    multiple_size_threshold: "any_ge6",
    nodule_type: "solid",
    size_mode: "measured",
    nodule_size: "5",
  });

  assert.match(result.Recommendation, /as early as possible/i);
  assert.match(result["Nodule Characteristics"], /selected nodule 5 mm/);
  assert.doesNotMatch(result.Recommendation, /most nodules <6 mm|3–12 months/i);
});

test("unknown incomplete-study red-flag status does not delay complete chest CT", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "unknown",
  });

  assert.match(result.Recommendation, /as early as possible/i);
  assert.match(result.Recommendation, /without IV contrast/i);
  assert.match(result["Decision Boundary"], /unknown/i);
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("most small nodules on incomplete thoracic CT do not receive a standard table schedule", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_type: "solid",
    nodule_count: "single",
    size_mode: "lte3_unmeasured",
  });

  assert.match(result.Recommendation, /most nodules <6 mm/i);
  assert.match(
    result.Recommendation,
    /complete chest CT without IV contrast.*may still be needed/i,
  );
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("inadequate visualization fails closed before a size pathway", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "nodule_inadequately_visualized",
  });

  assert.equal(
    result["Fleischner Applicability"],
    "Thoracic coverage inadequate",
  );
  assert.match(result["Next Step"], /complete chest CT/i);
  assert.equal(result["Guideline Scope"], "No Fleischner table schedule was generated.");
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("complete-thorax behavior remains the existing >8 mm table pathway", () => {
  const result = Fleischner.compute({
    ...solidIncomplete(16, { nodule_long_axis: "18", nodule_short_axis: "14" }),
    thoracic_exam_coverage: "complete_thoracic",
    risk_level: "low",
  });

  assert.equal(
    result.Recommendation,
    "Consider CT at 3 months, PET/CT, or tissue sampling",
  );
  assert.equal(result["Fleischner Applicability"], "Applicable");
  assert.match(result["Thoracic Examination"], /Complete thoracic CT/i);
});

test("legacy direct complete-thorax vectors remain compatible when coverage is absent", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    nodule_type: "solid",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: "6",
    risk_level: "low",
  });

  assert.equal(
    result.Recommendation,
    "CT at 6–12 months; then consider CT at 18–24 months",
  );
  assert.equal(result["Thoracic Examination"], "Complete thoracic CT; entire chest included on thin sections");
});

test("a fresh empty coverage selection fails closed while omitted legacy coverage remains compatible", () => {
  const result = Fleischner.compute({
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "",
    nodule_type: "solid",
    nodule_count: "single",
    size_mode: "measured",
    nodule_size: "6",
    risk_level: "low",
  });

  assert.equal(result.Error, "Please specify the thoracic examination coverage.");
});

test("the rendered coverage question is required and names incomplete exam examples", () => {
  const field = Fleischner.fields.find(
    ({ id }) => id === "thoracic_exam_coverage",
  );

  assert.equal(field.required, true);
  assert.deepEqual(
    field.opts.map(({ value }) => value),
    [
      "complete_thoracic",
      "incomplete_nodule_visible",
      "incomplete_or_uncertain",
      "nodule_inadequately_visualized",
    ],
  );
  assert.match(field.subLabel, /abdominal/);

  const concern = Fleischner.fields.find(
    ({ id }) => id === "incomplete_exam_concern",
  );
  assert.equal(concern.required, true);
  assert.deepEqual(
    concern.opts.map(({ value }) => value),
    ["yes", "no", "unknown"],
  );
});

test("incomplete or uncertain coverage hides downstream decision controls", () => {
  const values = {
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_or_uncertain",
    nodule_type: "part_solid",
    nodule_count: "single",
  };
  const visible = Fleischner.fields
    .filter((field) => !field.showIf || field.showIf(values))
    .map((field) => field.id);

  assert.deepEqual(visible, [
    "guideline_applicability",
    "nodule_characterization",
    "thoracic_exam_coverage",
  ]);
});

test("a cohort flag never downgrades an individually large target or invents growth", () => {
  for (const concern of ["yes", "no"]) {
    const result = Fleischner.compute(
      solidIncomplete(16, {
        nodule_long_axis: "18",
        nodule_short_axis: "14",
        nodule_count: "multiple",
        multiple_size_threshold: "any_ge6",
        incomplete_exam_concern: concern,
      }),
    );
    assert.match(result.Recommendation, /as early as possible/i);
    assert.match(result["Decision Boundary"], />8 mm/);
    assert.doesNotMatch(result["Decision Boundary"], /<6 mm|evolution|suspicious morphology/i);
    if (concern === "no") assert.match(result["Decision Boundary"], /reconcile/i);
  }
  const seven = Fleischner.compute(
    solidIncomplete(7, { nodule_count: "multiple", multiple_size_threshold: "any_ge6" }),
  );
  assert.match(seven["Decision Boundary"], /selected nodule is 6–8 mm/i);
  assert.match(seven["Decision Boundary"], /retrospective comparison/i);
  assert.doesNotMatch(seven["Decision Boundary"], /<6 mm/);
});

test("an identified solid component precludes an interval for a pure ground-glass nodule", () => {
  const result = Fleischner.compute({
    ...solidIncomplete(7),
    nodule_type: "ground_glass",
    subsolid_temporal_state: "new_or_growing_solid_component",
    solid_component_growth_basis: "new_component",
  });
  assert.match(result.Recommendation, /as early as possible/i);
  assert.match(result["Nodule Characteristics"], /recharacterize as part-solid/i);
  assert.match(result["Decision Boundary"], /visually established/i);
  assert.doesNotMatch(result.Recommendation, /3–12 months/i);
});

test("an unassessed red flag defers routine timing without accepting unused measurements", () => {
  const vals = { ...solidIncomplete(7), incomplete_exam_concern: "unknown" };
  const visible = Fleischner.fields.filter((f) => !f.showIf || f.showIf(vals)).map((f) => f.id);
  assert.deepEqual(visible, [
    "guideline_applicability",
    "nodule_characterization",
    "thoracic_exam_coverage",
    "incomplete_exam_concern",
  ]);
  assert.match(Fleischner.compute(vals)["Decision Boundary"], /precaution/i);
});

test("incomplete CT offers the optional 12-month exception without assigning a risk or table schedule", () => {
  for (const risk_level of [undefined, "low", "high"]) {
    const result = Fleischner.compute(solidIncomplete(5, { risk_level }));
    assert.match(result.Recommendation, /no further investigation/i);
    assert.match(result.Recommendation, /optional.*12 months/i);
    assert.match(result.Recommendation, /upper.lobe location/i);
    assert.match(result.Recommendation, /1% to 5%/);
    assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
  }
  const early = Fleischner.compute(solidIncomplete(5, { incomplete_exam_concern: "yes" }));
  assert.match(early.Recommendation, /as early as possible/i);
  assert.doesNotMatch(early.Recommendation, /12 months/i);
});

test("prior stability on a limited exam does not terminate subsolid surveillance", () => {
  for (const nodule_type of ["ground_glass", "part_solid"]) {
    const result = Fleischner.compute(partSolidIncomplete({
      nodule_type, subsolid_temporal_state: "persistent_stable", solid_component: "4",
    }));
    assert.match(result.Recommendation, /3–12 months/);
    assert.match(result["Decision Boundary"], /completion decision only/i);
    assert.match(result["Decision Boundary"], /ongoing surveillance/i);
  }
});

test("limited exams do not solicit unused full-chest table decisions", () => {
  const limited = solidIncomplete(7, { nodule_count: "multiple", multiple_size_threshold: "any_ge6" });
  for (const id of ["risk_level", "dominant_solid_management"]) {
    const field = Fleischner.fields.find((f) => f.id === id);
    assert.equal(field.showIf(limited), false);
    assert.equal(field.showIf({ ...limited, thoracic_exam_coverage: "complete_thoracic" }), true);
  }
});

function multipleSmallSubsolidIncomplete(temporalState, overrides = {}) {
  return {
    ...eligibleIndeterminate,
    thoracic_exam_coverage: "incomplete_nodule_visible",
    incomplete_exam_concern: "no",
    nodule_count: "multiple",
    multiple_size_threshold: "all_lt6",
    size_mode: "measured",
    nodule_size: "5",
    nodule_type: "ground_glass",
    subsolid_temporal_state: temporalState,
    ...overrides,
  };
}

test("baseline multiple subsolid nodules all <6 mm retain Recommendation 5 surveillance on a limited exam", () => {
  const result = Fleischner.compute(
    multipleSmallSubsolidIncomplete("baseline_or_no_comparison"),
  );

  assert.equal(result["Multiple-Nodule Threshold"], "Every nodule is <6 mm");
  assert.match(result.Recommendation, /3[–-]6 months/i);
  assert.match(result.Recommendation, /persistence|resolution/i);
  assert.match(result.Recommendation, /2 and 4 years/i);
  assert.doesNotMatch(result.Recommendation, /no further investigation/i);
  assert.match(result["Decision Boundary"], /infectious causes/i);
  assert.match(result["Decision Boundary"], /(?:completion.*separate|separate.*completion)/i);
  assert.doesNotMatch(result["Decision Boundary"], /no further investigation/i);
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("persistent multiple subsolid nodules all <6 mm keep the 2- and 4-year horizon separate from completion", () => {
  const result = Fleischner.compute(
    multipleSmallSubsolidIncomplete("persistent_stable"),
  );

  assert.equal(result["Multiple-Nodule Threshold"], "Every nodule is <6 mm");
  assert.match(result.Recommendation, /2 and 4 years/i);
  assert.match(result.Recommendation, /persistent|stable/i);
  assert.doesNotMatch(result.Recommendation, /no further investigation/i);
  assert.match(result["Decision Boundary"], /infectious causes/i);
  assert.match(result["Decision Boundary"], /(?:completion.*separate|separate.*completion)/i);
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
});

test("a concerning finding takes priority over routine multiple-subsolid surveillance", () => {
  for (const nodule_type of ["ground_glass", "part_solid"]) {
    const finding = multipleSmallSubsolidIncomplete("baseline_or_no_comparison", { nodule_type });
    assert.match(Fleischner.compute(finding).Recommendation, /3–6 months/);
    const urgent = Fleischner.compute({ ...finding, incomplete_exam_concern: "yes" });
    assert.match(urgent.Recommendation, /as early as possible/i);
    assert.doesNotMatch(urgent.Recommendation, /3–6 months|2 and 4 years/);
    assert.doesNotMatch(urgent["Guideline Scope"], /surveillance/i);
  }
});

test("limited-exam size and red-flag boundaries preserve nonurgent, completion, and urgent routes", () => {
  const ordinarySmall = Fleischner.compute(solidIncomplete(5));
  assert.match(ordinarySmall.Recommendation, /no further investigation/i);
  assert.doesNotMatch(ordinarySmall.Recommendation, /as early as possible/i);

  for (const size of [6, 8]) {
    const intermediate = Fleischner.compute(solidIncomplete(size));
    assert.match(intermediate.Recommendation, /3[–-]12 months/i);
    assert.doesNotMatch(intermediate.Recommendation, /as early as possible/i);
  }

  const large = Fleischner.compute(solidIncomplete(9));
  assert.match(large.Recommendation, /as early as possible/i);
  assert.doesNotMatch(large.Recommendation, /3[–-]12 months/i);

  const flaggedSmall = Fleischner.compute(
    solidIncomplete(5, { incomplete_exam_concern: "yes" }),
  );
  assert.match(flaggedSmall.Recommendation, /as early as possible/i);
  assert.doesNotMatch(flaggedSmall.Recommendation, /no further investigation/i);
});

test("unknown scan extent with a fully visualized nodule asks for coverage confirmation before any CT decision", () => {
  const result = Fleischner.compute({
    ...solidIncomplete(5),
    thoracic_exam_coverage: "incomplete_or_uncertain",
  });

  assert.equal(
    result["Fleischner Applicability"],
    "Thoracic coverage uncertain",
  );
  assert.match(result["Next Step"], /review.*reconstructions.*prior imaging.*confirm scan extent.*If .*consider complete chest CT/i);
  assert.match(result["Decision Boundary"], /uncertain coverage alone does not require another CT/i);
  assert.equal(Object.hasOwn(result, "Follow-up Interval"), false);
  assert.equal(result["Guideline Scope"], "No Fleischner table schedule was generated.");
});
