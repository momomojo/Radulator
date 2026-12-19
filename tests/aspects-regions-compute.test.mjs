import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { ASPECTSScore } from "../src/components/calculators/ASPECTSScore.jsx";

// Region grouping per the ASPECTS developers' template (docs/evidence/aspects-regions.md):
// subcortical structures C, L and IC carry 3 points; MCA cortex (insular cortex and M1-M6)
// carries 7. The insular ribbon is cortex scored on the ganglionic cut.
const SUBCORTICAL = ["caudate", "lentiform", "internal_capsule"];
const GANGLIONIC_CORTICAL = ["insular", "m1", "m2", "m3"];
const SUPRAGANGLIONIC_CORTICAL = ["m4", "m5", "m6"];
const REGION_IDS = [
  ...SUBCORTICAL,
  ...GANGLIONIC_CORTICAL,
  ...SUPRAGANGLIONIC_CORTICAL,
];

const { testCases } = JSON.parse(
  readFileSync(
    new URL("./fixtures/aspects-test-data.json", import.meta.url),
    "utf8",
  ),
);

function inputsFor(affected) {
  const values = {
    laterality: "left",
    reviewed_side: "left",
    time_from_onset: "",
  };
  for (const id of REGION_IDS) values[id] = affected.includes(id);
  return values;
}

function breakdown(subcortical, ganglionicCortical, supraganglionic) {
  return `Subcortical (C, L, IC): ${subcortical}/3 | Ganglionic cortical (I, M1-M3): ${ganglionicCortical}/4 | Supraganglionic (M4-M6): ${supraganglionic}/3`;
}

function assertNoTreatmentInference(result) {
  // The AHA/ASA 2026 EVT algorithm also requires clinical and vascular data.
  assert.doesNotMatch(
    JSON.stringify(result),
    /eligibility criteria met|candidate|"Thrombectomy Eligibility"|Prognostic Implication|Guideline Thresholds|Time Window Assessment|normal CT|infarct core|proximal M1|collateral|lenticulostriate|predominantly subcortical/i,
  );
  assert.match(result["Clinical context"], /urgent stroke/i);
  assert.match(result["Clinical context"], /vascular imaging/i);
}

test("breakdown counts C, L and IC as subcortical and the insular ribbon as ganglionic cortex", () => {
  const vectors = [
    {
      id: "normal",
      affected: [],
      score: "10 / 10",
      breakdown: breakdown(0, 0, 0),
    },
    {
      id: "insula-only",
      affected: ["insular"],
      score: "9 / 10",
      breakdown: breakdown(0, 1, 0),
    },
    {
      id: "c-l-ic",
      affected: ["caudate", "lentiform", "internal_capsule"],
      score: "7 / 10",
      breakdown: breakdown(3, 0, 0),
    },
    {
      id: "c-l-ic-i",
      affected: ["caudate", "lentiform", "internal_capsule", "insular"],
      score: "6 / 10",
      breakdown: breakdown(3, 1, 0),
    },
    {
      id: "l-i",
      affected: ["lentiform", "insular"],
      score: "8 / 10",
      breakdown: breakdown(1, 1, 0),
    },
    {
      id: "m1-m6",
      affected: ["m1", "m2", "m3", "m4", "m5", "m6"],
      score: "4 / 10",
      breakdown: breakdown(0, 3, 3),
    },
    {
      id: "all-ten",
      affected: REGION_IDS,
      score: "0 / 10",
      breakdown: breakdown(3, 4, 3),
    },
  ];
  for (const vector of vectors) {
    const result = ASPECTSScore.compute(inputsFor(vector.affected));
    assert.equal(result["ASPECTS Score"], vector.score, vector.id);
    assert.equal(result["Regional Breakdown"], vector.breakdown, vector.id);
    assert.doesNotMatch(
      result["Regional Breakdown"],
      /\/4 \| Ganglionic cortical \(M1-M3\)/,
      vector.id,
    );
  }
});

test("all 1024 region combinations keep score = 10 - regions and a breakdown that sums to the region count", () => {
  for (let mask = 0; mask < 1 << REGION_IDS.length; mask += 1) {
    const affected = REGION_IDS.filter((_, index) => mask & (1 << index));
    const result = ASPECTSScore.compute(inputsFor(affected));
    const count = (ids) => ids.filter((id) => affected.includes(id)).length;
    const subcortical = count(SUBCORTICAL);
    const ganglionicCortical = count(GANGLIONIC_CORTICAL);
    const supraganglionic = count(SUPRAGANGLIONIC_CORTICAL);

    assert.equal(
      result["ASPECTS Score"],
      `${10 - affected.length} / 10`,
      `mask ${mask}`,
    );
    assert.equal(
      result["Regional Breakdown"],
      breakdown(subcortical, ganglionicCortical, supraganglionic),
      `mask ${mask}`,
    );
    assert.equal(
      subcortical + ganglionicCortical + supraganglionic,
      affected.length,
      `mask ${mask}`,
    );

    assertNoTreatmentInference(result);
  }
});

