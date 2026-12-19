// AAPM Report 96, Table 3, printed p.13. Columns follow the source order.
// Each coefficient is in mSv/(mGy·cm). The caption specifies phantom sizes.
export const ages = [
  { value: "newborn", converterValue: "0yr", label: "Newborn" },
  { value: "child_1", converterValue: "1yr", label: "1-year-old" },
  { value: "child_5", converterValue: "5yr", label: "5-year-old" },
  { value: "child_10", converterValue: "10yr", label: "10-year-old" },
  { value: "adult", converterValue: "adult", label: "Adult" },
];
// prettier-ignore
export const regions = [
  { value:"head_neck", label:"Head and neck", adultPhantom:"16", k:[0.013,0.0085,0.0057,0.0042,0.0031] },
  { value:"head", label:"Head", adultPhantom:"16", k:[0.011,0.0067,0.0040,0.0032,0.0021] },
  { value:"neck", label:"Neck", adultPhantom:"16", k:[0.017,0.012,0.011,0.0079,0.0059] },
  { value:"chest", label:"Chest", adultPhantom:"32", k:[0.039,0.026,0.018,0.013,0.014] },
  { value:"abdomen_pelvis", label:"Abdomen and pelvis", adultPhantom:"32", k:[0.049,0.030,0.020,0.015,0.015] },
  { value:"trunk", label:"Trunk", adultPhantom:"32", k:[0.044,0.028,0.019,0.014,0.015] },
];

// Both forms have their own field values. Keep the physical reference in one place.
export function ctFactors(region, ageIndex) {
  return {
    factor: region.k[ageIndex],
    requiredPhantom: ages[ageIndex].value === "adult" ? region.adultPhantom : "16",
  };
}
