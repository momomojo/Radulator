import { scoreScreen } from "./lungRadsScreening.js";

const table =
  "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/Lung-RADS/Lung-RADS-v2026-Table-and-Notes.pdf";
const comparison = (v) => v.prior_ct === "yes" || v.prior_ct === "after_zero";
const baseline = (v) => v.prior_ct === "no_not_expected";
const assessable = (v) => comparison(v) || baseline(v);
const kind =
  (...types) =>
  (v) =>
    assessable(v) && types.includes(v.nodule_type);
const interval = (type) => (v) => comparison(v) && v.nodule_type === type;
const growth =
  "Growth means an increase of at least 2 mm in 12 months. Review serial growth across all screens before selecting a size threshold crossing. For eligible stable or smaller findings, select the stepped follow-up pathway under the exam finding.";
const measurement =
  "Enter the whole-mm mean. Round the long and short axes individually to the nearest mm, then average and round to the nearest mm. Measure in the plane showing the true size best.";

const choose = (id, label, options, showIf, subLabel) => ({
  id,
  label,
  type: "radio",
  showIf,
  subLabel,
  opts: options.map(([value, label, showIf]) => ({ value, label, showIf })),
});
const diameter = (id, label, showIf) => ({
  id,
  label,
  type: "number",
  step: "1",
  showIf,
  subLabel: measurement,
});
const stable = ["stable", "Stable"];
const crossed = [
  "crossed",
  "Crossed a higher size threshold without serial slow growth or a 2 mm increase in 12 months",
];
const slow = [
  "slow",
  "Slow growth over multiple screens, under 2 mm in each 12-month interval",
];

