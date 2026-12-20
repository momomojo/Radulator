// Concentrations are entered as decimal strings. Subtract at a common scale
// so 1024.13 - 924.13 cannot round above the strict 100 pg/mL cutoff.
function measurement(value) {
  const text = String(value).trim();
  if (text.length > 128) return null;
  if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const [coefficient, exponent = "0"] = text.toLowerCase().split("e");
  if (!Number.isFinite(Number(text)) || Math.abs(Number(exponent)) > 1000)
    return null;
  const [whole, fraction = ""] = coefficient.split(".");
  return {
    digits: BigInt(whole + fraction),
    places: fraction.length - Number(exponent),
  };
}

function align(values) {
  const entries = values.map(measurement);
  if (entries.some((item) => !item)) return null;
  const places = Math.max(2, ...entries.map((item) => item.places));
  const scaled = entries.map(
    (item) => item.digits * 10n ** BigInt(places - item.places),
  );
  return { places, scaled };
}

export function epinephrineDelta(vein, ivc) {
  const pair = align([vein, ivc]);
  if (!pair) return null;
  const { places, scaled } = pair;
  const difference = scaled[0] - scaled[1];

  // Display the same value used to select the draw, including sub-centesimal data.
  const magnitude = (difference < 0n ? -difference : difference)
    .toString()
    .padStart(places + 1, "0");
  const fraction = magnitude.slice(-places).replace(/0+$/, "").padEnd(2, "0");
  return {
    text:
      (difference < 0n ? "-" : "") +
      magnitude.slice(0, -places) +
      "." +
      fraction,
    included: difference > 100n * 10n ** BigInt(places),
  };
}

// Retain the supported finite range for ratios and their reciprocals.
function ratio(n, d) {
  const limit = BigInt(Number.MAX_VALUE);
  return n > d * limit || d > n * limit ? null : { n, d };
}

// Carry ratios as fractions. The common measurement scale cancels, so
// neither averaging draws nor dividing by the IVC rounds a decision input.
export function cortisolRatio(draws, ivc) {
  const aligned = align([ivc, ...draws]);
  if (!draws.length || !aligned || aligned.scaled.some((v) => v <= 0n))
    return null;
  const [reference, ...samples] = aligned.scaled;
  return ratio(
    samples.reduce((sum, value) => sum + value, 0n),
    reference * BigInt(samples.length),
  );
}

// JVIR 2021 abstract 191. Higher AV/IVC >6.5, opposite ≤3.3 and CLR ≥2.3.
export function compareCortisol(left, right) {
  const l = left.n * right.d;
  const r = right.n * left.d;
  const [high, low] = l >= r ? [left, right] : [right, left];
  const clr = l >= r ? ratio(l, r) : ratio(r, l);
  if (!clr) return null;
  return {
    clr,
    side: l === r ? "No higher side" : l > r ? "LEFT" : "RIGHT",
    met:
      10n * high.n > 65n * high.d &&
      10n * low.n <= 33n * low.d &&
      10n * clr.n >= 23n * clr.d,
  };
}

export function ratioText(value) {
  if (value === null) return "N/A";
  const { n, d } = value;
  const scaled = n * 1000n;
  const rounded = (scaled + d / 2n) / d;
  if (rounded === 0n) return "<0.001";
  const text = (rounded / 1000n) + "." + String(rounded % 1000n).padStart(3, "0");
  // Make the direction explicit when rounding would imply exact equality.
  if ([1000n, 2300n, 3300n, 6500n].includes(rounded) && scaled !== rounded * d)
    return (scaled > rounded * d ? ">" : "<") + text;
  return text;
}
