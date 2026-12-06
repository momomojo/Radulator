import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assessNonSimpleUltrasound } from "../src/components/calculators/orads-nonsimple-ultrasound.js";

const fixtures = JSON.parse(await readFile(new URL("./fixtures/orads-nonsimple-ultrasound.json", import.meta.url), "utf8"));
test("non-simple ultrasound retains the expected findings, category and management for each clinical record", () => {
  for (const { id, inputs, expect } of fixtures) {
    const result = assessNonSimpleUltrasound(inputs, { applicable: true });
    assert.equal(Object.hasOwn(result, "Error"), !expect.noError, id);
    for (const field of expect.fields) {
      assert.ok(Object.hasOwn(result, field.key), id + " missing " + field.key);
      if ("equals" in field) assert.equal(result[field.key], field.equals, id);
      if ("includes" in field) assert.ok(result[field.key].includes(field.includes), id + ": " + field.key);
    }
  }
});

test("MRI and both current and historical simple cyst entries stay with their own pathways", () => {
  for (const [modality, us_finding] of [["mri", "unilocular"], ["us", "simple_cyst"], ["us", "simple_ovarian_cyst"]]) {
    for (const applicable of [true, false, undefined]) {
      assert.equal(assessNonSimpleUltrasound({ modality, us_finding, study_complete: "yes", us_size: 10, us_peritoneal_nodules: "unexplained" }, { applicable }), null);
    }
  }
});

test("eligibility is independent of suspicious morphology and the two peritoneal observations", () => {
  const input = { modality: "us", study_complete: "yes", us_finding: "unilocular", us_solid_component: "qualified_pp_4_plus", us_peritoneal_nodules: "unexplained" };
  for (const applicable of [false, undefined]) {
    const result = assessNonSimpleUltrasound(input, { applicable });
    assert.equal(result["O-RADS Category"], undefined);
    assert.equal(result["Malignancy Risk"], undefined);
    assert.match(result["Peritoneal findings"], /nodules with no other identified cause/i);
  }
  assert.match(assessNonSimpleUltrasound(input, { applicable: true })["O-RADS Category"], /US 5/);
});
