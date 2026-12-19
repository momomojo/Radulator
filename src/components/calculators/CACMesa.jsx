import { MESA_CAC_REFERENCE } from "../../data/mesaCacReference.js";
import { MESA_OBSERVED_PERCENTILES } from "../../data/mesaObservedPercentiles.js";

const MESA_RACE_OPTIONS = [
  { value: "white", label: "White/Caucasian" },
  { value: "black", label: "Black/African American" },
  { value: "chinese", label: "Chinese American" },
  { value: "hispanic", label: "Hispanic" },
  { value: "non_mesa", label: "Other / not in MESA reference" },
];

const MESA_SEX_OPTIONS = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
];

const VESSEL_OPTIONS = [
  { value: "not_reported", label: "Not reported" },
  { value: "0", label: "0 vessels" },
  { value: "1", label: "1 vessel" },
  { value: "2", label: "2 vessels" },
  { value: "3", label: "3 vessels" },
  { value: "4", label: "4 vessels" },
];

function parseOptionalInteger(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return NaN;
  return parsed;
}

function formatScore(score) {
  return String(score);
}

function getAbsoluteCategory(score) {
  if (score === 0) {
    return {
      label: "No calcified coronary plaque",
      range: "0",
    };
  }
  if (score < 100) {
    return {
      label: "CAC 1-99",
      range: "1-99",
    };
  }
  if (score < 300) {
    return {
      label: "Moderate calcified plaque burden",
      range: "100-299",
    };
  }
  if (score < 1000) {
    return {
      label: "Severe calcified plaque burden",
      range: "300-999",
    };
  }
  return {
    label: "Extensive calcified plaque burden",
    range: ">=1000",
  };
}

function getMaronStage(score, mesa, observedBand) {
  if (score === 0) {
    return {
      stage: "0",
      burden: "No calcified atherosclerotic burden",
      criterion: "CAC 0",
      severity: "success",
    };
  }

  if (score < 100) {
    if (!mesa.available) {
      return {
        stage: "Not assigned",
        burden: "Percentile-adjusted staging not assigned",
        criterion:
          "CAC 1-99 requires supported age, sex, and race/ethnicity reference context to distinguish Maron stage 1 from stage 2.",
        severity: "warning",
      };
    }

    const landmark = mesa.referenceScores[2];
    let atOrAbove = score > landmark;
    let basis = `${atOrAbove ? ">=" : "<"}75th MESA reference score (${landmark}) for the selected age, sex, and race/ethnicity (landmark comparison only)`;
    if (mesa.atLandmark) {
      // A displayed whole-number landmark can correspond to a rank below 75.
      if (mesa.observedPercentile !== undefined) {
        atOrAbove = mesa.observedPercentile >= 75;
        basis = `MESA observed-score estimate ${mesa.observedPercentile}th percentile (official lookup for this score and group)`;
      } else if (observedBand === "below" || observedBand === "at_or_above") {
        atOrAbove = observedBand === "at_or_above";
        basis = `clinician-entered MESA observed-score estimate ${atOrAbove ? ">=" : "<"}75th percentile`;
      } else {
        return {
          stage: "Not assigned",
          burden: "Percentile-adjusted staging not assigned",
          criterion:
            "The observed score matches the whole-number 75th reference score. Check the observed score in the MESA calculator. Below the 75th percentile supports stage 1, at or above supports stage 2.",
          severity: "warning",
        };
      }
    }

    return {
      stage: atOrAbove ? "2" : "1",
      burden: atOrAbove
        ? "Moderate calcified atherosclerotic burden"
        : "Mild calcified atherosclerotic burden",
      criterion: `CAC 1-99 and ${basis}`,
      severity: atOrAbove ? "warning" : "success",
    };
  }

  if (score < 300) {
    return {
      stage: "2",
      burden: "Moderate calcified atherosclerotic burden",
      criterion: "CAC 100-299",
      severity: "warning",
    };
  }

  if (score < 1000) {
    return {
      stage: "3",
      burden: "Severe calcified atherosclerotic burden",
      criterion: "CAC 300-999",
      severity: "danger",
    };
  }

  return {
    stage: "4",
    burden: "Extensive calcified atherosclerotic burden",
    criterion: "CAC >=1000",
    severity: "danger",
  };
}

