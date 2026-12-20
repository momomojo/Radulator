// Keep the typed decimal until validation. A number input may drop a comma.
const labInput = { type: "text", inputMode: "decimal", singleMeasurement: true };

const hcvEncephalopathy =
  "HCV Guidance assigns medication-suppressed encephalopathy 2 points and refractory encephalopathy 3 points.";

function measurement(value) {
  if (typeof value !== "number" && typeof value !== "string") return NaN;
  const text = String(value).trim();
  return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

function scored(value, points) {
  return `${value} → ${points} point${points === 1 ? "" : "s"}`;
}

export const ChildPugh = {
  id: "child-pugh",
  category: "Hepatology/Liver",
  name: "Child-Pugh Score",
  desc: "Classification of cirrhosis severity using five clinical measures.",
  guidelineVersion: "Child-Pugh (INR variant, 1.7–2.2)",
  keywords: [
    "cirrhosis",
    "liver function",
    "hepatic",
    "ascites",
    "encephalopathy",
    "CTP",
  ],
  tags: ["Hepatology", "Gastroenterology"],
  metaDesc:
    "Free Child-Pugh Score Calculator. Assess cirrhosis severity (Class A, B, C). Calculates points for bilirubin, albumin, INR, ascites, and encephalopathy.",
  info: {
    text: `Enter total bilirubin, albumin and INR from the current assessment. Assess ascites and hepatic encephalopathy. Check the units shown. Use a period for decimals.

This version gives 2 points for INR 1.7–2.2 inclusive. Some protocols extend this band through 2.3. Check the applicable protocol near this boundary.

Class A is 5–6 points, B is 7–9 and C is 10–15. Assess decompensating events and perioperative risk separately.`,
  },
  fields: [
    {
      id: "bilirubin",
      label: "Total Bilirubin",
      subLabel: "mg/dL",
      ...labInput,
    },
    {
      id: "albumin",
      label: "Serum Albumin",
      subLabel: "g/dL (divide g/L by 10)",
      ...labInput,
    },
    {
      id: "inr",
      label: "INR",
      subLabel: "1.7–2.2 scores 2 points in this version",
      ...labInput,
    },
    {
      id: "ascites",
      label: "Ascites",
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        { value: "slight", label: "Slight" },
        { value: "moderate", label: "Moderate to Severe" },
      ],
    },
    {
      id: "encephalopathy",
      label: "Hepatic Encephalopathy",
      subLabel: `Use the clinical grade here. ${hcvEncephalopathy} Check your protocol before choosing None.`,
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        { value: "grade1-2", label: "Grade I–II (mild to moderate)" },
        { value: "grade3-4", label: "Grade III–IV (severe)" },
      ],
    },
  ],
  compute: (values) => {
    const { bilirubin, albumin, inr, ascites, encephalopathy } = values ?? {};
    const bil = measurement(bilirubin);
    const alb = measurement(albumin);
    const ratio = measurement(inr);
    if (!Number.isFinite(bil)) {
      return { Error: "Please enter a valid bilirubin value (≥ 0 mg/dL). Use a period for decimals." };
    }
    if (!Number.isFinite(alb) || alb <= 0) {
      return { Error: "Please enter a valid albumin value (> 0 g/dL). Use a period for decimals." };
    }
    if (!Number.isFinite(ratio) || ratio <= 0) {
      return { Error: "Please enter a valid INR value (> 0). Use a period for decimals." };
    }
    if (!["none", "slight", "moderate"].includes(ascites)) {
      return { Error: "Please select ascites status." };
    }
    if (!["none", "grade1-2", "grade3-4"].includes(encephalopathy)) {
      return { Error: "Please select encephalopathy grade." };
    }

    // Decimal values beyond reliable Number precision can round across a cutoff.
    for (const lab of [bilirubin, albumin, inr]) {
      const digits = String(lab).trim().replace(".", "").replace(/^0+|0+$/g, "");
      if (digits.length > 15) {
        return { Error: "Check the reported lab values. Enter up to 15 significant digits per value." };
      }
    }

    const bilirubinPoints = bil < 2 ? 1 : bil <= 3 ? 2 : 3;
    const albuminPoints = alb > 3.5 ? 1 : alb >= 2.8 ? 2 : 3;
    // Song et al., Table 1, CP criteria. The two-point INR range includes 2.2.
    const inrPoints = ratio < 1.7 ? 1 : ratio <= 2.2 ? 2 : 3;
    const ascitesPoints = ascites === "none" ? 1 : ascites === "slight" ? 2 : 3;
    const encephalopathyPoints = encephalopathy === "none" ? 1 : encephalopathy === "grade1-2" ? 2 : 3;

    const total = bilirubinPoints + albuminPoints + inrPoints + ascitesPoints + encephalopathyPoints;
    const grade = total <= 6 ? "A" : total <= 9 ? "B" : "C";
    const clinicalFinding = ascitesPoints > 1 || encephalopathyPoints > 1;
    return {
      "Total Score": `${total} points`,
      "Child-Pugh Class": grade,
      "Clinical Context": clinicalFinding
        ? "Ascites or hepatic encephalopathy may indicate decompensation even at six points. " +
          "Assess for overt ascites, West Haven grade II or higher encephalopathy, or variceal bleeding. " +
          (encephalopathy === "grade1-2" ? "Distinguish grade I from grade II before deciding whether encephalopathy is overt. " : "") +
          "It is uncertain whether minimal ascites seen only on imaging or minimal hepatic encephalopathy counts as decompensation."
        : "Assess decompensation separately, including any history of ascites, encephalopathy or variceal bleeding.",
      "Surgical Risk": "Individual risk depends on the procedure, comorbidities and severity of liver disease. Use a procedure-specific risk assessment.",
      "Encephalopathy Convention": `Scored by clinical grade. ${hcvEncephalopathy} Check the applicable protocol.`,
      "INR Convention": "1.7–2.2 inclusive scores 2 points. Some protocols extend this band through 2.3.",
      "": "─────────────────────",
      "Points Breakdown": "",
      Bilirubin: scored(`${String(bilirubin).trim()} mg/dL`, bilirubinPoints),
      Albumin: scored(`${String(albumin).trim()} g/dL`, albuminPoints),
      INR: scored(String(inr).trim(), inrPoints),
      Ascites: scored(["None", "Slight", "Moderate to severe"][ascitesPoints - 1], ascitesPoints),
      Encephalopathy: scored(["None", "Grade I–II", "Grade III–IV"][encephalopathyPoints - 1], encephalopathyPoints),
      _severity: grade === "C" ? "danger" : grade === "B" || clinicalFinding ? "warning" : "neutral",
    };
  },
  refs: [
    {
      t: "Song et al. J Cancer, 2017, Table 1 (CP criteria). Laboratory thresholds including INR 1.7–2.2, and class totals.",
      u: "https://www.jcancer.org/v08p4155.htm",
    },
    {
      t: "Kim et al. Bladder Cancer, 2021, Table 2. All five Child-Pugh components and class totals.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11181825/table/blc-7-blc211536-t002/",
    },
    {
      t: "AASLD-IDSA HCV Guidance, Table 4. Moderate to severe ascites and class point totals. This table differs on INR and explicitly addresses treatment-suppressed and refractory encephalopathy.",
      u: "https://www.hcvguidelines.org/guidance/methods/table-4-child-turcotte-pugh-ctp-classification-of-cirrhosis-severity/",
    },
    {
      t: "AASLD guidance on ascites and clinical decompensation in cirrhosis.",
      u: "https://www.aasld.org/practice-guidelines/diagnosis-evaluation-and-management-ascites-spontaneous-bacterial-peritonitis",
    },
    {
      t: "Baveno VII, statements 5.4 and 5.6. Overt events and uncertainty with minimal findings.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11090185/",
    },
    {
      t: "ACG Clinical Guideline Highlights. Perioperative Risk Assessment and Management in Patients With Cirrhosis. 2025.",
      u: "https://webfiles.gi.org/GuidelineHighlights/perioperative-highlights.pdf#page=1",
    },
    {
      t: "University of Washington, Hepatitis C Online. Child-Turcotte-Pugh calculator using the alternative 1.7–2.3 INR convention.",
      u: "https://www.hepatitisc.uw.edu/page/clinical-calculators/ctp",
    },
    {
      t: "Pugh RN, Murray-Lyon IM, Dawson JL, et al. Transection of the oesophagus for bleeding oesophageal varices. Br J Surg. 1973;60(8):646-649.",
      u: "https://doi.org/10.1002/bjs.1800600817",
    },
  ],
};
