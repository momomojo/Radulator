import assert from "node:assert/strict";
import test from "node:test";

import { ContrastDosing } from "../src/components/calculators/ContrastDosing.jsx";

function compute(overrides = {}) {
  return ContrastDosing.compute({
    weight_unit: "kg",
    weight: "110",
    height_unit: "cm",
    height: "200",
    sex: "male",
    egfr: "60",
    renal_status: "stable",
    contrast_agent: "300",
    study_type: "hepatic",
    iv_access: "18g_arm",
    ...overrides,
  });
}

test("CAPPED-TBW reports iodine from final volume and preserves the uncapped target", () => {
  const result = compute();

  assert.equal(result["Planned Contrast Volume"], "150 mL");
  assert.equal(
    result["Total Iodine Dose"],
    "45,000 mg I (409 mg I/kg Total Body Weight)",
  );
  assert.equal(
    result["Uncapped Iodine Target"],
    "60,500 mg I (550 mg I/kg Total Body Weight; before 150 mL cap)",
  );
  assert.match(result.WARNINGS, /cap reduces planned iodine below target/i);
  assert.match(result.WARNINGS, /confirm diagnostic adequacy against the local protocol/i);
  assert.match(result.WARNINGS, /planning value, not proof of an administered dose/i);
});

test("UNCAPPED-TBW keeps the existing total-dose presentation without an uncapped duplicate", () => {
  const result = compute({
    weight: "70",
    height: "175",
    study_type: "routine",
  });

  assert.equal(result["Planned Contrast Volume"], "93 mL");
  assert.equal(result["Total Iodine Dose"], "28,000 mg I (400 mg I/kg Total Body Weight)");
  assert.equal(result["Uncapped Iodine Target"], undefined);
  assert.equal(result.WARNINGS, undefined);
});

test("UNCAPPED-TBW preserves the existing half-mg rounding boundary", () => {
  const result = compute({
    weight: "50.02125",
    height: "175",
    study_type: "routine",
  });

  assert.equal(result["Planned Contrast Volume"], "67 mL");
  assert.equal(result["Total Iodine Dose"], "20,009 mg I (400 mg I/kg Total Body Weight)");
  assert.equal(result["Uncapped Iodine Target"], undefined);
});

test("CAP-EXACT does not treat a volume exactly at the cap as capped", () => {
  const result = compute({
    weight: "112.5",
    study_type: "routine",
  });

  assert.equal(result["Planned Contrast Volume"], "150 mL");
  assert.equal(result["Total Iodine Dose"], "45,000 mg I (400 mg I/kg Total Body Weight)");
  assert.equal(result["Uncapped Iodine Target"], undefined);
});

test("CAP-NEIGHBORS reports final-volume iodine only above the cap boundary", () => {
  const below = compute({ weight: "112.49", study_type: "routine" });
  const above = compute({ weight: "112.51", study_type: "routine" });

  assert.equal(below["Planned Contrast Volume"], "150 mL");
  assert.equal(below["Total Iodine Dose"], "44,996 mg I (400 mg I/kg Total Body Weight)");
  assert.equal(below["Uncapped Iodine Target"], undefined);
  assert.equal(above["Planned Contrast Volume"], "150 mL");
  assert.equal(above["Total Iodine Dose"], "45,000 mg I (400 mg I/kg Total Body Weight)");
  assert.equal(
    above["Uncapped Iodine Target"],
    "45,004 mg I (400 mg I/kg Total Body Weight; before 150 mL cap)",
  );
});

test("CAPPED-LBW reports capped iodine while preserving the existing LBW basis", () => {
  const result = compute({
    weight: "120",
    height: "190",
    study_type: "hepatic",
  });

  assert.equal(result["Planned Contrast Volume"], "150 mL");
  assert.equal(result["Total Iodine Dose"], "45,000 mg I (560 mg I/kg LBW (BMI ≥30))");
  assert.equal(
    result["Uncapped Iodine Target"],
    "50,633 mg I (630 mg I/kg LBW (BMI ≥30); before 150 mL cap)",
  );
});

