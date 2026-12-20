# Milan and UCSF criteria

The [27 executable cases](../../../fixtures/milan-criteria-test-data.json) include the original 22 clinical inputs. The [browser tests](./milan-criteria.spec.js) and [compute tests](../../../milan-criteria-compute.test.mjs) use these independent expected results. Compare each criterion separately. Neither determines transplant listing.

| HCC diameters in cm | Milan | UCSF |
| --- | --- | --- |
| 5 | Within | Within |
| 5.01 or 6.5 | Beyond | Within |
| 3, 3, 3 | Within | Beyond because total diameter exceeds 8 cm |
| 4.48, 2.97, 0.55 | Beyond | Within at exactly 8 cm |
| 4.48, 2.97, 0.56 | Beyond | Beyond at 8.01 cm |
| Four or more tumors | Beyond | Beyond |

The table assumes no macrovascular invasion or extrahepatic spread. Either finding precludes both comparisons. Incomplete staging makes a result indeterminate if the known findings otherwise fit. Changing the tumor count must clear measurements that disappear. The four-or-more option has no complete diameter series.

Sources include [Mazzaferro 1996](https://pubmed.ncbi.nlm.nih.gov/8594428/), [Yao 2001](https://pubmed.ncbi.nlm.nih.gov/11391528/), [Yao 2002](https://pubmed.ncbi.nlm.nih.gov/12200775/) and [AASLD 2023, transplantation and Table 3](https://pmc.ncbi.nlm.nih.gov/articles/PMC10663390/).
