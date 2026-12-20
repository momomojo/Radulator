function finiteMeasurement(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string") return NaN;
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN;
  const number = Number(text);
  if (number === 0 && /[1-9]/.test(text.split(/[eE]/)[0])) return NaN;
  return Number.isFinite(number) ? number : NaN;
}

function interpretation(scope, unenhanced, enhanced, delayed, relative) {
  if (scope !== "confirmed")
    return "Measurements only. Protocol or clinical applicability is unconfirmed. No washout criterion applied.";
  const phaseNote =
    delayed >= enhanced
      ? "No attenuation decrease on delayed imaging. Verify phase timing and matched measurements. Washout does not establish a diagnosis."
      : delayed < unenhanced
        ? "Delayed attenuation is below baseline. Review phase timing, image noise and ROI placement before comparing washout."
        : "";
  if (unenhanced <= 10) {
    const finding = "For a homogeneous incidentaloma, noncontrast attenuation of 10 HU or less is a benign imaging feature under ESE 2023. Use the noncontrast assessment for this imaging finding.";
    return phaseNote ? phaseNote + " " + finding : finding;
  }
  if (phaseNote) return phaseNote;
  // Avoid a conclusion on either side of a threshold displayed as 58.0%.
  if (relative.toFixed(1) === "58.0")
    return "At displayed precision, relative washout is 58.0%. The ESE 2023 criterion is strictly above 58%. Equality does not qualify. Review the original measurements.";
  if (relative > 58)
    return "Relative washout above 58% is a feature favoring benignity in ESE 2023 Table 4. Evidence is limited to a single study. This finding cannot exclude malignancy.";
  return "Relative washout below 58% falls short of the ESE 2023 Table 4 criterion. Benign lesions can also fall below this threshold.";
}

