import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AdrenalCTWashout } from "../src/components/calculators/AdrenalCTWashout.jsx";
const { compute } = AdrenalCTWashout;
const base = { unenh: 20, portal: 100, delayed: 40, scope: "confirmed" };
const check = (changes) => compute({ ...base, ...changes });
const { testCases } = JSON.parse(
  readFileSync(
    new URL("./fixtures/adrenal-ct-washout-test-data.json", import.meta.url),
  ),
);

test("all original vectors calculate washout without inferring a diagnosis from numbers alone", () => {
  for (const { inputs, expected } of testCases) {
    const result = compute(inputs);
    for (const [field, value] of Object.entries(expected))
      assert.equal(result[field], value);
    assert.equal(result._severity, "info");
    assert.doesNotMatch(
      JSON.stringify(result),
      /suggests adrenal adenoma|non.adenoma|favors benign/i,
    );
  }
});

test("nonpositive portal attenuation or absent enhancement cannot produce a meaningful paired estimate", () => {
  for (const values of [
    { unenh: 100, portal: 80, delayed: 100 },
    { unenh: -20, portal: -1 },
    { portal: 20 },
    { portal: 0 },
  ]) {
    assert.deepEqual(Object.keys(check(values)), ["Error"]);
  }
});

test("ESE 2023 Table 4 comparison is scoped, strict and distinguishes low attenuation", () => {
  for (const scope of [undefined, "other", "unknown", false]) {
    assert.match(check({ scope }).Interpretation, /measurements only/i);
  }
  assert.ok(check({ scope: "heterogeneous" }).Error);
  assert.match(check({ unenh: 10 }).Interpretation, /noncontrast/i);
  assert.match(check({ delayed: 42 }).Interpretation, /equality/i);
  assert.match(check({ delayed: 41 }).Interpretation, /above 58%/i);
  assert.match(check({ delayed: 43 }).Interpretation, /below 58%/i);
  for (const delayed of [41.99, 42.01])
    assert.match(check({ delayed }).Interpretation, /precision/);
  for (const delayed of [100, 110])
    assert.match(check({ delayed }).Interpretation, /no attenuation decrease/i);
  assert.match(check({ delayed: 15 }).Interpretation, /below baseline/i);
});

test("limited enhancement prompts review before the percentages and suppresses comparison", () => {
  for (const scope of ["confirmed", "other", undefined]) {
    for (const portal of [21, 29.9, 29.9999]) {
      const result = check({ scope, portal, delayed: 20 });
      assert.equal(result._severity, "warning");
      assert.match(Object.values(result)[0], /under 10 HU/i);
      assert.equal(result["Absolute Washout (%)"], "100.0");
      assert.doesNotMatch(JSON.stringify(result), /58%|favoring benignity/i);
    }
  }
  for (const [unenh, portal] of [[20, 30], [22.3, 32.3], [10.06, 20.06]]) {
    const result = check({ unenh, portal, delayed: unenh });
    assert.match(result.Interpretation, /below 58%/);
  }
  assert.ok(check({ unenh: "1e-999" }).Error);
});

test("raw decimal entry rejects comma ambiguity while preserving signed HU", () => {
  const fields = AdrenalCTWashout.fields.filter((field) => field.id !== "scope");
  for (const field of fields) {
    assert.equal(field.type, "text");
    assert.equal(field.inputMode, "decimal");
  }

  const signed = check({
    scope: "other",
    unenh: "-10.5",
    portal: "20.5",
    delayed: "10.5",
  });
  assert.equal(signed["Absolute Washout (%)"], "32.3");
  assert.equal(signed["Relative Washout (%)"], "48.8");

  for (const raw of ["1,7", "17.", "-", "Infinity"]) {
    const result = check({ unenh: raw });
    assert.match(result.Error, /period for decimals/i);
    assert.doesNotMatch(JSON.stringify(result), /Absolute Washout/);
  }
});

test("a low unenhanced value cannot hide discordant phase measurements", () => {
  for (const [delayed, warning] of [[110, /no attenuation decrease/i], [-30, /below baseline/i]]) {
    const result = check({ unenh: 10, delayed });
    assert.match(result.Interpretation, /noncontrast/i);
    assert.match(result.Interpretation, warning);
    assert.doesNotMatch(result.Interpretation, /above 58%/);
  }
});

test("the conventional HU input range is a software limit", () => {
  for (const key of ["unenh", "portal", "delayed"]) {
    for (const invalid of [-1025, 3072, "1e9"]) {
      const result = check({ [key]: invalid });
      assert.deepEqual(Object.keys(result), ["Error"]);
      assert.match(result.Error, /conventional.*HU/i);
    }
  }
  assert.ok(check({ unenh: -1024, portal: 3071 })["Absolute Washout (%)"]);
});
