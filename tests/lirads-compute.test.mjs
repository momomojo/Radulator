import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import "../scripts/register-jsx-loader.mjs";
import { LIRADS } from "../src/components/calculators/LIRADS.jsx";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/lirads-test-data.json", import.meta.url), "utf8"),
);

// Regression vectors for the LI-RADS v2018 LR-M ordering fix. Source and
// locators: docs/evidence/lirads-lrm-order.md (ACR CT/MRI LI-RADS v2018 Core,
// printed pp. 8-10 and 22).

const LRM = "LR-M (Probably/Definitely Malignant, Not HCC-Specific)";
const CATEGORY_LABELS = {
  "LR-3": "LR-3 (Intermediate Probability)",
  "LR-4": "LR-4 (Probably HCC)",
  "LR-5": "LR-5 (Definitely HCC)",
};

const TARGETOID = [
  ["lrm_rim_aphe", "Rim APHE"],
  ["lrm_peripheral_washout", "Peripheral washout"],
  ["lrm_delayed_central_enhancement", "Delayed central enhancement"],
  ["lrm_targetoid_restriction", "Targetoid restriction on DWI"],
  ["lrm_targetoid_hbp", "Targetoid transitional/HBP appearance"],
];
const NONTARGETOID = [
  ["lrm_infiltrative", "Infiltrative appearance"],
  ["lrm_marked_restriction", "Marked diffusion restriction"],
  ["lrm_necrosis", "Necrosis/severe ischemia"],
  ["lrm_other", "Other non-HCC malignancy features"],
];
const MAJOR_FIELDS = ["observation_size", "aphe"];
const NONRIM_FIELDS = [
  "washout",
  "capsule",
  "threshold_growth",
  "ancillary_malignancy",
  "ancillary_hcc",
  "ancillary_benign",
];

const TIEBREAK_NOTE =
  "Nontargetoid LR-M features give LR-M only when LR-5 criteria are not met. If unsure between LR-M and this category, choose LR-M (v2018 tiebreaking: lower certainty of hepatocellular origin)";
const NO_FEATURE_ERROR =
  '"LR-M Features Present" is checked but no LR-M feature is selected. Select each LR-M feature present, or uncheck "LR-M Features Present" to use the diagnostic table.';
const BENIGNITY_ERROR =
  "Select an Observation Benignity option to continue (Indeterminate opens the LR-M and major-feature inputs).";
const NONTARGETOID_INCOMPLETE_ERROR =
  "Nontargetoid LR-M features make the observation LR-M only if it does not meet LR-5 criteria. Complete observation size, APHE, washout, capsule and threshold growth so LR-5 criteria can be checked.";
const SIZE_APHE_ERROR =
  "Please complete observation size and APHE assessment to determine LI-RADS category.";

const indeterminate = {
  high_risk_population: true,
  study_adequate: true,
  observation_context: "untreated_unproven",
  tumor_in_vein: false,
  benign_status: "indeterminate",
};

function majors(size, aphe, { washout = false, capsule = false, growth = false } = {}) {
  return {
    observation_size: String(size),
    aphe,
    washout: washout ? "present" : "absent",
    capsule: capsule ? "present" : "absent",
    threshold_growth: growth ? "present" : "absent",
  };
}

// Every diagnostic-table cell that meets LR-5 criteria, and cells that do not.
const LR5_CELLS = [
  ["10-19 mm, nonrim APHE + washout", majors(15, "nonrim", { washout: true })],
  ["10-19 mm, nonrim APHE + threshold growth", majors(15, "nonrim", { growth: true })],
  ["10-19 mm, nonrim APHE + washout + capsule", majors(15, "nonrim", { washout: true, capsule: true })],
  ["10-19 mm, nonrim APHE + capsule + threshold growth", majors(15, "nonrim", { capsule: true, growth: true })],
  ["exactly 10 mm, nonrim APHE + washout", majors(10, "nonrim", { washout: true })],
  [">=20 mm, nonrim APHE + washout", majors(25, "nonrim", { washout: true })],
  [">=20 mm, nonrim APHE + capsule", majors(25, "nonrim", { capsule: true })],
  [">=20 mm, nonrim APHE + threshold growth", majors(25, "nonrim", { growth: true })],
  ["exactly 20 mm, nonrim APHE + capsule", majors(20, "nonrim", { capsule: true })],
];
const NON_LR5_CELLS = [
  ["<20 mm, no APHE, no additional feature", majors(15, "none"), "LR-3"],
  ["<20 mm, no APHE, washout + capsule", majors(15, "none", { washout: true, capsule: true }), "LR-4"],
  [">=20 mm, no APHE, no additional feature", majors(25, "none"), "LR-3"],
  [">=20 mm, no APHE, all three features", majors(40, "none", { washout: true, capsule: true, growth: true }), "LR-4"],
  ["<10 mm, nonrim APHE, no additional feature", majors(8, "nonrim"), "LR-3"],
  ["<10 mm, nonrim APHE, all three features", majors(9.9, "nonrim", { washout: true, capsule: true, growth: true }), "LR-4"],
  ["10-19 mm, nonrim APHE, no additional feature", majors(15, "nonrim"), "LR-3"],
  ["10-19 mm, nonrim APHE + capsule only", majors(19.9, "nonrim", { capsule: true }), "LR-4"],
  [">=20 mm, nonrim APHE, no additional feature", majors(25, "nonrim"), "LR-4"],
];

function shownIds(vals) {
  return new Set(
    LIRADS.fields.filter((field) => !field.showIf || field.showIf(vals)).map((field) => field.id),
  );
}

// Independent statement of the v2018 CT/MRI diagnostic table (Core printed p. 8).
function expectedTableCategory(size, aphe, { washout, capsule, growth }) {
  const count = [washout, capsule, growth].filter(Boolean).length;
  if (aphe !== "nonrim") {
    if (size < 20) return count >= 2 ? "LR-4" : "LR-3";
    return count >= 1 ? "LR-4" : "LR-3";
  }
  if (size < 10) return count >= 1 ? "LR-4" : "LR-3";
  if (size < 20) {
    if (count >= 2) return "LR-5";
    if (count === 1) return capsule ? "LR-4" : "LR-5";
    return "LR-3";
  }
  return count >= 1 ? "LR-5" : "LR-4";
}

function categoryCode(result) {
  return result["LI-RADS Category"]?.match(/^LR-(?:NC|TIV|M|[1-5])/)?.[0];
}

