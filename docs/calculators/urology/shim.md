# SHIM Score Calculator Documentation

## Overview

The Sexual Health Inventory for Men, also called the IIEF-5, is a validated five-item questionnaire for screening and describing erectile function. Rosen et al. developed and evaluated the abridged instrument for identifying the presence and severity of erectile dysfunction in their 1999 study [PMID 10637462](https://pubmed.ncbi.nlm.nih.gov/10637462/).

This calculator presents the assessment period as the past 6 months. It uses the five SHIM fields in the calculator source and does not reproduce the instrument text in this guide.

## Evidence-based score interpretation

For a scoreable screen, the calculator sums five ordinal responses and reports a total from 5 to 25. The AUA Erectile Dysfunction Guideline lists these SHIM bands on page 10 [AUA guideline PDF, page 10](https://www.auanet.org/Documents/Guidelines/ED%20Website%20Final.pdf#page=10).

- 22–25 means no ED on this screen
- 17–21 means mild ED
- 12–16 means mild-to-moderate ED
- 8–11 means moderate ED
- 5–7 means severe ED

These bands describe the questionnaire result. They do not establish an etiology, a diagnosis by themselves, or a treatment plan.

## Calculator behavior

- Q1 accepts scores from 1 to 5.
- Q2 through Q5 accept scores from 1 to 5 for a scoreable screen. The UI also provides zero-valued responses for no sexual activity or no attempted intercourse.
- A complete, internally consistent scoreable response returns `Total SHIM Score`, `ED Severity`, and a clinical-context note.
- A response with no sexual activity or no intercourse attempted returns a status and clinical-context note without a total or severity.
- A partially zero response across Q3 through Q5 returns an error because the attempted-intercourse responses conflict.
- A zero response for Q2 conflicts with positive intercourse responses in Q3 through Q5 and returns an error.

The no-attempt and conflict rules are local calculator guards. They prevent the interface from presenting a total or severity for an inapplicable or internally inconsistent response pattern. They are implementation behavior, not additional evidence-based cutoffs. The AUA guideline states that validated questionnaires do not generate a valid score for a man who is not sexually active and identifies SHIM as a five-question instrument with the bands above.

## Clinical limits

Use the result as a screening description of reported function. Review the patient's history, concerns, and clinical context before making a diagnosis or choosing treatment. This calculator does not issue treatment recommendations.

## Developer references

- Calculator source `src/components/calculators/SHIMCalculator.jsx`
- Focused compute test `tests/shim-compute.test.mjs`
- Behavioral fixture `tests/fixtures/shim-test-cases.json`
- Focused UI test `tests/e2e/calculators/urology/shim.spec.js`

## References

1. Rosen RC, Cappelleri JC, Smith MD, Lipsky J, Peña BM. Development and evaluation of an abridged, 5-item version of the International Index of Erectile Function as a diagnostic tool for erectile dysfunction. Int J Impot Res. 1999. [PubMed PMID 10637462](https://pubmed.ncbi.nlm.nih.gov/10637462/)
2. American Urological Association. Erectile Dysfunction Guideline. 2018. [Guideline PDF, page 10](https://www.auanet.org/Documents/Guidelines/ED%20Website%20Final.pdf#page=10)
