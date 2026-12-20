import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import test from "node:test";

const source = readFileSync(new URL("../src/components/calculators/MehranCIN.jsx", import.meta.url), "utf8");
const { MehranCIN } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const calculate = (values = {}) => MehranCIN.compute({ creatinine: "1", contrast_volume: "100", ...values });

test("creatinine-only input does not invent eGFR or a safe contrast maximum", () => {
  const result = calculate();
  assert.equal(result.Error, undefined);
  assert.equal(result["Estimated eGFR"], undefined);
  assert.equal(result["Contrast Limits"], undefined);
  assert.match(result["Renal Input Method"] ?? "", /creatinine/i);
});

test("even severe-risk CHF inputs cannot trigger unsupported treatment prescriptions", () => {
  for (const factors of [{}, { diabetes: true }, { hypotension: true, iabp: true, chf: true, diabetes: true }]) {
    const result = calculate({ egfr: "19", ...factors });
    assert.equal(result.Error, undefined);
    assert.doesNotMatch(JSON.stringify(result), /mL\/kg\/h|prophylactic.*access|hold metformin|ACE inhibitors|Maximum:/i);
    assert.match(result["Prevention Context"] ?? "", /individual.*hydrat|hydrat.*individual/i);
  }
});

test("invalid supplied renal measurements are rejected even if the other method is valid", () => {
  for (const field of ["creatinine", "egfr"]) {
    for (const value of [-1, 0, "1junk", "0x10", "Infinity", "1e309", NaN, true, [], {}, Symbol("x")]) {
      const result = calculate({ creatinine: "1", egfr: "60", [field]: value });
      assert.ok(result.Error, `${field}: ${String(value)}`);
      assert.equal(result["Mehran Score"], undefined);
    }
  }
});

test("raw decimal text is strict and incomplete input cannot fall through to a score", () => {
  for (const field of ["creatinine", "egfr", "contrast_volume"]) {
    const result = calculate({ [field]: "1,7" });
    assert.match(result.Error ?? "", /decimal|period|comma/i, field);
    assert.equal(result["Mehran Score"], undefined);
  }
  const incomplete = calculate({ egfr: "19e" });
  assert.match(incomplete.Error ?? "", /complete|decimal|exponent/i);
  assert.equal(incomplete["Mehran Score"], undefined);
});

test("excess precision cannot cross the renal or volume thresholds", () => {
  for (const [key, raw] of [
    ["creatinine", "1.5000000000000001"],
    ["egfr", "19.9999999999999999"],
    ["contrast_volume", "99.9999999999999999"],
    ["contrast_volume", "1e-999"],
    ["contrast_volume", "1e24"],
    ["egfr", "19."],
  ]) {
    assert.deepEqual(Object.keys(calculate({ [key]: raw })), ["Error"]);
  }
  assert.equal(calculate({ egfr: "1.99e1" })["Mehran Score"], "7 points");
});

test("unknown or invalid contrast volume cannot masquerade as zero", () => {
  for (const contrast_volume of [undefined, null, "", " ", -1, "-100", "100junk", "0x10", true, {}, Infinity]) {
    const result = calculate({ contrast_volume });
    assert.ok(result.Error, String(contrast_volume));
    assert.equal(result["Mehran Score"], undefined);
  }
  const knownZero = calculate({ egfr: "60", contrast_volume: 0 });
  assert.equal(knownZero["Mehran Score"], "0 points");
  assert.match(knownZero["Score Breakdown"], /Contrast volume \(0 mL\): \+0/);
});

test("explicit renal precedence is disclosed without double-counting", () => {
  const one = calculate({ creatinine: "", egfr: "60" });
  const both = calculate({ creatinine: "3", egfr: "60" });
  assert.equal(one.Error, undefined);
  assert.equal(one["Mehran Score"], both["Mehran Score"]);
  assert.match(both["Renal Input Method"] ?? "", /eGFR.*precedence/i);
  assert.equal(calculate({ creatinine: "", egfr: "" })["Mehran Score"], undefined);
});

test("malformed clinical flags do not silently add risk points", () => {
  for (const key of ["hypotension", "iabp", "chf", "age_over_75", "anemia", "diabetes"]) {
    assert.ok(calculate({ [key]: "false" }).Error, key);
    assert.ok(calculate({ [key]: 1 }).Error, key);
  }
});

