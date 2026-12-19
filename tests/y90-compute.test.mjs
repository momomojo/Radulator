import assert from "node:assert/strict";
import test from "node:test";

import { Y90RadiationSegmentectomy } from "../src/components/calculators/Y90RadiationSegmentectomy.jsx";

const base = {
  treatment_intent: "lobectomy",
  dosimetry_model: "mird",
  segment_volume: "1000",
  tumor_volume: "",
  target_dose: "100",
  lung_shunt: "10",
  tn_ratio: "",
  vial_residual: "0",
  microsphere_type: "glass",
  patient_weight: "",
  patient_height: "",
};

function compute(overrides = {}) {
  return Y90RadiationSegmentectomy.compute({ ...base, ...overrides });
}

function text(result) {
  return Object.entries(result)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
}

test("uniform dosimetry uses the shunt denominator and injected activity for lung dose", () => {
  const noShunt = compute({ lung_shunt: "0" });
  const tenPercent = compute();
  const residual = compute({ vial_residual: "10" });

  assert.equal(noShunt["Activity at Treatment Time"], "2.07 GBq (56.0 mCi)");
  assert.equal(noShunt["Estimated Lung Dose"], "0.0 Gy");
  assert.equal(tenPercent["Activity at Treatment Time"], "2.30 GBq (62.3 mCi)");
  assert.equal(tenPercent["Expected Injected Activity"], "2.30 GBq (62.3 mCi)");
  assert.match(tenPercent["Activity Definitions"], /includes expected residual compensation/);
  assert.match(tenPercent["Activity Definitions"], /activity entering the patient/);
  assert.equal(tenPercent["Estimated Lung Dose"], "11.4 Gy");
  assert.equal(residual["Activity at Treatment Time"], "2.56 GBq (69.2 mCi)");
  assert.equal(residual["Expected Injected Activity"], "2.30 GBq (62.3 mCi)");
  assert.equal(residual["Estimated Lung Dose"], "11.4 Gy");
});

test("retains the inherited 1% residual default while rejecting explicit blank residual", () => {
  const omittedInputs = { ...base };
  delete omittedInputs.vial_residual;
  const omitted = Y90RadiationSegmentectomy.compute(omittedInputs);
  const explicitUndefined = compute({ vial_residual: undefined });
  const blank = compute({ vial_residual: "" });
  const nullResidual = compute({ vial_residual: null });

  assert.equal(omitted["Activity at Treatment Time"], "2.33 GBq (62.9 mCi)");
  assert.equal(omitted["Expected Injected Activity"], "2.30 GBq (62.3 mCi)");
  assert.equal(omitted["Expected Residual"], "1.0%");
  assert.deepEqual(explicitUndefined, omitted);
  assert.ok(blank.Error);
  assert.ok(nullResidual.Error);
});

test("partition dosimetry mass-weights tumor and normal energy", () => {
  const partition = compute({
    dosimetry_model: "partition",
    tumor_volume: "200",
    target_dose: "300",
    tn_ratio: "3",
  });
  const residual = compute({
    dosimetry_model: "partition",
    tumor_volume: "200",
    target_dose: "300",
    tn_ratio: "3",
    vial_residual: "10",
  });
  const ratioOne = compute({
    dosimetry_model: "partition",
    tumor_volume: "200",
    target_dose: "300",
    tn_ratio: "1",
  });

  assert.equal(partition["Activity at Treatment Time"], "3.23 GBq (87.2 mCi)");
  assert.equal(partition["Expected Injected Activity"], "3.23 GBq (87.2 mCi)");
  assert.equal(partition["Normal Tissue Dose"], "100.0 Gy");
  assert.equal(partition["Mean Segment Dose"], "140.0 Gy");
  assert.equal(partition["Estimated Lung Dose"], "16.0 Gy");
  assert.equal(residual["Activity at Treatment Time"], "3.58 GBq (96.9 mCi)");
  assert.equal(residual["Expected Injected Activity"], "3.23 GBq (87.2 mCi)");
  assert.equal(residual["Estimated Lung Dose"], "16.0 Gy");
  assert.equal(ratioOne["Activity at Treatment Time"], "6.91 GBq (186.8 mCi)");
  assert.equal(ratioOne["Normal Tissue Dose"], "300.0 Gy");
  assert.equal(ratioOne["Mean Segment Dose"], "300.0 Gy");
  assert.equal(ratioOne["Estimated Lung Dose"], "34.3 Gy");
});

