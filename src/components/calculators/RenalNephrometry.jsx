const radiologyGuide = "https://doi.org/10.2214/AJR.11.8355";

// Table 1 and Figure 7. Store the points beside the choices so display order
// and descriptor changes cannot silently change the score.
const exophyticOptions = [
  { value: ">=50", label: "At least 50% exophytic", points: 1 },
  {
    value: "<50",
    label: "More than 0% but less than 50% exophytic",
    points: 2,
  },
  { value: "endophytic", label: "Entirely endophytic", points: 3 },
];
const nearnessOptions = [
  { value: ">=7", label: "7 mm or more", points: 1 },
  { value: "4-7", label: "More than 4 mm but less than 7 mm", points: 2 },
  { value: "<=4", label: "4 mm or less", points: 3 },
];
const polarOptions = [
  {
    value: "above/below",
    label: "Entirely above the upper or below the lower polar line",
    points: 1,
  },
  {
    value: "crosses",
    label:
      "Crosses one line with 50% or less between the polar lines and does not cross the axial renal midline",
    points: 2,
  },
  {
    value: "central",
    label:
      "More than 50% between the polar lines, entirely between the polar lines, or crosses the axial renal midline",
    points: 3,
  },
];
const orientation = [
  { value: "Anterior", label: "Predominantly anterior (a)", suffix: "a" },
  { value: "Posterior", label: "Predominantly posterior (p)", suffix: "p" },
  {
    value: "Neither/Indeterminate",
    label: "No predominant anterior or posterior position (x)",
    suffix: "x",
  },
];

// Kutikov et al., Table 1. Compare raw decimal digits to the whole-cm
// boundaries so e.g. 6.9999999999999999 cannot round up to 7 before scoring.
function diameterPoints(value) {
  const numeric = typeof value === "number";
  if (!numeric && (typeof value !== "string" || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)))
    return null;
  const cm = Number(value);
  if (!Number.isFinite(cm) || cm <= 0) return null;
  if (numeric) return cm <= 4 ? 1 : cm < 7 ? 2 : 3;

  const [whole, fraction = ""] = value.split(".");
  const integral = Number(whole);
  if (integral >= 7) return 3;
  return integral < 4 || (integral === 4 && !/[1-9]/.test(fraction)) ? 1 : 2;
}

