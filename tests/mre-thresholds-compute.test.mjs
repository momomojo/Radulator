import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MRElastography as mre } from "../src/components/calculators/MRElastography.jsx";

// Cunha et al., Radiology 2024, doi:10.1148/radiol.231220. The text describes
// a four-section exam. Entered pairs alone cannot establish technical adequacy.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC10982829/#sec6
// Fig 1, representative sampling and area weighting per the caption.
// https://cdn.ncbi.nlm.nih.gov/pmc/blobs/b377/10982829/2145a2cfd303/radiol.231220.fig1.jpg
// Fig 3, dotted lines are inclusive cutoffs for most etiologies.
// https://cdn.ncbi.nlm.nih.gov/pmc/blobs/b377/10982829/a92e77519715/radiol.231220.fig3.jpg
// Table 1, hardware setup (standard 60 Hz), inflammation, cholestasis and congestion.
// https://cdn.ncbi.nlm.nih.gov/pmc/blobs/b377/10982829/c627e0dfe99f/radiol.231220.tbl1.jpg
const single = { frequency: "60", roi1_kpa: "4", roi1_area: "20" };

function hold(input) {
  const result = mre.compute(input);
  assert.deepEqual(Object.keys(result), ["Error"]);
  assert.match(result.Error, /\S/);
  assert.equal(mre.inputIssue(input), result.Error);
}

test("consensus thresholds are inclusive and use the unrounded 60 Hz mean", () => {
  for (const [kpa, expected] of [
    ["2.999", /below/i], ["3", /≥F1/], ["3.001", /≥F1/],
    ["3.499", /≥F1/], ["3.5", /≥F2/], ["3.501", /≥F2/],
    ["3.999", /≥F2/], ["4", /≥F3/], ["4.001", /≥F3/],
    ["4.999", /≥F3/], ["5", /F4/], ["5.001", /F4/],
  ]) {
    const result = mre.compute({ ...single, roi1_kpa: kpa });
    assert.match(result.Interpretation, expected, kpa);
    assert.doesNotMatch(result.Interpretation, /normal|likely|ruled out/i);
    if (kpa.endsWith("99")) assert.match(result.Precision, /below/i);
  }
});

test("classifies decimal area weights without floating-point boundary errors", () => {
  for (const [roi_csv, mean, category] of [
    ["2.8,0.1\n3.1,0.2", "3.00", /≥F1/],
    ["3;30\n5;10", "3.50", /≥F2/],
    ["3.8,0.1\n4.1,0.2", "4.00", /≥F3/],
    ["3.8,0.1000001\n4.1,0.2", "4.00", /≥F2/],
    ["4.8,0.1\n5.1,0.2", "5.00", /F4/],
  ]) {
    const result = mre.compute({ frequency: "60", roi_csv });
    assert.equal(result["Area-weighted Mean (kPa)"], mean);
    assert.match(result.Interpretation, category);
  }
});

test("a missing or nonstandard frequency supplies arithmetic only, with no conversion factors", () => {
  for (const frequency of [undefined, "", "40", "50", "90", "Other"]) {
    const input = { ...single, frequency, frequency_other: "75" };
    const result = mre.compute(input);
    assert.equal(result["Area-weighted Mean (kPa)"], "4.00");
    assert.match(result.Interpretation, /no fibrosis threshold/i);
    assert.doesNotMatch(JSON.stringify(result), /F[0-4]|cirrhosis|likely|normal limits/i);
  }
  assert.match(mre.compute({ ...single, frequency_other: "90" }).Interpretation, /≥F3/);
  assert.match(mre.compute({ ...single, frequency: "Other", frequency_other: "60.0" }).Interpretation, /≥F3/);
  for (const frequency_other of ["", "60Hz", "-60", null, "Infinity"]) {
    hold({ ...single, frequency: "Other", frequency_other });
  }
  for (const frequency of ["unknown", "60Hz", "60.2", [], false]) hold({ ...single, frequency });
});

test("invalid, incomplete and extra cells block the entire exam", () => {
  for (const input of [null, {}, [], { roi_csv: "," }, { roi_rows: [null] }]) hold(input);
  for (const roi_csv of ["invalid", "4,", ",22", "2,8,50,0", "4,10,20", "3,,50", "3;4;", "0,2", "3,0"]) {
    hold({ ...single, roi_csv });
  }
  for (const bad of ["", "0", "3 kPa", "-3", Infinity, "1e999", false, {}, []]) {
    hold({ ...single, roi3_kpa: bad, roi3_area: "2" });
    hold({ ...single, roi_rows: [{ kpa: "2.3", area: bad }] });
  }
  hold({ ...single, roi2_kpa: "5" });
  hold({ ...single, roi_rows: [{ area: "5" }] });
});

