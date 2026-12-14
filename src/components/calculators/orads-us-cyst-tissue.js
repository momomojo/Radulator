// ACR O-RADS US v2022 assessment table, page 1, and US lexicon, page 2.
const tissueDefinition = "a mural or septal finding measuring ≥3 mm in height into the cyst lumen, including focal thickening or a calcific protrusion, excluding clot and typical dermoid contents";

export const confirmedCystTissue = [
  { value: "papillae_1_3_confirmed", label: `1–3 true papillary projections (${tissueDefinition}, surrounded by fluid on three sides)` },
  { value: "papillae_4_plus_confirmed", label: `4 or more true papillary projections (${tissueDefinition}, surrounded by fluid on three sides)` },
  { value: "papillae_threshold_equivocal", label: `True papillary projections are present. After assessing the count, fewer than 4 versus 4 or more remains equivocal (e.g., 3 definite and a possible fourth). A true papilla is ${tissueDefinition}, surrounded by fluid on three sides.` },
  { value: "nonpapillary_confirmed", label: `No papillary projections, but a solid component is present (${tissueDefinition})` },
  { value: "tissue_confirmed", label: `A solid component is present and papillary count was not assessed (${tissueDefinition})` },
];

const historicalTissue = new Set(["papillary_1_3", "papillary_4_plus", "solid"]);
export const hasConfirmedTissue = values => confirmedCystTissue.some(option => option.value === values.us_solid_component);
export const hasIntralesionalColor = values => /^lesion_[1-4]$/.test(values.us_color_score);

export function retainedCystTissue(values) {
  const { us_finding: finding, us_solid_component: component, us_color_score: color } = values;
  if (!["unilocular", "multilocular"].includes(finding)) return;
  const confirmed = hasConfirmedTissue(values);
  const historical = historicalTissue.has(component);
  if (!confirmed && !historical) return;
  const unilocular = finding === "unilocular";
  const localizedColor = !unilocular && hasIntralesionalColor(values);
  const evidence = unilocular
    ? "true solid tissue in a unilocular cyst"
    : "true solid tissue in a bi- or multilocular cyst";
  const missingDiscriminator = (unilocular ? ["tissue_confirmed", "solid"].includes(component) : !localizedColor)
    ? (unilocular ? "papillary_count" : "intralesional_color") : null;
  let highRiskFinding;
  if (unilocular) {
    if (component === "papillae_threshold_equivocal") highRiskFinding = "true papillary projections in a unilocular cyst with an assessed count equivocal across four (ACR Governing Concept 8)";
    if (["papillae_4_plus_confirmed", "papillary_4_plus"].includes(component)) highRiskFinding = "four or more true papillary projections in a unilocular cyst";
  } else if (["lesion_3", "lesion_4", "3", "4"].includes(String(color))) {
    highRiskFinding = "true solid tissue in a bi- or multilocular cyst with intralesional CS 3–4";
  }
  return { evidence, confirmed, historical, unilocular, localizedColor, missingDiscriminator, highRiskFinding,
    confirmedHighRisk: confirmed && !values.us_solid_contour && !missingDiscriminator && highRiskFinding };
}