test("dose planning remains useful while all flow-dependent outputs are withheld by default", () => {
  const result = compute({ weight: "70", height: "175", study_type: "cta", contrast_agent: "370", iv_access: "20g_arm" });

  assert.equal(result["Planned Contrast Volume"], "66 mL");
  assert.equal(result["Study Type"], "CT Angiography (350 mg I/kg)");
  assert.match(result["Injection Rate"], /Withheld.*exact local protocol rate.*entire system/i);
  for (const key of ["Iodine Delivery Rate (IDR)", "Injection Duration", "Saline Flush"]) {
    assert.equal(result[key], undefined);
  }
  assert.equal(result._severity, "warning");
});

test("missing units, invalid choices and malformed measurements never produce a plan", () => {
  for (const invalid of [
    { weight_unit: undefined }, { height_unit: "" }, { weight_unit: "lb" },
    { height_unit: "ft" }, { sex: "other" }, { study_type: "unknown" },
    { contrast_agent: "350junk" }, { contrast_agent: "0" }, { iv_access: "other" },
    { weight: "70kg" }, { height: "175abc" }, { weight: Infinity },
    { weight: "0" }, { height: -1 }, { height: "1e-300" }, { weight: [70] },
    { egfr: "-1" }, { egfr: "40x" }, { egfr: Infinity }, { renal_status: "other" },
    { planned_injection_rate: "4x" }, { planned_injection_rate: "Infinity" },
    { planned_injection_rate: "0" }, { planned_injection_rate: "0.00000000000000001" },
    { planned_injection_rate: "5.0000000001" }, { planned_injection_rate: "6" },
  ]) {
    assert.deepEqual(Object.keys(compute(invalid)), ["Error"], JSON.stringify(invalid));
  }
});

const coronary = { study_type: "coronary", contrast_agent: "350", iv_access: "20g_arm" };

test("the lb and inch conversion agrees with the SI equivalent", () => {
  // NIST Handbook 130 Appendix C. 165 lb = 74.84274105 kg and 68 in = 172.72 cm.
  const imperial = compute({ ...coronary, weight_unit: "lbs", weight: "165", height_unit: "in", height: "68" });
  const metric = compute({ ...coronary, weight: "74.84274105", height: "172.72" });
  assert.deepEqual(imperial, metric);
  assert.equal(imperial["Planned Contrast Volume"], "64 mL");
  assert.match(imperial["Total Iodine Dose"], /22,453 mg I/);
});

test("the existing BMI 30 preset uses the unrounded value, including exact ties", () => {
  // 76.8 / (1.6 × 1.6) = 30 exactly. Estimated male LBW = 54.7776 kg.
  const at = compute({ ...coronary, weight: "76.8", height: "160" });
  assert.equal(at["Planned Contrast Volume"], "99 mL");
  assert.match(at["Total Iodine Dose"], /630 mg I\/kg LBW/);
  const below = compute({ ...coronary, weight: "76.799", height: "160" });
  assert.equal(below["Planned Contrast Volume"], "66 mL");
  assert.match(below["Body Composition"], /below 30/i);
  assert.equal(below["LBW Dosing Applied"], undefined);
});

test("coronary LBW estimate above the TBW comparator makes no reduction claim", () => {
  // 62.82 kg × 630 / 350 = 113.076 mL vs 90 kg × 300 / 350 = 77.143 mL.
  const result = compute({ ...coronary, weight: "90", height: "170" });
  assert.equal(result["Planned Contrast Volume"], "113 mL");
  assert.match(result["LBW Dosing Applied"], /preset/i);
  assert.doesNotMatch(JSON.stringify(result), /volume reduced|volume saved/i);
});

test("limited access does not prompt an increase in flow or invent a device rating", () => {
  const hand = compute({ ...coronary, weight: "70", height: "175", contrast_agent: "300", iv_access: "22g_hand", planned_injection_rate: "1.25", injection_system_confirmed: true });
  assert.match(hand["Injection Rate"], /1\.25 mL\/s/);
  assert.match(hand["Iodine Delivery Rate (IDR)"], /0\.375 g I\/s/);
  assert.doesNotMatch(JSON.stringify(hand), /higher concentration|increase flow|optimal for CTA/i);
  assert.equal(compute({ renal_status: "aki", study_type: "routine", weight: "70" })._severity, "warning");
  for (const iv_access of ["central", "power_port"]) {
    const device = compute({ ...coronary, iv_access, renal_status: "aki" });
    assert.match(device["Injection Rate"], /manufacturer/i);
    assert.doesNotMatch(device["Injection Rate"], /mL\/s/);
    for (const label of ["Iodine Delivery Rate (IDR)", "Injection Duration", "Saline Flush"]) {
      assert.equal(device[label], undefined);
    }
    assert.match(device["Renal Safety Context"], /AKI takes priority/);
    assert.equal(device._severity, "warning");
  }
});

