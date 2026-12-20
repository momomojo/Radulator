// MESA CAC Score Reference Values, observed-score output, 2026-12-19.
// https://tools.mesa-nhlbi.org/Calcium/input.aspx
// Synthetic inputs, keyed by race/ethnicity:sex:age:observed Agatston score.
// These are the displayed estimates, not reconstructed or interpolated ranks.
// Only these exact ties can be resolved offline. See docs/calculators/cardiac/cac-mesa.md.
export const MESA_OBSERVED_PERCENTILES = Object.freeze({
  "black:female:58:1": 75,
  "black:female:59:2": 74,
  "black:male:49:1": 74,
  "black:male:50:2": 74,
  "chinese:female:54:1": 75,
  "chinese:female:55:2": 74,
  "chinese:male:45:3": 75,
  "hispanic:female:59:1": 75,
  "hispanic:female:60:2": 74,
  "hispanic:male:46:1": 75,
  "hispanic:male:47:2": 74,
  "white:female:55:1": 74,
  "white:male:46:3": 75,
  "white:male:55:68": 75,
});