export const RenalNephrometry = {
  id: "renal-nephrometry",
  category: "Urology",
  name: "RENAL Nephrometry Score",
  desc: "Anatomical complexity of a solid renal mass on CT or MRI",
  guidelineVersion: "R.E.N.A.L. Score (Kutikov 2009)",
  keywords: [
    "kidney tumor",
    "renal mass",
    "partial nephrectomy",
    "RENAL score",
  ],
  tags: ["Urology", "Oncology", "Surgical"],
  showReset: true,
  metaDesc:
    "Calculate the R.E.N.A.L. nephrometry score and anatomical complexity from CT or MRI measurements, polar location, orientation and hilar contact.",
  info: {
    text: `Assess one solid renal mass on CT or MRI. Answer every question after reviewing the anatomy.

R, E, N and L each contribute 1 to 3 points. Anatomical complexity is low at 4–6, moderate at 7–9 and high at 10–12. Orientation (a, p or x) and hilar contact (h) describe anatomy without adding points.`,
    link: { label: "Scoring table and examples", url: radiologyGuide },
  },
  fields: [
    {
      id: "radius",
      label: "R — Maximum tumor diameter (cm)",
      // Keep the raw edit so Chromium cannot discard a comma and join digits.
      type: "text",
      required: true,
      inputMode: "decimal",
      singleMeasurement: true,
      subLabel:
        "Use a period for decimals. Measure the full diameter in the plane of greatest extent.",
    },
    {
      id: "exophytic",
      label: "E — Exophytic portion",
      type: "radio",
      opts: exophyticOptions,
    },
    {
      id: "nearness",
      label: "N — Nearness to the collecting system or renal sinus (mm)",
      subLabel:
        "Use the shortest distance from the deepest tumor margin to either structure.",
      type: "radio",
      opts: nearnessOptions,
    },
    {
      id: "anterior",
      label: "A — Predominant tumor position relative to the kidney’s coronal plane",
      type: "radio",
      opts: orientation,
    },
    {
      id: "polar",
      label: "L — Location relative to the polar lines",
      subLabel:
        "On kidney-aligned axial images, move from each pole toward the hilum. Mark where sinus fat, vessels or the collecting system first interrupt the medial rim of renal parenchyma. The axial renal midline is halfway between these lines.",
      type: "radio",
      opts: polarOptions,
    },
    {
      id: "hilar",
      label: "Does the tumor abut the main renal artery or vein?",
      type: "radio",
      opts: [
        { value: "yes", label: "Yes (hilar, h)" },
        { value: "no", label: "No" },
      ],
    },
  ],
  compute: ({ radius, exophytic, nearness, anterior, polar, hilar }) => {
    const r = diameterPoints(radius);
    if (r === null)
      return { Error: "Enter a positive maximum tumor diameter in cm." };
    const e = exophyticOptions.find(
      (option) => option.value === exophytic,
    )?.points;
    const n = nearnessOptions.find(
      (option) => option.value === nearness,
    )?.points;
    const a = orientation.find((option) => option.value === anterior);
    const l = polarOptions.find((option) => option.value === polar)?.points;
    if (!e) return { Error: "Select the exophytic portion." };
    if (!n)
      return {
        Error: "Select the distance to the collecting system or renal sinus.",
      };
    if (!a)
      return {
        Error:
          "Assess orientation relative to the kidney’s coronal plane. Select x only if no anterior or posterior position predominates.",
      };
    if (!l)
      return { Error: "Select the location relative to the polar lines." };
    if (hilar !== "yes" && hilar !== "no")
      return {
        Error: "Confirm whether the tumor abuts the main renal artery or vein.",
      };

    const total = r + e + n + l;
    const category = total <= 6 ? "Low" : total <= 9 ? "Moderate" : "High";
    return {
      "Total Score": `${total}${a.suffix}${hilar === "yes" ? "h" : ""}`,
      Complexity: `${category} complexity`,
      Points: `R ${r}, E ${e}, N ${n}, L ${l}`,
      Descriptors: `${a.label}. ${hilar === "yes" ? "Abuts" : "Does not abut"} the main renal artery or vein.`,
      Interpretation:
        "This score describes anatomy only. Treatment decisions also depend on oncologic features, kidney function, comorbidities and patient preferences.",
      _severity: "info",
    };
  },
  refs: [
    {
      t: "Kutikov A, Uzzo RG. The R.E.N.A.L. nephrometry score. J Urol. 2009. Anatomical components and hilar suffix.",
      u: "https://pubmed.ncbi.nlm.nih.gov/19616235/",
    },
    {
      t: "RENAL nephrometry scoring system. The radiologist’s perspective. AJR. 2012. Table 1 and Figures 4–7.",
      u: radiologyGuide,
    },
    {
      t: "Arora et al. 2023. Renal imaging planes, polar lines and axial renal midline. Figure 1 and adjacent text.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10699184/#sec11",
    },
    {
      t: "Leng et al. 2025. Tumor fraction between the polar lines. Definition of tumor location and Figure 2.",
      u: "https://link.springer.com/article/10.1186/s12885-025-14164-2",
    },
    {
      t: "Canadian Urological Association guideline. Management of small renal masses. 2022. Table 3, complexity bands.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8932428/",
    },
    {
      t: "AUA. Renal Mass and Localized Renal Cancer. 2021. Part I, counseling statements 4–7.",
      u: "https://www.auanet.org/documents/Guidelines/PDF/Renal-Mass-JU-Pt1.pdf#page=4",
    },
  ],
};
