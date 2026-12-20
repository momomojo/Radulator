/**
 * Mehran Contrast-Induced Nephropathy (CIN) Risk Score Calculator
 *
 * The Mehran score predicts the risk of contrast-induced nephropathy (CIN) and
 * need for dialysis following percutaneous coronary intervention (PCI).
 * The score alone cannot determine eligibility, dosing or preventive treatment.
 *
 * Primary Sources:
 * - Mehran R, et al. J Am Coll Cardiol. 2004;44(7):1393-1399
 * - Developed in a PCI population; not a general contrast-clearance tool
 */

// Mehran 2004, Methods and Figure 5. These are the original study limits.
const studyScope = "The study excluded patients on chronic dialysis, in shock, undergoing PCI for acute myocardial infarction or with another contrast exposure within one week of PCI.";
const studyOutcome = "CIN meant a serum creatinine rise of at least 25% or 0.5 mg/dL from baseline at 48 hours after PCI.";
// Mehran 2004, Figures 2 and 3: solid bars are the development dataset and
// dialysis is reported as in-hospital hemodialysis after the index PCI.
const historicalRateContext = "CIN and dialysis rates come from the 2004 PCI development cohort. The dialysis outcome was hemodialysis during the index PCI admission.";

export const MehranCIN = {
  id: "mehran-cin",
  category: "Nephrology",
  name: "Mehran CIN Risk Score",
  desc: "Original 2004 PCI contrast-associated kidney injury risk score",
  guidelineVersion: "Mehran Score (2004)",
  keywords: [
    "contrast nephropathy",
    "AKI",
    "CIN",
    "kidney injury",
    "creatinine",
  ],
  tags: ["Nephrology", "Cardiology", "Safety"],
  metaDesc:
    "Original 2004 Mehran PCI risk score with historical cohort-rate context. Not a general IV contrast clearance or treatment calculator.",

  info: {
    text: `The original 2004 Contrast-Induced Nephropathy (CIN) score estimates historical event rates after percutaneous coronary intervention (PCI). ${historicalRateContext} Use separate guidance for IV CT contrast, prevention and treatment.

${studyOutcome} ${studyScope}

Assess all criteria. Unchecked items add zero. Select the balloon pump item only for elective use, not rescue for hypotension. This calculator counts one point per complete 100 mL of contrast. Recalculate after PCI if volume or other inputs were anticipated.

Risk Categories by score
Low ≤5, moderate 6–10, high 11–15, very high ≥16. These rates describe groups in the original study. The newer Mehran 2 model is separate.`,
    link: {
      label: "View Original Mehran Study",
      url: "https://doi.org/10.1016/j.jacc.2004.06.068",
    },
  },

  fields: [
    // SECTION 1: PATIENT CHARACTERISTICS
    {
      id: "hypotension",
      label: "Hypotension (systolic BP below 80 mmHg for at least 1 hour requiring inotropes or IABP within 24 hours of PCI)",
      type: "checkbox",
    },
    {
      id: "iabp",
      label: "Intra-aortic balloon pump (IABP) placed electively for a reason other than hypotension or heart failure",
      type: "checkbox",
    },
    {
      id: "chf",
      label: "Congestive heart failure (NYHA III or IV, or a history of pulmonary edema)",
      type: "checkbox",
    },
    {
      id: "age_over_75",
      label: "Age >75 years",
      type: "checkbox",
    },
    {
      id: "anemia",
      label: "Anemia (baseline hematocrit below 39% in men or below 36% in women)",
      type: "checkbox",
    },
    {
      id: "diabetes",
      label: "Diabetes mellitus",
      type: "checkbox",
    },

    // SECTION 2: RENAL FUNCTION
    {
      id: "creatinine",
      label: "Serum Creatinine (mg/dL)",
      subLabel: "Baseline value before contrast. Use a period for decimals.",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
    },
    {
      id: "egfr",
      label: "eGFR (mL/min/1.73m²)",
      subLabel:
        "Use baseline reported eGFR. Use a period for decimals. The study used MDRD. If both renal fields are supplied, this calculator uses eGFR only.",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
    },

    // SECTION 3: CONTRAST VOLUME
    {
      id: "contrast_volume",
      label: "Contrast Volume (mL)",
      subLabel: "Enter the anticipated or administered total. Use a period for decimals. A blank volume is unknown.",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      required: true,
    },
  ],

  compute: (vals) => {
    const {
      hypotension = false,
      iabp = false,
      chf = false,
      age_over_75 = false,
      anemia = false,
      diabetes = false,
      creatinine = "",
      egfr = "",
      contrast_volume = "",
    } = vals;

    const absent = (value) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");
    // Retain the original edit, including commas and unfinished exponents.
    // Reject precision that can round across a score boundary before scoring.
    const decimal = (value) => {
      if (typeof value !== "string" && typeof value !== "number") return NaN;
      const text = String(value).trim();
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN;
      const digits = text.split(/[eE]/)[0].replace(/^[+-]/, "").replace(".", "").replace(/^0+/, "");
      if (digits.length > 15) return NaN;
      const number = Number(text);
      if (number === 0 && digits) return NaN;
      return Number.isFinite(number) ? number : NaN;
    };
    const decimalHint = "Use a period and a complete number with at most 15 significant digits.";
    if (absent(creatinine) && absent(egfr)) {
      return {
        Error:
          "Please provide either serum creatinine or eGFR to calculate the risk score.",
      };
    }

    const directEGFR = absent(egfr) ? null : decimal(egfr);
    const creatValue = absent(creatinine) ? null : decimal(creatinine);
    if ((directEGFR !== null && (!Number.isFinite(directEGFR) || directEGFR <= 0)) ||
        (creatValue !== null && (!Number.isFinite(creatValue) || creatValue <= 0))) {
      return { Error: `Every supplied renal measurement must be a finite positive number in the displayed units. ${decimalHint}` };
    }
    const volume = absent(contrast_volume) ? NaN : decimal(contrast_volume);
    if (!Number.isFinite(volume) || volume < 0) {
      return { Error: `Enter a finite nonnegative contrast volume in mL. A blank volume is unknown. ${decimalHint}` };
    }
    if (volume > Number.MAX_SAFE_INTEGER) {
      return { Error: "Cannot score this volume reliably. Check the value and mL units." };
    }
    for (const value of [hypotension, iabp, chf, age_over_75, anemia, diabetes]) {
      if (value !== "" && typeof value !== "boolean") {
        return { Error: "Clinical risk factors must be selected with the checkboxes." };
      }
    }

    // Calculate points
    let score = 0;
    const breakdown = [];

    // Clinical factors
    if (hypotension) {
      score += 5;
      breakdown.push("Hypotension: +5");
    }
    if (iabp) {
      score += 5;
      breakdown.push("Elective IABP: +5");
    }
    if (chf) {
      score += 5;
      breakdown.push("CHF: +5");
    }
    if (age_over_75) {
      score += 4;
      breakdown.push("Age >75: +4");
    }
    if (anemia) {
      score += 3;
      breakdown.push("Anemia: +3");
    }
    if (diabetes) {
      score += 3;
      breakdown.push("Diabetes: +3");
    }

    // The paper gives 1 point per 100 mL. Retain the existing whole-increment convention.
    const volumePoints = Math.floor(volume / 100);
    score += volumePoints;
    breakdown.push(`Contrast volume (${volume} mL): +${volumePoints} (1 per complete 100 mL)`);

    // Separate original models. Use the supplied eGFR if present.
    // KDIGO 2012 Table 15 places 40 in the 2-point group and requires eGFR <60.
    if (directEGFR !== null) {
      if (directEGFR < 20) {
        score += 6;
        breakdown.push(`eGFR <20: +6`);
      } else if (directEGFR < 40) {
        score += 4;
        breakdown.push(`eGFR 20 to <40: +4`);
      } else if (directEGFR < 60) {
        score += 2;
        breakdown.push(`eGFR 40 to <60: +2`);
      }
      // Note: eGFR >=60 adds 0 points for renal function
    } else if (creatValue > 1.5) {
      // Use original Mehran creatinine >1.5 scoring when eGFR not directly provided
      score += 4;
      breakdown.push(`Creatinine >1.5: +4`);
    }

    // Determine risk category
    let riskCategory = "";
    let cinRisk = "";
    let dialysisRisk = "";

    if (score <= 5) {
      riskCategory = "Low Risk";
      cinRisk = "7.5%";
      dialysisRisk = "0.04%";
    } else if (score <= 10) {
      riskCategory = "Moderate Risk";
      cinRisk = "14.0%";
      dialysisRisk = "0.12%";
    } else if (score <= 15) {
      riskCategory = "High Risk";
      cinRisk = "26.1%";
      dialysisRisk = "1.09%";
    } else {
      riskCategory = "Very High Risk";
      cinRisk = "57.3%";
      dialysisRisk = "12.6%";
    }

    // Build result
    const result = {
      "Mehran Score": `${score} point${score === 1 ? "" : "s"}`,
      "Risk Category": riskCategory,
      "Model Scope": `${historicalRateContext} ${studyOutcome} ${studyScope} Assess IV CT contrast safety separately. Recalculate after PCI if inputs were anticipated.`,
      "CIN Risk": cinRisk,
      "Dialysis Risk": dialysisRisk,
    };

    result["Renal Input Method"] = directEGFR !== null
      ? `Supplied eGFR ${directEGFR} mL/min/1.73m². In this calculator, eGFR takes precedence over creatinine. The study used MDRD. Other equations can change the score.`
      : `Supplied creatinine ${creatValue} mg/dL; no eGFR calculated.`;

    result["Score Breakdown"] = breakdown.join("; ");

    result["Prevention Context"] =
      "Assess renal function, acute kidney injury, contrast exposure route and volume status separately. Individualize hydration, especially in severe heart failure. This score does not prescribe hydration doses, medication holds, dialysis access or a safe contrast maximum.";

    result._severity =
      score <= 5 ? "success" : score <= 10 ? "warning" : "danger";

    return result;
  },

  refs: [
    {
      t: "Mehran R, Aymong ED, Nikolsky E, et al. A simple risk score for prediction of contrast-induced nephropathy after percutaneous coronary intervention. J Am Coll Cardiol. 2004;44(7):1393-1399. Methods, multivariate analysis, Table 3 and Figure 5.",
      u: "https://doi.org/10.1016/j.jacc.2004.06.068",
    },
    {
      t: "Mehran et al., JACC 2004, Figures 2 and 3. The solid bars show the development dataset. Figure 3 covers in-hospital hemodialysis.",
      u: "https://jeffascenzo.com/Database%20Files/CIN%20Risk%20Score.pdf#page=5",
    },
    {
      t: "ESUR Guidelines on Contrast Media, renal adverse reactions: B.2.2 individualized hydration, B.2.3 exposure-specific contrast guidance, B.4.1 metformin and B.5 dialysis.",
      u: "https://esur-cm.org/index.php/en/b-renal-adverse-reactions",
    },
    {
      t: "KDIGO 2012 AKI guideline, Section 4: Table 15 PCI risk model; recommendation 4.5.1 against prophylactic dialysis solely for contrast removal.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4089629/",
    },
    {
      t: "ACR Manual on Contrast Media. General kidney safety guidance, separate from the PCI model.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Contrast-Manual",
    },
    {
      t: "Weisbord SD, Gallagher M, Jneid H, et al. Outcomes after Angiography with Sodium Bicarbonate and Acetylcysteine (PRESERVE trial). N Engl J Med. 2018;378(7):603-614.",
      u: "https://doi.org/10.1056/NEJMoa1710660",
    },
    {
      t: "van der Molen AJ et al. Post-contrast acute kidney injury, Part 1. ESUR recommendations. Eur Radiol. 2018;28:2845-2855.",
      u: "https://doi.org/10.1007/s00330-017-5246-5",
    },
  ],
};
