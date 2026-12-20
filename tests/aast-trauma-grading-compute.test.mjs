import assert from "node:assert/strict";
import test from "node:test";

import "../scripts/register-jsx-loader.mjs";
import { AASTTraumaGrading } from "../src/components/calculators/AASTTraumaGrading.jsx";

// Grade-advance modifiers are bound per organ AND version to the table note that
// states them (Kozar 2018, J Trauma Acute Care Surg 85:1119-1122, Tables 1-3;
// docs/evidence/aast-injury-modifiers.md):
//   liver 2018, spleen 2018 -> multiple grade I-II injuries: +1 grade, ceiling III
//   kidney 2018             -> bilateral renal injuries:     +1 grade, ceiling III
//   pancreas 2024           -> the 1990 AAST pancreas scale's multiple-injury advance
//                              (+1 grade, ceiling III), kept until the 2024 notes are verified
//   kidney 2025 / no version -> highest injury in each kidney, no advance (Jeon, Table 1)
// The app passes hidden field values to compute(), so stale checkbox values must
// never change a grade on a path that does not own the modifier.

const compute = (values) => AASTTraumaGrading.compute(values);
const field = (id) => AASTTraumaGrading.fields.find((f) => f.id === id);
const gradeOf = (result) => {
  assert.equal(result.Error, undefined, `unexpected Error: ${result.Error}`);
  const match = /^Grade ([1-5])$/.exec(result["AAST Grade"]);
  assert.ok(match, `AAST Grade not parsed from ${JSON.stringify(result["AAST Grade"])}`);
  return Number(match[1]);
};

// One single-finding input per base grade, for every organ/version path.
const BASE_VECTORS = {
  liver: {
    1: { organ: "liver", liver_hematoma: "subcapsular_lt10" },
    2: { organ: "liver", liver_hematoma: "subcapsular_10_50" },
    3: { organ: "liver", liver_laceration: "gt3cm" },
    4: { organ: "liver", liver_laceration: "disruption_25_75" },
    5: { organ: "liver", liver_laceration: "disruption_gt75" },
  },
  spleen: {
    1: { organ: "spleen", spleen_hematoma: "subcapsular_lt10" },
    2: { organ: "spleen", spleen_laceration: "1_3cm" },
    3: { organ: "spleen", spleen_laceration: "gt3cm" },
    4: { organ: "spleen", spleen_vascular: "psa_avf" },
    5: { organ: "spleen", spleen_laceration: "shattered" },
  },
  kidney2018: {
    1: { organ: "kidney", kidney_ois_version: "2018", kidney_2018_hematoma: "contusion" },
    2: { organ: "kidney", kidney_ois_version: "2018", kidney_2018_hematoma: "perirenal_gerota" },
    3: {
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration: "gt1cm_no_cs",
      kidney_2018_exclusions_confirmed: true,
    },
    4: { organ: "kidney", kidney_ois_version: "2018", kidney_2018_laceration: "into_collecting" },
    5: { organ: "kidney", kidney_ois_version: "2018", kidney_2018_laceration: "shattered" },
  },
  kidney2025: {
    1: { organ: "kidney", kidney_ois_version: "2025", kidney_hematoma: "contusion" },
    2: { organ: "kidney", kidney_ois_version: "2025", kidney_laceration: "lt2_5cm" },
    3: { organ: "kidney", kidney_ois_version: "2025", kidney_laceration: "gte2_5cm_no_cs" },
    4: { organ: "kidney", kidney_ois_version: "2025", kidney_hematoma: "pararenal_extension" },
    5: { organ: "kidney", kidney_ois_version: "2025", kidney_vascular: "main_vessel" },
  },
  // No version chosen: the 2025 path is used and labeled "2025".
  kidneyDefault: {
    1: { organ: "kidney", kidney_hematoma: "contusion" },
    2: { organ: "kidney", kidney_laceration: "lt2_5cm" },
    3: { organ: "kidney", kidney_laceration: "gte2_5cm_no_cs" },
    4: { organ: "kidney", kidney_hematoma: "pararenal_extension" },
    5: { organ: "kidney", kidney_vascular: "main_vessel" },
  },
  pancreas: {
    1: { organ: "pancreas", pancreas_parenchymal: "minor_contusion" },
    2: { organ: "pancreas", pancreas_parenchymal: "major_contusion" },
    3: { organ: "pancreas", pancreas_duct: "partial", pancreas_duct_location: "body_tail" },
    4: { organ: "pancreas", pancreas_duct: "partial", pancreas_duct_location: "head" },
    5: { organ: "pancreas", pancreas_destructive: true },
  },
};

// Which modifier each path owns (null = none verified, never applied).
const OWNED_MODIFIER = {
  liver: "multiple_injuries",
  spleen: "multiple_injuries",
  kidney2018: "kidney_2018_bilateral",
  kidney2025: null,
  kidneyDefault: null,
  pancreas: "multiple_injuries", // 1990 AAST pancreas scale, kept until the 2024 notes are verified
};
const MODIFIERS = ["multiple_injuries", "kidney_2018_bilateral"];
const advanced = (base) => (base === 1 || base === 2 ? base + 1 : base);

