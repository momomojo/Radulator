import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SpleenSizeULN } from "../src/components/calculators/SpleenSizeULN.jsx";

const { estimates, outside, splenoCalc } = JSON.parse(readFileSync(new URL("./fixtures/spleen-size-test-data.json", import.meta.url)));

test("both published height intervals use the SplenoCalc 95th percentile equations", () => {
  for (const [gender, [min, max, a, b, c, d]] of Object.entries(splenoCalc.groups)) {
    // Work in tenths of a cm with integer coefficients to check rounding independently.
    for (let mm = min * 10; mm <= max * 10; mm++) {
      const height = mm / 10;
      const result = SpleenSizeULN.compute({ gender, height });
      const tenths = Math.floor((a * mm + b * 10 + 5000) / 10000);
      const volume = Math.floor((c * mm + d * 10 + 50000) / 100000);
      assert.equal(result["Length ULN"], (tenths / 10).toFixed(1) + " cm", gender + " " + height);
      assert.equal(result["Volume ULN"], volume + " cm³", gender + " " + height);
    }
  }
});

test("preserve in-domain estimates at both limits and across both study groups", () => {
  for (const [gender, height, length, volume] of estimates) {
    const result = SpleenSizeULN.compute({ gender, height });
    assert.equal(result["Length ULN"], length + " cm");
    assert.equal(result["Volume ULN"], volume + " cm³");
    assert.match(result.Reference, /95th percentile/);
    assert.match(result.Reference, /SplenoCalc.*height ranges.*Chow/i);
    assert.doesNotMatch(JSON.stringify(result), /should not exceed|within 95%/i);
  }
});

test("Chow 2016 reference ranges do not extrapolate outside the published heights", () => {
  for (const [gender, heights] of Object.entries(outside)) {
    for (const height of heights) {
      const result = SpleenSizeULN.compute({ gender, height });
      assert.deepEqual(Object.keys(result), ["Error"]);
      assert.match(result.Error, gender === "male" ? /165–199 cm/ : /155–179 cm/);
    }
  }
});

test("unanswered, malformed and unrecognized values cannot produce a report", () => {
  for (const gender of ["", "unknown", "F", null, undefined, ["female"], "toString"]) {
    assert.deepEqual(Object.keys(SpleenSizeULN.compute({ gender, height: 170 })), ["Error"]);
  }
  for (const height of [
    "",
    " ",
    "-",
    ".",
    "170.",
    "170cm",
    "170,5",
    "17e1",
    Infinity,
    NaN,
    [170],
    null,
    undefined,
  ]) {
    assert.deepEqual(Object.keys(SpleenSizeULN.compute({ gender: "female", height })), ["Error"]);
  }
});

test("height uses raw decimal validation without changing valid study estimates", () => {
  const heightField = SpleenSizeULN.fields.find((field) => field.id === "height");
  assert.equal(heightField.type, "text");
  assert.equal(heightField.inputMode, "decimal");
  assert.match(heightField.subLabel, /period for decimals/i);

  const valid = SpleenSizeULN.compute({
    gender: "female",
    height: "167.500000000000",
  });
  assert.equal(valid["Length ULN"], "12.3 cm");
  assert.equal(valid["Volume ULN"], "250 cm³");

  for (const [gender, height] of [
    ["female", "154.999999999999"],
    ["female", "179.000000000001"],
    ["male", "164.999999999999"],
    ["male", "199.000000000001"],
  ]) {
    const result = SpleenSizeULN.compute({ gender, height });
    assert.match(result.Error, /reference covers heights/i);
  }

  for (const height of ["167.5000000000000", "167.50000000000001"]) {
    const result = SpleenSizeULN.compute({ gender: "female", height });
    assert.match(result.Error, /15 significant digits/i);
  }
});
