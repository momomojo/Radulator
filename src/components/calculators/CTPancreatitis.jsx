// Ortiz Morales et al., Radiología 2019, p. 460, Tables 5 and 6.
// Original CTSI uses <30% and modified CTSI uses ≤30%.
const necrosis = [
  { value: "none", label: "None", original: 0, modified: 0 },
  {
    value: "under30",
    label: "Present, less than 30%",
    original: 2,
    modified: 2,
  },
  {
    value: "exact30",
    label: "Exactly 30% (Ortiz Morales convention)",
    original: 4,
    modified: 2,
  },
  {
    value: "through50",
    label: "Over 30% through 50%",
    original: 4,
    modified: 4,
  },
  { value: "over50", label: "Over 50%", original: 6, modified: 4 },
];

const grades = [
  {
    value: "A",
    label: "Normal pancreas without surrounding changes",
    points: 0,
  },
  {
    value: "B",
    label:
      "Focal or diffuse pancreatic enlargement without surrounding changes",
    points: 1,
  },
  { value: "C", label: "Peripancreatic inflammation", points: 2 },
  { value: "D", label: "One acute peripancreatic fluid collection", points: 3 },
  {
    value: "D_phlegmon",
    grade: "D",
    label:
      "Phlegmon without a peripancreatic fluid collection (historical term)",
    points: 3,
  },
  {
    value: "E",
    label:
      "Multiple peripancreatic collections or gas in or adjacent to the pancreas",
    points: 4,
  },
];

const inflammation = [
  {
    value: "normal",
    label: "Normal pancreas without surrounding changes",
    points: 0,
  },
  {
    value: "abnormal",
    label:
      "Abnormal pancreas with or without fat inflammation, no fluid collection or fat necrosis",
    points: 2,
  },
  {
    value: "collection",
    label: "Peripancreatic fluid collection, with or without other findings",
    points: 4,
  },
  {
    value: "fat_necrosis",
    label:
      "Peripancreatic fat necrosis without a peripancreatic fluid collection",
    points: 4,
  },
  {
    value: "intrapancreatic",
    label:
      "Intrapancreatic fluid collection without peripancreatic fluid collection or fat necrosis",
    points: 4,
  },
];

const tables =
  "https://sirm.org/wp-content/uploads/2021/11/Radiology-of-acute-pancreatitis-today-Radiologia-20191-1.pdf#page=8";

