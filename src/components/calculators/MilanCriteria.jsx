// Mazzaferro 1996, Yao 2001/2002 and AASLD 2023 Table 3. Compare the two
// historical criteria independently. Neither determines transplant candidacy.
const counts = ["1", "2", "3", "4 or more"];
const statuses = ["no", "yes", "unknown"];
const sizeIds = ["tumor1Size", "tumor2Size", "tumor3Size"];
const treatmentScope = "Use pretreatment HCC measurements. Assess treated lesions and downstaging separately.";
const historicalScope = `${treatmentScope} The historical criteria set upper limits on tumor size and number. A subcentimeter tumor can meet these limits here. AASLD (2023) describes a minimum of 1 cm per lesion for Milan transplant selection.`;

function visibleSizeCount(count) {
  return ["1", "2", "3"].includes(count) ? Number(count) : 0;
}

// Compare unrounded decimal diameters. A binary sum such as 4.48 + 2.97
// + 0.55 can incorrectly exceed the inclusive 8 cm UCSF boundary.
function measurements(values, count) {
  const entries = [];
  for (const id of sizeIds.slice(0, count)) {
    const value = values[id];
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    if (text.length > 128 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) || !Number.isFinite(Number(text)) || Number(text) <= 0) {
      return { error: `Enter a positive diameter for the ${["first", "second", "third"][entries.length]} tumor in cm. Use a period for decimals.` };
    }
    const [whole, fraction = ""] = text.split(".");
    entries.push({ whole, fraction: fraction.replace(/0+$/, "") });
  }

  const digits = Math.max(1, ...entries.map(entry => entry.fraction.length));
  const scale = 10n ** BigInt(digits);
  const sizes = entries.map(({ whole, fraction }) => BigInt(whole + fraction.padEnd(digits, "0")));
  const largest = sizes.reduce((max, value) => value > max ? value : max, 0n);
  const total = sizes.reduce((sum, value) => sum + value, 0n);
  const display = value => {
    const fraction = String(value % scale).padStart(digits, "0").replace(/0+$/, "") || "0";
    return `${value / scale}.${fraction} cm`;
  };
  return { scale, largest, total, display };
}

function comparison(fits, exclusion, unresolved) {
  if (!fits || exclusion) return "BEYOND CRITERIA";
  return unresolved ? "INDETERMINATE" : "WITHIN CRITERIA";
}

