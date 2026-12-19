import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ChildPugh } from "../src/components/calculators/ChildPugh.jsx";

const examples = JSON.parse(readFileSync(new URL("./fixtures/child-pugh-test-data.json", import.meta.url)));
const base = { bilirubin: "1.99", albumin: "3.51", inr: "1.69", ascites: "none", encephalopathy: "none" };

test("all five components are present and independently scored before assigning a class", () => {
  for (const { name, inputs, points, total, grade } of examples.testCases) {
    const result = ChildPugh.compute(inputs);
    const labels = ["Bilirubin", "Albumin", "INR", "Ascites", "Encephalopathy"];
    labels.forEach((key, index) => assert.match(result[key], new RegExp(`→ ${points[index]} point`), name));
    assert.equal(result["Total Score"], `${total} points`, name);
    assert.equal(result["Child-Pugh Class"], grade, name);
    assert.doesNotMatch(JSON.stringify(result), /Mortality|%|well-compensated/i);
  }
});

test("incomplete, zero, negative, malformed and unlisted inputs cannot receive a score", () => {
  for (const { inputs } of examples.validationCases) {
    assert.deepEqual(Object.keys(ChildPugh.compute(inputs)), ["Error"]);
  }
  for (const bad of [
    { inr: "0" }, { albumin: "0" }, { albumin: -1 }, { inr: -1 },
    { albumin: "4 g" }, { bilirubin: "1.99abc" }, { inr: Infinity },
    { inr: "1,7" }, { albumin: "2,7" }, { bilirubin: "1,9" },
    { inr: [1] }, { ascites: "unknown" }, { encephalopathy: "toString" },
  ]) {
    assert.deepEqual(Object.keys(ChildPugh.compute({ ...base, ...bad })), ["Error"]);
  }
});

test("retain entered precision on both sides of the published cutoffs", () => {
  const result = ChildPugh.compute(base);
  assert.equal(result.Bilirubin, "1.99 mg/dL → 1 point");
  assert.equal(result.Albumin, "3.51 g/dL → 1 point");
  assert.equal(result.INR, "1.69 → 1 point");
  assert.equal(ChildPugh.compute({ ...base, encephalopathy: "grade1-2" }).Encephalopathy, "Grade I–II → 2 points");
  assert.equal(ChildPugh.compute({ ...base, inr: "2.20" }).INR, "2.20 → 2 points");
  assert.equal(ChildPugh.compute({ ...base, inr: "2.21" }).INR, "2.21 → 3 points");
});

test("class A alone cannot establish compensation or personal surgical risk", () => {
  for (const finding of [{ ascites: "slight" }, { encephalopathy: "grade1-2" }]) {
    const result = ChildPugh.compute({ ...base, ...finding });
    assert.equal(result["Child-Pugh Class"], "A");
    assert.match(result["Clinical Context"], /decompensation/);
    assert.equal(result._severity, "warning");
    assert.doesNotMatch(JSON.stringify(result), /well-compensated|%/i);
  }
});

test("a rounded floating-point value cannot silently move a lab across a scoring boundary", () => {
  for (const input of [
    { bilirubin: "1.99999999999999999" }, { bilirubin: "3.00000000000000001" },
    { albumin: "2.79999999999999999" }, { albumin: "3.50000000000000001" },
    { inr: "1.69999999999999999" }, { inr: "2.20000000000000001" },
  ]) {
    const result = ChildPugh.compute({ ...base, ...input });
    assert.deepEqual(Object.keys(result), ["Error"]);
    assert.match(result.Error, /significant digits/);
  }
  const exact = ChildPugh.compute({ ...base, inr: "2.20000000000000000" });
  assert.equal(exact.INR, "2.20000000000000000 → 2 points");
});

test("the grade-based variant distinguishes medication-suppressed encephalopathy conventions", () => {
  const inputs = { ...base, bilirubin: "2.5", albumin: "4.0", inr: "1.2" };
  const absent = ChildPugh.compute(inputs);
  assert.equal(absent["Total Score"], "6 points");
  assert.equal(absent["Child-Pugh Class"], "A");
  assert.match(absent["Encephalopathy Convention"], /medication-suppressed.*2 points.*refractory.*3/i);
  const mild = ChildPugh.compute({ ...inputs, encephalopathy: "grade1-2" });
  assert.equal(mild["Total Score"], "7 points");
  assert.equal(mild["Child-Pugh Class"], "B");
});