test("every base vector grades as intended with no modifier", () => {
  for (const [path, byGrade] of Object.entries(BASE_VECTORS)) {
    for (const [base, inputs] of Object.entries(byGrade)) {
      const result = compute({ ...inputs });
      assert.equal(gradeOf(result), Number(base), `${path} base ${base}`);
      assert.equal(result["Multiple Injury Adjustment"], undefined, `${path} base ${base}`);
      assert.equal(result["Bilateral Injury Adjustment"], undefined, `${path} base ${base}`);
    }
  }
});

test("each path applies only its own modifier, at the grade I-II boundaries with ceiling III", () => {
  for (const [path, byGrade] of Object.entries(BASE_VECTORS)) {
    for (const [baseText, inputs] of Object.entries(byGrade)) {
      const base = Number(baseText);
      for (const modifier of MODIFIERS) {
        for (const checked of [false, true]) {
          const label = `${path} base ${base} ${modifier}=${checked}`;
          const result = compute({ ...inputs, [modifier]: checked });
          const applies = checked && OWNED_MODIFIER[path] === modifier;
          const expected = applies ? advanced(base) : base;
          assert.equal(gradeOf(result), expected, label);

          const advancedNow = expected !== base;
          // "Grade Description" describes the final grade, not the base grade.
          assert.equal(
            result["Grade Description"],
            compute({ ...BASE_VECTORS[path][expected] })["Grade Description"],
            `${label}: description of the final grade`,
          );
          const findings = result["Key Findings"];
          assert.equal(
            findings.includes("Multiple injuries (+1 grade)"),
            advancedNow && modifier === "multiple_injuries",
            `${label}: multiple-injury finding`,
          );
          assert.equal(
            findings.includes("Bilateral renal injuries (+1 grade)"),
            advancedNow && modifier === "kidney_2018_bilateral",
            `${label}: bilateral finding`,
          );
          if (advancedNow && modifier === "multiple_injuries") {
            assert.equal(
              result["Multiple Injury Adjustment"],
              `Base grade ${base} advanced to Grade ${expected} due to multiple injuries`,
              label,
            );
          } else {
            assert.equal(result["Multiple Injury Adjustment"], undefined, label);
          }
          if (advancedNow && modifier === "kidney_2018_bilateral") {
            assert.equal(
              result["Bilateral Injury Adjustment"],
              `Base grade ${base} advanced to Grade ${expected} due to bilateral renal injuries (2018 kidney OIS)`,
              label,
            );
          } else {
            assert.equal(result["Bilateral Injury Adjustment"], undefined, label);
          }
        }
      }
    }
  }
});

test("explicit boundary vectors: liver/spleen/pancreas multiple and kidney 2018 bilateral", () => {
  const vectors = [
    // [inputs, expected grade]
    [{ ...BASE_VECTORS.liver[1], multiple_injuries: true }, 2],
    [{ ...BASE_VECTORS.liver[2], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.liver[3], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.liver[4], multiple_injuries: true }, 4],
    [{ ...BASE_VECTORS.spleen[1], multiple_injuries: true }, 2],
    [{ ...BASE_VECTORS.spleen[2], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.spleen[3], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.spleen[5], multiple_injuries: true }, 5],
    [{ ...BASE_VECTORS.kidney2018[1], kidney_2018_bilateral: true }, 2],
    [{ ...BASE_VECTORS.kidney2018[2], kidney_2018_bilateral: true }, 3],
    [{ ...BASE_VECTORS.kidney2018[3], kidney_2018_bilateral: true }, 3],
    [{ ...BASE_VECTORS.kidney2018[4], kidney_2018_bilateral: true }, 4],
    // The former bug on the 2018 kidney path: "multiple injuries" advanced the grade (its table: highest grade).
    [{ ...BASE_VECTORS.kidney2018[2], multiple_injuries: true }, 2],
    // The 2025 scale grades each kidney independently, with no multiple-injury upgrade.
    [{ ...BASE_VECTORS.kidney2025[2], multiple_injuries: true }, 2],
    [{ ...BASE_VECTORS.kidneyDefault[1], multiple_injuries: true }, 1],
    [{ ...BASE_VECTORS.kidney2025[2], kidney_2018_bilateral: true }, 2],
    // Codex on #304: the pancreas keeps the 1990 scale's advance (not removed without evidence).
    [{ ...BASE_VECTORS.pancreas[1], multiple_injuries: true }, 2],
    [{ ...BASE_VECTORS.pancreas[2], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.pancreas[3], multiple_injuries: true }, 3],
    [{ ...BASE_VECTORS.pancreas[5], multiple_injuries: true }, 5],
  ];
  for (const [inputs, expected] of vectors) {
    assert.equal(gradeOf(compute(inputs)), expected, JSON.stringify(inputs));
  }
});

