import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MilanCriteria } from "../src/components/calculators/MilanCriteria.jsx";

const { testCases } = JSON.parse(readFileSync(new URL("./fixtures/milan-criteria-test-data.json", import.meta.url)));
const one = { tumorCount: "1", tumor1Size: "2", macrovascularInvasion: "no", extrahepaticDisease: "no" };
const three = { ...one, tumorCount: "3", tumor1Size: "4.48", tumor2Size: "2.97", tumor3Size: "0.55" };

test("independent Milan and UCSF comparisons preserve known exclusions and distinguish missing staging", () => {
  for (const { inputs, milan, ucsf } of testCases) {
    const result = MilanCriteria.compute(inputs);
    assert.equal(result["Milan Criteria"]?.split(" ")[0], milan, JSON.stringify(inputs));
    assert.equal(result["UCSF Criteria"]?.split(" ")[0], ucsf, JSON.stringify(inputs));
    assert.doesNotMatch(JSON.stringify(result), /ELIGIBLE|absolute contraindication|survival|Expected Outcomes/i);
  }
});

test("hidden tumors cannot alter the criteria or reported measurements", () => {
  const stale = { ...one, tumor2Size: "6", tumor3Size: "2" };
  assert.deepEqual(MilanCriteria.compute(stale), MilanCriteria.compute(one));
  const two = MilanCriteria.compute({ ...stale, tumorCount: "2", tumor2Size: "3", tumor3Size: "6" });
  assert.equal(two["Largest Tumor Diameter"], "3.0 cm");
  assert.equal(two["Total Tumor Diameter"], "5.0 cm");
  const four = MilanCriteria.compute({ ...stale, tumorCount: "4 or more" });
  assert.equal(four["Total Tumor Diameter"], undefined);
  assert.equal(four["Largest Tumor Diameter"], undefined);
});

test("an exact 8 cm total qualifies even when the binary floating sum would exceed the boundary", () => {
  const at = MilanCriteria.compute(three);
  assert.equal(at["Total Tumor Diameter"], "8.0 cm");
  assert.equal(at["UCSF Criteria"], "WITHIN CRITERIA");
  const above = MilanCriteria.compute({ ...three, tumor3Size: "0.56" });
  assert.equal(above["Total Tumor Diameter"], "8.01 cm");
  assert.equal(above["UCSF Criteria"], "BEYOND CRITERIA");
  const single = MilanCriteria.compute({ ...one, tumor1Size: "5.01" });
  assert.equal(single["Largest Tumor Diameter"], "5.01 cm");
  assert.equal(single["Milan Criteria"], "BEYOND CRITERIA");
});

test("measurement fields preserve raw decimal edits and reject ambiguous or unfinished text", () => {
  for (const id of ["tumor1Size", "tumor2Size", "tumor3Size"]) {
    const field = MilanCriteria.fields.find(entry => entry.id === id);
    assert.equal(field.type, "text");
    assert.equal(field.inputMode, "decimal");
  }

  for (const tumor1Size of ["1,7", "1.", ".", "1e2", "1 7", "1." + "0".repeat(128)]) {
    const result = MilanCriteria.compute({ ...one, tumor1Size });
    assert.match(result.Error, /positive diameter for the first tumor/i, tumor1Size);
  }

  const valid = MilanCriteria.compute({ ...one, tumor1Size: "1.7" });
  assert.equal(valid["Largest Tumor Diameter"], "1.7 cm");
  assert.equal(valid["Milan Criteria"], "WITHIN CRITERIA");
});

test("clinical diameter boundaries remain inclusive without rounding the comparison", () => {
  const milanAt = MilanCriteria.compute({ ...one, tumor1Size: "5" });
  const milanAbove = MilanCriteria.compute({ ...one, tumor1Size: "5.01" });
  assert.equal(milanAt["Milan Criteria"], "WITHIN CRITERIA");
  assert.equal(milanAbove["Milan Criteria"], "BEYOND CRITERIA");

  const ucsfAt = MilanCriteria.compute({ ...one, tumor1Size: "6.5" });
  const ucsfAbove = MilanCriteria.compute({ ...one, tumor1Size: "6.51" });
  assert.equal(ucsfAt["UCSF Criteria"], "WITHIN CRITERIA");
  assert.equal(ucsfAbove["UCSF Criteria"], "BEYOND CRITERIA");
});

test("subcentimeter entries retain historical upper-limit comparisons and scope note", () => {
  const result = MilanCriteria.compute({ ...one, tumor1Size: "0.9" });
  assert.equal(result["Largest Tumor Diameter"], "0.9 cm");
  assert.equal(result["Milan Criteria"], "WITHIN CRITERIA");
  assert.equal(result["UCSF Criteria"], "WITHIN CRITERIA");
  assert.match(MilanCriteria.info.text, /historical criteria set upper limits/);
  assert.match(result.Scope, /AASLD \(2023\) describes a minimum of 1 cm per lesion for Milan transplant selection/);
  assert.match(result.Scope, /subcentimeter tumor can meet these limits here/);
  for (const text of [MilanCriteria.info.text, result.Scope]) {
    assert.match(text, /Use pretreatment HCC measurements/);
    assert.match(text, /Assess treated lesions and downstaging separately/);
  }
});

test("an unordered lesion series is invariant under permutation", () => {
  const shuffled = { ...three, tumor1Size: "0.55", tumor2Size: "4.48", tumor3Size: "2.97" };
  assert.deepEqual(MilanCriteria.compute(three), MilanCriteria.compute(shuffled));
});

test("incomplete and unrecognized input cannot generate a report", () => {
  for (const change of [
    { tumorCount: "0" }, { tumorCount: "3.5" }, { tumorCount: "4" }, { tumor1Size: "5cm" },
    { tumor2Size: -2 }, { tumor3Size: 0 }, { tumor3Size: Infinity }, { tumor1Size: [2] },
    { tumor1Size: "" }, { macrovascularInvasion: "true" }, { extrahepaticDisease: "unclear" },
  ]) assert.deepEqual(Object.keys(MilanCriteria.compute({ ...three, ...change })), ["Error"]);
});
