import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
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

test("all 60 Novais pairs match the published columns at both edges of every age band", () => {
  // Pin the independently normalized publisher table, not the calculator.
  // See hip-dysplasia.md for the source columns and normalization.
  const doc = readFileSync(
    new URL("../docs/calculators/radiology/hip-dysplasia.md", import.meta.url),
    "utf8",
  );
  const rows = Array.from(
    doc.matchAll(/^\| (\d+) to under (\d+) \| (.+) \|$/gm),
    ([, start, end, cells]) => [
      Number(start),
      Number(end),
      ...cells.split(" | "),
    ],
  );
  assert.equal(rows.length, 15);
  assert.equal(
    createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    "8f5e5b89cf6a27357d375a82daaf223134fcb67b40cb8c83e1a81c335b56e766",
  );

  for (const [start, end, fr, fl, mr, ml] of rows) {
    const first = start === 0 ? 1.8 : start;
    const last = end === 168 ? 167.64 : `${end - 1}.9999999999999999`;
    for (const months of [first, (start + end) / 2, last]) {
      for (const [gender, right, left] of [
        ["female", fr, fl],
        ["male", mr, ml],
      ]) {
        const r = compute({ ...reference, age_months: months, gender });
        const label = `${gender}, ${start} to under ${end} months`;
        assert.ok(r["AI comparison"].includes(label), `${label} at ${months}`);
        assert.equal(r["Right AI reference"], right, label);
        assert.equal(r["Left AI reference"], left, label);
        assert.match(r["AI comparison"], /mean ± SD/);
        assert.doesNotMatch(JSON.stringify(r), /Normal|dysplastic|abnormal/i);
      }
    }
  }
});

test("no reference values for unmatched landmarks, sex or age", () => {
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
    { landmark: "unknown" },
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
