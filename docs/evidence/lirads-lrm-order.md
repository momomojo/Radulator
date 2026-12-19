# LI-RADS v2018: LR-M order and hidden-field guards

This note records the source evidence for the LI-RADS v2018 CT/MRI calculator
fix in `src/components/calculators/LIRADS.jsx`. It covers the LR-M step order,
the LR-5 exception for nontargetoid LR-M features, the "LR-M Features Present"
dead end and the reworded checkbox subLabels. It also covers follow-up fixes
from the same source: the v2018 threshold-growth definition, the one-category
downgrade of LR-3 to LR-2, the ACR reference link, size measurement guidance,
study eligibility versus degraded-study LR-NC handling, and the distinctive
solid-nodule result basis.

## What was wrong

- **Wrong order.** Any ticked LR-M feature, targetoid or nontargetoid, returned
  LR-M before the diagnostic table was consulted.
  - Example: a 25 mm observation with nonrim APHE, washout and necrosis was
    reported as LR-M instead of LR-5.
  - The two categories lead to different management (Core printed p. 14): LR-5
    is multidisciplinary discussion for consensus management, LR-M is
    multidisciplinary discussion for a tailored workup, which often includes
    biopsy.
- **Hidden major features.** Ticking "LR-M Features Present" hid every
  major-feature input, even when only nontargetoid features were selected.
  - Those are exactly the inputs needed to check LR-5 criteria.
- **Dead end.** If the box was ticked with no feature selected, the major
  features stayed hidden, but compute still reached the diagnostic table.
  - It then asked for inputs the user could not see.
  - Or it categorized from hidden values entered earlier.
  - The app passes every stored value to `compute`, including values of hidden
    fields.
- **Threshold growth used the v2017 wording.** The subLabel and result note
  counted a new observation of 10 mm or more as threshold growth. In v2018 a new
  observation of 10 mm or more in 24 months or less is subthreshold growth, an
  ancillary feature.
  - Following the subLabel could make a new 10-19 mm nonrim-APHE observation
    LR-5 instead of LR-4 at most.
- **LR-3 downgrade missing.** A feature favoring benignity left LR-3 unchanged
  ("no further downgrade possible") instead of moving it down one category to
  LR-2.
- **Dead reference link.** The ACR reference returned HTTP 404 after ACR moved
  its site.
- **Current-candidate clarifications.** Study type, size measurement,
  threshold-growth uncertainty, and the portable distinctive-nodule basis were
  not explicit enough for the verified ACR rules.

## Source

| Item | Value |
| --- | --- |
| Document | ACR CT/MRI LI-RADS v2018 Core (© 2018 American College of Radiology) |
| Found via | "CT/MRI v2018 Core" link on https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/LI-RADS |
| URL (final, no redirect) | https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/LI-RADS/LI-RADS-CT-MRI-2018-Core.pdf |
| Media type | `application/pdf` |
| Bytes | 1,840,136 |
| SHA-256 | `89fddfbd66641f37055fc16082f338bc4fec880f3d3e0042a7a9b6b69f4acfb4` |
| Pages | 61 (PDF page N is printed page N - 3) |
| Parser | `pdfjs-dist` 4.10.38, legacy build; the audit fails on any other version |
| Retrieved | 2026-09-28 UTC, plain HTTPS GET, no bot check or login; rechecked 2026-10-02 (HTTP 200, same type and length) |
| Not the source | The older `www.acr.org/-/media/ACR/Files/RADS/LI-RADS/...` PDF path now redirects to an HTML app |

Each exact-head run of `scripts/audit-lirads-lrm-source.test.mjs` ends with one
line naming what it measured on the response it parsed: final URL, HTTP status,
media type, byte length, SHA-256 and parser version. That line is the runner's
`pass_line` in the `SOURCE-AUDIT RESULT` record of the `Clinical Source Audits
(exact head)` job.

**Corroboration (retrieved, not pinned in CI).** The same ACR page links the
LI-RADS v2018 CT/MRI Manual, Chapter 8 "Diagnostic Categories":

- File: `Chapter-8-Diagnostic-Categories.pdf` on the same host.
- Size and digest: 24,234,380 bytes, SHA-256
  `7620daa70405cf306d739c21113388d269f502c44ae2bd86ad5bdc98b9423a66`.
