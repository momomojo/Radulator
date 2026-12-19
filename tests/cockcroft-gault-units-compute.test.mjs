import test from "node:test";
import assert from "node:assert/strict";
import { computeCockcroftGault } from "../src/components/calculators/CockcroftGault.jsx";

const patient = {
  age_years: "72", coefficient: "male",
  formula_weight: "72", weight_unit: "kg", weight_basis: "actual",
  serum_creatinine: "88.4", scr_unit: "umol_l",
};

test("the SI input is reported without losing the decimal used in conversion", () => {
  // NIDDK conversion 88.4 µmol/L = 1 mg/dL. (140 − 72) × 72 / (72 × 1) = 68.
  const result = computeCockcroftGault(patient);
  assert.equal(result["Estimated creatinine clearance (Cockcroft-Gault)"], "68.0 mL/min");
  assert.equal(result["Serum Creatinine Input"], "88.4 µmol/L");
  assert.match(result["Serum Creatinine Used"], /Entered: 88\.4 µmol\/L/);
  assert.match(result["Serum Creatinine Used"], /Working value: 1 mg\/dL/);
  assert.match(result["Serum Creatinine Used"], /88\.4 ÷ 88\.4/);
  assert.match(result["Conversion Note"], /Extra digits preserve the calculation/);
});

test("converted working values stay re-enterable without changing the rounded estimate", () => {
  const pounds = computeCockcroftGault({
    age_years: "60",
    coefficient: "male",
    weight_unit: "lb",
    formula_weight: "100",
    weight_basis: "actual",
    scr_unit: "mg_dl",
    serum_creatinine: "0.84",
  });
  assert.equal(
    pounds["Estimated creatinine clearance (Cockcroft-Gault)"],
    "60.0 mL/min",
  );
  assert.match(pounds["Formula Weight"], /Entered: 100 lb/);
  assert.match(pounds["Formula Weight"], /Working value: 45\.359237 kg/);
  assert.match(pounds["Formula Weight"], /100 × 0\.45359237 kg\/lb/);
  assert.doesNotMatch(pounds["Formula Weight"], /45\.4 kg/);

  const si = computeCockcroftGault({
    age_years: "57",
    coefficient: "male",
    weight_unit: "kg",
    formula_weight: "66",
    weight_basis: "actual",
    scr_unit: "umol_l",
    serum_creatinine: "112",
  });
  assert.equal(
    si["Estimated creatinine clearance (Cockcroft-Gault)"],
    "60.1 mL/min",
  );
  assert.match(si["Serum Creatinine Used"], /Entered: 112 µmol\/L/);
  assert.match(si["Serum Creatinine Used"], /Working value: 1\.2669683257918551 mg\/dL/);
  assert.match(si["Serum Creatinine Used"], /112 ÷ 88\.4/);
  assert.doesNotMatch(si["Serum Creatinine Used"], /1\.2670 mg\/dL/);
});

test("rejects ambiguous separators in each measurement before unit conversion", () => {
  for (const [key, raw] of [["age_years", "72,0"], ["formula_weight", "72,072"], ["serum_creatinine", "88,4"]]) {
    const result = computeCockcroftGault({ ...patient, [key]: raw });
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /Use a period/);
  }
});

test("incomplete, malformed and unsupported measurements or selections cannot produce estimates", () => {
  for (const change of [
    { serum_creatinine: "" }, { serum_creatinine: "0x58" }, { serum_creatinine: [88] },
    { serum_creatinine: "1,2,3" }, { serum_creatinine: "1," },
    { formula_weight: "" }, { formula_weight: "7e1" }, { weight_unit: "lbs" },
    { scr_unit: "" }, { weight_basis: "toString" }, { coefficient: ["male"] },
  ]) {
    const result = computeCockcroftGault({ ...patient, ...change });
    assert.deepEqual(Object.keys(result), ["Error"]);
  }
});

test("the reported age distinguishes estimates on either side of 60 mL/min", () => {
  for (const [age_years, expected] of [["57", "60.1"], ["57.5", "59.7"]]) {
    const result = computeCockcroftGault({
      ...patient,
      age_years,
      formula_weight: "66",
      serum_creatinine: "112",
    });
    assert.equal(result.Age, age_years + " years");
    assert.equal(result["Estimated creatinine clearance (Cockcroft-Gault)"], expected + " mL/min");
  }
});

test("entered measurements retain their recorded decimal places", () => {
  for (const suffix of ["", ".0", ".00"]) {
    const result = computeCockcroftGault({
      ...patient, age_years: "72" + suffix, formula_weight: "72" + suffix,
      scr_unit: "mg_dl", serum_creatinine: "1" + suffix,
    });
    assert.equal(result.Age, "72" + suffix + " years");
    assert.equal(result["Formula Weight"], "72" + suffix + " kg");
    assert.equal(result["Serum Creatinine Input"], "1" + suffix + " mg/dL");
    assert.equal(result["Serum Creatinine Used"], result["Serum Creatinine Input"]);
    assert.equal(result["Estimated creatinine clearance (Cockcroft-Gault)"], "68.0 mL/min");
  }
});

test("converted values can be entered as plain decimals even at notation limits", () => {
  // Synthetic parser probes, not clinical measurements.
  for (const [formula_weight, serum_creatinine] of [
    ["100", "0.00001"], ["0.0000001", "0.00001"],
    ["10000000000000000000000", "100000000000000000000000"],
  ]) {
    const result = computeCockcroftGault({
      ...patient, weight_unit: "lb", formula_weight, serum_creatinine,
    });
    const kg = /Working value: (\d+(?:\.\d+)?) kg/.exec(result["Formula Weight"])?.[1];
    const mg = /Working value: (\d+(?:\.\d+)?) mg\/dL/.exec(result["Serum Creatinine Used"])?.[1];
    assert.equal(Number(kg), Number(formula_weight) * 0.45359237);
    assert.equal(Number(mg), Number(serum_creatinine) / 88.4);
    const reentered = computeCockcroftGault({
      ...patient, formula_weight: kg, scr_unit: "mg_dl", serum_creatinine: mg,
    });
    const key = "Estimated creatinine clearance (Cockcroft-Gault)";
    assert.equal(reentered[key], result[key]);
  }
});