// ACR Manual on Contrast Media 2026, Injection of Contrast Media, PDF p. 16.
// The 1–1.5 mL/s preset is a local example. ACR advises lower flow when feasible.
test("hand and wrist site constrain every gauge and dependent flow estimate", () => {
  const cta = { weight: "70", height: "175", study_type: "cta", contrast_agent: "370", egfr: "80" };
  const arm = compute({ ...cta, iv_access: "20g_arm", planned_injection_rate: "4", injection_system_confirmed: true });
  assert.match(arm["IV Access"], /20G.*antecubital or large forearm vein/i);
  assert.equal(arm["Injection Rate"], "4 mL/s");
  assert.match(arm["Iodine Delivery Rate (IDR)"], /1\.48 g I\/s/);
  for (const gauge of ["18g", "20g", "22g"]) {
    const hand = compute({ ...cta, iv_access: gauge + "_hand", planned_injection_rate: "1.25", injection_system_confirmed: true });
    assert.equal(hand["Planned Contrast Volume"], "66 mL");
    assert.equal(hand["Total Iodine Dose"], arm["Total Iodine Dose"]);
    assert.match(hand["IV Access"], new RegExp(gauge + ".*hand or wrist", "i"));
    assert.equal(hand["Injection Rate"], "1.25 mL/s");
    assert.match(hand["Iodine Delivery Rate (IDR)"], /0\.4625 g I\/s.*Below the CTA/);
    assert.match(hand["Injection Duration"], /^~52\.97/);
    assert.match(hand["Saline Flush"], /1\.25 mL\/s/);
    assert.match(hand.WARNINGS, /Hand\/wrist IV.*when feasible/);
    assert.doesNotMatch(JSON.stringify(hand), /increase flow|\b[3-6]-[4-6] mL\/s|(?:^| )[3-6] mL\/s/i);
    assert.equal(hand._severity, "warning");
  }
});

test("exact local rates require whole-system confirmation and are cleared by plan changes", () => {
  const rateField = ContrastDosing.fields.find((field) => field.id === "planned_injection_rate");
  const confirmationField = ContrastDosing.fields.find((field) => field.id === "injection_system_confirmed");
  const studyField = ContrastDosing.fields.find((field) => field.id === "study_type");
  const accessField = ContrastDosing.fields.find((field) => field.id === "iv_access");
  const agentField = ContrastDosing.fields.find((field) => field.id === "contrast_agent");
  const base = { iv_access: "20g_arm", planned_injection_rate: "4" };

  assert.equal(rateField.showIf({ iv_access: "20g_arm" }), true);
  assert.equal(rateField.showIf({ iv_access: "central" }), false);
  assert.equal(confirmationField.showIf(base), true);
  assert.match(compute({ ...base })["Injection Rate"], /Withheld/);
  assert.deepEqual(rateField.clearOnChange(base, "4.5"), ["injection_system_confirmed"]);
  for (const field of [studyField, accessField, agentField]) {
    assert.deepEqual(field.clearOnChange(base, field.id), ["planned_injection_rate", "injection_system_confirmed"]);
  }

  const exact = compute({ ...base, injection_system_confirmed: true });
  assert.equal(exact["Injection Rate"], "4 mL/s");
  assert.equal(exact["Study Type"], "Hepatic/Solid Organ CT (550 mg I/kg)");
});

test("rate validation rejects over-ceiling and computationally tiny values without rounding a near ceiling rate", () => {
  assert.deepEqual(Object.keys(compute({ planned_injection_rate: "5.0000000001" })), ["Error"]);
  assert.deepEqual(Object.keys(compute({ planned_injection_rate: "0.00000000000000001" })), ["Error"]);
  const near = compute({ planned_injection_rate: "4.9999999999", injection_system_confirmed: true });
  assert.equal(near["Injection Rate"], "4.9999999999 mL/s");
  assert.doesNotMatch(near["Injection Rate"], /5 mL\/s$/);
});

