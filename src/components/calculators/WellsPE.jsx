/**
 * Wells Criteria for Pulmonary Embolism Calculator
 *
 * The Wells criteria for PE is a validated clinical decision rule used to estimate
 * the pre-test probability of pulmonary embolism. It helps guide diagnostic workup
 * and determines appropriateness of D-dimer testing.
 *
 * Primary Sources:
 * - Wells PS, et al. Thromb Haemost. 2000;83(3):416-420
 * - Wells PS, et al. Ann Intern Med. 2001;135(2):98-107
 * - van Belle A, et al. JAMA. 2006;295(2):172-179 (CHRISTOPHER study)
 *
 * Criterion wording follows NICE NG158 recommendation 1.1.17, Table 2 (two-level PE Wells
 * score, adapted from Wells 2000). Weights, cut points and the cohort figures in the info text
 * and results are bound to the PubMed abstracts by scripts/audit-wells-pe-source.mjs.
 * Evidence and locators: docs/evidence/wells-pe-wording.md
 */

// NICE NG158, 1.1.18 and 1.1.21. The same imaging options apply after a positive D-dimer.
const imagingAlternatives = "For contrast allergy, estimated creatinine clearance below 30 mL/min or high radiation risk, assess suitability for V/Q SPECT instead of CTPA. If SPECT is unavailable, assess planar V/Q.";
const scope = "NICE NG158 (UK) pathway for stable adults. Use separate pathways for pregnancy, children or instability and follow local guidance. This score alone cannot confirm or rule out PE. Unchecked items count as zero.";

