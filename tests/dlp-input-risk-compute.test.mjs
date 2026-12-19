import assert from "node:assert/strict";
import test from "node:test";
import { DLPDose } from "../src/components/calculators/DLPDose.jsx";
import { RadiationDoseConverter } from "../src/components/calculators/RadiationDoseConverter.jsx";
import { formatDecimalProduct } from "../src/components/calculators/ctDoseFormatting.js";
import { canBuildReportSnippet } from "../src/lib/reportSnippets.js";

const calculate = (values = {}) =>
  DLPDose.compute({
    dlp: "500",
    body_region: "chest",
    age_group: "adult",
    ct_phantom: "32",
    ...values,
  });

test("preserves source-supported adult chest conversion without asserting individual cancer probability", () => {
  // AAPM96 Table3: adult chest k=.014; 500 × .014 = 7 mSv.
  assert.equal(calculate()["Effective Dose"], "7.0 mSv");
  for (const dlp of ["0.1", "500", "100000"]) {
    const result = calculate({ dlp });
    assert.equal(
      result["Estimated Additional Lifetime Cancer Risk"],
      undefined,
    );
    assert.doesNotMatch(JSON.stringify(result), /negligible|\d[\d.]*%/i);
    assert.match(
      result["Interpretation"] ?? "",
      /does not.*individual.*cancer/i,
    );
  }
});

test("rejects incomplete, nondecimal and nonfinite DLP without emitting dose results", () => {
  for (const dlp of [
    "500junk",
    "Infinity",
    "NaN",
    "1e309",
    "0x10",
    "",
    " ",
    null,
    true,
    [],
    {},
    -1,
    0,
  ]) {
    const result = calculate({ dlp });
    assert.ok(result.Error, `must reject ${JSON.stringify(dlp)}`);
    assert.equal(result["Effective Dose"], undefined);
  }
});

test("accepts complete positive finite decimal inputs", () => {
  for (const dlp of [500, "500", " 500 ", "5e2", "+500.0"]) {
    assert.equal(calculate({ dlp })["Effective Dose"], "7.0 mSv");
  }
});

test("measurement fields preserve decimal drafts and block malformed entry before calculation", () => {
  const field = DLPDose.fields.find((item) => item.id === "dlp");
  assert.equal(field.type, "text");
  assert.equal(field.inputMode, "decimal");
  assert.equal(field.min, 0);
  assert.equal(field.step, "any");
  for (const dlp of ["1,7", "1.", ".", "1e", "1e-"]) {
    assert.equal(DLPDose.canRun({ dlp }), false, `must block ${dlp}`);
    assert.deepEqual(Object.keys(calculate({ dlp })), ["Error"]);
  }
  assert.equal(DLPDose.canRun({ dlp: "1.7" }), true);
  assert.equal(DLPDose.canRun({ dlp: "-1" }), true, "range validation remains in compute");
  assert.match(DLPDose.canRunMessage, /period for decimals/i);
});

test("requires recognized age and region instead of silent adult fallback", () => {
  for (const age_group of ["", "invalid", null, 5, "toString", "__proto__"]) {
    assert.ok(calculate({ age_group }).Error, `invalid age ${age_group}`);
  }
  for (const body_region of ["", "invalid", null, "toString", "__proto__"]) {
    assert.ok(
      calculate({ body_region }).Error,
      `invalid region ${body_region}`,
    );
  }
  for (const age_group of [
    "adult",
    "child_10",
    "child_5",
    "child_1",
    "newborn",
  ]) {
    assert.equal(
      calculate({ age_group, ct_phantom: age_group === "adult" ? "32" : "16" })
        .Error,
      undefined,
    );
  }
});

test("rejects dose underflow instead of returning a zero estimate for a positive input", () => {
  assert.ok(calculate({ dlp: "5e-324" }).Error);
});

// AAPM Report 96, Table 3, p.13. Expected mSv at 100 mGy·cm.
// Column order: head and neck, head, neck, chest, abdomen and pelvis, trunk.
const rows = [
  ["newborn", "0yr", [1.3, 1.1, 1.7, 3.9, 4.9, 4.4]],
  ["child_1", "1yr", [0.85, 0.67, 1.2, 2.6, 3.0, 2.8]],
  ["child_5", "5yr", [0.57, 0.4, 1.1, 1.8, 2.0, 1.9]],
  ["child_10", "10yr", [0.42, 0.32, 0.79, 1.3, 1.5, 1.4]],
  ["adult", "adult", [0.31, 0.21, 0.59, 1.4, 1.5, 1.5]],
];
const regions = [
  "head_neck",
  "head",
  "neck",
  "chest",
  "abdomen_pelvis",
  "trunk",
];

