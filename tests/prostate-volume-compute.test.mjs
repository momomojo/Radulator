import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ProstateVolume } from "../src/components/calculators/ProstateVolume.jsx";

const { compute } = ProstateVolume;
const { testCases } = JSON.parse(
  readFileSync(
    new URL(
      "./e2e/calculators/radiology/prostate-volume-test-data.json",
      import.meta.url,
    ),
  ),
);
const valid = { length: 4, height: 3, width: 5, psa: 0 };
const volume = "Prostate Volume (mL)";
const density = "PSA Density (ng/mL/cc)";

test("ellipsoid volumes and densities match the decimal reference vectors", () => {
  for (const { input, expected } of testCases) {
    const result = compute(input);
    if (expected.error) {
      assert.match(result.Error, /positive/);
      continue;
    }
    assert.equal(result[volume], expected.volume);
    assert.equal(result[density], expected.density ?? "PSA not entered");
    assert.doesNotMatch(
      JSON.stringify(result),
      /normal|benign|elevated|reassuring/i,
    );
  }
});

test("density uses unrounded volume and distinguishes zero, very low and missing PSA", () => {
  // 2.5 / 21.84 rounds to 0.114. Dividing by the displayed 21.8 would give 0.115.
  assert.equal(compute({ ...valid, width: 3.5, psa: 2.5 })[density], "0.114");
  for (const psa of [0, "0", "0.00"])
    assert.equal(compute({ ...valid, psa })[density], "0.000");
  for (const psa of [null, undefined, ""])
    assert.equal(compute({ ...valid, psa })[density], "PSA not entered");
  assert.equal(compute({ ...valid, psa: "0.0001" })[density], "<0.001");
});

test("density compares the exact equality boundary before display rounding", () => {
  assert.equal(compute({ ...valid, psa: "0.031199" })[density], "<0.001");
  assert.equal(compute({ ...valid, psa: "0.0312" })[density], "0.001");
  assert.equal(compute({ ...valid, psa: "0.031201" })[density], "0.001");
});

test("volume display is invariant to measurement-axis order", () => {
  const first = compute({ length: "4.1", height: "2.5", width: "5" });
  const second = compute({ length: "5", height: "2.5", width: "4.1" });
  assert.equal(first[volume], "26.7");
  assert.equal(second[volume], "26.7");
});

test("malformed optional PSA is rejected while blank and zero remain valid", () => {
  assert.match(compute({ ...valid, psa: "2e" }).Error, /nonnegative serum PSA/);
  assert.equal(compute({ ...valid, psa: "" })[density], "PSA not entered");
  assert.equal(compute({ ...valid, psa: "0" })[density], "0.000");
});

test("raw decimal fields reject ambiguous or unfinished strings and retain bounds", () => {
  const fields = Object.fromEntries(
    ProstateVolume.fields.map((field) => [field.id, field]),
  );
  for (const id of ["length", "height", "width"]) {
    assert.equal(fields[id].type, "text");
    assert.equal(fields[id].inputMode, "decimal");
    assert.match(fields[id].subLabel, /period/);
    for (const raw of ["1,7", "2e", "3.", "1e-1", "-1", "0", "1." + "0".repeat(512)]) {
      assert.deepEqual(
        Object.keys(compute({ ...valid, [id]: raw })),
        ["Error"],
        `${id} ${raw}`,
      );
    }
  }
  assert.equal(fields.psa.type, "text");
  assert.equal(fields.psa.inputMode, "decimal");
  for (const raw of ["2e", "1,7", "3.", "1e-1"]) {
    assert.deepEqual(
      Object.keys(compute({ ...valid, psa: raw })),
      ["Error"],
      `psa ${raw}`,
    );
  }
  assert.equal(
    compute({ length: "1.7", height: "3", width: "5", psa: "0.2" })[volume],
    "13.3",
  );
});

test("invalid measurements and numerical overflow never return reportable values", () => {
  assert.deepEqual(Object.keys(compute({})), ["Error"]);
  for (const field of Object.keys(valid)) {
    const invalid = [
      true,
      false,
      {},
      [],
      NaN,
      -2,
      Infinity,
      -Infinity,
      "2mm",
      "1.2.3",
      "0x10",
      " ",
      "1e309",
      "0." + "0".repeat(340) + "2",
    ];
    if (field !== "psa") invalid.push(0, "0", undefined, null, "");
    for (const value of invalid) {
      assert.deepEqual(
        Object.keys(compute({ ...valid, [field]: value })),
        ["Error"],
        field + " " + String(value),
      );
    }
  }
  assert.deepEqual(
    Object.keys(compute({ ...valid, length: Number.MAX_VALUE })),
    ["Error"],
  );
  assert.deepEqual(
    Object.keys(
      compute({ length: 0.1, height: 0.1, width: 0.1, psa: Number.MAX_VALUE }),
    ),
    ["Error"],
  );
  assert.deepEqual(Object.keys(compute({ ...valid, psa: Number.MIN_VALUE })), [
    "Error",
  ]);
});
