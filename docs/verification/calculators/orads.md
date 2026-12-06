# O-RADS ultrasound verification

Calculator ID `orads`. The release scope is the initial ultrasound assessment of a confirmed simple ovarian cyst. The clinical endpoints are the category, initial follow-up, and disposition when ascites or peritoneal nodules are recorded. Routine follow-up assumes average risk without acute symptoms. Use the largest diameter in cm. [ACR O-RADS US v2022 governing concepts, items 4, 7 and 9](https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Governing-Concepts.pdf)

| Largest diameter | Premenopausal, isolated | Postmenopausal, isolated |
| --- | --- | --- |
| Up to and including 3 cm | US 1 follicle, no routine imaging | US 2, no routine imaging |
| Greater than 3 through 5 cm | US 2, no routine imaging | US 2, initial US at 12 months |
| Greater than 5 and below 10 cm | US 2, initial US at 12 months | US 2, initial US at 12 months |
| At least 10 cm | US 3, gynecology evaluation and consider US within 6 months if managed without excision | Same |

The table applies to confirmed ovarian origin with simple morphology. A historical “simple cyst” answer can also describe an extraovarian cyst and requires confirmation. An invalid or missing measurement cannot establish a size category. [ACR assessment categories, p. 1](https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf#page=1)

Qualifying ascites or peritoneal nodules accompanying a baseline US 3 or 4 lesion raise the assessment to US 5. Management includes gynecologic oncology referral and imaging under the oncology protocol. With baseline US 1 or 2, assess other causes before assigning disposition. A shared positive from the former form lacks that distinction. Switching examinations or lesions starts a fresh assessment of the affected findings. [ACR US algorithm, p. 1](https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Assessment-Categories-Algorithm.pdf#page=1)

The source audit pins the three ACR PDFs and exercises the calculator against the boundary and peritoneal rows. The release receipt on the ultrasound PR records the independently signed revision, deployment identity, and public browser results when available. MRI has a separate review. [Ultrasound release PR](https://github.com/momomojo/Radulator/pull/347)