const details = [
  diameter(
    "solid_size",
    "Solid nodule mean diameter (mm)",
    kind("solid", "perifissural"),
  ),
  choose(
    "solid_change",
    "Solid nodule comparison",
    [
      ["new", "New since prior CT"],
      ["growing", "Growing"],
      stable,
      slow,
      crossed,
      ["shrinking", "Decreased. Review stepped management."],
    ],
    interval("solid"),
    growth,
  ),
  diameter(
    "part_solid_total",
    "Total part-solid mean diameter (mm)",
    kind("part_solid"),
  ),
  diameter(
    "part_solid_solid",
    "Solid component mean diameter (mm)",
    kind("part_solid"),
  ),
  choose(
    "part_solid_change",
    "Part-solid nodule comparison",
    [
      ["new", "Entire nodule is new, including its solid component"],
      ["new_solid", "Existing nodule, newly visible solid component"],
      ["growing_solid", "Growth of the solid component"],
      [
        "slow",
        "Solid component grew over multiple screens, under 2 mm in each 12-month interval",
      ],
      [
        "growing_total",
        "Only the total grew or the changing component is uncertain",
      ],
      stable,
      crossed,
    ],
    interval("part_solid"),
    growth,
  ),
  diameter(
    "ggn_size",
    "Pure ground-glass mean diameter (mm)",
    kind("ground_glass"),
  ),
  choose(
    "ggn_change",
    "Pure ground-glass comparison",
    [
      ["new", "New"],
      stable,
      ["decreased", "Decreased"],
      ["growing", "Growing"],
      slow,
      crossed,
    ],
    interval("ground_glass"),
    growth + " A new solid focus requires assessment as part-solid.",
  ),
  choose(
    "airway",
    "Airway finding",
    [
      [
        "sub",
        "Subsegmental, baseline or new without an underlying obstructing nodule",
      ],
      [
        "stable_sub",
        "Subsegmental, stable without an underlying obstructing nodule",
        comparison,
      ],
      ["proximal", "Segmental or more proximal nodule at baseline or new"],
      [
        "persistent",
        "Segmental or more proximal nodule persists on 3-month CT",
        comparison,
      ],
      ["growing_sub", "Subsegmental nodule is growing", comparison],
      ["secretions", "Air favors secretions with no soft-tissue nodule"],
    ],
    kind("airway"),
    "Review obstruction and distinguish secretions from a true soft-tissue nodule. Do not use routine stepped downgrades for an airway nodule.",
  ),
  choose(
    "stability_history",
    "Review prior management for this finding",
    [
      [
        "routine",
        "Prior category 1 or 2, on routine screening with no outstanding follow-up or workup",
        (v) => v.prior_ct === "yes",
      ],
      [
        "infection",
        "Infection category 0 reassessed, no outstanding surveillance or diagnostic workup",
        (v) => v.prior_ct === "after_zero",
      ],
      ["unresolved", "Prior category 3 or 4, or follow-up or workup still due"],
      ["uncertain", "Prior category, interval or workup uncertain"],
    ],
    (v) =>
      comparison(v) &&
      ((v.nodule_type === "airway" && v.airway === "stable_sub") ||
        (v.nodule_type === "solid" && v.solid_change === "stable") ||
        (v.nodule_type === "part_solid" && v.part_solid_change === "stable") ||
        (v.nodule_type === "ground_glass" &&
          ["stable", "decreased"].includes(v.ggn_change))),
    "Stability alone does not clear a suspicious finding. For eligible non-airway findings use the stepped pathway under the exam finding. Review category 3 at 6 months and 4A at 3 months. Category 4B requires diagnostic evaluation. A 3-month CT is an alternative only in selected circumstances.",
  ),
  choose(
    "cyst_features",
    "Cyst morphology and interval change",
    [
      ["thin", "Simple unilocular cyst with uniformly thin wall under 2 mm"],
      [
        "thick_wall",
        "Unilocular cyst with wall thickness at least 2 mm and no more concerning feature",
      ],
      [
        "multi",
        "Baseline multilocular cyst without a solid component",
        baseline,
      ],
      [
        "multi_solid",
        "Multilocular cyst with any solid component at baseline or a new or enlarging solid component",
      ],
      [
        "cyst_grows",
        "Thick-walled cyst with only the cystic portion growing",
        comparison,
      ],
      [
        "becomes_multi",
        "Previously unilocular cyst becomes multilocular without a solid component",
        comparison,
      ],
      [
        "multi_ggn",
        "Multilocular cyst with new or growing ground-glass component, no solid component",
        comparison,
      ],
      [
        "multi_grows",
        "Growing multilocular cyst without a solid component",
        comparison,
      ],
      ["mural", "Thick-walled cyst with mural nodularity"],
      [
        "wall_grows",
        "Thick-walled cyst with growing wall thickness",
        comparison,
      ],
      [
        "associated",
        "Unilocular cyst with a separate associated nodule, or a wall-dominant cavity",
      ],
    ],
    kind("atypical_cyst"),
    "Growth includes a rise in mean diameter or wall thickness of at least 2 mm within 12 months. Select the most concerning applicable finding.",
  ),
  choose(
    "step",
    "Confirm prior category and interval",
    [
      ["three", "Category 3 stable or smaller at 6 months"],
      [
        "four_a",
        "Category 4A stable or smaller at 3 months, excluding airway nodules",
      ],
      [
        "four_b",
        "Category 4B stable or smaller at 3 months without diagnostic evaluation, excluding airway nodules",
      ],
    ],
    (v) => v.prior_ct === "yes" && v.nodule_type === "step",
    "Use only after reviewing the prior exam and all other findings. For 4B, confirm that the patient declined or could not access diagnostic evaluation and the ordering provider or multidisciplinary team recommended 3-month follow-up.",
  ),
  choose(
    "suspicious_features",
    "Additional imaging features increasing suspicion",
    [
      ["none", "None identified"],
      ["spiculation", "Spiculation"],
      ["lymphadenopathy", "Suspicious lymph nodes"],
      [
        "other",
        "Other high suspicion such as apparent metastases or a ground-glass nodule doubling in one year",
      ],
    ],
    kind("solid", "part_solid", "ground_glass", "atypical_cyst", "airway"),
    "Use 4X for a category 3 or 4 nodule when these findings justify escalation. Reassess a lower category if concerning features conflict.",
  ),
];
const finding = choose(
  "nodule_type",
  "Most suspicious screening finding",
  [
    ["none", "No nodules"],
    [
      "benign",
      "Solid with fat or complete, central, popcorn or concentric calcification",
    ],
    ["solid", "Solid nodule, including a cavity dominated by wall thickening"],
    [
      "perifissural",
      "Typical juxtapleural solid nodule touching visceral pleura, smooth oval, lentiform or triangular, no tenting or tethering",
    ],
    ["part_solid", "Part-solid nodule"],
    ["ground_glass", "Pure ground-glass nodule"],
    ["airway", "Airway finding"],
    ["atypical_cyst", "Cystic lesion"],
    [
      "infection",
      "Choose short-interval infection assessment for segmental or lobar consolidation or a solid nodule ≥8 mm strongly favoring infection or inflammation with low cancer suspicion",
      (v) => v.prior_ct !== "after_zero",
    ],
    [
      "chronic",
      "Suspected chronic nodular infection or inflammation after review of the largest nodule, appropriate for annual CT with clinical evaluation",
    ],
    [
      "resolved",
      "Prior finding resolved or proven benign after workup, no other nodule requiring classification",
      comparison,
    ],
    [
      "step",
      "Eligible stable or smaller finding on scheduled follow-up, no new suspicious features",
      (v) => v.prior_ct === "yes",
    ],
  ],
  assessable,
  "Check all findings first. For multiple inflammatory nodules assess the largest. Do not use the short-interval infection option for a pure ground-glass or part-solid nodule.",
);
const context = choose(
  "prior_ct",
  "Screening CT context",
  [
    ["no_not_expected", "Baseline screen"],
    [
      "yes",
      "Comparison available, outside the short-interval infection follow-up",
    ],
    [
      "after_zero",
      "1–3 month follow-up after infection category 0. Compare current findings with that CT.",
    ],
    ["no_expected", "Locating a prior chest CT for comparison"],
    ["incomplete", "Part or all of the lungs cannot be evaluated"],
    ["cancer", "Lung cancer already diagnosed"],
  ],
  undefined,
  "A change of exam context or finding type resets dependent answers. Recheck each choice against the images.",
);
const significant = {
  id: "significant",
  type: "checkbox",
  label:
    "Apply S for an unrelated significant finding needing evaluation or an unexpected concerning change. Omit S for a known finding already appropriately evaluated and unchanged.",
  showIf: (v) => Boolean(v.prior_ct && v.prior_ct !== "cancer"),
};
// Confirm the history again after editing the measurements or comparison.
for (const field of details) {
  if (
    field.type === "number" ||
    field.id === "airway" ||
    field.id.endsWith("_change")
  ) {
    field.clearOnChange = ["stability_history"];
  }
}
context.clearOnChange = [
  finding.id,
  ...details.map((field) => field.id),
  significant.id,
];
finding.clearOnChange = details.map((field) => field.id);
const fields = [context, finding, ...details, significant];