function sourceTableCategory(inputs) {
  const size = Number(inputs.observation_size);
  const table = expectedTableCategory(size, inputs.aphe, {
    washout: inputs.washout === "present",
    capsule: inputs.capsule === "present",
    growth: inputs.threshold_growth === "present",
  });
  const hasMalignancy =
    (inputs.ancillary_malignancy && inputs.ancillary_malignancy !== "none") ||
    (inputs.ancillary_hcc && inputs.ancillary_hcc !== "none");
  const hasBenignity = inputs.ancillary_benign && inputs.ancillary_benign !== "none";
  if (hasMalignancy && hasBenignity) return table;
  if (hasMalignancy && table === "LR-3") return "LR-4";
  if (hasMalignancy && table === "LR-2") return "LR-3";
  if (hasBenignity && table === "LR-5") return "LR-4";
  if (hasBenignity && table === "LR-4") return "LR-3";
  if (hasBenignity && table === "LR-3") return "LR-2";
  return table;
}

test("the 36 LI-RADS examples replay against source-backed expected values", () => {
  assert.equal(fixture.testCases.length, 36);
  for (const entry of fixture.testCases) {
    const result = LIRADS.compute(entry.inputs);
    for (const [key, expected] of Object.entries(entry.expectedOutputs)) {
      assert.equal(result[key], expected, `${entry.testName}: ${key}`);
    }

    if (entry.inputs.high_risk_population && entry.testName !== "LR-NC - Inadequate Study Quality") {
      assert.equal(
        entry.inputs.observation_context,
        "untreated_unproven",
        `${entry.testName}: diagnostic context is explicit`,
      );
    }

    // Independent ACR Core diagnostic-table calculation for every complete
    // indeterminate example; this guards the fixture from merely mirroring
    // whatever the implementation currently returns.
    if (
      entry.inputs.benign_status === "indeterminate" &&
      !entry.inputs.has_lrm_features &&
      entry.inputs.observation_size &&
      entry.inputs.aphe &&
      entry.inputs.aphe !== "rim" &&
      !entry.inputs.lrm_rim_aphe &&
      !entry.inputs.lrm_peripheral_washout &&
      !entry.inputs.lrm_delayed_central_enhancement &&
      !entry.inputs.lrm_targetoid_restriction &&
      !entry.inputs.lrm_targetoid_hbp &&
      !entry.inputs.lrm_infiltrative &&
      !entry.inputs.lrm_marked_restriction &&
      !entry.inputs.lrm_necrosis &&
      !entry.inputs.lrm_other
    ) {
      assert.equal(
        categoryCode(result),
        sourceTableCategory(entry.inputs),
        `${entry.testName}: ACR diagnostic-table category`,
      );
    }
  }
});