test("the presentation time never determines treatment or changes the regional score", () => {
  for (const { side, hours, regions, score } of testCases) {
    const result = ASPECTSScore.compute({
      ...inputsFor(regions),
      laterality: side,
      reviewed_side: side,
      time_from_onset: hours,
    });
    if (score === null) {
      assert.deepEqual(Object.keys(result), ["Error"]);
      continue;
    }
    assert.equal(result["ASPECTS Score"], `${score} / 10`);
    assert.equal(
      result["Hemisphere reviewed"],
      side === "left" ? "Left" : "Right",
    );
    assert.equal(
      result["Time from onset"],
      hours ? `${Number(hours)} h` : undefined,
    );
    assertNoTreatmentInference(result);
  }
});

test("missing or incomplete review and malformed inputs cannot create a score", () => {
  for (const values of [
    {},
    { insular: true },
    { laterality: "incomplete" },
    { laterality: "unknown" },
    { laterality: "left", m1: true },
    { laterality: "left", reviewed_side: "incomplete", m1: true },
    { laterality: "left", reviewed_side: "right", m1: true },
    { laterality: "right", reviewed_side: "left", m1: true },
    { laterality: "left", reviewed_side: "left", m1: "false" },
    { laterality: "right", reviewed_side: "right", insular: 1 },
    ...["-1", "1x", "Infinity", "1e999", -1, NaN, true].map(
      (time_from_onset) => ({
        laterality: "left",
        reviewed_side: "left",
        time_from_onset,
      }),
    ),
  ]) {
    assert.deepEqual(Object.keys(ASPECTSScore.compute(values)), ["Error"]);
  }
});

test("zero selected changes after review do not rule out stroke", () => {
  const result = ASPECTSScore.compute({
    laterality: "right",
    reviewed_side: "right",
  });
  assert.equal(result["ASPECTS Score"], "10 / 10");
  assert.match(result["Regions Affected"], /does not exclude stroke/i);
  assertNoTreatmentInference(result);
});

test("region subLabels keep the audited wording and render without nested parentheses", () => {
  const checkboxes = ASPECTSScore.fields.filter(
    (field) => field.type === "checkbox",
  );
  assert.deepEqual(
    checkboxes.map((field) => field.id),
    REGION_IDS,
    "ten region checkboxes in on-screen order",
  );
  assert.deepEqual(
    Object.fromEntries(checkboxes.map((field) => [field.id, field.subLabel])),
    {
      caudate: "Early ischemic change in caudate nucleus",
      lentiform: "Putamen and globus pallidus",
      internal_capsule: "Posterior limb of internal capsule",
      insular: "Insular cortex / loss of insular ribbon",
      m1: "Frontal operculum",
      m2: "Anterior temporal lobe, lateral to insular ribbon",
      m3: "Posterior MCA cortex",
      m4: "Immediately superior to M1",
      m5: "Immediately superior to M2",
      m6: "Immediately superior to M3",
    },
  );
  for (const field of checkboxes) {
    // FieldLabel renders "label (subLabel)".
    assert.doesNotMatch(
      field.subLabel,
      /[()]/,
      `${field.id}: subLabel would render nested parentheses`,
    );
    // The label's trailing parenthesis names the level; the subLabel must not repeat it,
    // e.g. "M1 - Anterior MCA Cortex (Ganglionic Level) (Frontal operculum)".
    const level = /\(([^()]*)\)\s*$/.exec(field.label)?.[1] ?? "";
    for (const word of level.split(/\s+/).filter(Boolean)) {
      assert.ok(
        !field.subLabel.toLowerCase().includes(word.toLowerCase()),
        `${field.id}: subLabel repeats the label's level (${word})`,
      );
    }
  }
  assert.deepEqual(
    ["m1", "m2", "m3"].map(
      (id) => checkboxes.find((field) => field.id === id).label,
    ),
    [
      "M1 - Anterior MCA Cortex (Ganglionic Level)",
      "M2 - Lateral MCA Cortex (Ganglionic Level)",
      "M3 - Posterior MCA Cortex (Ganglionic Level)",
    ],
  );
  assert.doesNotMatch(
    checkboxes.find((field) => field.id === "m3").subLabel,
    /temporal/i,
    "M3 is posterior MCA cortex, not a named lobe",
  );
});

test("info text keeps the region list consistent with the subLabels", () => {
  const text = ASPECTSScore.info.text;
  assert.ok(text.includes("• M3 - Posterior MCA cortex\n"));
  assert.doesNotMatch(text, /Posterior temporal lobe/);
  assert.doesNotMatch(
    text,
    /behind M2/,
    "M3 uses the template's own term (primary judge on #305)",
  );
  assert.ok(text.includes("• IC - Internal capsule (posterior limb)"));
  assert.ok(text.includes("subtract 1 point for each region"));
});