test("after an advance, Grade Description describes the advanced grade (liver, spleen, kidney 2018)", () => {
  const vectors = [
    // [inputs, final grade, description of the final grade]
    [{ ...BASE_VECTORS.liver[1], multiple_injuries: true }, 2, "Moderate - Subcapsular 10-50% or laceration 1-3 cm"],
    [{ ...BASE_VECTORS.liver[2], multiple_injuries: true }, 3, "Serious - Large hematoma or deep laceration or contained bleeding"],
    [{ ...BASE_VECTORS.spleen[1], multiple_injuries: true }, 2, "Moderate - Subcapsular 10-50% or laceration 1-3 cm"],
    [{ ...BASE_VECTORS.spleen[2], multiple_injuries: true }, 3, "Serious - Large hematoma or deep laceration"],
    [{ ...BASE_VECTORS.kidney2018[1], kidney_2018_bilateral: true }, 2, "Moderate - Perirenal hematoma, laceration ≤1 cm or bilateral adjustment from grade I"],
    [{ ...BASE_VECTORS.kidney2018[2], kidney_2018_bilateral: true }, 3, "Serious - Laceration >1 cm, contained vascular injury or bilateral adjustment from grade II"],
  ];
  for (const [inputs, final, description] of vectors) {
    const result = compute(inputs);
    assert.equal(gradeOf(result), final, JSON.stringify(inputs));
    assert.equal(result["Grade Description"], description, JSON.stringify(inputs));
    // The base grade is still named by the adjustment line.
    const adjustment = result["Multiple Injury Adjustment"] ?? result["Bilateral Injury Adjustment"];
    assert.match(adjustment, new RegExp(`^Base grade ${final - 1} advanced to Grade ${final} `));
  }
  // Without an advance the description is unchanged.
  assert.equal(compute({ ...BASE_VECTORS.liver[1] })["Grade Description"], "Minor - Subcapsular hematoma <10% or capsular tear <1 cm");
  assert.equal(compute({ ...BASE_VECTORS.liver[3], multiple_injuries: true })["Grade Description"], "Serious - Large hematoma or deep laceration or contained bleeding");
});

const DUCT_LOCATION_ERROR =
  "Select the Location of Duct Injury (neck/body/tail or head) to grade this pancreatic duct injury: it is Grade III in the neck, body or tail and Grade IV in the head.";

test("a pancreatic duct injury without a location fails closed, unless a destructive head injury makes it grade V", () => {
  for (const duct of ["deep_no_interrogation", "partial", "complete_transection"]) {
    for (const location of [undefined, "", "neck", "HEAD", "left"]) {
      for (const extra of [{}, { pancreas_parenchymal: "major_contusion" }]) {
        const inputs = { organ: "pancreas", pancreas_duct: duct, ...extra };
        if (location !== undefined) inputs.pancreas_duct_location = location;
        const result = compute(inputs);
        assert.deepEqual(result, { Error: DUCT_LOCATION_ERROR }, JSON.stringify(inputs));
      }
      // Codex on #304: the location separates grades III and IV only, so a destructive head injury is
      // grade V without one (its critical result and management never wait for an irrelevant answer).
      const destructive = { organ: "pancreas", pancreas_duct: duct, pancreas_destructive: true };
      if (location !== undefined) destructive.pancreas_duct_location = location;
      assert.equal(gradeOf(compute(destructive)), 5, JSON.stringify(destructive));
    }
    // With a location, the 2024 location rule grades it.
    assert.equal(gradeOf(compute({ organ: "pancreas", pancreas_duct: duct, pancreas_duct_location: "body_tail" })), 3, duct);
    assert.equal(gradeOf(compute({ organ: "pancreas", pancreas_duct: duct, pancreas_duct_location: "head" })), 4, duct);
    assert.equal(
      gradeOf(compute({ organ: "pancreas", pancreas_duct: duct, pancreas_duct_location: "body_tail", pancreas_destructive: true })),
      5,
      duct,
    );
  }
  // No duct injury: a location left over from an earlier choice is ignored.
  assert.equal(
    gradeOf(compute({ organ: "pancreas", pancreas_duct: "none", pancreas_duct_location: "head", pancreas_parenchymal: "major_contusion" })),
    2,
  );
  // Pancreas values left over on another organ never raise the error.
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.liver[1], pancreas_duct: "partial" })), 1);
});

const PANCREAS_2024_NOTE =
  "The 2024 pancreas OIS revision's table notes could not be verified, so the multiple-injury advance of the earlier 1990 AAST pancreas scale is kept: multiple injuries raise a grade I–II result by one, to at most Grade III. Clinical judgment applies.";

