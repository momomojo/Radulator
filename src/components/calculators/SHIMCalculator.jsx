export const SHIMCalculator = {
  id: "shim",
  category: "Urology",
  name: "IIEF-5 (SHIM Score)",
  desc: "Sexual Health Inventory for Men (IIEF-5) - Erectile Dysfunction Assessment",
  guidelineVersion: "IIEF-5 (Rosen 1999)",
  keywords: [
    "erectile dysfunction",
    "ED",
    "IIEF-5",
    "sexual health",
    "impotence",
  ],
  tags: ["Urology", "Sexual Health"],
  metaDesc:
    "Free SHIM/IIEF-5 Score Calculator. Sexual Health Inventory for Men - validated erectile dysfunction screening questionnaire with severity classification.",

  showReset: true,
  info: {
    text: `The Sexual Health Inventory for Men (SHIM or IIEF-5) screens for erectile dysfunction (ED) over the past 6 months.

Use the response that reflects the patient's experience. This calculator uses the AUA five-item scoring method. Each scored answer ranges from 1 to 5. Reports of no sexual activity or no attempted intercourse require clinical context and receive no severity category.

Screening bands are 5–7 severe, 8–11 moderate, 12–16 mild to moderate, 17–21 mild and 22–25 no ED on this screen.`,
  },

  fields: [
    {
      id: "q1",
      label:
        "1. How do you rate your confidence that you could get and keep an erection?",
      type: "radio",
      opts: [
        { value: "1", label: "Very low" },
        { value: "2", label: "Low" },
        { value: "3", label: "Moderate" },
        { value: "4", label: "High" },
        { value: "5", label: "Very high" },
      ],
    },
    {
      id: "q2",
      label:
        "2. When you had erections with sexual stimulation, how often were your erections hard enough for penetration (entering your partner)?",
      type: "radio",
      opts: [
        { value: "0", label: "No sexual activity" },
        { value: "1", label: "Almost never or never" },
        { value: "2", label: "A few times (much less than half the time)" },
        { value: "3", label: "Sometimes (about half the time)" },
        { value: "4", label: "Most times (much more than half the time)" },
        { value: "5", label: "Almost always or always" },
      ],
    },
    {
      id: "q3",
      label:
        "3. During sexual intercourse, how often were you able to maintain your erection after you had penetrated (entered) your partner?",
      type: "radio",
      opts: [
        { value: "0", label: "Did not attempt intercourse" },
        { value: "1", label: "Almost never or never" },
        { value: "2", label: "A few times (much less than half the time)" },
        { value: "3", label: "Sometimes (about half the time)" },
        { value: "4", label: "Most times (much more than half the time)" },
        { value: "5", label: "Almost always or always" },
      ],
    },
    {
      id: "q4",
      label:
        "4. During sexual intercourse, how difficult was it to maintain your erection to completion of intercourse?",
      type: "radio",
      opts: [
        { value: "0", label: "Did not attempt intercourse" },
        { value: "1", label: "Extremely difficult" },
        { value: "2", label: "Very difficult" },
        { value: "3", label: "Difficult" },
        { value: "4", label: "Slightly difficult" },
        { value: "5", label: "Not difficult" },
      ],
    },
    {
      id: "q5",
      label:
        "5. When you attempted sexual intercourse, how often was it satisfactory for you?",
      type: "radio",
      opts: [
        { value: "0", label: "Did not attempt intercourse" },
        { value: "1", label: "Almost never or never" },
        { value: "2", label: "A few times (much less than half the time)" },
        { value: "3", label: "Sometimes (about half the time)" },
        { value: "4", label: "Most times (much more than half the time)" },
        { value: "5", label: "Almost always or always" },
      ],
    },
  ],

  compute: ({ q1, q2, q3, q4, q5 }) => {
    const answers = [q1, q2, q3, q4, q5];
    if (
      answers.some(
        (value) => value === undefined || value === null || value === "",
      )
    ) {
      return { Error: "Please answer all 5 questions." };
    }
    const scores = answers.map((value) =>
      typeof value === "string" && /^[0-5]$/.test(value)
        ? Number(value)
        : value,
    );
    if (
      scores.some(
        (score, index) =>
          !Number.isInteger(score) ||
          score < (index === 0 ? 1 : 0) ||
          score > 5,
      )
    ) {
      return { Error: "Review the response values for all 5 questions." };
    }

    // A zero on items 3 through 5 means no intercourse attempt for the same period.
    const noAttempt = scores.slice(2).filter((score) => score === 0).length;
    if (noAttempt > 0 && noAttempt < 3) {
      return {
        Error:
          "Answers 3–5 disagree about attempted intercourse. Review the same 6-month period with the patient.",
      };
    }
    if (scores[1] === 0 && noAttempt === 0) {
      return {
        Error:
          "Answer 2 reports no sexual activity, but answers 3–5 describe intercourse. Review the same 6-month period with the patient.",
      };
    }
    if (noAttempt === 3) {
      return {
        "Scoring status":
          scores[1] === 0
            ? "No sexual activity reported"
            : "No intercourse attempted",
        "Clinical context":
          "A SHIM severity score is unavailable for this 6-month history. Discuss the circumstances and any concerns about erectile function with the patient.",
        _severity: "info",
      };
    }

    const total = scores.reduce((sum, score) => sum + score, 0);
    const band =
      total >= 22
        ? "No ED"
        : total >= 17
          ? "Mild ED"
          : total >= 12
            ? "Mild-to-Moderate ED"
            : total >= 8
              ? "Moderate ED"
              : "Severe ED";
    return {
      "Total SHIM Score": `${total} / 25`,
      "ED Severity": band,
      "Clinical context":
        "This 6-month screening category describes reported function. Review the patient's history and concerns before making a diagnosis or choosing treatment.",
      _severity: total >= 22 ? "success" : total >= 12 ? "warning" : "danger",
    };
  },

  refs: [
    {
      t: "Rosen RC, et al. Development and evaluation of an abridged, 5-item version of the International Index of Erectile Function (IIEF-5). Int J Impot Res. 1999;11:319-326.",
      u: "https://doi.org/10.1038/sj.ijir.3900472",
    },
    {
      t: "American Urological Association. Erectile Dysfunction Guideline. 2018. Validated questionnaires and SHIM scoring, p. 10.",
      u: "https://www.auanet.org/Documents/Guidelines/ED%20Website%20Final.pdf#page=10",
    },
  ],
};
