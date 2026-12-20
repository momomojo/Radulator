# Spleen size at ultrasound

The calculator estimates the 95th percentile of adult spleen length and volume
for the selected study reference group and height. The report shows both upper
limits of normal (ULNs), the group and the entered height. It does not collect
a measured spleen size. A value above a reference limit alone cannot establish
splenomegaly, its severity or its cause.

## Inputs and equations

Enter height in centimeters. Both endpoints are included. If the reference
group is missing or the height is incomplete, invalid or out of range, the
calculator asks for a correction and withholds both estimates. It never
extrapolates beyond the group's study range.

The height ranges follow Chow et al. (2016). Both equations for each group
come from the December 2026 [SplenoCalc upper-limit calculator](https://splenocalc.de/upper-limit).

| Study group | Height h (cm) | Length ULN (cm) | Volume ULN (cm³) |
| --- | --- | --- | --- |
| Female | 155–179 | `0.0282 × h + 7.5526` | `7.0996 × h − 939.5` |
| Male | 165–199 | `0.0544 × h + 3.6693` | `4.3803 × h − 457.15` |

Round only the final estimates. For a height of 170 cm in the female reference
group, the equations give 12.3466 cm and 267.432 cm³. The report displays
12.3 cm and 267 cm³.

## Evidence and limits

[Chow et al., Radiology 2016](https://pubmed.ncbi.nlm.nih.gov/26509293/)
describe 1,230 healthy stem-cell donors in the abstract. The title refers to
1,200 individuals. They report sex-specific height ranges and regression through the
95th percentile. See the [publisher record](https://doi.org/10.1148/radiol.2015150887).
These ultrasound references may not generalize to children, other populations
or other imaging modalities. Weight was associated with spleen size in the
study and is not an input here.

### Equation record

The [app sponsor, FFBT](https://fbt-frankfurt.de/de/projects/splenocalc),
identifies study coauthor Prof. Bönig as an app co-developer.
[SplenoCalc’s literature page](https://splenocalc.de/info/literature) links
PMID 26509293. Both FFBT and the [version history](https://apps.apple.com/us/app/splenocalc/id1005559584)
report later formula updates without specifying which percentiles changed.
The 2016 abstract omits coefficients. Whether the original article used these
exact equations remains unconfirmed.

To reproduce the check, read the unformatted [SplenoCalc script](https://splenocalc.de/_expo/static/js/web/entry-9287ea65816389070adf727baf3336f3.js)
retrieved 20 December 2026 UTC. Its SHA-256 was
`101d77a9185221f9588868341f852516dc574d53f53d06470b01506879cc23ca`.
On line 2068, both `case 95` branches of `calculatePercentileRange`
give the coefficients above. On line 2078, `calculateSpleenMaxValues` gives
the same values for `maximumLength` (cm) and `maximumVolume` (cm³).
Each function uses the male group first and the female group second.
The app's help text extends the upper heights by 1 cm. Radulator follows
the study's narrower ranges.

Radulator rounds volume to whole cm³. SplenoCalc reports
tenths of a cm³. For example, a male reference height of 175 cm gives
309.4025 cm³, displayed as 309 cm³ here and 309.4 cm³ there.

## Regression cases

“Hold” means no estimate or export is available for the current inputs.

| Group and height in cm | Length ULN | Volume ULN |
| --- | --- | --- |
| Female 155 | 11.9 cm | 161 cm³ |
| Female 167.5 | 12.3 cm | 250 cm³ |
| Female 170 | 12.3 cm | 267 cm³ |
| Female 179 | 12.6 cm | 331 cm³ |
| Male 165 | 12.6 cm | 266 cm³ |
| Male 175 | 13.2 cm | 309 cm³ |
| Male 180 | 13.5 cm | 331 cm³ |
| Male 199 | 14.5 cm | 415 cm³ |
| Female 1.65 (unit-error input), 154.9, 179.1, or 180 | Hold | Hold |
| Male 164.9, 199.1, or 200 | Hold | Hold |
| Male 180 changed to female | Hold | Hold |

The [fixtures](../../../tests/fixtures/spleen-size-test-data.json) store the
source coefficients as integers scaled by 10,000. A separate integer
calculation checks both displayed values at every millimeter of height
from each lower to upper endpoint, 582 group-height pairs in all.
The cases above cover
[calculation](../../../tests/spleen-size-compute.test.mjs) and
[browser behavior](../../../tests/e2e/calculators/radiology/spleen-size.spec.js).
