// Barber 2000 and Pexman 2001. M1–M6 are cortical regions, not vessel segments.
const subcortical = ["caudate", "lentiform", "internal_capsule"];
const ganglionicCortex = ["insular", "m1", "m2", "m3"];
const supraganglionic = ["m4", "m5", "m6"];
const regions = [...subcortical, ...ganglionicCortex, ...supraganglionic];
const names = {
  caudate: "C (Caudate)",
  lentiform: "L (Lentiform)",
  internal_capsule: "IC (Internal Capsule)",
  insular: "I (Insula)",
};

const sideChosen = ({ laterality }) =>
  laterality === "left" || laterality === "right";
const regionField = {
  type: "checkbox",
  showIf: sideChosen,
  clearOnChange: ["reviewed_side"],
};

export const ASPECTSScore = {
  category: "Neuroradiology",
  id: "aspects-score",
  name: "ASPECTS Score",
  showReset: true,
  desc: "Alberta Stroke Program Early CT Score for acute MCA stroke assessment",
  guidelineVersion: "ASPECTS (Barber 2000)",
  keywords: ["stroke", "MCA", "ischemic", "ASPECTS", "noncontrast CT"],
  tags: ["Neuroradiology", "Stroke", "Neurology"],
  metaDesc:
    "Calculate ASPECTS from ten regions on noncontrast CT for suspected acute middle cerebral artery stroke. Treatment decisions require urgent clinical and vascular assessment.",

  info: {
    text: `For suspected acute stroke, activate the urgent stroke pathway. ASPECTS describes early ischemic change on noncontrast CT in one middle cerebral artery (MCA) territory. It cannot determine thrombectomy eligibility.

The MCA territory is divided into 10 regions assessed at two levels:

GANGLIONIC LEVEL (at level of basal ganglia):
• C - Caudate head
• L - Lentiform nucleus (putamen + globus pallidus)
• IC - Internal capsule (posterior limb)
• I - Insular ribbon (insular cortex)
• M1 - Frontal operculum (anterior MCA cortex)
• M2 - Anterior temporal lobe (lateral to insular ribbon)
• M3 - Posterior MCA cortex

SUPRAGANGLIONIC LEVEL (above basal ganglia):
• M4 - Anterior MCA territory (superior to M1)
• M5 - Lateral MCA territory (superior to M2)
• M6 - Posterior MCA territory (superior to M3)

SCORING: Start with 10, subtract 1 point for each region showing early ischemic change (hypodensity, loss of gray-white differentiation, sulcal effacement).

Mark every affected region on the same side. M1–M6 here are cortical regions. The score does not identify an occluded artery or measure infarct volume. This form applies only to the MCA territory.`,
    link: {
      label: "View Original ASPECTS Publication (Barber et al. 2000)",
      url: "https://doi.org/10.1016/S0140-6736(00)02237-6",
    },
  },

  fields: [
    {
      id: "laterality",
      label: "Hemisphere to assess",
      type: "radio",
      required: true,
      subLabel:
        "Changing sides clears all findings, time and review. Select the hemisphere before marking affected regions.",
      opts: [
        { value: "left", label: "Left hemisphere" },
        { value: "right", label: "Right hemisphere" },
      ],
      clearOnChange: [...regions, "reviewed_side", "time_from_onset"],
    },
    // REGION CHECKBOXES. Each affected region subtracts 1 point (see info text).
    // FieldLabel renders a subLabel as "label (subLabel)", so region subLabels
    // carry no parentheses and do not repeat the level named in the label.
    // Region wording and grouping: scripts/audit-aspects-region-source.mjs and
    // docs/evidence/aspects-regions.md.

    // SUBCORTICAL STRUCTURES (Ganglionic Level): C, L, IC
    {
      id: "caudate",
      label: "C - Caudate Head",
      ...regionField,
      subLabel: "Early ischemic change in caudate nucleus",
    },
    {
      id: "lentiform",
      label: "L - Lentiform Nucleus",
      ...regionField,
      subLabel: "Putamen and globus pallidus",
    },
    {
      id: "internal_capsule",
      label: "IC - Internal Capsule",
      ...regionField,
      subLabel: "Posterior limb of internal capsule",
    },

    // CORTICAL MCA REGIONS - GANGLIONIC LEVEL (I, M1-M3)
    {
      id: "insular",
      label: "I - Insular Ribbon",
      ...regionField,
      subLabel: "Insular cortex / loss of insular ribbon",
    },
    {
      id: "m1",
      label: "M1 - Anterior MCA Cortex (Ganglionic Level)",
      ...regionField,
      subLabel: "Frontal operculum",
    },
    {
      id: "m2",
      label: "M2 - Lateral MCA Cortex (Ganglionic Level)",
      ...regionField,
      subLabel: "Anterior temporal lobe, lateral to insular ribbon",
    },
    {
      id: "m3",
      label: "M3 - Posterior MCA Cortex (Ganglionic Level)",
      ...regionField,
      subLabel: "Posterior MCA cortex",
    },

    // CORTICAL MCA REGIONS - SUPRAGANGLIONIC LEVEL (M4-M6)
    {
      id: "m4",
      label: "M4 - Anterior MCA Territory (Supraganglionic)",
      ...regionField,
      subLabel: "Immediately superior to M1",
    },
    {
      id: "m5",
      label: "M5 - Lateral MCA Territory (Supraganglionic)",
      ...regionField,
      subLabel: "Immediately superior to M2",
    },
    {
      id: "m6",
      label: "M6 - Posterior MCA Territory (Supraganglionic)",
      ...regionField,
      subLabel: "Immediately superior to M3",
    },

    {
      id: "reviewed_side",
      showIf: sideChosen,
      label: "Confirm review of all 10 regions on one side",
      type: "radio",
      required: true,
      subLabel:
        "This form scores the posterior limb of the internal capsule. Some readers in Pexman et al. assessed both limbs. Confirm your protocol before scoring. Unchecked regions count as unaffected. Reconfirm after changing findings.",
      opts: [
        {
          value: "left",
          label: "Left hemisphere reviewed",
          showIf: ({ laterality }) => laterality === "left",
        },
        {
          value: "right",
          label: "Right hemisphere reviewed",
          showIf: ({ laterality }) => laterality === "right",
        },
        {
          value: "incomplete",
          label: "Review incomplete or region unassessable",
        },
      ],
    },
    {
      id: "time_from_onset",
      showIf: sideChosen,
      label: "Time from symptom onset (hours)",
      type: "number",
      min: 0,
      step: "any",
      subLabel:
        "Optional. Leave blank if unknown. Entering a time does not change ASPECTS.",
    },
  ],

  compute: (vals) => {
    const { laterality, time_from_onset: time } = vals;
    if (!sideChosen(vals) || vals.reviewed_side !== laterality) {
      return {
        Error:
          "Complete the 10-region review and confirm the hemisphere before scoring. Suspected acute stroke requires urgent stroke assessment.",
      };
    }
    if (
      regions.some(
        (id) =>
          vals[id] !== undefined &&
          vals[id] !== "" &&
          typeof vals[id] !== "boolean",
      )
    ) {
      return { Error: "Review all 10 region selections before scoring." };
    }
    const hasTime = time !== undefined && time !== null && time !== "";
    if (
      hasTime &&
      (!["string", "number"].includes(typeof time) ||
        !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(time)) ||
        !Number.isFinite(Number(time)))
    ) {
      return {
        Error:
          "Enter a nonnegative time in hours or leave it blank if unknown.",
      };
    }

    const selected = (id) => vals[id] === true;
    const affected = regions.filter(selected);
    const count = (group) => group.filter(selected).length;
    return {
      "ASPECTS Score": `${10 - affected.length} / 10`,
      "Hemisphere reviewed": laterality === "left" ? "Left" : "Right",
      "Internal capsule convention": "Posterior limb only",
      "Regions Affected": affected.length
        ? affected.map((id) => names[id] ?? id.toUpperCase()).join(", ")
        : "No early ischemic changes marked in the reviewed MCA regions. This does not exclude stroke.",
      "Regional Breakdown": `Subcortical (C, L, IC): ${count(subcortical)}/3 | Ganglionic cortical (I, M1-M3): ${count(ganglionicCortex)}/4 | Supraganglionic (M4-M6): ${count(supraganglionic)}/3`,
      ...(hasTime ? { "Time from onset": `${Number(time)} h` } : {}),
      "Clinical context":
        "Suspected acute stroke requires urgent stroke team assessment. ASPECTS and elapsed time alone cannot determine thrombectomy eligibility. Review vascular imaging, neurologic deficit, baseline function, age and time last known well.",
      _severity: "info",
    };
  },

  refs: [
    {
      t: "Barber PA, Demchuk AM, Zhang J, Buchan AM; ASPECTS Study Group. Validity and reliability of a quantitative computed tomography score in predicting outcome of hyperacute stroke before thrombolytic therapy. Lancet. 2000;355(9216):1670-1674.",
      u: "https://doi.org/10.1016/S0140-6736(00)02237-6",
    },
    {
      t: "Pexman JH, Barber PA, Hill MD, et al. Use of the Alberta Stroke Program Early CT Score (ASPECTS) for assessing CT scans in patients with acute stroke. AJNR Am J Neuroradiol. 2001;22(8):1534-1542.",
      u: "https://pubmed.ncbi.nlm.nih.gov/11559501/",
    },
    {
      t: "Prabhakaran S, et al. 2026 AHA/ASA guideline for the early management of patients with acute ischemic stroke. Stroke. 2026. Endovascular thrombectomy selection.",
      u: "https://doi.org/10.1161/STR.0000000000000513",
    },
    {
      t: "Chalela JA, et al. Magnetic resonance imaging and computed tomography in emergency assessment of patients with suspected acute stroke. Lancet. 2007;369:293-298.",
      u: "https://doi.org/10.1016/S0140-6736(07)60151-2",
    },
  ],
};
