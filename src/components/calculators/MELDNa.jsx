/**
 * MELD 3.0 / MELD-Na Calculator
 *
 * Current OPTN allocation model:
 * MELD 3.0 adult path (age at registration >=18):
 * 1.33(if female) + 4.56*ln(bilirubin) + 0.82*(137-Na)
 * - 0.24*(137-Na)*ln(bilirubin) + 9.09*ln(INR)
 * + 11.14*ln(creatinine) + 1.85*(3.5-albumin)
 * - 1.83*(3.5-albumin)*ln(creatinine) + 6
 *
 * MELD 3.0 registered-before-18 path (candidate currently at least age 12):
 * same laboratory terms with +7.33 constant for all sexes.
 *
 * Temporary legacy option:
 * MELD-Na (OPTN 2016), preserved for comparison/education.
 */

const MODEL_MELD3 = "meld3";
const MODEL_LEGACY_MELD_NA = "legacy-meld-na";
const OPTN_MELD_POLICY =
  "https://www.hrsa.gov/sites/default/files/hrsa/optn/optn_policies.pdf#page=186";
const DIALYSIS_CRITERION =
  "two or more dialysis treatments or 24 hours of continuous veno-venous hemodialysis (CVVHD) in the 7 days before the serum creatinine test";
const MELD3_ROUNDING_POLICY =
  "Nearest whole number. This local implementation rounds exact halves up. OPTN Policy 9.1.D does not specify an exact-half tie convention.";

const dialysisSummary = (met) => `${met ? "Yes" : "No"} (${DIALYSIS_CRITERION})`;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const MAX_DECIMALS = 6;
const INPUT_SCALE = 10 ** MAX_DECIMALS;
const PRECISION_ERROR =
  "Radulator accepts up to six decimal places for ages and laboratory results. Check the original value. Do not round a measurement to fit this limit. Ask the transplant team to verify the result.";

// NaN indicates missing or malformed input. A separate precision error lets us
// reject a valid decimal before Number() can move it across a clinical bound.
const parseNumericInput = (value) => {
  if (typeof value !== "number" && typeof value !== "string") return NaN;
  const text = String(value).trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN;
  const number = Number(text);
  const [mantissa, exponent = "0"] = text.split(/e/i);
  if (!Number.isFinite(number)) return NaN;
  if (number === 0) return /[1-9]/.test(mantissa) ? NaN : 0;

  const fraction = mantissa.split(".")[1] ?? "";
  let places = fraction.length - Number(exponent);
  for (let i = mantissa.length - 1; places > MAX_DECIMALS && i >= 0; i -= 1) {
    if (mantissa[i] === ".") continue;
    if (mantissa[i] !== "0") break;
    places -= 1;
  }
  return places > MAX_DECIMALS ? PRECISION_ERROR : number;
};

// With zero log terms the equation is linear. Recover the validated inputs
// as millionths after clamping. All products fit in safe integer arithmetic.
function roundLinearMeld3(sodium, albumin, adjusted) {
  const sodiumGap = 137 * INPUT_SCALE - Math.round(sodium * INPUT_SCALE);
  const albuminGap = 3.5 * INPUT_SCALE - Math.round(albumin * INPUT_SCALE);
  const hundredths =
    (adjusted ? 733 : 600) * INPUT_SCALE + 82 * sodiumGap + 185 * albuminGap;
  return Math.round(hundredths / (100 * INPUT_SCALE));
}

// The platform logarithm can land on either side of a half. The margin
// is a conservative local accuracy guard, never a rounding adjustment.
const nearHalf = (raw) =>
  raw > 6 && raw < 40 && Math.abs(raw - Math.floor(raw) - 0.5) < 1e-10;
const ROUNDING_ERROR =
  "Too close to a rounding boundary for reliable scoring here. Verify the unrounded inputs with the transplant team before using a score.";

const selectedModel = (vals) => vals?.scoringModel || MODEL_MELD3;
const isMeld3Selected = (vals) => selectedModel(vals) === MODEL_MELD3;
const isAdultMeld3Selected = (vals) => {
  const registrationAge = parseNumericInput(vals?.ageAtRegistration);
  return (
    isMeld3Selected(vals) &&
    Number.isFinite(registrationAge) &&
    registrationAge >= 18
  );
};