- What it confirms:
  - The LR-5 page (printed p. 8-12) resolves uncertainty between LR-5 and LR-M
    in favor of LR-M.
  - The LR-M page (printed p. 8-14) resolves LR-M against LR-3 in favor of
    LR-3, and against LR-4, LR-5 or LR-TIV in favor of LR-M.
  - It also restates the same targetoid and nontargetoid criteria.
  - The LR-2 page (printed p. 8-9) lists an LR-3 moved down by ancillary
    features favoring benignity as one pathway to LR-2.
- It is not pinned in CI because of its size.

### Applying the comparison rules

The 10 mm within 24 months example in the v2018 Core describes a change
from the old criteria. It is not a minimum size for a new mass.
[CT/MRI Manual chapter 16](https://files.acr.org/media/LI-RADS%20Chapter%2016%20Imaging%20features.pdf#page=263),
printed pages 16-172 to 16-174, 16-259 and 16-261, includes any unequivocally
new mass on appropriate comparison. An unequivocal increase below 50% over
six months or less, or unequivocal growth over a longer interval, also
qualifies as subthreshold. Do not count both kinds of growth from one interval.
[ACR FAQ 092](https://radssupport.acr.org/support/solutions/articles/11000079469-imaging-features)
retains earlier qualifying threshold growth on subsequent examinations.
Vectors combining both features exercise distinct comparison intervals.
Subthreshold growth, stability and reduction require a suitable prior exam.

The network audit pins the Core alone. Chapter 16 and the FAQ are
supplementary primary references reviewed separately. Direct and browser
tests cover missing comparisons, historical growth and threshold boundaries.

### Eligibility, size, uncertainty and portable results

The Core Getting Started and FAQ sections (printed pp. 6–8 and 37/53; the
[ACR application FAQ-007/-008](https://radssupport.acr.org/support/solutions/articles/11000079463-application))
require multiphase CT or MRI for formal LI-RADS categorization and direct
single-phase studies toward a best diagnosis or multiphase follow-up. The
radio labels distinguish eligible multiphase, degraded/omitted multiphase →
LR-NC, and single-phase/noncontrast → not eligible; the latter returns only an
Error while degraded-study LR-NC and pathology reminders remain unchanged.

Chapter 16 printed pp. 16-161–162 and 16-165 defines size as largest
outer-edge-to-outer-edge, including the capsule if present, where margins are
clearest/sharpest and without anatomic distortion, and says to avoid arterial phase when another
phase/sequence clearly shows the margins. The calculator makes the DWI and
equally-clear preference explicit too.

Chapter 16 printed pp. 16-173 and 16-180 says uncertain growth is not counted,
while uncertain threshold-versus-subthreshold growth is characterized as
subthreshold. The form keeps threshold growth absent unless explicit and
directs definite but subtype-uncertain growth to the optional subthreshold
ancillary feature, with no automatic upgrade or imputation.

The distinctive solid-nodule option requires a difference in imaging
appearance relative to background nodules (Core printed pp. 27 and 41,
FAQ-037–039). A 15 mm solid nodule meeting this definition without major
HCC, LR-M or ancillary features starts at LR-2. The same major features
on the generic indeterminate pathway give LR-3. The result records the
basis for the distinctive pathway even after an ancillary upgrade.

The calculated ancillary findings row and category adjustment use the same
accepted features. A duplicate capsule subtype or an unconfirmed second
growth comparison stays out of that row. The original inputs remain visible,
and the report keeps the major features and the reconciliation warnings.
A confirmed separate growth interval or a genuine nonenhancing capsule
remains reportable. These are the Chapter 16 rules described above and below.

### Capsule, hemorrhage and final-check safeguards

The ACR [CT/MRI Manual Chapter 16](https://files.acr.org/media/LI-RADS%20Chapter%2016%20Imaging%20features.pdf#page=190)
(printed pp. 16-184 to 16-187) defines enhancing and nonenhancing capsule as
mutually exclusive subtypes. If the border is visible on enhanced and
unenhanced images, it is characterized as an enhancing capsule; if the type of
enhancement is uncertain, it is characterized as nonenhancing. The calculator
now labels the major option as **enhancing capsule**, describes the ancillary
option as valid only when no enhancing rim is visible, preserves an explicit
uncertain major-feature answer, and reports a correction reminder if both
subtypes are selected. An enhancing capsule takes precedence in that case,
so the same rim cannot drive an ancillary upgrade. The regression vector is a 15 mm observation without
APHE, washout or threshold growth with the nonenhancing ancillary capsule,
which upgrades LR-3 to LR-4.

Chapter 16 printed p. 16-174 defines threshold growth as ≥50% in ≤6 months;
the threshold-growth and subthreshold-growth answers therefore must be based
on different comparisons. The calculator requires confirmation of distinct
comparisons before applying the ancillary upgrade when both are selected.
Changing either input clears that confirmation. A nontargetoid LR-M observation with necrosis,
threshold growth and subthreshold growth retains LR-M while the report calls
out that comparison check. This warning is added after the LR-M decision and
does not read ancillary answers hidden by targetoid or rim-APHE paths.

Chapter 16 printed pp. 16-328 to 16-332 defines blood products in mass as
intralesional hemorrhage absent biopsy, trauma or intervention. Its option and
report reminder now require spontaneous, non-procedural hemorrhage. Printed
pp. 16-340 to 16-343 likewise limit size reduction to unequivocal spontaneous
shrinkage, excluding artifact, technique or measurement differences, blood
resorption and treatment. The benign ancillary field carries that static
reminder, and a selected reduction adds the ACR Core Step 4 final-check prompt
to the report. Early LR-M/rim paths continue to ignore stale hidden answers.

## How the audit pins the source

`scripts/audit-lirads-lrm-source.mjs` (run by
`scripts/audit-lirads-lrm-source.test.mjs`, which Smoke runs on every PR) does
the following:

- **Retrieval.** It fetches the PDF and checks the final URL (host, path,
  query), the media type, the `%PDF-` header, the byte length and the raw-byte
  SHA-256.
  - These pins are checked on the completed HTTP 200 before anything is parsed.
    A 200 that misses any pin fails at once and is never retried.
  - Network errors, HTTP 408/425/429 and 5xx are retried with exponential
    backoff, honoring `Retry-After` (capped at 60 s).
  - Any other status fails at once. A bot check is never bypassed.
- **Statement pins.** Each source statement is pinned by the SHA-256 and length
  of its exact span.
  - The span runs between two markers of at most six words on the named page.
  - Text is normalized first: NFKC, quote and dash folding, lower case, with
    whitespace and hyphens removed.
- **Layout checks.** Some facts are only visible in the layout, so they are
  checked from the PDF's text coordinates:
  - the Step 1 branch order;
  - every diagnostic-table cell, including the split 10-19 mm cell;
  - that the no-TIV / not-LR-5 box sits inside the nontargetoid list, below the
    "OR" and the targetoid line;
  - that the hepatocellular-origin tiebreak label spans from the LR-4/LR-5 row
    down to LR-M;
  - the Step 2 bar: LR-1 to LR-5 read left to right, the only forbidden move
    (the "✘") is the upgrade from LR-4 into LR-5, and the downgrade label sits
    under the whole bar.
- **Runtime binding.** Every statement is bound to a runtime claim, which the
  audit exercises against the exported calculator:
  - 104 diagnostic-table vectors, each with no LR-M feature, each nontargetoid
    feature and each targetoid feature;
  - the Step 1 precedence ladder;
  - ancillary-feature ordering;
  - the subLabels, compact subthreshold-growth option and its distinct
    comparison instructions;
  - 104 subthreshold-growth vectors and 728 benign-downgrade vectors;
  - the reference link;
  - 1,130 hidden-field mutations across 20 scenarios, including an invalid
    decimal separator, separate growth comparisons, explicit
    uncertainty, no prior CT/MRI, observation context and the separate
    distinctive-nodule option. The Core's uncertainty rule on
    printed p. 8 applies only after a clinician assesses a feature. A blank
    field requests completion. The size and growth definitions on printed
    p. 20 require a measurable observation and a suitable CT/MRI comparison
    for growth. The calculator preserves unavailable comparison in the report.
- **Mutation checks.** The test also shows that each guard rejects a deliberate
  break: 23 runtime mutants. These include the old LR-M order, the old `showIf`,
  the v2017 threshold-growth wording, a new observation scored as threshold
  growth, a missing or a double benign downgrade, and the dead reference link.
  Source-span, raw-byte, URL/media-type, layout and retry mutants are rejected
  too.
  - Ten in-memory edits of the real extracted page text each break the pin of
    the statement they touch (for example 50% to 40%, 24 to 12 months, or a
    one-category downgrade to two). Nothing is written to disk.
  - Seven drifted-200 mutants each fail on the first fetch, even when a correct
    response would follow: same-length digest drift and byte-length drift
    (against synthetic and against the real pins), media-type drift and a
    cross-host redirect.

The repository stores only titles, identifiers, numeric criteria, text
coordinates, short markers, digests and the paraphrases below. It does not
store the ACR text.

## Evidence table

Printed pages refer to the Core unless noted.

| Changed behavior | Source and locator | What the source says (paraphrase) | Runtime binding |
| --- | --- | --- | --- |
| Step 1 order: LR-NC, then LR-TIV, LR-1, LR-2, LR-M, then the diagnostic table (LR-3/4/5) | Printed p. 8 (PDF p. 11), Step 1 flowchart. Statement `step1-diagnostic-algorithm`; layout check `step1_order` (branch rows at y 597.6 > 567.4 > 535.9 > 505.1 > 474.3 > 439.9) | An untreated, unproven observation in a high-risk patient is checked in turn for not categorizable, definite tumor in vein, definitely benign, probably benign, and probably or definitely malignant but not HCC-specific (for example targetoid). Only otherwise does the table assign LR-3 to LR-5. | `compute` keeps this order. Audit claim `step1-order` (precedence ladder); compute test "step 1 order". |
| A targetoid mass is LR-M whatever its major features. The major-feature inputs are hidden once a targetoid feature is ticked. | Printed p. 22 (PDF p. 25), "LR-M Criteria". Statement `lrm-criteria` spans 1 and 3 | LR-M covers a targetoid mass. Targetoid appearances are rim APHE, peripheral washout, delayed central enhancement, targetoid diffusion restriction, and targetoid transitional or hepatobiliary phase appearance. | `TARGETOID_LRM_FEATURES`; `showsMajorFeatures` hides the major features when `hasTargetoidLrmFeature`; the result carries `LR-M Basis: Targetoid mass`. Claim `targetoid-mass-is-lrm` (521 vectors). |
| A nontargetoid LR-M feature gives LR-M only when the observation does not meet LR-5 criteria; otherwise it stays LR-5. The major features stay visible so this can be checked. | Printed p. 22 (PDF p. 25): statement `lrm-criteria` span 2, plus layout check `lrm_condition_box` (condition box y 545.5/532.3 inside the nontargetoid list 512.5-565.3, below OR 616.9). Also printed p. 4 `whats-new-lr5-criteria-are-table`, printed p. 8 `step1-diagnostic-table`, and FAQ printed p. 39 `faq-infiltrative-not-lr5-is-lrm` | The nontargetoid branch needs one of: infiltrative appearance, marked diffusion restriction, necrosis/severe ischemia, or another feature suggesting non-HCC malignancy. It also needs no tumor in vein and not meeting LR-5 criteria; that condition box belongs to the nontargetoid branch only. The FAQ gives LR-M for an infiltrative mass that meets neither LR-TIV nor LR-5 criteria. | `compute` evaluates the table first. LR-M only if the table category is not LR-5, with `LR-M Basis` naming the table category. If it is LR-5, the result lists the features as "LR-M not assigned: LR-5 criteria met". Claim `nontargetoid-lrm-only-if-not-lr5` (128 LR-5 kept, 288 LR-M). |
| "LR-5 criteria" means the diagnostic table's LR-5 cells. The table itself is unchanged. | Printed p. 4 (What's New): statement `whats-new-lr5-criteria-are-table`. Printed p. 8: statement `step1-diagnostic-table`, layout check `diagnostic_table` | v2018 revised the LR-5 criteria to match AASLD, and the Diagnostic Table summarizes them. Cells: no APHE <20 mm LR-3/LR-3/LR-4; no APHE ≥20 mm LR-3/LR-4/LR-4; nonrim APHE <10 mm LR-3/LR-4/LR-4; 10-19 mm LR-3 / (capsule LR-4, washout or threshold growth LR-5) / LR-5; ≥20 mm LR-4/LR-5/LR-5 (for 0 / 1 / ≥2 additional features). | Unchanged table code. Claim `lr5-criteria-are-the-diagnostic-table` (104 vectors against the cells parsed from the PDF). |
| The LR-M decision comes before ancillary features. The LR-5 path still goes through Step 2. | Printed p. 8 (Step 1) and p. 9 (PDF p. 12), Step 2. Statement `step2-ancillary-features` | Ancillary features are optional and applied after Step 1. They upgrade one category but not above LR-4, or downgrade one category. With both kinds present, the category is not adjusted. They never upgrade to LR-5. | A nontargetoid LR-M result returns before the ancillary step. Nontargetoid + LR-5 + a feature favoring benignity gives LR-4 (base LR-5). Claim `lrm-decided-before-ancillary-features`. |
| New note on nontargetoid + LR-5 results: if unsure between LR-M and this category, choose LR-M | Printed p. 10 (PDF p. 13), Step 3. Statement `step3-tiebreaking`; layout check `tiebreak_label` (label y 369.6/356.4 between the LR-4/LR-5 row at 389.5 and LR-M at 339.6). Corroborated by Manual Ch. 8 printed pp. 8-12 and 8-14 | When torn between two categories, take the one with lower certainty. The figure marks the step from LR-4 or LR-5 down to LR-M as lower certainty of hepatocellular origin. | `Clinical Notes` begins with the tiebreak note. Claim `tiebreak-note-lrm-vs-lr5` (128 results). |
| subLabel `high_risk_population` | Printed p. 6 (PDF p. 9), Getting Started. Statement `getting-started-population` | Use LI-RADS for cirrhosis, chronic hepatitis B infection, or current or prior HCC. Do not use it under age 18, or when cirrhosis is due to congenital hepatic fibrosis or a vascular disorder. | Exact text checked by claim `sublabel-high-risk-population`. |
| `study_adequate` labels and noneligible path | Core printed pp. 6–8 and FAQ-007/-008; LR-NC FAQ printed p. 53 | Formal CT/MRI LI-RADS categorization requires a multiphase contrast CT/MRI study. Missing or degraded phases in an otherwise eligible multiphase study may yield LR-NC; single-phase or noncontrast CT/MRI is not a LI-RADS category case and should receive a best diagnosis/differential with multiphase follow-up suggested. | The radio labels distinguish adequate multiphase, degraded/omitted multiphase → LR-NC, and single-phase/noncontrast → not eligible. The noneligible compute path returns only a clear Error, even when stale complete or LR-NC values remain in form state. |
| subLabel `study_adequate` | Printed p. 7 (PDF p. 10), printed p. 8, and FAQ-007/-008 | LR-NC applies when missing or degraded images prevent categorization in an eligible multiphase examination; single-phase/noncontrast studies are outside this category pathway. | Claim `sublabel-study-adequate`; compute regressions preserve degraded multiphase LR-NC and reject noneligible studies without a category. |
| Size measurement instruction | Chapter 16 printed pp. 16-161–162 and 16-165 | Measure largest outer-edge to outer-edge, include the capsule if present, use sharp margins without anatomic distortion, and avoid arterial phase when margins are clearly visible on another phase or sequence. | The `observation_size` subLabel names capsule inclusion, sharp margins/no distortion, nonarterial/non-DWI preference and equally-clear-image handling; compute test checks each clause. |
| Uncertain threshold growth | Chapter 16 printed pp. 16-173 and 16-180 | If unsure whether growth occurred, do not categorize it as growth; if unsure of threshold versus subthreshold subtype, characterize it as subthreshold growth, with serial comparisons on the same phase/sequence when possible. | The threshold option/help text separates these cases. Uncertain threshold growth remains absent and cannot upgrade without explicit `subthreshold_growth` ancillary selection. |
| Distinctive solid-nodule basis | Core printed p. 41 and FAQ-037–039 | A solid nodule <20 mm without major HCC or LR-M features starts at LR-2; an ancillary malignancy feature may raise it to LR-3. | `Distinctive Nodule Basis` is included in the result for the LR-2 pathway, survives ancillary upgrade, and is a nonmetadata field in the existing copy format. |
| subLabel `tumor_in_vein` | Printed p. 21 (PDF p. 24), and printed p. 10. Statements `tumor-in-vein-definition`, `step3-tiebreaking` | Tumor in vein is unequivocal enhancing soft tissue in a vein, with or without a visible parenchymal mass. It is not limited to portal or hepatic veins. If uncertain, do not assign LR-TIV. | Claim `sublabel-tumor-in-vein`. |
| result `LR-TIV` Definition | Printed p. 21 (PDF p. 24). Statement `tumor-in-vein-definition` | The LR-TIV result states the same definition as the field: unequivocal enhancing soft tissue in a vein, with or without a visible parenchymal mass. It is not limited to portal or hepatic veins. | Claim `result-tumor-in-vein-definition`. |
| subLabel `has_lrm_features` | Printed p. 22 (PDF p. 25). Statement `lrm-criteria` | The LR-M criteria as above: targetoid mass, or a nontargetoid mass not meeting LR-5 criteria with one of the four nontargetoid features. | Claim `sublabel-has-lrm-features`. |
| Threshold growth follows v2018. The subLabel and result note no longer count a new ≥10 mm observation in ≤24 months, or ≥100% growth over >6 months, as threshold growth; both state the ≤24-month boundary, as the subthreshold-growth option does. The subthreshold-growth ancillary option names those cases. | Printed p. 4 (PDF p. 7) `whats-new-threshold-growth`; printed p. 20 (PDF p. 23) `threshold-growth-definition`; printed p. 24 (PDF p. 27) `ancillary-subthreshold-growth`; printed p. 9 `step2-ancillary-features` | v2018 narrowed threshold growth to growth of a mass by at least 50% within 6 months, judged against a prior CT or MRI. A new observation of 10 mm or more within 24 months, or growth of 100% or more across exams over 6 months apart, is now subthreshold growth. That is an ancillary feature favoring malignancy, which can raise the category by one step but never to LR-5. | Claim `threshold-growth-v2018`: exact field, note and option texts; 104 subthreshold vectors (LR-3 to LR-4, never LR-5); a new 10-19 mm nonrim-APHE observation stays LR-4. |
| A feature favoring benignity moves LR-3 down to LR-2: one category, never to LR-1. Unchanged: LR-5 to LR-4, LR-4 to LR-3, and no change when both kinds are present. | Printed p. 9 (PDF p. 12) `step2-ancillary-features`; layout check `step2_ladder` (bar LR-1..LR-5 at y 515.0; the only forbidden move at x 422.8, between LR-4 and LR-5). Corroborated by Manual Ch. 8 printed p. 8-9 | At least one feature favoring benignity moves the category down one step. The figure forbids only the upgrade into LR-5, and the Manual lists an LR-3 moved down to LR-2 as a pathway to LR-2. | Claim `benign-ancillary-downgrade-one-category` (728 vectors, 7 benign features); the LR-2 result uses the probably-benign texts and severity. |
| LR-M management: "Multidisciplinary discussion for tailored workup, which often includes biopsy", on every LR-M result (targetoid and nontargetoid). It no longer says biopsy is recommended. | Printed p. 14 (PDF p. 17), management table, LR-M row `management-lrm-tailored-workup`; printed p. 16 (PDF p. 19) `reporting-avoid-compelling-biopsy` | LR-M calls for multidisciplinary discussion for a tailored workup that often includes biopsy; reports should avoid language that compels biopsy or another invasive procedure. | Claim `lrm-management-tailored-workup` (both LR-M paths checked exactly). |
| LR-2 management: "Return to surveillance in 6 months; consider repeat diagnostic imaging in ≤6 months", on LR-2 results, including distinctive nodules. | Printed p. 14 (PDF p. 17), management table, LR-2 row `management-lr2-surveillance` | Return to surveillance in 6 months; consider repeat diagnostic imaging in 6 months or less. | Claim `lr2-management-surveillance` (both LR-2 paths checked exactly). |
| The ACR reference points to the live LI-RADS page | The page that links the pinned Core (see Source). On 2026-09-28 it returned HTTP 200; the old path returned HTTP 404 | Not applicable | Claim `acr-reference-is-live-landing-page`; the e2e spec checks the exact link. |
| LR-M box ticked with no feature: an actionable message, and the major features are shown. Benignity not chosen: a message pointing to that input. Nontargetoid feature with size or APHE missing: a message asking for the major features. | Radulator data-entry guardrail, not derived from the publication | Not applicable | The audit's `app_guardrails` (three actionable errors). Compute tests "dead end" and "unselected benignity". |
| `compute` never reads a field that the form hides | Radulator data-entry guardrail, not derived from the publication | Not applicable | `compute` reads values only through the same `showIf` chain as the form; every predicate includes its parents. 974 hidden-field mutations change no result (audit), plus the compute-test sweep. |

The four subLabel rows answer the checkbox subLabel evidence review, which
flagged them as REWORD. Each proposed text was re-checked against the Core
before it was adopted:

- `tumor_in_vein` also gained the Step 3 "if unsure" guidance.
- `high_risk_population` keeps its "(required)" suffix.

## Judgment calls for clinical review

- **When LR-5 criteria are evaluated.** "Not meeting LR-5 criteria" is read as
  the diagnostic table's LR-5 cells, evaluated in Step 1 before ancillary
  features. This follows the step order of printed pp. 8-9.
  - As a result, a nontargetoid LR-M feature on an observation that meets LR-5
    criteria and has a feature favoring benignity gives LR-5 in Step 1, then
    LR-4 after Step 2, with the LR-M tiebreak note.
  - Reading the condition after ancillary features would give LR-M instead.
    The Core's step order does not support that reading.
- **Unanswered major features.** The table requires a positive size and a
  deliberate assessment of APHE, washout, capsule and growth. The same applies
  to the nontargetoid LR-M exception. Explicit uncertainty counts as absence
  for classification and remains identified on the report.
- **Scope and adequacy.** Check eligibility before any diagnostic category.
  Image quality does not override prior treatment or pathologic proof of
  malignancy or non-hepatocellular benign disease. A biopsy-proven regenerative
  or dysplastic nodule also receives a category alongside the pathological
  diagnosis (Core, printed pp. 6, 8, 30 and 52). Formal categorization requires
  multiphase CT or MRI; single-phase/noncontrast studies are noneligible, not
  LR-NC. Use LR-NC only for an otherwise eligible multiphase study when missing
  or degraded phases preclude meaningful categorization (pp. 7–8 and 53). For
  eligible LR-NC observations describe the technical cause and options for
  repeat or alternative imaging within three months (pp. 14 and 54). The
  additional tests check missing context, all three exclusions, degraded
  multiphase LR-NC, and noneligible studies with stale scored values.
- **Distinctive solid nodules.** The separate clinician-selected branch follows
  printed p. 41, FAQ 037–039. For a nodule below 20 mm without major HCC or
  LR-M features, start at LR-2. A malignancy-favoring ancillary feature alone
  raises it to LR-3. Conflicting ancillary findings keep LR-2. This rule does
  not apply to every indeterminate nodule.
- **LR-5.** Management advice now calls for multidisciplinary consensus
  (printed pp. 14 and 16). The category alone does not prescribe treatment.
- **Tiebreak arrows.** The arrow direction in the Step 3 figure is drawn as
  graphics. The audit therefore checks the label's position, and the Manual's
  text states the LR-5 versus LR-M resolution explicitly.

## Found but not changed (follow-ups)

- **LR-1 and LR-2 from the benignity question.** When the user picks
  definitely or probably benign, the result is final. Ancillary features cannot
  move it, although the Step 2 figure also allows LR-1 to LR-2, LR-2 to LR-3
  and LR-2 to LR-1.
- **Fixture status.** `tests/fixtures/lirads-test-data.json` is imported and
  replayed by `tests/lirads-compute.test.mjs`.
  The new eligibility, size, uncertainty and distinctive-basis regressions are
  kept in the compute test alongside that 36-case replay so their expected
  behavior is executable rather than described only here.

## Reproduce

```bash
node scripts/audit-lirads-lrm-source.test.mjs          # live pins, layout, bindings, mutants
node --import ./scripts/register-jsx-loader.mjs --test tests/lirads-compute.test.mjs
npm run build && CI=true npx playwright test tests/e2e/calculators/hepatology/lirads.spec.js tests/e2e/smoke.spec.js
```
