export const isClassicUS = vals => vals.modality === "us" && vals.us_finding === "classic_benign";

export const menopauseFallbackAt50 = "At exactly age 50, menopausal status remains unconfirmed. This calculator follows the ACR O-RADS US v2022 assessment table and Governing Concept 4, which use age greater than 50. The 2023 Radiology committee update uses age 50 or older. Confirm clinical menopausal status.";

export function positiveNumber(raw) {
  if (typeof raw !== "number" && (typeof raw !== "string" || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()))) return NaN;
  const number = Number(raw);
  return number > 0 && Number.isFinite(number) ? number : NaN;
}
