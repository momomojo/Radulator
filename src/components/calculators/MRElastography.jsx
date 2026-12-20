// Cunha et al., Radiology 2024, Figures 1 and 3 and the pitfalls table.
// Keep ordinary decimal measurements intact through each threshold comparison.
function positiveDecimal(value) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const text = String(value).trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return "";
  return Number.isFinite(Number(text)) && Number(text) > 0 ? text : "";
}

const blank = (value) => value === undefined ||
  (typeof value === "string" && !value.trim());

// Tabs mark spreadsheet cells. A decimal comma can occur inside a cell
// when the columns are separated by a tab or semicolon.
function csvDelimiter(line) {
  if (line.includes("\t")) return "\t";
  if (line.includes(";")) return ";";
  if (line.includes(",")) return ",";
  return " ";
}

function readExam(values) {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    return { error: "Enter the liver stiffness and area for each ROI." };
  }
  const { frequency = "", frequency_other, roi_csv = "", roi_rows = [] } = values;
  const choice = typeof frequency === "number" ? String(frequency) : frequency;
  if (!["", "40", "50", "60", "90", "Other"].includes(choice)) {
    return { error: "Select a listed driver frequency or choose Other." };
  }
  const hz = choice === "Other" ? positiveDecimal(frequency_other) : choice;
  if (choice === "Other" && !hz) {
    return { error: "Enter the positive custom driver frequency in Hz." };
  }
  if (typeof roi_csv !== "string" || !Array.isArray(roi_rows)) {
    return { error: "Check the CSV and dynamic ROI rows." };
  }

  const pairs = [];
  for (let i = 1; i <= 4; i++) {
    const cells = [values[`roi${i}_kpa`], values[`roi${i}_area`]];
    if (!cells.every(blank)) pairs.push([`ROI ${i}`, cells]);
  }
  let pasteFormat = "";
  for (const [index, line] of roi_csv.split(/\r\n?|\n/).entries()) {
    if (blank(line)) continue;
    const format = csvDelimiter(line);
    if (!pasteFormat) pasteFormat = format;
    if (format !== pasteFormat) {
      return {
        error: `CSV line ${index + 1} uses a different delimiter. Use one format per paste.`,
      };
    }
    // A single decimal-comma measurement must never supply its own area.
    if (format === "," && /^\s*\d+\s*,\s*\d+\s*$/.test(line)) {
      return {
        error: `CSV line ${index + 1} may be one value with a decimal comma. Separate stiffness and area with a semicolon (5;9) or a tab.`,
      };
    }
    // Preserve empty spreadsheet cells, including at either end of a row.
    const cells = format === " " ? line.trim().split(/ +/) : line.split(format);
    if (cells.some((cell) => /^\s*,/.test(cell))) {
      return {
        error: `CSV line ${index + 1} needs an explicit leading zero before a decimal comma (for example, 0,10).`,
      };
    }
    pairs.push([`CSV line ${index + 1}`, cells]);
  }
  for (const [index, row] of roi_rows.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return { error: `Check dynamic ROI ${index + 1}.` };
    }
    const cells = [row.kpa, row.area];
    if (!cells.every(blank)) pairs.push([`Dynamic ROI ${index + 1}`, cells]);
  }

  const rois = [];
  for (const [label, cells] of pairs) {
    if (cells.length !== 2) {
      return { error: `${label} needs exactly one stiffness and one area.` };
    }
    const [kpa, area] = cells.map(positiveDecimal);
    if (!kpa || !area) {
      return { error: `${label} needs positive decimal values for stiffness (kPa) and area (cm²).` };
    }
    rois.push({ kpa, area });
  }
  if (!rois.length) {
    return { error: "Enter at least one valid ROI with positive stiffness (kPa) and area (cm²)." };
  }
  return { hz, rois };
}