test("semicolon decimal commas, blank rows and mixed sources are understood consistently", () => {
  const input = {
    frequency: "60", roi1_kpa: "3", roi1_area: "10",
    roi_csv: "3,0; 10,0\n\n4,0;10,0", roi_rows: [{ kpa: "", area: "" }, { kpa: "4,0", area: "10" }],
  };
  assert.equal(mre.inputIssue(input), "");
  const result = mre.compute(input);
  assert.equal(result["Area-weighted Mean (kPa)"], "3.50");
  assert.equal(result["Total Area (cm²)"], "40.00");
  assert.equal(result["ROIs Used"], "4 valid ROIs");
  assert.match(result.Interpretation, /≥F2/);
  for (const text of [/LI-RADS/, /SAR/, /2024/, /inflammation/i, /congestion/i, /cholestasis/i]) {
    assert.match(result.Notes, text);
  }
});

test("semicolon decimal commas require an explicit leading zero", () => {
  const accepted = { frequency: "60", roi_csv: "5;0,10" };
  assert.equal(mre.inputIssue(accepted), "");
  assert.equal(mre.compute(accepted)["Area-weighted Mean (kPa)"], "5.00");

  const rejected = { frequency: "60", roi_csv: "5;,10" };
  hold(rejected);
  assert.match(mre.inputIssue(rejected), /explicit leading zero/i);
});

test("Figure 1 area weighting uses all four sections before applying Figure 3", () => {
  const result = mre.compute({ frequency: "60", roi_csv: "3;30\n5;10\n3;15\n5;5" });
  // Equal section weights would give 4.00. The measured areas give 210/60.
  assert.equal(result["Area-weighted Mean (kPa)"], "3.50");
  assert.match(result.Interpretation, /≥F2/);
  assert.match(result.Notes, /complete.*sampling.*four sections/);
  assert.match(result.Notes, /Inflammation.*obstructive cholestasis.*venous congestion/);
});

test("comma-only integer pairs need an unambiguous column separator", () => {
  for (const roi_csv of ["5,9", "5,9\n4,9", " 5, 9 ", "3.5,20\r\n5,9"]) {
    const input = { frequency: "60", roi_csv };
    hold(input);
    hold({ ...single, roi_csv });
    assert.match(mre.inputIssue(input), /decimal comma.*semicolon/i);
  }
  for (const roi_csv of ["5;9\n4;9", "5\t9\n4\t9", "5.0,9\n4.0,9"]) {
    const result = mre.compute({ frequency: "60", roi_csv });
    assert.equal(result["Area-weighted Mean (kPa)"], "4.50");
    assert.equal(result["Total Area (cm²)"], "18.00");
    assert.match(result.Interpretation, /≥F3/);
  }
});

test("pasted ROI rows keep one delimiter format and preserve TSV empty cells", () => {
  for (const [roi_csv, expectedMean] of [
    ["4.9,20\n5.9,9", "5.21"],
    ["5.9,9\n4.9,20", "5.21"],
    ["4,9;20\n5,9;9", "5.21"],
    ["5,9;9\n4,9;20", "5.21"],
    ["4.5\t20\n6\t10", "5.00"],
    ["6\t10\n4.5\t20", "5.00"],
    ["4,5\t20\n6\t10", "5.00"],
    ["4.5  20\n6  10", "5.00"],
  ]) {
    const result = mre.compute({ frequency: "60", roi_csv });
    assert.equal(result["Area-weighted Mean (kPa)"], expectedMean, roi_csv);
  }

  for (const [roi_csv, line] of [
    ["4,9;20\n5,9", 2],
    ["5.9,9\n4,9;20", 2],
    ["4.5\t20\n6\t\t10", 2],
    ["4.5\t20\n\t6\t10", 2],
    ["4.5\t20\n6\t10\t", 2],
    ["4.5\t20\n6\t,10", 2],
    ["6\t\t10\n4.5\t20", 1],
    ["4.5\t20\n6 10", 2],
    ["4.5,20\n6;10", 2],
  ]) {
    const input = { frequency: "60", roi_csv };
    hold(input);
    assert.match(mre.inputIssue(input), new RegExp(`CSV line ${line}`), roi_csv);
  }
});

test("editable measurements preserve decimal commas for calculator validation", () => {
  const result = mre.compute({
    frequency: "60",
    roi1_kpa: "3,5",
    roi1_area: "10",
    roi_csv: "4;20",
  });
  assert.equal(result["Area-weighted Mean (kPa)"], "3.83");
  assert.match(result.Interpretation, /≥F2/);
});

test("multiline numeric-field paste stays invalid instead of dropping unselected digits", () => {
  const input = {
    frequency: "60",
    roi1_kpa: "3,5\n4,20",
    roi1_area: "10",
  };
  assert.match(mre.inputIssue(input), /positive decimal values/i);
  hold(input);
});

test("the 20 documented cases reproduce independent expected means and threshold bands", () => {
  const path = new URL("./fixtures/mr-elastography-test-data.json", import.meta.url);
  for (const { testName, inputs, expectedOutputs } of JSON.parse(readFileSync(path)).testCases) {
    const result = mre.compute(inputs);
    for (const [key, expected] of Object.entries(expectedOutputs)) {
      if (key === "Interpretation" || key === "Error") assert.ok(result[key].includes(expected), testName);
      else assert.equal(result[key], expected, testName + " " + key);
    }
  }
});
