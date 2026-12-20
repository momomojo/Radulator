// Novais et al. reference cohort, as tabulated by Garcia et al. (2022),
// Table 3. Each row starts at the listed month. Columns are the cohort
// mean and SD in degrees for female right, female left, male right, male left.
const referenceTable =
  "https://link.springer.com/article/10.1007/s12178-022-09761-8/tables/3";

// prettier-ignore
const sourcilMeans = [
  [0,   [24.04, 3.7], [25.64, 4.0], [24.14, 1.8], [23.43, 3.0]],
  [6,   [24.60, 4.2], [25.67, 3.9], [23.41, 3.7], [23.91, 4.0]],
  [12,  [23.84, 3.4], [25.46, 4.0], [22.95, 3.9], [23.00, 4.0]],
  [24,  [21.48, 3.8], [21.81, 3.6], [19.82, 4.0], [19.87, 4.1]],
  [36,  [19.58, 4.0], [19.42, 3.6], [17.23, 4.0], [18.09, 4.3]],
  [48,  [19.07, 4.1], [18.52, 3.8], [16.92, 2.7], [16.27, 3.4]],
  [60,  [16.80, 5.1], [17.86, 4.7], [14.88, 3.5], [15.08, 4.1]],
  [72,  [16.64, 3.8], [16.96, 4.6], [15.30, 4.4], [15.53, 4.0]],
  [84,  [14.45, 3.0], [15.94, 4.0], [13.79, 2.8], [14.24, 3.2]],
  [96,  [15.00, 5.1], [14.83, 4.1], [13.00, 3.6], [12.71, 4.2]],
  [108, [14.03, 3.9], [13.97, 3.3], [13.07, 4.0], [12.74, 4.2]],
  [120, [14.29, 4.5], [15.52, 4.1], [12.14, 4.1], [12.33, 3.7]],
  [132, [10.36, 3.2], [10.56, 4.4], [10.51, 3.3], [11.77, 3.6]],
  [144, [11.36, 3.9], [10.00, 3.6], [12.16, 3.9], [11.34, 3.2]],
  [156, [9.43, 4.1],  [9.32, 3.6],  [10.78, 2.0], [10.47, 3.8]],
];

const sides = ["Right", "Left"];
const blank = (value) => value === undefined || value === "" || value === null;

