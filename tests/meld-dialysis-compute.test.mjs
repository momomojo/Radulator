import assert from "node:assert/strict";
import test from "node:test";
import { MELDNa } from "../src/components/calculators/MELDNa.jsx";

const adult = {
  currentAge: 45,
  ageAtRegistration: 45,
  sex: "male",
  creatinine: 1,
  bilirubin: 1,
  inr: 1,
  sodium: 137,
  albumin: 3.5,
};
const legacy = {
  scoringModel: "legacy-meld-na",
  currentAge: 45,
  creatinine: 1,
  bilirubin: 1,
  inr: 1.65,
  sodium: 125,
};

// OPTN 9.1.D and the 2015 OPTN/UNOS notice, pp. 114-115. The same
// qualifying exposure assigns creatinine 3 in MELD 3.0 and 4 in MELD-Na.
for (const [name, inputs, field, no, yes] of [
  ["adult", adult, "MELD 3.0 Score", "6", "18"],
  ["female", { ...adult, sex: "female" }, "MELD 3.0 Score", "7", "20"],
  ["registered before 18", { ...adult, ageAtRegistration: 15, sex: undefined }, "MELD 3.0 Score", "7", "20"],
  ["legacy", legacy, "MELD-Na Score", "23", "31"],
]) {
  test(`${name} requires a definite dialysis answer`, () => {
    for (const dialysis of [undefined, null, "", " ", "unknown", "false", 0, 1]) {
      const result = MELDNa.compute({ ...inputs, dialysis });
      assert.deepEqual(Object.keys(result), ["Error"]);
      assert.match(result.Error, /dialysis/i);
    }
  });

  test(`${name} handles both radio and boolean answers`, () => {
    for (const [dialysis, value, expected] of [["no", false, no], ["yes", true, yes]]) {
      const result = MELDNa.compute({ ...inputs, dialysis });
      assert.equal(result[field], expected);
      assert.deepEqual(result, MELDNa.compute({ ...inputs, dialysis: value }));
      assert.match(result["Dialysis criterion"], value ? /^Yes/ : /^No/);
      assert.match(result["Dialysis criterion"], /7 days before the serum creatinine test/);
    }
  });
}

test("legacy MELD-Na does not apply original MELD cohort rates to a sodium-adjusted score", () => {
  for (const [sodium, score] of [[137, "12"], [125, "23"]]) {
    const result = MELDNa.compute({ ...legacy, sodium, dialysis: "no" });
    assert.equal(result["MELD Score"], "12");
    assert.equal(result["MELD-Na Score"], score);
    assert.match(result["Prognosis Context"], /original MELD/i);
    assert.match(result["Prognosis Context"], /Wiesner/);
    assert.doesNotMatch(JSON.stringify(result), /%|Risk Category|3-Month Mortality/);
  }
});

test("both models enforce the published current-age boundary, including after a model switch", () => {
  const candidate = {
    ...legacy,
    currentAge: 11,
    dialysis: "no",
  };

  const currentResult = MELDNa.compute({ ...candidate, scoringModel: "meld3" });
  const switchedLegacyResult = MELDNa.compute(candidate);
  for (const result of [currentResult, switchedLegacyResult]) {
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /currently at least 12 years old/i);
  }

  const eligible = MELDNa.compute({ ...candidate, currentAge: 12 });
  assert.equal(eligible["MELD-Na Score"], "23");
  assert.match(eligible.Eligibility, /currently age ≥12/i);

  const lowLabs = { ...candidate, creatinine: 1, bilirubin: 1, inr: 1, sodium: 137, dialysis: false };
  assert.match(MELDNa.compute(lowLabs).Error, /currently at least 12 years old/i);
  const boundary = MELDNa.compute({ ...lowLabs, currentAge: 12 });
  assert.equal(boundary["MELD-Na Score"], "6");
  assert.match(boundary.Eligibility, /currently age ≥12/i);
});

test("rejects numeric prefixes and non-numeric caller values instead of parsing a prefix", () => {
  const base = { ...legacy, dialysis: "no" };
  const malformedValues = ["1,50", "1 mg/dL", "1.2x", true, [1], { value: 1 }];

  for (const field of ["creatinine", "bilirubin", "inr", "sodium"]) {
    for (const malformed of malformedValues) {
      const result = MELDNa.compute({ ...base, [field]: malformed });
      assert.deepEqual(Object.keys(result), ["Error"], `${field}: ${String(malformed)}`);
      assert.match(result.Error, /required values/i, `${field}: ${String(malformed)}`);
    }
  }
});

test("neither MELD model assumes eligibility when age is absent or invalid", () => {
  for (const model of [adult, legacy]) {
    for (const currentAge of [undefined, "", "12 years", [12]]) {
      const result = MELDNa.compute({ ...model, currentAge, dialysis: "no" });
      assert.match(result.Error, /enter current age/i);
    }
    const result = MELDNa.compute({ ...model, bilirubin: "1e-999", dialysis: "no" });
    assert.match(result.Error, /required values/i);
  }
});