test("all 30 Table 3 domains require matching scanner phantom and an explicit reference age", () => {
  for (const [age_group, , doses] of rows) {
    for (const [index, body_region] of regions.entries()) {
      const ct_phantom = age_group === "adult" && index >= 3 ? "32" : "16";
      const expected = doses[index];
      const inputs = { age_group, body_region, ct_phantom, dlp: "100" };
      const result = calculate(inputs);
      assert.equal(result["Effective Dose"], expected.toPrecision(2) + " mSv");
      assert.equal(result["CTDI Phantom"], ct_phantom + " cm");
      assert.ok(
        Math.abs(parseFloat(result["K-Factor Used"]) * 100 - expected) < 1e-10,
      );
      assert.ok(canBuildReportSnippet("dlp-dose", result));
      for (const invalid of [
        ct_phantom === "16" ? "32" : "16",
        "unknown",
        "",
        undefined,
        "16 cm",
        16,
      ]) {
        const invalidResult = calculate({ ...inputs, ct_phantom: invalid });
        assert.ok(invalidResult.Error);
        assert.equal(invalidResult["Effective Dose"], undefined);
        assert.equal(canBuildReportSnippet("dlp-dose", invalidResult), false);
      }
    }
  }
});

test("every shared region and age agrees with the CTDIvol × length converter at DLP 100", () => {
  for (const [age_group, patient_age] of rows) {
    for (const body_region of [
      "head",
      "neck",
      "chest",
      "abdomen",
      "pelvis",
      "trunk",
    ]) {
      const ct_phantom =
        age_group === "adult" && !["head", "neck"].includes(body_region)
          ? "32"
          : "16";
      const other = RadiationDoseConverter.compute({
        include_ct_dose: true,
        ctdi_vol: 10,
        scan_length: 10,
        patient_age,
        body_region,
        ct_phantom,
      });
      const region = ["abdomen", "pelvis"].includes(body_region)
        ? "abdomen_pelvis"
        : body_region;
      const result = calculate({
        dlp: 100,
        body_region: region,
        age_group,
        ct_phantom,
      });
      assert.equal(
        parseFloat(result["Effective Dose"]),
        parseFloat(other["Estimated Effective Dose"]),
      );
      assert.equal(
        parseFloat(result["K-Factor Used"]),
        parseFloat(other["k-factor"]),
      );
    }
  }
});

test("unsupported exam scopes and unsupported ages cannot borrow factors", () => {
  for (const body_region of [
    "abdomen",
    "pelvis",
    "spine_lumbar",
    "spine_cervical",
    "spine_thoracic",
    "extremity",
    "other",
    "chest_abdomen_pelvis",
  ]) {
    assert.ok(calculate({ body_region }).Error);
  }
  assert.ok(calculate({ age_group: "other" }).Error);
});
test("nonzero sub-centimillisievert estimates remain visible and no adult alert is applied", () => {
  assert.equal(calculate({ dlp: "0.1" })["Effective Dose"], "0.0014 mSv");
  assert.ok(parseFloat(calculate({ dlp: 1e-7 })["Effective Dose"]) > 0);
  for (const age_group of ["newborn", "adult"]) {
    const large = calculate({
      dlp: 5000,
      age_group,
      ct_phantom: age_group === "adult" ? "32" : "16",
    });
    assert.equal(large["Typical DLP Range (Adult)"], undefined);
    assert.equal(large["Dose Alert"], undefined);
  }
});

// Report 96 §3.8 (printed p. 12) limits effective dose to 1–2 significant digits.
test("both AAPM views round the final estimate only, preserving positive small doses", () => {
  for (const [dlp, expected] of [
    ["466", "6.5 mSv"], ["1.234", "0.017 mSv"], ["123.45", "1.7 mSv"],
    ["0.1", "0.0014 mSv"], ["5000", "70 mSv"],
  ]) {
    const direct = calculate({ dlp });
    const other = RadiationDoseConverter.compute({
      include_ct_dose: true, ctdi_vol: dlp, scan_length: "1",
      body_region: "chest", patient_age: "adult", ct_phantom: "32",
    });
    assert.equal(direct["Input DLP"], dlp + " mGy·cm");
    assert.equal(direct["Effective Dose"], expected);
    assert.equal(other["Estimated Effective Dose"], expected);
    assert.equal(parseFloat(other["DLP (Dose Length Product)"]), Number(dlp));
  }
});

test("the companion DLP display removes binary tails without rounding the dose input", () => {
  const ct = RadiationDoseConverter.compute({
    include_ct_dose: true, ctdi_vol: "12.3", scan_length: "3",
    body_region: "chest", patient_age: "adult", ct_phantom: "32",
  });
  assert.equal(ct["DLP (Dose Length Product)"], "36.9 mGy·cm");
  assert.equal(ct["Estimated Effective Dose"], "0.52 mSv");
});

