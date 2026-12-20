# Hip Dysplasia Indices Calculator

## Purpose

This calculator records radiographic measurements used in pediatric hip assessment. It calculates the Reimers migration percentage for each measured hip, records acetabular and neck-shaft angles, and provides age- and sex-specific acetabular index reference values when the measurement method matches the reference cohort.

The outputs are descriptive measurements. They do not diagnose developmental dysplasia of the hip, grade displacement, or select treatment.

## Migration percentage

Use a supine AP pelvis radiograph with standardized positioning. Keep the pelvis level, pelvic obliquity neutral, lordosis flattened, and femurs in neutral adduction and abduction. Correct anterior and posterior pelvic tilt and confirm that the triradiate cartilages are visible for the usual Hilgenreiner line. After the triradiate cartilages close, AACPDM describes a line through the most inferior points of the acetabular teardrops as the most useful horizontal reference.

Draw Hilgenreiner's line and draw Perkin's line perpendicular to it at the lateral acetabular edge. Draw lines parallel to Perkin's line along the medial and lateral sides of the ossified femoral head.

The calculator labels the uncovered lateral width `a` and the remaining width to the medial edge of the ossified head `b`. The full ossified width is `a + b`. In AACPDM notation, `a` corresponds to the uncovered width A and `a + b` corresponds to the full ossified width B.

```text
Migration percentage = 100 × a / (a + b)
```

The widths are measured across the ossified head. They are not distances from the femoral head center. Use the same units for both widths. Enter both widths for a measured side and enter zero when a measured width is zero. The calculator rejects a partial pair, negative value, or zero total width. It reports the percentage to one decimal place.

The AACPDM migration percentage is intended for hip surveillance in children with cerebral palsy or suspected cerebral palsy. A migration percentage threshold from that surveillance pathway does not establish a developmental dysplasia diagnosis in another setting. Do not calculate migration when ossification or radiographic positioning prevents a reliable measurement.

### Gothic arch

A Gothic arch at the lateral acetabular margin can cause migration to be underestimated. Use the midpoint of the arch when placing Perkin's line, as described by AACPDM.

## Acetabular index

The calculator records the measured acetabular index for the right or left hip without assigning a fixed diagnostic threshold. Measure the angle between Hilgenreiner's line and the acetabular roof using the selected lateral landmark. Select the lateral landmark used for the measurement before requesting a reference comparison.

Novais et al. and Tönnis placed the horizontal Hilgenreiner line at the lower lateral edge of the ilium on the triradiate cartilage. Novais et al. used the lateral margin of the weight-bearing sourcil. Tönnis used the lateral bony margin. Garcia et al. reproduce these methods and their reference values in Table 3. Use the same landmark and technique on serial radiographs when assessing change.

The calculator displays a Novais reference comparison only when all of the following are present

- Age at imaging in months between 1.8 and 167.64 inclusive
- Reference sex
- Weight-bearing sourcil selected as the lateral landmark

The comparison uses the completed-month band that contains the entered age and reports the cohort mean plus or minus the standard deviation. The values are reference data, not normal limits or diagnostic cutoffs. An age outside the Novais study range receives no extrapolated comparison. Selecting the bony margin points to the Tönnis columns in Garcia Table 3 where available. Selecting an uncertain landmark produces no automated reference comparison.

### Novais reference values reproduced in Garcia Table 3