export const WellsPE = {
  id: "wells-pe",
  category: "Clinical Decision",
  name: "Wells Criteria for PE",
  desc: "Clinical decision rule for pulmonary embolism probability assessment",
  guidelineVersion: "Wells Criteria (2000)",
  keywords: ["pulmonary embolism", "PE", "DVT", "thrombosis", "D-dimer"],
  tags: ["Clinical Decision", "Pulmonary", "Emergency"],
  metaDesc:
    "Free Wells Criteria for PE Calculator. Estimate pre-test probability of pulmonary embolism with evidence-based scoring and D-dimer guidance.",

  info: {
    text: `The Wells Criteria for Pulmonary Embolism is a validated clinical decision rule used to estimate the pre-test probability of PE.

Wells et al. (2000) defined two ways to read the score:

3-TIER MODEL:
• Low probability: <2 points
• Moderate probability: 2–6 points
• High probability: >6 points
In the Wells 2001 emergency department cohort (930 patients), PE was found in 1.3% of low, 16.2% of moderate and 37.5% of high probability patients.

2-TIER MODEL (Recommended):
• PE Unlikely: ≤4 points (PE in 7.8% of these patients in Wells 2000)
• PE Likely: >4 points

${scope} Assess all seven findings before scoring.

• PE Unlikely: D-dimer first if further testing is indicated. A positive result leads to the same imaging pathway as PE likely. In the Christopher Study (van Belle 2006), 1,028 PE-unlikely patients with a normal D-dimer were not treated with anticoagulants; 0.5% (95% CI 0.2–1.1%) had nonfatal VTE over 3 months of follow-up. With the SimpliRED D-dimer in Wells 2000, PE occurred in 2.2% (derivation) and 1.7% (validation) of PE-unlikely patients with a negative result.
• PE Likely: arrange immediate imaging if possible with CT pulmonary angiography (CTPA) if suitable.
${imagingAlternatives}

This calculator implements the Wells 2000 score (seven items and both cut-point schemes); item wording follows NICE NG158 Table 2. PERC is not scored here; for scores below 2, a note gives the NICE and ACP conditions for using it.`,
    link: {
      label: "View Original Wells PE Study",
      url: "https://doi.org/10.1055/s-0037-1613830",
    },
  },

  fields: [
    // CLINICAL SIGNS AND SYMPTOMS
    // Wording: NICE NG158 Table 2 (adapted from Wells 2000); see docs/evidence/wells-pe-wording.md.
    // Each definition is part of the visible label, in Table 2's own layout: checkbox subLabels are
    // not rendered (primary judge on #342).
    {
      id: "clinical_dvt",
      label: "Clinical signs/symptoms of DVT (at minimum, leg swelling and pain on palpation of the deep veins)",
      type: "checkbox",
    },
    {
      // Strictly "less likely": an alternative diagnosis judged equally likely scores 0.
      id: "alternative_less_likely",
      label: "Alternative diagnosis less likely than PE",
      type: "checkbox",
    },
    {
      id: "heart_rate",
      label: "Heart rate >100 bpm",
      type: "checkbox",
    },
    {
      id: "immobilization_surgery",
      label: "Immobilization or surgery in the previous 4 weeks (immobilization for more than 3 days)",
      type: "checkbox",
    },
    {
      id: "previous_pe_dvt",
      label: "Previous PE or DVT",
      type: "checkbox",
    },
    {
      id: "hemoptysis",
      label: "Hemoptysis",
      type: "checkbox",
    },
    {
      id: "malignancy",
      label: "Malignancy (under treatment, treated within the past 6 months, or palliative)",
      type: "checkbox",
    },
  ],

  compute: (vals = {}) => {
    if (WellsPE.fields.some(({ id }) => vals[id] !== undefined && typeof vals[id] !== "boolean")) {
      return { Error: "Assess each clinical item using its checkbox. Supplied findings must be true or false." };
    }
    const {
      clinical_dvt = false,
      alternative_less_likely = false,
      heart_rate = false,
      immobilization_surgery = false,
      previous_pe_dvt = false,
      hemoptysis = false,
      malignancy = false,
    } = vals;

    // Calculate Wells Score
    let score = 0;
    const breakdown = [];

    if (clinical_dvt) {
      score += 3;
      breakdown.push("Clinical signs/symptoms of DVT: +3.0");
    }
    if (alternative_less_likely) {
      score += 3;
      breakdown.push("Alternative diagnosis less likely than PE: +3.0");
    }
    if (heart_rate) {
      score += 1.5;
      breakdown.push("Heart rate >100: +1.5");
    }
    if (immobilization_surgery) {
      score += 1.5;
      breakdown.push("Immobilization/surgery: +1.5");
    }
    if (previous_pe_dvt) {
      score += 1.5;
      breakdown.push("Previous PE/DVT: +1.5");
    }
    if (hemoptysis) {
      score += 1;
      breakdown.push("Hemoptysis: +1.0");
    }
    if (malignancy) {
      score += 1;
      breakdown.push("Malignancy: +1.0");
    }

    // 3-tier model, Wells 2000 cut points: low <2, moderate 2-6, high >6.
    // Cohort PE rates by tier: Wells 2001 emergency department cohort.
    let threeTierCategory = "";
    let threeTierRate = "";

    if (score < 2) {
      threeTierCategory = "Low";
      threeTierRate = "1.3%";
    } else if (score <= 6) {
      threeTierCategory = "Moderate";
      threeTierRate = "16.2%";
    } else {
      threeTierCategory = "High";
      threeTierRate = "37.5%";
    }

    // 2-tier model (recommended), Wells 2000 split: PE unlikely <=4, likely >4.
    // Negative D-dimer outcome: Christopher Study (van Belle 2006), not an NPV claim.
    let twoTierAssessment = "";
    let recommendation = "";

    if (score <= 4) {
      twoTierAssessment = "PE Unlikely (Wells 2000: PE in 7.8%)";
      recommendation =
        "If further testing is indicated, obtain a D-dimer result within 4 hours if possible. A positive result calls for immediate imaging when possible (CTPA if suitable). In the Christopher Study, 1,028 PE-unlikely patients with a normal D-dimer were not treated with anticoagulants; 0.5% (95% CI 0.2–1.1%) had nonfatal VTE over 3 months of follow-up.";
    } else {
      twoTierAssessment = "PE Likely";
      recommendation =
        "Arrange immediate imaging if possible using CT pulmonary angiography (CTPA) if suitable. Do not rely on D-dimer to rule out PE at this probability.";
    }

    const delay = score <= 4
      ? "If the D-dimer result will take over 4 hours or indicated imaging cannot be done immediately"
      : "If imaging cannot be done immediately";

    // Build result
    const result = {
      "Wells Score": `${score} points`,
      "2-Tier Assessment (Recommended)": twoTierAssessment,
      "3-Tier Assessment": `${threeTierCategory} Probability (Wells 2001 cohort: PE in ${threeTierRate})`,
      "Clinical scope": scope,
      Recommendation: recommendation,
      "Imaging alternatives": imagingAlternatives,
      "Testing delays": `${delay}, NICE NG158 advises offering interim therapeutic anticoagulation while awaiting the indicated result, after assessing contraindications and bleeding risk.`,
      Reassessment:
        (score <= 4 ? "After a negative D-dimer in this pathway, see NG158 1.1.21 for stopping interim therapy. " : "") +
        "After negative PE imaging, follow NG158 1.1.20. Consider proximal leg vein ultrasound if DVT is suspected. Otherwise the guideline advises stopping interim therapy. " +
        "These stopping rules do not apply to anticoagulation for other indications, including long-term secondary prevention or short-term VTE prophylaxis in COVID-19.",
    };

    if (breakdown.length > 0) {
      result["Score Breakdown"] = breakdown.join("; ");
    } else {
      result["Score Breakdown"] = "No risk factors selected (0 points)";
    }

    // Additional clinical notes
    const notes = [];

    // Kline et al. (2008). Only one of these items can be selected below 2.
    // The surgery/immobilization item does not establish the separate PERC criterion.
    if (score < 2) {
      const incompatible = heart_rate ? "Heart rate above 100 bpm"
        : hemoptysis ? "Hemoptysis"
        : previous_pe_dvt ? "Prior venous thromboembolism"
        : null;
      if (incompatible) {
        result["PERC limitation"] =
          `${incompatible} fails a required PERC criterion. Do not use PERC to rule out PE in this case.`;
      } else {
        result["PERC assessment"] =
          "This form does not assess PERC. PERC requires a pulse below 100 bpm. Exactly 100 fails PERC but adds no Wells points.";
        notes.push(
          "Consider the PERC rule only if the overall clinical impression (history, examination and initial tests such as ECG or chest X-ray) gives low clinical suspicion of PE and other diagnoses are feasible (NICE NG158 1.1.16). A Wells score below 2 is not enough on its own. With a low pretest probability and all PERC criteria met, ACP 2015 advises against D-dimer testing or imaging. PERC is not validated in people with COVID-19.",
        );
      }
    }

    if (malignancy) {
      notes.push(
        "Cancer-associated thromboembolism has different treatment considerations",
      );
    }

    if (clinical_dvt && previous_pe_dvt) {
      notes.push(
        "Review prior VTE and current DVT findings separately. The Wells PE score does not predict recurrence.",
      );
    }

    if (notes.length > 0) {
      result["Clinical Notes"] = notes.join("; ");
    }

    result._severity = score <= 4 ? "info" : "danger";

    return result;
  },

  refs: [
    {
      t: "Wells PS, Anderson DR, Rodger M, et al. Derivation of a simple clinical model to categorize patients probability of pulmonary embolism. Thromb Haemost. 2000;83(3):416-420.",
      u: "https://pubmed.ncbi.nlm.nih.gov/10744147/",
    },
    {
      t: "NICE NG158. UK guidance, Table 2 and 1.1.16–1.1.21. PE score, initial testing, imaging alternatives and delays.",
      u: "https://www.nice.org.uk/guidance/ng158/chapter/Recommendations",
    },
    {
      t: "Wells PS, Anderson DR, Rodger M, et al. Excluding pulmonary embolism at the bedside without diagnostic imaging. Ann Intern Med. 2001;135(2):98-107.",
      u: "https://doi.org/10.7326/0003-4819-135-2-200107170-00010",
    },
    {
      t: "van Belle A, Büller HR, Huisman MV, et al. Effectiveness of managing suspected pulmonary embolism using an algorithm combining clinical probability, D-dimer testing, and computed tomography (CHRISTOPHER study). JAMA. 2006;295(2):172-179.",
      u: "https://doi.org/10.1001/jama.295.2.172",
    },
    {
      t: "Konstantinides SV, Meyer G, Becattini C, et al. 2019 ESC Guidelines for the diagnosis and management of acute pulmonary embolism. Eur Heart J. 2020;41(4):543-603.",
      u: "https://doi.org/10.1093/eurheartj/ehz405",
    },
    {
      t: "Raja AS, Greenberg JO, Qaseem A, et al. Evaluation of Patients With Suspected Acute Pulmonary Embolism: Best Practice Advice From the Clinical Guidelines Committee of the American College of Physicians. Ann Intern Med. 2015;163(9):701-711.",
      u: "https://doi.org/10.7326/M14-1772",
    },
    {
      t: "Kline JA et al. Prospective multicenter evaluation of the pulmonary embolism rule-out criteria. J Thromb Haemost. 2008;6:772–780.",
      u: "https://pubmed.ncbi.nlm.nih.gov/18318689/",
    },
  ],
};
