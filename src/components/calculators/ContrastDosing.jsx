/**
 * IV Contrast Dosing Calculator
 * Iodinated Contrast Media Dosing for CT Studies
 *
 * Calculates weight-based contrast dosing with lean body weight adjustment,
 * iodine delivery rate, and renal-safety context based on eGFR, AKI, and
 * dialysis status.
 *
 * Primary Sources:
 * - ACR Manual on Contrast Media 2026
 * - ESUR Guidelines on Contrast Media Version 10.0
 * - Davenport MS, et al. Radiology. 2020;294(3):660-668 (ACR/NKF Consensus)
 * - Zanardo et al., Insights Imaging 2020;11:132 (measured LBW in abdominal CT)
 */

// Exact NIST conversions to kg and cm. Keep the decimal ratio for the BMI
// boundary too, since 76.8 / (1.6 * 1.6) otherwise falls just below 30.
const metricUnits = {
  kg: [1n, 1n], lbs: [45359237n, 100000000n],
  cm: [1n, 1n], in: [254n, 100n],
};

// Native number controls can turn "3,5" into "35" before React sees it.
// Keep the entered text for the calculator's existing decimal checks.
const decimalInput = { type: "text", inputMode: "decimal", markLineBreaks: true };

function strictDecimal(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const amount = Number(text);
  if (!Number.isFinite(amount)) return null;
  const [whole, fraction = ""] = text.split(".");
  const numerator = BigInt(`${whole || "0"}${fraction}`);
  const denominator = 10n ** BigInt(fraction.length);
  return { text, numerator, denominator, amount };
}

// Compare the entered digits before display rounding, including values
// that would otherwise be silently coerced to the neighboring threshold.
function compareDecimal(value, limit) {
  const maximum = strictDecimal(limit);
  return value.numerator * maximum.denominator - maximum.numerator * value.denominator;
}

function metric(value, unit) {
  const parsed = strictDecimal(value);
  if (!parsed || parsed.amount <= 0) return null;
  const [multiplier, divisor] = metricUnits[unit];
  const numerator = parsed.numerator * multiplier;
  const denominator = parsed.denominator * divisor;
  const amount = Number(numerator) / Number(denominator);
  return Number.isFinite(amount) && amount > 0 ? { amount, numerator, denominator } : null;
}

// All ratios here are nonnegative. Compare against the cap and round reported
// amounts using the entered decimal values, even at exact half-unit ties.
function rounded(numerator, denominator) {
  return (2n * numerator + denominator) / (2n * denominator);
}

// Boer equation (Zanardo et al., 2018, Eq. 2) with the existing 40–100% bounds.
// Put kg and cm over one denominator and express the coefficients in thousandths.
function leanWeight(mass, stature, sex) {
  const scale = mass.denominator * stature.denominator;
  const kg = mass.numerator * stature.denominator;
  const cm = stature.numerator * mass.denominator;
  const estimate = sex === "male"
    ? 407n * kg + 267n * cm - 19200n * scale
    : 252n * kg + 473n * cm - 48300n * scale;
  const lower = 400n * kg;
  const upper = 1000n * kg;
  const numerator = estimate < lower ? lower : estimate > upper ? upper : estimate;
  return { numerator, denominator: 1000n * scale, limited: numerator !== estimate };
}

const iodineTargets = { routine: 400, hepatic: 550, cta: 350, coronary: 300, multiphase: 500 };
// Each peripheral option binds one site and gauge. Never infer the site from a gauge alone.
const handLimit = 1.5;
const accessOptions = [
  { value: "18g_arm", label: "18G — Antecubital or large forearm vein", maxRate: 6 },
  { value: "20g_arm", label: "20G — Antecubital or large forearm vein", maxRate: 5 },
  { value: "22g_arm", label: "22G — Antecubital vein", maxRate: 5 },
  { value: "18g_hand", label: "18G — Hand or wrist", maxRate: handLimit },
  { value: "20g_hand", label: "20G — Hand or wrist", maxRate: handLimit },
  { value: "22g_hand", label: "22G — Hand or wrist", maxRate: handLimit },
  { value: "other_peripheral", label: "Other or uncertain peripheral site or gauge" },
  { value: "power_port", label: "Power Port (verify device limits)" },
  { value: "central", label: "Central Line (verify device limits)" },
];
const studyMax = { routine: 3, hepatic: 5, cta: 5, coronary: 5, multiphase: 4 };
const studyNames = {
  routine: "Routine Enhanced CT",
  hepatic: "Hepatic/Solid Organ CT",
  cta: "CT Angiography",
  coronary: "Coronary CTA",
  multiphase: "Multiphase CT",
};
const studyLabel = (study) => `${studyNames[study]} (${iodineTargets[study]} mg I/kg)`;

