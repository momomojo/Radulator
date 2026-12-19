// BCLC 2022, Fig. 1 and stage definitions. Child-Pugh is reported separately
// using the INR convention in Somnay et al., Table 2.
function positiveMeasurement(value) {
  if (typeof value === "string") {
    if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) return false;
    value = Number(value);
  }
  return Number.isFinite(value) && value > 0;
}

const liverReview = ["liver_reserve", "transplant_candidate"];

export const BCLCStaging = {
  id: "bclc-staging",
  category: "Hepatology/Liver",
  name: "BCLC Staging (HCC)",
  desc: "Barcelona Clinic Liver Cancer staging for hepatocellular carcinoma with a separate Child-Pugh score.",
  guidelineVersion: "BCLC 2022",
  keywords: ["HCC", "hepatocellular", "liver cancer", "Barcelona", "staging"],
  tags: ["Hepatology", "Oncology", "Staging"],
  metaDesc:
    "Free BCLC Staging Calculator for hepatocellular carcinoma. Use the 2022 staging framework with clinical liver reserve, cancer-related ECOG status and tumor extent.",

  info: {
    text: `Initial staging of confirmed hepatocellular carcinoma using BCLC 2022. Assess liver reserve clinically and attribute performance limitations to the cancer.

With preserved liver function, ECOG 0 and no macrovascular invasion or extrahepatic spread:
• Stage 0 (Very Early) — solitary tumor ≤2 cm
• Stage A (Early) — solitary tumor >2 cm or 2–3 tumors each ≤3 cm
• Stage B (Intermediate) — multifocal disease beyond stage A

• Stage C (Advanced) — macrovascular invasion or extrahepatic spread with preserved liver function and ECOG 0–2
• Stage D (End stage) — major cancer-related symptoms (ECOG 3–4) or severe liver dysfunction warranting transplant consideration with no transplant option

Child-Pugh is supplementary. Treatment choices and prognosis require multidisciplinary assessment. The 2026 treatment update is outside this calculator.`,
    link: {
      label: "View BCLC 2022 Guidelines",
      url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8866082/",
    },
  },

  fields: [
    // SECTION 1: TUMOR BURDEN
    {
      id: "tumor_number",
      label: "Number of Tumors",
      type: "radio",
      opts: [
        { value: "single", label: "Single tumor" },
        { value: "2-3", label: "2-3 tumors" },
        { value: ">3", label: "More than 3 tumors" },
      ],
    },
    {
      id: "largest_tumor_size",
      label: "Largest Tumor Size (cm)",
      type: "number",
      subLabel: "Diameter in cm",
    },
    {
      id: "all_tumors_size",
      label: "All Tumors ≤3 cm? (if multiple)",
      type: "radio",
      opts: [
        { value: "yes", label: "Yes - all tumors ≤3 cm" },
        { value: "no", label: "No - at least one tumor >3 cm" },
        { value: "na", label: "N/A - single tumor" },
      ],
    },

    // SECTION 2: VASCULAR INVASION & METASTASIS
    {
      id: "vascular_invasion",
      label: "Vascular Invasion",
      subLabel: "Macrovascular tumor invasion only",
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        {
          value: "portal_segmental",
          label: "Portal vein - segmental/sectoral",
        },
        { value: "portal_main", label: "Portal vein - left/right/main trunk" },
        { value: "hepatic_vein", label: "Hepatic vein invasion" },
      ],
    },
    {
      id: "extrahepatic_spread",
      label: "Extrahepatic Spread",
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        { value: "lymph_nodes", label: "Lymph node metastasis" },
        { value: "distant", label: "Distant metastasis (lung, bone, etc.)" },
      ],
    },

    // SECTION 3: PERFORMANCE STATUS
    {
      id: "ecog_ps",
      label: "ECOG Performance Status Scale",
      subLabel: "Use HCC-related limitations only. Exclude pre-existing disability. HCC-related ECOG 3–4 meets the symptom criterion for stage D regardless of transplant status.",
      type: "radio",
      opts: [
        { value: "0", label: "0 - Fully active, no restrictions" },
        {
          value: "1",
          label: "1 - Ambulatory and able to do light work, limited with strenuous activity",
        },
        {
          value: "2",
          label: "2 - Independent self-care, unable to work, up and about for more than half of waking hours",
        },
        { value: "3", label: "3 - Limited self-care, in bed or chair for more than half of waking hours" },
        { value: "4", label: "4 - Completely dependent for care and confined to bed or chair" },
        { value: "uncertain", label: "Uncertain attribution to HCC" },
      ],
    },

    // SECTION 4: LIVER FUNCTION
    {
      id: "bilirubin",
      clearOnChange: liverReview,
      label: "Total Bilirubin (mg/dL)",
      type: "number",
      subLabel: "Use labs from the same blood draw",
    },
    {
      id: "albumin",
      clearOnChange: liverReview,
      label: "Serum Albumin (g/dL)",
      type: "number",
      subLabel: "Check g/dL versus g/L",
    },
    {
      id: "inr",
      clearOnChange: liverReview,
      label: "INR",
      type: "number",
      subLabel: "1.7–2.2 scores 2 points in this Child-Pugh convention",
    },
    {
      id: "ascites",
      clearOnChange: liverReview,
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
      clearOnChange: liverReview,
      label: "Hepatic Encephalopathy",
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        { value: "grade1-2", label: "Grade 1-2 (mild confusion/lethargy)" },
        { value: "grade3-4", label: "Grade 3-4 (stupor/coma)" },
      ],
    },
    {
      id: "liver_reserve",
      label: "Clinical Liver Reserve",
      subLabel: "Hepatic decompensation, including jaundice, ascites or encephalopathy, indicates impaired reserve. Small or controlled ascites alone does not establish severe dysfunction. Assess severity clinically, independent of Child-Pugh class.",
      type: "radio",
      clearOnChange: ["transplant_candidate"],
      opts: [
        { value: "preserved", label: "Preserved" },
        { value: "impaired", label: "Impaired, but severe dysfunction is not established" },
        { value: "severe", label: "Severe dysfunction or decompensation judged to warrant transplant consideration" },
        { value: "uncertain", label: "Uncertain" },
      ],
    },

    // SECTION 5: TRANSPLANT ELIGIBILITY
    {
      id: "transplant_candidate",
      label: "Liver Transplant Candidate?",
      subLabel: "For the liver-only stage D criterion, confirm both severe dysfunction and the absence of a transplant option. Select Unknown if eligibility has not been established.",
      type: "radio",
      opts: [
        { value: "yes", label: "Yes - a transplant option is reported" },
        { value: "no", label: "No - clinical team confirmed no transplant option" },
        { value: "unknown", label: "Unknown" },
      ],
    },
  ],

  compute: (vals) => {
    if (!vals || typeof vals !== "object" || Array.isArray(vals)) {
      return { Error: "Complete the assessment before staging." };
    }
    const majorSymptoms = vals.ecog_ps === "3" || vals.ecog_ps === "4";
    const selected = {};
    for (const { id, label, type, opts } of BCLCStaging.fields) {
      const value = Object.hasOwn(vals, id) ? vals[id] : undefined;
      if (
        id === "all_tumors_size" &&
        vals.tumor_number === "single" &&
        value === undefined
      ) continue;
      if (id === "transplant_candidate" && majorSymptoms &&
          (value === "" || value === undefined)) continue;
      if (type === "number" && !positiveMeasurement(value)) {
        return { Error: `Enter a positive value for ${label}.` };
      }
      if (type === "radio") {
        const option = opts.find((item) => item.value === value);
        if (!option) return { Error: `Select an answer for ${label}` };
        selected[id] = option.label;
      }
    }

    const {
      tumor_number, all_tumors_size, vascular_invasion, extrahepatic_spread,
      ecog_ps, liver_reserve, ascites, encephalopathy, transplant_candidate,
    } = vals;
    const tumorSize = Number(vals.largest_tumor_size);
    const bili = Number(vals.bilirubin);
    const alb = Number(vals.albumin);
    const inrVal = Number(vals.inr);
    if (ecog_ps === "uncertain") {
      return { Error: "Confirm which performance limitations are attributable to HCC before staging." };
    }
    const ecog = Number(ecog_ps);

    if (tumor_number === "single") {
      if (all_tumors_size !== undefined && all_tumors_size !== "na") {
        return { Error: "Check the tumor count. Select N/A for a single tumor." };
      }
    } else if (all_tumors_size !== (tumorSize <= 3 ? "yes" : "no")) {
      return { Error: "Check the largest diameter and the ≤3 cm answer." };
    }

    const cpScore =
      (bili < 2 ? 1 : bili <= 3 ? 2 : 3) +
      (alb > 3.5 ? 1 : alb >= 2.8 ? 2 : 3) +
      (inrVal < 1.7 ? 1 : inrVal <= 2.2 ? 2 : 3) +
      (ascites === "none" ? 1 : ascites === "slight" ? 2 : 3) +
      (encephalopathy === "none" ? 1 : encephalopathy === "grade1-2" ? 2 : 3);
    const cpClass = cpScore <= 6 ? "A" : cpScore <= 9 ? "B" : "C";

    const severe = liver_reserve === "severe";
    if (liver_reserve === "preserved" &&
        (ascites !== "none" || encephalopathy !== "none" || cpClass === "C")) {
      return {
        Error: "Check liver reserve against the reported ascites, encephalopathy and Child-Pugh score before staging.",
      };
    }
    // Reig 2022, stages 0, A and D. The symptom criterion is independent
    // of the liver criterion. Neither mild impairment nor class alone suffices.
    if (!majorSymptoms) {
      if (liver_reserve === "uncertain") {
        return { Error: "Confirm liver reserve with the clinical team before staging." };
      }
      if (liver_reserve === "impaired") {
        return { Error: "Review the severity of liver dysfunction with the clinical team. Impairment alone does not establish the liver criterion for stage D, even without a transplant option." };
      }
      if (severe && transplant_candidate !== "no") {
        return { Error: "Severe liver dysfunction with possible or uncertain transplant eligibility requires transplant team review before staging." };
      }
    }

    const invasion = vascular_invasion !== "none";
    const spread = extrahepatic_spread !== "none";
    let stage;
    let details;
    if (majorSymptoms || severe) {
      stage = "D";
      details = majorSymptoms
        ? "End stage due to major cancer-related symptoms (ECOG 3–4)"
        : "End stage due to severe liver dysfunction without a transplant option";
    } else if (invasion || spread) {
      stage = "C";
      details = "Advanced stage with macrovascular tumor invasion or extrahepatic spread";
    } else if (ecog !== 0) {
      return {
        Error: "ECOG 1–2 without macrovascular invasion or extrahepatic spread needs clinical review. Check the cause of symptoms and tumor extent.",
      };
    } else if (tumor_number === "single" && tumorSize <= 2) {
      stage = "0";
      details = "Very early stage with a solitary tumor ≤2 cm";
    } else if (tumor_number === "single" || (tumor_number === "2-3" && tumorSize <= 3)) {
      stage = "A";
      details = tumor_number === "single"
        ? "Early stage with a solitary tumor >2 cm"
        : "Early stage with 2–3 tumors, all ≤3 cm";
    } else {
      stage = "B";
      details = "Intermediate stage with multifocal disease beyond stage A";
    }

    return {
      "BCLC Stage": stage,
      "Stage Details": details,
      "Tumor Burden": `${selected.tumor_number}, largest diameter ${tumorSize} cm`,
      "Macrovascular Invasion": selected.vascular_invasion,
      "Extrahepatic Spread": selected.extrahepatic_spread,
      "Cancer-related ECOG": ecog_ps,
      "Clinical Liver Reserve": selected.liver_reserve,
      ...(stage === "D" && {
        "Transplant Option": selected.transplant_candidate || "Not assessed",
        ...(majorSymptoms && {
          "Staging Basis": "The symptom criterion is sufficient. This stage does not determine transplant eligibility.",
        }),
      }),
      "Child-Pugh Score": `${cpScore} points (Class ${cpClass})`,
      Scope: "BCLC 2022 initial staging only. Child-Pugh is supplementary and uses INR 1.7–2.2 for 2 points. Review management with the multidisciplinary team.",
      _severity: stage === "0" || stage === "A" ? "success" : stage === "B" ? "warning" : "danger",
    };
  },

  refs: [
    {
      t: "Reig M, Forner A, Rimola J, et al. BCLC strategy for prognosis prediction and treatment recommendation. The 2022 update. J Hepatol. 2022;76:681–693. Figure 1 and stage definitions.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8866082/",
    },
    {
      t: "Somnay K et al. Liver Fibrosis Leading to Cirrhosis. Biomedicines. 2024;12:2229. Table 2, Child-Pugh scoring with the INR 1.7–2.2 convention.",
      u: "https://www.mdpi.com/2227-9059/12/10/2229",
    },
    {
      t: "ECOG-ACRIN Cancer Research Group. ECOG Performance Status Scale.",
      u: "https://ecog-acrin.org/resources/ecog-performance-status/",
    },
    {
      t: "Reig M, Sanduzzi-Zamparelli M, Forner A, et al. BCLC strategy for prognosis prediction and treatment recommendations. The 2026 update. J Hepatol. 2026;84:631–654. Further reading.",
      u: "https://doi.org/10.1016/j.jhep.2025.10.020",
    },
  ],
};