test("source DLP text remains exact when its two-digit effective dose is rounded", () => {
  const source = calculate({
    dlp: "109.999999999999999",
    body_region: "trunk",
  });
  assert.equal(source["Input DLP"], "109.999999999999999 mGy·cm");
  assert.equal(source["Effective Dose"], "1.6 mSv");
  const copied = calculate({
    dlp: source["Input DLP"].split(" ")[0],
    body_region: "trunk",
  });
  assert.equal(copied["Effective Dose"], "1.6 mSv");
});

test("exact CT DLP products round-trip into the standalone DLP calculator", () => {
  const adult = RadiationDoseConverter.compute({
    include_ct_dose: true,
    ctdi_vol: "4.399999999999999",
    scan_length: "25",
    body_region: "trunk",
    patient_age: "adult",
    ct_phantom: "32",
  });
  assert.equal(adult["Input - CTDIvol"], "4.399999999999999 mGy");
  assert.equal(adult["DLP (Dose Length Product)"], "109.999999999999975 mGy·cm");
  assert.equal(adult["Estimated Effective Dose"], "1.6 mSv");

  const pediatric = RadiationDoseConverter.compute({
    include_ct_dose: true,
    ctdi_vol: "7.4999999",
    scan_length: "7.5000001",
    body_region: "head",
    patient_age: "5yr",
    ct_phantom: "16",
  });
  assert.equal(pediatric["DLP (Dose Length Product)"], "56.24999999999999 mGy·cm");
  assert.equal(pediatric["Estimated Effective Dose"], "0.22 mSv");
  assert.equal(
    calculate({
      dlp: pediatric["DLP (Dose Length Product)"].split(" ")[0],
      body_region: "head",
      age_group: "child_5",
      ct_phantom: "16",
    })["Effective Dose"],
    "0.22 mSv",
  );
});

test("exact decimal CT products use half-up ties consistently across both calculators", () => {
  const cases = [
    {
      body_region: "trunk",
      dlp: "110",
      ctdi_vol: "4.4",
      scan_length: "25",
      expected: "1.7 mSv",
      adjacent: [
        ["109.9", "4.396", "1.6 mSv"],
        ["110.1", "4.404", "1.7 mSv"],
      ],
    },
    {
      body_region: "chest",
      dlp: "57.5",
      ctdi_vol: "2.3",
      scan_length: "25",
      expected: "0.81 mSv",
      adjacent: [
        ["57.4", "2.296", "0.80 mSv"],
        ["57.6", "2.304", "0.81 mSv"],
      ],
    },
  ];
  for (const { body_region, dlp, ctdi_vol, scan_length, expected, adjacent } of cases) {
    const direct = calculate({ dlp, body_region });
    const converted = RadiationDoseConverter.compute({
      include_ct_dose: true,
      ctdi_vol,
      scan_length,
      body_region,
      patient_age: "adult",
      ct_phantom: "32",
    });
    assert.equal(direct["Effective Dose"], expected);
    assert.equal(converted["Estimated Effective Dose"], expected);
    for (const [adjacentDlp, adjacentCtdi, adjacentExpected] of adjacent) {
      assert.equal(
        calculate({ dlp: adjacentDlp, body_region })["Effective Dose"],
        adjacentExpected,
      );
      const adjacentConverted = RadiationDoseConverter.compute({
        include_ct_dose: true,
        ctdi_vol: adjacentCtdi,
        scan_length,
        body_region,
        patient_age: "adult",
        ct_phantom: "32",
      });
      assert.equal(adjacentConverted["Estimated Effective Dose"], adjacentExpected);
    }
  }
});

test("decimal formatting handles carry and scientific notation without losing significant zeroes", () => {
  assert.equal(formatDecimalProduct(["9.95", "1"]), "10");
  assert.equal(formatDecimalProduct(["99.5", "1"]), "1.0e+2");
  assert.equal(formatDecimalProduct(["0.0995", "1"]), "0.10");
  assert.equal(formatDecimalProduct(["9.95e-7", "1"]), "0.0000010");
  assert.equal(formatDecimalProduct(["+1e-7", "1"]), "1.0e-7");
  assert.equal(formatDecimalProduct([".995", "1.0", "1.00"]), "1.0");
});

test("decimal formatter rejects unrepresentable exponents without allocating them", () => {
  assert.equal(formatDecimalProduct(["1e309", ".014"]), null);
  assert.equal(formatDecimalProduct(["1e-400", ".014"]), null);
});