test("nontargetoid LR-M feature on an observation that meets LR-5 criteria stays LR-5", () => {
  for (const [id, label] of NONTARGETOID) {
    for (const [cell, values] of LR5_CELLS) {
      const result = LIRADS.compute({ ...indeterminate, has_lrm_features: true, [id]: true, ...values });
      assert.equal(result["LI-RADS Category"], CATEGORY_LABELS["LR-5"], `${id} / ${cell}`);
      assert.equal(result["LR-M Basis"], undefined, `${id} / ${cell}`);
      assert.equal(
        result["Nontargetoid LR-M Features"],
        `${label} (LR-M not assigned: LR-5 criteria met)`,
        `${id} / ${cell}`,
      );
      assert.ok(result["Clinical Notes"].startsWith(TIEBREAK_NOTE), `${id} / ${cell}: tiebreak note`);
    }
  }

  const all = Object.fromEntries(NONTARGETOID.map(([id]) => [id, true]));
  const result = LIRADS.compute({ ...indeterminate, has_lrm_features: true, ...all, ...LR5_CELLS[5][1] });
  assert.equal(result["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
  assert.equal(
    result["Nontargetoid LR-M Features"],
    `${NONTARGETOID.map(([, label]) => label).join("; ")} (LR-M not assigned: LR-5 criteria met)`,
  );
});

test("nontargetoid LR-M feature without LR-5 criteria is LR-M", () => {
  for (const [id, label] of NONTARGETOID) {
    for (const [cell, values, tableCategory] of NON_LR5_CELLS) {
      const result = LIRADS.compute({ ...indeterminate, has_lrm_features: true, [id]: true, ...values });
      assert.equal(result["LI-RADS Category"], LRM, `${id} / ${cell}`);
      assert.equal(result["LR-M Features Identified"], label, `${id} / ${cell}`);
      assert.equal(
        result["LR-M Basis"],
        `Nontargetoid mass with LR-M feature(s); LR-5 criteria not met (diagnostic table: ${tableCategory})`,
        `${id} / ${cell}`,
      );
      assert.equal(result.Recommendation, "Multidisciplinary discussion for tailored workup, which often includes biopsy");
      assert.equal(result._severity, "danger");
    }
  }
});

test("targetoid LR-M feature is LR-M regardless of major features", () => {
  const cells = [
    ...LR5_CELLS.map(([cell, values]) => [cell, values]),
    ...NON_LR5_CELLS.map(([cell, values]) => [cell, values]),
    ["no major features entered", {}],
  ];
  for (const [id, label] of TARGETOID) {
    for (const [cell, values] of cells) {
      const result = LIRADS.compute({ ...indeterminate, has_lrm_features: true, [id]: true, ...values });
      assert.equal(result["LI-RADS Category"], LRM, `${id} / ${cell}`);
      assert.equal(result["LR-M Features Identified"], label, `${id} / ${cell}`);
      assert.equal(result["LR-M Basis"], "Targetoid mass", `${id} / ${cell}`);
      assert.equal(result["Major Features"], undefined, `${id} / ${cell}: major features not read`);
    }
  }

  // Targetoid and nontargetoid together: listed in field order, still targetoid.
  const both = LIRADS.compute({
    ...indeterminate,
    has_lrm_features: true,
    lrm_peripheral_washout: true,
    lrm_necrosis: true,
    ...LR5_CELLS[5][1],
  });
  assert.equal(both["LI-RADS Category"], LRM);
  assert.equal(both["LR-M Features Identified"], "Peripheral washout; Necrosis/severe ischemia");
  assert.equal(both["LR-M Basis"], "Targetoid mass");

  // Rim APHE chosen in the APHE field is a targetoid appearance too.
  const rim = LIRADS.compute({
    ...indeterminate,
    has_lrm_features: true,
    lrm_infiltrative: true,
    observation_size: "25",
    aphe: "rim",
  });
  assert.equal(rim["LI-RADS Category"], LRM);
  assert.equal(rim["Key Feature"], "Rim APHE (peripheral > central enhancement)");
  assert.equal(rim["LR-M Features Identified"], "Infiltrative appearance");
});

test("only recognized visible ancillary findings can modify the category", () => {
  const nodule = { ...indeterminate, ...majors(18, "none"), benign_status: "distinctive_nodule" };
  for (const [field, value] of [
    ["ancillary_hcc", "unknown"],
    ["ancillary_malignancy", null],
    ["ancillary_benign", 0],
    ["ancillary_hcc", "size_reduction"],
  ]) {
    const result = LIRADS.compute({ ...nodule, [field]: value });
    assert.match(result.Error, /ancillary feature/i);
    assert.equal(result["LI-RADS Category"], undefined);
  }
  for (const value of [undefined, "", "none"]) {
    const result = LIRADS.compute({ ...nodule, ancillary_hcc: value });
    assert.equal(result["LI-RADS Category"], "LR-2 (Probably Benign)");
  }
});

test("distinctive nodule ancillary rules preserve the ACR size boundary", () => {
  const shortcut = LIRADS.compute({ ...indeterminate, benign_status: "probably_benign" });
  assert.match(shortcut.Definition, /already clinically assessed as LR-2/);
  const distinctive = {
    ...indeterminate,
    benign_status: "distinctive_nodule",
    observation_size: "15",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
  };
  assert.equal(LIRADS.compute(distinctive)["LI-RADS Category"], "LR-2 (Probably Benign)");
  assert.match(
    LIRADS.compute({ ...distinctive, washout: "present" }).Error,
    /requires no major HCC features/,
  );
  assert.match(
    LIRADS.compute({ ...distinctive, has_lrm_features: true, lrm_infiltrative: true }).Error,
    /must have no LR-M features/,
  );
  const malignantOnly = LIRADS.compute({
    ...distinctive,
    ancillary_malignancy: "restricted_diffusion",
  });
  assert.equal(malignantOnly["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
  assert.equal(malignantOnly["Base Category (before ancillary)"], "LR-2");

  const conflicting = LIRADS.compute({
    ...distinctive,
    ancillary_malignancy: "none",
    ancillary_hcc: "fat_in_mass",
    ancillary_benign: "size_reduction",
  });
  assert.equal(conflicting["LI-RADS Category"], "LR-2 (Probably Benign)");
  assert.equal(conflicting["Base Category (before ancillary)"], undefined);
  assert.equal(
    conflicting["Ancillary Adjustment"],
    "Conflicting ancillary features present - no category adjustment applied",
  );
  assert.match(conflicting["Ancillary Features"], /Fat in mass/);
  assert.match(conflicting["Ancillary Features"], /Size reduction/);

  const large = LIRADS.compute({
    ...indeterminate,
    observation_size: "20",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
    ancillary_malignancy: "restricted_diffusion",
  });
  assert.equal(large["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.equal(large["Base Category (before ancillary)"], "LR-3");
});

test("portable LI-RADS results preserve context and conflicting selected findings", () => {
  const result = LIRADS.compute({
    ...indeterminate,
    benign_status: "distinctive_nodule",
    observation_size: "18",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
    ancillary_hcc: "fat_in_mass",
    ancillary_benign: "size_reduction",
  });

  assert.equal(result["LI-RADS Category"], "LR-2 (Probably Benign)");
  assert.equal(result["Observation Context"], "Untreated observation without pathologic proof");
  assert.match(result["Ancillary Features"], /Favoring HCC — Fat in mass/);
  assert.match(result["Ancillary Features"], /Favoring benignity — Size reduction/);
  assert.equal(
    result["Ancillary Adjustment"],
    "Conflicting ancillary features present - no category adjustment applied",
  );
  assert.match(result["Clinical Notes"], /size reduction/);
});

test("major features stay visible for nontargetoid features and hide for targetoid ones", () => {
  const lrmOn = { ...indeterminate, has_lrm_features: true };
  const nonrimMajors = [...MAJOR_FIELDS, ...NONRIM_FIELDS];

  const noneSelected = shownIds(lrmOn);
  for (const id of [...nonrimMajors, ...TARGETOID.map(([f]) => f), ...NONTARGETOID.map(([f]) => f)]) {
    assert.ok(noneSelected.has(id), `${id} must be shown while no LR-M feature is selected`);
  }

  for (const [id] of NONTARGETOID) {
    const shown = shownIds({ ...lrmOn, [id]: true });
    for (const field of nonrimMajors) assert.ok(shown.has(field), `${id}: ${field} must stay visible`);
  }

  for (const [id] of TARGETOID) {
    const shown = shownIds({ ...lrmOn, [id]: true, lrm_necrosis: true });
    for (const field of nonrimMajors) assert.ok(!shown.has(field), `${id}: ${field} must be hidden`);
    for (const [feature] of [...TARGETOID, ...NONTARGETOID]) {
      assert.ok(shown.has(feature), `${id}: LR-M feature ${feature} stays visible`);
    }
  }

  // The LR-M feature list follows the whole chain, not only its own checkbox.
  for (const broken of [
    { benign_status: "definitely_benign" },
    { benign_status: "probably_benign" },
    { benign_status: "" },
    { tumor_in_vein: true },
    { study_adequate: false },
    { high_risk_population: false },
  ]) {
    const shown = shownIds({ ...lrmOn, lrm_rim_aphe: true, lrm_necrosis: true, ...broken });
    assert.ok(!shown.has("has_lrm_features"), JSON.stringify(broken));
    for (const [feature] of [...TARGETOID, ...NONTARGETOID]) {
      assert.ok(!shown.has(feature), `${feature} hidden when ${JSON.stringify(broken)}`);
    }
  }
});

test("LR-M Features Present with no feature selected is actionable, not a dead end", () => {
  const lrmOn = { ...indeterminate, has_lrm_features: true };
  for (const values of [{}, LR5_CELLS[0][1], NON_LR5_CELLS[1][1], { observation_size: "25", aphe: "rim" }]) {
    const result = LIRADS.compute({ ...lrmOn, ...values });
    assert.deepEqual(result, { Error: NO_FEATURE_ERROR }, JSON.stringify(values));
  }
  // The inputs the message points to are on screen, and so are the major features.
  const shown = shownIds(lrmOn);
  assert.ok(shown.has("has_lrm_features"));
  assert.ok(shown.has("observation_size") && shown.has("aphe"));

  // Unchecking the box categorizes from the visible major features.
  const unchecked = LIRADS.compute({ ...lrmOn, has_lrm_features: false, ...LR5_CELLS[0][1] });
  assert.equal(unchecked["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
});

test("nontargetoid feature with incomplete major features asks for them", () => {
  for (const [id] of NONTARGETOID) {
    for (const partial of [{}, { observation_size: "25" }, { aphe: "nonrim" }]) {
      const result = LIRADS.compute({ ...indeterminate, has_lrm_features: true, [id]: true, ...partial });
      assert.deepEqual(result, { Error: NONTARGETOID_INCOMPLETE_ERROR }, `${id} ${JSON.stringify(partial)}`);
    }
  }
  // Without LR-M features the original prompt is unchanged.
  assert.deepEqual(LIRADS.compute({ ...indeterminate }), { Error: SIZE_APHE_ERROR });
});

test("unselected benignity asks for the visible input instead of hidden fields", () => {
  const base = {
    high_risk_population: true,
    study_adequate: true,
    observation_context: "untreated_unproven",
    tumor_in_vein: false,
  };
  for (const stale of [{}, LR5_CELLS[5][1], { has_lrm_features: true, lrm_rim_aphe: true }]) {
    assert.deepEqual(LIRADS.compute({ ...base, ...stale }), { Error: BENIGNITY_ERROR }, JSON.stringify(stale));
  }
  const shown = shownIds(base);
  assert.ok(shown.has("benign_status"));
  assert.ok(!shown.has("observation_size") && !shown.has("has_lrm_features"));
});

test("stale values in hidden fields never change the category", () => {
  // Unchecked LR-M box: previously ticked LR-M features are hidden and ignored.
  for (const [id] of [...TARGETOID, ...NONTARGETOID]) {
    const lr5 = LIRADS.compute({ ...indeterminate, has_lrm_features: false, [id]: true, ...LR5_CELLS[5][1] });
    assert.equal(lr5["LI-RADS Category"], CATEGORY_LABELS["LR-5"], id);
    assert.equal(lr5["Nontargetoid LR-M Features"], undefined, id);
    const lr4 = LIRADS.compute({ ...indeterminate, has_lrm_features: false, [id]: true, ...NON_LR5_CELLS[1][1] });
    assert.equal(lr4["LI-RADS Category"], CATEGORY_LABELS["LR-4"], id);
  }

  // Targetoid feature hides the major features: their values are not read.
  const withStale = LIRADS.compute({
    ...indeterminate,
    has_lrm_features: true,
    lrm_targetoid_hbp: true,
    ...LR5_CELLS[5][1],
    ancillary_benign: "size_stability",
  });
  const without = LIRADS.compute({ ...indeterminate, has_lrm_features: true, lrm_targetoid_hbp: true });
  assert.deepEqual(withStale, without);

  // Benign categories and earlier steps ignore stale LR-M and major values.
  const stale = { has_lrm_features: true, lrm_rim_aphe: true, lrm_necrosis: true, ...LR5_CELLS[5][1] };
  assert.match(
    LIRADS.compute({ ...indeterminate, ...stale, benign_status: "definitely_benign" })["LI-RADS Category"],
    /^LR-1 /,
  );
  assert.match(
    LIRADS.compute({ ...indeterminate, ...stale, benign_status: "probably_benign" })["LI-RADS Category"],
    /^LR-2 /,
  );
  assert.match(LIRADS.compute({ ...indeterminate, ...stale, tumor_in_vein: true })["LI-RADS Category"], /^LR-TIV /);
  assert.match(LIRADS.compute({ ...indeterminate, ...stale, study_adequate: false })["LI-RADS Category"], /^LR-NC /);

  // Rim APHE hides washout, capsule, threshold growth and ancillary features.
  const rim = { ...indeterminate, observation_size: "25", aphe: "rim" };
  assert.deepEqual(
    LIRADS.compute({ ...rim, washout: "present", capsule: "present", ancillary_benign: "size_stability" }),
    LIRADS.compute(rim),
  );
});

test("compute output is invariant to every hidden field's value", () => {
  const scenarios = [
    {},
    { high_risk_population: true },
    { high_risk_population: true, study_adequate: true },
    { high_risk_population: true, study_adequate: true, tumor_in_vein: true },
    { ...indeterminate, benign_status: "definitely_benign" },
    { ...indeterminate, benign_status: "probably_benign" },
    { ...indeterminate },
    { ...indeterminate, ...LR5_CELLS[0][1] },
    { ...indeterminate, ...NON_LR5_CELLS[0][1], ancillary_malignancy: "corona" },
    { ...indeterminate, ...LR5_CELLS[5][1], ancillary_benign: "size_stability" },
    { ...indeterminate, has_lrm_features: true },
    { ...indeterminate, has_lrm_features: true, lrm_rim_aphe: true },
    { ...indeterminate, has_lrm_features: true, lrm_necrosis: true, ...LR5_CELLS[6][1] },
    { ...indeterminate, has_lrm_features: true, lrm_other: true, ...NON_LR5_CELLS[8][1] },
    { ...indeterminate, observation_size: "25", aphe: "rim" },
  ];
  const valuesFor = (field) => {
    if (field.type === "checkbox") return [true, false];
    if (field.id === "observation_size") return ["5", "15", "25", "1,7"];
    return [...field.opts.map((opt) => opt.value), ""];
  };
  let checked = 0;
  for (const scenario of scenarios) {
    const baseline = LIRADS.compute(scenario);
    const shown = shownIds(scenario);
    for (const field of LIRADS.fields.filter((candidate) => !shown.has(candidate.id))) {
      for (const value of valuesFor(field)) {
        assert.deepEqual(
          LIRADS.compute({ ...scenario, [field.id]: value }),
          baseline,
          `${JSON.stringify(scenario)}: hidden ${field.id}=${JSON.stringify(value)} changed the result`,
        );
        checked += 1;
      }
    }
  }
  assert.ok(checked > 200, `expected a broad hidden-value sweep, got ${checked}`);
});

test("step 1 order: LR-NC, LR-TIV, LR-1, LR-2, LR-M, then the diagnostic table", () => {
  const everything = {
    high_risk_population: true,
    study_adequate: true,
    observation_context: "untreated_unproven",
    tumor_in_vein: true,
    benign_status: "definitely_benign",
    has_lrm_features: true,
    lrm_rim_aphe: true,
    ...LR5_CELLS[5][1],
  };
  const ladder = [
    [{ study_adequate: false }, /^LR-NC /],
    [{}, /^LR-TIV /],
    [{ tumor_in_vein: false }, /^LR-1 /],
    [{ tumor_in_vein: false, benign_status: "probably_benign" }, /^LR-2 /],
    [{ tumor_in_vein: false, benign_status: "indeterminate" }, /^LR-M /],
    [{ tumor_in_vein: false, benign_status: "indeterminate", has_lrm_features: false }, /^LR-5 /],
  ];
  for (const [overrides, expected] of ladder) {
    assert.match(LIRADS.compute({ ...everything, ...overrides })["LI-RADS Category"], expected);
  }
});

test("ancillary features apply after the LR-M decision", () => {
  const necrosis = { ...indeterminate, has_lrm_features: true, lrm_necrosis: true };

  // Not meeting LR-5 criteria: LR-M, whatever the ancillary features.
  for (const ancillary of [
    { ancillary_malignancy: "corona" },
    { ancillary_hcc: "mosaic" },
    { ancillary_benign: "size_stability" },
  ]) {
    const result = LIRADS.compute({ ...necrosis, ...NON_LR5_CELLS[0][1], ...ancillary });
    assert.equal(result["LI-RADS Category"], LRM, JSON.stringify(ancillary));
  }

  // Meeting LR-5 criteria: LR-5 from step 1, then the step 2 adjustment.
  const downgraded = LIRADS.compute({ ...necrosis, ...LR5_CELLS[5][1], ancillary_benign: "size_stability" });
  assert.equal(downgraded["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.equal(downgraded["Base Category (before ancillary)"], "LR-5");
  assert.ok(downgraded["Clinical Notes"].startsWith(TIEBREAK_NOTE));

  const conflicting = LIRADS.compute({
    ...necrosis,
    ...LR5_CELLS[5][1],
    ancillary_malignancy: "corona",
    ancillary_benign: "size_stability",
  });
  assert.equal(conflicting["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
});

test("diagnostic table is unchanged when no LR-M feature is present", () => {
  const sizes = [5, 9, 9.9, 10, 15, 19, 19.9, 20, 25, 40];
  let vectors = 0;
  for (const size of sizes) {
    for (const aphe of ["none", "nonrim"]) {
      for (const washout of [false, true]) {
        for (const capsule of [false, true]) {
          for (const growth of [false, true]) {
            const flags = { washout, capsule, growth };
            const expected = expectedTableCategory(size, aphe, flags);
            const values = majors(size, aphe, flags);
            const plain = LIRADS.compute({ ...indeterminate, ...values });
            assert.equal(plain["LI-RADS Category"], CATEGORY_LABELS[expected], JSON.stringify(values));

            const nontargetoid = LIRADS.compute({
              ...indeterminate,
              has_lrm_features: true,
              lrm_marked_restriction: true,
              ...values,
            });
            assert.equal(
              nontargetoid["LI-RADS Category"],
              expected === "LR-5" ? CATEGORY_LABELS["LR-5"] : LRM,
              `nontargetoid ${JSON.stringify(values)}`,
            );

            const targetoid = LIRADS.compute({
              ...indeterminate,
              has_lrm_features: true,
              lrm_delayed_central_enhancement: true,
              ...values,
            });
            assert.equal(targetoid["LI-RADS Category"], LRM, `targetoid ${JSON.stringify(values)}`);
            vectors += 1;
          }
        }
      }
    }
  }
  assert.equal(vectors, 160);
});

const TG_SUBLABEL =
  "Mass size increase ≥50% within ≤6 months on serial CT/MRI of an unequivocal mass, using the same phase, sequence, and plane where possible; do not use US/CEUS or apply it without a suitable prior. Subthreshold growth is unequivocal growth below threshold: <50% in ≤6 months, any unequivocal growth >6 months, or a new mass of any size at any interval (including ≥10 mm in ≤24 months). Once threshold growth is established, retain it as present on later exams even if the latest interval does not meet the threshold (ACR FAQ-092).";
const TG_NOTE =
  "Threshold growth (v2018): ≥50% size increase of a mass within ≤6 months on serial CT/MRI. Once established, retain it as present on later exams even if the latest interval does not meet the threshold (ACR FAQ-092). Unequivocal growth below threshold is subthreshold growth: <50% in ≤6 months, any unequivocal growth >6 months, or a new mass of any size at any interval (including ≥10 mm in ≤24 months). Subthreshold growth is ancillary and can upgrade at most to LR-4";
const SUBTHRESHOLD_LABEL =
  "Subthreshold growth (unequivocal on CT/MRI)";
const BENIGN_AF = ["size_stability", "size_reduction", "parallels_blood_pool", "undistorted_vessels", "iron_in_mass", "marked_t2", "hbp_iso"];
const ONE_STEP_DOWN = { "LR-5": "LR-4", "LR-4": "LR-3", "LR-3": "LR-2" };
const LR2_LABEL = "LR-2 (Probably Benign)";

test("threshold and subthreshold growth preserve the ACR intervals and size rules", () => {
  const threshold = LIRADS.fields.find((field) => field.id === "threshold_growth");
  assert.equal(threshold.subLabel, TG_SUBLABEL);
  const option = LIRADS.fields
    .find((field) => field.id === "ancillary_malignancy")
    .opts.find((opt) => opt.value === "subthreshold_growth");
  assert.equal(option.label, SUBTHRESHOLD_LABEL);

  // No visible text may still count a new observation as threshold growth.
  const visibleText = JSON.stringify(
    LIRADS.fields.map((field) => [field.label, field.subLabel, (field.opts ?? []).map((opt) => opt.label)]),
  );
  assert.doesNotMatch(visibleText, /new observation ≥\s?10\s?mm/i);
  assert.match(visibleText, /new mass of any size at any interval/);

  // True threshold growth: 10-19 mm nonrim APHE + threshold growth is LR-5, with the v2018 note.
  const trueGrowth = LIRADS.compute({ ...indeterminate, ...majors(15, "nonrim", { growth: true }) });
  assert.equal(trueGrowth["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
  assert.ok(trueGrowth["Clinical Notes"].includes(TG_NOTE));
  const intervals = LIRADS.compute({
    ...indeterminate,
    ...majors(15, "nonrim", { growth: true }),
    ancillary_malignancy: "subthreshold_growth",
  });
  assert.match(intervals["Clinical Notes"], /different comparisons/);
  assert.equal(intervals["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
  assert.doesNotMatch(trueGrowth["Clinical Notes"], /new observation ≥10mm/);

  // The same observation first seen as a new >=10 mm lesion: subthreshold growth, LR-4 at most.
  for (const [values, expected] of [
    [majors(15, "nonrim"), "LR-4"], // LR-3 -> LR-4
    [majors(10, "nonrim"), "LR-4"],
    [majors(15, "none"), "LR-4"], // generic LR-3 -> LR-4
    [majors(25, "nonrim"), "LR-4"], // LR-4 stays LR-4, never LR-5
    [majors(15, "nonrim", { capsule: true }), "LR-4"],
    [majors(8, "nonrim", { washout: true }), "LR-4"],
    [majors(25, "nonrim", { washout: true }), "LR-5"], // already LR-5 from the table
  ]) {
    const result = LIRADS.compute({ ...indeterminate, ...values, ancillary_malignancy: "subthreshold_growth" });
    assert.equal(result["LI-RADS Category"], CATEGORY_LABELS[expected], JSON.stringify(values));
  }

  // A comparison-dependent ancillary feature cannot be asserted when the
  // major-feature field says that no suitable prior CT/MRI exists.
  const noPrior = majors(15, "nonrim");
  for (const ancillary of [
    { ancillary_malignancy: "subthreshold_growth" },
    { ancillary_benign: "size_stability" },
    { ancillary_benign: "size_reduction" },
  ]) {
    const result = LIRADS.compute({
      ...indeterminate,
      ...noPrior,
      threshold_growth: "no_prior",
      ...ancillary,
    });
    assert.match(result.Error, /require a suitable prior CT\/MRI comparison/);
    assert.equal(result["LI-RADS Category"], undefined);
  }

  // A prior threshold-growth event remains present for later comparisons.
  const historicalGrowth = LIRADS.compute({
    ...indeterminate,
    ...majors(15, "nonrim", { growth: true }),
  });
  assert.match(historicalGrowth["Clinical Notes"], /retain it as present on later exams/);
});

test("ancillary features favoring benignity downgrade exactly one category, including LR-3 to LR-2", () => {
  const sizes = [5, 9.9, 10, 15, 19.9, 20, 25];
  let vectors = 0;
  for (const size of sizes) {
    for (const aphe of ["none", "nonrim"]) {
      for (const washout of [false, true]) {
        for (const capsule of [false, true]) {
          for (const growth of [false, true]) {
            const flags = { washout, capsule, growth };
            const table = expectedTableCategory(size, aphe, flags);
            const values = { ...indeterminate, ...majors(size, aphe, flags) };
            for (const benign of BENIGN_AF) {
              const result = LIRADS.compute({ ...values, ancillary_benign: benign });
              const expected = ONE_STEP_DOWN[table];
              assert.equal(
                result["LI-RADS Category"],
                expected === "LR-2" ? LR2_LABEL : CATEGORY_LABELS[expected],
                `${table} + ${benign}`,
              );
              assert.equal(result["Base Category (before ancillary)"], table);
              assert.equal(
                result["Ancillary Adjustment"],
                `Downgraded from ${table} to ${expected} based on ancillary features favoring benignity`,
              );
              vectors += 1;
            }
            // Other side of the rule: both kinds present -> no adjustment at all.
            for (const conflict of [{ ancillary_malignancy: "corona" }, { ancillary_hcc: "mosaic" }]) {
              const result = LIRADS.compute({ ...values, ancillary_benign: "size_stability", ...conflict });
              assert.equal(
                result["LI-RADS Category"],
                CATEGORY_LABELS[table],
                `${table} conflicting`,
              );
              assert.equal(
                result["Base Category (before ancillary)"],
                undefined,
              );
            }
          }
        }
      }
    }
  }
  assert.equal(vectors, 7 * 2 * 8 * BENIGN_AF.length);

  // The LR-2 reached by downgrade carries the probably-benign texts and is never LR-1.
  const lr2 = LIRADS.compute({ ...indeterminate, ...majors(15, "none"), ancillary_benign: "size_stability" });
  assert.equal(lr2["LI-RADS Category"], LR2_LABEL);
  assert.equal(lr2["HCC Probability"], "~14%");
  assert.equal(lr2.Recommendation, "Return to surveillance in 6 months; consider repeat diagnostic imaging in ≤6 months");
  assert.equal(lr2._severity, "success");

  // Malignancy side unchanged: up one category, never to LR-5.
  for (const [values, expected] of [
    [majors(15, "none"), "LR-4"],
    [majors(25, "nonrim"), "LR-4"],
    [majors(25, "nonrim", { washout: true }), "LR-5"],
  ]) {
    const result = LIRADS.compute({ ...indeterminate, ...values, ancillary_malignancy: "corona" });
    assert.equal(result["LI-RADS Category"], CATEGORY_LABELS[expected]);
  }

  // LR-M is decided before ancillary features, so a benign feature cannot turn it into LR-2.
  const lrm = LIRADS.compute({
    ...indeterminate,
    has_lrm_features: true,
    lrm_necrosis: true,
    ...majors(15, "none"),
    ancillary_benign: "size_stability",
  });
  assert.equal(lrm["LI-RADS Category"], LRM);
});

test("ACR reference points to the live LI-RADS page", () => {
  const urls = LIRADS.refs.map((ref) => ref.u);
  assert.ok(
    urls.includes("https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/LI-RADS"),
  );
  assert.ok(!urls.some((url) => url.includes("acr.org/Clinical-Resources/Reporting-and-Data-Systems/LI-RADS")));
});

test("applicability, study quality and observation context are explicit", () => {
  assert.deepEqual(LIRADS.compute({}), {
    Error: "Confirm whether the patient meets the LI-RADS at-risk population criteria before categorization.",
  });
  assert.deepEqual(LIRADS.compute({ high_risk_population: true }), {
    Error: "Assess study adequacy explicitly. Choose the study type and whether technical limitations prevent categorization.",
  });
  const incomplete = { high_risk_population: true, study_adequate: "inadequate" };
  assert.ok(shownIds(incomplete).has("observation_context"));
  assert.match(LIRADS.compute(incomplete).Error, /Select the observation context/);
  for (const observation_context of ["untreated_unproven", "path_proven_hepatocellular_benign"]) {
    const result = LIRADS.compute({ ...incomplete, observation_context });
    assert.match(result["LI-RADS Category"], /^LR-NC /);
    assert.match(result.Recommendation, /alternative diagnostic imaging within 3 months/);
    if (observation_context === "path_proven_hepatocellular_benign") {
      assert.match(result["Pathology Reminder"], /pathology diagnosis/);
      assert.match(result["Pathology Reminder"], /change since prior/);
      assert.match(result["Pathology Reminder"], /discordant/);
    }
  }
  for (const [observation_context, route] of [
    ["treated", /LR-TR/],
    ["path_proven_malignancy", /pathology diagnosis/],
    ["path_proven_nonhepatocellular_benign", /pathology diagnosis/],
  ]) {
    for (const study_adequate of ["adequate", "inadequate", false]) {
      const answer = LIRADS.compute({ ...indeterminate, observation_context, study_adequate });
      assert.match(answer.Error, route);
      assert.equal(answer["LI-RADS Category"], undefined);
      assert.equal(answer.Recommendation, undefined);
    }
  }
  const precursor = LIRADS.compute({
    ...indeterminate,
    observation_context: "path_proven_hepatocellular_benign",
    ...majors(25, "nonrim", { washout: true }),
  });
  assert.equal(precursor["LI-RADS Category"], CATEGORY_LABELS["LR-5"]);
  assert.match(precursor["Pathology Reminder"], /LI-RADS category together with the pathology diagnosis/);
  assert.match(precursor["Pathology Reminder"], /pathology acquisition date/);
  assert.match(precursor["Pathology Reminder"], /change since prior/);
  assert.match(precursor["Pathology Reminder"], /discordant/);

  const treated = LIRADS.compute({ ...indeterminate, observation_context: "treated" });
  assert.match(treated.Error, /locoregional therapy/);
  assert.match(treated.Error, /systemic-therapy-only/);
  assert.match(treated.Error, /LR-TR Nonevaluable/);
  assert.match(treated.Error, /noncontrast or single-phase/);
  assert.match(treated.Error, /caution with combined/);
});

test("rim APHE hides stale size and LR-5 does not prescribe automatic treatment", () => {
  const rim = { ...indeterminate, observation_size: "-1", aphe: "rim" };
  assert.ok(!shownIds(rim).has("observation_size"));
  assert.match(LIRADS.compute(rim)["LI-RADS Category"], /^LR-M /);

  const lr5 = LIRADS.compute({
    ...indeterminate,
    ...majors(15, "nonrim", { washout: true }),
  });
  assert.equal(lr5.Recommendation, "Multidisciplinary discussion for consensus management");
  assert.match(lr5["Clinical Notes"], /imaging category/);
  assert.doesNotMatch(lr5["Clinical Notes"], /Treat as HCC without biopsy/);
});

test("reworded checkbox subLabels", () => {
  const subLabel = (id) => LIRADS.fields.find((field) => field.id === id).subLabel;
  assert.equal(
    subLabel("high_risk_population"),
    "Adults (≥18 y) with cirrhosis, chronic hepatitis B, or current/prior HCC; excludes cirrhosis from congenital hepatic fibrosis or vascular disorders (required)",
  );
  assert.equal(
    subLabel("study_adequate"),
    "For eligible observations, use LR-NC only if missing or degraded phases prevent assessment of major features and leave both low and high suspicion plausible. Unusual findings or missing ancillary features alone do not qualify.",
  );
  assert.equal(
    subLabel("tumor_in_vein"),
    "Unequivocal enhancing soft tissue within a vein, with or without a visible parenchymal mass; if unsure, leave unchecked",
  );
  assert.equal(
    subLabel("has_lrm_features"),
    "Targetoid mass, or a nontargetoid mass not meeting LR-5 criteria with infiltrative appearance, marked diffusion restriction, necrosis/severe ischemia, or another non-HCC feature",
  );
  const size = subLabel("observation_size");
  assert.match(size, /including the capsule if present/);
  assert.match(size, /Avoid arterial phase and DWI if other images clearly show the margins/);
});

test("a single-phase study cannot retain a category from a multiphase study", () => {
  const complete = { ...indeterminate, ...majors(15, "nonrim", { washout: true }) };
  const result = LIRADS.compute({ ...complete, study_adequate: "not_eligible" });
  assert.deepEqual(Object.keys(result), ["Error"]);
  assert.match(result.Error, /single-phase or noncontrast study is not eligible/);
  const degraded = LIRADS.compute({ ...complete, study_adequate: "inadequate" });
  assert.equal(degraded["LI-RADS Category"], "LR-NC (Not Categorizable)");
});

// ACR CT/MRI v2018 Core, diagnostic table and uncertainty note on printed
// p. 8, size and threshold growth definitions on printed p. 20.
test("the diagnostic table requires a finite positive size, without numeric-prefix coercion", () => {
  const complete = { ...indeterminate, ...majors(14, "nonrim", { washout: true }) };
  for (const observation_size of ["", " ", 0, "0", "-1", "12mm", "1,7", "15.", "1\n7", "17\t", "0x10", true, [12], NaN, Infinity]) {
    const result = LIRADS.compute({ ...complete, observation_size });
    assert.ok(result.Error, String(observation_size));
    assert.equal(result["LI-RADS Category"], undefined);
  }
  for (const [observation_size, category] of [
    ["9.9", "LR-4"],
    ["9.9999999999999999", "LR-4"],
    [10, "LR-5"],
    ["10.1", "LR-5"],
  ]) {
    const result = LIRADS.compute({ ...complete, observation_size });
    assert.equal(result["LI-RADS Category"], CATEGORY_LABELS[category]);
  }
});

test("a skipped diagnostic feature cannot masquerade as absent or produce LR-M", () => {
  const complete = { ...indeterminate, ...majors(15, "nonrim", { washout: true }) };
  for (const field of ["aphe", "washout", "capsule", "threshold_growth"]) {
    for (const value of [undefined, "", "invalid"]) {
      for (const branch of [{}, { has_lrm_features: true, lrm_necrosis: true }]) {
        const result = LIRADS.compute({ ...complete, ...branch, [field]: value });
        assert.ok(result.Error, field);
        assert.equal(result["LI-RADS Category"], undefined);
        assert.equal(result["Major Features"], undefined);
      }
    }
  }
});

test("explicit uncertainty is scored as absent while the report preserves uncertainty", () => {
  const uncertain = {
    ...indeterminate, observation_size: "15", aphe: "uncertain",
    washout: "uncertain", capsule: "uncertain", threshold_growth: "uncertain",
  };
  const result = LIRADS.compute(uncertain);
  assert.equal(result["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
  assert.equal(result["Major Features"].match(/Uncertain/g).length, 4);
  assert.match(result["Additional Major Features Count"], /^0 of 3/);
  const noPrior = LIRADS.compute({ ...uncertain, aphe: "nonrim", capsule: "present", threshold_growth: "no_prior" });
  assert.equal(noPrior["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.match(noPrior["Major Features"], /No adequate prior CT\/MRI/);
  assert.doesNotMatch(noPrior["Major Features"], /Threshold Growth: Absent|Washout: Absent/);
  assert.doesNotMatch(noPrior["Clinical Notes"] || "", /without washout or threshold growth/);
  const nontargetoid = LIRADS.compute({ ...uncertain, has_lrm_features: true, lrm_necrosis: true });
  assert.equal(nontargetoid["LI-RADS Category"], LRM);
  assert.match(nontargetoid["Major Features"], /Uncertain/);
});

test("uncertain threshold growth does not impute growth or auto-upgrade", () => {
  const thresholdField = LIRADS.fields.find((field) => field.id === "threshold_growth");
  assert.match(thresholdField.helpText, /growth is definite but the threshold is uncertain/);
  const base = { ...indeterminate, ...majors(15, "none"), threshold_growth: "uncertain" };
  const uncertain = LIRADS.compute(base);
  assert.equal(uncertain["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
  assert.match(uncertain["Major Features"], /Threshold Growth: Uncertain \(counted as absent\)/);
  assert.equal(uncertain["Ancillary Adjustment"], undefined);

  const explicitSubthreshold = LIRADS.compute({
    ...base,
    ancillary_malignancy: "subthreshold_growth",
  });
  assert.equal(explicitSubthreshold["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.equal(explicitSubthreshold["Base Category (before ancillary)"], "LR-3");
  assert.match(explicitSubthreshold["Ancillary Features"], /Subthreshold growth/);
});

test("only the distinctive nodule pathway reports that basis, including after adjustment", () => {
  const base = { ...indeterminate, ...majors(18, "none") };
  const generic = LIRADS.compute(base);
  assert.equal(generic["Distinctive Nodule Basis"], undefined);
  assert.equal(generic["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
  const status = LIRADS.fields.find((field) => field.id === "benign_status");
  const choice = status.opts.find((opt) => opt.value === "distinctive_nodule");
  assert.match(choice.label, /imaging appearance .*background nodules/i);
  for (const ancillary_malignancy of ["none", "restricted_diffusion"]) {
    const result = LIRADS.compute({ ...base, benign_status: "distinctive_nodule", ancillary_malignancy });
    assert.match(result["Distinctive Nodule Basis"], /Distinctive solid nodule <20 mm.*imaging appearance .*background nodules.*LR-2/);
    assert.equal(result["LI-RADS Category"], ancillary_malignancy === "none" ? "LR-2 (Probably Benign)" : CATEGORY_LABELS["LR-3"]);
  }
});

test("capsule subtypes stay explicit and nonenhancing capsule can upgrade LR-3", () => {
  const capsuleField = LIRADS.fields.find((field) => field.id === "capsule");
  assert.match(capsuleField.subLabel, /nonenhancing ancillary capsule/);
  assert.match(capsuleField.helpText, /mutually exclusive/);

  const base = {
    ...indeterminate,
    observation_size: "15",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
  };
  const nonenhancing = LIRADS.compute({
    ...base,
    ancillary_hcc: "nonenhancing_capsule",
  });
  assert.equal(nonenhancing["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.equal(nonenhancing["Base Category (before ancillary)"], "LR-3");
  assert.match(nonenhancing["Ancillary Features"], /Favoring HCC — Nonenhancing capsule/);
  assert.match(nonenhancing["Ancillary Adjustment"], /ancillary features favoring malignancy/);

  // A reported enhancing capsule remains a major feature, while the conflicting
  // ancillary selection is surfaced instead of being silently discarded.
  const conflicting = LIRADS.compute({
    ...base,
    capsule: "present",
    ancillary_hcc: "nonenhancing_capsule",
  });
  assert.equal(conflicting["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
  assert.equal(conflicting["Ancillary Adjustment"], undefined);
  assert.match(conflicting["Clinical Notes"], /mutually exclusive subtypes/);
  assert.match(conflicting["Major Features"], /Enhancing Capsule: Present/);
  assert.equal(conflicting["Ancillary Features"], "None counted (see Clinical Notes)");
  const separate = LIRADS.compute({
    ...base,
    capsule: "present",
    ancillary_hcc: "nonenhancing_capsule",
    ancillary_malignancy: "restricted_diffusion",
  });
  assert.equal(separate["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.equal(separate["Ancillary Features"], "Favoring malignancy — Restricted diffusion");

  // If enhancement is uncertain, preserve the uncertainty and let the explicit
  // nonenhancing ancillary feature carry the upgrade.
  const uncertain = LIRADS.compute({
    ...base,
    capsule: "uncertain",
    ancillary_hcc: "nonenhancing_capsule",
  });
  assert.equal(uncertain["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.match(uncertain["Major Features"], /Enhancing Capsule: Uncertain/);
  assert.match(uncertain["Ancillary Features"], /Favoring HCC — Nonenhancing capsule/);
});

test("nontargetoid LR-M preserves the separate-growth-comparison warning", () => {
  const result = LIRADS.compute({
    ...indeterminate,
    has_lrm_features: true,
    lrm_necrosis: true,
    observation_size: "15",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "present",
    ancillary_malignancy: "subthreshold_growth",
  });
  assert.equal(result["LI-RADS Category"], LRM);
  assert.equal(result["Threshold Growth"], undefined);
  assert.match(result["Major Features"], /Threshold Growth: Present/);
  assert.match(result["Clinical Notes"], /different comparisons/);
  assert.match(result["Clinical Notes"], /LR-M category is preserved/);
});

test("blood products and spontaneous shrinkage carry source-limited report reminders", () => {
  const hcc = LIRADS.fields.find((field) => field.id === "ancillary_hcc");
  const bloodOption = hcc.opts.find((option) => option.value === "blood_products");
  assert.match(bloodOption.label, /Spontaneous/);
  assert.match(hcc.label, /exclude biopsy, trauma, or intervention/);
  assert.match(hcc.helpText, /spontaneous/);

  const blood = LIRADS.compute({
    ...indeterminate,
    observation_size: "15",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
    ancillary_hcc: "blood_products",
  });
  assert.match(blood["Clinical Notes"], /only when the hemorrhage is spontaneous/);
  assert.match(blood["Clinical Notes"], /biopsy, trauma, or intervention/);

  const benign = LIRADS.fields.find((field) => field.id === "ancillary_benign");
  assert.match(benign.helpText, /unequivocal spontaneous shrinkage/);
  const reduced = LIRADS.compute({
    ...indeterminate,
    observation_size: "15",
    aphe: "none",
    washout: "absent",
    capsule: "absent",
    threshold_growth: "absent",
    ancillary_benign: "size_reduction",
  });
  assert.match(reduced["Clinical Notes"], /Step 4 final check/);
  assert.match(reduced["Clinical Notes"], /resorption of blood products/);

  // The static reminder does not make hidden stale answers readable on either
  // early LR-M route.
  const rim = { ...indeterminate, observation_size: "25", aphe: "rim" };
  assert.deepEqual(
    LIRADS.compute({ ...rim, ancillary_benign: "size_reduction" }),
    LIRADS.compute(rim),
  );
  const targetoid = {
    ...indeterminate,
    has_lrm_features: true,
    lrm_rim_aphe: true,
  };
  assert.deepEqual(
    LIRADS.compute({ ...targetoid, ancillary_benign: "size_reduction" }),
    LIRADS.compute(targetoid),
  );
});

test("the same interval cannot upgrade LR-3 a second time", () => {
  const entry = {
    ...indeterminate,
    ...majors(15, "none", { growth: true }),
    ancillary_malignancy: "subthreshold_growth",
  };
  for (const answer of ["", "unconfirmed", "other"]) {
    const result = LIRADS.compute({ ...entry, separate_comparisons: answer });
    assert.equal(result["LI-RADS Category"], CATEGORY_LABELS["LR-3"]);
    assert.match(result["Clinical Notes"], /Only threshold growth is counted/);
    assert.match(result["Major Features"], /Threshold Growth: Present/);
    assert.equal(result["Ancillary Features"], "None counted (see Clinical Notes)");
    assert.doesNotMatch(result["Clinical Notes"], /LR-M/);
  }
  const distinct = LIRADS.compute({ ...entry, separate_comparisons: "confirmed" });
  assert.equal(distinct["LI-RADS Category"], CATEGORY_LABELS["LR-4"]);
  assert.match(distinct["Clinical Notes"], /confirmed on different comparisons/);
  assert.match(distinct["Ancillary Features"], /Favoring malignancy — Subthreshold growth/);
});

test("excluding both duplicates preserves an independent benign feature and both warnings", () => {
  const result = LIRADS.compute({
    ...indeterminate,
    ...majors(15, "none", { growth: true, capsule: true }),
    ancillary_malignancy: "subthreshold_growth",
    ancillary_hcc: "nonenhancing_capsule",
    ancillary_benign: "undistorted_vessels",
  });
  assert.match(result["Major Features"], /Enhancing Capsule: Present.*Threshold Growth: Present/);
  assert.match(result["Clinical Notes"], /Only the enhancing capsule was counted/);
  assert.match(result["Clinical Notes"], /Only threshold growth is counted/);
  assert.equal(result["Ancillary Features"], "Favoring benignity — Undistorted vessels");
  assert.match(result["Ancillary Adjustment"], /Downgraded/);
});
