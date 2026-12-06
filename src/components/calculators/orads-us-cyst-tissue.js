// ACR O-RADS US v2022 assessment table, page 1, and US lexicon, page 2.
const tissueDefinition = "a mural or septal finding measuring ≥3 mm in height into the cyst lumen, including focal thickening or a calcific protrusion, excluding clot and typical dermoid contents";

export const confirmedCystTissue = [
  { value: "papillae_1_3_confirmed", unilocularGrade: 4, label: `1–3 true papillary projections (${tissueDefinition}, surrounded by fluid on three sides)` },
  { value: "papillae_4_plus_confirmed", unilocularGrade: 5, label: `4 or more true papillary projections (${tissueDefinition}, surrounded by fluid on three sides)` },
  { value: "papillae_threshold_equivocal", unilocularGrade: 5, label: `True papillary projections are present. After assessing the count, fewer than 4 versus 4 or more remains equivocal (e.g., 3 definite and a possible fourth). A true papilla is ${tissueDefinition}, surrounded by fluid on three sides.` },
  { value: "nonpapillary_confirmed", unilocularGrade: 4, label: `No papillary projections, but a solid component is present (${tissueDefinition})` },
  { value: "tissue_confirmed", unilocularGrade: null, label: `A solid component is present and papillary count was not assessed (${tissueDefinition})` },
];

const currentTissue = new Map(confirmedCystTissue.map(option => [option.value, option]));
// Saved options used a less specific tissue definition. Their count informs conditional care.
const historicalUnilocularGrades = new Map([["papillary_1_3", 4], ["papillary_4_plus", 5], ["solid", null]]);
const septatedGradesByColor = new Map([["lesion_1", 4], ["lesion_2", 4], ["lesion_3", 5], ["lesion_4", 5]]);

export const hasConfirmedTissue = values => currentTissue.has(values.us_solid_component);
export const hasIntralesionalColor = values => septatedGradesByColor.has(values.us_color_score);

export function cystTissueRisk(values, peritoneum) {
  const unilocular = values.us_finding === "unilocular";
  if (!unilocular && values.us_finding !== "multilocular") return null;

  const component = values.us_solid_component;
  const current = currentTissue.get(component);
  if (!current && !historicalUnilocularGrades.has(component)) return null;

  const papillaryGrade = current ? current.unilocularGrade : historicalUnilocularGrades.get(component);
  const morphology = unilocular ? papillaryGrade : septatedGradesByColor.get(values.us_color_score) ?? null;
  // A saved outer contour describes a primarily solid lesion. Cyst wall calcifications can shadow.
  const competingSolid = Boolean(values.us_solid_contour);
  const established = Boolean(current) && !competingSolid;

  let grade = null;
  if (established) {
    if (morphology === 5 || peritoneum.qualifyingFindings) grade = 5;
    else if (peritoneum.clearForCurrentLesion) grade = morphology;
  }
  const equivocalCount = unilocular && component === "papillae_threshold_equivocal";
  return { unilocular, morphology, equivocalCount, competingSolid, established, grade };
}