function getCacDrs(score, vesselCount) {
  const aCategory =
    score === 0 ? "A0" : score < 100 ? "A1" : score < 300 ? "A2" : "A3";

  if (score === 0) return aCategory;
  if (!vesselCount || vesselCount === "not_reported") {
    return `${aCategory} / N not reported`;
  }
  return `${aCategory}/N${vesselCount}`;
}

function getMesaReferencePosition(referenceScores, score) {
  const labels = ["25th", "50th", "75th", "90th"];
  const exact = referenceScores
    .map((value, index) => ({ value, label: labels[index] }))
    .filter(({ value }) => value === score);
  if (exact.length > 0) {
    const joined = exact.map(({ label }) => label).join("/");
    const tied = exact.length > 1 ? "tied " : "";
    return `At ${tied}${joined} reference score (${score})`;
  }
  if (score < referenceScores[0]) {
    return `Below 25th reference score (${referenceScores[0]})`;
  }
  if (score > referenceScores[3]) {
    return `Above 90th reference score (${referenceScores[3]})`;
  }
  let lowerIndex = 0;
  let upperIndex = 3;
  for (let index = 0; index < referenceScores.length; index += 1) {
    if (referenceScores[index] < score) lowerIndex = index;
    if (referenceScores[index] > score) {
      upperIndex = index;
      break;
    }
  }
  return `Between ${labels[lowerIndex]} (${referenceScores[lowerIndex]}) and ${labels[upperIndex]} (${referenceScores[upperIndex]}) reference scores`;
}

function getMesaContext({ age, sex, race, score }) {
  if (age === null || sex === "" || race === "") {
    return {
      available: false,
      reason:
        "Enter age, sex, and a MESA race/ethnicity category for percentile context.",
    };
  }
  if (!Number.isInteger(age)) {
    return {
      available: false,
      reason: "MESA percentile unavailable: age must be a whole number.",
    };
  }
  if (age < 45 || age > 84) {
    return {
      available: false,
      reason: "MESA percentile unavailable: age is outside 45-84 years.",
    };
  }
  if (!["female", "male"].includes(sex)) {
    return {
      available: false,
      reason: "MESA percentile unavailable: sex must be female or male.",
    };
  }
  if (!["white", "black", "chinese", "hispanic"].includes(race)) {
    return {
      available: false,
      reason:
        "MESA percentile unavailable: use only White/Caucasian, Black/African American, Chinese American, or Hispanic categories.",
    };
  }

  const key = `${race}:${sex}:${age}`;
  const record = MESA_CAC_REFERENCE[key];
  if (!record) {
    return {
      available: false,
      reason: "MESA percentile unavailable for this reference combination.",
    };
  }

  return {
    available: true,
    atLandmark: score > 0 && score < 100 && score === record.r[2],
    observedPercentile: MESA_OBSERVED_PERCENTILES[`${key}:${score}`],
    referencePosition: getMesaReferencePosition(record.r, score),
    probabilityNonzero: record.p,
    referenceScores: record.r,
  };
}

const MARON_SCOPE = "The Maron proposal applies to people without clinical ASCVD.";
const MESA_COHORT =
  "The MESA reference cohort comprised participants free of clinical cardiovascular disease and treated diabetes at baseline.";