export const MilanCriteria = {
  id: "milan-criteria",
  category: "Hepatology/Liver",
  name: "Milan Criteria (HCC)",
  desc: "Compare HCC burden with the Milan and UCSF liver transplant criteria.",
  guidelineVersion: "Milan Criteria (Mazzaferro 1996)",
  keywords: ["liver transplant", "HCC", "transplant eligibility", "UCSF"],
  tags: ["Hepatology", "Oncology", "Transplant"],
  metaDesc:
    "Compare hepatocellular carcinoma measurements, macrovascular invasion and extrahepatic spread with the historical Milan and UCSF criteria.",
  info: {
    text: `Compare up to three HCC diameters in any order. Four or more tumors exceed both count limits. Changing the number removes hidden measurements. Recheck the remaining diameters.

Both comparisons require absent macrovascular invasion and extrahepatic spread. Unknown status leaves an otherwise qualifying result indeterminate. ${historicalScope} The transplant team determines eligibility for listing.`,
  },
  fields: [
    {
      id: "tumorCount",
      label: "Number of Tumors (pretreatment)",
      type: "select",
      opts: counts,
      clearOnChange: (_values, count) => sizeIds.slice(visibleSizeCount(count)),
    },
    {
      id: "tumor1Size",
      label: "First Tumor Diameter (cm)",
      // Keep the raw edit so Chromium cannot silently turn `1,7` into `17`.
      // The calculator accepts only an explicit period as the decimal mark.
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      showIf: values => visibleSizeCount(values.tumorCount) >= 1,
    },
    {
      id: "tumor2Size",
      label: "Second Tumor Diameter (cm)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      showIf: values => visibleSizeCount(values.tumorCount) >= 2,
    },
    {
      id: "tumor3Size",
      label: "Third Tumor Diameter (cm)",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      showIf: values => visibleSizeCount(values.tumorCount) === 3,
    },
    {
      id: "macrovascularInvasion",
      label: "Macrovascular Invasion",
      type: "radio",
      opts: [
        { value: "no", label: "No" },
        { value: "yes", label: "Yes" },
        { value: "unknown", label: "Unknown" },
      ],
    },
    {
      id: "extrahepaticDisease",
      label: "Extrahepatic Disease",
      type: "radio",
      opts: [
        { value: "no", label: "No" },
        { value: "yes", label: "Yes" },
        { value: "unknown", label: "Unknown" },
      ],
    },
  ],
  compute: values => {
    const { tumorCount, macrovascularInvasion, extrahepaticDisease } = values ?? {};
    if (!counts.includes(tumorCount)) return { Error: "Select the number of tumors." };
    const count = visibleSizeCount(tumorCount);
    const { error, scale, largest, total, display } = measurements(values, count);
    if (error) return { Error: error };
    if (!statuses.includes(macrovascularInvasion)) return { Error: "Specify macrovascular invasion status." };
    if (!statuses.includes(extrahepaticDisease)) return { Error: "Specify extrahepatic disease status." };

    const single = count === 1;
    // All clinical limits are whole tenths of a centimeter.
    const cm = limit => BigInt(limit * 10) * (scale / 10n);
    const milanFits = count > 0 && largest <= cm(single ? 5 : 3);
    const ucsfFits = count > 0 && (single
      ? largest <= cm(6.5)
      : largest <= cm(4.5) && total <= cm(8));
    const exclusion = macrovascularInvasion === "yes" || extrahepaticDisease === "yes";
    const unresolved = macrovascularInvasion === "unknown" || extrahepaticDisease === "unknown";
    const milan = comparison(milanFits, exclusion, unresolved);
    const ucsf = comparison(ucsfFits, exclusion, unresolved);
    const report = { "Number of Tumors": tumorCount };
    if (count) report["Largest Tumor Diameter"] = display(largest);
    if (count > 1) report["Total Tumor Diameter"] = display(total);

    const statusLabel = { yes: "Yes", no: "No", unknown: "Unknown" };
    return {
      "Milan Criteria": milan,
      "UCSF Criteria": ucsf,
      ...report,
      "Macrovascular Invasion": statusLabel[macrovascularInvasion],
      "Extrahepatic Disease": statusLabel[extrahepaticDisease],
      "Milan Limits": single ? "One tumor ≤5 cm" : "Up to three tumors, each ≤3 cm",
      "UCSF Limits": single ? "One tumor ≤6.5 cm" : "Up to three tumors, largest ≤4.5 cm and total diameter ≤8 cm",
      ...(exclusion ? { "Disease Extent": "Macrovascular invasion or extrahepatic spread excludes both sets of criteria." } : {}),
      ...(unresolved ? { "Staging Needed": "Clarify unknown invasion or spread with the treating team. Known exclusions still apply." } : {}),
      Scope: `${historicalScope} The transplant team determines candidacy and applies listing policies.`,
      _severity: milan === "WITHIN CRITERIA" ? "neutral" : "warning",
    };
  },
  refs: [
    {
      t: "Mazzaferro V et al. N Engl J Med 1996;334:693-9. Original Milan criteria.",
      u: "https://pubmed.ncbi.nlm.nih.gov/8594428/",
    },
    {
      t: "Yao FY et al. Hepatology 2001;33:1394-403. UCSF tumor thresholds.",
      u: "https://pubmed.ncbi.nlm.nih.gov/11391528/",
    },
    {
      t: "Yao FY et al. Liver Transpl. 2002. Milan and UCSF criteria, including gross vascular invasion.",
      u: "https://pubmed.ncbi.nlm.nih.gov/12200775/",
    },
    {
      t: "Singal AG et al. AASLD Practice Guidance on hepatocellular carcinoma. 2023. Liver transplantation and Tables 3 and 4.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10663390/",
    },
  ],
};