// Compare the weighted sum directly with each cutoff times total area. Scaling
// all input decimals to integers avoids a binary tie falling one stage short.
function summarize(rois) {
  const places = (text) => text.split(".")[1]?.length ?? 0;
  const precision = rois.reduce(
    (max, { kpa, area }) => Math.max(max, places(kpa), places(area)), 0,
  );
  const scale = 10n ** BigInt(precision);
  const scaled = (text) => BigInt(text.replace(".", "")) * 10n ** BigInt(precision - places(text));
  let total = 0n;
  let sum = 0n;
  for (const { kpa, area } of rois) {
    const weight = scaled(area);
    total += weight;
    sum += scaled(kpa) * weight;
  }
  const denominator = total * scale;
  const hundredths = (n, d) => (100n * n + d / 2n) / d;
  const display = (n) => n === 0n ? "<0.01" : `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
  const mean = hundredths(sum, denominator);
  const thresholds = [
    [500n, "F4 (cirrhosis)"], [400n, "≥F3 (advanced fibrosis)"],
    [350n, "≥F2 (significant fibrosis)"], [300n, "≥F1 (mild fibrosis)"],
  ];
  const reached = thresholds.find(([cutoff]) => 100n * sum >= cutoff * denominator);
  const roundedUp = thresholds.some(([cutoff]) => mean === cutoff && 100n * sum < cutoff * denominator);
  return {
    area: display(hundredths(total, scale)),
    mean: display(mean),
    roundedUp,
    interpretation: reached
      ? `Meets the ${display(reached[0])} kPa threshold for ${reached[1]}.`
      : "Below the 3.00 kPa threshold for F1. Fibrosis cannot be excluded.",
  };
}

// Preserve the decimal separator for positiveDecimal, including on mobile.
const measurementInput = { type: "text", inputMode: "decimal", singleMeasurement: true };

export const MRElastography = {
  id: "mr-elastography",
  category: "Hepatology/Liver",
  name: "MR Elastography (Liver)",
  desc: "Area-weighted mean liver stiffness across ROIs/slices.",
  guidelineVersion: "Liver MRE (LI-RADS QI/SAR 2024)",
  keywords: ["liver stiffness", "fibrosis", "cirrhosis", "MRE", "elastography"],
  tags: ["Hepatology", "Radiology"],
  metaDesc:
    "Free MR Elastography Calculator for liver fibrosis staging. Calculate area-weighted mean liver stiffness from multiple ROIs. Supports CSV input and fibrosis interpretation.",
  info: {
    text: `Compute the area-weighted mean liver stiffness from one MR elastography exam. Enter each ROI once across the fields, CSV or dynamic rows. Use kPa and cm² throughout. Confirm a complete study, typically four sections. Sample as much reliable liver as possible where the waves are parallel and confidence maps are valid. Exclude large vessels, lesions, artifacts and the outer 1 cm beneath the capsule.

Use a period or comma for decimals in the individual fields and no thousands separators. Use one format throughout the paste. Separate stiffness and area with a semicolon (5;9 or 2,8;50), tab or space. For comma-separated columns, include a decimal point in each row (5.0,9). Blank lines are ignored. Use a leading zero for a decimal comma below one (0,10).

Select the measured driver frequency. Only standard 60 Hz acquisitions receive LI-RADS QI/SAR 2024 threshold guidance for most liver disease etiologies. The thresholds are 3.0 kPa for ≥F1, 3.5 for ≥F2, 4.0 for ≥F3 and 5.0 for F4. Review technical quality and confounders before interpreting stiffness.`,
    link: {
      label: "LI-RADS QI/SAR thresholds (Cunha 2024)",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10982829/",
    },
  },
  inputIssue: (values) => readExam(values).error ?? "",
  validMeasurement: (value) => Boolean(positiveDecimal(value)),
  fields: [
    {
      id: "frequency",
      label: "Driver frequency (Hz)",
      type: "select",
      opts: ["40", "50", "60", "90", "Other"],
      clearOnChange: ["frequency_other"],
    },
    {
      id: "frequency_other",
      label: "Custom frequency (Hz)",
      ...measurementInput,
      showIf: (values) => values.frequency === "Other",
    },
    {
      id: "roi1_kpa",
      label: "ROI 1 - Stiffness (kPa)",
      ...measurementInput,
      subLabel: "e.g., 2.8",
    },
    {
      id: "roi1_area",
      label: "ROI 1 - Area (cm²)",
      ...measurementInput,
      subLabel: "e.g., 50.0",
    },
    {
      id: "roi2_kpa",
      label: "ROI 2 - Stiffness (kPa)",
      ...measurementInput,
      subLabel: "e.g., 2.8",
    },
    {
      id: "roi2_area",
      label: "ROI 2 - Area (cm²)",
      ...measurementInput,
      subLabel: "e.g., 50.0",
    },
    {
      id: "roi3_kpa",
      label: "ROI 3 - Stiffness (kPa)",
      ...measurementInput,
      subLabel: "e.g., 2.8",
    },
    {
      id: "roi3_area",
      label: "ROI 3 - Area (cm²)",
      ...measurementInput,
      subLabel: "e.g., 50.0",
    },
    {
      id: "roi4_kpa",
      label: "ROI 4 - Stiffness (kPa)",
      ...measurementInput,
      subLabel: "e.g., 2.8",
    },
    {
      id: "roi4_area",
      label: "ROI 4 - Area (cm²)",
      ...measurementInput,
      subLabel: "e.g., 50.0",
    },
    {
      id: "roi_csv",
      label: "Paste ROI CSV (stiffness in kPa and area in cm² per line)",
      type: "textarea",
      subLabel: "Use two columns separated by a semicolon or tab, such as 5;9 or 2,8;50. For comma-separated columns use 5.0,9. Use one format throughout.",
    },
  ],
  compute: (values) => {
    const { error, hz, rois } = readExam(values);
    if (error) return { Error: error };
    const result = summarize(rois);
    const standard = /^0*60(?:\.0+)?$/.test(hz);
    return {
      "Area-weighted Mean (kPa)": result.mean,
      "Total Area (cm²)": result.area,
      "ROIs Used": `${rois.length} valid ROI${rois.length === 1 ? "" : "s"}`,
      Frequency: hz ? `${hz} Hz` : "Not selected",
      Interpretation: standard
        ? result.interpretation
        : "Mean only. No fibrosis threshold applied. Confirm a standard 60 Hz acquisition for interpretation.",
      ...(standard && result.roundedUp ? {
        Precision: `The unrounded mean is below the displayed cutoff of ${result.mean} kPa. Rounding does not change the threshold reached.`,
      } : {}),
      Notes: standard
        ? "LI-RADS QI/SAR 2024 thresholds apply to most etiologies. Interpretation assumes a complete, technically adequate exam with representative sampling, typically four sections. Thresholds alone cannot establish histologic stage. Inflammation, obstructive cholestasis or venous congestion may increase stiffness independent of fibrosis."
        : "Stiffness depends on frequency. Verify technique and use protocol-specific guidance.",
      Formula: "Σ(Mi·Ai) / ΣAi",
    };
  },
  refs: [
    {
      t: "Cunha GM et al. Interpretation, Reporting, and Clinical Applications of Liver MR Elastography. Radiology. 2024;310:e231220. Figures 1 and 3 and pitfalls table.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10982829/",
    },
    {
      t: "Manduca et al., MRE: Principles, guidelines, and terminology, 2020",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8495610/",
    },
    {
      t: "Mariappan et al., MAGNETIC RESONANCE ELASTOGRAPHY: A REVIEW, 2010",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3066083/",
    },
  ],
};
