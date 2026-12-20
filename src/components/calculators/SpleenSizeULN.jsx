const MAX_HEIGHT_SIGNIFICANT_DIGITS = 15;
const INVALID_HEIGHT_ERROR =
  "Enter body height in centimeters using a period for decimals and no more than 15 significant digits.";

function parseHeight(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim();
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;

  // Within the study range 15 significant digits leave the nearest
  // possible off-boundary input at least 0.000000000001 cm away.
  const significantDigits = text.replace("-", "").replace(".", "").replace(/^0+/, "").length;
  if (significantDigits > MAX_HEIGHT_SIGNIFICANT_DIGITS) return null;

  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  return number;
}

export const SpleenSizeULN = {
  id: "spleen-size",
  category: "Radiology",
  name: "Spleen Size",
  desc: "Ultrasound estimates of the upper limits of normal spleen length and volume",
  guidelineVersion: "SplenoCalc · Chow 2016 ranges",
  keywords: ["splenomegaly", "spleen enlargement", "splenic"],
  tags: ["Radiology", "Hematology"],
  metaDesc:
    "Estimate adult spleen length and volume upper limits at ultrasound using SplenoCalc equations within the height ranges reported by Chow et al. (2016).",
  info: {
    text: "Adults only. Study ranges were women 155–179 cm and men 165–199 cm. The upper limit of normal (ULN) estimates the 95th percentile in a healthy ultrasound cohort. The equations were checked against SplenoCalc in December 2026. The original article’s coefficients were unavailable for comparison.",
  },
  fields: [
    {
      id: "gender",
      label: "Sex (study reference group)",
      type: "radio",
      opts: [
        { value: "female", label: "female" },
        { value: "male", label: "male" },
      ],
    },
    {
      id: "height",
      label: "Body Height (cm)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      step: "any",
      subLabel: "Use a period for decimals. The height range depends on the study group.",
    },
  ],
  compute: ({ gender, height } = {}) => {
    if (gender !== "female" && gender !== "male") {
      return { Error: "Select the study reference group." };
    }
    const h = parseHeight(height);
    if (h === null) return { Error: INVALID_HEIGHT_ERROR };
    const female = gender === "female";
    const [min, max] = female ? [155, 179] : [165, 199];
    if (h < min || h > max) {
      return { Error: `This reference covers heights of ${min}–${max} cm. Check the units. No estimate is available outside this range.` };
    }

    const length = female ? 0.0282 * h + 7.5526 : 0.0544 * h + 3.6693;
    const volume = female ? 7.0996 * h - 939.5 : 4.3803 * h - 457.15;
    return {
      "Length ULN": `${length.toFixed(1)} cm`,
      "Volume ULN": `${Math.round(volume)} cm³`,
      "Reference Group": `${female ? "Female" : "Male"}, ${h} cm`,
      Reference: "Estimated 95th percentile at ultrasound using SplenoCalc equations (Dec 2026) within the height ranges of Chow et al. (2016). Assess splenomegaly using the measured spleen and clinical context.",
    };
  },
  refs: [
    {
      t: "Chow KU, Luxembourg B, Seifried E, et al. Spleen Size Is Significantly Influenced by Body Height and Sex: Establishment of Normal Values for Spleen Size at US with a Cohort of 1200 Healthy Individuals. Radiology. 2016 Apr;279(1):306-13. DOI: 10.1148/radiol.2015150887",
      u: "https://doi.org/10.1148/radiol.2015150887",
    },
    {
      t: "SplenoCalc. Upper limit of normal for spleen length and volume, 95th percentile. Equations checked December 2026.",
      u: "https://splenocalc.de/upper-limit",
    },
    {
      t: "FFBT. SplenoCalc development with study coauthor Prof. Bönig and subsequent formula updates (German).",
      u: "https://fbt-frankfurt.de/de/projects/splenocalc",
    },
  ],
};
