import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { HipDysplasiaIndices } from "../src/components/calculators/HipDysplasiaIndices.jsx";

const { compute } = HipDysplasiaIndices;
const { testCases } = JSON.parse(
  readFileSync(
    new URL("./fixtures/hip-dysplasia-test-data.json", import.meta.url),
  ),
);
const reference = { age_months: "6", gender: "female", landmark: "sourcil" };

test("migration uses the full ossified width and accepts numeric zero", () => {
  for (const { input, expected } of testCases) {
    const result = compute(input);
    for (const side of ["Right", "Left"])
      assert.equal(
        result[`Migration Index (${side})`],
        expected["mi" + side] ?? undefined,
      );
    assert.doesNotMatch(
      JSON.stringify(result),
      /subluxation|dislocation|at risk|borderline|normal|NaN|Infinity/i,
    );
  }
  assert.equal(
    compute({ mi_right_a: 1, mi_right_b: 9999 })["Migration Index (Right)"],
    "<0.1%",
  );
  assert.equal(
    compute({ mi_left_a: 9999, mi_left_b: 1 })["Migration Index (Left)"],
    ">99.9%",
  );
});

test("migration keeps tiny decimal values on exact display boundaries", () => {
  assert.equal(
    compute({ mi_right_a: "0.0003", mi_right_b: "0.2997" })[
      "Migration Index (Right)"
    ],
    "0.1%",
  );
  assert.equal(
    compute({ mi_right_a: "0.0002999", mi_right_b: "0.2997001" })[
      "Migration Index (Right)"
    ],
    "<0.1%",
  );
  assert.equal(
    compute({ mi_right_a: "0.2997", mi_right_b: "0.0003" })[
      "Migration Index (Right)"
    ],
    "99.9%",
  );
  assert.equal(
    compute({ mi_right_a: "0.2997001", mi_right_b: "0.0002999" })[
      "Migration Index (Right)"
    ],
    ">99.9%",
  );
});

test("migration uses exact half-up tenths and preserves entered decimal text", () => {
  assert.equal(
    compute({ mi_right_a: "1", mi_right_b: "79" })[
      "Migration Index (Right)"
    ],
    "1.3%",
  );
  assert.equal(
    compute({ mi_right_a: "1.70", mi_right_b: "8.30" })[
      "Migration Index (Right)"
    ],
    "17.0%",
  );
  assert.equal(
    compute({ ac_right: "01.70" })["Right acetabular index"],
    "01.70°",
  );
  assert.equal(
    compute({ mi_right_a: "1,7", mi_right_b: "8.3" }).Error,
    "Right widths must be nonnegative and their sum must be greater than zero. Use a period for decimals.",
  );
  assert.equal(
    compute({ mi_right_a: "1.", mi_right_b: "8.3" }).Error,
    "Right widths must be nonnegative and their sum must be greater than zero. Use a period for decimals.",
  );
});

test("hip decimal fields keep raw text input semantics", () => {
  const decimalFields = HipDysplasiaIndices.fields.filter(
    (field) => field.inputMode === "decimal",
  );
  assert.equal(decimalFields.length, 9);
  for (const field of decimalFields) {
    assert.equal(field.type, "text", field.id);
    assert.equal(field.min, undefined, field.id);
    assert.equal(field.step, undefined, field.id);
  }
});

test("reject missing pairs, invalid numbers and inconsistent bilateral measurements", () => {
  for (const input of [
    {},
    { dob: "2099-01-01", gender: "female" },
    { mi_right_a: "0", mi_right_b: "0" },
    { mi_right_a: 0, mi_right_b: 0 },
    { mi_right_a: 1, mi_right_b: 2, mi_left_b: 0 },
    { mi_left_a: 1, mi_left_b: 2, mi_right_a: "1" },
    { mi_left_a: Number.MAX_VALUE, mi_left_b: Number.MAX_VALUE },
    ...[
      -3,
      "-3",
      "",
      Infinity,
      NaN,
      "10 mm",
      "1,2",
      " ",
      true,
      "1e999",
      "0x10",
      "1.",
    ].map(
      (v) => ({ mi_right_a: v, mi_right_b: 12 }),
    ),
    { ...reference, age_months: "-1" },
    { ...reference, age_months: "1,7", mi_left_a: "1", mi_left_b: "9" },
    { ...reference, age_months: "6." },
    { ac_right: "-90.000000000000001" },
    { ccd_left: "180.000000000000001" },
    { ac_left: "abc" },
    { ccd_left: 181 },
    { mi_left_a: "1".repeat(129), mi_left_b: "2" },
  ])
    assert.deepEqual(
      Object.keys(compute(input)),
      ["Error"],
      JSON.stringify(input),
    );
});

// Novais column pairs in Table 3, https://pmc.ncbi.nlm.nih.gov/articles/PMC9276911/
// The lower endpoint enters its new band. No interpretation outside the study ages.
test("reference values follow the selected landmark, age, sex and side", () => {
  for (const [months, gender, right, left] of [
    [1.8, "female", "24.04 ± 3.7°", "25.64 ± 4.0°"],
    ["5.9999999999999999", "male", "24.14 ± 1.8°", "23.43 ± 3.0°"],
    [5.99, "male", "24.14 ± 1.8°", "23.43 ± 3.0°"],
    [6, "female", "24.60 ± 4.2°", "25.67 ± 3.9°"],
    [11.9, "male", "23.41 ± 3.7°", "23.91 ± 4.0°"],
    [12, "female", "23.84 ± 3.4°", "25.46 ± 4.0°"],
    [48, "male", "16.92 ± 2.7°", "16.27 ± 3.4°"],
    [167.64, "male", "10.78 ± 2.0°", "10.47 ± 3.8°"],
  ]) {
    const r = compute({ ...reference, age_months: months, gender });
    assert.equal(r["Right AI reference"], right);
    assert.equal(r["Left AI reference"], left);
    assert.match(r["AI comparison"], /mean ± SD/);
    assert.doesNotMatch(JSON.stringify(r), /Normal|dysplastic|abnormal/i);
  }
  for (const changed of [
    { age_months: "0" },
    { age_months: "1.79" },
    { age_months: "1.7999999999999999" },
    { age_months: 167.65 },
    { age_months: "167.6400000000000001" },
    { age_months: 180 },
    { age_months: "" },
    { gender: "" },
    { gender: "unknown" },
    { landmark: "bony" },
    { landmark: "" },
  ]) {
    const r = compute({
      ...reference,
      ...changed,
      mi_left_a: "3",
      mi_left_b: "9",
    });
    assert.equal(r["Migration Index (Left)"], "25.0%");
    assert.equal(r["Right AI reference"], undefined);
    assert.equal(r["Left AI reference"], undefined);
    assert.ok(r["AI comparison"]);
  }
});

test("entered angles are recorded without fixed thresholds", () => {
  const r = compute({
    ac_right: "0",
    ac_left: 24.3,
    ccd_right: "145",
    ccd_left: "131",
  });
  assert.equal(r["Right acetabular index"], "0°");
  assert.equal(r["Left acetabular index"], "24.3°");
  assert.equal(r["Right neck-shaft angle"], "145°");
  assert.equal(r["Left neck-shaft angle"], "131°");
  assert.doesNotMatch(
    JSON.stringify(r),
    /normal|dysplastic|adult range|school age/i,
  );
});