test("MELD 3.0 exact half ties use local half-up rounding after clinical bounds", () => {
  const tieCases = [
    {
      name: "adult male 9.5 tie",
      base: {
        currentAge: 39,
        ageAtRegistration: 19,
        sex: "male",
        creatinine: "0.91",
        bilirubin: "0.96",
        inr: "1",
        sodium: "135.8",
        albumin: "2.14",
        dialysis: "no",
      },
      expected: ["9", "10", "10"],
    },
    {
      name: "registered-before-18 11.5 tie",
      base: {
        currentAge: 18,
        ageAtRegistration: "17.99",
        creatinine: "0.91",
        bilirubin: "0.96",
        inr: "1",
        sodium: "133.9",
        albumin: "2.62",
        dialysis: "no",
      },
      expected: ["11", "12", "12"],
    },
    {
      name: "adult female 19.5 tie",
      base: {
        currentAge: 39,
        ageAtRegistration: 19,
        sex: "female",
        creatinine: "0.91",
        bilirubin: "0.96",
        inr: "1",
        sodium: "126.4",
        albumin: "1.62",
        dialysis: "no",
      },
      expected: ["19", "20", "20"],
    },
  ];

  for (const { name, base, expected } of tieCases) {
    const cases = [
      { albumin: (Number(base.albumin) + 0.01).toFixed(2), expected: expected[0] },
      { albumin: base.albumin, expected: expected[1] },
      { albumin: (Number(base.albumin) - 0.01).toFixed(2), expected: expected[2] },
    ];
    for (const [index, candidate] of cases.entries()) {
      const result = MELDNa.compute({ ...base, albumin: candidate.albumin });
      assert.equal(result["MELD 3.0 Score"], candidate.expected, `${name} case ${index}`);
      assert.match(result["Clinical Notes"], /lower bound/);
      assert.match(result["Rounding Policy"], /local implementation rounds exact halves up/);
      assert.match(result["Rounding Policy"], /does not specify an exact-half tie convention/);
    }
  }
});

test("MELD 3.0 nonzero logarithmic terms retain the ordinary calculation path", () => {
  const result = MELDNa.compute({
    currentAge: 45,
    ageAtRegistration: 45,
    sex: "male",
    creatinine: 2,
    bilirubin: 2,
    inr: 1.4,
    sodium: 130,
    albumin: 2.5,
    dialysis: "no",
  });
  assert.equal(result["MELD 3.0 Score"], "25");
  assert.match(result["Rounding Policy"], /local implementation rounds exact halves up/);
});

test("decimal strings on opposite sides of a linear tie remain distinct, including exponent notation", () => {
  const inputs = {
    currentAge: 45, ageAtRegistration: 45, sex: "male",
    creatinine: 1, bilirubin: 1, inr: 1, sodium: "1358e-1", dialysis: "no",
  };
  for (const [albumin, expected] of [["2.140001", "9"], ["+214e-2", "10"], ["2.139999", "10"]]) {
    assert.equal(MELDNa.compute({ ...inputs, albumin })["MELD 3.0 Score"], expected);
  }
});

test("MELD 3.0 never treats a rounded-down bilirubin as a zero logarithm", () => {
  const base = { ...adult, sodium: "135.8", albumin: "2.1400000000000001", dialysis: "no" };
  for (const bilirubin of ["1.0000000000000001", "1"]) {
    const result = MELDNa.compute({ ...base, bilirubin });
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /six decimal places/);
    assert.match(result.Error, /Do not round a measurement/);
  }
  // At supported precision, 9.49999815 rounds to 9. A bilirubin just above
  // the floor adds 4.272 * ln(1.000001), putting the score above 9.5.
  const supported = { ...base, albumin: "2.140001" };
  assert.equal(MELDNa.compute(supported)["MELD 3.0 Score"], "9");
  assert.equal(MELDNa.compute({ ...supported, bilirubin: "1.000001" })["MELD 3.0 Score"], "10");
});

test("precision checks apply to every active number, before limits and age decisions", () => {
  for (const model of [adult, legacy]) {
    const input = { ...model, dialysis: "no" };
    const shared = ["currentAge", "bilirubin", "creatinine", "inr", "sodium"];
    const active = model === legacy ? shared : [...shared, "albumin", "ageAtRegistration"];
    for (const field of active) {
      const result = MELDNa.compute({ ...input, [field]: Math.trunc(input[field]) + ".0000000000000001" });
      assert.deepEqual(Object.keys(result), ["Error"]);
      assert.match(result.Error, /six decimal places/, field);
    }
    for (const bilirubin of ["1.0000001", "10000001e-7", 1.0000001]) {
      assert.match(MELDNa.compute({ ...input, bilirubin }).Error, /six decimal places/);
    }
    for (const bilirubin of ["1.000000000", "10000010e-7", "0.0000001e7"]) {
      assert.equal(MELDNa.compute({ ...input, bilirubin }).Error, undefined);
    }
  }
  assert.match(MELDNa.compute({ ...adult, albumin: "2.1399999999999999", dialysis: "no" }).Error, /six decimal places/);
  const partial = { albumin: "2.1400000000000001", ageAtRegistration: "17.9999999999999999" };
  assert.equal(MELDNa.compute({ ...legacy, ...partial, dialysis: "no" })["MELD-Na Score"], "23");
});

test("nonlinear near-ties cannot silently shift either MELD model by a point", () => {
  // Independent decimal evaluation at 85 digits gives 13.5000000000000065,
  // 14.4999999999999952 and 36.4999999999999994 respectively.
  const samples = [
    { ...adult, inr: "1.669901", sodium: "136.999049", albumin: "1.965842" },
    { ...adult, inr: "1.850395", sodium: "136.998787", albumin: "1.929715" },
    { ...legacy, inr: "3.711874", bilirubin: "58.497925", sodium: 137 },
  ];
  for (const sample of samples) {
    const result = MELDNa.compute({ ...sample, dialysis: "no" });
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /rounding boundary/);
  }
});
