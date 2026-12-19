// Below the smallest normal binary64 value, distinct signals can become equal.
function usableSignal(number) {
  return number === 0 || (Number.isFinite(number) && Math.abs(number) >= 2 ** -1022);
}

function finiteMeasurement(value) {
  if (typeof value === "number") return usableSignal(value) ? value : NaN;
  if (typeof value !== "string") return NaN;
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN;
  const number = Number(text);
  if (number === 0 && /[1-9]/.test(text.split(/[eE]/)[0])) return NaN;
  return usableSignal(number) ? number : NaN;
}

function formatMeasurement(value, digits) {
  if (value !== 0 && Math.abs(value) < 10 ** (-digits - 1))
    return value.toExponential(2);
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits + 1,
    useGrouping: false,
  });
}

function comparison(scope, index, ratio) {
  if (scope !== "confirmed")
    return "Measurements only. The 1.5 T comparison conditions have not been confirmed.";
  if (ratio === 0)
    return "Opposed-phase adrenal signal is zero. Check noise and ROI placement before interpreting signal loss.";
  const indexMet = index > 16.5;
  const ratioMet = ratio < 0.71;
  const indexAtCutoff = formatMeasurement(index, 1) === "16.5";
  const ratioAtCutoff = formatMeasurement(ratio, 2) === "0.71";
  if (indexAtCutoff || ratioAtCutoff) {
    const describe = (atCutoff, met) => {
      if (atCutoff) return "matches its cutoff at displayed precision";
      return met ? "meets its study criterion" : "does not meet its study criterion";
    };
    return `The signal intensity index ${describe(indexAtCutoff, indexMet)}. The adrenal-to-spleen ratio ${describe(ratioAtCutoff, ratioMet)}. Equality does not qualify. Review unrounded values, ROI quality and visual signal loss.`;
  }
  if (indexMet && ratioMet)
    return "Both study criteria are met. This pattern supports intracellular lipid if visual signal loss agrees.";
  if (indexMet || ratioMet)
    return `Discordant measurements. Only the ${indexMet ? "signal intensity index" : "adrenal-to-spleen ratio"} meets its study criterion. Check ROI placement, the splenic reference and visual signal change.`;
  return "Neither study criterion is met. This finding cannot exclude a lipid-poor adenoma.";
}

