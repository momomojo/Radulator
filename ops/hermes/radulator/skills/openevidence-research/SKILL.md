---
name: openevidence-research
description: Research a new or disputed Radulator clinical decision before coding. Reuse an existing evidence record, verify primary sources, and turn the decision into calculator and report cases.
---

# OpenEvidence research for Radulator

Use this skill when a calculator's population, threshold, exception, interpretation, or management could change. Start with the existing task and the canonical calculator verification record. Reuse a decision when the clinical meaning and supporting source version still match. An implementation change can require new code review and tests even when the research remains current.

## Choose the research route

Run Radulator account consultations on the Mac mini in the clinician's existing Chrome profile. A request can arrive from another device. Record both where the consultation ran and where the primary sources were verified.

- **Clinician account in Chrome.** Prepare the complete patient-free prompt first. Use the owner's selected, signed-in Chrome session at https://www.openevidence.com/. Reuse the identified thread for a follow-up or start a new conversation for a different question. Keep the Clinical Decision Support setting as found unless the owner specifies otherwise. Hand sign-in and any verification challenge to the account holder on that device. If the mini is offline, locked, or signed out, retain the brief on the task, continue primary-source research, and resume on the mini when available. Use another machine only when the owner explicitly selects it for that consultation. The clinician can review the answer and return public primary-source references. Hermes independently verifies those sources and writes its own synthesis. A queued consultation awaiting the clinician can run primary-source work in parallel.
- **Existing consultation.** Work from permitted, owner-supplied notes and original publication references. Preserve the exchange reference where permitted. A reference to a private conversation is provenance and does not establish its contents. Identify which material you could inspect.
- **Primary sources directly.** Retrieve the issuing society's current guideline, corrections and original studies. Use this route when OpenEvidence is unavailable. A resolved clinical question can proceed with verified primary evidence.
- **Automation boundary.** OpenEvidence's [Acceptable Use Policy, section 12](https://www.openevidence.foundation/policies/acceptable-use) requires prior OpenEvidence authorization for automated extraction, including by AI assistants. This skill has no unattended connector. Automatic collection of answers, clipboard exports or references from the service requires that authorization even inside a signed-in browser. An approved route, if supplied later, must identify its interface, identity, limits and permitted retention. A webhook worker can put the brief on the existing task for the account holder or authorized worker.

## Ask once and verify the answer

At the start of each Chrome task use the requested existing profile display label, defaulting to the operator's single-line `chrome-profile.txt` beside this skill. Match it exactly after trimming outer whitespace and ignoring case. Use a connected browser's profile label when available. If missing or ambiguous, inspect the native toolbar profile button and window title. Use Chrome's Profiles menu to select an existing match; if none matches, ask which profile to use. Open any new tab from the verified window and recheck its toolbar profile label before visiting the destination. An avatar color, active tab, site account or tab-group name alone cannot identify the profile. For sign-in, leave that window available and resume on the same tab after authentication.

On the Mac mini, `chrome-profile-lane-navigation` describes how to reach regular Chrome via Computer Use. Apply the display-label rule above on either device. Hermes prepares the question and suggested tier and can fill the visible form at the clinician's request. The clinician submits or explicitly directs a single assisted submission, reads the answer, and supplies permitted public source locators. For an ambiguous submission, ask the clinician to check the thread before any retry. Keep dependent follow-ups in the same conversation and resume primary verification on the original task.

For supervised SSH operation, use the profile's normal approval mode, for example `hermes -p radulator chat -Q -t computer_use,skills -s openevidence-research --query-file -` with the operator's request on stdin. The top-level `-z` option selects a different approval mode and can change which desktop driver the session uses.

- **Empty capture.** Check the mini's lock state. On an unlocked desktop, try the standard native capture. A supervised session with existing terminal access can inspect the same Chrome PID and window ID using the installed driver's `get_window_state` with `include_screenshot: false`. Read the `AXWindow` label and toolbar profile button. Filter locally for the required controls.
- **Several Chrome windows.** Prefer an exact visible link or button in the verified tab, such as the OpenEvidence homepage shortcut. With the native driver, read the window and activate its element in the same MCP session. Check the resulting origin and controls. A URL sitting in the address bar proves only that it was entered.
- **Account and submission checks.** The public homepage also has a question composer. Check for the signed-in account menu. A Log in screen goes to the owner on that device. In a verified signed-in session, fill the question field, confirm its complete value and the enabled Submit question control, then submit once. Record the new conversation reference and the presence of the submitted question. For a completion check, inspect generation and response-action controls. Keep answer review with the clinician.

1. Group the clinical question, population, jurisdiction, guideline version, applicable exclusions and missing inputs into one neutral brief. Use synthetic examples. Ask for the exact section, table, figure or correction, circumstances that would change the answer, and uncertainty. If the authorized interface offers the choice, use Osler for lookup, Sackett for application, and Snow for material conflicts.
2. Before a new submission, check the task for an existing exchange, pending attempt, or verified decision. Record the assigned researcher and submission state there. If transport fails after sending, inspect the existing attempt before retrying. If its outcome cannot be determined, leave it pending and continue primary-source work. Honor rate limits and Retry-After. On expired access, stop submissions and record the access problem. Use one focused follow-up in the same exchange when checking the originals leaves a decision-changing question; avoid repeating the initial query.
3. Read the original sources and compare the claimed rule against the correct population, definition, row, units, boundary inequalities, footnotes and corrections. For study estimates, check the actual comparator, denominator, endpoint, follow-up and uncertainty. Record conflicts between text and tables explicitly. Separate what a source states from Radulator's chosen way to handle missing information. Competitor calculators can reveal discrepancies to investigate.
4. Turn verified findings into expected behavior through the normal entry path. Include an ordinary case, a boundary or counterexample, and a transition or missing-input case where applicable. For multi-lesion exams, identify the lesion and finding each statement applies to. Carry the same clinical meaning into the screen, copied text and printed report. A genuinely unresolved question stays conditional or outside the supported scope. Keep research, advisory feedback and release signatures separate.

## Reusable decision record

Keep one record per clinical decision with its existing calculator task. Link it from the canonical calculator verification record via the normal reviewed change. Store only material permitted for that destination. For a public PR, use public citations and independently written findings.

| Field | What the next worker needs |
| --- | --- |
| Identity and scope | Calculator ID, task reference, decision question, population, source version and research date |
| Provenance | Route actually used, permitted exchange or attempt reference when available, material inspected, status of any interrupted consultation |
| Source-to-rule table | For each claim: primary URL or DOI, page/table/row, confirmed clinical rule, exceptions, and any implementation inference |
| Outcome cases | Inputs or prior state → expected calculation, clinician choices or reassessment, and report behavior |
| Disposition | Verified, conditional or unresolved for each decision; name missing evidence and what change would invalidate reuse |

Give the implementation worker and independent reviewers the evidence locators and cases. Preserve the existing exact-commit CI and signing process. Measure elapsed time to a verified decision, duplicate consultations, corrected unsupported claims, and later clinical rework against the same task. Separate attributable usage from account-wide usage.