function compute(values = {}) {
  // Pass only visible, valid answers. Ignore retained answers even if a caller
  // bypasses the form's dependent-field reset.
  const selected = {};
  let label = "";
  for (const f of fields) {
    if (f.showIf && !f.showIf(selected)) continue;
    const value = values[f.id];
    if (f.type === "number") {
      if (
        !/^\d+(?:\.0+)?$/.test(String(value ?? "").trim()) ||
        !Number.isSafeInteger(Number(value)) ||
        Number(value) < 1 ||
        !["number", "string"].includes(typeof value)
      ) {
        return {
          Error:
            "Enter a positive whole-mm measurement for " +
            f.label +
            ". Check the rounded axes and mean.",
        };
      }
      selected[f.id] = Number(value);
    } else if (f.type === "checkbox") {
      selected[f.id] = value === true;
    } else {
      const option = f.opts.find(
        (o) => o.value === value && (!o.showIf || o.showIf(selected)),
      );
      if (!option)
        return {
          Error:
            f.id === "stability_history"
              ? "Review prior management for this finding before assigning follow-up."
              : "Please select an applicable answer for " + f.label + ".",
        };
      selected[f.id] = value;
      if (f.id !== "suspicious_features") label = option.label;
    }
  }
  return scoreScreen(selected, label);
}

export const LUNGRADS = {
  id: "lung-rads",
  name: "Lung-RADS v2026",
  category: "Radiology",
  guidelineVersion: "Lung-RADS v2026",
  desc: "Lung cancer screening CT classification and follow-up guidance",
  keywords: ["lung cancer screening", "LDCT", "low-dose CT", "Lung-RADS"],
  tags: ["Radiology", "Pulmonary", "Oncology"],
  metaDesc:
    "ACR Lung-RADS v2026 screening CT categories, nodule measurement and follow-up options.",
  info: {
    text: "Use for lung cancer screening CT. Evaluate each finding and assign the exam according to the most suspicious one. A negative screen cannot exclude cancer. For incidental nodules outside screening or known lung cancer, use the relevant diagnostic or surveillance pathway. Follow-up intervals start on the current examination date.",
    link: { label: "ACR Lung-RADS v2026 table and notes", url: table },
  },
  fields: fields,
  compute: compute,
  refs: [
    {
      t: "American College of Radiology. Lung-RADS v2026, November 2026. Table, pp. 1–2. Companion notes 1–15, pp. 3–5.",
      u: table,
    },
    {
      t: "ACR Lung-RADS Committee. November 2026 change summary, pp. 2–4. Growth, referral and diagnostic pathways.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/Lung-RADS/LungRADS-v2026-Change-Document.pdf",
    },
    {
      t: "American College of Radiology. Lung-RADS resources and previous editions.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/Lung-RADS",
    },
  ],
};
