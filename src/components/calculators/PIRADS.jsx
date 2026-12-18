// PI-RADS v2.1 pp. 10–11 and 16. Combine diagnostic T2W and DWI scores
// for one lesion. DCE affects only an equivocal peripheral-zone DWI score.
const likelihood = {
  1: ["Very Low", "Clinically significant cancer highly unlikely"],
  2: ["Low", "Clinically significant cancer unlikely"],
  3: ["Intermediate", "Equivocal for clinically significant cancer"],
  4: ["High", "Clinically significant cancer likely"],
  5: ["Very High", "Clinically significant cancer highly likely"],
};

export const PIRADS = {
  id: "pirads",
  category: "Urology",
  name: "PI-RADS v2.1",
  desc: "Prostate MRI risk stratification for clinically significant cancer",
  guidelineVersion: "PI-RADS v2.1 (2019)",
  keywords: ["prostate", "MRI", "prostate cancer", "PCa", "mpMRI"],
  tags: ["Urology", "Radiology"],
  metaDesc:
    "Free PI-RADS v2.1 Calculator. Prostate Imaging Reporting and Data System for MRI-based risk stratification of clinically significant prostate cancer.",

  info: {
    text: `PI-RADS v2.1 combines clinician-assigned MRI scores for a single lesion in a treatment-naive prostate. Use diagnostic-quality T2W and DWI. Score each sequence before combining.

• Peripheral Zone (PZ): DWI is the dominant sequence. Positive DCE raises DWI 3 to category 4.
• Transition Zone (TZ): T2W is dominant. DWI 4 or 5 raises T2W 2 to category 3. Only DWI 5 raises T2W 3 to category 4.
• Assess extension separately. Clinical risk and local practice guide biopsy decisions.`,
    link: {
      label: "View PI-RADS v2.1 Guidelines",
      url: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/PI-RADS",
    },
  },

  fields: [
    // SECTION 1: LESION LOCATION
    {
      id: "zone",
      label: "Anatomic Zone",
      subLabel:
        "Choose the likely zone of origin, including for lesions extending into the central zone or anterior fibromuscular stroma.",
      type: "radio",
      opts: [
        { value: "pz", label: "Peripheral Zone (PZ)" },
        { value: "tz", label: "Transition Zone (TZ)" },
        {
          value: "uncertain",
          label: "Origin uncertain or outside PZ/TZ",
        },
      ],
    },

    // SECTION 2: LESION SIZE
    {
      id: "lesion_size",
      label: "Lesion Size (cm)",
      subLabel:
        "Optional greatest dimension on ADC for PZ or T2W for TZ. Use the best depicting sequence if needed.",
      type: "number",
    },

    // SECTION 3: T2-WEIGHTED IMAGING
    {
      id: "t2w_score",
      label: "T2-Weighted (T2W) Score",
      type: "radio",
      opts: [
        {
          value: "1",
          label:
            "1 - Normal (uniform hyperintense PZ or normal TZ), or round fully encapsulated TZ nodule",
        },
        {
          value: "2",
          label:
            "2 - Linear/wedge-shaped or indistinct mild diffuse low signal in PZ. TZ: mostly encapsulated nodule, circumscribed homogeneous nonencapsulated nodule or homogeneous mildly dark area between nodules",
        },
        {
          value: "3",
          label:
            "3 - Heterogeneous or non-circumscribed rounded moderately dark focus in PZ. TZ: heterogeneous with obscured margins. Includes other findings outside scores 1, 2, 4 and 5",
        },
        {
          value: "4",
          label:
            "4 - Circumscribed, homogeneous moderately dark PZ focus confined to prostate, or lenticular or non-circumscribed homogeneous moderately dark TZ focus. Both <1.5 cm",
        },
        {
          value: "5",
          label:
            "5 - Same as 4 but ≥1.5 cm, or definite extraprostatic extension/invasion",
        },
      ],
    },

    // SECTION 4: DIFFUSION-WEIGHTED IMAGING
    {
      id: "dwi_score",
      label: "DWI/ADC Score",
      type: "radio",
      opts: [
        {
          value: "1",
          label: "1 - Normal (no abnormality on ADC or high b-value DWI)",
        },
        {
          value: "2",
          label:
            "2 - Linear/wedge-shaped hypointensity on ADC and/or high signal of this shape on high b-value DWI",
        },
        {
          value: "3",
          label:
            "3 - Focal low ADC and/or high signal on high b-value DWI. Marked on at most one",
        },
        {
          value: "4",
          label:
            "4 - Focal, markedly hypointense on ADC AND markedly bright on high b-value DWI, <1.5 cm",
        },
        {
          value: "5",
          label:
            "5 - Same as 4 but ≥1.5 cm, or definite extraprostatic extension/invasion",
        },
      ],
    },

    // SECTION 5: DYNAMIC CONTRAST ENHANCED
    {
      id: "dce",
      label: "Dynamic Contrast Enhanced (DCE)",
      type: "radio",
      opts: [
        {
          value: "negative",
          label:
            "Negative - No early or contemporaneous enhancement, diffuse enhancement without a focal correlate, or enhancement matching typical BPH",
        },
        {
          value: "positive",
          label:
            "Positive - Focal early or contemporaneous enhancement corresponding to a suspicious DWI or T2W finding",
        },
        {
          value: "not_performed",
          label: "Not performed / Not assessable",
        },
      ],
    },

    // SECTION 6: EXTRAPROSTATIC EXTENSION
    {
      id: "epe",
      label: "Extraprostatic Extension (EPE)",
      type: "radio",
      opts: [
        { value: "no", label: "No EPE" },
        { value: "suspected", label: "EPE suspected" },
        { value: "definite", label: "Definite EPE" },
      ],
    },

    // SECTION 7: SEMINAL VESICLE INVASION
    {
      id: "svi",
      label: "Seminal Vesicle Invasion (SVI)",
      type: "radio",
      opts: [
        { value: "no", label: "No SVI" },
        { value: "suspected", label: "SVI suspected" },
        { value: "definite", label: "Definite SVI" },
      ],
    },
  ],

  compute: (vals) => {
    const {
      zone = "",
      lesion_size = "",
      t2w_score = "",
      dwi_score = "",
      dce = "",
      epe = "",
      svi = "",
    } = vals;

    if (!zone || !t2w_score || !dwi_score) {
      return {
        Error: "Please select the anatomic zone and both sequence scores.",
      };
    }
    if (zone !== "pz" && zone !== "tz") {
      return {
        Error:
          "Review the zone of origin. This calculator requires PZ or TZ criteria.",
      };
    }
    if (
      ![t2w_score, dwi_score].every((score) => /^[1-5]$/.test(String(score)))
    ) {
      return { Error: "Use diagnostic T2W and DWI scores from 1 to 5." };
    }

    const pz = zone === "pz";
    const t2w = Number(t2w_score);
    const dwi = Number(dwi_score);
    const dominant = pz ? dwi : t2w;
    const size = Number(lesion_size);
    if (
      lesion_size !== "" &&
      (!/^(?:\d+\.?\d*|\.\d+)$/.test(String(lesion_size).trim()) ||
        !Number.isFinite(size) ||
        size <= 0)
    ) {
      return {
        Error:
          "Enter a positive size in cm or leave the optional measurement blank.",
      };
    }

    if (
      ![epe, svi].every((value) =>
        ["", "no", "suspected", "definite"].includes(value),
      )
    ) {
      return { Error: "Review the extension and invasion entries." };
    }
    const invasion = epe === "definite" || svi === "definite";
    if (invasion && dominant !== 5) {
      return {
        Error:
          "Definite invasion reported. Reconcile the dominant sequence score with the invasive findings before scoring.",
      };
    }
    if (dominant === 4 && size >= 1.5) {
      return {
        Error:
          "Check the dominant score. A score 4 lesion must measure less than 1.5 cm.",
      };
    }
    if (dominant === 5 && size > 0 && size < 1.5 && !invasion) {
      return {
        Error:
          "Reconcile the size and invasion findings. Score 5 below 1.5 cm requires definite extension or invasion.",
      };
    }
    if (
      (dce || (pz && dwi === 3)) &&
      !["negative", "positive", "not_performed"].includes(dce)
    ) {
      return { Error: "Please select DCE status, including if unavailable." };
    }

    let category = dominant;
    let reason = `Based on ${pz ? "DWI" : "T2W"} score ${dominant}`;
    if (pz && dwi === 3 && dce === "positive") {
      category = 4;
      reason = "DWI score 3 upgraded to PI-RADS 4 due to positive DCE";
    } else if (!pz && ((t2w === 2 && dwi >= 4) || (t2w === 3 && dwi === 5))) {
      category = t2w + 1;
      reason = `T2W score ${t2w} upgraded to PI-RADS ${category} due to DWI score ${dwi}`;
    }

    const [description, interpretation] = likelihood[category];
    const biopsy =
      category >= 4
        ? "Consider biopsy."
        : category === 3
          ? "Biopsy may or may not be appropriate."
          : "Biopsy generally not recommended on this imaging assessment alone.";
    const result = {
      "PI-RADS Category": `${category} - ${description}`,
      "Dominant Sequence": pz
        ? "DWI (Peripheral Zone)"
        : "T2W (Transition Zone)",
      "Scoring Logic": reason,
      "MRI Assessment": interpretation,
      "Biopsy Context": `${biopsy} Individualize using clinical factors, laboratory findings and local standards.`,
      "T2W Score": String(t2w),
      "DWI/ADC Score": String(dwi),
      _severity:
        category < 3 ? "success" : category === 3 ? "warning" : "danger",
    };
    if (dce) {
      result["DCE Status"] =
        dce === "not_performed"
          ? "Unavailable. Assessment based on T2W and DWI."
          : dce === "positive"
            ? "Positive"
            : "Negative";
    }
    if (size) result["Lesion Size"] = `${size} cm`;
    if (epe) result["Extraprostatic Extension"] = epe;
    if (svi) result["Seminal Vesicle Invasion"] = svi;
    return result;
  },

  refs: [
    {
      t: "Turkbey B, Rosenkrantz AB, Haider MA, et al. Prostate Imaging Reporting and Data System Version 2.1: 2019 Update. Eur Urol. 2019;76(3):340-351.",
      u: "https://doi.org/10.1016/j.eururo.2019.02.033",
    },
    {
      t: "Weinreb JC, Barentsz JO, Choyke PL, et al. PI-RADS Prostate Imaging - Reporting and Data System: 2015, Version 2. Eur Urol. 2016;69(1):16-40.",
      u: "https://doi.org/10.1016/j.eururo.2015.08.052",
    },
    {
      t: "American College of Radiology. PI-RADS v2.1 Document.",
      u: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/PI-RADS",
    },
    {
      t: "Kasivisvanathan V, Rannikko AS, Borghi M, et al. MRI-Targeted or Standard Biopsy for Prostate-Cancer Diagnosis (PRECISION). N Engl J Med. 2018;378(19):1767-1777.",
      u: "https://doi.org/10.1056/NEJMoa1801993",
    },
    {
      t: "Schoots IG, Barentsz JO, Bittencourt LK, et al. PI-RADS Committee Position on MRI Without Contrast Medium in Biopsy-Naive Men With Suspected Prostate Cancer. AJR Am J Roentgenol. 2021;216(1):3-14.",
      u: "https://doi.org/10.2214/AJR.20.24268",
    },
    {
      t: "Bjurlin MA, Carroll PR, Eggener S, et al. Update of the Standard Operating Procedure on the Use of Multiparametric Magnetic Resonance Imaging for the Diagnosis, Staging and Management of Prostate Cancer. J Urol. 2020;203(4):706-712.",
      u: "https://doi.org/10.1097/JU.0000000000000617",
    },
  ],
};
