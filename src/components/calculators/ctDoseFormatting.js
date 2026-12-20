// Use the entered decimal digits so re-entering a displayed DLP never
// changes which side of an effective-dose rounding tie it falls on.
function exactProduct(values) {
  let product = 1n;
  let exponent = 0;
  for (const value of values) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const text = String(value).trim();
    if (!text || text.length > 1024) return null;
    const number = Number(text);
    if (!Number.isFinite(number) || number <= 0) return null;
    const parts = /^\+?(\d*)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
    if (!parts) return null;
    const [, whole, fraction = "", power = "0"] = parts;
    product *= BigInt(whole + fraction);
    exponent += Number(power) - fraction.length;
  }
  return { digits: product.toString(), exponent };
}

// A single source measurement or the DLP from CTDIvol × scan length.
// Keep one decimal place for an integral DLP below 1,000,000 as before.
export function formatExactDecimal(values) {
  if (!Array.isArray(values) || ![1, 2].includes(values.length)) return null;
  const product = exactProduct(values);
  if (!product) return null;

  const point = product.digits.length + product.exponent;
  const digits = product.digits.replace(/0+$/, "");
  if (point <= 0) return `0.${"0".repeat(-point)}${digits}`;
  if (point < digits.length) return `${digits.slice(0, point)}.${digits.slice(point)}`;
  const integer = digits.padEnd(point, "0");
  return values.length === 2 && point <= 6 ? integer + ".0" : integer;
}

// AAPM 96 §3.8. Keep two significant digits, rounding positive ties up.
// Multiply the original decimal coefficients before rounding. For example,
// 110 × 0.015 is exactly 1.65, just above the corresponding binary product.
export function formatDecimalProduct(values) {
  if (!Array.isArray(values) || ![2, 3].includes(values.length)) return null;

  const product = exactProduct(values);
  if (!product) return null;

  // Only the first three digits enter the final half-up decision.
  const digits = product.digits;
  let order = digits.length - 1 + product.exponent;
  const prefix = digits.padEnd(3, "0");
  let rounded = Number(prefix.slice(0, 2)) + (prefix[2] >= "5" ? 1 : 0);
  if (rounded === 100) {
    rounded = 10;
    order += 1;
  }

  // Match the existing two-digit display, including trailing zeroes.
  const [first, second] = String(rounded);
  if (order >= 2 || order < -6) {
    return `${first}.${second}e${order > 0 ? "+" : ""}${order}`;
  }
  if (order === 1) return String(rounded);
  if (order === 0) return `${first}.${second}`;
  return `0.${"0".repeat(-order - 1)}${rounded}`;
}
