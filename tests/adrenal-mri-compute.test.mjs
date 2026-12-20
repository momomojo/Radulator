import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AdrenalMRICSI } from "../src/components/calculators/AdrenalMRICSI.jsx";
const { compute } = AdrenalMRICSI;
const base = { a_ip: 200, a_op: 167, s_ip: 100, s_op: 100, scope: "confirmed" };
const check = (changes) => compute({ ...base, ...changes });
const { testCases } = JSON.parse(
  readFileSync(
    new URL("./fixtures/adrenal-mri-csi-test-data.json", import.meta.url),
  ),
);

test("retained numerical cases and invalid reference signals use the ratio of signals remaining", () => {
  for (const { inputs, expected } of testCases) {
    const result = compute(inputs);
    if (expected.error) {
      assert.ok(result.Error);
      continue;
    }
    for (const [key, value] of Object.entries(expected))
      assert.equal(result[key], value);
    assert.match(result.Interpretation, /Measurements only/);
    assert.equal(result._severity, "info");
  }
});

test("strict boundaries, discordant indices and concordant indices", () => {
  for (const [a_op, pattern] of [
    [167, /Equality/],
    [167.001, /displayed precision/],
    [142, /Equality/],
    [150, /Discordant/],
    [175, /Neither/],
    [130, /Both study/],
    [0, /zero/i],
  ]) {
    assert.match(check({ a_op }).Interpretation, pattern);
  }
  assert.match(check({ a_op: 170, s_op: 150 }).Interpretation, /Discordant/);
  assert.equal(check({})["Adrenal‑to‑Spleen CSI Ratio"], "0.835");
  assert.equal(check({})["Signal Intensity Index (%)"], "16.5");
  assert.match(
    check({ a_op: 100, s_ip: 50, s_op: 75 }).Interpretation,
    /Both study/,
  );
});

test("a cutoff at display precision preserves the independent comparison", () => {
  for (const [inputs, definite] of [
    [{ a_op: 142 }, /index meets its study criterion/],
    [{ a_op: 142.001 }, /index meets its study criterion/],
    [{ s_ip: 80 }, /ratio meets its study criterion/],
    [{ a_op: 166.999 }, /ratio does not meet its study criterion/],
    [{ a_op: 177.5, s_ip: 80 }, /index does not meet its study criterion/],
  ]) {
    const { Interpretation } = check(inputs);
    assert.match(Interpretation, /displayed precision/);
    assert.match(Interpretation, definite);
    assert.doesNotMatch(Interpretation, /Both study criteria|Discordant measurements/);
  }
  const both = check({ s_ip: 142, s_op: 167 }).Interpretation;
  assert.match(both, /index matches its cutoff.*ratio matches its cutoff/);
  assert.doesNotMatch(both, /meets its study criterion/);
});

test("rejects precision loss in either normalized signal or in the final ratio", () => {
  for (const [s_ip, s_op] of [
    [1e74, 1e74],
    [1e74, 1],
    [1, 1e74],
  ]) {
    const result = check({ a_ip: 8e-250, a_op: 6e-250, s_ip, s_op });
    assert.match(result.Error, /cannot be represented reliably/);
    assert.equal(result.Interpretation, undefined);
  }
  // Both individual quotients can be normal while their ratio is subnormal.
  assert.ok(check({ a_ip: 1e200, a_op: 1e-120, s_ip: 1, s_op: 1 }).Error);
});

test("restricts context and blocks false zero from underflow", () => {
  for (const scope of [undefined, "other", "3T", "invalid", true]) {
    assert.match(
      check({ a_op: 100, scope }).Interpretation,
      /Measurements only/,
    );
  }
  assert.ok(check({ scope: "heterogeneous" }).Error);
  // Subnormal rounding collapses these unequal signals to the same number.
  assert.ok(check({ a_ip: "1e-323", a_op: "7.5e-324", s_ip: 1, s_op: 1 }).Error);
  assert.ok(check({ a_op: "1e-999" }).Error);
  assert.ok(check({ a_op: 1e-320, s_op: 1e308 }).Error);
  assert.ok(check({ a_op: 1e-300, s_ip: 1e-250 }).Error);
});

test("raw decimal entry rejects comma ambiguity and retains sign validation", () => {
  for (const field of AdrenalMRICSI.fields.filter((item) => item.type === "text")) {
    assert.equal(field.inputMode, "decimal");
  }

  const valid = check({ a_ip: "200.5", a_op: "167.1" });
  assert.equal(valid["Signal Intensity Index (%)"], "16.66");

  for (const raw of ["1,7", "17.", "-", "Infinity"]) {
    const result = check({ a_op: raw });
    assert.match(result.Error, /period for decimals/i);
    assert.doesNotMatch(JSON.stringify(result), /Signal Intensity Index/);
  }

  assert.match(check({ a_op: "-1.7" }).Error, /cannot be negative/i);
});
