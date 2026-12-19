// Watt et al. 2015 and NCT04124705 SAP §21.2. These are independent
// 0–100 scores from an authorized report. Never reconstruct a composite
// from domain averages or reuse the former paraphrased questionnaire.
const measures = [
  ["composite", "Composite Score"],
  ["goiter", "Goiter Symptoms"],
  ["hyperthyroid", "Hyperthyroid Symptoms"],
  ["hypothyroid", "Hypothyroid Symptoms"],
  ["eye", "Eye Symptoms"],
  ["tiredness", "Tiredness"],
  ["cognition", "Cognitive Problems"],
  ["anxiety", "Anxiety"],
  ["depressivity", "Depressivity"],
  ["emotional", "Emotional Susceptibility"],
  ["social", "Impaired Social Life"],
  ["daily", "Impaired Daily Life"],
  ["cosmetic", "Cosmetic Complaints"],
  ["overall", "Overall QoL"],
];

const single = (v) => v.assessment_mode === "scores";
const paired = (v) => v.assessment_mode === "compare";

function scoreFields(prefix, label, showIf) {
  return measures.map(([id, name]) => ({
    id: prefix + id,
    type: "text",
    inputMode: "decimal",
    label: label + name,
    subLabel: "0–100. Use a decimal point and up to four decimal places.",
    section: "Reported scores",
    showIf,
    clearOnChange: ["source_checked"],
  }));
}

const baseline = scoreFields("b_", "Baseline · ", paired);
const followup = scoreFields("f_", "Follow-up · ", paired);
const fields = [
  {
    id: "assessment_mode",
    label: "Use scores from an authorized ThyPRO-39 report",
    subLabel:
      "Enter final 0–100 scores only. Exclude raw items and results from the former Radulator questionnaire. Leave unavailable measures blank.",
    type: "radio",
    opts: [
      { value: "scores", label: "Record reported scores" },
      { value: "compare", label: "Compare baseline and follow-up" },
    ],
    section: "Workflow",
    clearOnChange: ["source_checked"],
  },
  ...scoreFields("", "", single),
  {
    id: "import_baseline",
    label: "Baseline scores",
    subLabel:
      "Optional. A new single-report CSV replaces the baseline and clears follow-up scores. Older questionnaire files are incompatible.",
    type: "file-import",
    accept: ".csv",
    showIf: paired,
    section: "Workflow",
    onImport: importBaseline,
  },
  ...baseline.flatMap((field, i) => [field, followup[i]]),
  {
    id: "source_checked",
    label:
      "Are both reports for the same patient and scored with the same ThyPRO-39 method?",
    type: "radio",
    opts: [
      { value: "yes", label: "Yes, verified" },
      { value: "no", label: "No or unsure" },
    ],
    section: "Check before comparing",
    showIf: paired,
  },
];

const blank = (value) => value == null || value === "";
function validScore(value) {
  return (
    (typeof value === "string" || typeof value === "number") &&
    /^\d+(?:\.\d{1,4})?$/.test(String(value)) &&
    Number(value) <= 100
  );
}

const header = ["ThyPRO39_scores_v1", ...measures.map(([id]) => id)].join(",");

async function importBaseline(file, update) {
  const invalid = {
    success: false,
    error:
      "Import failed. Use a single-report score CSV from this version. Existing values are unchanged. Recheck them before continuing.",
  };
  update({ source_checked: "" });
  if (!file.name.toLowerCase().endsWith(".csv") || file.size > 4096)
    return invalid;
  let text;
  try {
    text = await file.text();
  } catch {
    return invalid;
  }
  const [columns, row, extra] = text.trim().split(/\r?\n/);
  if (columns !== header || !row || extra !== undefined) return invalid;
  const [mode, ...values] = row.split(",");
  if (
    mode !== "single" ||
    values.length !== measures.length ||
    values.every(blank) ||
    values.some((v) => !blank(v) && !validScore(v))
  )
    return invalid;

  const patch = { source_checked: "" };
  measures.forEach(([id], i) => {
    patch["b_" + id] = values[i];
    patch["f_" + id] = "";
  });
  update(patch);
  return {
    success: true,
    message:
      "Baseline scores loaded. Verify them against the source report and enter the matched follow-up values.",
  };
}

function download(lines, mode) {
  const href =
    "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\n"));
  const file =
    "ThyPRO39-" +
    mode +
    "-" +
    new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-") +
    ".csv";
  return '<a href="' + href + '" download="' + file + '"></a>';
}