test("pancreas base grade I-II results say the 1990 advance is kept; no other path carries a grade-advance note", () => {
  const expectedNote = { pancreas: PANCREAS_2024_NOTE };
  for (const [path, byGrade] of Object.entries(BASE_VECTORS)) {
    for (const [baseText, inputs] of Object.entries(byGrade)) {
      const base = Number(baseText);
      for (const stale of [{}, { multiple_injuries: true, kidney_2018_bilateral: true }]) {
        const result = compute({ ...inputs, ...stale });
        const wanted = path === "pancreas" && base <= 2 ? expectedNote[path] : undefined;
        assert.equal(result["Grade-Advance Note"], wanted, `${path} base ${base} ${JSON.stringify(stale)}`);
      }
    }
  }
});

test("liver grade II laceration length follows Kozar 2018 Table 2 (≤10 cm)", () => {
  const laceration = field("liver_laceration").opts.find((opt) => opt.value === "1_3cm");
  assert.equal(laceration.label, "1-3 cm parenchymal depth, ≤10 cm length (Grade II)");
  assert.equal(gradeOf(compute({ organ: "liver", liver_laceration: "1_3cm" })), 2);
});

test("kidney 2018 bilateral advance changes the grade without presuming a vascular injury", () => {
  const base = compute({ ...BASE_VECTORS.kidney2018[2] });
  const withBilateral = compute({ ...BASE_VECTORS.kidney2018[2], kidney_2018_bilateral: true });
  assert.equal(base["AAST Grade"], "Grade 2");
  assert.equal(withBilateral["AAST Grade"], "Grade 3");
  assert.equal(withBilateral["OIS Version"], "2018");
  assert.equal(withBilateral["Management Approach"], base["Management Approach"]);
  assert.match(withBilateral["Management Approach"], /hemodynamic stability/);
  assert.equal(withBilateral._severity, "warning");
});

test("stale hidden checkbox values never change a grade on a path that does not own them", () => {
  const staleEverything = { multiple_injuries: true, kidney_2018_bilateral: true };
  // Liver/spleen: only the multiple rule applies; a stale bilateral value is ignored.
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.liver[1], kidney_2018_bilateral: true })), 1);
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.spleen[2], kidney_2018_bilateral: true })), 2);
  // Kidney 2018: bilateral applies once, multiple never stacks on top.
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.kidney2018[1], ...staleEverything })), 2);
  // Pancreas: only the multiple rule applies (1990 scale), once; a stale bilateral value is ignored.
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.pancreas[1], ...staleEverything })), 2);
  assert.equal(gradeOf(compute({ ...BASE_VECTORS.pancreas[2], kidney_2018_bilateral: true })), 2);
  // Neither stale modifier may influence the 2025 kidney path.
  for (const inputs of [
    BASE_VECTORS.kidney2025[1],
    BASE_VECTORS.kidney2025[2],
    BASE_VECTORS.kidneyDefault[1],
    BASE_VECTORS.kidneyDefault[2],
  ]) {
    const result = compute({ ...inputs, ...staleEverything });
    assert.equal(gradeOf(result), gradeOf(compute({ ...inputs })), JSON.stringify(inputs));
    assert.equal(gradeOf(compute({ ...inputs, kidney_2018_bilateral: true })), gradeOf(compute({ ...inputs })), JSON.stringify(inputs));
    assert.equal(result["Bilateral Injury Adjustment"], undefined);
  }
  // Switching kidney 2018 -> 2025 with bilateral still checked must not advance.
  assert.equal(
    gradeOf(compute({ ...BASE_VECTORS.kidney2018[2], kidney_ois_version: "2025", kidney_laceration: "lt2_5cm", kidney_2018_bilateral: true })),
    2,
  );
});

test("modifiers apply only to an explicit boolean true", () => {
  for (const value of ["true", 1, "on", {}, []]) {
    assert.equal(gradeOf(compute({ ...BASE_VECTORS.liver[1], multiple_injuries: value })), 1, String(value));
    assert.equal(
      gradeOf(compute({ ...BASE_VECTORS.kidney2018[1], kidney_2018_bilateral: value })),
      1,
      String(value),
    );
  }
});

test("modifier checkboxes are shown only on the organ/version that owns them", () => {
  const multiple = field("multiple_injuries");
  const bilateral = field("kidney_2018_bilateral");
  assert.equal(multiple.type, "checkbox");
  assert.equal(bilateral.type, "checkbox");
  const cases = [
    [{}, false, false],
    [{ organ: "liver" }, true, false],
    [{ organ: "spleen" }, true, false],
    [{ organ: "kidney" }, false, false],
    [{ organ: "kidney", kidney_ois_version: "2025" }, false, false],
    [{ organ: "kidney", kidney_ois_version: "2018" }, false, true],
    [{ organ: "pancreas" }, true, false],
    // Version values left over from a kidney session do not expose either box elsewhere.
    [{ organ: "liver", kidney_ois_version: "2018" }, true, false],
    [{ organ: "pancreas", kidney_ois_version: "2018" }, true, false],
  ];
  for (const [vals, showMultiple, showBilateral] of cases) {
    assert.equal(multiple.showIf(vals), showMultiple, `multiple ${JSON.stringify(vals)}`);
    assert.equal(bilateral.showIf(vals), showBilateral, `bilateral ${JSON.stringify(vals)}`);
  }
});