const volumeConcern = "heart_failure_or_hypervolemia";

function needsVolumeAssessment({ renal_status, egfr, volume_expansion_risk }) {
  // Keep a reported concern visible and editable even on a different renal pathway.
  if (volume_expansion_risk) return true;
  if (renal_status === "aki" || renal_status === "dialysis_residual") return true;
  const value = strictDecimal(egfr);
  return renal_status === "stable" && !!value && compareDecimal(value, 45) <= 0n;
}

function reassessVolumeRisk({ volume_expansion_risk }) {
  // An eGFR edit can cross the threshold mid-keystroke. Only explicit reassessment
  // or resetting the exam can withdraw an affirmative safety finding.
  return volume_expansion_risk === volumeConcern ? [] : ["volume_expansion_risk"];
}

function isKnownPeripheral(accessValue) {
  return accessOptions.some(option => option.value === accessValue && option.maxRate);
}

function clearInjectionPlan() {
  return ["planned_injection_rate", "injection_system_confirmed"];
}

// ACR 2026, Injection of Contrast Media, PDF p. 16. A generic catheter
// designation cannot establish power-injection compatibility or flow limits.
function injectionPlan(access, study, concentration, volume, plannedRate, systemConfirmed) {
  if (!access.maxRate) {
    return {
      "Injection Rate": access.value === "other_peripheral"
        ? "Withheld. Review the peripheral site, catheter gauge and device limits with the radiology team. Reduce hand or wrist flow when feasible."
        : "Withheld. Verify power-injection compatibility, flow and pressure limits for the entire access system with the manufacturer before planning injection.",
    };
  }
  if (!plannedRate || !systemConfirmed) {
    return {
      "Injection System": plannedRate ? "Not confirmed for the entered rate" : "No rate entered",
      "Injection Rate": "Withheld. Enter an exact local protocol rate only after confirming the entire system (site, gauge, pressure limit, contrast agent, temperature and device labeling). The site/gauge preset is an application ceiling only, not a recommended rate or minimum.",
    };
  }
  const rate = plannedRate.amount;
  const idr = (concentration * rate) / 1000;
  const angiography = study === "cta" || study === "coronary";
  const target = angiography ? 1.5 : 1;
  const delta = plannedRate.numerator * BigInt(concentration) - BigInt(1000 * target) * plannedRate.denominator;
  const rounded = Number(idr.toPrecision(5));
  const relation = rounded === target && delta !== 0n ? (delta < 0n ? "<" : ">") : "";
  const duration = volume / rate;
  return {
    "Injection System": "Confirmed by user for the entered rate",
    "Injection Rate": `${plannedRate.text} mL/s`,
    "Iodine Delivery Rate (IDR)": `${relation}${rounded} g I/s` + (delta < 0n
      ? ` — Below the ${angiography ? "CTA" : "CT"} planning target. Review the protocol and access with the radiologist.`
      : ""),
    "Injection Duration": duration < 0.01 ? "<0.01 seconds" : `~${Number(duration.toFixed(2))} seconds`,
    "Saline Flush": `30 mL example at ${plannedRate.text} mL/s. Follow the diagnostic protocol and access limits.`,
  };
}