function reportScores(v) {
  if (!single(v) && !paired(v))
    return {
      Error:
        "Select a reporting mode. Use only externally scored ThyPRO-39 reports.",
    };
  if (paired(v) && v.source_checked !== "yes")
    return {
      Error:
        "Verify that both reports are for the same patient and use the same scoring method.",
    };

  const result = {};
  const comparison = [
    "ThyPRO39_comparison_v1,Baseline,Follow-up,Change_points",
  ];
  for (const [id, name] of measures) {
    const before = v[paired(v) ? "b_" + id : id];
    const after = paired(v) ? v["f_" + id] : null;
    if (blank(before) && blank(after)) continue;
    if (paired(v) && (blank(before) || blank(after)))
      return {
        Error: "Enter both scores for " + name + " or leave both blank.",
      };
    if (!validScore(before) || (paired(v) && !validScore(after)))
      return {
        Error:
          "Check " + name + ". Enter 0–100 with up to four decimal places.",
      };

    if (single(v)) {
      result[name] = Number(before) + " / 100";
    } else {
      const delta = Number((Number(after) - Number(before)).toFixed(4));
      const sign = delta > 0 ? "+" : "";
      result[name] =
        Number(before) +
        " → " +
        Number(after) +
        " (" +
        sign +
        delta +
        " points)";
      comparison.push([name, Number(before), Number(after), delta].join(","));
    }
  }
  if (!Object.keys(result).length)
    return {
      Error: "Enter at least one reported score" + (paired(v) ? " pair." : "."),
    };

  result._severity = "info";
  result["Score source"] =
    "Externally scored ThyPRO-39 report. Higher scores on the 0–100 scale indicate greater burden. Only entered measures are shown.";
  if (paired(v)) {
    result["How to read change"] =
      "Baseline → follow-up (0–100). Follow-up minus baseline gives the change in points. A decrease indicates less reported burden. An increase indicates more. Clinical importance depends on the measure and context. Group estimates cannot establish an individual response.";
    result["Download CSV"] = download(comparison, "comparison");
  } else {
    const row = [
      "single",
      ...measures.map(([id]) => (blank(v[id]) ? "" : Number(v[id]))),
    ];
    result["Download CSV"] = download([header, row.join(",")], "scores");
  }
  return result;
}

export const ThyPRO39 = {
  id: "thypro-39",
  category: "Interventional",
  name: "ThyPRO-39",
  desc: "Record or compare thyroid-related quality of life scores from an authorized ThyPRO-39 report.",
  guidelineVersion: "ThyPRO-39 (Watt 2015) · reported scores only",
  keywords: [
    "thyroid",
    "quality of life",
    "QoL",
    "goiter",
    "ThyPRO",
    "patient-reported outcome",
    "TAE",
    "thyroid embolization",
    "nodular goiter",
  ],
  tags: [
    "Interventional",
    "Endocrinology",
    "Thyroid",
    "QoL",
    "Patient-Reported Outcomes",
    "PRO",
  ],
  metaDesc:
    "Record previously scored ThyPRO-39 measures or calculate changes in matched 0–100 scores between baseline and follow-up.",
  info: {
    text: `Use an authorized ThyPRO-39 questionnaire and its scoring instructions separately. Some items require reversal, and several scales have distinct conversions. Previous Radulator questionnaire results cannot be converted here.

Enter one or more reported scores. Enter the composite only if it appears in the source report. A blank means unavailable. Zero is a valid score.

Compare the same patient, instrument and scoring method. Higher scores indicate more reported burden. A difference describes the direction and size of change. Clinical importance varies by measure and between individual and group comparisons (Nordqvist et al. 2021).`,
  },
  fields,
  compute: reportScores,
  refs: [
    {
      t: "Watt T, et al. Development of a Short Version of the Thyroid-Related Patient-Reported Outcome ThyPRO. Thyroid. 2015.",
      u: "https://doi.org/10.1089/thy.2015.0209",
    },
    {
      t: "NCT04124705. Statistical analysis plan, section 21.2, pp. 48–50. ThyPRO-39 scoring procedures.",
      u: "https://cdn.clinicaltrials.gov/large-docs/05/NCT04124705/SAP_001.pdf#page=48",
    },
    {
      t: "Nordqvist SF, et al. Determining minimal important change for the thyroid-related quality of life questionnaire ThyPRO. Endocr Connect. 2021.",
      u: "https://doi.org/10.1530/EC-21-0026",
    },
  ],
};