test("modifier and reworded subLabels are version-accurate", () => {
  assert.equal(field("multiple_injuries").label, "Multiple Injuries in Same Organ");
  assert.equal(
    field("multiple_injuries").subLabel,
    "Multiple grade I–II injuries: advance one grade, up to Grade III",
  );
  assert.equal(field("kidney_2018_bilateral").label, "Bilateral Renal Injuries");
  assert.equal(
    field("kidney_2018_bilateral").subLabel,
    "Both kidneys injured: advance one grade, up to Grade III (2018 kidney OIS)",
  );
  assert.equal(
    field("kidney_2018_urinary_extrav").subLabel,
    "Excreted contrast leaking outside the collecting system on delayed (excretory) phase → Grade IV",
  );
  assert.equal(
    field("pancreas_destructive").subLabel,
    "Pancreatic head destruction with nonviable parenchyma (2024 revision) → Grade V",
  );
  // The reworded fields keep their scoring.
  assert.equal(
    gradeOf(compute({ organ: "kidney", kidney_ois_version: "2018", kidney_2018_urinary_extrav: true })),
    4,
  );
  assert.equal(gradeOf(compute({ organ: "pancreas", pancreas_destructive: true })), 5);
});

test("kidney version labels: no version chosen runs and reports the 2025 path", () => {
  const selector = field("kidney_ois_version");
  assert.deepEqual(
    selector.opts.map(({ value, label }) => [value, label]),
    [
      ["2025", "2025 Revision (Keihani et al.)"],
      ["2018", "2018 Revision (Kozar et al.)"],
    ],
  );
  const defaulted = compute({ organ: "kidney", kidney_hematoma: "contusion" });
  const explicit = compute({ organ: "kidney", kidney_ois_version: "2025", kidney_hematoma: "contusion" });
  assert.equal(defaulted["OIS Version"], "2025");
  assert.deepEqual(defaulted, explicit);
  // 2025-only urinary extravasation grading (III) differs from 2018 (IV).
  assert.equal(gradeOf(compute({ organ: "kidney", kidney_urinary_extrav: true })), 3);
  assert.equal(
    gradeOf(compute({ organ: "kidney", kidney_ois_version: "2018", kidney_2018_urinary_extrav: true })),
    4,
  );
});

test("the 2025 kidney reference names the published author list", () => {
  const keihani = AASTTraumaGrading.refs.find((ref) => ref.u === "https://pubmed.ncbi.nlm.nih.gov/39836096/");
  assert.ok(keihani, "Keihani 2025 reference is missing");
  assert.match(keihani.t, /^Keihani S, Tominaga GT, Matta R, et al\. Kidney organ injury scaling: 2025 update\./);
});

test("the AAST website reference keeps its citation text without the dead link", () => {
  const aast = AASTTraumaGrading.refs.filter((ref) => ref.t === "AAST Official Website - Organ Injury Scale");
  assert.equal(aast.length, 1);
  assert.equal(aast[0].u, undefined, "the AAST page no longer serves the scales, so no link is given");
  for (const ref of AASTTraumaGrading.refs) {
    assert.ok(!String(ref.u ?? "").includes("resources-detail/injury-scoring-scale"), ref.t);
  }
});

test("2025 Table 1 grades each kidney by its most severe finding without a count modifier", () => {
  for (const version of ["", "2025"]) {
    for (const [injury, grade] of [
      [{ kidney_hematoma: "subcapsular_lt3_5" }, 1],
      [{ kidney_hematoma: "perinephric_hrd_lt3_5", kidney_laceration: "lt2_5cm" }, 2],
      [{ kidney_laceration: "gte2_5cm_no_cs" }, 3],
      [{ kidney_hematoma: "hrd_gte3_5" }, 3],
      [{ kidney_urinary_extrav: true }, 3],
      [{ kidney_laceration: "upj_disruption", kidney_urinary_extrav: true }, 4],
      [{ kidney_laceration: "shattered", kidney_vascular: "none" }, 4],
      [{ kidney_laceration: "shattered", kidney_vascular: "active_from_kidney" }, 5],
      [{ kidney_infarction: "complete_with_bleed" }, 5],
    ]) {
      const inputs = { organ: "kidney", kidney_ois_version: version, ...injury };
      const result = compute(inputs);
      assert.equal(gradeOf(result), grade, JSON.stringify(inputs));
      assert.match(result["Renal Grading"], /each kidney separately/i);
      assert.deepEqual(compute({ ...inputs, multiple_injuries: true, kidney_2018_bilateral: true }), result);
    }
  }
});