function validateSharedInputs(inputs) {
  const { creatinine: cr, bilirubin: bili, inr: inrVal, sodium: na, currentAge } = inputs;

  if (
    !Number.isFinite(cr) ||
    !Number.isFinite(bili) ||
    !Number.isFinite(inrVal) ||
    !Number.isFinite(na)
  ) {
    return {
      Error:
        "Please enter all required values (creatinine, bilirubin, INR, and sodium).",
    };
  }

  if (cr < 0.01 || cr > 40) {
    return { Error: "Creatinine must be between 0.01 and 40 mg/dL" };
  }
  if (bili < 0 || bili > 99) {
    return { Error: "Bilirubin must be between 0 and 99 mg/dL" };
  }
  if (inrVal < 0.5 || inrVal > 99) {
    return { Error: "INR must be between 0.5 and 99" };
  }
  if (na < 100 || na > 200) {
    return { Error: "Sodium must be between 100 and 200 mEq/L" };
  }

  if (!Number.isFinite(currentAge)) {
    const model = isMeld3Selected(inputs) ? "MELD 3.0" : "MELD-Na";
    return { Error: `Please enter current age for ${model}.` };
  }
  if (currentAge < 12) {
    return {
      Error:
        "MELD applies only when the candidate is currently at least 12 years old. Use PELD for younger candidates.",
    };
  }
  return { cr, bili, inrVal, na, currentAge };
}

function getMeld3PrognosisContext(score) {
  if (score <= 9) {
    return "MELD 3.0 numeric stratum 6-9. These numeric strata mirror bands used in peer-reviewed model evaluation; they are not qualitative risk categories or treatment/allocation recommendations. Higher scores correspond to higher 90-day waitlist mortality risk in transplant-candidate cohorts.";
  }
  if (score <= 19) {
    return "MELD 3.0 numeric stratum 10-19. These numeric strata mirror bands used in peer-reviewed model evaluation; they are not qualitative risk categories or treatment/allocation recommendations. Higher scores correspond to higher 90-day waitlist mortality risk in transplant-candidate cohorts.";
  }
  if (score <= 29) {
    return "MELD 3.0 numeric stratum 20-29. These numeric strata mirror bands used in peer-reviewed model evaluation; they are not qualitative risk categories or treatment/allocation recommendations. Higher scores correspond to higher 90-day waitlist mortality risk in transplant-candidate cohorts.";
  }
  if (score <= 39) {
    return "MELD 3.0 numeric stratum 30-39. These numeric strata mirror bands used in peer-reviewed model evaluation; they are not qualitative risk categories or treatment/allocation recommendations. Higher scores correspond to higher 90-day waitlist mortality risk in transplant-candidate cohorts.";
  }
  return "MELD 3.0 numeric stratum 40. These numeric strata mirror bands used in peer-reviewed model evaluation; they are not qualitative risk categories or treatment/allocation recommendations. This calculator does not determine listing, exception scores, organ offers, or treatment decisions.";
}

function computeLegacyMeldNa(inputs) {
  const validation = validateSharedInputs(inputs);
  if (validation.Error) return validation;

  const { cr, bili, inrVal, na } = validation;
  const notes = [];

  let adjustedCr = cr;
  if (adjustedCr < 1.0) {
    adjustedCr = 1.0;
    notes.push("Creatinine set to lower bound of 1.0 mg/dL");
  }

  if (inputs.dialysis) {
    adjustedCr = 4.0;
    notes.push(
      "Creatinine set to 4.0 mg/dL (dialysis criterion met)",
    );
  } else if (adjustedCr > 4.0) {
    adjustedCr = 4.0;
    notes.push("Creatinine capped at 4.0 mg/dL");
  }

  let adjustedBili = bili;
  if (adjustedBili < 1.0) {
    adjustedBili = 1.0;
    notes.push("Bilirubin set to lower bound of 1.0 mg/dL");
  }

  let adjustedINR = inrVal;
  if (adjustedINR < 1.0) {
    adjustedINR = 1.0;
    notes.push("INR set to lower bound of 1.0");
  }

  const meldRaw =
    (0.957 * Math.log(adjustedCr) +
      0.378 * Math.log(adjustedBili) +
      1.12 * Math.log(adjustedINR) +
      0.643) *
    10;

  if (nearHalf(meldRaw)) return { Error: ROUNDING_ERROR };
  let meld = Math.round(meldRaw);
  if (meld < 6) {
    meld = 6;
    notes.push("MELD score capped at minimum of 6");
  } else if (meld > 40) {
    meld = 40;
    notes.push("MELD score capped at maximum of 40");
  }

  let meldNa = meld;
  let adjustedNa = na;

  if (meld > 11) {
    if (adjustedNa < 125) {
      adjustedNa = 125;
      notes.push(
        "Sodium set to lower bound of 125 mEq/L for MELD-Na calculation",
      );
    } else if (adjustedNa > 137) {
      adjustedNa = 137;
      notes.push(
        "Sodium set to upper bound of 137 mEq/L for MELD-Na calculation",
      );
    }

    const naCorrection =
      1.32 * (137 - adjustedNa) - 0.033 * meld * (137 - adjustedNa);
    meldNa = Math.round(meld + naCorrection);
    meldNa = clamp(meldNa, 6, 40);
  } else {
    notes.push(
      "MELD-Na equals MELD (sodium correction only applies when MELD > 11)",
    );
  }

  const interpretation =
    "This legacy MELD-Na (OPTN 2016) result is for comparison and education only. Current OPTN allocation uses MELD 3.0. " +
    "It does not determine transplant evaluation, listing, priority, monitoring, or treatment.";

  const result = {
    "MELD Score": meld.toString(),
    "MELD-Na Score": meldNa.toString(),
    Eligibility:
      "Candidate currently age ≥12.",
    "Dialysis criterion": dialysisSummary(inputs.dialysis),
    "Prognosis Context":
      "Wiesner et al. (2003) reported 3-month mortality by original MELD in a transplant waiting-list cohort. These group rates cannot predict individual mortality from this MELD-Na score.",
    Interpretation: interpretation,
  };

  if (notes.length > 0) {
    result["Clinical Notes"] = notes.join("; ");
  }

  result._severity = "info";
  return result;
}