export const AdrenalCTWashout = {
  id: "adrenal-ct",
  category: "Radiology",
  name: "Adrenal CT Washout",
  desc: "Absolute and relative washout on dedicated adrenal CT",
  showReset: true,
  keywords: [
    "adrenal mass",
    "adenoma",
    "pheochromocytoma",
    "metastasis",
    "HU",
    "Hounsfield",
  ],
  tags: ["Radiology", "Adrenal", "Endocrinology"],
  metaDesc:
    "Calculate adrenal CT washout from precontrast, enhanced and delayed attenuation with protocol checks and limited ESE 2023 reference context.",
  info: {
    text: `Use matched regions of interest (ROIs) on unenhanced, 60-second and 15-minute images. A comparison requires a homogeneous adult adrenal incidentaloma, ROIs covering at least 75% of the lesion without adjacent tissue, no current or prior extra-adrenal malignancy and exclusion of pheochromocytoma.

ESE 2023 addresses a history of extra-adrenal malignancy separately (R.6.3.1–4). This calculator withholds the comparison even in remission.

This calculator supports the conventional 12-bit scale (−1024 to 3071 HU). Check units and scanner scaling for values outside this range.

A rise under 10 HU does not establish enhancement (ACR 2021). In that setting, review the phases and ROI placement before using washout.

ESE 2023 Table 4 cites relative washout above 58% with limited evidence. The older absolute 60% and relative 40% cutoffs can miss malignancy. Metastases from hypervascular extraadrenal primary tumors can show rapid washout. Assess morphology, size, prior imaging and clinical history.`,
  },
  fields: [
    {
      id: "scope",
      label: "Applicability of the ESE 2023 comparison",
      type: "radio",
      subLabel: "Use measurements only if any condition is uncertain.",
      opts: [
        {
          value: "confirmed",
          label: "All listed conditions confirmed, including no current or prior extra-adrenal malignancy",
        },
        {
          value: "other",
          label: "Current or prior extra-adrenal malignancy (including remission), other exclusion or uncertainty — measurements only",
        },
        {
          value: "heterogeneous",
          label: "Heterogeneous lesion — washout unsuitable",
        },
      ],
    },
    {
      id: "unenh",
      label: "Pre‑contrast HU",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals; negative HU is allowed.",
    },
    {
      id: "portal",
      label: "Post‑contrast HU (60 s)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals; negative HU is allowed.",
    },
    {
      id: "delayed",
      label: "Delayed HU (15 min)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals; negative HU is allowed.",
    },
  ],
  compute: (inputs = {}) => {
    if (inputs.scope === "heterogeneous")
      return {
        Error:
          "Washout is unsuitable for characterizing a heterogeneous lesion. Review the full imaging and clinical context.",
      };
    const unenh = finiteMeasurement(inputs.unenh);
    const portal = finiteMeasurement(inputs.portal);
    const delayed = finiteMeasurement(inputs.delayed);
    if (![unenh, portal, delayed].every(Number.isFinite)) {
      return {
        Error:
          "Enter all three attenuation measurements as finite numbers in HU. Use a period for decimals and finish the number before calculating.",
      };
    }
    // Conventional 12-bit CT, slope 1 and intercept −1024. Extended scales are out of scope.
    if ([unenh, portal, delayed].some((hu) => hu < -1024 || hu > 3071)) {
      return {
        Error: "Outside the supported conventional CT range (−1024 to 3071 HU). Verify units, scanner scaling and the entered measurements.",
      };
    }
    const enhancement = portal - unenh;
    const decrease = portal - delayed;
    if (portal <= 0 || enhancement <= 0) {
      return {
        Error:
          "Washout withheld. Both the 60-second attenuation and its increase over baseline must be greater than zero. Check the phases and ROI placement.",
      };
    }
    const apw = (decrease / enhancement) * 100;
    const rpw = (decrease / portal) * 100;
    if (![enhancement, decrease, apw, rpw].every(Number.isFinite)) {
      return {
        Error:
          "These measurements do not produce finite washout percentages. Check the entered values.",
      };
    }
    const measurements = {
      "Absolute Washout (%)": apw.toFixed(1),
      "Relative Washout (%)": rpw.toFixed(1),
    };
    // Allow for binary subtraction of decimal HU at an exact 10 HU rise.
    const rounding = Number.EPSILON * Math.max(Math.abs(unenh), portal);
    if (enhancement < 10 - rounding) {
      return {
        "Limited enhancement":
          "A rise under 10 HU does not establish enhancement (ACR 2021). Small changes can produce large washout percentages. Measurements only. Check phase timing and ROI placement before interpretation.",
        ...measurements,
        _severity: "warning",
      };
    }
    return {
      ...measurements,
      Interpretation: interpretation(inputs.scope, unenh, portal, delayed, rpw),
      "Clinical limits":
        "Washout alone cannot diagnose an adenoma or exclude malignancy or pheochromocytoma.",
      _severity: "info",
    };
  },
  refs: [
    {
      t: "Treatment planning for metals using an extended CT number scale. J Appl Clin Med Phys. 2016. Conventional CT scale and extended scale distinction.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5690522/",
    },
    {
      t: "ACR Appropriateness Criteria. Adrenal Mass Evaluation. 2021. Imaging features and enhancement, p. 3.",
      u: "https://gravitas.acr.org/ACPortal/TopicNarrativePdf?topicId=30#page=3",
    },
    {
      t: "ESE / ENSAT adrenal incidentaloma guideline. 2023. Adrenal imaging methods, R.2.3, Table 4 and notes a, e, f, and R.6.3.1–4.",
      u: "https://academic.oup.com/ejendo/article/189/1/G1/7198474",
    },
    {
      t: "Schloetelburg W, et al. Adrenal wash-out CT. Moderate diagnostic value in distinguishing benign from malignant adrenal masses. Eur J Endocrinol. 2022.",
      u: "https://pubmed.ncbi.nlm.nih.gov/34813495/",
    },
    {
      t: "Choi YA, et al. Delayed CT of adrenal metastases from renal cell and hepatocellular carcinomas. Radiology. 2013.",
      u: "https://pubmed.ncbi.nlm.nih.gov/23151828/",
    },
  ],
};