test("renal urinary findings and advice only follow the active revision", () => {
  for (const [path, active, hidden, grade] of [
    ["kidney2018", "kidney_2018_urinary_extrav", "kidney_urinary_extrav", 4],
    ["kidney2025", "kidney_urinary_extrav", "kidney_2018_urinary_extrav", 3],
    ["kidneyDefault", "kidney_urinary_extrav", "kidney_2018_urinary_extrav", 3],
  ]) {
    const inputs = BASE_VECTORS[path][1];
    const clean = compute(inputs);
    assert.equal(clean._severity, "info");
    assert.equal(clean["Kidney-Specific Note"], undefined);
    assert.deepEqual(compute({ ...inputs, [hidden]: true }), clean);
    const activeResult = compute({ ...inputs, [active]: true });
    assert.equal(gradeOf(activeResult), grade);
    assert.match(activeResult["Kidney-Specific Note"], /urolog/i);
    assert.ok(compute({ ...inputs, [active]: "false" }).Error);
  }
  assert.ok(compute({ ...BASE_VECTORS.kidneyDefault[1], kidney_ois_version: "2030" }).Error);
});

test("renal avulsion warning follows the active edition without inventing urinary leakage", () => {
  const cases = [
    [
      {
        organ: "kidney",
        kidney_laceration: "upj_disruption",
      },
      4,
      "2025",
    ],
    [
      {
        organ: "kidney",
        kidney_ois_version: "2025",
        kidney_laceration: "upj_disruption",
      },
      4,
      "2025",
    ],
    [
      {
        organ: "kidney",
        kidney_ois_version: "2018",
        kidney_2018_laceration: "renal_pelvis_upj",
      },
      4,
      "2018",
    ],
  ];
  for (const [inputs, expectedGrade, version] of cases) {
    const result = compute(inputs);
    assert.equal(gradeOf(result), expectedGrade, JSON.stringify(inputs));
    assert.equal(result["OIS Version"], version);
    assert.match(result["Renal Avulsion Warning"], /prompt intervention/i);
    assert.doesNotMatch(result["Key Findings"], /Urinary extravasation present/);
    assert.equal(result["Kidney-Specific Note"], undefined);
    assert.equal(result["Grade-Advance Note"], undefined);
    assert.match(result["CRITICAL NOTE"], /immediate intervention/i);
    assert.equal(result._severity, "danger");
  }

  // A hidden avulsion value from the other edition cannot create a warning or
  // change the active edition's grade.
  for (const inputs of [
    {
      organ: "kidney",
      kidney_ois_version: "2025",
      kidney_laceration: "lt2_5cm",
      kidney_2018_laceration: "renal_pelvis_upj",
    },
    {
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration: "lte1cm",
      kidney_2018_exclusions_confirmed: true,
      kidney_laceration: "upj_disruption",
    },
  ]) {
    const result = compute(inputs);
    assert.equal(gradeOf(result), 2, JSON.stringify(inputs));
    assert.equal(result["Renal Avulsion Warning"], undefined, JSON.stringify(inputs));
  }

  const collectingInjury = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "into_collecting",
  });
  assert.equal(gradeOf(collectingInjury), 3);
  assert.equal(collectingInjury["Renal Avulsion Warning"], undefined);
  assert.match(collectingInjury["Kidney-Specific Note"], /delayed images/);
  assert.match(collectingInjury["Kidney-Specific Note"], /prompt intervention/);
  assert.doesNotMatch(collectingInjury["Key Findings"], /Urinary extravasation present/);

  // Collecting-system injury with the active 2025 leak checkbox remains a
  // Grade III urinary finding, not an UPJ-avulsion warning.
  const collectingLeak = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "into_collecting",
    kidney_urinary_extrav: true,
  });
  assert.equal(gradeOf(collectingLeak), 3);
  assert.equal(collectingLeak["Renal Avulsion Warning"], undefined);
  assert.match(collectingLeak["Kidney-Specific Note"], /Urinary drainage/);
  assert.match(collectingLeak["Key Findings"], /Urinary extravasation present/);
});

test("the 2025 additional UPJ confirmation names its complete or near-complete criterion", () => {
  const upj = field("kidney_upj_disruption");
  assert.match(upj.label, /complete or near-complete UPJ disruption/i);
});

test("bleeding-assessment errors retain the independent avulsion warning", () => {
  for (const inputs of [
    {
      organ: "kidney",
      kidney_ois_version: "2025",
      kidney_laceration: "shattered",
      kidney_upj_disruption: true,
    },
    {
      organ: "kidney",
      kidney_ois_version: "2025",
      kidney_laceration: "shattered",
      kidney_vascular: "active_from_kidney",
      kidney_infarction: "complete_no_bleed",
      kidney_upj_disruption: true,
    },
  ]) {
    const result = compute(inputs);
    assert.deepEqual(Object.keys(result), ["Error"], JSON.stringify(inputs));
    assert.match(result.Error, /bleeding/i);
    assert.match(result.Error, /renal pelvis or proximal ureteral avulsion/i);
    assert.match(result.Error, /prompt intervention/i);
    assert.match(result.Error, /endoscopic or open/i);
    assert.doesNotMatch(result.Error, /AAST Grade/);
  }
});