test("activity increases with shunt and T/N=1 is partition-fraction invariant", () => {
  const a0 = compute({ lung_shunt: "0" })["Expected Injected Activity"];
  const a10 = compute({ lung_shunt: "10" })["Expected Injected Activity"];
  const a20 = compute({ lung_shunt: "20" })["Expected Injected Activity"];
  assert.ok(Number.parseFloat(a0) < Number.parseFloat(a10));
  assert.ok(Number.parseFloat(a10) < Number.parseFloat(a20));

  const pSmall = compute({ dosimetry_model: "partition", tumor_volume: "100", target_dose: "300", tn_ratio: "1" });
  const pLarge = compute({ dosimetry_model: "partition", tumor_volume: "900", target_dose: "300", tn_ratio: "1" });
  assert.equal(pSmall["Expected Injected Activity"], pLarge["Expected Injected Activity"]);
});

test("uniform mode ignores partition-only values and fields are exact supported enums", () => {
  const ordinary = compute();
  const noisy = compute({ tumor_volume: "not-a-number", tn_ratio: "not-a-number" });
  assert.equal(noisy["Expected Injected Activity"], ordinary["Expected Injected Activity"]);
  assert.ok(Object.hasOwn(ordinary, "Treatment Suitability"));

  for (const field of ["treatment_intent", "dosimetry_model", "microsphere_type"]) {
    const invalid = compute({ [field]: "unknown" });
    assert.match(invalid.Error, /select|supported|invalid/i, `${field} should reject unknown enum`);
  }
});

test("single-measurement fields reject transfer drafts without changing hidden partition behavior", () => {
  const decimalFields = Y90RadiationSegmentectomy.fields.filter(
    (field) => field.type === "text" && field.inputMode === "decimal",
  );
  assert.equal(decimalFields.length, 8);
  assert.ok(decimalFields.every((field) => field.singleMeasurement === true));

  for (const raw of ["1 7", "10\r\n", "1\n7", "1\r7", "1\t7", "1\u20287", "1\u20297", "1\u00857", "↵"]) {
    assert.ok(compute({ segment_volume: raw }).Error, JSON.stringify(raw));
  }

  assert.equal(
    Y90RadiationSegmentectomy.canRun({ ...base, segment_volume: "↵" }),
    false,
  );
  assert.equal(
    Y90RadiationSegmentectomy.canRun({ ...base, tumor_volume: "↵", tn_ratio: "↵" }),
    true,
    "hidden partition drafts remain irrelevant in uniform mode",
  );
  assert.equal(
    Y90RadiationSegmentectomy.canRun({ ...base, dosimetry_model: "partition", tumor_volume: "↵" }),
    false,
  );
});

test("optional BSA values reject malformed unpaired entries but retain valid unpaired behavior", () => {
  for (const [field, other] of [["patient_weight", "patient_height"], ["patient_height", "patient_weight"]]) {
    const malformed = compute({ [field]: "1,7", [other]: "" });
    assert.match(malformed.Error, /weight and height must be finite numbers/i);

    const validUnpaired = compute({ [field]: field === "patient_weight" ? "70" : "175", [other]: "" });
    assert.equal(validUnpaired.Error, undefined);
    assert.equal(validUnpaired["Body Surface Area"], undefined);
  }

  for (const [field, other, values, message] of [
    ["patient_weight", "patient_height", ["0", "501"], /Patient weight must be between/],
    ["patient_height", "patient_weight", ["0", "301"], /Patient height must be between/],
  ]) {
    for (const value of values) {
      assert.match(compute({ [field]: value, [other]: "" }).Error, message);
    }
  }

  const recovered = compute({ patient_weight: "70", patient_height: "175" });
  assert.equal(recovered["Body Surface Area"], "1.84 m²");
  assert.equal(Y90RadiationSegmentectomy.canRun({ ...base, patient_weight: "1,7" }), false);
  assert.equal(Y90RadiationSegmentectomy.canRun({ ...base, patient_weight: "70" }), true);
});

test("numeric inputs reject malformed values instead of parseFloat prefixes", () => {
  for (const [field, value] of [
    ["segment_volume", "100mL"],
    ["target_dose", "100Gy"],
    ["lung_shunt", "10%"],
    ["vial_residual", "1%"],
    ["segment_volume", []],
    ["target_dose", true],
    ["lung_shunt", null],
    ["vial_residual", Infinity],
  ]) {
    const result = compute({ [field]: value });
    assert.ok(result.Error, `${field}=${String(value)} should fail`);
  }
});