test("a gauge alone cannot select an arm rate and an uncertain site withholds dependent estimates", () => {
  for (const iv_access of ["18g", "20g", "22g"]) {
    assert.deepEqual(Object.keys(compute({ iv_access })), ["Error"]);
  }
  const other = compute({ iv_access: "other_peripheral", renal_status: "aki" });
  assert.match(other["Injection Rate"], /Withheld.*site.*gauge/i);
  for (const key of ["Iodine Delivery Rate (IDR)", "Injection Duration", "Saline Flush"]) {
    assert.equal(other[key], undefined);
  }
  assert.match(other["Renal Safety Context"], /AKI takes priority/);
  assert.equal(other._severity, "warning");
});

const renalStatusField = ContrastDosing.fields.find((field) => field.id === "renal_status");
const egfrField = ContrastDosing.fields.find((field) => field.id === "egfr");

test("preserves an affirmative volume-risk finding across eGFR correction and AKI transition", () => {
  const values = {
    renal_status: "stable",
    egfr: "25",
    volume_expansion_risk: "heart_failure_or_hypervolemia",
  };

  const riskField = ContrastDosing.fields.find((field) => field.id === "volume_expansion_risk");
  // Deleting the prior measurement is an intermediate step when typing a correction.
  assert.deepEqual(egfrField.clearOnChange(values, ""), []);
  assert.equal(riskField.showIf({ ...values, egfr: "" }), true);
  assert.deepEqual(egfrField.clearOnChange(values, "24"), []);
  assert.deepEqual(renalStatusField.clearOnChange(values, "aki"), []);

  const corrected = compute({
    egfr: "24",
    volume_expansion_risk: "heart_failure_or_hypervolemia",
  });
  assert.match(corrected["Volume Expansion Safety"], /may make volume expansion harmful/i);
  assert.equal(corrected._severity, "warning");

  const aki = compute({
    egfr: "24",
    renal_status: "aki",
    volume_expansion_risk: "heart_failure_or_hypervolemia",
  });
  assert.match(aki["Volume Expansion Safety"], /may make volume expansion harmful/i);
  assert.equal(aki._severity, "warning");
});

test("renal edits never discard a reported concern or carry forward reassurance", () => {
  const concern = "heart_failure_or_hypervolemia";
  const riskField = ContrastDosing.fields.find((field) => field.id === "volume_expansion_risk");
  const values = { renal_status: "stable", egfr: "25", volume_expansion_risk: concern };
  for (const [field, next] of [
    [egfrField, "40"],
    [egfrField, "245"],
    [renalStatusField, "unknown"],
    [renalStatusField, "dialysis_anuric"],
    [renalStatusField, "dialysis_residual"],
  ]) {
    assert.deepEqual(field.clearOnChange(values, next), []);
    const edited = { ...values, [field.id]: next };
    assert.equal(riskField.showIf(edited), true);
    const report = compute(edited);
    assert.match(report["Volume Expansion Safety"], /may make volume expansion harmful/);
    assert.equal(report._severity, "warning");
    assert.deepEqual(
      field.clearOnChange({ ...values, volume_expansion_risk: "none_known" }, next),
      ["volume_expansion_risk"],
    );
  }
  const stable = compute({ ...values, egfr: "40" });
  assert.match(stable["Renal Recommendation"], /not indicated for stable/);
  assert.doesNotMatch(stable["Volume Expansion Safety"], /is indicated/);
  assert.equal(stable["Diagnostic Dose"], undefined);
});

test("stable conditional prophylaxis includes a volume-tolerance caution", () => {
  const riskField = ContrastDosing.fields.find((field) => field.id === "volume_expansion_risk");
  assert.equal(riskField.showIf({ renal_status: "stable", egfr: "40" }), true);
  const result = compute({ egfr: "40", volume_expansion_risk: "none_known" });
  assert.match(result["Renal Recommendation"], /individual high-risk circumstances/i);
  assert.match(result["Volume Expansion Safety"], /institutional isotonic-fluid protocol/i);
  assert.match(result["Volume Expansion Safety"], /monitor volume tolerance/i);
  assert.equal(result._severity, "warning");
});