function computeMeld3(inputs) {
  const validation = validateSharedInputs(inputs);
  if (validation.Error) return validation;

  const { currentAge } = validation;
  const registrationAge = inputs.ageAtRegistration;
  if (!Number.isFinite(registrationAge)) {
    return { Error: "Please enter age at registration for MELD 3.0." };
  }
  if (registrationAge < 0) {
    return { Error: "Age at registration must be zero or greater." };
  }
  if (registrationAge > currentAge) {
    return { Error: "Age at registration cannot exceed current age." };
  }

  const albumin = inputs.albumin;
  if (!Number.isFinite(albumin)) {
    return { Error: "Please enter serum albumin for MELD 3.0." };
  }
  if (albumin < 0.5 || albumin > 9.9) {
    return { Error: "Albumin must be between 0.50 and 9.90 g/dL" };
  }

  const usesRegisteredBefore18Path = registrationAge < 18;
  const sex = inputs.sex;
  if (!usesRegisteredBefore18Path && !["male", "female"].includes(sex)) {
    return {
      Error: "Please select sex for adult MELD 3.0 calculation.",
    };
  }

  const { cr, bili, inrVal, na } = validation;
  const notes = [];

  let adjustedCr = cr;
  if (adjustedCr < 1.0) {
    adjustedCr = 1.0;
    notes.push("Creatinine set to lower bound of 1.0 mg/dL");
  }

  if (inputs.dialysis) {
    adjustedCr = 3.0;
    notes.push(
      "Creatinine set to 3.0 mg/dL for MELD 3.0 (dialysis criterion met)",
    );
  } else if (adjustedCr > 3.0) {
    adjustedCr = 3.0;
    notes.push("Creatinine capped at 3.0 mg/dL for MELD 3.0");
  }

  let adjustedBili = bili;
  if (adjustedBili < 1.0) {
    adjustedBili = 1.0;
    notes.push("Bilirubin set to lower bound of 1.0 mg/dL");
  }

  let adjustedINR = inrVal;
  if (adjustedINR < 1.0) {
    adjustedINR = 1.0;
    notes.push("INR set to lower bound of 1.0");
  }

  let adjustedNa = na;
  if (adjustedNa < 125) {
    adjustedNa = 125;
    notes.push(
      "Sodium set to lower bound of 125 mEq/L for MELD 3.0 calculation",
    );
  } else if (adjustedNa > 137) {
    adjustedNa = 137;
    notes.push(
      "Sodium set to upper bound of 137 mEq/L for MELD 3.0 calculation",
    );
  }

  let adjustedAlbumin = albumin;
  if (adjustedAlbumin < 1.5) {
    adjustedAlbumin = 1.5;
    notes.push("Albumin set to lower bound of 1.5 g/dL");
  } else if (adjustedAlbumin > 3.5) {
    adjustedAlbumin = 3.5;
    notes.push("Albumin set to upper bound of 3.5 g/dL");
  }

  const registrationPathAdjustment = usesRegisteredBefore18Path ? 1.33 : 0;
  const adultFemaleAdjustment =
    !usesRegisteredBefore18Path && sex === "female" ? 1.33 : 0;
  const raw =
    registrationPathAdjustment +
    adultFemaleAdjustment +
    4.56 * Math.log(adjustedBili) +
    0.82 * (137 - adjustedNa) -
    0.24 * (137 - adjustedNa) * Math.log(adjustedBili) +
    9.09 * Math.log(adjustedINR) +
    11.14 * Math.log(adjustedCr) +
    1.85 * (3.5 - adjustedAlbumin) -
    1.83 * (3.5 - adjustedAlbumin) * Math.log(adjustedCr) +
    6;

  const hasZeroLogTerms =
    adjustedBili === 1 && adjustedINR === 1 && adjustedCr === 1;
  if (!hasZeroLogTerms && nearHalf(raw)) return { Error: ROUNDING_ERROR };
  const wholeScore = hasZeroLogTerms
    ? roundLinearMeld3(adjustedNa, adjustedAlbumin, usesRegisteredBefore18Path || sex === "female")
    : Math.round(raw);
  const meld3 = clamp(wholeScore, 6, 40);

  if (usesRegisteredBefore18Path) {
    notes.push(
      "Registered-before-18 path used: MELD 3.0 applies +7.33 constant for all sexes",
    );
  } else if (sex === "female") {
    notes.push("Adult female MELD 3.0 sex term applied (+1.33)");
  }

  const result = {
    "MELD 3.0 Score": meld3.toString(),
    "Calculation Path": usesRegisteredBefore18Path
      ? "Registered before age 18; candidate currently age ≥12"
      : "Registered at age ≥18",
    "Dialysis criterion": dialysisSummary(inputs.dialysis),
    "Rounding Policy": MELD3_ROUNDING_POLICY,
    "Prognosis Context": getMeld3PrognosisContext(meld3),
    "Legacy MELD-Na": "Available in the temporary legacy option.",
    _severity: "info",
  };

  if (notes.length > 0) {
    result["Clinical Notes"] = notes.join("; ");
  }

  return result;
}