test("the original PCI definitions are visible before calculation", () => {
  const fields = Object.fromEntries(MehranCIN.fields.map(field => [field.id, field]));
  assert.match(fields.hypotension.label, /below 80 mmHg.*at least 1 hour.*inotropes or IABP.*24 hours/);
  assert.match(fields.iabp.label, /elective.*hypotension.*heart failure/);
  assert.match(fields.chf.label, /NYHA III or IV.*pulmonary edema/);
  assert.match(fields.anemia.label, /hematocrit.*below 39%.*men.*below 36%.*women/);
  for (const field of MehranCIN.fields.filter(field => field.type === "checkbox")) {
    assert.equal(field.subLabel, undefined);
  }
  assert.match(MehranCIN.info.text, /at 48 hours after PCI/);
  assert.doesNotMatch(MehranCIN.info.text, /48[-–]72/);
  assert.match(calculate()["Model Scope"], /dialysis.*shock.*acute myocardial infarction.*week/);
  assert.match(calculate()["Model Scope"], /48 hours/);
});

test("labels historical development-cohort rates and index-admission dialysis", () => {
  // Source: Mehran et al., JACC 2004, Figures 2-3 (solid bars = development
  // dataset; Figure 3 = in-hospital hemodialysis):
  // https://www.sciencedirect.com/science/article/pii/S0735109704014457
  // https://jeffascenzo.com/Database%20Files/CIN%20Risk%20Score.pdf#page=5
  const result = calculate();
  assert.match(result["Model Scope"], /2004 PCI development cohort/i);
  assert.match(result["Model Scope"], /hemodialysis during the index PCI admission/i);
  const figureReference = MehranCIN.refs.find(({ u }) => u.includes("CIN%20Risk%20Score.pdf#page=5"));
  assert.match(figureReference?.t ?? "", /Figures 2 and 3.*development dataset.*in-hospital hemodialysis/i);
});

test("preserve the six binary weights and all four historical rate pairs", () => {
  const weights = { hypotension: 5, iabp: 5, chf: 5, age_over_75: 4, anemia: 3, diabetes: 3 };
  const seen = new Set();
  for (let mask = 0; mask < 64; mask++) {
    const flags = Object.fromEntries(Object.keys(weights).map((id, i) => [id, Boolean(mask & (1 << i))]));
    const score = Object.keys(weights).reduce((sum, id) => sum + (flags[id] ? weights[id] : 0), 1);
    const result = calculate(flags);
    const rates = score <= 5 ? ["7.5%", "0.04%"] : score <= 10 ? ["14.0%", "0.12%"]
      : score <= 15 ? ["26.1%", "1.09%"] : ["57.3%", "12.6%"];
    assert.equal(result["Mehran Score"], score === 1 ? "1 point" : score + " points");
    assert.deepEqual([result["CIN Risk"], result["Dialysis Risk"]], rates);
    seen.add(score);
  }
  for (const score of [5, 6, 10, 11, 15, 16]) assert.ok(seen.has(score), score === 1 ? "1 point" : score + " points");
});

test("disclose both renal boundaries, original input method and whole-volume convention", () => {
  for (const [egfr, points] of [[19.9, 6], [20, 4], [39.9, 4], [40, 2], [59.9, 2], [60, 0]]) {
    const result = calculate({ egfr, contrast_volume: 250 });
    assert.equal(result["Mehran Score"], points + 2 + " points");
    assert.match(result["Renal Input Method"], /MDRD/);
    if (points === 4) assert.match(result["Score Breakdown"], /20 to <40/);
    if (points === 2) assert.match(result["Score Breakdown"], /40 to <60/);
    assert.match(result["Score Breakdown"], /per complete 100 mL/);
  }
  assert.equal(calculate({ creatinine: 1.5 })["Mehran Score"], "1 point");
  assert.equal(calculate({ creatinine: 1.51 })["Mehran Score"], "5 points");
  assert.match(calculate({ hypotension: true })["Score Breakdown"], /Hypotension: \+5/);
  assert.doesNotMatch(calculate({ hypotension: true })["Score Breakdown"], /IABP/);
  assert.match(calculate({ iabp: true })["Score Breakdown"], /Elective IABP: \+5/);
});
