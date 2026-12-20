// Single paired sample per site, already converted to common standard units.
// No site selection, aggregation, diagnostic threshold or treatment decision.
const unavailable = reason => ({ value: null, reason });
const available = value => ({ value, reason: null });

function concentration(value, label) {
  if (value === undefined || value === null || value === "") {
    return unavailable(`${label} is missing.`);
  }
  if (value?.rangeError) return unavailable(`${label} is outside the supported numerical range after unit conversion.`);
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return unavailable(`${label} must be a positive finite concentration; zero or below-assay-limit values require separate handling.`);
  }
  return available(value);
}

function divide(numerator, denominator) {
  if (numerator.reason) return unavailable(numerator.reason);
  if (denominator.reason) return unavailable(denominator.reason);
  const value = numerator.value / denominator.value;
  if (!Number.isFinite(value) || value <= 0) {
    return unavailable("Ratio is outside the supported numerical range.");
  }
  // Equivalent unit conversions can put an exact integer a few binary
  // rounding steps either side of a threshold. Never compare display strings.
  const nearest = Math.round(value);
  return available(nearest > 0 && Math.abs(value - nearest) <= 4 * Number.EPSILON * value
    ? nearest : value);
}

export function calculateAldosteroneIndices({ peripheral = {}, left = {}, right = {} } = {}) {
  const read = (sample, label) => ({
    a: concentration(sample.aldosterone, `${label} aldosterone`),
    c: concentration(sample.cortisol, `${label} cortisol`),
  });
  const p = read(peripheral, "Peripheral");
  const l = read(left, "Left adrenal");
  const r = read(right, "Right adrenal");
  const leftAC = divide(l.a, l.c);
  const rightAC = divide(r.a, r.c);
  const peripheralAC = divide(p.a, p.c);
  const missingSide = leftAC.reason || rightAC.reason;
  const higher = missingSide ? unavailable(missingSide) : available(Math.max(leftAC.value, rightAC.value));
  const lower = missingSide ? unavailable(missingSide) : available(Math.min(leftAC.value, rightAC.value));
  const li = divide(higher, lower);
  return {
    leftSI: divide(l.c, p.c),
    rightSI: divide(r.c, p.c),
    leftAC,
    rightAC,
    peripheralAC,
    li,
    cr: divide(lower, peripheralAC),
    avIvc: divide(higher, peripheralAC),
    numericHigherSide: missingSide || li.reason || li.value === 1
      ? null : leftAC.value > rightAC.value ? "Left" : "Right",
  };
}