test("ambiguous and unfinished numbers cannot produce an activity plan", () => {
  const partition = {
    dosimetry_model: "partition",
    tumor_volume: "200",
    tn_ratio: "3",
    patient_weight: "70",
    patient_height: "175",
  };
  assert.equal(compute(partition).Error, undefined);
  for (const id of [
    "segment_volume", "tumor_volume", "target_dose", "lung_shunt",
    "tn_ratio", "vial_residual", "patient_weight", "patient_height",
  ]) {
    for (const raw of ["1,7", "1.", "1e", "1 7"]) {
      assert.deepEqual(Object.keys(compute({ ...partition, [id]: raw })), ["Error"], id);
    }
  }
  assert.equal(compute({ target_dose: "1e2" })["Entered Target Dose"], "1e2 Gy");
});

test("partition numeric validation rejects hostile objects and symbols before conversion", () => {
  for (const value of [
    Symbol("invalid tumor volume"),
    { valueOf() { throw new Error("coercion must not run"); } },
  ]) {
    assert.doesNotThrow(() => {
      const result = compute({ dosimetry_model: "partition", tumor_volume: value, tn_ratio: "3" });
      assert.ok(result.Error);
    });
  }
  assert.doesNotThrow(() => {
    const result = compute({ dosimetry_model: "partition", tumor_volume: "200", tn_ratio: Symbol("invalid T/N") });
    assert.ok(result.Error);
  });
});

test("lung reference check uses unrounded dose and does not claim treatment clearance", () => {
  const below = compute({ segment_volume: "1000", target_dose: "116.5", lung_shunt: "20" });
  const above = compute({ segment_volume: "1000", target_dose: "116.51", lung_shunt: "20" });
  // 116.5 × 1.03 × 0.2 / 0.8 = 29.99875 Gy, versus 30.001325 Gy.
  assert.equal(below["Estimated Lung Dose"], "29.999 Gy");
  assert.equal(above["Estimated Lung Dose"], "30.001 Gy");
  assert.match(below["Single-Treatment Lung Dose Check"], /At or below 30 Gy reference/);
  assert.match(above["Single-Treatment Lung Dose Check"], /Above 30 Gy reference/);
  assert.equal(above["Treatment Suitability"], "Not assessed");
  const allText = `${Y90RadiationSegmentectomy.info.text}\n${text(above)}`;
  for (const forbidden of [
    "CONTRAINDICATION",
    "Safety Status",
    "recommended 190",
    "≥190",
    "80 Gy",
    "normal limits (<10 Gy)",
    "acceptable but monitor",
    "vial size",
    "Activity to Order",
    "decay correction",
  ]) {
    assert.equal(allText.toLowerCase().includes(forbidden.toLowerCase()), false, `stale claim: ${forbidden}`);
  }
});