export const MELDNa = {
  id: "meld-na",
  category: "Hepatology/Liver",
  name: "MELD-Na Score",
  desc: "MELD 3.0 current OPTN allocation score with a temporary legacy MELD-Na option",
  guidelineVersion: "MELD 3.0 (OPTN Policy 9.1.D)",
  keywords: [
    "MELD 3.0",
    "MELD-Na",
    "liver transplant",
    "cirrhosis",
    "end-stage liver disease",
    "ESLD",
    "transplant priority",
  ],
  tags: ["Hepatology", "Transplant"],
  metaDesc:
    "Free MELD 3.0 Calculator with legacy MELD-Na option. Calculates the OPTN liver allocation score for candidates currently at least 12 years old using the registration-age-appropriate MELD 3.0 path.",

  info: {
    text:
      "MELD 3.0 is the current OPTN liver allocation score for candidates at least 12 years old. It updates MELD-Na by adding albumin, adult sex term handling, revised coefficients, interaction terms, sodium bounds, and a lower creatinine cap.\n\n" +
      "Current MELD 3.0 option:\n" +
      "• Currently age ≥12 and registered before age 18: MELD 3.0 path with +7.33 constant for all sexes\n" +
      "• Registered at age ≥18: adult MELD 3.0 path with +1.33 female term when applicable\n" +
      "• Creatinine cap is 3.0 mg/dL; bilirubin/INR lower bound is 1.0; sodium is bounded 125-137; albumin is bounded 1.5-3.5\n\n" +
      "• Accepted laboratory-entry ranges follow the OPTN calculator: bilirubin 0-99 mg/dL, sodium 100-200 mEq/L, INR 0.5-99, creatinine 0.01-40 mg/dL, and albumin 0.50-9.90 g/dL. The calculation bounds above are then applied.\n\n" +
      "• Radulator accepts up to six decimal places for numeric inputs. This local limit applies to both models. Do not round a measurement to fit.\n\n" +
      "Temporary legacy option (only for candidates currently age ≥12):\n" +
      "• MELD-Na (OPTN 2016) remains available for comparison and education. The original MELD cohort mortality rates do not give an individual MELD-Na prognosis.\n\n" +
      "• Use PELD for candidates under age 12.\n\n" +
      "Outputs are educational and do not determine listing, exception scores, organ offers, or treatment decisions.",
    link: {
      label: "View current OPTN Policy 9.1.D (MELD score)",
      url: OPTN_MELD_POLICY,
    },
  },

  fields: [
    {
      id: "scoringModel",
      label: "Scoring model",
      subLabel: "MELD 3.0 is the default. Both options require current age ≥12.",
      type: "radio",
      opts: [
        {
          value: MODEL_MELD3,
          label: "MELD 3.0 current allocation score",
        },
        {
          value: MODEL_LEGACY_MELD_NA,
          label: "Temporary legacy MELD-Na",
        },
      ],
    },
    {
      id: "currentAge",
      label: "Current Age",
      subLabel: "years (minimum 12 for either MELD model)",
      type: "number",
    },
    {
      id: "ageAtRegistration",
      label: "Age at Registration",
      subLabel: "years (non-negative; determines MELD 3.0 path)",
      type: "number",
      showIf: isMeld3Selected,
    },
    {
      id: "sex",
      label: "Sex for Adult MELD 3.0 Calculation",
      helpText:
        "Select Male or Female in consultation with the candidate and consistent with current OPTN guidance. Select Female when sex recorded at birth is female or, for example, when sex recorded at birth was male and the candidate is currently taking feminizing gender affirming hormone therapy. Select Male when sex recorded at birth is male or, for example, when sex recorded at birth was female and the candidate is currently taking masculinizing gender affirming hormone therapy.",
      type: "radio",
      opts: [
        { value: "male", label: "Male" },
        { value: "female", label: "Female" },
      ],
      showIf: isAdultMeld3Selected,
    },
    {
      id: "creatinine",
      label: "Creatinine",
      subLabel: "mg/dL (0.01-40)",
      type: "number",
    },
    {
      id: "bilirubin",
      label: "Total Bilirubin",
      subLabel: "mg/dL (0-99)",
      type: "number",
    },
    {
      id: "inr",
      label: "INR",
      subLabel: "0.5-99",
      type: "number",
    },
    {
      id: "sodium",
      label: "Sodium",
      subLabel: "mEq/L (100-200)",
      type: "number",
    },
    {
      id: "albumin",
      label: "Serum Albumin",
      subLabel: "g/dL (0.50-9.90)",
      type: "number",
      showIf: isMeld3Selected,
    },
    {
      id: "dialysis",
      label: `Did the candidate receive ${DIALYSIS_CRITERION}?`,
      type: "radio",
      required: true,
      opts: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
  ],

  compute: (vals = {}) => {
    // Keep explicit booleans for existing callers. An unanswered radio is unknown.
    if (![true, false, "yes", "no"].includes(vals.dialysis)) {
      return { Error: "Please select Yes or No for the dialysis criterion." };
    }
    const inputs = {
      ...vals,
      dialysis: vals.dialysis === true || vals.dialysis === "yes",
    };
    const legacy = selectedModel(inputs) === MODEL_LEGACY_MELD_NA;
    const fields = ["creatinine", "bilirubin", "inr", "sodium", "currentAge"];
    if (!legacy) fields.push("ageAtRegistration", "albumin");
    for (const field of fields) {
      const parsed = parseNumericInput(vals[field]);
      if (parsed === PRECISION_ERROR) return { Error: PRECISION_ERROR };
      inputs[field] = parsed;
    }
    return legacy ? computeLegacyMeldNa(inputs) : computeMeld3(inputs);
  },

  refs: [
    {
      t: "OPTN Policy 9.1.D - MELD Score",
      u: OPTN_MELD_POLICY,
    },
    {
      t: "OPTN/HRSA MELD and PELD Calculators User Guide",
      u: "https://www.hrsa.gov/sites/default/files/hrsa/optn/meld-peld-calculator-user-guide.pdf",
    },
    {
      t: "OPTN/HRSA Policy Notice - Improving Liver Allocation: MELD, PELD, Status 1A, Status 1B",
      u: "https://www.hrsa.gov/sites/default/files/hrsa/optn/policy-guid-change_impr-liv-alloc-meld-peld-sta-1a-sta-1b_liv.pdf",
    },
    {
      t: "Kim WR et al. Gastroenterology 2021 - MELD 3.0",
      u: "https://doi.org/10.1053/j.gastro.2021.08.050",
    },
    {
      t: "Kim WR et al. New England Journal of Medicine 2008 - MELD-Na Development",
      u: "https://doi.org/10.1056/NEJMoa0801209",
    },
    {
      t: "Kamath PS et al. Hepatology 2001 - Original MELD Score",
      u: "https://doi.org/10.1053/jhep.2001.22172",
    },
    {
      t: "OPTN/UNOS 2015 Policy Notice, 9.1.D - Legacy MELD-Na formula",
      u: "https://unos.org/wp-content/uploads/Policy_Notice_07-2015-1.pdf#page=114",
    },
    {
      t: "Wiesner R et al. Gastroenterology 2003 - Original MELD waitlist cohort",
      u: "https://pubmed.ncbi.nlm.nih.gov/12512033/",
    },
  ],
};