The [Novais study](https://pubmed.ncbi.nlm.nih.gov/27261963/#abstract) reports ages 0.15–13.97 years. The calculator limits comparison to 1.80–167.64 months inclusive, even though the first and last table rows span wider intervals.

In [Garcia Table 3](https://link.springer.com/article/10.1007/s12178-022-09761-8/tables/3), read the age in years and the first four mean ± SD columns under Novais, in the same order as below. Compare with the upper-left Table 1 on [page 9 of the Children’s Health Ireland audit](https://media.childrenshealthireland.ie/documents/Independent_External_Medical_Audit_for_Childrens_Health_Ireland.pdf#page=9). In that reproduction skip both hip-count columns. The bony-margin Tönnis columns in Garcia use a different technique. [Maddock et al., Methods and Figure 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC6442514/#F1) show the baseline through the inferior iliac margins at the triradiate cartilages and the two different endpoints on the measured side (AI-S at the lateral sourcil and AI-L at the lateral bony edge). Their Discussion identifies the applicable reference populations.

Multiply each endpoint in years by 12. Thus 0–0.5, 0.5–1 and 1–2 years give the first three rows, then yearly intervals continue through 13–14. Neither source table specifies which row owns an exact shared endpoint. Radulator uses the later row at each boundary, including exactly 6 and 12 months.

| Age at imaging in months | Female right | Female left | Male right | Male left |
| --- | --- | --- | --- | --- |
| 0 to under 6 | 24.04 ± 3.7° | 25.64 ± 4.0° | 24.14 ± 1.8° | 23.43 ± 3.0° |
| 6 to under 12 | 24.60 ± 4.2° | 25.67 ± 3.9° | 23.41 ± 3.7° | 23.91 ± 4.0° |
| 12 to under 24 | 23.84 ± 3.4° | 25.46 ± 4.0° | 22.95 ± 3.9° | 23.00 ± 4.0° |
| 24 to under 36 | 21.48 ± 3.8° | 21.81 ± 3.6° | 19.82 ± 4.0° | 19.87 ± 4.1° |
| 36 to under 48 | 19.58 ± 4.0° | 19.42 ± 3.6° | 17.23 ± 4.0° | 18.09 ± 4.3° |
| 48 to under 60 | 19.07 ± 4.1° | 18.52 ± 3.8° | 16.92 ± 2.7° | 16.27 ± 3.4° |
| 60 to under 72 | 16.80 ± 5.1° | 17.86 ± 4.7° | 14.88 ± 3.5° | 15.08 ± 4.1° |
| 72 to under 84 | 16.64 ± 3.8° | 16.96 ± 4.6° | 15.30 ± 4.4° | 15.53 ± 4.0° |
| 84 to under 96 | 14.45 ± 3.0° | 15.94 ± 4.0° | 13.79 ± 2.8° | 14.24 ± 3.2° |
| 96 to under 108 | 15.00 ± 5.1° | 14.83 ± 4.1° | 13.00 ± 3.6° | 12.71 ± 4.2° |
| 108 to under 120 | 14.03 ± 3.9° | 13.97 ± 3.3° | 13.07 ± 4.0° | 12.74 ± 4.2° |
| 120 to under 132 | 14.29 ± 4.5° | 15.52 ± 4.1° | 12.14 ± 4.1° | 12.33 ± 3.7° |
| 132 to under 144 | 10.36 ± 3.2° | 10.56 ± 4.4° | 10.51 ± 3.3° | 11.77 ± 3.6° |
| 144 to under 156 | 11.36 ± 3.9° | 10.00 ± 3.6° | 12.16 ± 3.9° | 11.34 ± 3.2° |
| 156 to under 168 | 9.43 ± 4.1° | 9.32 ± 3.6° | 10.78 ± 2.0° | 10.47 ± 3.8° |

Novais et al. studied 2,304 hips from 1,152 patients with no documented DDH or other orthopedic hip pathology. Their reference curves describe age-related acetabular development and can support serial assessment when the measurement method is consistent.

## Neck-shaft angle

The calculator records the right or left centrum-collum-diaphysis angle in degrees when entered. It assigns no age-based range or interpretation to this value.

## Inputs and results

Migration is optional for each side, but both widths are required for any side that is entered. Age at imaging is optional for migration. Reference sex, lateral landmark, and age at imaging are needed for a Novais comparison. Acetabular and neck-shaft angles are optional recorded measurements.

Review the radiograph, positioning, landmark choice, clinical examination, and prior studies together. Measurement variation and inconsistent technique can affect serial comparisons.

## References

- Reimers J. The stability of the hip in children. A radiological study of the results of muscle surgery in cerebral palsy. *Acta Orthopaedica Scandinavica Supplementum*. 1980;184:1–100. [PubMed](https://pubmed.ncbi.nlm.nih.gov/6930145/)
- American Academy for Cerebral Palsy and Developmental Medicine. [Hip Surveillance in Cerebral Palsy](https://www.aacpdm.org/publications/care-pathways/hip-surveillance-in-cerebral-palsy), radiography and reporting sections
- Novais EN, Pan Z, Autruong PT, Meyers ML, Chang FM. Normal percentile reference curves and correlation of acetabular index and acetabular depth ratio in children. *Journal of Pediatric Orthopaedics*. 2018;38:163–169. [PubMed](https://pubmed.ncbi.nlm.nih.gov/27261963/)
- Garcia S, Demetri L, Starcevich A, Gatto A, Swarup I. Developmental dysplasia of the hip. Controversies in management. *Current Reviews in Musculoskeletal Medicine*. 2022;15:272–282. [Table 3](https://link.springer.com/article/10.1007/s12178-022-09761-8/tables/3). [Measurement methods on printed p. 275](https://escholarship.org/content/qt24d8195p/qt24d8195p_noSplash_161e564d47ba59c33ead3972fe3b89c2.pdf#page=4)
- Maddock CL, et al. Reliability of the sourcil method of acetabular index measurement in developmental dysplasia of the hip. *Journal of Children’s Orthopaedics*. 2019. [Figure 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC6442514/#F1) and [Discussion](https://pmc.ncbi.nlm.nih.gov/articles/PMC6442514/#Sec4).
- Children’s Health Ireland. Independent External Medical Audit, sections 2.7.1–2.7.4. [Table 1, p. 9](https://media.childrenshealthireland.ie/documents/Independent_External_Medical_Audit_for_Childrens_Health_Ireland.pdf#page=9).

### Checking the transcription

The compute test checks the rows above against a SHA-256 digest derived from the publisher’s Table 3, then checks both sides and sexes at the first, interior and last tested ages of each row. To reproduce the digest, use each row’s two month endpoints as integers followed by the four values in table order, formatted as `24.04 ± 3.7°` (two decimals for the mean and one for the SD). Serialize the 15 arrays as one compact UTF-8 JSON array without a trailing newline. This offline test catches changes to the transcription or its use. It cannot detect a publisher update.