test("scope and formula output are explicit and copy/print-safe strings", () => {
  const result = compute();
  const allText = text(result);
  const scope = "Educational compartment dosimetry for clinician-selected targets. Assumes 1.0 kg lung mass and 1.03 g/mL liver density. Does not assess cumulative lung dose, hepatic reserve, extrahepatic deposition, product-specific eligibility, or treatment suitability. No calibration-to-treatment decay or vial-order calculation.";
  assert.match(allText, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(result.Formula, /49\.67/);
  assert.match(result.Notes, /49\.67/);
  assert.equal(Object.keys(result).some((key) => /vial|prescribed|order/i.test(key)), false);
});

test("exact 30 Gy in partition is distinct from either side despite binary rounding", () => {
  // (136 + 1504/11) mL × 0.00103 kg/mL × 500 Gy × 17.6/82.4 = 30 J in 1 kg.
  const inputs = {
    dosimetry_model: "partition", segment_volume: "1640", tumor_volume: "136",
    tn_ratio: "11", target_dose: "500", lung_shunt: "17.6",
  };
  for (const [target_dose, display, above] of [
    ["499.999999999999999", "<30 Gy", false],
    ["500", "30.0 Gy", false],
    ["5e2", "30.0 Gy", false],
    ["500.000000000000001", ">30 Gy", true],
  ]) {
    const report = compute({ ...inputs, target_dose });
    assert.equal(report["Estimated Lung Dose"], display);
    assert.equal(report["Single-Treatment Lung Dose Check"].startsWith("Above"), above);
  }
});

test("small positive activity, energy and lung dose never print as zero", () => {
  const inputs = {
    dosimetry_model: "partition", segment_volume: "20", tumor_volume: "1",
    tn_ratio: "20", target_dose: "100", lung_shunt: "0",
  };
  const small = compute(inputs);
  // 100 × 0.00103 × (1 + 19/20) / 49.67 GBq, divided by 0.037 for mCi.
  assert.equal(small["Activity at Treatment Time"], "0.00404 GBq (0.109 mCi)");
  assert.equal(small["Expected Injected Activity"], small["Activity at Treatment Time"]);
  assert.equal(small["Estimated Lung Dose"], "0.0 Gy");
  const tiny = compute({ ...inputs, segment_volume: "10", tumor_volume: "0.1", tn_ratio: "50", lung_shunt: "1" });
  for (const key of ["Required Energy", "Estimated Lung Dose", "Tumor Volume", "Expected Injected Activity"]) {
    assert.ok(Number.parseFloat(tiny[key]) > 0, key);
  }
});

test("keeps three significant digits for sub-GBq activity on both report lines", () => {
  const inputs = {
    dosimetry_model: "partition", segment_volume: "20", tumor_volume: "1",
    tn_ratio: "20", lung_shunt: "0", vial_residual: "0",
  };
  const expected = new Map([
    ["247", "0.00999 GBq (0.270 mCi)"],
    ["248", "0.0100 GBq (0.271 mCi)"],
    ["370", "0.0150 GBq (0.404 mCi)"],
    ["371", "0.0150 GBq (0.405 mCi)"],
  ]);
  for (const [target_dose, activity] of expected) {
    const result = compute({ ...inputs, target_dose });
    assert.equal(result["Activity at Treatment Time"], activity, `${target_dose} Gy treatment-time activity`);
    assert.equal(result["Expected Injected Activity"], activity, `${target_dose} Gy injected activity`);
  }
});

// SIR-Spheres US IFU SSL-US-18 §3.1. Shunting is a separate criterion.
test("a low estimated lung dose cannot mask the entered shunt fraction", () => {
  for (const [input, expected] of [
    ["19.96", "19.96%"], ["20", "20.0%"], ["20.04", "20.04%"],
    ["20.0000000000000001", "20.0000000000000001%"],
  ]) {
    const resin = compute({ microsphere_type: "resin", lung_shunt: input, vial_residual: "0.05" });
    assert.equal(resin["Lung Shunt Fraction"], expected);
    assert.equal(resin["Expected Residual"], "0.05%");
    assert.match(resin["Resin Shunt Reference"], /SIR-Spheres.*>20%/);
    assert.match(resin["Single-Treatment Lung Dose Check"], /At or below 30 Gy/);
    assert.equal(resin["Treatment Suitability"], "Not assessed");
    const glass = compute({ lung_shunt: input });
    assert.equal(glass["Lung Shunt Fraction"], expected);
    assert.equal(glass["Resin Shunt Reference"], undefined);
  }
});

test("nonzero percentages never silently become zero or round into range", () => {
  for (const input of ["-1e-325", "1e-325", "1e-323", "50.0000000000000001"]) {
    assert.ok(compute({ lung_shunt: input }).Error);
  }
  assert.ok(compute({ vial_residual: "20.0000000000000001" }).Error);
  assert.equal(compute({ lung_shunt: "0.00" })["Estimated Lung Dose"], "0.0 Gy");
});

test("a copied target, volume and partition ratio reproduce the lung check", () => {
  for (const input of [
    { target_dose: "116.51", lung_shunt: "20", segment_volume: "1000" },
    { target_dose: "120", lung_shunt: "20", segment_volume: "1000.25",
      dosimetry_model: "partition", tumor_volume: "200.14", tn_ratio: "1.04" },
  ]) {
    const first = compute(input);
    const reentered = {
      ...input,
      target_dose: first["Entered Target Dose"].split(" ")[0],
      segment_volume: first["Target Volume"].split(" ")[0],
    };
    if (input.tn_ratio) {
      reentered.tumor_volume = first["Tumor Volume"].split(" ")[0];
      reentered.tn_ratio = first["Tumor-to-Normal Ratio"];
    }
    assert.deepEqual(reentered, input);
    assert.deepEqual(compute(reentered), first);
  }
});

test("small positive lung doses retain precision on both sides of 0.05 Gy", () => {
  const tiny = { dosimetry_model: "partition", segment_volume: "20",
    tumor_volume: "1", tn_ratio: "20", target_dose: "100" };
  for (const lung_shunt of ["19.93", "19.94"]) {
    const dose = Number.parseFloat(compute({ ...tiny, lung_shunt })["Estimated Lung Dose"]);
    assert.ok(Math.abs(dose - 0.05) < 0.0001);
  }
});

test("resin shunt and single-treatment lung references flag separate concerns", () => {
  const resin = { microsphere_type: "resin" };
  const over = compute({ ...resin, lung_shunt: "20.0000000000000001" });
  assert.equal(over._severity, "warning");
  assert.match(over["Resin Shunt Reference"], /exceeds 20%/);
  assert.match(over["Resin Model Limitation"], /1\.06 g\/mL/);
  assert.equal(compute({ ...resin, lung_shunt: "20" })._severity, "neutral");
  assert.equal(compute({ lung_shunt: "20", target_dose: "116.51" })._severity, "warning");
});

test("small and long measurements do not silently lose the significant digit", () => {
  const small = { dosimetry_model: "partition", segment_volume: "20",
    tumor_volume: "1", tn_ratio: "20", target_dose: "100" };
  assert.match(compute({ ...small, lung_shunt: "5e-322" }).Error, /too small/);
  const precise = "20." + "0".repeat(86) + "1";
  assert.equal(compute({ lung_shunt: precise })["Lung Shunt Fraction"], precise + "%");
  assert.equal(compute({ tumor_volume: "0".repeat(87) }).Error, undefined);
});

test("a half-tenth tie rounds consistently and preserves the original side", () => {
  // 100 Gy × 1.03 kg × 20 / 80 = 25.75 Gy.
  for (const [lung_shunt, expected] of [
    ["19.9999999999999999", "25.7 Gy"],
    ["20", "25.8 Gy"],
    ["20.0000000000000001", "25.8 Gy"],
    ["0e9999999", "0.0 Gy"],
  ]) {
    assert.equal(compute({ lung_shunt })["Estimated Lung Dose"], expected);
  }
});

test("normal volume retains the decimal difference between the entered compartments", () => {
  const input = { dosimetry_model: "partition", segment_volume: "100", tn_ratio: "2" };
  for (const [tumor_volume, expected] of [
    ["98.51", "1.49 mL (1.5 g)"],
    ["98.50", "1.5 mL (1.5 g)"],
    ["9.999e1", "0.01 mL (0.0103 g)"],
    ["1e1", "90 mL (92.7 g)"],
  ]) {
    assert.equal(compute({ ...input, tumor_volume })["Normal Volume"], expected);
  }
});

test("software bounds use the same exact decimal inputs as the lung report", () => {
  const partition = {
    dosimetry_model: "partition", segment_volume: "1025", tumor_volume: "85",
    tn_ratio: "11", target_dose: "800", lung_shunt: "17.6",
  };
  const exact = compute(partition);
  assert.equal(exact["Estimated Lung Dose"], "30.0 Gy");
  assert.match(exact["Single-Treatment Lung Dose Check"], /^At or below/);
  for (const [field, endpoint, outside, message] of [
    ["target_dose", "800", "800.0000000000000001", /Target dose/],
    ["target_dose", "8e1", "7.99999999999999999e1", /Target dose/],
    ["segment_volume", "10", "9.9999999999999999", /Target segment volume/],
    ["segment_volume", "2000", "2000.000000000000001", /Target segment volume/],
    ["tn_ratio", "1", "0.99999999999999999", /Tumor-to-normal ratio/],
    ["tn_ratio", "50", "50.0000000000000001", /Tumor-to-normal ratio/],
    ["lung_shunt", "50", "50.0000000000000001", /Lung shunt/],
    ["vial_residual", "20", "20.0000000000000001", /Vial residual/],
    ["patient_weight", "500", "500.0000000000000001", /Patient weight/],
    ["patient_height", "300", "300.0000000000000001", /Patient height/],
  ]) {
    const input = { ...partition, tumor_volume: "5" };
    assert.ok(compute({ ...input, [field]: endpoint })["Estimated Lung Dose"], field);
    const rejected = compute({ ...input, [field]: outside });
    assert.deepEqual(Object.keys(rejected), ["Error"], field);
    assert.match(rejected.Error, message);
  }
  assert.match(compute({ ...partition, target_dose: "800.0000000000000001" }).Error, /Target dose/);
  const tumor = (tumor_volume) => compute({ ...partition, tumor_volume });
  assert.ok(tumor("1024.9999999999999999")["Estimated Lung Dose"]);
  assert.match(tumor("1025").Error, /Normal tissue mass/);
  assert.match(tumor("1025.0000000000000001").Error, /Tumor volume/);
});
