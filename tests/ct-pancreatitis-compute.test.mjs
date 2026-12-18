import assert from "node:assert/strict";
import test from "node:test";
import { CTPancreatitis } from "../src/components/calculators/CTPancreatitis.jsx";

const { compute } = CTPancreatitis;
function score(grade, necrosis, inflammation, complications) {
  return compute({
    balthazar_grade: grade,
    necrosis_extent: necrosis,
    modified_inflammation: inflammation,
    extrapancreatic: complications,
  });
}

// Ortiz Morales et al., Radiología 2019, p. 460, Tables 5–6. Exact 30%
// contributes four points to the original and two to the modified score.
const cases = [
  ["A", "none", "normal", "none", "0/10 Mild", "0/10 Mild"],
  ["B", "none", "abnormal", "none", "1/10 Mild", "2/10 Mild"],
  ["B", "under30", "abnormal", "none", "3/10 Mild", "4/10 Moderate"],
  ["C", "under30", "abnormal", "one_or_more", "4/10 Moderate", "6/10 Moderate"],
  ["C", "exact30", "abnormal", "none", "6/10 Moderate", "4/10 Moderate"],
  ["C", "through50", "abnormal", "none", "6/10 Moderate", "6/10 Moderate"],
  ["C", "none", "collection", "none", "2/10 Mild", "4/10 Moderate"],
  ["D", "none", "collection", "none", "3/10 Mild", "4/10 Moderate"],
  ["D", "through50", "collection", "none", "7/10 Severe", "8/10 Severe"],
  ["E", "over50", "collection", "one_or_more", "10/10 Severe", "10/10 Severe"],
  ["E", "over50", "abnormal", "none", "10/10 Severe", "6/10 Moderate"],
];
for (const [
  grade,
  necrosis,
  inflammation,
  extra,
  original,
  modified,
] of cases) {
  test(`${grade} / ${necrosis} / ${inflammation} / ${extra}`, () => {
    const result = score(grade, necrosis, inflammation, extra);
    assert.equal(result["CT Severity Index (CTSI)"], original);
    assert.equal(result["Modified CTSI"], modified);
    assert.match(result.Interpretation, /organ failure/);
    assert.doesNotMatch(
      JSON.stringify(result),
      /Revised Atlanta Classification|Mortality Risk|Morbidity Risk|admission|persistent organ failure likely/,
    );
  });
}

test("incomplete modified inputs never become an implicit negative", () => {
  for (const value of ["", undefined, "unknown", "unrecognized", "__proto__"]) {
    for (const result of [
      score("C", "under30", "abnormal", value),
      score("C", "under30", value, "none"),
    ]) {
      assert.equal(result["CT Severity Index (CTSI)"], "4/10 Moderate");
      assert.match(result["Modified CTSI"], /Not scored/);
      assert.doesNotMatch(result["Modified CTSI"], /\/10/);
    }
  }
});

test("ambiguous old 30% band, unassessable necrosis and contradictions withhold scores", () => {
  for (const result of [
    compute({}),
    score("__proto__", "none"),
    score("A", "exact30"),
    score("A", "none", "abnormal", "none"),
    score("B", "none", "collection", "none"),
    score("C", "30", "abnormal", "one_or_more"),
    score("C", "50", "abnormal", "none"),
    score("C", "unknown", "abnormal", "none"),
    score("C", "none", "normal", "none"),
    score("D", "none", "abnormal", "none"),
    score("E", "over50", "normal", "one_or_more"),
  ]) {
    assert.ok(result.Error);
    assert.equal(Object.keys(result).length, 1);
  }
});