export const ContrastDosing = {
  id: "contrast-dosing",
  category: "Radiology",
  name: "IV Contrast Dosing",
  desc: "Iodinated contrast protocol-planning aid for CT with renal-safety context",
  keywords: ["iodine", "contrast media", "IV contrast", "iohexol", "iodixanol"],
  tags: ["Radiology", "Safety"],
  guidelineVersion: "ACR Manual on Contrast Media 2026 (renal safety and warming context)",
  metaDesc:
    "Free IV contrast protocol-planning aid for CT. Weight-based iodinated contrast dosing with lean body weight adjustment, iodine delivery rate (IDR), and eGFR/AKI/dialysis renal-safety context.",

  info: {
    text: `This calculator provides iodinated contrast protocol-planning support for adult CT imaging, with renal-safety and warming context from the ACR Manual on Contrast Media 2026.

The study-type iodine targets, BMI switch, 150 mL cap, flow ceilings and saline flush are encoded planning defaults. No injection rate is selected by default. These are adult examples only. ACR renal and warming guidance does not establish the dosing presets. Confirm the diagnostic protocol, catheter and power-injector limits, contrast labeling, and institutional policy before administration.

Key Features:
• Weight-based dosing with lean body weight (LBW) adjustment for BMI ≥30
• Iodine Delivery Rate (IDR), duration and flush estimates require an entered local protocol rate and confirmation of the entire injection system. The app ceiling cannot establish device compatibility.
• eGFR, AKI, and dialysis-specific renal-safety pathways
• ACR prefers antecubital or large forearm veins for power injection. For a hand or wrist IV, reduce flow when feasible regardless of gauge.
• Peripheral saline flush example

Dosing Approach:
• Standard TBW dosing: 300-550 mg I/kg based on study type
• At BMI ≥30, the preset substitutes 630 mg I/kg estimated LBW for the study target. Zanardo et al. (2020) studied measured LBW in abdominal CT and did not establish this substitution for other exams.
• IDR planning thresholds for review are 1.5 g I/s for CTA and 1.0 g I/s otherwise.

ACR 2026 renal-safety boundaries for IV iodinated contrast:
• Stable eGFR ≥30 without major risk factors: routine prophylaxis is not indicated
• Stable eGFR 30–45 inclusive: consider prophylaxis only in individual high-risk circumstances, such as ICU care or recently resolved AKI
• AKI or stable eGFR <30: individualized risk-benefit assessment and isotonic IV volume expansion when appropriate
• Maintenance dialysis with residual kidney function: prophylaxis is recommended; individualize fluid volume with the treating team
• Before volume expansion, assess heart failure and other hypervolemic conditions

Acute reactions require an emergency response protocol; use the official ACR adult or pediatric reaction card linked in References. This dosing aid does not manage an acute reaction.`,
    link: {
      label: "View ACR Manual on Contrast Media",
      url: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/ACR-Manual-on-Contrast-Media.pdf",
    },
  },

  fields: [
    // SECTION 1: PATIENT DEMOGRAPHICS
    {
      id: "weight_unit",
      clearOnChange: (values) => values.weight_unit ? ["weight"] : [],
      label: "Weight Unit",
      type: "radio",
      opts: [
        { value: "kg", label: "Kilograms (kg)" },
        { value: "lbs", label: "Pounds (lbs)" },
      ],
    },
    {
      id: "weight",
      label: "Patient Weight",
      ...decimalInput,
      subLabel: "Enter weight in the selected unit. Use a period for decimals.",
    },
    {
      id: "height_unit",
      clearOnChange: (values) => values.height_unit ? ["height"] : [],
      label: "Height Unit",
      type: "radio",
      opts: [
        { value: "cm", label: "Centimeters (cm)" },
        { value: "in", label: "Inches (in)" },
      ],
    },
    {
      id: "height",
      label: "Patient Height",
      ...decimalInput,
      subLabel: "Enter height in the selected unit. Use a period for decimals.",
    },
    {
      id: "sex",
      label: "Sex",
      type: "radio",
      opts: [
        { value: "male", label: "Male" },
        { value: "female", label: "Female" },
      ],
    },

    // SECTION 2: RENAL FUNCTION
    {
      id: "egfr",
      clearOnChange: reassessVolumeRisk,
      label: "eGFR",
      ...decimalInput,
      subLabel: "mL/min/1.73m² when known. Use a period for decimals. eGFR is unreliable for AKI risk stratification.",
    },
    {
      id: "renal_status",
      clearOnChange: reassessVolumeRisk,
      label: "Renal Function Status",
      type: "radio",
      opts: [
        { value: "stable", label: "Stable renal function / no known AKI" },
        { value: "aki", label: "Known or suspected AKI" },
        {
          value: "dialysis_residual",
          label:
            "Maintenance dialysis with residual kidney function or uncertain urine output",
        },
        {
          value: "dialysis_anuric",
          label: "Anuric maintenance dialysis without a functioning transplant",
        },
        { value: "unknown", label: "Unknown / not assessed" },
      ],
    },
    {
      id: "volume_expansion_risk",
      label: "IV Volume Expansion Safety",
      type: "radio",
      subLabel:
        "Assess before prophylaxis; volume expansion can be harmful in heart failure or hypervolemia",
      showIf: needsVolumeAssessment,
      opts: [
        {
          value: "none_known",
          label: "No known heart failure or hypervolemic condition",
        },
        {
          value: volumeConcern,
          label: "Heart failure, hypervolemia, or uncertain volume tolerance",
        },
        { value: "uncertain", label: "Not yet assessed" },
      ],
    },

    // SECTION 3: CONTRAST SELECTION
    {
      id: "contrast_agent",
      clearOnChange: clearInjectionPlan,
      label: "Contrast Agent / Concentration",
      subLabel: "Confirm the iodine concentration on the product label.",
      type: "select",
      opts: [
        { value: "300", label: "300 mg I/mL" },
        { value: "320", label: "320 mg I/mL" },
        { value: "350", label: "350 mg I/mL" },
        { value: "370", label: "370 mg I/mL" },
      ],
    },

    // SECTION 4: STUDY TYPE
    {
      id: "study_type",
      clearOnChange: clearInjectionPlan,
      label: "Study Type",
      subLabel: "Targets use total body weight below BMI 30. At BMI ≥30 the preset uses estimated lean weight instead.",
      type: "select",
      opts: Object.keys(studyNames).map((value) => ({ value, label: studyNames[value] })),
    },

    // SECTION 5: IV ACCESS
    {
      id: "iv_access",
      clearOnChange: clearInjectionPlan,
      label: "IV Access Type",
      type: "select",
      subLabel:
        "Select the actual site and gauge. For hand or wrist access, use the lower-flow option even with a larger catheter. Verify local protocol and device limits.",
      opts: accessOptions,
    },
    {
      id: "planned_injection_rate",
      clearOnChange: () => ["injection_system_confirmed"],
      label: "Exact Local Protocol Injection Rate (mL/s)",
      ...decimalInput,
      showIf: (vals) => isKnownPeripheral(vals.iv_access),
      subLabel:
        "Optional. Use a period for decimals. Confirm the site, gauge, pressure limit, agent, temperature and device labeling.",
    },
    {
      id: "injection_system_confirmed",
      label: "Do the site, gauge, pressure limit, agent, temperature and device labeling support this rate?",
      type: "checkbox",
      showIf: (vals) =>
        isKnownPeripheral(vals.iv_access) && strictDecimal(vals.planned_injection_rate)?.amount > 0,
      helpText:
        "Dependent flow outputs remain withheld until the exact local rate and the entire injection system have been confirmed.",
    },
  ],

  compute: (vals) => {
    const {
      weight_unit,
      weight = "",
      height_unit,
      height = "",
      sex = "",
      egfr = "",
      renal_status = "",
      volume_expansion_risk = "",
      contrast_agent = "",
      study_type = "",
      iv_access = "",
      planned_injection_rate = "",
      injection_system_confirmed = false,
    } = vals ?? {};

    // Validate required fields
    if (!weight || !height || !["male", "female"].includes(sex)) {
      return { Error: "Please enter patient weight, height, and sex to calculate contrast dosing." };
    }
    if (!["kg", "lbs"].includes(weight_unit) || !["cm", "in"].includes(height_unit)) {
      return { Error: "Select both weight and height units before calculating." };
    }
    const access = accessOptions.find(option => option.value === iv_access);
    if (!["300", "320", "350", "370"].includes(contrast_agent) ||
        typeof study_type !== "string" || !Object.hasOwn(iodineTargets, study_type) ||
        !access) {
      return { Error: "Please select contrast agent, study type, and IV access to calculate dosing." };
    }
    if (!["", "stable", "aki", "dialysis_anuric", "dialysis_residual", "unknown"].includes(renal_status)) {
      return { Error: "Select a listed renal function status or leave it blank." };
    }
    const mass = metric(weight, weight_unit);
    const stature = metric(height, height_unit);
    if (!mass || !stature) {
      return { Error: "Please enter valid positive values for weight and height. Use a period for decimals. Enter one value without units or grouping separators." };
    }
    const egfrProvided = egfr !== "" && egfr !== null;
    const renalValue = strictDecimal(egfr);
    if (egfrProvided && !renalValue) {
      return { Error: "Please enter a non-negative eGFR value or leave it blank. Use a period for decimals. Enter one value without units or grouping separators." };
    }

    const stableValue = renal_status === "stable" && egfrProvided;
    const atLeast30 = stableValue && compareDecimal(renalValue, 30) >= 0n;
    const conditionalProphylaxisPathway = atLeast30 && compareDecimal(renalValue, 45) <= 0n;

    const weightKg = mass.amount;
    const heightCm = stature.amount;
    const bmi = weightKg * 10000 / (heightCm * heightCm);
    // kg / (cm / 100)² ≥ 30 simplifies to 1000 × kg ≥ 3 × cm².
    const useLeanWeight = 1000n * mass.numerator * stature.denominator ** 2n >=
      3n * mass.denominator * stature.numerator ** 2n;

    const lean = leanWeight(mass, stature, sex);
    const dosingWeight = useLeanWeight ? lean : mass;
    const dosingBasis = useLeanWeight ? "LBW (BMI ≥30)" : "Total Body Weight";
    // Existing local preset. The Zanardo trial used measured lean mass.
    const targetPerKg = useLeanWeight ? 630 : iodineTargets[study_type];
    const concentration = Number(contrast_agent);
    const target = dosingWeight.numerator * BigInt(targetPerKg);
    const volumeDenominator = dosingWeight.denominator * BigInt(concentration);
    const targetVolume = rounded(target, volumeDenominator);
    const maxVolume = 150n;
    const volumeCapped = target > maxVolume * volumeDenominator;
    const contrastVolume = volumeCapped ? Number(maxVolume) : Number(target) / Number(volumeDenominator);
    if (!Number.isFinite(bmi) || bmi <= 0 || !Number.isFinite(contrastVolume) ||
        contrastVolume <= 0 || targetVolume < 1n) {
      return { Error: "Verify adult measurements and units before calculating a planning volume." };
    }

    const cappedDose = maxVolume * BigInt(concentration);
    const targetDose = rounded(target, dosingWeight.denominator);
    const plannedDose = volumeCapped ? cappedDose : targetDose;
    const plannedPerKg = volumeCapped
      ? rounded(cappedDose * dosingWeight.denominator, dosingWeight.numerator)
      : targetPerKg;

    let plannedRate = null;
    if (access.maxRate && planned_injection_rate !== "" && planned_injection_rate !== null && planned_injection_rate !== undefined) {
      plannedRate = strictDecimal(planned_injection_rate);
      const ceiling = Math.min(access.maxRate, studyMax[study_type]);
      if (!plannedRate || plannedRate.amount <= 0) {
        return { Error: "Enter a positive local protocol injection rate. Use a period for decimals. Enter one value without grouping separators." };
      }
      if (plannedRate.amount < Number.EPSILON) {
        return { Error: "This rate is too small for a reliable numerical calculation. Check the rate and units." };
      }
      if (compareDecimal(plannedRate, ceiling) > 0n) {
        return { Error: `The local protocol rate must not exceed the ${ceiling} mL/s application ceiling for this study and site. Verify the entire injection system.` };
      }
      if (!Number.isFinite(contrastVolume / plannedRate.amount)) {
        return { Error: "The local protocol injection rate is too small to produce a finite planning duration. Verify the local protocol rate." };
      }
    }

    // Renal-safety context from ACR Manual on Contrast Media 2026.
    let renalContext = "";
    let renalRecommendation = "";
    let volumeExpansionSafety = "";
    let diagnosticDoseNote = "";
    let higherRiskRenalPathway = false;
    let warnings = [];

    if (renal_status === "aki") {
      higherRiskRenalPathway = true;
      renalContext =
        "Known or suspected AKI takes priority over a single eGFR; weigh the expected diagnostic benefit of IV contrast against renal risk with the treating team.";
      renalRecommendation =
        "IV isotonic volume expansion is indicated when clinically feasible; 0.9% normal saline is preferred, but the ideal infusion rate and volume are unknown. Use an individualized institutional regimen.";
    } else if (renal_status === "dialysis_anuric") {
      renalContext =
        "Anuric maintenance dialysis without a functioning transplant. Confirm absence of residual kidney function and consider the volume and osmotic load.";
      renalRecommendation =
        "Prophylaxis is not indicated for contrast-induced acute kidney injury (CI-AKI) prevention in anuric maintenance dialysis.";
    } else if (renal_status === "dialysis_residual") {
      higherRiskRenalPathway = true;
      renalContext =
        "Maintenance dialysis with residual kidney function or uncertain urine output should be managed as a higher-risk renal state because loss of residual function remains possible.";
      renalRecommendation =
        "Confirm residual urine output. If residual kidney function is present, prophylaxis is recommended. Consult the treating team about the amount of isotonic fluid, if any, given the patient’s volume tolerance.";
    } else if (stableValue) {
      if (atLeast30) {
        renalContext = `Stable eGFR ${renalValue.text} mL/min/1.73m²: `;
        if (compareDecimal(renalValue, 45) >= 0n) {
          renalContext += "there is no evidence of elevated CI-AKI risk from IV iodinated contrast at eGFR ≥45.";
        } else if (compareDecimal(renalValue, 44) <= 0n) {
          renalContext += "CI-AKI risk is low, if present, in this range.";
        } else {
          renalContext += "The ACR manual does not assign a CI-AKI risk estimate between eGFR 44 and 45.";
        }
        renalRecommendation = "Prophylaxis is not indicated for stable eGFR ≥30 without major risk factors.";
        if (conditionalProphylaxisPathway) {
          renalRecommendation += " It may be considered only in individual high-risk circumstances, such as ICU care or recent AKI that has resolved.";
        }
      } else {
        higherRiskRenalPathway = true;
        renalContext =
          `Stable eGFR ${renalValue.text} mL/min/1.73m² is within the higher-risk <30 threshold. Contrast concern is relative, not absolute; weigh diagnostic benefit, alternatives, and renal risk.`;
        renalRecommendation =
          "IV isotonic volume expansion is indicated when clinically feasible; 0.9% normal saline is preferred, but the ideal infusion rate and volume are unknown. Use an individualized institutional regimen.";
      }
    } else if (renal_status === "stable") {
      renalContext =
        "Stable renal function was selected, but no eGFR was entered; the ACR eGFR threshold pathway cannot be assigned.";
      renalRecommendation =
        "Use the current renal assessment required by institutional screening policy when clinically indicated.";
    } else if (egfrProvided || renal_status === "unknown") {
      renalContext =
        "Renal function stability and AKI status are unknown. A single eGFR does not determine the appropriate prophylaxis pathway.";
      renalRecommendation =
        "Assess for AKI, severe CKD, dialysis/residual kidney function, and volume-expansion risk before applying renal-safety guidance.";
    }

    if (higherRiskRenalPathway) {
      diagnosticDoseNote =
        "Do not reduce the diagnostic contrast dose solely to mitigate CI-AKI risk. If IV contrast is clinically necessary, use a standard diagnostic dose after individualized risk-benefit assessment.";
    }

    const reportedVolumeRisk = volume_expansion_risk === volumeConcern;
    if (reportedVolumeRisk) {
      volumeExpansionSafety =
        "Heart failure or hypervolemia may make volume expansion harmful. If prophylaxis is considered, individualize or defer it with the responsible clinical team before initiation.";
    } else if (conditionalProphylaxisPathway) {
      volumeExpansionSafety = volume_expansion_risk === "none_known"
        ? "No known heart failure or hypervolemic condition was selected. If prophylaxis is considered for an individual high-risk circumstance, apply an institutional isotonic-fluid protocol and monitor volume tolerance."
        : "If prophylaxis is considered for an individual high-risk circumstance, assess volume tolerance, including heart failure and other hypervolemic conditions, before volume expansion.";
    } else if (higherRiskRenalPathway) {
      if (volume_expansion_risk === "none_known") {
        volumeExpansionSafety = renal_status === "dialysis_residual"
          ? "Confirm residual kidney function and agree with the treating team on whether fluid is appropriate and how much to give."
          : "No known heart failure or hypervolemic condition was selected. Apply the institutional isotonic-fluid protocol and monitor volume tolerance.";
      } else {
        volumeExpansionSafety =
          "Assess volume tolerance, including heart failure and other hypervolemic conditions, before volume expansion.";
      }
    }

    // Additional warnings
    if (volumeCapped) {
      const excess = targetVolume === maxVolume ? ">" : "";
      warnings.push(
        `Volume capped at ${maxVolume} mL (uncapped target: ${excess}${targetVolume} mL; the cap reduces planned iodine below target). Confirm diagnostic adequacy against the local protocol. This is a planning value, not proof of an administered dose.`,
      );
    }

    if (iv_access.endsWith("_hand")) {
      warnings.push(
        "Hand/wrist IV selected. ACR advises reducing flow when feasible. Verify site, catheter and entire injection-system limits.",
      );
    }

    if (iv_access === "22g_arm") {
      warnings.push("For rates of 3 mL/s or more, ACR prefers a 20G or larger catheter. Verify site and device limits.");
    }

    const contrastWarming =
      concentration === 300
        ? "Routine warming is not supported for lower-viscosity 300 mg I/mL agents; ACR 2026 found insufficient supportive evidence."
        : "Warming may be considered selectively to reduce viscosity and injection pressure for higher-viscosity agents or high-risk injections; it is not established as a routine requirement and must follow local handling policy.";

    const result = {
      "Planned Contrast Volume": `${volumeCapped ? maxVolume : targetVolume} mL`,
      "Total Iodine Dose": `${plannedDose.toLocaleString()} mg I (${plannedPerKg} mg I/kg ${dosingBasis})`,
      "Planning Basis": `Adult CT example at ${concentration} mg I/mL. Iodine reflects the unrounded planned volume after any cap. Verify the preset, product, access and injector limits against the local protocol before use.`,
      "Study Type": useLeanWeight ? studyNames[study_type] : studyLabel(study_type),
      "IV Access": access.label,
      ...injectionPlan(access, study_type, concentration, contrastVolume, plannedRate, injection_system_confirmed === true),
      "Contrast Warming": contrastWarming,
      "Acute Reaction Resources":
        "For a suspected acute reaction, activate the local emergency response and use the official ACR Adult or Pediatric Contrast Reaction Card linked in References; this dosing calculator is not a treatment algorithm.",
    };

    if (volumeCapped) {
      result["Uncapped Iodine Target"] = `${targetDose === cappedDose ? ">" : ""}${targetDose.toLocaleString()} mg I (${targetPerKg} mg I/kg ${dosingBasis}; before ${maxVolume} mL cap)`;
    }

    // Add body composition info
    const displayedBmi = bmi.toFixed(1);
    const leanTenths = rounded(lean.numerator * 10n, lean.denominator);
    const nearThreshold = !useLeanWeight && displayedBmi === "30.0" ? " (unrounded BMI below 30)" : "";
    result["Body Composition"] =
      `BMI: ${displayedBmi} kg/m²${nearThreshold} | LBW: ${leanTenths / 10n}.${leanTenths % 10n} kg | TBW: ${weightKg.toFixed(1)} kg`;
    if (lean.limited) {
      warnings.push("The Boer estimate was limited to 40–100% of total weight by the preset. Verify measurements, units and suitability before use.");
    }
    if (useLeanWeight) {
      result["LBW Dosing Applied"] =
        "The BMI ≥30 preset uses estimated LBW instead of the study target. Zanardo et al. (2020) studied measured LBW in abdominal CT. Confirm this preset is appropriate for this exam.";
    }

    if (renalContext) {
      result["Renal Safety Context"] = renalContext;
      result["Renal Recommendation"] = renalRecommendation;
    }
    if (volumeExpansionSafety) {
      result["Volume Expansion Safety"] = volumeExpansionSafety;
    }
    if (diagnosticDoseNote) {
      result["Diagnostic Dose"] = diagnosticDoseNote;
    }

    // Add warnings if present
    if (warnings.length > 0) {
      result["WARNINGS"] = warnings.join(" | ");
    }

    // Add protocol notes
    const protocolNotes = [];
    if (study_type === "hepatic") {
      protocolNotes.push(
        "Hepatic CT: Verify flow and phase timing against the local protocol and access limits",
      );
    }
    if (study_type === "cta" || study_type === "coronary") {
      protocolNotes.push(
        "CTA: Use bolus tracking or test bolus for optimal timing",
      );
    }
    protocolNotes.push(
      "Follow local injector monitoring policy, maintain patient communication, and observe the IV site during injection when feasible",
    );

    result["Protocol Notes"] = protocolNotes.join("; ");

    // The shared text fallback reads "normal saline" as a reassuring result.
    const flowWithheld = !access.maxRate || !plannedRate || injection_system_confirmed !== true;
    result._severity = higherRiskRenalPathway || reportedVolumeRisk || conditionalProphylaxisPathway || warnings.length || flowWithheld
      ? "warning" : "neutral";
    return result;
  },

  refs: [
    {
      t: "ACR Manual on Contrast Media 2026. American College of Radiology Committee on Drugs and Contrast Media.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/ACR-Manual-on-Contrast-Media.pdf",
    },
    {
      t: "ACR Adult Contrast Reaction Card (official quick-reference card).",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Adult.pdf",
    },
    {
      t: "ACR Pediatric Contrast Reaction Card (official quick-reference card).",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/Clinical/Contrast-Manual/Contrast-Reaction-Card-Pediatric.pdf",
    },
    {
      t: "ESUR Guidelines on Contrast Agents Version 10.0. European Society of Urogenital Radiology.",
      u: "https://www.esur.org/esur-guidelines-on-contrast-agents/",
    },
    {
      t: "Davenport MS, Perazella MA, Yee J, et al. Use of Intravenous Iodinated Contrast Media in Patients with Kidney Disease: Consensus Statements from the American College of Radiology and the National Kidney Foundation. Radiology. 2020;294(3):660-668.",
      u: "https://doi.org/10.1148/radiol.2019192094",
    },
    {
      t: "Zanardo M, et al. Lean body weight versus total body weight to calculate the iodinated contrast media volume in abdominal CT. Insights Imaging. 2020;11:132. Adult multiphasic abdominal CT with measured lean mass.",
      u: "https://doi.org/10.1186/s13244-020-00920-4",
    },
    {
      t: "Zanardo M, et al. Abdominal CT contrast dose adjustment and lean body weight. Eur Radiol Exp. 2018;2:41. Equation 2, Boer estimates.",
      u: "https://doi.org/10.1186/s41747-018-0074-1",
    },
    {
      t: "Bae KT. Intravenous contrast medium administration and scan timing at CT: considerations and approaches. Radiology. 2010;256(1):32-61.",
      u: "https://doi.org/10.1148/radiol.10090908",
    },
    {
      t: "McCullough PA, et al. Contrast-Induced Acute Kidney Injury. J Am Coll Cardiol. 2016;68(13):1465-1473.",
      u: "https://doi.org/10.1016/j.jacc.2016.05.099",
    },
    {
      t: "Roditi G, et al. Intravenous contrast medium extravasation: systematic review and updated ESUR Contrast Media Safety Committee Guidelines. Eur Radiol. 2022;32(5):3056-3066.",
      u: "https://doi.org/10.1007/s00330-021-08433-4",
    },
  ],
};