export const CTPancreatitis = {
  id: "ct-pancreatitis",
  category: "Hepatology/Liver",
  name: "CT Severity Index (CTSI)",
  desc: "Original and modified CT severity indices for acute pancreatitis",
  guidelineVersion: "Balthazar CTSI (1990) and Mortele modified CTSI (2004)",
  keywords: [
    "pancreatitis",
    "Balthazar",
    "CTSI",
    "mCTSI",
    "pancreatic necrosis",
  ],
  tags: ["Hepatology", "Gastroenterology", "Radiology"],
  metaDesc:
    "Calculate original and modified CT severity indices for acute pancreatitis from contrast-enhanced CT findings.",

  info: {
    text: `Use contrast-enhanced CT to assess parenchymal necrosis. An early scan may underestimate its extent.

Original CTSI adds the Balthazar grade and necrosis points. Imaging severity is mild at 0–3, moderate at 4–6 and severe at 7–10.

Modified CTSI scores inflammation and necrosis separately and adds 2 points once for any extrapancreatic complications. Imaging severity is mild at 0–2, moderate at 4–6 and severe at 8–10.

We use the published convention in Ortiz Morales et al., Tables 5 and 6. At exactly 30% necrosis, the original 30–50% band gives 4 points and the modified ≤30% band gives 2. At 50%, both give 4. Neither index determines clinical severity under the revised Atlanta classification.`,
    link: { label: "Compare CTSI scoring tables 5 and 6", url: tables },
  },

  fields: [
    {
      id: "timing",
      label: "Time from symptom onset to CT (optional)",
      type: "radio",
      opts: [
        { value: "early", label: "Under 48 hours" },
        { value: "middle", label: "48–72 hours" },
        { value: "late", label: "Over 72 hours" },
      ],
    },
    {
      id: "balthazar_grade",
      label: "Balthazar CT grade",
      subLabel:
        "Select the highest applicable grade. Phlegmon is a historical CTSI finding, not a current Atlanta collection type.",
      type: "radio",
      opts: grades.map(({ value, label, grade = value }) => ({
        value,
        label: `Grade ${grade} — ${label}`,
      })),
    },
    {
      id: "necrosis_extent",
      label: "Pancreatic parenchymal necrosis",
      subLabel:
        "Estimate the nonenhancing fraction on contrast-enhanced CT. Exclude peripancreatic fat necrosis. At 30% use 4 original and 2 modified points (Ortiz Morales, Tables 5 and 6).",
      type: "radio",
      opts: [...necrosis, { value: "unknown", label: "Cannot assess" }],
    },
    {
      id: "modified_inflammation",
      label: "Inflammation for modified CTSI",
      subLabel:
        "Assess separately. Phlegmon alone does not establish fluid collection or fat necrosis.",
      type: "radio",
      opts: [...inflammation, { value: "unknown", label: "Cannot assess" }],
    },
    {
      id: "extrapancreatic",
      label: "Extrapancreatic complications for modified CTSI",
      subLabel:
        "Include pleural effusion, ascites, vascular or other organ parenchymal complications, or gastrointestinal involvement.",
      type: "radio",
      opts: [
        { value: "none", label: "None" },
        { value: "one_or_more", label: "One or more present" },
        { value: "unknown", label: "Cannot assess" },
      ],
    },
  ],

  compute: (vals) => {
    const grade = grades.find((item) => item.value === vals.balthazar_grade);
    const extent = necrosis.find((item) => item.value === vals.necrosis_extent);
    const findings = inflammation.find(
      (item) => item.value === vals.modified_inflammation,
    );
    if (!grade) return { Error: "Select a Balthazar CT grade." };
    if (!extent) {
      return {
        Error:
          "Both indices require an assessable extent of pancreatic necrosis on contrast-enhanced CT.",
      };
    }
    if (grade.value === "A" && extent.original > 0) {
      return {
        Error:
          "Grade A describes a normal pancreas. Reconcile the reported necrosis with the CT grade.",
      };
    }
    // Grade C can include fat necrosis. Grade E can reflect gas alone.
    if (
      findings &&
      ((grade.value === "A") !== (findings.value === "normal") ||
        (grade.value === "B" && findings.value === "fat_necrosis") ||
        (findings.value === "collection" &&
          !["D", "E"].includes(grade.value)) ||
        (grade.value === "D" && findings.value !== "collection"))
    ) {
      return {
        Error:
          "The Balthazar grade and modified inflammation findings conflict. Review both selections.",
      };
    }

    const original = grade.points + extent.original;
    const severity =
      original <= 3 ? "Mild" : original <= 6 ? "Moderate" : "Severe";
    const result = {
      "CT Severity Index (CTSI)": `${original}/10 ${severity}`,
      _severity: original >= 7 ? "danger" : original >= 4 ? "warning" : "info",
      "Original components": `Grade ${grade.grade ?? grade.value} — ${grade.label} (${grade.points}) + parenchymal necrosis (${extent.original})`,
      "Necrosis extent": extent.label,
      "Modified CTSI":
        "Not scored. Assess both inflammation and extrapancreatic complications.",
    };
    if (extent.value === "exact30") {
      result["Scoring convention"] =
        "Ortiz Morales et al., Tables 5 and 6. Exactly 30% falls in the 30–50% band (4 original points) and the ≤30% band (2 modified points).";
    }
    const extra = vals.extrapancreatic;
    if (findings && (extra === "one_or_more" || extra === "none")) {
      const extraPoints = extra === "one_or_more" ? 2 : 0;
      const modified = findings.points + extent.modified + extraPoints;
      const band =
        modified <= 2 ? "Mild" : modified <= 6 ? "Moderate" : "Severe";
      result["Modified CTSI"] = `${modified}/10 ${band}`;
      if (modified >= 8) result._severity = "danger";
      else if (modified >= 4 && result._severity === "info")
        result._severity = "warning";
      result["Modified components"] =
        `${findings.label} (${findings.points}) + parenchymal necrosis (${extent.modified}) + extrapancreatic complications (${extraPoints})`;
    }

    if (vals.timing !== "late") {
      result["Timing note"] =
        "Early CT may underestimate the extent of necrosis.";
    }
    result.Interpretation =
      "These are imaging severity scores. Revised Atlanta clinical severity requires assessment of complications and organ failure, including its duration. Severe acute pancreatitis requires organ failure persisting over 48 hours.";
    return result;
  },

  refs: [
    {
      t: "Balthazar EJ, Robinson DL, Megibow AJ, Ranson JH. Acute pancreatitis: value of CT in establishing prognosis. Radiology. 1990;174(2):331-336.",
      u: "https://doi.org/10.1148/radiology.174.2.2296641",
    },
    {
      t: "Mortele KJ, Wiesner W, Intriere L, et al. A modified CT severity index for evaluating acute pancreatitis: improved correlation with patient outcome. AJR Am J Roentgenol. 2004;183(5):1261-1265.",
      u: "https://doi.org/10.2214/ajr.183.5.1831261",
    },
    {
      t: "Ortiz Morales CM, et al. Radiology of acute pancreatitis today. Radiología. 2019;61(6):453-466. Tables 5 and 6, p. 460.",
      u: tables,
    },
    {
      t: "Banks PA, Bollen TL, Dervenis C, et al. Classification of acute pancreatitis—2012: revision of the Atlanta classification and definitions by international consensus. Gut. 2013;62(1):102-111.",
      u: "https://doi.org/10.1136/gutjnl-2012-302779",
    },
    {
      t: "Balthazar EJ, Ranson JH, Naidich DP, et al. Acute pancreatitis: prognostic value of CT. Radiology. 1985;156(3):767-772.",
      u: "https://doi.org/10.1148/radiology.156.3.4023241",
    },
  ],
};