test("multifragmentation needs a bleeding assessment, and contradictory infarction entries cannot grade", () => {
  for (const inputs of [
    { kidney_laceration: "shattered" },
    { kidney_laceration: "shattered", kidney_vascular: "unknown" },
    { kidney_infarction: "complete_no_bleed", kidney_vascular: "active_from_kidney" },
    { kidney_infarction: "complete_with_bleed", kidney_vascular: "none" },
  ]) {
    const result = compute({ organ: "kidney", ...inputs });
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /bleeding/i);
  }
  const result = compute({ organ: "kidney", kidney_laceration: "shattered", kidney_infarction: "complete_with_bleed" });
  assert.equal(gradeOf(result), 5);
  assert.doesNotMatch(result["Key Findings"], /without active bleeding/);
});

test("2025 bleeding evidence distinguishes contained PSA/AVF from a whole-kidney no-bleed assessment", () => {
  const contained = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_vascular: "psa_avf",
  });
  assert.equal(gradeOf(contained), 3);
  assert.match(contained["Key Findings"], /contained PSA\/AVF without active bleeding at that site/i);

  const multifragmentedContained = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "shattered",
    kidney_vascular: "psa_avf",
  });
  assert.deepEqual(Object.keys(multifragmentedContained), ["Error"]);
  assert.match(multifragmentedContained.Error, /check kidney vascular injury.*active bleeding/i);
  assert.doesNotMatch(multifragmentedContained.Error, /AAST Grade/);

  const multifragmentedNoBleed = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "shattered",
    kidney_vascular: "psa_avf_no_bleed",
  });
  assert.equal(gradeOf(multifragmentedNoBleed), 4);
  assert.match(multifragmentedNoBleed["Key Findings"], /without active bleeding/i);

  const infarctionWithBleeding = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_infarction: "complete_with_bleed",
  });
  assert.equal(gradeOf(infarctionWithBleeding), 5);
  assert.match(infarctionWithBleeding["CRITICAL NOTE"], /urgent|immediate/i);

  for (const kidney_vascular of ["none", "psa_avf_no_bleed"]) {
    const result = compute({
      organ: "kidney",
      kidney_ois_version: "2025",
      kidney_vascular,
      kidney_infarction: "complete_with_bleed",
    });
    assert.deepEqual(Object.keys(result), ["Error"], kidney_vascular);
    assert.match(result.Error, /conflicting bleeding findings/i, kidney_vascular);
  }

  for (const kidney_vascular of ["active_from_kidney", "active_beyond_gerota"]) {
    const result = compute({
      organ: "kidney",
      kidney_ois_version: "2025",
      kidney_vascular,
      kidney_infarction: "complete_no_bleed",
    });
    assert.deepEqual(Object.keys(result), ["Error"], kidney_vascular);
    assert.match(result.Error, /conflicting bleeding findings/i, kidney_vascular);
  }
});

test("renal management follows stability and complications, independent of the grading revision", () => {
  for (const path of ["kidney2018", "kidney2025", "kidneyDefault"]) {
    for (const inputs of Object.values(BASE_VECTORS[path])) {
      const result = compute(inputs);
      assert.match(result["CRITICAL NOTE"], /immediate intervention/i);
      assert.match(result["Follow-up"], /complications/i);
      assert.doesNotMatch(JSON.stringify(result), /2-4 weeks|80-90%|mandatory|OPERATIVE MANAGEMENT regardless/);
    }
  }
});

test("2018 explicit urinary leakage removes inferred no-leak wording", () => {
  for (const kidney_2018_laceration of ["lte1cm", "gt1cm_no_cs"]) {
    const result = compute({
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration,
      kidney_2018_urinary_extrav: true,
    });
    assert.equal(gradeOf(result), 4, kidney_2018_laceration);
    assert.match(result["Key Findings"], /Urinary extravasation present/);
    assert.doesNotMatch(
      result["Key Findings"],
      /without (?:urinary extravasation|collecting system rupture)/,
      kidney_2018_laceration,
    );
  }
});

test("2018 laceration depth requires delayed-image exclusion confirmation", () => {
  for (const [kidney_2018_laceration, expectedGrade] of [
    ["lte1cm", 2],
    ["gt1cm_no_cs", 3],
  ]) {
    const unconfirmed = compute({
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration,
    });
    assert.deepEqual(Object.keys(unconfirmed), ["Error"], kidney_2018_laceration);
    assert.match(unconfirmed.Error, /delayed images/i, kidney_2018_laceration);
    assert.doesNotMatch(unconfirmed.Error, /AAST Grade/, kidney_2018_laceration);

    const confirmed = compute({
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration,
      kidney_2018_exclusions_confirmed: true,
    });
    assert.equal(gradeOf(confirmed), expectedGrade, kidney_2018_laceration);
    assert.match(confirmed["Key Findings"], /delayed images exclude/i, kidney_2018_laceration);
  }
});

