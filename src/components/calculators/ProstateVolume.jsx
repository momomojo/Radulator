function measurement(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || value.length > 512 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value))
    return NaN;
  const number = Number(value);
  return number === 0 && /[1-9]/.test(value) ? NaN : number;
}

// For a validated decimal, retain the integer and its number of decimal places.
// Numeric callers can also supply values that stringify in scientific notation.
function decimalParts(value) {
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = BigInt(whole + fraction);
  const places = fraction.length - Number(exponent);
  return places < 0
    ? [digits * 10n ** BigInt(-places), 0]
    : [digits, places];
}

// Compare with the first displayed increment before rounding half up.
function formatRatio(numerator, denominator, places) {
  const scaled = numerator * 10n ** BigInt(places);
  if (scaled > 0n && scaled < denominator)
    return "<" + (10 ** -places).toFixed(places);
  const rounded = (scaled + denominator / 2n) / denominator;
  const text = rounded.toString().padStart(places + 1, "0");
  return `${text.slice(0, -places)}.${text.slice(-places)}`;
}

export const ProstateVolume = {
  id: "prostate-volume",
  category: "Radiology",
  name: "Prostate Volume & PSA Density",
  desc: "Ellipsoid volume estimate from MRI or transrectal ultrasound and optional PSA density",
  keywords: ["prostate size", "PSA density", "PSAD", "BPH", "ellipsoid"],
  tags: ["Radiology", "Urology"],
  showReset: true,
  metaDesc:
    "Estimate prostate volume from three dimensions in cm and calculate PSA density using serum PSA and the unrounded volume.",
  info: {
    text: `Measure the whole gland in three perpendicular dimensions in cm. On MRI, use maximum length and anteroposterior height on a mid-sagittal T2-weighted image, and maximum transverse width on an axial T2-weighted image.

Ellipsoid volume (mL) = length × height × width × 0.52. Irregular gland shape can affect the estimate.

Optional PSA density = serum PSA (ng/mL) divided by the estimated volume in cc (1 mL = 1 cc). Leave PSA blank if unavailable.`,
    link: {
      label: "PI-RADS Sector Map",
      url: "./pirads_map_clone.html",
    },
  },
  fields: [
    {
      id: "length",
      label: "Length (craniocaudal, cm):",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      subLabel: "Positive value in cm. Use a period for decimals.",
    },
    {
      id: "height",
      label: "Height (anteroposterior, cm):",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      subLabel: "Positive value in cm. Use a period for decimals.",
    },
    {
      id: "width",
      label: "Width (transverse, cm):",
      type: "text",
      inputMode: "decimal",
      singleMeasurement: true,
      subLabel: "Positive value in cm. Use a period for decimals.",
    },
    {
      id: "psa",
      label: "PSA (ng/mL):",
      // Text preserves an unfinished entry such as "2e" so the calculator
      // can reject it instead of treating the browser's badInput as blank.
      type: "text",
      subLabel: "Optional. Use a period for decimals.",
      inputMode: "decimal",
      singleMeasurement: true,
    },
  ],
  compute: ({ length, height, width, psa }) => {
    const dimensions = [length, height, width].map(measurement);
    if (!dimensions.every((value) => Number.isFinite(value) && value > 0))
      return {
        Error:
          "Enter positive values for length, height and width in cm. Use a period for decimals.",
      };

    // Multiply the three dimensions and 0.52 exactly, in any axis order.
    const [[l, lp], [h, hp], [w, wp]] = [length, height, width].map(decimalParts);
    const volumeDigits = l * h * w * 52n;
    const places = lp + hp + wp + 2;
    const volume = Number(`${volumeDigits}e-${places}`);
    if (!Number.isFinite(volume) || volume <= 0)
      return {
        Error:
          "Review the dimensions. Volume is outside the calculation range.",
      };

    const scale = 10n ** BigInt(places);
    let density = "PSA not entered";
    if (psa !== undefined && psa !== null && psa !== "") {
      const serum = measurement(psa);
      if (!Number.isFinite(serum) || serum < 0)
        return {
          Error:
            "Enter a nonnegative serum PSA as a decimal in ng/mL or leave it blank. Use a period for decimals.",
        };
      const value = serum / volume;
      if (!Number.isFinite(value) || (serum > 0 && value === 0))
        return {
          Error:
            "Review PSA and dimensions. PSA density is outside the calculation range.",
        };
      const [psaDigits, psaPlaces] = decimalParts(psa);
      density = formatRatio(
        psaDigits * scale,
        volumeDigits * 10n ** BigInt(psaPlaces),
        3,
      );
    }
    return {
      "Prostate Volume (mL)": formatRatio(volumeDigits, scale, 1),
      "PSA Density (ng/mL/cc)": density,
      "Measurement context":
        "Ellipsoid estimate. PSA density uses unrounded volume. Interpret with imaging findings and individual risk factors.",
    };
  },
  refs: [
    {
      t: "ACR. PI-RADS v2.1 revisions. Slide 6, prostate volume measurement on MRI.",
      u: "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/PI-RADS/PIRADS-Revisions.pdf#page=6",
    },
    {
      t: "Clinical value of prostate segmentation and volume determination on MRI in benign prostatic hyperplasia. Ellipsoid model on ultrasound and MRI.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4463345/",
    },
    {
      t: "European Association of Urology. Prostate Cancer Guidelines. Diagnostic Evaluation, section 5.2.3, PSA density.",
      u: "https://uroweb.org/guidelines/prostate-cancer/chapter/diagnostic-evaluation",
    },
  ],
};