function buildReportSnippet({
  score,
  category,
  stage,
  cacDrs,
  mesa,
  age,
  sex,
  race,
}) {
  const mesaLine = mesa.available
    ? `MESA reference for ${race} ${sex}, age ${age}: ${mesa.referencePosition}; probability of nonzero CAC ${mesa.probabilityNonzero}%; reference 25/50/75/90 ${mesa.referenceScores.join("/")}. ${MESA_COHORT}`
    : `MESA: ${mesa.reason}`;

  return [
    `Agatston CAC total: ${formatScore(score)}.`,
    `Absolute CAC band: ${category.label}.`,
    `Maron proposed CAC stage: ${stage.stage}; ${stage.burden}; ${stage.criterion.replace(/\.$/, "")}. ${MARON_SCOPE}`,
    `CAC-DRS: ${cacDrs}.`,
    mesaLine,
    "Educational/radiology support only; correlate clinically.",
  ].join(" ");
}

/**
 * CAC/MESA Calculator
 *
 * Total Agatston CAC score interpretation, CAC-DRS A/N output, and MESA
 * reference context. MESA data are reproducible reference landmarks generated
 * from the official MESA CAC Score Reference Values calculator, not runtime calls.
 *
 * Primary sources:
 * - Agatston 1990 DOI 10.1016/0735-1097(90)90282-T, PMID 2407762
 * - McClelland 2006 DOI 10.1161/CIRCULATIONAHA.105.580696, PMID 16365194
 * - Hecht 2018 CAC-DRS DOI 10.1016/j.jcct.2018.03.008, PMID 29793848
 * - 2023 multi-society chronic coronary disease AUC DOI 10.1016/j.jacc.2023.03.410
 * - Maron 2024 proposed CAC staging DOI 10.1016/j.jacadv.2024.101287, PMID 39385944
 */