test("2018 urinary leakage is always Grade IV or higher and does not suppress independent IV/V findings", () => {
  for (const kidney_2018_laceration of ["lte1cm", "gt1cm_no_cs"]) {
    const result = compute({
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_laceration,
      kidney_2018_urinary_extrav: true,
    });
    assert.equal(gradeOf(result), 4, kidney_2018_laceration);
  }
  for (const [inputs, expectedGrade] of [
    [{ kidney_2018_laceration: "renal_pelvis_upj" }, 4],
    [{ kidney_2018_laceration: "shattered" }, 5],
    [{ kidney_2018_vascular: "main_vessel" }, 5],
  ]) {
    const result = compute({
      organ: "kidney",
      kidney_ois_version: "2018",
      kidney_2018_urinary_extrav: true,
      ...inputs,
    });
    assert.equal(gradeOf(result), expectedGrade, JSON.stringify(inputs));
  }
});

test("2018 exclusion confirmation is the scoped checkbox and all invalidating fields clear it", () => {
  const confirmation = field("kidney_2018_exclusions_confirmed");
  assert.equal(confirmation.type, "checkbox");
  assert.match(confirmation.label, /delayed images/i);
  for (const fieldId of [
    "organ",
    "kidney_ois_version",
    "kidney_2018_laceration",
    "kidney_2018_urinary_extrav",
  ]) {
    assert.deepEqual(field(fieldId).clearOnChange, ["kidney_2018_exclusions_confirmed"], fieldId);
  }
});

test("2025 collecting-system injury distinguishes confirmed leakage", () => {
  const collecting = field("kidney_laceration").opts.find(
    (option) => option.value === "into_collecting",
  );
  assert.equal(
    collecting.label,
    "Laceration extending into collecting system (Grade III)",
  );

  const unconfirmed = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "into_collecting",
  });
  assert.equal(gradeOf(unconfirmed), 3);
  assert.match(unconfirmed["Key Findings"], /Laceration extending into collecting system/);
  assert.doesNotMatch(unconfirmed["Key Findings"], /Urinary extravasation present/);
  assert.match(unconfirmed["Kidney-Specific Note"], /delayed images/);

  const confirmed = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "into_collecting",
    kidney_urinary_extrav: true,
  });
  assert.equal(gradeOf(confirmed), 3);
  assert.match(confirmed["Key Findings"], /Urinary extravasation present/);
});

test("2018 delayed leakage instruction is visible and high-grade bilaterality remains documented", () => {
  assert.match(field("kidney_2018_urinary_extrav").label, /delayed excretory phase/);
  const result = compute({
    organ: "kidney",
    kidney_ois_version: "2018",
    kidney_2018_laceration: "into_collecting",
    kidney_2018_bilateral: true,
    multiple_injuries: true,
  });
  assert.equal(gradeOf(result), 4);
  assert.match(result["Key Findings"], /Bilateral renal injuries/);
  assert.match(result["Key Findings"], /no grade adjustment above Grade III/);
  assert.equal(result["Bilateral Injury Adjustment"], undefined);
  assert.equal(result["Multiple Injury Adjustment"], undefined);
});

test("2025 retains multifragmentation, active bleeding and UPJ warning together", () => {
  const upj = field("kidney_upj_disruption");
  assert.equal(upj.type, "checkbox");
  assert.equal(upj.showIf({ organ: "kidney", kidney_ois_version: "2025" }), true);
  assert.equal(upj.showIf({ organ: "kidney", kidney_ois_version: "2018" }), false);

  const result = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_laceration: "shattered",
    kidney_vascular: "active_from_kidney",
    kidney_upj_disruption: true,
  });
  assert.equal(gradeOf(result), 5);
  assert.match(result["Key Findings"], /Multifragmented kidney with active bleeding/);
  assert.match(result["Key Findings"], /Complete or near-complete UPJ disruption/);
  assert.match(result["Renal Avulsion Warning"], /prompt intervention/);
  assert.doesNotMatch(result["Key Findings"], /Urinary extravasation present/);

  // A hidden 2025 confirmation cannot create an UPJ warning on the 2018 path.
  const stale = compute({
    organ: "kidney",
    kidney_ois_version: "2018",
    kidney_2018_laceration: "lte1cm",
    kidney_2018_exclusions_confirmed: true,
    kidney_upj_disruption: true,
  });
  assert.equal(gradeOf(stale), 2);
  assert.equal(stale["Renal Avulsion Warning"], undefined);
});

test("2025 mixed findings never deny the separately entered laceration or leakage", () => {
  const mixed = compute({
    organ: "kidney",
    kidney_ois_version: "2025",
    kidney_hematoma: "contusion",
    kidney_laceration: "lt2_5cm",
    kidney_urinary_extrav: true,
  });
  assert.equal(gradeOf(mixed), 3);
  assert.match(mixed["Key Findings"], /Parenchymal contusion/);
  assert.match(mixed["Key Findings"], /Laceration <2.5 cm/);
  assert.match(mixed["Key Findings"], /Urinary extravasation present/);
  assert.doesNotMatch(mixed["Key Findings"], /without laceration|no collecting system involvement/);
});