test("the entered rate decides the planning flag even when rounded delivery meets the target", () => {
  const cta = { study_type: "cta", contrast_agent: "300", injection_system_confirmed: true };
  const below = compute({ ...cta, planned_injection_rate: "4.9999999999999999" });
  assert.match(below["Iodine Delivery Rate (IDR)"], /^<1\.5 g I\/s.*Below the CTA/);
  const at = compute({ ...cta, planned_injection_rate: "5" });
  assert.equal(at["Iodine Delivery Rate (IDR)"], "1.5 g I/s");
  const above = compute({
    study_type: "routine", contrast_agent: "350", planned_injection_rate: "2.857143", injection_system_confirmed: true,
  });
  assert.equal(above["Iodine Delivery Rate (IDR)"], ">1 g I/s");
  const typical = compute({
    weight: "70", height: "175", ...cta, contrast_agent: "370", planned_injection_rate: "4",
  });
  assert.equal(typical["Injection Duration"], "~16.55 seconds");
});

test("renal thresholds preserve entered decimals when binary conversion would put them on the boundary", () => {
  const below = compute({ egfr: "29.9999999999999999" });
  assert.match(below["Renal Safety Context"], /29\.9999999999999999.*higher-risk/);
  assert.match(below["Renal Recommendation"], /is indicated when clinically feasible/);
  const between = compute({ egfr: "44.9999999999999999" });
  assert.match(between["Renal Safety Context"], /between eGFR 44 and 45/);
  assert.match(between["Renal Recommendation"], /individual high-risk/);
  const above = compute({ egfr: "45.0000000000000001" });
  assert.doesNotMatch(above["Renal Recommendation"], /individual high-risk/);
  assert.equal(above["Volume Expansion Safety"], undefined);
});

test("display rounding uses converted measurements at six half-unit ties", () => {
  const volumeCases = [
    [32, { weight: "33.3", height: "143.3", sex: "male", contrast_agent: "370", study_type: "cta" }],
    [95, { weight: "75.6", height: "64.4", height_unit: "in", sex: "male", contrast_agent: "320", study_type: "routine" }],
    [81, { weight: "73.6", height: "214", sex: "female", contrast_agent: "320", study_type: "cta" }],
    [49, { weight: "38.8", height: "65.2", height_unit: "in", sex: "female", contrast_agent: "320", study_type: "routine" }],
    [49, { weight: "38.8", height: "60.6", height_unit: "in", sex: "male", contrast_agent: "320", study_type: "routine" }],
  ];
  for (const [expected, values] of volumeCases) {
    assert.equal(compute({ height_unit: "cm", ...values })["Planned Contrast Volume"], `${expected} mL`);
  }
  const iodine = compute({
    weight: "139.2", height: "149.2", sex: "female", contrast_agent: "300", study_type: "coronary",
  });
  assert.match(iodine["Total Iodine Dose"], /^36,131 mg I \(/);
});

test("LBW result and printable study options omit inactive total-weight targets", () => {
  const studyField = ContrastDosing.fields.find((field) => field.id === "study_type");
  assert.equal(
    studyField.opts.find((option) => option.value === "hepatic").label,
    "Hepatic/Solid Organ CT",
  );
  for (const option of studyField.opts) assert.doesNotMatch(option.label, /mg I\/kg/);
  const result = compute({ weight: "120", height: "190", study_type: "hepatic" });
  assert.equal(result["Study Type"], "Hepatic/Solid Organ CT");
  assert.doesNotMatch(result["Study Type"], /mg I\/kg/);
});

test("a tiny excess cannot silently round to an exact cap", () => {
  const over = compute({ weight: "112.500000000000001", study_type: "routine" });
  assert.equal(over["Planned Contrast Volume"], "150 mL");
  assert.match(over["Uncapped Iodine Target"], /^>45,000 mg I /);
  assert.match(over["WARNINGS"], /uncapped target: >150 mL/);
  const below = compute({ weight: "112.499999999999999", study_type: "routine" });
  assert.equal(below["Uncapped Iodine Target"], undefined);
});

test("malformed decimal measurements withhold the plan rather than joining digits", () => {
  for (const input of [
    { egfr: "3,5" }, { egfr: "4,5" }, { egfr: "3\n5" }, { egfr: "3\u200b5" },
    { weight: "70,5" }, { height: "175,5" }, { planned_injection_rate: "0,4" },
  ]) {
    const result = compute(input);
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /Use a period for decimals/);
  }
  // ACR Manual 2026, PDF p. 41, recommendations 5.1 and 5.4.
  for (const egfr of ["3.5", "4.5"]) {
    const result = compute({ egfr });
    assert.match(result["Renal Safety Context"], /higher-risk <30/);
    assert.match(result["Renal Recommendation"], /is indicated when clinically feasible/);
  }
});