export const CACMesa = {
  id: "cac-mesa",
  category: "Cardiac Imaging",
  name: "CAC/MESA Calculator",
  desc: "Agatston coronary calcium band, CAC-DRS, and MESA reference context",
  guidelineVersion:
    "MESA reference values + CAC-DRS (SCCT 2018; AUC 2023 boundary)",
  keywords: [
    "CAC",
    "Agatston",
    "coronary calcium",
    "MESA",
    "CAC-DRS",
    "cardiac CT",
  ],
  tags: ["Cardiac", "Radiology"],
  metaDesc:
    "Free CAC/MESA Calculator. Interpret a whole-number Agatston coronary calcium score with CAC-DRS and official MESA reference context.",

  info: {
    text:
      "This calculator interprets a total Agatston coronary artery calcium score already produced by CT software. It does not calculate Agatston score from CT pixels, lesion area, HU bins, scanner protocol, or slice data.\n\n" +
      "Outputs include a score-only Agatston range, the Maron et al. 2024 proposed CAC stage and burden label for people without clinical atherosclerotic cardiovascular disease (ASCVD), an optional CAC-DRS A/N code from the original SCCT 2018 CAC-DRS publication, and MESA reference context for age 45-84 using only the MESA-supported race/ethnicity categories. Maron stage 1 requires CAC 1-99 and a value below the 75th percentile; CAC 1-99 at or above the 75th percentile is stage 2. When the required MESA reference context is unavailable, this tool preserves the absolute range but does not assign stage 1 versus 2. It reports no treatment recommendations. The 2018 CAC-DRS publication is internally inconsistent at exact 300; the later 2023 multisociety appropriate-use criteria resolve the boundary in Table 1.2 as CAC 100-299 = CAC-DRS 2 and CAC >=300 = CAC-DRS 3. Radulator therefore reports A3 at exact 300.\n\n" +
      "The local MESA output compares the score with the official 25th, 50th, 75th, and 90th reference scores. When CAC 1-99 equals the whole-number 75th reference score, the observed-score percentile can still be below 75. We use the displayed estimate from the official MESA tool for verified matches. For other ties, use the MESA link to check the observed score or leave the proposed stage unassigned. The reference cohort comprised participants free of clinical cardiovascular disease and treated diabetes at baseline. A relative reference position does not by itself establish that a patient is at high clinical risk. Outside the MESA limits, the absolute band and CAC-DRS remain available without extrapolation.",
    link: {
      label: "MESA calculator",
      url: "https://tools.mesa-nhlbi.org/Calcium/input.aspx",
    },
  },

  fields: [
    {
      id: "score",
      clearOnChange: ["observed_band"],
      label: "Total Agatston CAC Score",
      subLabel: "Non-negative score from CT workstation/software",
      type: "number",
    },
    {
      id: "age",
      clearOnChange: ["observed_band"],
      label: "Age",
      subLabel: "Years; MESA reference range 45-84",
      type: "number",
    },
    {
      id: "sex",
      clearOnChange: ["observed_band"],
      label: "Sex for MESA Reference",
      type: "select",
      opts: MESA_SEX_OPTIONS,
    },
    {
      id: "race",
      clearOnChange: ["observed_band"],
      label: "Race/Ethnicity for MESA Reference",
      type: "select",
      opts: MESA_RACE_OPTIONS,
    },
    {
      id: "observed_band",
      label: "Observed-score percentile from MESA",
      subLabel:
        "This score matches the displayed 75th reference score. Enter this score, age, sex and race/ethnicity in the linked MESA tool. Use its estimated percentile for the observed score.",
      type: "radio",
      showIf: ({ age, sex, race, score }) => {
        const mesa = getMesaContext({
          age: parseOptionalInteger(age),
          sex,
          race,
          score: Number(score),
        });
        return (
          mesa.atLandmark === true && mesa.observedPercentile === undefined
        );
      },
      opts: [
        { value: "below", label: "Below the 75th percentile" },
        { value: "at_or_above", label: "At or above the 75th percentile" },
        { value: "unknown", label: "Not verified — leave stage unassigned" },
      ],
    },
    {
      id: "vessel_count",
      label: "Coronary vessels with calcium (optional for CAC-DRS)",
      type: "select",
      opts: VESSEL_OPTIONS,
    },
  ],

  compute: ({
    score,
    age,
    sex = "",
    race = "",
    observed_band,
    vessel_count = "",
  }) => {
    const parsedScore = Number(score);
    if (score === undefined || score === null || score === "") {
      return { Error: "Enter the total Agatston CAC score." };
    }
    if (
      !Number.isFinite(parsedScore) ||
      parsedScore < 0 ||
      !Number.isInteger(parsedScore)
    ) {
      return {
        Error: "Total Agatston CAC score must be a non-negative whole number.",
      };
    }

    const parsedAge = parseOptionalInteger(age);
    if (Number.isNaN(parsedAge)) {
      return { Error: "Age must be a whole number when entered." };
    }

    const vesselCount =
      vessel_count === "" ? "not_reported" : String(vessel_count);
    if (
      !["not_reported", "0", "1", "2", "3", "4"].includes(vesselCount)
    ) {
      return { Error: "Vessel count must be not reported or 0-4 vessels." };
    }
    if (parsedScore === 0 && ["1", "2", "3", "4"].includes(vesselCount)) {
      return {
        Error:
          "CAC score 0 is inconsistent with a positive CAC-DRS vessel count.",
      };
    }
    if (parsedScore > 0 && vesselCount === "0") {
      return {
        Error:
          "CAC score greater than 0 is inconsistent with 0 vessels containing CAC.",
      };
    }

    const mesa = getMesaContext({
      age: parsedAge,
      sex,
      race,
      score: parsedScore,
    });
    const category = getAbsoluteCategory(parsedScore);
    const stage = getMaronStage(parsedScore, mesa, observed_band);
    const cacDrs = getCacDrs(parsedScore, vesselCount);
    const referenceText = mesa.available
      ? `25th ${mesa.referenceScores[0]}, 50th ${mesa.referenceScores[1]}, 75th ${mesa.referenceScores[2]}, 90th ${mesa.referenceScores[3]}`
      : "Unavailable";

    const result = {
      "Absolute CAC Band": category.label,
      "Absolute CAC Source":
        "Score-only Agatston range; not a percentile-adjusted burden stage",
      "Maron CAC Stage": stage.stage,
      "CAC Staging Burden": stage.burden,
      "CAC Stage Criterion": stage.criterion,
      "Agatston Score": formatScore(parsedScore),
      "CAC Score Range": category.range,
      "CAC-DRS": cacDrs,
      "MESA Reference Position": mesa.available
        ? mesa.referencePosition
        : mesa.reason,
      "MESA Probability Nonzero CAC": mesa.available
        ? `${mesa.probabilityNonzero}%`
        : "Unavailable",
      "MESA Reference Scores": referenceText,
      "Clinical Boundary":
        MARON_SCOPE + " Educational/radiology support only. This does not diagnose obstructive CAD and does not provide medication or prevention-management recommendations.",
      "Report Snippet": buildReportSnippet({
        score: parsedScore,
        category,
        stage,
        cacDrs,
        mesa,
        age: parsedAge,
        sex,
        race,
      }),
      _severity: stage.severity,
    };

    result["MESA Limitation"] = mesa.available
      ? MESA_COHORT + " Relative reference position does not by itself establish high clinical risk. Stages inferred from reference scores use relative position only. A landmark comparison cannot determine the exact percentile. Use the official MESA calculator for the estimated percentile of an observed score."
      : "Do not extrapolate beyond the MESA age 45-84 and supported race/ethnicity reference groups.";

    return result;
  },

  refs: [
    {
      t: "Maron DJ et al. Coronary Artery Calcium Staging to Guide Preventive Interventions: A Proposal and Call to Action. JACC Adv. 2024;3(11):101287. PMID 39385944.",
      u: "https://doi.org/10.1016/j.jacadv.2024.101287",
    },
    {
      t: "MESA/NHLBI CAC Score Reference Values public calculator.",
      u: "https://mesa-nhlbi.org/researchers/tools/cac-score-reference-values",
    },
    {
      t: "ACC/AHA/ASE/ASNC/ASPC/HFSA/HRS/SCAI/SCCT/SCMR/STS. 2023 Multimodality Appropriate Use Criteria for Detection and Risk Assessment of Chronic Coronary Disease. Table 1.2.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10585920/",
    },
    {
      t: "Agatston AS et al. Quantification of coronary artery calcium using ultrafast computed tomography. J Am Coll Cardiol. 1990;15(4):827-832. PMID 2407762.",
      u: "https://doi.org/10.1016/0735-1097(90)90282-T",
    },
    {
      t: "McClelland RL et al. Distribution of coronary artery calcium by race, gender, and age: results from MESA. Circulation. 2006;113(1):30-37. PMID 16365194.",
      u: "https://doi.org/10.1161/CIRCULATIONAHA.105.580696",
    },
    {
      t: "Hecht HS et al. CAC-DRS: Coronary Artery Calcium Data and Reporting System. J Cardiovasc Comput Tomogr. 2018;12(3):185-191. PMID 29793848.",
      u: "https://doi.org/10.1016/j.jcct.2018.03.008",
    },
    {
      t: "Kumar P, Bhatia M. Coronary Artery Calcium Data and Reporting System (CAC-DRS): A Primer. J Cardiovasc Imaging. 2023;31(1):1-17. PMID 36693339.",
      u: "https://doi.org/10.4250/jcvi.2022.0029",
    },
    {
      t: "Grundy SM et al. 2018 AHA/ACC Cholesterol Guideline. Circulation. 2019;139(25):e1082-e1143. PMID 30586774.",
      u: "https://doi.org/10.1161/CIR.0000000000000625",
    },
    {
      t: "Arnett DK et al. 2019 ACC/AHA Primary Prevention Guideline. Circulation. 2019;140(11):e596-e646. PMID 30879355.",
      u: "https://doi.org/10.1161/CIR.0000000000000678",
    },
  ],
};
