import { ages, regions, ctFactors } from "./ctDoseReference.js";
import { formatDecimalProduct, formatExactDecimal } from "./ctDoseFormatting.js";

const reference = "https://www.aapm.org/pubs/reports/RPT_96.pdf#page=19";
// Keep the original characters until the selected measurement is validated.
const completeNumber = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
function entryComplete(raw) {
  if (raw === "" || raw === undefined || raw === null) return true;
  return completeNumber.test(String(raw).trim());
}

function readDlp(value) {
  if (typeof value === "number") return value;
  return typeof value === "string" && completeNumber.test(value.trim())
    ? Number(value.trim())
    : NaN;
}

export const DLPDose = {
  id: "dlp-dose",
  category: "Radiology",
  name: "DLP to Effective Dose",
  desc: "Estimate effective dose for one CT region using the scanner's dose length product",
  guidelineVersion: "AAPM Report 96 (2008), Table 3",
  keywords: ["radiation dose", "effective dose", "CT dose", "DLP", "mSv"],
  tags: ["Radiology", "Safety", "Radiation"],
  showReset: true,
  metaDesc:
    "Estimate CT effective dose from DLP in mGy·cm using AAPM Report 96 reference ages, body regions and scanner CTDI phantom size.",
  info: {
    text: `Effective dose (mSv) ≈ DLP (mGy·cm) × k. This historical AAPM table represents reference patients, including adults of standard build.

Use a single matching scan region and reference age. Avoid interpolating between ages or applying one factor to unrelated series. Use the combined head and neck factor only for a matching exam. For unlisted exams such as spine or extremity CT, seek a protocol-specific estimate from medical physics.

Read the CTDI phantom size from the scanner dose report. Patient size alone cannot identify it. All pediatric rows and adult head, neck and combined head and neck rows require 16 cm. Other adult rows require 32 cm.`,
    link: { label: "AAPM Report 96, Table 3", url: reference },
  },
  fields: [
    {
      id: "dlp",
      label: "Dose Length Product (DLP)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      subLabel: "mGy·cm from the scanner dose report. Use a period for decimals.",
      step: "any",
      min: 0,
    },
    {
      id: "body_region",
      label: "Anatomical Region",
      type: "select",
      opts: [...regions, { value: "other", label: "Other or uncertain" }],
    },
    {
      id: "age_group",
      label: "Patient Age Group",
      type: "select",
      opts: [
        ...ages,
        { value: "other", label: "Outside reference ages or uncertain" },
      ],
    },
    {
      id: "ct_phantom",
      label: "Scanner CTDI Phantom",
      type: "select",
      opts: [
        { value: "16", label: "16 cm" },
        { value: "32", label: "32 cm" },
        { value: "unknown", label: "Unknown or mixed" },
      ],
    },
  ],
  // Withhold output while the visible DLP measurement is unfinished or uses
  // a format that Chromium would otherwise reinterpret (for example, 1,7).
  canRun: (values) => entryComplete(values.dlp),
  canRunMessage: "Enter a valid DLP value. Use a period for decimals.",

  compute: ({ dlp, body_region, age_group, ct_phantom }) => {
    const input = readDlp(dlp);
    if (!Number.isFinite(input) || input <= 0)
      return {
        Error:
          "Please enter a valid DLP value in mGy·cm greater than zero. Use a period for decimals.",
      };

    const region = regions.find((row) => row.value === body_region);
    if (!region)
      return {
        Error:
          "Select a listed anatomical region. For other scans request a protocol-specific estimate.",
      };
    const age = ages.findIndex((row) => row.value === age_group);
    if (age === -1)
      return {
        Error:
          "Select a listed reference age. No estimate is available for other ages.",
      };
    const { factor, requiredPhantom: required } = ctFactors(region, age);
    if (ct_phantom !== required)
      return {
        Error: `Estimate withheld. This reference requires a ${required} cm CTDI phantom. Verify the scanner report. If the basis differs or is unknown, consult medical physics.`,
      };

    const dose = input * factor;
    const displayed = formatDecimalProduct([dlp, factor]);
    const sourceDlp = formatExactDecimal([dlp]);
    if (!Number.isFinite(dose) || dose <= 0 || !displayed || !sourceDlp)
      return {
        Error:
          "The effective dose cannot be represented reliably. Check the DLP value and units.",
      };
    return {
      "Effective Dose": `${displayed} mSv`,
      "K-Factor Used": `${factor} mSv/(mGy·cm)`,
      "Body Region": region.label,
      "Age Group": ages[age].label,
      "CTDI Phantom": `${ct_phantom} cm`,
      "Input DLP": `${sourceDlp} mGy·cm`,
      "Dose Context":
        "Historical reference estimate using AAPM Report 96 (2008), Table 3. Effective dose is reported to two significant digits.",
      Interpretation:
        "Estimated effective dose supports broad comparisons. It does not determine an individual's cancer probability. Individual risk assessment requires organ doses and patient-specific factors.",
      _severity: "info",
    };
  },
  refs: [
    {
      t: "AAPM Report 96. The Measurement, Reporting, and Management of Radiation Dose in CT. 2008. Printed p. 13, Table 3 caption and Eq. 12.",
      u: reference,
    },
    {
      t: "ICRP Publication 147. Use of dose quantities in radiological protection. Executive summary (f)–(g), medical comparisons and risk limits.",
      u: "https://www.icrp.org/publication.asp?id=ICRP+Publication+147",
    },
  ],
};