function decimal(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  // Keep pasted text bounded before converting to exact decimal units.
  if (text.length > 128 || !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return {
    units: BigInt(whole + fraction),
    scale: 10n ** BigInt(fraction.length),
    text,
  };
}

function migration(a, b) {
  if (!a || !b || a.units < 0n || b.units < 0n) return null;
  const aUnits = a.units * b.scale;
  const bUnits = b.units * a.scale;
  const denominator = aUnits + bUnits;
  if (denominator <= 0n) return null;

  // Compare the unrounded percentage to the display boundaries exactly.
  if (aUnits > 0n && 1000n * aUnits < denominator)
    return "<0.1%";
  if (bUnits > 0n && 1000n * aUnits > 999n * denominator)
    return ">99.9%";

  // Round nonnegative percentages to one decimal place, half up, without
  // letting binary floating point move an exact half across a boundary.
  const tenths = (2000n * aUnits + denominator) / (2n * denominator);
  return `${tenths / 10n}.${tenths % 10n}%`;
}

function aiComparison(age, sex, landmark) {
  if (landmark === "bony") {
    return {
      "AI comparison":
        "Lateral bony margin selected. See the Tönnis columns of Table 3 where available. The Novais sourcil measurements use a different landmark.",
    };
  }
  if (landmark === "unknown")
    return {
      "AI comparison":
        "The landmark is uncertain. Confirm the method before comparing with reference values.",
    };
  if (
    age === null ||
    !["female", "male"].includes(sex) ||
    landmark !== "sourcil"
  ) {
    return {
      "AI comparison":
        "To compare acetabular indices, enter age at imaging and reference sex and specify the lateral landmark.",
    };
  }
  // The primary cohort spans 0.15–13.97 years. Avoid extrapolating from
  // the wider limits of the first and last published table rows.
  const hundredths = age.units * 100n;
  if (hundredths < 180n * age.scale || hundredths > 16764n * age.scale) {
    return {
      "AI comparison":
        "Outside the Novais study ages of 0.15–13.97 years. No value extrapolated.",
    };
  }

  // Table rows begin at whole months. Truncate only after checking both endpoints.
  const completedMonths = Number(age.units / age.scale);
  const row = sourcilMeans.findLast(([start]) => start <= completedMonths);
  const format = ([mean, sd]) => `${mean.toFixed(2)} ± ${sd.toFixed(1)}°`;
  const first = sex === "female" ? 1 : 3;
  const upper = row[0] + (row[0] < 12 ? 6 : 12);
  return {
    "AI comparison": `Novais lateral sourcil, ${sex}, ${row[0]} to under ${upper} months. Cohort mean ± SD. Interpret in clinical context.`,
    "Right AI reference": format(row[first]),
    "Left AI reference": format(row[first + 1]),
  };
}

export const HipDysplasiaIndices = {
  id: "hip-dysplasia",
  category: "Radiology",
  name: "Hip Dysplasia",
  showReset: true,
  desc: "Reimers migration percentage and pediatric acetabular index references",
  keywords: ["DDH", "developmental dysplasia", "acetabular", "pediatric hip"],
  tags: ["Radiology", "Pediatric", "Orthopedic"],
  metaDesc:
    "Calculate bilateral Reimers migration percentages and compare pediatric acetabular indices by age at imaging, sex, side and measurement method.",

  info: {
    text: `On a standardized AP pelvis radiograph with neutral hip positioning, measure the ossified femoral head. Draw Perkin’s line perpendicular to Hilgenreiner’s line at the lateral acetabular edge.

In this diagram a is the uncovered width lateral to the line and b is the remaining width to the medial edge of the head. Use the same units. The full width is a + b. Migration percentage = 100 × a / (a + b). If a Gothic arch is present, use its midpoint when placing Perkin’s line because the lateral edge can underestimate migration.

Skip migration if ossification or positioning prevents measurement. Migration thresholds for cerebral palsy surveillance do not establish developmental dysplasia of the hip (DDH).

For acetabular index (AI), match the lateral landmark to the reference method. Use the same technique across serial studies.`,
    image: "/migration_index_diagram.png",
    link: { label: "AI reference table by age", url: referenceTable },
  },
  fields: [
    ...sides.flatMap((side) => [
      {
        id: `mi_${side.toLowerCase()}_a`,
        label: `${side} a — uncovered width`,
        subLabel: "Use 0 if fully covered",
        type: "text",
        inputMode: "decimal",
        singleMeasurement: true,
      },
      {
        id: `mi_${side.toLowerCase()}_b`,
        label: `${side} b — remaining width`,
        subLabel: "Use 0 if fully uncovered",
        type: "text",
        inputMode: "decimal",
        singleMeasurement: true,
      },
    ]),
    {
      id: "age_months",
      label: "Age at imaging in months",
      subLabel: "Optional for migration. Decimals allowed.",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
    },
    {
      id: "gender",
      label: "Reference sex for AI",
      type: "radio",
      opts: [
        { value: "female", label: "Female" },
        { value: "male", label: "Male" },
      ],
    },
    {
      id: "landmark",
      label: "Lateral landmark for AI",
      type: "radio",
      subLabel: "Novais and Tönnis measured to different landmarks.",
      opts: [
        { value: "sourcil", label: "Weight-bearing sourcil (Novais)" },
        { value: "bony", label: "Bony acetabular margin (Tönnis)" },
        { value: "unknown", label: "Other or uncertain" },
      ],
    },
    ...sides.map((side) => ({
      id: `ac_${side.toLowerCase()}`,
      label: `${side} acetabular index (°)`,
      subLabel: "Measured angle, optional",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
    })),
    ...sides.map((side) => ({
      id: `ccd_${side.toLowerCase()}`,
      label: `${side} neck-shaft angle (°)`,
      subLabel: "CCD measurement only, optional",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
    })),
  ],
  compute: (values) => {
    const result = {};
    for (const side of sides) {
      const key = side.toLowerCase();
      const a = values[`mi_${key}_a`],
        b = values[`mi_${key}_b`];
      if (blank(a) && blank(b)) continue;
      if (blank(a) || blank(b))
        return {
          Error: `${side} hip requires both a and b. Use zero for a measured zero width.`,
        };
      const value = migration(decimal(a), decimal(b));
      if (value === null)
        return {
          Error: `${side} widths must be nonnegative and their sum must be greater than zero. Use a period for decimals.`,
        };
      result[`Migration Index (${side})`] = value;
    }
    const age = blank(values.age_months) ? null : decimal(values.age_months);
    if (!blank(values.age_months) && (!age || age.units < 0n))
      return { Error: "Enter a nonnegative age at imaging in months. Use a period for decimals." };

    for (const side of sides) {
      const key = side.toLowerCase();
      const ai = values[`ac_${key}`],
        ccd = values[`ccd_${key}`];
      if (!blank(ai)) {
        const parsed = decimal(ai);
        if (!parsed || parsed.units < -90n * parsed.scale || parsed.units > 90n * parsed.scale)
          return {
            Error: `Review the ${side.toLowerCase()} acetabular index angle in degrees.`,
          };
        result[`${side} acetabular index`] = `${parsed.text}°`;
      }
      if (!blank(ccd)) {
        const parsed = decimal(ccd);
        if (!parsed || parsed.units <= 0n || parsed.units > 180n * parsed.scale)
          return {
            Error: `Review the ${side.toLowerCase()} neck-shaft angle in degrees.`,
          };
        result[`${side} neck-shaft angle`] = `${parsed.text}°`;
      }
    }
    if (
      age !== null ||
      values.landmark ||
      !blank(values.ac_left) ||
      !blank(values.ac_right)
    ) {
      Object.assign(result, aiComparison(age, values.gender, values.landmark));
    }
    if (!Object.keys(result).length)
      return {
        Error:
          "Enter paired migration widths, measured angles or AI reference details.",
      };
    result.Interpretation =
      "These measurements alone do not diagnose DDH or grade hip displacement. Reference means are descriptive. Neck-shaft angles have no assigned range here.";
    result._severity = "info";
    return result;
  },
  refs: [
    {
      t: "Reimers J. The stability of the hip in children. Acta Orthop Scand Suppl. 1980;184:1-100.",
      u: "https://pubmed.ncbi.nlm.nih.gov/6930145/",
    },
    {
      t: "AACPDM. Hip Surveillance in Cerebral Palsy. Radiography and Reporting, sections 3–4, Measuring Migration Percentage and Identification of Gothic Arch.",
      u: "https://www.aacpdm.org/publications/care-pathways/hip-surveillance-in-cerebral-palsy",
    },
    {
      t: "Novais EN, et al. Normal Percentile Reference Curves and Correlation of Acetabular Index and Acetabular Depth Ratio in Children. J Pediatr Orthop. 2018;38:163-169.",
      u: "https://pubmed.ncbi.nlm.nih.gov/27261963/",
    },
    {
      t: "Garcia S, et al. Developmental Dysplasia of the Hip. Controversies in Management. Curr Rev Musculoskelet Med. 2022;15:272-282. Table 3, Novais columns.",
      u: referenceTable,
    },
    {
      t: "Children’s Health Ireland. Independent External Medical Audit, pp. 8–10. Page 9 reproduces the Novais acetabular index data in Table 1.",
      u: "https://media.childrenshealthireland.ie/documents/Independent_External_Medical_Audit_for_Childrens_Health_Ireland.pdf#page=9",
    },
    {
      t: "Maddock CL, et al. Reliability of the sourcil method of acetabular index measurement in developmental dysplasia of the hip. J Child Orthop. 2019. Figure 1 and measurement methods.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6442514/#F1",
    },
  ],
};