export const AdrenalMRICSI = {
  id: "adrenal-mri",
  category: "Radiology",
  name: "Adrenal MRI Chemical Shift",
  desc: "Signal‑intensity index and adrenal‑to‑spleen CSI ratio.",
  keywords: [
    "adrenal mass",
    "chemical shift",
    "signal intensity",
    "adenoma",
    "lipid",
  ],
  tags: ["Radiology", "Adrenal", "Endocrinology"],
  showReset: true,
  metaDesc:
    "Calculate the adrenal chemical-shift signal intensity index and adrenal-to-spleen ratio, with a limited comparison for confirmed 1.5 T examinations.",
  info: {
    text: `Use technically adequate matched axial T1 gradient-echo magnitude-image ROI signal intensities, not signed phase or background-subtracted values. Check visual signal loss on opposed-phase images.

For the 1.5 T comparison, confirm early echoes with opposed-phase before in-phase in the same breath-hold. Prefer the first echo pair. Reversed order can mimic signal loss from lipid through T2* decay. If the acquisition differs or is uncertain, use measurements only.

Comparison conditions require a homogeneous adult adrenal incidentaloma, reliable signals above noise, matched ROIs covering at least 75% of the lesion without adjacent tissue and a reliable splenic reference. Splenic iron can distort the ratio.

Compare each 1.5 T study measure independently. The signal intensity index threshold is above 16.5%. The decimal adrenal-to-spleen ratio threshold is below 0.71. The ratio represents normalized remaining signal. Cutoffs vary by sequence and field strength. For 3 T or uncertain conditions use measurements only.`,
  },
  fields: [
    {
      id: "scope",
      type: "radio",
      label: "Study comparison",
      opts: [
        {
          value: "confirmed",
          label: "1.5 T and all comparison conditions confirmed, including opposed-phase before in-phase in the same breath-hold",
        },
        {
          value: "other",
          label: "3 T, other or uncertain — measurements only",
        },
        {
          value: "heterogeneous",
          label: "Heterogeneous lesion — comparison unsuitable",
        },
      ],
    },
    {
      id: "a_ip",
      label: "Adrenal SI in‑phase",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals.",
    },
    {
      id: "a_op",
      label: "Adrenal SI opposed‑phase",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals.",
    },
    {
      id: "s_ip",
      label: "Spleen SI in‑phase",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals.",
    },
    {
      id: "s_op",
      label: "Spleen SI opposed‑phase",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
      step: "any",
      subLabel: "Use a period for decimals.",
    },
  ],
  compute: (inputs = {}) => {
    if (inputs.scope === "heterogeneous")
      return {
        Error:
          "Chemical shift comparison is unsuitable for characterizing a heterogeneous lesion. Review the full imaging and clinical context.",
      };
    const a_ip = finiteMeasurement(inputs.a_ip);
    const a_op = finiteMeasurement(inputs.a_op);
    const s_ip = finiteMeasurement(inputs.s_ip);
    const s_op = finiteMeasurement(inputs.s_op);
    if (![a_ip, a_op, s_ip, s_op].every(Number.isFinite)) {
      return {
        Error:
          "Enter all four signal-intensity measurements as finite numbers. Use a period for decimals and finish the number before calculating.",
      };
    }
    if (a_ip <= 0 || s_ip <= 0 || s_op <= 0 || a_op < 0) {
      return {
        Error:
          "In-phase adrenal and splenic signals and opposed-phase splenic signal must be above zero; opposed-phase adrenal signal cannot be negative.",
      };
    }
    const siIdx = ((a_ip - a_op) / a_ip) * 100;
    const opposedRatio = a_op / s_op;
    const inPhaseRatio = a_ip / s_ip;
    const csiRatio = opposedRatio / inPhaseRatio;
    if (
      ![siIdx, opposedRatio, inPhaseRatio, csiRatio].every(Number.isFinite) ||
      inPhaseRatio === 0 ||
      (a_op > 0 && csiRatio === 0)
    ) {
      return {
        Error:
          "These measurements cannot be represented reliably as chemical-shift ratios. Check the entered values.",
      };
    }
    return {
      "Signal Intensity Index (%)": formatMeasurement(siIdx, 1),
      "Adrenal‑to‑Spleen CSI Ratio": formatMeasurement(csiRatio, 2),
      Interpretation: comparison(inputs.scope, siIdx, csiRatio),
      ...(inputs.scope === "confirmed" && csiRatio !== 0
        ? {
            "Study criteria":
              "1.5 T comparison. Index >16.5% and decimal ratio <0.71.",
          }
        : {}),
      "Clinical limits":
        "Quantitative findings alone cannot diagnose adenoma or exclude malignancy. Review morphology, prior imaging and oncologic history.",
      _severity: "info",
    };
  },
  refs: [
    {
      t: "Prospective study of quantitative chemical-shift MRI in adrenal adenomas and metastases. Methods, index and ratio thresholds.",
      u: "https://pubmed.ncbi.nlm.nih.gov/22805662/",
    },
    {
      t: "Intraindividual comparison of adrenal chemical-shift MRI at 1.5 T and 3 T. Quantitative thresholds differ by field strength.",
      u: "https://pubmed.ncbi.nlm.nih.gov/25714282/",
    },
    {
      t: "ESE / ENSAT adrenal incidentaloma guideline. 2023. Table 4 and limitations of quantitative MRI.",
      u: "https://academic.oup.com/ejendo/article/189/1/G1/7198474",
    },
    {
      t: "Chemical shift MRI methods and quantitative parameters for adrenal masses. Discussion of 1.5 T index and ratio thresholds.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11128695/",
    },
    {
      t: "Adam SZ, et al. Chemical Shift MR Imaging of the Adrenal Gland. RadioGraphics. 2016. Ratio conventions and splenic iron.",
      u: "https://doi.org/10.1148/rg.2016150139",
    },
  ],
};
