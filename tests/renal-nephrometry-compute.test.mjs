import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RenalNephrometry } from "../src/components/calculators/RenalNephrometry.jsx";

const { compute } = RenalNephrometry;
const { testCases } = JSON.parse(
  readFileSync(
    new URL("./fixtures/renal-nephrometry-test-cases.json", import.meta.url),
  ),
);
const baseline = testCases[0].inputs;

test("all cited fixtures retain their component scores, suffixes and complexity", () => {
  for (const { inputs, expected } of testCases) {
    const result = compute(inputs);
    assert.equal(result["Total Score"], expected.totalScore);
    assert.equal(result.Complexity, expected.complexity);
    const { R, E, N, L } = expected.scoreBreakdown;
    assert.equal(result.Points, `R ${R}, E ${E}, N ${N}, L ${L}`);
    assert.doesNotMatch(
      result.Interpretation,
      /%|success rate|fold higher|candidate/i,
    );
  }
});

test("orientation must be assessed even when there is no predominant side", () => {
  const unassessed = compute({ ...baseline, anterior: "" });
  assert.deepEqual(Object.keys(unassessed), ["Error"]);
  assert.match(unassessed.Error, /coronal plane/);
  const assessed = compute({ ...baseline, anterior: "Neither/Indeterminate" });
  assert.equal(assessed["Total Score"], "4x");
  assert.match(assessed.Descriptors, /no predominant anterior or posterior position \(x\)/i);
});

// Kutikov and Uzzo, plus AJR.11.8355 Table 1 and Figure 7. A and h are descriptors.
test("the 81 component combinations cover all totals and six descriptor combinations", () => {
  const expectedClass = [
    "Low",
    "Low",
    "Low",
    "Moderate",
    "Moderate",
    "Moderate",
    "High",
    "High",
    "High",
  ];
  for (let n = 0; n < 81; n++) {
    const [r, e, d, l] = n.toString(3).padStart(4, "0").split("").map(Number);
    const anatomy = {
      radius: [4, 4.01, 7][r],
      exophytic: [">=50", "<50", "endophytic"][e],
      nearness: [">=7", "4-7", "<=4"][d],
      polar: ["above/below", "crosses", "central"][l],
    };
    for (const [anterior, suffix] of [
      ["Anterior", "a"],
      ["Posterior", "p"],
      ["Neither/Indeterminate", "x"],
    ]) {
      for (const hilar of ["yes", "no"]) {
        const result = compute({ ...anatomy, anterior, hilar });
        const score = r + e + d + l + 4;
        assert.equal(
          result["Total Score"],
          `${score}${suffix}${hilar === "yes" ? "h" : ""}`,
        );
        assert.equal(
          result.Complexity,
          expectedClass[score - 4] + " complexity",
        );
      }
    }
  }
});

test("diameter uses open endpoints for the middle band", () => {
  for (const [radius, total] of [
    [0.1, 4],
    ["4.000", 4],
    [4.0001, 5],
    ["6.999", 5],
    ["4.0000000000000001", 5],
    ["6.9999999999999999", 5],
    [7, 6],
    [7.1, 6],
  ]) {
    assert.equal(compute({ ...baseline, radius })["Total Score"], total + "a");
  }
});

test("diameter rejects raw comma and unfinished decimal entries", () => {
  for (const radius of ["1,7", "4.", ".", "1e", "1 7", "1\u00a07"]) {
    assert.deepEqual(Object.keys(compute({ ...baseline, radius })), ["Error"]);
  }
});

test("diameter metadata keeps decimal entry accessible and constrained", () => {
  const radius = RenalNephrometry.fields.find((field) => field.id === "radius");
  assert.equal(radius.type, "text");
  assert.equal(radius.inputMode, "decimal");
  assert.equal(radius.required, true);
});

test("incomplete examinations and invalid diameters never receive a score", () => {
  const invalid = [null, undefined, "", " ", "unknown", {}, [], true, false];
  for (const field of Object.keys(baseline)) {
    for (const value of invalid)
      assert.deepEqual(Object.keys(compute({ ...baseline, [field]: value })), [
        "Error",
      ]);
  }
  for (const radius of [
    0,
    -2,
    NaN,
    Infinity,
    "Infinity",
    "2cm",
    "0x4",
    "2.5.0",
    "1e999",
  ]) {
    assert.deepEqual(Object.keys(compute({ ...baseline, radius })), ["Error"]);
  }
  assert.deepEqual(Object.keys(compute({})), ["Error"]);
});
