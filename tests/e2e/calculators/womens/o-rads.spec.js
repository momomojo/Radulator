import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

/**
 * E2E Tests for ACR O-RADS Calculator
 * Ovarian-Adnexal Reporting and Data System for US and MRI
 *
 * O-RADS US Categories:
 * - 0: Incomplete evaluation
 * - 1: Normal premenopausal ovary (0% malignancy)
 * - 2: Almost certainly benign (<1% malignancy)
 * - 3: Low risk (1-10% malignancy)
 * - 4: Intermediate risk (10-50% malignancy)
 * - 5: High risk (>=50% malignancy)
 *
 * O-RADS MRI Categories:
 * - 0: Incomplete examination
 * - 1: Normal ovaries (0% PPV)
 * - 2: Almost certainly benign (<0.5% PPV)
 * - 3: Low risk (~5% PPV)
 * - 4: Intermediate risk (~50% PPV)
 * - 5: High risk (~90% PPV)
 *
 * Sources:
 * - Andreotti RF, et al. Radiology. 2020 (O-RADS US)
 * - Thomassin-Naggara I, et al. Radiology. 2022 (O-RADS MRI)
 */

test.describe("ACR O-RADS Calculator", () => {
  const choose = (page, id) => page.locator(`label[for="${id}"]`).click();
  const result = page => page.getByRole("status", { name: "Calculator results" });
  const calculate = page => page.getByRole("button", { name: "Calculate", exact: true }).click();

  async function confirmClassicScope(page, fluid = "none", nodules = "none") {
    await choose(page, "us_simple_applicability-diagnostic_adnexal");
    await choose(page, `us_ascites-${fluid}`);
    await choose(page, `us_peritoneal_nodules-${nodules}`);
  }

  const unverifiedCombinedReview = /Earlier combined finding review:\s*(?=.{0,260}unverified)(?=.{0,260}clarif)(?=.{0,260}attribut)\S/i;

  async function recordLegacyCombinedFinding(page) {
    await choose(page, "us_finding-unilocular");
    await choose(page, "peritoneal-present");
  }

  async function checkReports(page, context, expected, excluded = []) {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: /^copy results$/i }).click();
    const copy = await page.evaluate(() => navigator.clipboard.readText());
    await page.evaluate(() => {
      delete document.body.dataset.printRequested;
      window.print = () => { document.body.dataset.printRequested = "yes"; };
    });
    await page.getByRole("button", { name: /^print results$/i }).click();
    await expect(page.locator("body")).toHaveAttribute("data-print-requested", "yes");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const printout = await page.pdf();
    await test.info().attach("printed-report", { body: printout, contentType: "application/pdf" });
    await test.info().attach("copied-report", { body: copy, contentType: "text/plain" });
    const pdf = await getDocument({ data: new Uint8Array(printout), useSystemFonts: true }).promise;
    try {
      const pages = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        pages.push(content.items.map(item => item.str + (item.hasEOL ? "\n" : "")).join(""));
      }
      // Print includes current form choices before the clinical report.
      // Chromium can wrap both a compound word and a numeric range at its dash.
      const printText = pages.join("\n")
        .replace(/([a-z]-)\n+(?=[a-z])/gi, "$1")
        .replace(/(?<=\d)\s*([–-])\s*(?=\d)/g, "$1")
        .replace(/\s+/g, " ");
      const heading = copy.split("\n").find(line => /^(Assessment|O-RADS Category): /.test(line)).split(": ").slice(1).join(": ");
      const start = printText.indexOf(heading);
      const end = printText.indexOf("References", start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      for (const report of [await result(page).innerText(), copy, printText.slice(start, end)]) {
        const text = report.replace(/\s+/g, " ");
        for (const pattern of expected) expect(text).toMatch(pattern);
        for (const pattern of excluded) expect(text).not.toMatch(pattern);
      }
    } finally {
      await pdf.destroy();
    }
  }

  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "ACR O-RADS");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("ACR O-RADS");
      await expect(
        page.getByText("Ovarian-Adnexal Reporting and Data System").first(),
      ).toBeVisible();
    });

    test("should have modality selection for US and MRI", async ({ page }) => {
      await expect(page.getByText("Imaging Modality")).toBeVisible();
      await expect(page.locator('label[for="modality-us"]')).toBeVisible();
      await expect(page.locator('label[for="modality-mri"]')).toBeVisible();
    });

    test("should have study complete field", async ({ page }) => {
      await expect(page.getByText("Study Complete/Diagnostic")).toBeVisible();
    });

    test("should display info section with O-RADS explanation", async ({
      page,
    }) => {
      await expect(
        page.getByText("O-RADS (Ovarian-Adnexal Reporting and Data System)"),
      ).toBeVisible();
      await expect(
        page.getByText(/ultrasound.*(?:v2022.*(?:simple|classic)|(?:simple|classic).*v2022)/i).first(),
      ).toBeVisible();
      await expect(page.getByText("MRI (O-RADS MRI):")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 1 - Normal/Physiologic", () => {
    test("should return Category 1 for normal ovary", async ({ page }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-normal"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 1 - Normal/Physiologic"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 0%")).toBeVisible();
      await expect(page.locator("text=No follow-up needed")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 2 - Almost Certainly Benign", () => {
    test("should return Category 2 for a typical 4 cm dermoid", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-classic_benign"]').click();
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.fill('input[id="us_size"]', "4");
      await confirmClassicScope(page);

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: <1%")).toBeVisible();
    });

    test("should return Category 2 for unilocular cyst with smooth wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
    });
  });

  test.describe("Classic benign ultrasound findings", () => {
    test.beforeEach(async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-premenopausal");
    });

    test("shows why subtype matters before a choice and carries the selected plan into reports", async ({ page, context }) => {
      await choose(page, "us_finding-classic_benign");
      const explanation = page.locator("#us_classic_entry_guidance");
      await expect(explanation).toContainText(/hemorrhagic/i);
      await expect(explanation).toContainText(/2[–-]3 months/i);
      await expect(explanation).toContainText(/dermoid/i);
      await expect(explanation).toContainText(/12 months/i);
      await confirmClassicScope(page);
      await calculate(page);
      await expect(result(page)).toContainText(/subtype/i);
      await expect(result(page)).not.toContainText(/no imaging follow-up needed|O-RADS Category:/i);

      for (const [subtype, criteria, care] of [
        ["hemorrhagic", /fibrin|retractile clot/i, /2[–-]3 months/i],
        ["dermoid", /echogenic lines and dots|echogenic spheres/i, /12 months/i],
        ["paraovarian", /separate from the ovary/i, /no (?:routine )?imaging/i],
      ]) {
        await expect(page.locator('label[for="us_classic_subtype-' + subtype + '"]')).toContainText(criteria);
        await choose(page, "us_classic_subtype-" + subtype);
        await expect(page.locator("#us_classic_confidence-typical")).not.toBeChecked();
        await choose(page, "us_classic_confidence-typical");
        if (subtype !== "paraovarian") await page.locator("#us_size").fill("8");
        await confirmClassicScope(page);
        await expect(page.locator("#us_classic_next_step")).toContainText(care);
        await calculate(page);
        await checkReports(page, context, [/O-RADS US 2/, new RegExp(subtype, "i"), care]);
      }
    });

    test("a numbered typical dermoid uses separate ascites and nodule findings in each report", async ({ page, context }) => {
      await choose(page, "us_finding-classic_benign");
      await expect(page.locator("#peritoneal-present")).toHaveCount(0);
      await page.locator("#us_first_lesion_number").fill("1");
      await choose(page, "us_first_lesion_action-assign_current");
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("8");
      await confirmClassicScope(page, "nonqualifying");
      await expect(page.locator("#us_classic_confidence-typical")).toBeChecked();
      const lowRisk = [/O-RADS US 2 - Almost Certainly Benign/i, /Dermoid cyst, 8 cm/i, /assessed lesion number:\s*1/i];
      const noOncology = [/O-RADS US 5|gynecologic oncolog|earlier combined/i];
      await calculate(page);
      await checkReports(page, context, [
        ...lowRisk, /fluid present below the threshold/i, /no peritoneal nodules seen/i, /follow up with ultrasound in 12 months/i,
      ], noOncology);

      await choose(page, "us_ascites-qualifying_other_cause");
      await calculate(page);
      await checkReports(page, context, [
        ...lowRisk, /ascites with a confirmed separate cause/i, /management of the confirmed separate cause of the ascites/i,
        /follow up with ultrasound in 12 months/i,
      ], noOncology);

      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [...lowRisk, /investigate other causes of the unexplained ascites/i], noOncology);

      await page.locator("#us_size").fill("10");
      await confirmClassicScope(page, "qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 - High Risk/i, /Dermoid cyst, 10 cm/i, /assessed lesion number:\s*1/i,
        /qualifying ascites with no other identified cause/i, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i,
      ], [/follow up with ultrasound in 12 months|within 6 months|earlier combined/i]);
    });

    for (const [target, anatomy] of [
      ["paraovarian", /Technical target:\s*Paraovarian cyst/i],
      ["tubal", /Technical target:\s*Fallopian[ -]tube lesion/i],
      ["ovarian", /Technical target:\s*Ovarian lesion/i],
    ]) {
      test("numbering a technically limited " + target + " target preserves the correct earlier endometrioma recommendation", async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await choose(page, "us_finding-classic_benign");
        await choose(page, "us_classic_subtype-endometrioma");
        await choose(page, "us_classic_confidence-typical");
        await page.locator("#us_size").fill("10");
        await confirmClassicScope(page, "qualifying_unexplained");
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 5 - High Risk/i, /Endometrioma, 10 cm/i,
          /qualifying ascites with no other identified cause/i,
          /Management:\s*Referral to (?:a )?gynecologic oncologist.*imaging per gynecologic oncology protocol/i,
        ], [/Assessed lesion number:|Documented prior referral:/i]);

        await choose(page, "study_complete-us_simple_technical");
        await choose(page, "us_simple_applicability-technical_" + target);
        const incomplete = [
          /O-RADS US 0 - Incomplete/i, anatomy,
          /Management:\s*Technical limitations prevented assessment of the target\. Repeat ultrasound or MRI/i,
        ];
        const excluded = [/O-RADS Category:\s*O-RADS US 5|Malignancy Risk:|Documented prior referral:/i];
        const priorRecommendation = target === "ovarian" ? [
          /Earlier lesion assessment:\s*.{0,160}(?:endometrioma|classic benign lesion).{0,55}10 cm/i,
          /Earlier lesion referral:\s*.{0,200}current finding of unexplained qualifying ascites support gynecologic oncology referral and protocol imaging/i,
          /reconcile the earlier recommendation with the current technical limitations/i,
        ] : [
          /Separate lesion referral:\s*.{0,120}earlier unnumbered lesion.{0,90}Endometrioma, 10 cm.{0,200}gynecologic oncology referral and protocol imaging/i,
        ];
        if (target === "ovarian") excluded.push(/Separate lesion referral:/i);
        else excluded.push(/Earlier lesion assessment:|Earlier lesion referral:|earlier assessment of this lesion/i);

        await calculate(page);
        await checkReports(page, context, [...incomplete, ...priorRecommendation],
          [...excluded, /Assessed lesion number:/i]);

        await page.locator("#us_first_lesion_number").fill("2");
        await choose(page, "us_first_lesion_action-assign_current");
        await expect(page.locator("#us_lesion_number")).toHaveValue("2");
        await expect(page.locator("#us_simple_applicability-technical_" + target)).toBeChecked();
        await calculate(page);
        await checkReports(page, context, [
          ...incomplete, ...priorRecommendation, /Assessed lesion number:\s*2/i,
        ], excluded);
      });
    }

    for (const [diameter, category, needsConfirmation, followUp, excludedFollowUp] of [
      ["9.99", 2, true, /once confirmed,.*follow up with ultrasound at 12 months/i, /within 6 months/i],
      ["10", 3, true, /gynecologist evaluation\..*options to confirm.*once confirmed, if not surgically excised, consider follow-up ultrasound within 6 months/i, /12 months/i],
      ["10.01", 3, false, /gynecologist evaluation\. if not surgically excised, consider follow-up ultrasound within 6 months/i, /12 months/i],
    ]) {
      test(`initial postmenopausal endometrioma at ${diameter} cm reports the correct confirmation and follow-up`, async ({ page, context }) => {
        await choose(page, "us_menopausal-postmenopausal");
        await choose(page, "us_finding-classic_benign");
        await choose(page, "us_classic_subtype-endometrioma");
        await choose(page, "us_classic_confidence-typical");
        await page.locator("#us_size").fill(diameter);
        await confirmClassicScope(page);
        const confirmation = /options to confirm include ultrasound in 2[–-]3 months.*ultrasound specialist.*MRI/i;
        const selected = /selected confirmation plan:\s*MRI/i;
        if (needsConfirmation) {
          await choose(page, "us_classic_endometrioma_exam-initial");
          await choose(page, "us_classic_confirmation_plan-mri");
        } else {
          await expect(page.locator("#us_classic_endometrioma_exam-initial")).toHaveCount(0);
          await expect(page.locator("#us_classic_confirmation_plan-mri")).toHaveCount(0);
        }
        await calculate(page);
        await checkReports(page, context, [
          new RegExp(`O-RADS US ${category} -`), followUp, ...(needsConfirmation ? [confirmation, selected] : []),
        ], [excludedFollowUp, ...(!needsConfirmation ? [confirmation, selected] : [])]);
      });
    }

    for (const [diameter, grade, afterConfirmation, oldInterval] of [
      ["8", 2, /once confirmed, if not surgically excised, follow up with ultrasound at 12 months/i, /within 6 months/i],
      ["10", 3, /gynecologist evaluation\..*options to confirm.*once confirmed, if not surgically excised, consider follow-up ultrasound within 6 months/i, /12 months/i],
    ]) {
      test(`a numbered ${diameter} cm endometrioma keeps its confirmation plan for a different lesion and revises it with new findings`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await choose(page, "us_menopausal-postmenopausal");
        await choose(page, "us_finding-classic_benign");
        await page.locator("#us_first_lesion_number").fill("1");
        await choose(page, "us_first_lesion_action-assign_current");
        await choose(page, "us_classic_subtype-endometrioma");
        await choose(page, "us_classic_confidence-typical");
        await page.locator("#us_size").fill(diameter);
        await confirmClassicScope(page);
        await choose(page, "us_classic_endometrioma_exam-initial");
        await choose(page, "us_classic_confirmation_plan-interval_us");

        const currentNumber = page.locator("#us_lesion_number");
        const confirmation = /options to confirm include ultrasound in 2[–-]3 months.*ultrasound specialist.*MRI/i;
        const selected = /selected confirmation plan:\s*follow-up ultrasound in 2[–-]3 months/i;
        const retained = new RegExp(`Separate lesion follow-up:\\s*For lesion #1 \\(Endometrioma, ${diameter} cm\\).*independently managed`, "i");
        const currentCyst = [
          /O-RADS US 2 - Almost Certainly Benign/i,
          /assessed lesion number:\s*2/i,
          /simple ovarian cyst 3 cm/i,
        ];
        const currentCystPlan = /Management:\s*No routine imaging follow-up/i;
        const staleEndometriomaPlan = [/selected confirmation plan:|options to confirm include|ultrasound in 2[–-]3 months|once confirmed\b/i];
        async function assessSecondCyst() {
          await currentNumber.fill("2");
          await expect(page.locator("#us_finding-classic_benign")).not.toBeChecked();
          await choose(page, "us_finding-simple_ovarian_cyst");
          await choose(page, "us_simple_morphology-confirmed_v2022_no_septa");
          await expect(page.locator("#us_menopausal-postmenopausal")).toBeChecked();
          await page.locator("#us_size").fill("3");
          await choose(page, "us_simple_applicability-applicable");
        }

        await expect(currentNumber).toHaveValue("1");
        await calculate(page);
        await checkReports(page, context, [
          new RegExp(`O-RADS US ${grade} -`, "i"), /assessed lesion number:\s*1/i,
          new RegExp(`Endometrioma, ${diameter} cm`, "i"), confirmation, selected, afterConfirmation,
        ], [oldInterval]);

        await assessSecondCyst();
        await expect(page.locator("#us_ascites-none")).toBeChecked();
        await expect(page.locator("#us_peritoneal_nodules-none")).toBeChecked();
        await calculate(page);
        await checkReports(page, context, [
          ...currentCyst, currentCystPlan, retained, confirmation, selected, afterConfirmation,
        ], [oldInterval, /Management:\s*Options to confirm/i]);

        if (diameter === "10") {
          for (const field of ["us_ascites", "us_peritoneal_nodules"]) {
            await choose(page, field + "-uncertain");
            await calculate(page);
            await checkReports(page, context, [
              /assessed lesion number:\s*2/i, /simple ovarian cyst 3 cm/i,
              /separate lesion conditional plan:\s*For lesion #1 \(Endometrioma, 10 cm\).*US 3 by lesion morphology/i,
              /resolve the outstanding peritoneal assessment before assigning the final category/i,
              /lesion-specific plan if peritoneal assessment confirms US 3.*gynecologist evaluation/i,
              confirmation, afterConfirmation,
            ], [selected, /separate lesion follow-up:|gynecologic oncology referral|12 months/i]);
            await choose(page, field + "-none");
          }
        }
        if (diameter === "8") {
          await choose(page, "us_peritoneal_nodules-lesion_attributed");
          await page.locator("#us_nodule_target").fill("1");
        } else {
          await choose(page, "us_ascites-qualifying_unexplained");
        }
        await calculate(page);
        const peritonealCare = diameter === "8"
          ? /arrange specialist clinical and imaging review for lesion #1/i
          : /separate lesion referral:.*lesion #1.*gynecologic oncology referral and protocol imaging/i;
        await checkReports(page, context, [...currentCyst, peritonealCare],
          [...staleEndometriomaPlan, /12 months|within 6 months/i, /O-RADS US 5 - High Risk \(lesion #2\)/i]);

        await choose(page, "us_ascites-none");
        await choose(page, "us_peritoneal_nodules-none");
        await currentNumber.fill("1");
        await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
        await choose(page, "us_finding-classic_benign");
        await choose(page, "us_classic_subtype-dermoid");
        await choose(page, "us_classic_confidence-typical");
        await page.locator("#us_size").fill("3");
        await confirmClassicScope(page);
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 2 -/, /assessed lesion number:\s*1/i, /dermoid cyst, 3 cm/i,
          /may consider follow-up ultrasound in 12 months/i,
        ], [...staleEndometriomaPlan, /within 6 months/i]);

        await assessSecondCyst();
        await calculate(page);
        await checkReports(page, context, [
          ...currentCyst, currentCystPlan,
          /separate lesion follow-up:\s*For lesion #1 \(Dermoid cyst, 3 cm\).*May consider follow-up ultrasound in 12 months/i,
        ], [...staleEndometriomaPlan, /Endometrioma|within 6 months|gynecologic oncolog/i]);
      });
    }

    test("an eligible physician can record a confirmation plan and revising the findings clears it", async ({ page, context }) => {
      await choose(page, "us_menopausal-postmenopausal");
      await choose(page, "us_finding-classic_benign");
      await choose(page, "us_classic_subtype-hemorrhagic");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_classic_postmenopause-early");
      await confirmClassicScope(page);
      const options = /2[–-]3 months.*(?:ultrasound|US) specialist.*MRI/i;
      await expect(page.locator("#us_classic_next_step")).toContainText(options);
      await calculate(page);
      await expect(result(page)).not.toContainText(/Selected confirmation plan/i);
      await choose(page, "us_classic_confirmation_plan-mri");
      await calculate(page);
      await checkReports(page, context, [options, /Selected confirmation plan:\s*MRI/i]);
      await choose(page, "us_peritoneal_nodules-present_cause_uncertain");
      await expect(page.locator("#us_classic_confirmation_plan-mri")).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).not.toContainText(/Selected confirmation plan/i);
      await choose(page, "us_peritoneal_nodules-none");
      await expect(page.locator("#us_classic_confirmation_plan-mri")).not.toBeChecked();
      await choose(page, "us_classic_confirmation_plan-mri");
      await choose(page, "us_classic_postmenopause-late");
      const suggestive = page.locator('label[for="us_classic_confidence-suggestive"]');
      await expect(suggestive).not.toContainText(/within 3 months/i);
      await expect(page.locator("#us_classic_confirmation_plan-mri")).toHaveCount(0);
      await expect(page.locator("#us_classic_next_step")).toContainText(/reassess|recategorize/i);
      await calculate(page);
      await checkReports(page, context, [/late postmenopause/i], [/Selected confirmation plan/i]);
      await suggestive.click();
      await expect(page.locator("#us_classic_postmenopause-late")).toBeChecked();
      await expect(page.locator("#us_classic_next_step")).not.toContainText(/within 3 months/i);
    });

    for (const [fluid, currentFluid] of [
      ["nonqualifying", /fluid present below the threshold/i],
      ["qualifying_other_cause", /ascites with a confirmed separate cause/i],
    ]) {
      test("an uncalculated combined finding stays unverified for an 8 cm dermoid with " + fluid + " fluid and uncertain nodules", async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await recordLegacyCombinedFinding(page);
        await choose(page, "us_finding-classic_benign");
        await choose(page, "us_classic_subtype-dermoid");
        await choose(page, "us_classic_confidence-typical");
        await page.locator("#us_size").fill("8");
        await confirmClassicScope(page, fluid, "uncertain");

        const guidance = page.locator("#us_classic_peritoneal_review");
        await expect(guidance).toContainText(/unverified/i);
        await expect(guidance).toContainText(/clarif/i);
        await expect(guidance).toContainText(/attribut/i);
        const noReferral = [/documented prior referral:|legacy high-risk alert:|retain the earlier referral|referral to (?:a )?gynecologic oncologist|O-RADS US 5 - High Risk/i];
        await calculate(page);
        await checkReports(page, context, [
          /final O-RADS US category pending/i, /Morphology assessment:\s*O-RADS US 2/i, /Dermoid cyst, 8 cm/i,
          currentFluid, /the presence of peritoneal nodules is uncertain/i, unverifiedCombinedReview,
          /Conditional lesion plan:.*if not surgically excised, follow up with ultrasound in 12 months/i,
        ], [...noReferral, /O-RADS Category:|earlier combined entry was corrected/i]);

        await choose(page, "us_peritoneal_nodules-none");
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 2 - Almost Certainly Benign/i, currentFluid, /no peritoneal nodules seen/i,
          /earlier combined finding review:.*corrected after separate review/i,
          /if not surgically excised, follow up with ultrasound in 12 months/i,
        ], [...noReferral, /earlier combined finding review:.*unverified/i]);
      });
    }

    test("an explicitly documented prior oncology referral keeps its reason and lesion number", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await recordLegacyCombinedFinding(page);
      await choose(page, "us_finding-classic_benign");
      await page.locator("#us_first_lesion_number").fill("2");
      await choose(page, "us_first_lesion_action-assign_current");
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("8");
      await confirmClassicScope(page, "nonqualifying", "uncertain");
      await choose(page, "us_prior_referral_reason-nodules");
      await page.locator("#us_prior_referral_target").fill("1");
      const documented = /Documented prior referral:\s*(?=.{0,220}gynecologic oncolog)(?=.{0,220}peritoneal nodules)(?=.{0,220}lesion #1)\S/i;
      const noCurrentOncology = [/Legacy high-risk alert:|O-RADS Category:\s*O-RADS US 5|Management:\s*Referral to (?:a )?gynecologic oncologist/i];
      await calculate(page);
      await checkReports(page, context, [
        /Assessed lesion number:\s*2/i, /Dermoid cyst, 8 cm/i,
        /Morphology assessment:\s*O-RADS US 2/i, documented, unverifiedCombinedReview,
      ], noCurrentOncology);

      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await checkReports(page, context, [
        /Assessed lesion number:\s*2/i, /O-RADS US 2 - Almost Certainly Benign/i,
        /earlier combined finding review:.*corrected after separate review/i, documented,
      ], noCurrentOncology);

      await choose(page, "modality-mri");
      await choose(page, "study_complete-yes");
      await choose(page, "mri_finding-normal");
      await calculate(page);
      await checkReports(page, context, [/O-RADS MRI 1/i], [
        /Documented prior referral:|earlier combined finding review:|Legacy high-risk alert:|gynecologic oncolog/i,
      ]);
    });

    test("a technical detour preserves unverified combined history without blocking hemorrhagic cyst confirmation", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await recordLegacyCombinedFinding(page);
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      const noCurrentOncology = [/Legacy high-risk alert:|O-RADS Category:\s*O-RADS US 5|Management:\s*Referral to (?:a )?gynecologic oncologist/i];
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i, /Technical target:\s*Ovarian lesion/i,
        /repeat ultrasound or MRI/i, unverifiedCombinedReview,
      ], [...noCurrentOncology, /Documented prior referral:/i]);

      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-postmenopausal");
      await choose(page, "us_finding-classic_benign");
      await choose(page, "us_classic_subtype-hemorrhagic");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_classic_postmenopause-early");
      await confirmClassicScope(page);
      await choose(page, "us_classic_confirmation_plan-interval_us");
      const currentAssessment = [
        /O-RADS US 2 - Almost Certainly Benign/i, /Hemorrhagic cyst, 8 cm/i,
        /no peritoneal fluid seen.*no peritoneal nodules seen/i,
        /Earlier combined finding review:\s*The earlier combined entry was corrected after separate review/i,
        /Management:\s*Options to confirm include ultrasound in 2[–-]3 months, evaluation by an ultrasound specialist if available, or MRI with an O-RADS MRI score\./i,
        /Selected confirmation plan:\s*Follow-up ultrasound in 2[–-]3 months/i,
      ];
      await calculate(page);
      await checkReports(page, context, currentAssessment, [...noCurrentOncology, /Documented prior referral:/i]);

      await choose(page, "us_prior_referral_reason-ascites");
      await page.locator("#us_prior_referral_target").fill("4");
      await expect(page.locator("#us_classic_confirmation_plan-interval_us")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        ...currentAssessment, /Documented prior referral:\s*Gynecologic oncology for ascites, lesion #4/i,
      ], noCurrentOncology);
    });

    test("a separate qualifying fluid finding escalates a typical US 3 dermoid even after an unverified combined entry", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await recordLegacyCombinedFinding(page);
      await choose(page, "us_finding-classic_benign");
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("10");
      await confirmClassicScope(page);
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 - Low Risk/i, /Dermoid cyst, 10 cm/i, /gynecologist evaluation.*within 6 months/i,
      ], [/Documented prior referral:|legacy high-risk alert:|gynecologic oncolog/i]);

      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 - High Risk/i, /Dermoid cyst, 10 cm/i,
        /qualifying ascites with no other identified cause/i,
        /Management:\s*Referral to (?:a )?gynecologic oncologist.*imaging per gynecologic oncology protocol/i,
      ], [/Documented prior referral:|legacy high-risk alert:|retain the earlier referral|within 6 months/i]);
    });

    test("clarifying combined history keeps a simple cyst's independent morphology", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await recordLegacyCombinedFinding(page);
      await choose(page, "us_finding-classic_benign");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await choose(page, "us_simple_applicability-applicable");
      await choose(page, "us_simple_morphology-confirmed_v2022_no_septa");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_ascites-uncertain");
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /Conditional cyst plan:.*12 months/i, unverifiedCombinedReview,
      ], [/Documented prior referral:|legacy high-risk alert:|retain the earlier referral|before assigning an O-RADS category/i]);

      await choose(page, "us_ascites-none");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2/i);
      await expect(result(page)).toContainText(/earlier combined finding review:.*corrected after separate review/i);
    });

    test("same target revision keeps the earlier ascites-based oncology recommendation as history", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "us_finding-classic_benign");
      await page.locator("#us_first_lesion_number").fill("1");
      await choose(page, "us_first_lesion_action-assign_current");
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.locator("#us_size").fill("10");
      await confirmClassicScope(page, "qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 - High Risk/i, /Assessed lesion number:\s*1/i,
        /Dermoid cyst, 10 cm/i, /qualifying ascites with no other identified cause/i,
        /Management:\s*Referral to (?:a )?gynecologic oncologist.*imaging per gynecologic oncology protocol/i,
      ], [/Documented prior referral:/i]);

      const historical = /Earlier lesion referral:\s*.{0,160}supported gynecologic oncology referral and protocol imaging based on unexplained qualifying ascites\. This is historical advice\./i;
      const currentConditional = /if reassessment confirms O-RADS US 3[–-]5 morphology with unexplained qualifying ascites, refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i;
      for (const intervention of [
        "us_classic_confidence-suggestive", "us_classic_confidence-atypical", "us_classic_subtype-endometrioma",
      ]) {
        await choose(page, intervention);
        await confirmClassicScope(page, "qualifying_unexplained");
        await calculate(page);
        await checkReports(page, context, [
          /Assessed lesion number:\s*1/i, historical, currentConditional,
          /(?:Management|Earlier lesion reassessment):\s*.{0,220}(?:reassess|recharacterize|clarify|confirm)/i,
        ], [/O-RADS Category:|O-RADS US [1-5] -|Documented prior referral:|Management:\s*Referral to (?:a )?gynecologic oncologist/i]);
      }
    });

    test("distinguishes an unanswered field from uncertain and atypical morphology at the decision step", async ({ page, context }) => {
      await choose(page, "us_finding-classic_benign");
      await choose(page, "us_classic_subtype-dermoid");
      await confirmClassicScope(page);
      await calculate(page);
      await expect(result(page)).not.toContainText(/within 3 months|O-RADS Category:/i);

      await choose(page, "us_classic_confidence-suggestive");
      await confirmClassicScope(page);
      await expect(page.locator("#us_classic_next_step")).toContainText(/consider.*within 3 months/i);
      await calculate(page);
      await checkReports(page, context, [/consider.*within 3 months/i], [/O-RADS Category:/i]);

      await choose(page, "us_classic_confidence-atypical");
      await confirmClassicScope(page);
      await expect(page.locator("#us_classic_next_step")).toContainText(/lexicon|reassess/i);
      await calculate(page);
      await checkReports(page, context, [/lexicon|reassess/i], [/within 3 months|O-RADS Category:/i]);
    });
  });

  test.describe("Simple ovarian cyst on ultrasound", () => {
    const managementContext = /Management context:\s*Initial management guidance is for average-risk patients without acute symptoms/i;

    const confirmSimpleMorphology = page => choose(page, "us_simple_morphology-confirmed_v2022_no_septa");

    async function chooseSimpleCyst(page, morphology = "confirmed_v2022_no_septa") {
      await choose(page, "us_finding-simple_ovarian_cyst");
      if (morphology) await choose(page, "us_simple_morphology-" + morphology);
    }

    async function simple(page, menopause, size, applicability = "applicable", morphology) {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await chooseSimpleCyst(page, morphology);
      if (menopause) await choose(page, `us_menopausal-${menopause}`);
      if (applicability) await choose(page, "us_simple_applicability-" + applicability);
      await page.locator("#us_size").fill(size);
    }

    async function identifyLesion(page, number) {
      const current = page.locator("#us_lesion_number");
      if (await current.isVisible()) {
        if (await current.inputValue() !== number) await current.fill(number);
        return;
      }
      await page.locator("#us_first_lesion_number").fill(number);
      await choose(page, "us_first_lesion_action-assign_current");
    }

    async function matchNodulesToTarget(page, number = "1") {
      await identifyLesion(page, number);
      await page.locator("#us_nodule_target").fill(number);
    }

    async function separateFindings(page, fluid = "none", nodules = "none") {
      await choose(page, `us_ascites-${fluid}`);
      await choose(page, `us_peritoneal_nodules-${nodules}`);
    }

    for (const [status, size, score, management] of [
      ["premenopausal", "3", 1, /no routine imaging follow-up/i],
      ["premenopausal", "3.01", 2, /no routine imaging follow-up/i],
      ["premenopausal", "5", 2, /no routine imaging follow-up/i],
      ["premenopausal", "5.01", 2, /12 months/i],
      ["premenopausal", "8", 2, /12 months/i],
      ["premenopausal", "9.99", 2, /12 months/i],
      ["premenopausal", "10", 3, /gynecologist.*within 6 months/i],
      ["postmenopausal", "10.01", 3, /gynecologist.*within 6 months/i],
      ["postmenopausal", "3", 2, /no routine imaging follow-up/i],
      ["postmenopausal", "3.01", 2, /12 months/i],
      ["postmenopausal", "5", 2, /12 months/i],
    ]) {
      test(`${status} ${size} cm has US ${score} and the initial follow-up interval`, async ({ page }) => {
        await simple(page, status, size);
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        await expect(result(page)).toContainText(management);
      });
    }

    for (const [size, uncomplicatedPlan] of [
      ["4", /no routine imaging follow-up/i],
      ["8", /follow-up ultrasound in 12 months/i],
    ]) {
      test(`a ${size} cm cyst needs explicit confirmation of no complete or incomplete septations`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", size, "applicable", "");
        await separateFindings(page);
        const confirmation = page.locator('label[for="us_simple_morphology-confirmed_v2022_no_septa"]');
        const present = page.locator('label[for="us_simple_morphology-septations_present"]');
        await expect(confirmation).toContainText(/no (?:complete or incomplete|incomplete or complete) septa/i);
        await expect(present).toContainText(/complete.{0,45}incomplete|incomplete.{0,45}complete/i);

        await calculate(page);
        const noSimplePlan = [/O-RADS Category:|Malignancy Risk:|Conditional cyst plan:|12 months|within 6 months|no routine imaging follow-up/i];
        const pending = /final O-RADS US category pending/i;
        await checkReports(page, context, [pending, /confirm.{0,120}(?:septa|simple morphology)/i], noSimplePlan);

        await confirmation.click();
        await calculate(page);
        await checkReports(page, context, [/O-RADS US 2 - Almost Certainly Benign/i, uncomplicatedPlan]);

        await choose(page, "us_peritoneal_nodules-unexplained");
        for (const morphology of ["septations_present", "septations_uncertain"]) {
          await choose(page, "us_simple_morphology-" + morphology);
          await calculate(page);
          const nextAction = morphology === "septations_present"
            ? /complete or incomplete septation is recorded.{0,120}characterize the cyst beyond the simple ovarian cyst pathway/i
            : /septations cannot be reliably assessed.{0,110}reassess the cyst/i;
          await checkReports(page, context, [
            pending, nextAction, /nodules with no other identified cause/i,
            /(?:evaluate|investigate|clarify|review).{0,100}(?:peritoneal )?nodules/i,
          ], noSimplePlan);
        }
      });
    }

    for (const [numbered, earlierTarget] of [[true, /lesion #1/i], [false, /earlier unnumbered lesion/i]]) {
      test(`recording a septation ${numbered ? "on a numbered cyst" : "after editing an unnumbered cyst"} keeps earlier 10 cm gynecology history`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "10");
        if (numbered) await identifyLesion(page, "1");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US 3 -/i);
        await expect(result(page)).toContainText(/gynecologist evaluation/i);

        const historicalReferral = /gynecologist evaluation.{0,150}10 cm.{0,75}historical advice/i;
        const pendingHistory = [/final O-RADS US category pending/i, /earlier lesion referral:.{0,45}gynecologist evaluation/i, historicalReferral];
        const noRevivedPlan = [/O-RADS Category:|O-RADS US 3 -|Malignancy Risk:|Conditional cyst plan:|within 6 months|12 months/i];
        if (!numbered) {
          await page.locator("#us_size").clear();
          await page.locator("#us_size").fill("10");
          await calculate(page);
          await checkReports(page, context, pendingHistory, noRevivedPlan);
        }

        await choose(page, "us_simple_morphology-septations_present");
        await calculate(page);
        await checkReports(page, context, [...pendingHistory, /complete or incomplete septation is recorded/i], noRevivedPlan);

        if (numbered) {
          await identifyLesion(page, "2");
        } else {
          await page.locator("#us_first_lesion_number").fill("2");
          await choose(page, "us_first_lesion_action-new_target");
        }
        await chooseSimpleCyst(page);
        await choose(page, "us_simple_applicability-applicable");
        await page.locator("#us_size").fill("8");
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i,
          /\bLesion:\s*Simple ovarian cyst 8 cm/i, /\bManagement:\s*Follow-up ultrasound in 12 months/i,
          new RegExp(`separate lesion referral:.{0,120}${earlierTarget.source}.{0,170}prompt reconciliation`, "i"),
          /complete or incomplete septation.{0,95}recorded/i, historicalReferral,
        ], [/O-RADS US 3 -|within 6 months|\bManagement:\s*Gynecologist evaluation/i]);
      });
    }

    test("diagnostic eligibility confirms the current cyst and intended malignancy risk assessment", async ({ page }) => {
      await simple(page, "premenopausal", "8", "");
      await separateFindings(page);
      const diagnosticScope = page.locator('label[for="us_simple_applicability-applicable"]');
      await expect(diagnosticScope).toContainText(/confirm.*current target is an ovarian cyst.*diagnostic examination is intended to assess its malignancy risk/i);
      await expect(diagnosticScope).not.toContainText(/expected|unseen|not visualized/i);
      await expect(page.locator('label[for="us_simple_applicability-technical_expected_ovary"]')).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).not.toContainText(/O-RADS Category:|12 months/i);
      await diagnosticScope.click();
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2 -/);
      await expect(result(page)).toContainText(/follow-up ultrasound in 12 months/i);
      await choose(page, "study_complete-us_simple_technical");
      await expect(diagnosticScope).toHaveCount(0);
      await choose(page, "us_simple_applicability-technical_expected_ovary");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 0 - Incomplete/);
    });

    test("exactly 50 preserves unknown menopausal status and explains conflicting age cutoffs", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "uncertain_or_uterus_absent", "5");
      await expect(page.locator("body")).toContainText(/(?:≥|at least|one year|1 year).{0,30}amenorrhea|amenorrhea.{0,30}(?:≥|at least|one year|1 year)/i);
      await expect(page.locator("body")).toContainText(/(?:>|over|older than|greater than).{0,10}50/i);
      await separateFindings(page);
      const age = page.locator("#us_simple_age");
      for (const value of ["", "49.99"]) {
        await age.fill(value);
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US 2 -/i);
        await expect(result(page)).toContainText(/confirm menopausal status/i);
        await expect(result(page)).not.toContainText(/12 months|no routine imaging|committee update/i);
      }

      const exactAgeConflict = [
        /Menopausal assessment:\s*At exactly age 50, menopausal status remains unconfirmed/i,
        /assessment table and Governing Concept 4.{0,50}age greater than 50/i,
        /2023 Radiology committee update uses age 50 or older/i,
      ];
      await age.fill("50");
      await expect(page.locator("#us_age_guidance")).toContainText(/greater than 50.*50 or older/i);
      await expect(page.locator("#us_age_guidance")).toContainText(/5 cm.*premenopausal.*postmenopausal.*12 months/i);
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 -/i, /simple ovarian cyst 5 cm/i, ...exactAgeConflict,
        /If premenopausal, no routine imaging follow-up/i, /If postmenopausal, follow-up ultrasound in 12 months/i,
      ], [/Management:\s*(?:Follow-up ultrasound in 12 months|No routine imaging follow-up)/i]);

      await age.fill("50.01");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 -/i, /50\.01 years meets the ACR postmenopausal fallback/i,
        /Management:\s*Follow-up ultrasound in 12 months/i,
      ], [/committee update|If postmenopausal/i]);

      await page.locator("#us_size").fill("3");
      await confirmSimpleMorphology(page);
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2 -/i);
      await age.fill("50");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /simple ovarian cyst 3 cm/i, ...exactAgeConflict,
        /US 1 if a premenopausal follicle; US 2 if postmenopausal/i,
        /Neither category requires routine imaging follow-up at this size/i,
      ], [/O-RADS Category:|Malignancy Risk:|12 months/i]);

      await choose(page, "us_menopausal-premenopausal");
      await expect(age).toHaveCount(0);
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 1 -/i, /physiologic follicle 3 cm/i, /Premenopausal status recorded/i, /no routine imaging follow-up/i,
      ], [/committee update|age 50|category pending|12 months/i]);
    });

    test("diagnostic eligibility and incomplete descriptors do not establish a technical US target", async ({ page, context, browserName }) => {
      await simple(page, "", "");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await page.locator("#us_size").fill("3");
      await confirmSimpleMorphology(page);
      await calculate(page);
      await expect(result(page)).toContainText(/menopaus/i);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await page.locator("#us_size").fill("4");
      await confirmSimpleMorphology(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await expect(result(page)).toContainText(/menopaus/i);
      await choose(page, "us_peritoneal_nodules-unexplained");
      await choose(page, "study_complete-us_simple_technical");
      await calculate(page);
      const pending = [/pending/i, /technical target/i, /nodules.*no other identified cause/i];
      const withheld = [/O-RADS Category:|Malignancy Risk:|repeat ultrasound or MRI/i];
      for (const pattern of pending) await expect(result(page)).toContainText(pattern);
      for (const pattern of withheld) await expect(result(page)).not.toContainText(pattern);
      if (browserName === "chromium") await checkReports(page, context, pending, withheld);
      await choose(page, "us_simple_applicability-technical_ovarian");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 0 -");
      await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
      await expect(result(page)).not.toContainText(/oncolog/i);
    });

    test("an earlier combined negative cannot resolve the findings on a 10 cm simple cyst", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await choose(page, "peritoneal-none");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#peritoneal-none")).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/earlier combined negative is historical/i);
      await choose(page, "us_ascites-none");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/US 3/i);
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/separate assessments supersede the earlier combined entry/i);
      await choose(page, "us_ascites-qualifying_other_cause");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/separate cause/i);
      await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
    });

    test("provisional follow-up for a 3 cm cyst includes the management population in exports", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "", "3");
      await separateFindings(page);
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /confirm menopausal status/i, /neither category requires routine imaging follow-up/i, managementContext,
      ], [/O-RADS Category:/i]);
    });

    for (const [target, name, description] of [
      ["technical_tubal", "suspected tubal lesion", /tubal|fallopian[ -]tube/i],
      ["technical_paraovarian", "paraovarian cyst", /paraovarian/i],
      ["technical_expected_ovary", "expected but unseen ovary", /expected.*visualiz|ovar.*expected/i],
    ]) {
      test(`fresh technical assessment for ${name} yields US 0 and an imaging plan`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await choose(page, "modality-us");
        const technical = page.locator('label[for="study_complete-us_simple_technical"]');
        await expect(technical).toContainText(/tubal|fallopian[ -]tube/i);
        await expect(technical).toContainText(/paraovarian/i);
        await technical.click();
        await expect(page.locator("#us_size")).toHaveCount(0);
        await expect(page.locator('input[id^="us_finding-"]:checked')).toHaveCount(0);
        await expect(page.locator("#us_simple_applicability-other_adnexal")).toHaveCount(0);
        const intendedTarget = page.locator(`label[for="us_simple_applicability-${target}"]`);
        await expect(intendedTarget).toContainText(description);
        await intendedTarget.click();
        await separateFindings(page, "qualifying_other_cause", "unexplained");
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 0 - Incomplete/i, /Technical target:/i, description, /repeat ultrasound or MRI/i,
          /ascites.*separate cause/i, /nodules.*no other identified cause/i, managementContext,
        ], [/Malignancy Risk:|within 6 months|12 months|referral to gynecologic oncologist/i]);

        await choose(page, "study_complete-yes");
        await expect(page.locator(`#us_simple_applicability-${target}`)).toHaveCount(0);
        await chooseSimpleCyst(page);
        await page.locator("#us_size").fill("10");
        await calculate(page);
        await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
        await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
      });
    }

    test("correcting an absent target requires an actual technical target before an incomplete grade", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-no_assessable_target");
      await separateFindings(page, "qualifying_other_cause", "unexplained");
      await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toHaveCount(0);
      await expect(page.locator("#us_technical_scope_resolution-corrected_applicable")).toHaveCount(0);
      await calculate(page);
      await checkReports(page, context, [/not applicable/i, /absent|not expected/i, /ascites.*separate cause/i, /nodules.*no other identified cause/i],
        [/O-RADS Category:|Malignancy Risk:|repeat ultrasound or MRI/i]);
      await choose(page, "us_simple_applicability-technical_expected_ovary");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(page.locator('label[for="us_technical_scope_resolution-corrected_applicable"]')).toHaveCount(0);
      await choose(page, "us_technical_scope_resolution-corrected_expected_ovary");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 0 - Incomplete/i);
    });

    test("a distinct expected unseen ovary needs confirmation and preserves prior unnumbered PID", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8", "pid");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText(/pelvic inflammatory disease/i);

      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_expected_ovary");
      await expect(page.locator('label[for="us_technical_scope_resolution-corrected_applicable"]')).toHaveCount(0);
      const separateOvary = "us_technical_scope_resolution-separate_expected_ovary";
      await expect(page.locator("#" + separateOvary)).not.toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /pending/i, /earlier unnumbered target.{0,130}pelvic inflammatory disease/i,
        /review the examination record or consult the interpreting clinician to establish which target the earlier finding concerns and its relationship to the expected unseen ovary/i,
        /continue care for any unresolved earlier diagnosis under its own clinical pathway/i,
        /defer the O-RADS US category while the relationship remains uncertain/i,
      ], [/O-RADS Category:|O-RADS US 0 -|Malignancy Risk:|repeat ultrasound or MRI|explicitly corrected|(?:enter|assign) (?:its|a) lesion number/i]);

      await choose(page, separateOvary);
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i,
        /Earlier target assessment:.{0,150}earlier unnumbered target:.{0,90}pelvic inflammatory disease.{0,110}own clinical pathway/i,
        /Eligibility was confirmed separately for the expected unseen ovary/i, /repeat ultrasound or MRI/i,
      ], [/Assessed lesion number:|explicitly corrected|relationship.{0,40}remains uncertain|(?:enter|assign) (?:its|a) lesion number/i]);
    });

    test("a saved expected-unseen examination keeps prior ovarian care separate after PID and diagnostic reassessment", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await restoreAssessment(page, {
        modality: "us",
        study_complete: "us_simple_technical",
        us_simple_applicability: "technical_expected_ovary",
        us_exam_context: true,
        us_ascites: "qualifying_unexplained",
        us_peritoneal_nodules: "none",
        us_prior_lesion_findings: [{
          lesion: null, context: 1, finding: "simple_ovarian_cyst",
          description: "Confirmed simple ovarian cyst. 12 cm", assessmentStatus: "confirmed", eligible: true,
          descriptors: { us_size: 12 }, oncologyAtAssessment: "unexplained qualifying ascites",
          gynecology: "the earlier confirmed simple ovarian cyst measuring at least 10 cm",
        }],
      });
      await expect(page.locator("#us_simple_applicability-technical_expected_ovary")).toBeChecked();
      await choose(page, "us_simple_applicability-pid");
      await choose(page, "study_complete-yes");
      await chooseSimpleCyst(page);
      await choose(page, "us_menopausal-premenopausal");
      await page.locator("#us_size").fill("8");
      await expect(page.locator('label[for="us_simple_applicability-diagnostic_corrected_applicable"]')).toHaveCount(0);
      await calculate(page);
      await checkReports(page, context, [
        /final O-RADS US category pending/i,
        /earlier target assessment:.{0,160}earlier unnumbered target:.{0,100}pelvic inflammatory disease.{0,100}clinical pathway/i,
        /separate lesion referral:.{0,110}earlier unnumbered lesion.{0,110}confirmed simple ovarian cyst.{0,40}12 cm/i,
        /confirm the simple ovarian cyst morphology, including the absence of complete and incomplete septations/i,
        /if reassessment confirms O-RADS US 3[–-]5 morphology, refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
        /earlier assessment.{0,180}gynecologic oncology referral and protocol imaging.{0,100}this is historical advice/i,
      ], [/O-RADS Category:|O-RADS US not applicable|Malignancy Risk:|explicitly corrected/i]);
    });

    test("the same unnumbered ovarian lesion can explicitly reconcile its earlier diagnostic exclusion", async ({ page }) => {
      await simple(page, "premenopausal", "8", "pid");
      await separateFindings(page);
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      await calculate(page);
      await expect(result(page)).toContainText(/pending/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:/i);

      await choose(page, "us_technical_scope_resolution-corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 0 - Incomplete/i);
      await expect(result(page)).toContainText(/pelvic inflammatory disease.{0,130}explicitly corrected/i);
      await expect(result(page)).toContainText(/repeat ultrasound or MRI/i);
    });

    for (const clearNumber of [false, true]) {
      test(`an expected unseen ovary keeps a numbered lesion's exclusion open ${clearNumber ? "after" : "without"} clearing its number`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "8", "");
        await identifyLesion(page, "1");
        await choose(page, "us_simple_applicability-pid");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US not applicable/i);
        if (clearNumber) await page.locator("#us_lesion_number").clear();

        await choose(page, "study_complete-us_simple_technical");
        await choose(page, "us_simple_applicability-technical_expected_ovary");
        await expect(page.locator('label[for="us_technical_scope_resolution-corrected_applicable"]')).toHaveCount(0);
        await choose(page, "us_technical_scope_resolution-separate_expected_ovary");
        await calculate(page);
        await checkReports(page, context, [
          /O-RADS US 0 - Incomplete/i, /Technical target:.{0,120}expected.{0,80}(?:unseen|not (?:be )?seen|not visualized)/i,
          /lesion #1.{0,130}pelvic inflammatory disease.{0,130}clinical pathway/i, /repeat ultrasound or MRI/i,
        ], [/Assessed lesion number:|explicitly corrected/i]);

        if (!clearNumber) {
          const staged = page.locator("#us_first_lesion_number");
          await staged.fill("2");
          await expect(page.locator('label[for="us_first_lesion_action-assign_current"]')).toHaveCount(0);
          await staged.fill("1");
          await choose(page, "us_first_lesion_action-new_target");
          await choose(page, "us_simple_applicability-technical_ovarian");
          await choose(page, "us_technical_scope_resolution-corrected_applicable");
          await calculate(page);
          await checkReports(page, context, [
            /O-RADS US 0 - Incomplete/i, /Assessed lesion number:\s*1/i, /Technical target:\s*Ovarian lesion/i,
            /pelvic inflammatory disease.{0,130}explicitly corrected/i, /repeat ultrasound or MRI/i,
          ], [/earlier finding under its own clinical pathway/i]);
        }
      });
    }

    test("an independent tubal technical target preserves an earlier excluded lesion's care", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await identifyLesion(page, "2");
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_tubal");
      await separateFindings(page, "qualifying_other_cause", "unexplained");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/lesion #1.*ectopic pregnancy/i);
      await expect(page.locator("#us_technical_scope_resolution-corrected_applicable")).toHaveCount(0);
      await choose(page, "us_technical_scope_resolution-different_target_applicable");
      await expect(page.locator("#us_simple_applicability-technical_tubal")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i, /Technical target:.{0,120}(?:tubal|fallopian[ -]tube)/i,
        /repeat ultrasound or MRI/i, /lesion #1.{0,100}ectopic pregnancy.{0,130}own clinical pathway/i,
        /ascites.*separate cause/i, /nodules.*no other identified cause/i,
      ], [/Malignancy Risk:|within 6 months|referral to gynecologic oncologist/i]);
    });

    test("a revised technical target requires fresh review of a previous exclusion on that lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await choose(page, "study_complete-us_simple_technical");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await choose(page, "us_simple_applicability-technical_tubal");
      await choose(page, "us_technical_scope_resolution-corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 0 -");
      await expect(result(page)).toContainText(/Technical target:.*fallopian[ -]tube/i);

      await choose(page, "us_simple_applicability-technical_ovarian");
      await expect(page.locator("#us_technical_scope_resolution-corrected_applicable")).not.toBeChecked();
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await choose(page, "us_technical_scope_resolution-corrected_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i, /Technical target:.{0,120}ovar(?:y|ian)/i,
        /lesion #1.{0,100}ectopic pregnancy.{0,100}explicitly corrected/i, /repeat ultrasound or MRI/i,
      ], [/Technical target:.{0,70}(?:fallopian|tubal)/i, /Malignancy Risk:|own clinical pathway/i]);
    });

    test("a diagnostic paraovarian or tubal target uses its adnexal pathway instead of an ovarian cyst diameter", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "postmenopausal", "10", "other_adnexal");
      await separateFindings(page, "qualifying_other_cause", "unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /simple ovarian cyst pathway not applicable/i, /appropriate O-RADS US adnexal pathway/i,
        /ascites.*separate cause/i, /nodules.*no other identified cause/i,
      ], [/O-RADS Category:|Malignancy Risk:|repeat ultrasound or MRI|within 6 months/i]);
    });

    test("fresh technically limited US records observations before any lesion confirmation", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await choose(page, "study_complete-us_simple_technical");
      await expect(page.locator("#us_finding-simple_ovarian_cyst:checked")).toHaveCount(0);
      await expect(page.locator("#us_size")).toHaveCount(0);
      await separateFindings(page, "qualifying_other_cause", "unexplained");
      for (const eligibility of ["", "uncertain", "ectopic", "no_assessable_target"]) {
        if (eligibility) await choose(page, "us_simple_applicability-" + eligibility);
        await calculate(page);
        await expect(result(page)).toContainText(/ascites.*separate cause/i);
        await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
        await expect(result(page)).not.toContainText(/O-RADS Category:|malignancy risk:|repeat ultrasound or MRI/i);
        const excluded = ["ectopic", "no_assessable_target"].includes(eligibility);
        await expect(result(page)).toContainText(excluded ? /not applicable/i : /pending/i);
        if (excluded) {
          await checkReports(page, context, [
            /O-RADS US not applicable/i, eligibility === "ectopic" ? /ectopic pregnancy/i : /absent|not expected/i,
            /ascites.*separate cause/i, /nodules.*no other identified cause/i,
          ], [/O-RADS Category:|Malignancy Risk:|repeat ultrasound or MRI/i]);
        }
      }
      await choose(page, "us_simple_applicability-technical_expected_ovary");
      await choose(page, "us_technical_scope_resolution-corrected_expected_ovary");
      await calculate(page);
      await checkReports(page, context, [/O-RADS US 0 -/i, /repeat ultrasound or MRI/i, /ascites.*separate cause/i, /nodules.*no other identified cause/i], [/malignancy risk:|referral to gynecologic oncologist/i]);
      await choose(page, "study_complete-yes");
      await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
      await calculate(page);
      await expect(result(page)).toContainText(/select the primary ultrasound finding/i);
      await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
    });

    for (const [start, exclusion, diagnosis, next, olderPositive] of [
      ["simple", "ectopic", /ectopic pregnancy/i, "normal", false],
      ["technical", "pid", /pelvic inflammatory disease/i, "solid", false],
      ["simple", "ectopic", /ectopic pregnancy/i, "unilocular", true],
      ["simple", "applicable", null, "classic_benign", true],
    ]) {
      test(`changing ${start} to ${next} preserves its earlier ${exclusion} decision and unconfirmed exam history`, async ({ page, context, browserName }) => {
        await choose(page, "modality-us");
        await choose(page, start === "technical" ? "study_complete-us_simple_technical" : "study_complete-yes");
        if (olderPositive) {
          await choose(page, "us_finding-unilocular");
          await choose(page, "peritoneal-present");
        }
        if (start === "simple") await chooseSimpleCyst(page);
        await choose(page, "us_simple_applicability-" + exclusion);
        if (start === "technical") await choose(page, "study_complete-yes");
        await choose(page, "us_finding-" + next);
        await calculate(page);
        const required = [/(?:pending|not applicable)/i];
        if (diagnosis) required.push(diagnosis, /(?:clinical|assess|confirm|eligib)/i);
        if (olderPositive) required.push(/earlier combined answer recorded ascites or nodules/i);
        const excluded = [/O-RADS Category:|Malignancy Risk:/i];
        for (const text of required) await expect(result(page)).toContainText(text);
        for (const text of excluded) await expect(result(page)).not.toContainText(text);
        if (browserName === "chromium" && (next === "normal" || next === "unilocular" || next === "classic_benign")) {
          await checkReports(page, context, required, excluded);
        }
        if (olderPositive) {
          await choose(page, "us_ascites-none");
          await calculate(page);
          await expect(result(page)).toContainText(/earlier combined answer recorded ascites or nodules/i);
          await expect(result(page)).not.toContainText("O-RADS Category:");
          await choose(page, "us_peritoneal_nodules-none");
          await calculate(page);
          await expect(result(page)).toContainText(/separate assessments supersede the earlier combined entry/i);
          if (diagnosis) await expect(result(page)).toContainText(diagnosis);
          await expect(result(page)).not.toContainText(/O-RADS Category:|earlier combined answer recorded ascites or nodules/i);
        }
      });
    }

    test("same-lesion reclassification retains an unresolved exclusion and separate peritoneal care", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await separateFindings(page, "qualifying_other_cause", "unexplained");
      await choose(page, "us_finding-unilocular");
      await calculate(page);
      await checkReports(page, context, [
        /ectopic pregnancy/i, /clinical pathway/i, /ascites.*separate cause/i, /(?:evaluate|investigate|assess|review).*nodules/i,
      ], [/O-RADS Category:|Malignancy Risk:|Conditional cyst plan:|12 months|within 6 months/i, /referral to gynecologic oncologist/i]);
    });

    for (const resolution of ["diagnostic_corrected_applicable", "different_target_applicable"]) {
      test(`a prior ectopic diagnosis needs explicit ${resolution} before a diagnostic simple cyst can be graded`, async ({ page, context, browserName }) => {
        await simple(page, "premenopausal", "10", "");
        await identifyLesion(page, "1");
        await choose(page, "us_simple_applicability-ectopic");
        await choose(page, "us_finding-normal");
        await calculate(page);
        await expect(result(page)).toContainText(/ectopic pregnancy/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        if (resolution === "different_target_applicable") await identifyLesion(page, "2");
        await chooseSimpleCyst(page);
        await page.locator("#us_size").fill("10");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(/ectopic pregnancy/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        if (resolution === "different_target_applicable") {
          await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toHaveCount(0);
        }
        await choose(page, "us_simple_applicability-" + resolution);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 3 -");
        await expect(result(page)).toContainText(/ectopic pregnancy/i);
        await expect(result(page)).toContainText(/gynecologist.*within 6 months/i);
        if (resolution === "different_target_applicable" && browserName === "chromium") {
          await checkReports(page, context, [/O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy/i, /clinical pathway/i, /lesion #?2/i, /within 6 months/i], [/was explicitly corrected/i]);
        }
        await choose(page, "modality-mri");
        await choose(page, "study_complete-yes");
        await choose(page, "mri_finding-paraovarian");
        await choose(page, "peritoneal-none");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS MRI 2 -");
        await expect(result(page)).not.toContainText(/ectopic|earlier target assessment|ascites or nodules/i);
        await simple(page, "premenopausal", "8");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 2 -");
        await expect(result(page)).not.toContainText(/ectopic|earlier target assessment/i);
      });
    }

    test("correcting the same numbered cyst diameter retains reconciled eligibility", async ({ page }) => {
      await simple(page, "premenopausal", "8", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await separateFindings(page);
      await choose(page, "us_simple_applicability-diagnostic_corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2 -/i);
      await expect(result(page)).toContainText(/12 months/i);

      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_lesion_number")).toHaveValue("1");
      await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toBeChecked();
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 3 -/i);
      await expect(result(page)).toContainText(/explicitly corrected/i);
      await expect(result(page)).toContainText(/gynecologist evaluation.{0,100}within 6 months/i);
      await expect(result(page)).not.toContainText(/eligibility pending|12 months/i);
    });

    test("correcting the assessment for lesion one leaves the other excluded lesion's care open", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-pid");
      await identifyLesion(page, "1");
      await chooseSimpleCyst(page);
      await page.locator("#us_size").fill("10");
      await separateFindings(page);
      await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toBeVisible();
      await expect(page.locator("#us_simple_applicability-different_target_applicable")).toHaveCount(0);
      await choose(page, "us_simple_applicability-diagnostic_corrected_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy.{0,100}explicitly corrected/i,
        /lesion #?2.{0,100}pelvic inflammatory disease.{0,130}own clinical pathway/i, /within 6 months/i,
      ]);
    });

    test("a corrected exclusion stays resolved on the next lesion until the original diagnosis is re-entered", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10", "");
      const identify = number => identifyLesion(page, number);
      await identify("1");
      await choose(page, "us_simple_applicability-ectopic");
      await separateFindings(page);
      await choose(page, "us_simple_applicability-diagnostic_corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");

      await identify("2");
      await chooseSimpleCyst(page);
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toHaveCount(0);
      await choose(page, "us_simple_applicability-different_target_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy.{0,160}corrected/i,
        /lesion #?2/i, /within 6 months/i,
      ], [/address this earlier finding under its own clinical pathway/i]);

      await identify("1");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-ectopic");
      await calculate(page);
      await checkReports(page, context, [/not applicable/i, /ectopic pregnancy/i, /clinical pathway/i], [/O-RADS Category:/i]);
      await identify("2");
      await chooseSimpleCyst(page);
      await page.locator("#us_size").fill("10");
      await choose(page, "us_simple_applicability-different_target_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy.{0,160}own clinical pathway/i,
      ], [/ectopic pregnancy.{0,160}explicitly corrected/i]);
    });

    test("an unnumbered diameter correction keeps eligibility review on the same cyst", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10", "uncertain");
      await separateFindings(page);
      const correction = "#us_simple_applicability-diagnostic_corrected_applicable";
      await choose(page, correction.slice(1));
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");

      const diameter = page.locator("#us_size");
      await diameter.clear();
      await diameter.fill("8");
      await expect(page.locator(correction)).toBeVisible();
      await expect(page.locator("#us_simple_applicability-different_target_applicable")).toHaveCount(0);
      await expect(page.locator("#us_simple_morphology-confirmed_v2022_no_septa")).not.toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /pending/i, /Earlier lesion assessment:.{0,130}confirmed simple ovarian cyst.{0,40}10 cm/i,
        /Earlier lesion referral:.{0,170}gynecologist evaluation.{0,130}historical advice/i,
      ], [/O-RADS Category:|Malignancy Risk:|Separate lesion referral:|Conditional cyst plan:|within 6 months/i]);

      await choose(page, correction.slice(1));
      await confirmSimpleMorphology(page);
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2 - Almost Certainly Benign/i);
      await expect(result(page)).toContainText(/follow-up ultrasound in 12 months/i);
      await expect(result(page)).not.toContainText(/historical advice|within 6 months/i);
    });

    for (const action of ["assign_current", "new_target"]) {
      test(`numbering an unnumbered excluded target after reclassification with ${action}`, async ({ page }) => {
        await simple(page, "premenopausal", "10", "ectopic");
        await choose(page, "us_finding-normal");
        await page.locator("#us_first_lesion_number").fill("1");
        await choose(page, "us_first_lesion_action-" + action);
        await chooseSimpleCyst(page);
        await page.locator("#us_size").fill("10");
        await separateFindings(page);

        const sameTarget = action === "assign_current";
        const current = sameTarget ? "diagnostic_corrected_applicable" : "different_target_applicable";
        const other = sameTarget ? "different_target_applicable" : "diagnostic_corrected_applicable";
        await expect(page.locator("#us_simple_applicability-" + other)).toHaveCount(0);
        await choose(page, "us_simple_applicability-" + current);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 3 -");
        await expect(result(page)).toContainText(/ectopic pregnancy/i);
        await expect(result(page)).toContainText(sameTarget ? /corrected/i : /unnumbered.{0,150}clinical pathway/i);
      });
    }

    test("the 8 cm cyst plan stays conditional until the cause of observed nodules is determined", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page, "none", "unexplained");
      await calculate(page);
      await checkReports(page, context, [/category pending/i, /Morphology assessment:.{0,20}US 2.{0,65}morphology/i, /nodules.*no other identified cause/i, /(?:investigate|evaluate|clarify|review)/i, /Conditional cyst plan/i, /12 months/i], [/O-RADS Category:|Malignancy Risk:|referral to gynecologic oncologist/i]);
      await choose(page, "us_peritoneal_nodules-present_cause_uncertain");
      await calculate(page);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
      await expect(result(page)).toContainText(/cause is uncertain/i);
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText(/specialist.*review.*reconcile/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
      await choose(page, "us_peritoneal_nodules-other_cause");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await expect(result(page)).toContainText(/Separate peritoneal care:.*separate cause/i);
      await expect(result(page)).toContainText(/Management:.*follow-up ultrasound in 12 months/i);
      await expect(result(page)).not.toContainText("Conditional cyst plan:");
      await choose(page, "us_peritoneal_nodules-none");
      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await expect(result(page)).toContainText(/ascites.*no other identified cause/i);
      await expect(result(page)).toContainText(/(?:investigate|evaluate) other causes/i);
      await expect(result(page)).toContainText(/Conditional cyst plan/i);
    });

    test("10 cm simple cyst with qualifying unexplained nodules exports US 5 and oncology management", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await checkReports(page, context, [/O-RADS US 5 -/i, /nodules with no other identified cause/i, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i]);
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
    });

    const reassessment = /O-RADS US reassessment required/i;
    const withheldManagement = /O-RADS Category:|Malignancy Risk:|O-RADS US [0-5] -|Conditional cyst plan:|12 months|no routine imaging follow-up/i;
    const withheld = [withheldManagement, /within 6 months/i];
    const withheldDuringSolidReview = [withheldManagement, /within 6 months(?! if the lesion is not surgically excised)/i];
    const conditionalSmoothSolidCare = /Gynecologic oncology care:\s*If reassessment confirms a primarily solid lesion with a smooth outer contour, no broad or diffuse shadowing, intralesional CS 2[–-]3, and no qualifying ascites or peritoneal nodules, arrange evaluation by a gynecologist with gynecologic oncology consultation or by a gynecologic oncologist, and consider specialist ultrasound if available, MRI with an O-RADS MRI score, or imaging per gynecologic oncology protocol/i;
    const selectReclassified = async (page, finding) => {
      await choose(page, "us_finding-" + finding);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
    };

    for (const finding of ["normal", "classic_benign", "unilocular", "multilocular", "solid"]) {
      test(`changing the confirmed simple cyst to ${finding} requires reassessment and withholds its prior routine plan`, async ({ page, context, browserName }) => {
        await simple(page, "premenopausal", "8");
        await identifyLesion(page, "1");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 2 -");
        await expect(result(page)).toContainText(/12 months/i);

        await choose(page, "us_finding-" + finding);
        await expect(result(page)).toBeHidden();
        await expect(page.locator([
          "#us_size", 'label[for^="us_inner_wall-"]', 'label[for^="us_solid_component-"]',
          'label[for^="us_solid_contour-"]', 'label[for^="us_color_score-"]', 'label[for^="us_shadowing-"]',
        ].join(", ")).filter({ visible: true })).toHaveCount(0);
        await calculate(page);
        await expect(result(page)).toContainText(/pending|reassessment required/i);
        for (const pattern of withheld) await expect(result(page)).not.toContainText(pattern);

        await choose(page, "us_simple_applicability-diagnostic_adnexal");
        await calculate(page);
        const required = [reassessment, /(?:earlier|previous).{0,100}simple ovarian cyst.{0,170}8 cm/i, /assessed lesion number:\s*1/i,
          /no peritoneal fluid seen/i, /no peritoneal nodules seen/i];
        const withheldPlan = finding === "solid" ? withheldDuringSolidReview : withheld;
        if (finding === "solid") required.push(conditionalSmoothSolidCare);
        for (const pattern of required) await expect(result(page)).toContainText(pattern);
        for (const pattern of withheldPlan) await expect(result(page)).not.toContainText(pattern);
        if (browserName === "chromium" && ["unilocular", "solid"].includes(finding)) {
          await checkReports(page, context, required, withheldPlan);
        }
      });
    }

    test("reclassification preserves qualifying ascites, nodule attribution and actionable oncology care", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "qualifying_unexplained", "lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/gynecologic oncologist/i);

      await selectReclassified(page, "unilocular");
      await expect(page.locator("#us_ascites-qualifying_unexplained")).toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-lesion_attributed")).toBeChecked();
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /qualifying ascites.{0,90}no other identified cause/i, /nodules attributed on imaging to this adnexal lesion/i,
        /gynecologic oncology care:.{0,80}earlier assessment.{0,220}gynecologic oncology referral and protocol imaging/i,
      ], withheld);

      await choose(page, "us_ascites-none");
      await calculate(page);
      await expect(result(page)).toContainText(/nodules attributed on imaging to this adnexal lesion/i);
      await expect(result(page)).toContainText(/gynecologic oncology referral/i);
      for (const pattern of withheld) await expect(result(page)).not.toContainText(pattern);
    });

    async function restoreAssessment(page, values, bindDescriptors = false) {
      if (bindDescriptors) {
        await expect(page.locator("#us_simple_applicability-diagnostic_adnexal")).toBeChecked();
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US reassessment required/i);
      }
      // Previous scoped assessments can contain values the current form does not collect.
      await page.locator("#modality-us").evaluate((node, { values, bindDescriptors }) => {
        const key = Object.keys(node).find(name => name.startsWith("__reactFiber$"));
        for (let fiber = node[key]; fiber; fiber = fiber.return) {
          const app = fiber.memoizedProps?.value;
          const stamp = app?.vals?.us_scope_decision_target;
          if (app?.active !== "orads" || typeof app.batchUpdateFields !== "function") continue;
          if (bindDescriptors && !stamp?.diagnosticEligibility) continue;
          app.batchUpdateFields(bindDescriptors ? {
            ...values, us_scope_decision_target: { ...stamp, descriptors: { ...stamp.descriptors, ...values } },
          } : values);
          return;
        }
        throw new Error("Could not restore the earlier assessment");
      }, { values, bindDescriptors });
    }

    test("correcting an active PID exclusion retains earlier equivocal papillary oncology advice as history", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await restoreAssessment(page, {
        modality: "us",
        study_complete: "yes",
        us_finding: "unilocular",
        us_exam_context: true,
        us_solid_component: "papillae_threshold_equivocal",
        us_ascites: "none",
        us_peritoneal_nodules: "none",
        us_technical_scope_resolution: "",
        us_scope_decision_target: {
          lesion: null, finding: "unilocular", study: "yes", descriptors: { us_solid_component: "papillae_threshold_equivocal" },
          context: 1, diagnosticEligibility: true,
        },
        us_simple_applicability: "diagnostic_adnexal",
      });
      await calculate(page);
      await expect(result(page)).toContainText(/equivocal.{0,75}four/i);
      await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);

      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await choose(page, "us_simple_applicability-pid");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US not applicable/i);
      await expect(result(page)).toContainText(/recorded exclusion:.{0,120}pelvic inflammatory disease.{0,120}clinical pathway/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|explicitly corrected/i);

      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      await choose(page, "us_technical_scope_resolution-corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 0 - Incomplete/i);
      await expect(result(page)).toContainText(/Earlier lesion referral:.{0,180}gynecologic oncology referral and protocol imaging/i);

      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await choose(page, "us_simple_applicability-diagnostic_corrected_applicable");
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /pelvic inflammatory disease.{0,140}explicitly corrected/i,
        /Gynecologic oncology care:.{0,180}gynecologic oncology referral and protocol imaging.{0,180}equivocal.{0,60}four/i,
        /This is historical advice\. Reconcile it with the latest description/i,
      ], [...withheld, /O-RADS US not applicable|Recorded exclusion:/i]);
    });

    for (const shadowing of ["no", "broad_diffuse"]) {
      test(`reassessment of a restored smooth solid lesion respects shadowing ${shadowing}`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "8");
        await identifyLesion(page, "1");
        await separateFindings(page);
        await selectReclassified(page, "solid");
        await restoreAssessment(page, { us_solid_contour: "smooth", us_color_score: "lesion_2", us_shadowing: shadowing }, true);
        await calculate(page);
        const recorded = [reassessment, /assessed lesion number:\s*1/i, /no peritoneal fluid seen.{0,40}no peritoneal nodules seen/i];
        const care = shadowing === "no" ? conditionalSmoothSolidCare
          : /Management:(?:(?!Gynecologic oncology care:).){0,650}If reassessment confirms a primarily solid lesion with a smooth outer contour, intralesional CS 2[–-]3 with broad or diffuse shadowing, and no qualifying ascites or peritoneal nodules, arrange gynecologist evaluation, consider follow-up ultrasound within 6 months if the lesion is not surgically excised/i;
        const excluded = shadowing === "broad_diffuse"
          ? [...withheldDuringSolidReview, /Gynecologic oncology care:|oncology consultation|gynecologic oncology protocol/i] : withheld;
        await checkReports(page, context, [...recorded, care], excluded);
      });
    }

    test("a restored high-risk observation remains actionable without a new score", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await selectReclassified(page, "unilocular");
      await restoreAssessment(page, { us_solid_component: "papillae_4_plus_confirmed" }, true);
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /papillary projections/i, /gynecologic oncolog/i, /imaging.{0,90}protocol/i,
      ], withheld);
    });

    test("a restored papillary finding with a competing solid contour requires prompt reconciliation", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await selectReclassified(page, "unilocular");
      await restoreAssessment(page, { us_solid_component: "papillae_4_plus_confirmed", us_solid_contour: "smooth" }, true);
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /no peritoneal fluid seen/i, /no peritoneal nodules seen/i,
        /competing solid finding:.{0,220}promptly reconcile both observations/i,
        /gynecologic oncology care:\s*if reassessment confirms four or more true papillary projections in a unilocular cyst, promptly refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
      ], [...withheld, /the confirmed finding.{0,220}supports oncology care|referral to gynecologic oncologist\./i]);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /\bLesion:\s*Simple ovarian cyst 8 cm/i,
        /\bManagement:\s*Follow-up ultrasound in 12 months/i, /no peritoneal fluid seen/i, /no peritoneal nodules seen/i,
        /separate lesion referral:.{0,130}latest assessment of lesion #1 needs prompt reconciliation/i,
        /saved smooth solid-lesion outer contour conflicts with the cyst description/i,
        /if reassessment confirms four or more true papillary projections in a unilocular cyst, promptly refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
      ], [/O-RADS US 5 -|the confirmed finding.{0,160}supports oncology care|referral to gynecologic oncologist\./i]);
    });

    for (const [finding, name, descriptors, evidence] of [
      ["unilocular", "unassessed papillary count", { us_solid_component: "tissue_confirmed" }, "missing"],
      ["unilocular", "one to three true projections", { us_solid_component: "papillae_1_3_confirmed" }, "low"],
      ["unilocular", "assessed equivocal count", { us_solid_component: "papillae_threshold_equivocal" }, "high"],
      ["multilocular", "unassessed flow", { us_solid_component: "nonpapillary_confirmed" }, "missing"],
      ["multilocular", "unlocalized legacy flow", { us_solid_component: "nonpapillary_confirmed", us_color_score: "2" }, "missing"],
      ["multilocular", "localized color score 2", { us_solid_component: "nonpapillary_confirmed", us_color_score: "lesion_2" }, "low"],
      ["multilocular", "localized color score 3", { us_solid_component: "nonpapillary_confirmed", us_color_score: "lesion_3" }, "high"],
    ]) {
      test(`restored ${finding} morphology with ${name} gives the applicable care`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "8");
        await identifyLesion(page, "1");
        await separateFindings(page);
        await selectReclassified(page, finding);
        await restoreAssessment(page, descriptors, true);
        await calculate(page);
        const management = [];
        const excluded = [...withheld];
        if (evidence === "missing") {
          management.push(finding === "unilocular"
            ? /gynecologic oncology care:.{0,90}promptly confirm.{0,110}true papillary projections/i
            : /gynecologic oncology care:.{0,90}promptly confirm.{0,95}intralesional color score/i);
          management.push(finding === "unilocular"
            ? /if [^.]{0,110}(?:fewer than four|1[–-]3)[^.]{0,175}gynecologic oncology consultation/i
            : /if [^.]{0,110}(?:CS )?1[–-]2[^.]{0,175}gynecologic oncology consultation/i);
          management.push(finding === "unilocular"
            ? /if [^.]{0,110}four or more[^.]{0,175}refer[^.]{0,70}gynecologic oncolog[^.]{0,100}imag[^.]{0,55}protocol/i
            : /if [^.]{0,110}(?:CS )?3[–-]4[^.]{0,175}refer[^.]{0,70}gynecologic oncolog[^.]{0,100}imag[^.]{0,55}protocol/i);
          excluded.push(/the confirmed finding.{0,180}supports oncology care|referral to gynecologic oncologist\./i);
        } else if (evidence === "low") {
          management.push(/gynecologic oncology care:.{0,160}gynecologist with gynecologic oncology consultation/i);
          excluded.push(/promptly confirm|referral to gynecologic oncologist\./i);
        } else {
          management.push(/gynecologic oncology care:.{0,220}referral to gynecologic oncologist\. Imaging per gynecologic oncology protocol/i);
          management.push(finding === "unilocular" ? /equivocal.{0,90}four/i : /intralesional CS 3[–-]4/i);
          excluded.push(/promptly confirm/i);
        }
        await checkReports(page, context, [reassessment, ...management], excluded);
      });
    }

    for (const [colorName, savedColor] of [["blank Doppler", ""], ["unlocalized CS 2", "2"]]) {
      for (const [fluidName, ascites] of [["clear peritoneum", "none"], ["qualifying ascites", "qualifying_unexplained"]]) {
        test(`legacy solid tissue with ${colorName} and ${fluidName} keeps conditional action bound to its lesion`, async ({ page, context, browserName }) => {
          test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
          await simple(page, "premenopausal", "8");
          await identifyLesion(page, "1");
          await separateFindings(page, ascites, "none");
          await selectReclassified(page, "multilocular");
          await restoreAssessment(page, {
            us_solid_component: "solid",
            ...(savedColor && { us_color_score: savedColor }),
          }, true);
          await calculate(page);
          const conditionalCare = [
            /confirm that the recorded component is true solid tissue/i,
            /promptly confirm the intralesional color score and exclude flow in adjacent ovarian tissue/i,
          ];
          const scoreBranches = [
            /if true solid tissue is confirmed with intralesional CS 1[–-]2 and no independent high-risk finding is present, arrange evaluation.{0,90}gynecologic oncology consultation/i,
            /if reassessment confirms true solid tissue in a bi- or multilocular cyst with intralesional CS 3[–-]4, promptly refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
          ];
          const overlappingCare = [
            /if true solid tissue in a bi- or multilocular cyst is confirmed, arrange gynecologic oncology consultation/i,
            /if reassessment confirms O-RADS US 3[–-]5 morphology with unexplained qualifying ascites|referral to gynecologic oncologist\.|O-RADS US [45] -/i,
          ];
          if (ascites === "qualifying_unexplained") {
            conditionalCare.push(
              /the current finding of unexplained qualifying ascites takes precedence if reassessment confirms O-RADS US 3[–-]5 morphology, including (?:true cystic solid tissue|a cyst with a true solid component)/i,
              /in that case, promptly refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol without waiting for the intralesional color score/i,
            );
            overlappingCare.push(/gynecologic oncology consultation|if reassessment confirms[^.]{0,150}intralesional CS 3[–-]4/i);
          } else {
            conditionalCare.push(...scoreBranches);
            overlappingCare.push(/takes precedence|without waiting for the intralesional color score/i);
          }
          await checkReports(page, context, [
            reassessment, /assessed lesion number:\s*1/i,
            /Earlier solid component.{0,40}solid component present/i, /Gynecologic oncology care:/i, ...conditionalCare,
          ], [...withheld, ...overlappingCare]);

          await identifyLesion(page, "2");
          await chooseSimpleCyst(page);
          await choose(page, "us_simple_applicability-applicable");
          await page.locator("#us_size").fill("8");
          await calculate(page);
          const cystPlan = ascites === "qualifying_unexplained"
            ? /Conditional cyst plan:.{0,170}follow-up ultrasound in 12 months/i
            : /\bManagement:\s*Follow-up ultrasound in 12 months/i;
          await checkReports(page, context, [
            /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /\bLesion:\s*Simple ovarian cyst 8 cm/i, cystPlan,
            /Separate lesion referral:.{0,90}latest assessment of lesion #1 needs prompt reconciliation/i,
            ...conditionalCare,
          ], [/\bGynecologic oncology care:/i, ...overlappingCare]);
        });
      }
    }

    test("a compatible earlier adnexal designation leaves the first lesion's confirmed referral actionable", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-other_adnexal");
      await separateFindings(page);
      await selectReclassified(page, "unilocular");
      await restoreAssessment(page, { us_solid_component: "papillae_4_plus_confirmed" }, true);
      await calculate(page);
      await expect(result(page)).toContainText(/compatible with the current adnexal target/i);
      await expect(result(page)).toContainText(/gynecologic oncologist/i);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await page.locator("#us_size").fill("8");
      await choose(page, "us_simple_applicability-different_target_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /\bLesion:\s*Simple ovarian cyst 8 cm/i,
        /\bManagement:\s*Follow-up ultrasound in 12 months/i, /no peritoneal fluid seen/i, /no peritoneal nodules seen/i,
        /separate lesion referral:[^.]{0,150}lesion #1[^.]{0,210}gynecologic oncology referral and protocol imaging based on four or more true papillary projections/i,
      ], [/O-RADS US 5 -|Management:\s*Referral to gynecologic oncologist/i]);
    });

    test("same-target reassessment retains gynecology referral for the earlier 10 cm assessment", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 3 -/i);
      await expect(result(page)).toContainText(/gynecologist.*within 6 months/i);

      await selectReclassified(page, "solid");
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /earlier lesion assessment:.{0,120}simple ovarian cyst.{0,170}10 cm/i,
        /lesion referral:.{0,150}gynecolog/i,
      ], withheldDuringSolidReview);

      await identifyLesion(page, "2");
      await selectReclassified(page, "unilocular");
      await calculate(page);
      await expect(result(page)).toContainText(reassessment);
      await expect(result(page)).toContainText(/no peritoneal nodules seen/i);
      await expect(result(page)).toContainText(/separate lesion referral:.{0,130}latest assessment of lesion #1 needs prompt reconciliation/i);
      await expect(result(page)).toContainText(/gynecologist evaluation was indicated for this lesion.{0,145}this is historical advice/i);
      await expect(result(page)).toContainText(/assessed lesion number:\s*2/i);
      await expect(result(page)).toContainText(/Lesion:\s*Unilocular non-simple cyst/i);
      for (const label of ["Earlier lesion assessment:", "Lesion referral:"]) {
        await expect(result(page).getByText(label, { exact: true })).toHaveCount(0);
      }

      await identifyLesion(page, "1");
      await selectReclassified(page, "solid");
      await calculate(page);
      await expect(result(page)).toContainText(/assessed lesion number:\s*1/i);
      await expect(result(page)).toContainText(/lesion referral:.{0,150}gynecolog/i);
      for (const pattern of withheldDuringSolidReview) await expect(result(page)).not.toContainText(pattern);
    });

    test("a diameter-only correction preserves attributed nodules and oncology care for the same numbered cyst", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page, "1");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");

      await page.locator("#us_size").fill("10.1");
      await expect(page.locator("#us_lesion_number")).toHaveValue("1");
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await expect(page.locator("#us_simple_applicability-applicable")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 -/i, /assessed lesion number:\s*1/i, /simple ovarian cyst 10\.1 cm/i,
        /nodules attributed on imaging to this adnexal lesion/i, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i,
      ], [/category pending|Conditional cyst plan:|12 months|within 6 months/i]);

      await page.locator("#us_size").fill("8");
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await calculate(page);
      await expect(result(page)).toContainText(/category pending/i);
      await expect(result(page)).toContainText(/nodules attributed on imaging to this adnexal lesion/i);
      await expect(result(page)).toContainText(/specialist.*review/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:|O-RADS US 5 -/i);
    });

    test("an incomplete size edit on lesion one preserves its latest nodule reconciliation for lesion two", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");

      const diameter = page.locator("#us_size");
      await diameter.fill("8");
      await calculate(page);
      await expect(result(page)).toContainText(/category pending/i);
      await expect(result(page)).toContainText(/specialist clinical and imaging review/i);

      await diameter.clear();
      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await diameter.fill("8");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i,
        /peritoneal nodules attributed on imaging to lesion #1/i,
        /Separate lesion referral:(?:(?!Guideline:).){0,500}earlier recorded finding was confirmed simple ovarian cyst.{0,40}8 cm.{0,100}arrange specialist clinical and imaging review for lesion #1 to reconcile its benign-appearing simple ovarian cyst morphology with the peritoneal nodules attributed to it on imaging/i,
        /follow-up ultrasound in 12 months/i,
      ], [/O-RADS US 5 -|gynecologic oncology referral|within 6 months/i]);
    });

    test("assessment of a second cyst retains the first lesion's oncology care established by ascites", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page, "qualifying_unexplained", "none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await expect(page.locator("#us_ascites-qualifying_unexplained")).toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-none")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /simple ovarian cyst 8 cm/i,
        /qualifying ascites.{0,90}no other identified cause/i, /no peritoneal nodules seen/i,
        /separate lesion referral:.{0,120}earlier assessment of lesion #1.{0,120}gynecologic oncology referral and protocol imaging/i,
      ], [/O-RADS US 5 -|Referral to gynecologic oncologist\./i]);

      await choose(page, "us_ascites-qualifying_other_cause");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /simple ovarian cyst 8 cm/i,
        /qualifying ascites with a confirmed separate cause/i, /follow-up ultrasound in 12 months/i,
        /separate lesion referral:.{0,120}earlier assessment of lesion #1 supported gynecologist evaluation/i,
      ], [/O-RADS US 5 -|gynecologic oncolog|protocol imaging/i]);
    });

    for (const [priorNodules, priorGrade] of [["none", 3], ["unexplained", 5]]) {
      test(`new qualifying ascites updates lesion #1's earlier US ${priorGrade} referral while assessing lesion #2`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "10");
        await identifyLesion(page, "1");
        await separateFindings(page, "none", priorNodules);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${priorGrade} -`);

        await identifyLesion(page, "2");
        await chooseSimpleCyst(page);
        await choose(page, "us_simple_applicability-applicable");
        await page.locator("#us_size").fill("8");
        await choose(page, "us_ascites-qualifying_unexplained");
        if (priorNodules === "unexplained") await choose(page, "us_peritoneal_nodules-other_cause");
        await calculate(page);
        const currentCyst = [/O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i,
          /\bLesion:\s*Simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i];
        const noduleObservation = priorNodules === "unexplained" ? /peritoneal nodules with a confirmed separate cause/i : /no peritoneal nodules seen/i;
        const currentAscitesReferral = /separate lesion referral:[^.]{0,150}lesion #1 and the current finding of unexplained qualifying ascites support gynecologic oncology referral and protocol imaging/i;
        await checkReports(page, context, [
          ...currentCyst, /Conditional cyst plan:.{0,160}follow-up ultrasound in 12 months/i,
          /qualifying ascites with no other identified cause/i, noduleObservation, currentAscitesReferral,
        ], [/O-RADS Category:\s*O-RADS US 5 -|Management:\s*Referral to gynecologic oncologist/i]);

        await choose(page, "us_ascites-qualifying_other_cause");
        await calculate(page);
        for (const item of currentCyst) await expect(result(page)).toContainText(item);
        await expect(result(page)).toContainText(/separate lesion referral:[^.]{0,130}lesion #1[^.]{0,90}gynecologist evaluation/i);
        await expect(result(page)).not.toContainText(currentAscitesReferral);
      });
    }

    test("late ascites requires reconciliation before escalating the separate referral for a reclassified lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 3 -/i);

      await selectReclassified(page, "normal");
      await calculate(page);
      await expect(result(page)).toContainText(reassessment);
      await expect(result(page)).toContainText(/lesion referral:.{0,180}gynecologist evaluation/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|within 6 months/i);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /\bLesion:\s*Simple ovarian cyst 8 cm/i,
        /Qualifying ascites with no other identified cause/i, /Conditional cyst plan:.{0,160}follow-up ultrasound in 12 months/i,
        /\bManagement:\s*Investigate other causes of the unexplained ascites/i,
        /separate lesion referral:.{0,130}latest assessment of lesion #1 needs prompt reconciliation/i,
        /latest recorded (?:finding|description):.{0,100}normal ovary.{0,40}physiologic/i,
        /gynecologist evaluation was indicated for this lesion.{0,145}10 cm\. This is historical advice/i,
        /evaluate the current finding of unexplained qualifying ascites separately\. If reassessment confirms O-RADS US 3–5 morphology, refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
      ], [/O-RADS US 5 -|current finding of unexplained qualifying ascites support gynecologic oncology referral|referral to gynecologic oncologist\.|within 6 months/i]);
    });

    for (const [ascites, grade, invalidSize] of [["none", 3, ""], ["qualifying_unexplained", 5, "0"]]) {
      test(`a numbered cyst keeps its earlier US ${grade} referral after an invalid diameter and reclassification`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "10");
        await identifyLesion(page, "1");
        await separateFindings(page, ascites, "none");
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${grade} -`);

        const diameter = page.locator("#us_size");
        await diameter.clear();
        await diameter.fill("8");
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US 2 - Almost Certainly Benign/i);
        await expect(result(page)).toContainText(/follow-up ultrasound in 12 months/i);
        await expect(result(page)).not.toContainText(/within 6 months|referral to gynecologic oncologist|historical advice/i);

        await diameter.fill("10");
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${grade} -`);
        await diameter.fill(invalidSize);
        await calculate(page);
        await expect(result(page)).toContainText(/final O-RADS US category pending/i);
        await expect(result(page)).toContainText(/earlier lesion referral:/i);
        await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:|within 6 months/i);

        await selectReclassified(page, "solid");
        await calculate(page);
        const earlierReferral = grade === 3
          ? /Lesion referral:\s*Gynecologist evaluation was indicated.{0,140}10 cm\. This is historical advice/i
          : /Gynecologic oncology care:.{0,190}gynecologic oncology referral and protocol imaging.{0,130}This is historical advice/i;
        await checkReports(page, context, [
          reassessment, /assessed lesion number:\s*1/i, /\bLesion:\s*Solid lesion/i,
          /earlier lesion assessment:.{0,140}confirmed simple ovarian cyst.{0,40}10 cm/i,
          earlierReferral, /reconcile it with the latest description/i,
        ], grade === 3 ? withheldDuringSolidReview : withheld);
      });
    }

    test("withdrawing ascites keeps prior gynecology separate from conditional care for new nodules", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page, "qualifying_unexplained", "none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");

      await page.locator("#us_size").clear();
      await separateFindings(page, "none", "unexplained");
      await selectReclassified(page, "solid");
      await calculate(page);
      await checkReports(page, context, [
        reassessment, /assessed lesion number:\s*1/i, /No peritoneal fluid seen/i,
        /Earlier lesion assessment:.{0,130}confirmed simple ovarian cyst.{0,40}10 cm/i,
        /Lesion referral:\s*Gynecologist evaluation was indicated.{0,150}historical advice/i,
        /Gynecologic oncology care:\s*If reassessment confirms O-RADS US 3[–-]5 morphology with unexplained peritoneal nodules, refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
      ], [...withheld, /unexplained qualifying ascites|supported gynecologic oncology referral|Referral to gynecologic oncologist\./i]);
    });

    test("entering an unnumbered cyst diameter preserves nodules already attributed to a numbered lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page, "1");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/i);

      await page.locator("#us_lesion_number").clear();
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await expect(page.locator("#us_nodule_target")).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).toContainText(/nodules attributed on imaging to lesion #1/i);
      await page.locator("#us_size").fill("8");
      await calculate(page);
      await checkReports(page, context, [
        /final O-RADS US category pending/i, /\bLesion:\s*Simple ovarian cyst 8 cm/i,
        /nodules attributed on imaging to lesion #1\. Reconfirm the currently assessed lesion and its relationship to the nodules/i,
        /separate lesion referral:[^.]{0,150}lesion #1[^.]{0,220}peritoneal nodules attributed on imaging to lesion #1 support gynecologic oncology referral and protocol imaging/i,
      ], [/O-RADS Category:|O-RADS US 5 -|Malignancy Risk:|assessed lesion number:|Management:\s*Referral to gynecologic oncologist/i]);

      await identifyLesion(page, "2");
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 2 -.{0,70}lesion #2/i);
      await expect(result(page)).toContainText(/nodules attributed on imaging to lesion #1/i);

      await identifyLesion(page, "1");
      await chooseSimpleCyst(page);
      await page.locator("#us_size").fill("10");
      await choose(page, "us_simple_applicability-applicable");
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/i);
      await expect(result(page)).toContainText(/nodules attributed on imaging to this adnexal lesion \(lesion #1\)/i);
    });

    test("an occupied lesion number cannot attach its nodules to a separate unnumbered cyst", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "11");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page, "1");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/i);

      await page.locator("#us_lesion_number").clear();
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("10");
      await page.locator("#us_first_lesion_number").fill("1");
      await expect(page.getByText(/lesion #1 is already in use/i)).toBeVisible();
      await expect(page.locator('label[for="us_first_lesion_action-assign_current"]')).toHaveCount(0);
      const returnToFirst = page.locator('label[for="us_first_lesion_action-new_target"]');
      await expect(returnToFirst).toContainText(/return to the earlier lesion.{0,50}clear the current lesion/i);
      await calculate(page);
      await checkReports(page, context, [
        /final O-RADS US category pending/i, /\bLesion:\s*Simple ovarian cyst 10 cm/i,
        /nodules attributed on imaging to lesion #1/i, /separate lesion referral:[^.]{0,150}lesion #1[^.]{0,230}gynecologic oncology referral and protocol imaging/i,
      ], [/O-RADS Category:|O-RADS US 5 -|Malignancy Risk:|assessed lesion number:|Management:\s*Referral to gynecologic oncologist/i]);

      await returnToFirst.click();
      await expect(page.locator("#us_lesion_number")).toHaveValue("1");
      await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
      await chooseSimpleCyst(page);
      await expect(page.locator("#us_size")).toHaveValue("");
      await expect(page.locator("#us_nodule_target")).toHaveValue("1");
      await page.locator("#us_size").fill("11");
      await choose(page, "us_simple_applicability-applicable");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/i);
      await expect(result(page)).toContainText(/\bLesion:\s*Simple ovarian cyst 11 cm/i);
    });

    test("confirming the source of unexplained nodules retains that lesion's established oncology care", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page, "none", "unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      const currentCyst = [/O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i,
        /simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i];
      const separateOncology = /separate lesion referral:.{0,220}lesion #1 and the current finding of peritoneal nodules attributed on imaging to lesion #1 support gynecologic oncology referral and protocol imaging/i;
      const separateGynecology = /separate lesion referral:.{0,160}earlier assessment of lesion #1 supported gynecologist evaluation/i;
      await checkReports(page, context, [
        ...currentCyst, /nodules attributed on imaging to lesion #1/i, separateOncology,
      ], [/O-RADS US 5 -|referral to gynecologic oncologist\./i]);

      await page.locator("#us_nodule_target").fill("3");
      await calculate(page);
      await checkReports(page, context, [
        ...currentCyst, /nodules attributed on imaging to lesion #3/i, separateGynecology,
      ], [/O-RADS US 5 -|gynecologic oncology referral|protocol imaging/i]);

      await choose(page, "us_peritoneal_nodules-other_cause");
      await calculate(page);
      await checkReports(page, context, [
        ...currentCyst, /peritoneal nodules with a confirmed separate cause/i, separateGynecology,
      ], [/O-RADS US 5 -|gynecologic oncology referral|protocol imaging/i]);
    });

    test("technical reassessment does not report a prior nodule attribution as current", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");

      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i,
        /Historical recommendation:.{0,100}lesion #1.{0,140}based on peritoneal nodules attributed on imaging to lesion #1/i,
        /Earlier lesion reassessment:.{0,60}evaluate unexplained peritoneal nodules/i,
      ], [/current finding of peritoneal nodules attributed on imaging|Documented prior referral:|O-RADS US 5 -/i]);
    });

    for (const target of ["ovarian", "expected_ovary"]) {
      test(`technical ${target} keeps an earlier numbered oncology referral with the right target`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "10");
        await identifyLesion(page, "1");
        await separateFindings(page, "none", "unexplained");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 5 -");
        await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);

        await choose(page, "study_complete-us_simple_technical");
        await choose(page, "us_simple_applicability-technical_" + target);
        await calculate(page);
        const incomplete = [/O-RADS US 0 - Incomplete/i, /repeat ultrasound or MRI/i];
        const noDiagnosticGrade = /O-RADS US 5 -|Malignancy Risk:|within 6 months|12 months/i;
        if (target === "expected_ovary") {
          await checkReports(page, context, [
            ...incomplete, /Technical target:.{0,120}expected.{0,80}(?:unseen|not (?:be )?seen|not visualized)/i,
            /nodules with no other identified cause/i,
            /Separate lesion referral:.{0,220}lesion #1.{0,220}gynecologic oncology referral and protocol imaging/i,
          ], [noDiagnosticGrade, /Assessed lesion number:|Earlier lesion referral:/i]);
          return;
        }

        const sameLesion = [...incomplete, /assessed lesion number:\s*1/i, /Technical target:\s*Ovarian lesion/i,
          /earlier (?:diagnostic|lesion) assessment:.{0,150}confirmed simple ovarian cyst.{0,60}10 cm/i];
        await checkReports(page, context, [
          ...sameLesion, /nodules with no other identified cause/i,
          /earlier lesion referral:.{0,220}current finding of unexplained peritoneal nodules support gynecologic oncology referral and protocol imaging.{0,200}(?:reconcile|review)/i,
        ], [noDiagnosticGrade, /Separate lesion referral:/i]);

        await choose(page, "us_peritoneal_nodules-other_cause");
        await calculate(page);
        await checkReports(page, context, [
          ...sameLesion, /nodules with a confirmed separate cause/i,
          /earlier lesion referral:.{0,160}gynecologist evaluation/i,
          /Historical recommendation:.{0,90}lesion #1.{0,70}gynecologic oncology referral and protocol imaging based on unexplained peritoneal nodules/i,
        ], [noDiagnosticGrade, /current finding of unexplained peritoneal nodules|documented prior referral:/i]);
      });
    }

    for (const [target, anatomy] of [
      ["ovarian", /Technical target:\s*Ovarian lesion/i],
      ["tubal", /Technical target:\s*Fallopian[ -]tube lesion/i],
      ["paraovarian", /Technical target:\s*Paraovarian cyst/i],
    ]) {
      test(`technical ${target} target correctly attributes the earlier unnumbered ovarian referral`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "12");
        await separateFindings(page, "qualifying_unexplained", "none");
        await calculate(page);
        await expect(result(page)).toContainText(/O-RADS US 5 -/i);
        await expect(result(page)).not.toContainText(/assessed lesion number:/i);

        await choose(page, "study_complete-us_simple_technical");
        await choose(page, "us_simple_applicability-technical_" + target);
        await calculate(page);
        const excluded = [/O-RADS US 5 -|Malignancy Risk:|assessed lesion number:/i];
        const earlier = target === "ovarian" ? [
          /Earlier lesion assessment:.{0,100}confirmed simple ovarian cyst.{0,40}12 cm/i,
          /Earlier lesion referral:.{0,180}current finding of unexplained qualifying ascites support gynecologic oncology referral and protocol imaging/i,
          /reconcile the earlier recommendation with the current technical limitations/i,
        ] : [
          /Separate lesion referral:.{0,90}earlier unnumbered lesion.{0,120}confirmed simple ovarian cyst.{0,40}12 cm/i,
          /current finding of unexplained qualifying ascites support gynecologic oncology referral and protocol imaging/i,
        ];
        if (target === "ovarian") excluded.push(/Separate lesion referral:/i);
        else excluded.push(/Earlier lesion assessment:|Earlier lesion referral:/i);
        await checkReports(page, context, [/O-RADS US 0 - Incomplete/i, anatomy, /repeat ultrasound or MRI/i, ...earlier], excluded);
      });
    }

    test("an unnumbered cyst's established oncology referral survives starting a distinct numbered lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "qualifying_unexplained", "none");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/i);
      await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);
      await expect(result(page)).not.toContainText(/assessed lesion number:/i);

      await page.locator("#us_first_lesion_number").fill("2");
      await choose(page, "us_first_lesion_action-new_target");
      await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 - Almost Certainly Benign/i, /assessed lesion number:\s*2/i, /simple ovarian cyst 8 cm/i,
        /qualifying ascites.{0,90}no other identified cause/i, /no peritoneal nodules seen/i,
        /separate lesion referral:.{0,120}earlier unnumbered (?:lesion|target).{0,140}10 cm.{0,160}gynecologic oncology referral and protocol imaging/i,
      ], [/O-RADS US 5 -|referral to gynecologic oncologist\./i]);
    });

    for (const action of ["assign_current", "new_target"]) {
      test(`numbering an existing unnumbered cyst requires explicit ${action} intent`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "10");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(/Simple ovarian cyst 10 cm/i);
        await page.locator("#us_first_lesion_number").fill("2");
        await calculate(page);
        await expect(result(page)).not.toContainText(/Assessed lesion number:\s*2/i);
        await choose(page, "us_first_lesion_action-" + action);

        if (action === "assign_current") {
          await expect(page.locator("#us_size")).toHaveValue("10");
          await expect(page.locator("#us_simple_applicability-applicable")).toBeChecked();
          await calculate(page);
          await checkReports(page, context, [/O-RADS US 3 -/, /Assessed lesion number:\s*2/i, /Simple ovarian cyst 10 cm/i]);
        } else {
          await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
          await expect(page.locator("#us_ascites-none")).toBeChecked();
          await expect(page.locator("#us_peritoneal_nodules-none")).toBeChecked();
          await chooseSimpleCyst(page);
          await expect(page.locator("#us_size")).toHaveValue("");
          await expect(page.locator("#us_simple_applicability-applicable")).not.toBeChecked();
          await page.locator("#us_size").fill("8");
          await calculate(page);
          await expect(result(page)).not.toContainText(/O-RADS Category:|\bLesion:\s*Simple ovarian cyst 10 cm/i);
          await choose(page, "us_simple_applicability-applicable");
          await calculate(page);
          await checkReports(page, context, [
            /O-RADS US 2 -/, /Assessed lesion number:\s*2/i, /Simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i,
          ], [/\bLesion:\s*Simple ovarian cyst 10 cm/i]);
        }
      });
    }

    test("a clarified combined entry follows the current ascites and morphology assessment", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-premenopausal");
      await recordLegacyCombinedFinding(page);
      await choose(page, "us_finding-classic_benign");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await separateFindings(page, "qualifying_unexplained", "none");
      await calculate(page);
      await checkReports(page, context, [
        /US 2 - Almost Certainly Benign/i, /investigate other causes.*ascites/i,
        /conditional cyst plan:.*12 months/i,
      ], [/US 5|retain the earlier referral|referral to gynecologic oncologist/i]);
      await page.locator("#us_size").fill("10");
      await confirmSimpleMorphology(page);
      await choose(page, "us_simple_applicability-applicable");
      await calculate(page);
      await checkReports(page, context, [/O-RADS US 5 - High Risk/, /referral to gynecologic oncologist/i], [/legacy high-risk alert/i]);
    });

    test("numbered nodule attribution clarifies an unverified combined finding", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-premenopausal");
      await recordLegacyCombinedFinding(page);
      await choose(page, "us_finding-classic_benign");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await separateFindings(page, "none", "lesion_attributed");
      await identifyLesion(page, "1");
      await calculate(page);
      await expect(result(page)).toContainText(unverifiedCombinedReview);
      await expect(result(page)).not.toContainText(/Documented prior referral:|legacy high-risk alert:|retain the earlier referral/i);

      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      await expect(result(page)).toContainText(/specialist clinical and imaging review/i);
      await expect(result(page)).not.toContainText(/legacy high-risk alert/i);
      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_classic_peritoneal_review")).toContainText(/attributed to lesion #1/i);
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 - Low Risk \(lesion #2\)/i, /gynecologist evaluation.*within 6 months/i,
        /arrange specialist clinical and imaging review for lesion #1/i,
        /earlier combined finding review:.*attributed to lesion #1/i,
      ], [/Documented prior referral:|legacy high-risk alert|retain the earlier referral/i]);
      await choose(page, "us_ascites-uncertain");
      await calculate(page);
      await expect(result(page)).toContainText(unverifiedCombinedReview);
      await expect(result(page)).not.toContainText(/Documented prior referral:|legacy high-risk alert:|retain the earlier referral/i);

      await choose(page, "us_ascites-none");
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_expected_ovary");
      await calculate(page);
      await expect(result(page)).not.toContainText(/legacy high-risk alert/i);
      await choose(page, "us_peritoneal_nodules-uncertain");
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await expect(page.locator("#us_nodule_target")).toBeVisible();
      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/i, /expected.*ovary/i,
        /nodules attributed on imaging to lesion #1/i, /specialist clinical and imaging review for lesion #1/i,
      ], [/Documented prior referral:|legacy high-risk alert|retain the earlier referral/i]);
    });

    test("a restored intermediate-risk lesion keeps its management options when a simple cyst is assessed next", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await selectReclassified(page, "unilocular");
      await restoreAssessment(page, { us_solid_component: "papillae_1_3_confirmed" }, true);
      await calculate(page);
      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 -/, /assessed lesion number: 2/i, /follow-up ultrasound in 12 months/i,
        /separate lesion referral:.*lesion #1.*gynecologist with gynecologic oncology consultation or by a gynecologic oncologist/i,
        /specialist ultrasound if available, MRI with an O-RADS MRI score, or imaging per gynecologic oncology protocol/i,
      ]);
    });

    test("a limited study separates an existing oncology referral from a new peritoneal finding", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page, "qualifying_unexplained", "none");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 - High Risk/);
      await choose(page, "study_complete-us_simple_technical");
      await choose(page, "us_simple_applicability-technical_ovarian");
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 0 - Incomplete/, /repeat ultrasound or MRI/i,
        /current finding of unexplained qualifying ascites support gynecologic oncology referral/i,
        /promptly evaluate peritoneal nodules attributed on imaging to lesion #1.*if reassessment confirms/i,
      ], [/ascites and peritoneal nodules.*support gynecologic oncology referral/i]);
    });

    for (const [target, name, technicalTarget, priorPlan] of [
      ["technical_tubal", "numbered tubal lesion", /Technical target:\s*Fallopian[ -]tube lesion/i,
        /Separate lesion follow-up:\s*(?=.{0,240}lesion #1\b)(?=.{0,240}O-RADS US 0\b)(?=.{0,240}repeat ultrasound or MRI)\S/i],
      ["technical_expected_ovary", "expected unseen ovary", /Technical target:\s*An ovary expected.{0,115}could not be seen/i,
        /Separate lesion follow-up:\s*(?=.{0,240}earlier expected unseen ovary)(?=.{0,240}O-RADS US 0\b)(?=.{0,240}repeat ultrasound or MRI)\S/i],
    ]) {
      test("standalone technical assessment for the " + name + " retains its own imaging plan when a distinct simple cyst is assessed", async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        const numbered = target === "technical_tubal";
        await choose(page, "modality-us");
        await choose(page, "study_complete-us_simple_technical");
        if (numbered) await identifyLesion(page, "1");
        await choose(page, "us_simple_applicability-" + target);
        await separateFindings(page);
        await calculate(page);
        const noNumberedLesion = /Assessed lesion number:/i;
        const repeat = /repeat ultrasound or MRI/i;
        await checkReports(page, context, [
          /O-RADS US 0 - Incomplete/i, technicalTarget,
          /Management:\s*Technical limitations prevented assessment of the target\. Repeat ultrasound or MRI/i,
          ...(numbered ? [/Assessed lesion number:\s*1/i] : []),
        ], [/Separate lesion follow-up:|Malignancy Risk:/i, ...(!numbered ? [noNumberedLesion] : [])]);

        if (numbered) await identifyLesion(page, "2");
        else {
          await page.locator("#us_first_lesion_number").fill("2");
          await expect(page.locator('label[for="us_first_lesion_action-assign_current"]')).toHaveCount(0);
          await choose(page, "us_first_lesion_action-new_target");
        }

        const secondCyst = [
          /O-RADS US 2 - Almost Certainly Benign/i, /Assessed lesion number:\s*2/i,
          /Simple ovarian cyst 3 cm/i, /Management:\s*No routine imaging follow-up/i,
        ];
        const noTransfer = [
          /O-RADS Category:\s*O-RADS US 0|Technical target:|Earlier lesion assessment:/i,
          /Separate lesion follow-up:\s*For lesion #2.{0,140}repeat ultrasound or MRI/i,
        ];
        await simple(page, "postmenopausal", "3");
        await calculate(page);
        await checkReports(page, context, [...secondCyst, priorPlan], noTransfer);

        if (numbered) {
          await identifyLesion(page, "1");
          await choose(page, "us_finding-classic_benign");
          await choose(page, "us_classic_subtype-hydrosalpinx");
          await choose(page, "us_classic_confidence-typical");
          await confirmClassicScope(page);
          await calculate(page);
          await checkReports(page, context, [
            /O-RADS US 2 - Almost Certainly Benign/i, /Assessed lesion number:\s*1/i,
            /Hydrosalpinx/i, /Management:\s*No imaging follow-up needed/i,
          ], [repeat, /Technical target:/i]);

          await identifyLesion(page, "2");
          await simple(page, "postmenopausal", "3");
          await calculate(page);
          await checkReports(page, context, secondCyst, [...noTransfer, repeat]);
        }
      });
    }

    test("same target revision clears the expected unseen ovary repeat plan only after diagnostic confirmation", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      const repeat = /repeat ultrasound or MRI/i;
      const confirmedCyst = [
        /O-RADS US 2 - Almost Certainly Benign/i, /Simple ovarian cyst 3 cm/i,
        /Management:\s*No routine imaging follow-up/i,
      ];

      async function beginExpectedOvaryReassessment(reportPage, link) {
        await choose(reportPage, "modality-us");
        await choose(reportPage, "study_complete-us_simple_technical");
        await choose(reportPage, "us_simple_applicability-technical_expected_ovary");
        await separateFindings(reportPage);
        await calculate(reportPage);
        await checkReports(reportPage, context, [
          /O-RADS US 0 - Incomplete/i, /Technical target:\s*An ovary expected/i, repeat,
        ], [/Assessed lesion number:|Malignancy Risk:/i]);

        await choose(reportPage, "study_complete-yes");
        await choose(reportPage, "us_expected_ovary_link-" + link);
        await chooseSimpleCyst(reportPage, "");
        await choose(reportPage, "us_menopausal-postmenopausal");
        await reportPage.locator("#us_size").fill("3");
        await choose(reportPage, "us_simple_applicability-applicable");
      }

      await beginExpectedOvaryReassessment(page, "same_ovary");
      await calculate(page);
      await checkReports(page, context, [/category pending/i, repeat], [/O-RADS Category:|Malignancy Risk:/i]);
      await confirmSimpleMorphology(page);
      await calculate(page);
      await checkReports(page, context, confirmedCyst, [repeat, /Technical target:|O-RADS Category:\s*O-RADS US 0/i]);

      const different = await context.newPage();
      await navigateToCalculator(different, "ACR O-RADS");
      await beginExpectedOvaryReassessment(different, "different_target");
      await confirmSimpleMorphology(different);
      await calculate(different);
      await checkReports(different, context, [
        ...confirmedCyst,
        /Separate lesion follow-up:\s*(?=.{0,240}earlier expected unseen ovary)(?=.{0,240}O-RADS US 0\b)(?=.{0,240}repeat ultrasound or MRI)\S/i,
      ], [/O-RADS Category:\s*O-RADS US 0|Technical target:|Management:\s*Technical limitations/i]);
    });

    for (const firstSize of ["8", "10"]) {
      test(`technical reassessment of a ${firstSize} cm cyst suspends its plan when moving to a second lesion`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", firstSize);
        await identifyLesion(page, "1");
        await separateFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(firstSize === "8" ? /12 months/i : /within 6 months/i);
        await choose(page, "study_complete-us_simple_technical");
        await choose(page, "us_simple_applicability-technical_ovarian");
        await calculate(page);
        await expect(result(page)).toContainText(/US 0 - Incomplete/i);
        if (firstSize === "10") {
          await choose(page, "us_ascites-qualifying_unexplained");
          await calculate(page);
          await checkReports(page, context, [
            /O-RADS US 0 - Incomplete/i, /repeat ultrasound or MRI/i,
            /gynecologist evaluation.*historical advice/i,
            /if reassessment confirms.*US 3.*refer.*gynecologic oncologist/i,
          ], [/support gynecologic oncology referral|within 6 months/i]);
          await choose(page, "us_ascites-none");
        }
        await identifyLesion(page, "2");
        await choose(page, "study_complete-yes");
        await chooseSimpleCyst(page);
        await choose(page, "us_simple_applicability-applicable");
        await page.locator("#us_size").fill(firstSize === "8" ? "10" : "8");
        await choose(page, "us_ascites-qualifying_unexplained");
        await calculate(page);
        const repeat = /lesion #1.*technical.*repeat ultrasound or MRI/i;
        if (firstSize === "8") {
          await checkReports(page, context, [
            /O-RADS US 5 - High Risk/, /Management: Referral to gynecologic oncologist/i, repeat,
          ], [/12 months/i]);
        } else {
          await checkReports(page, context, [
            /O-RADS US 2 -/, /assessed lesion number: 2/i, /conditional cyst plan:.*12 months/i, repeat,
            /lesion #1.*gynecologist evaluation.*historical advice/i,
            /if reassessment confirms.*US 3.*refer.*gynecologic oncologist/i,
          ], [/support gynecologic oncology referral|within 6 months/i]);
        }
      });
    }

    test("a lower-risk first cyst keeps its own surveillance when a larger cyst is assessed next", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText(/12 months/i);
      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("10");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/, /assessed lesion number: 2/i, /gynecologist evaluation.*within 6 months/i,
        /lesion #1.*8 cm.*independent.*follow-up ultrasound in 12 months/i,
      ]);
      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 - High Risk/, /Management: Referral to gynecologic oncologist/i,
        /separate lesion follow-up:.*lesion #1.*8 cm.*only if.*independent.*after.*peritoneal.*follow-up ultrasound in 12 months/i,
      ], [/Management: Follow-up ultrasound in 12 months/i]);
      await choose(page, "us_ascites-none");
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      await expect(result(page)).toContainText(/specialist clinical and imaging review for lesion #1/i);
      await expect(result(page)).not.toContainText(/follow-up ultrasound in 12 months/i);
    });

    test("a lower-risk second cyst does not replace the exam management plan", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/gynecologist evaluation.{0,100}within 6 months/i);

      await identifyLesion(page, "2");
      await chooseSimpleCyst(page);
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await expect(page.locator("#us_ascites-none")).toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-none")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 -/, /Assessed lesion number:\s*2/i, /Simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i,
        /each eligible lesion.s own score and plan/i, /overall management by the lesion with the highest O-RADS US score/i,
        /separate lesion referral:.*lesion #1 supported gynecologist evaluation.*if lesion #1 remains US 3 after reassessment and is not surgically excised, consider follow-up ultrasound within 6 months/i,
      ]);
    });

    for (const [size, grade, plan] of [
      ["8", 2, /follow-up ultrasound in 12 months/i],
      ["10", 3, /gynecologist evaluation.{0,100}within 6 months/i],
    ]) {
      test(`a ${size} cm simple cyst retains its own plan when nodules belong to a different lesion`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", size);
        await separateFindings(page, "none", "lesion_attributed");
        await matchNodulesToTarget(page, "1");
        await page.locator("#us_size").fill(size);
        await choose(page, "us_menopausal-postmenopausal");
        await expect(page.locator("#us_nodule_target")).toHaveValue("1");
        await calculate(page);
        if (grade === 3) await expect(result(page)).toContainText("O-RADS US 5 -");
        else await expect(result(page)).toContainText(/specialist.*review/i);

        await identifyLesion(page, "2");
        await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
        await chooseSimpleCyst(page);
        await choose(page, "us_simple_applicability-applicable");
        await page.locator("#us_size").fill(size);
        await expect(page.locator("#us_peritoneal_nodules-lesion_attributed")).toBeChecked();
        await expect(page.locator("#us_nodule_target")).toHaveValue("1");
        await calculate(page);
        await checkReports(page, context, [
          new RegExp(`O-RADS US ${grade} -.{0,75}lesion #2`, "i"), plan, /Lesion malignancy risk:/i, /nodules attributed on imaging to lesion #1/i,
          /current assessment is for lesion #2/i, /Overall management:.{0,180}highest.{0,40}(?:O-RADS|score|category)/i,
          /Separate peritoneal care:.{0,200}lesion #1/i,
          ...(grade === 3
            ? [/earlier assessment of lesion #1 and the current finding of peritoneal nodules attributed on imaging to lesion #1 support gynecologic oncology referral/i]
            : [/arrange specialist clinical and imaging review for lesion #1 to reconcile/i]),
        ], [/category pending|Conditional cyst plan:|referral to gynecologic oncologist/i]);

        await choose(page, "us_ascites-uncertain");
        await calculate(page);
        await expect(result(page)).toContainText("Conditional cyst plan:");
        if (grade === 3) await expect(result(page)).not.toContainText("O-RADS Category:");
        else await expect(result(page)).toContainText("O-RADS US 2 -");
        await choose(page, "us_ascites-qualifying_unexplained");
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${grade === 3 ? 5 : 2} -`);
        await expect(result(page)).toContainText(/qualifying ascites.{0,70}no other identified cause/i);
        await expect(result(page)).toContainText(grade === 3 ? /gynecologic oncologist/i : /other causes/i);
        await choose(page, "us_ascites-none");
        await matchNodulesToTarget(page, "2");
        await calculate(page);
        if (grade === 3) await expect(result(page)).toContainText("O-RADS US 5 -");
        else {
          await expect(result(page)).toContainText(/specialist.*review/i);
          await expect(result(page)).not.toContainText("O-RADS Category:");
        }
      });
    }

    test("unexplained ascites and unexplained nodules at 8 cm each have an actionable workup", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page, "qualifying_unexplained", "unexplained");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /qualifying ascites.{0,70}no other identified cause/i, /nodules.{0,70}no other identified cause/i,
        /(?:evaluate|investigate|assess|consider).{0,90}(?:other causes of|etiolog.{0,8}of).{0,20}ascites/i,
        /(?:evaluate|investigate|assess|review).{0,60}(?:peritoneal )?nodules/i, /conditional cyst plan/i, /12 months/i,
      ], [/O-RADS Category:|Malignancy Risk:/i]);
    });

    test("switching a reclassified US exam to MRI clears the previous peritoneal findings", async ({ page }) => {
      await simple(page, "premenopausal", "8");
      await separateFindings(page, "qualifying_unexplained", "unexplained");
      await choose(page, "us_finding-normal");
      await calculate(page);
      await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
      await choose(page, "modality-mri");
      await choose(page, "study_complete-yes");
      await choose(page, "mri_finding-paraovarian");
      await expect(page.locator("#us_ascites-qualifying_unexplained")).toHaveCount(0);
      await expect(page.locator("#peritoneal-present")).not.toBeChecked();
      await choose(page, "peritoneal-none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS MRI 2 -");
      await expect(result(page)).not.toContainText(/Peritoneal findings:|qualifying ascites|nodules with no other identified cause/i);
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await chooseSimpleCyst(page);
      await expect(page.locator("#us_ascites-qualifying_unexplained")).not.toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-unexplained")).not.toBeChecked();
    });

    test("eligibility must be explicitly established and excluded conditions retain observed nodules without a grade", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "postmenopausal", "10", "");
      await separateFindings(page, "none", "unexplained");
      for (const eligibility of ["", "uncertain", "pid", "normal_ovary_torsion", "nonovarian_nontubal", "ectopic"]) {
        if (eligibility) await choose(page, "us_simple_applicability-" + eligibility);
        await calculate(page);
        await expect(result(page)).not.toContainText(/O-RADS Category:|malignancy risk:|within 6 months|12 months|referral to gynecologic oncologist/i);
        await expect(result(page)).toContainText(/nodules with no other identified cause/i);
        await expect(result(page)).toContainText(eligibility === "" || eligibility === "uncertain" ? /pending/i : /O-RADS US not applicable/i);
      }
      await checkReports(page, context, [/O-RADS US not applicable/i, /ectopic/i, /nodules with no other identified cause/i], [/O-RADS Category:|Malignancy Risk:|referral to gynecologic oncologist/i]);
    });

    test("a provisional 10 cm US 3 report includes conditional gynecology care and resolves to US 3 or US 5", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "postmenopausal", "10");
      await choose(page, "us_ascites-none");
      await calculate(page);
      await checkReports(page, context, [/category pending/i, /US 3 by cyst morphology/i, /Conditional cyst plan/i, /gynecologist/i, /if not (?:surgically )?excised/i, /within 6 months/i], [/O-RADS Category:/i, /referral to gynecologic oncologist/i]);
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/gynecologist.*within 6 months/i);
      await expect(result(page)).not.toContainText("Conditional cyst plan");
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/gynecologic oncologist.*imaging per gynecologic oncology protocol/i);
      await expect(result(page)).not.toContainText(/conditional cyst plan|within 6 months/i);
    });
  });

  test.describe("O-RADS US Category 3 - Low Risk", () => {
    test("should return Category 3 for a typical 11 cm ovarian dermoid", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-classic_benign"]').click();
      await choose(page, "us_classic_subtype-dermoid");
      await choose(page, "us_classic_confidence-typical");
      await page.fill('input[id="us_size"]', "11");
      await confirmClassicScope(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(result(page)).toContainText(/gynecolog/i);
      await expect(result(page)).toContainText(/within 6 months/i);
    });

    test("should return Category 3 for unilocular cyst with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1-10%")).toBeVisible();
    });

    test("should return Category 3 for multilocular cyst with smooth walls, small size, low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.locator("text=6-month follow-up US")).toBeVisible();
    });

    test("should return Category 3 for solid smooth lesion with CS 1", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-1"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.locator("text=may represent fibroma")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 4 - Intermediate Risk", () => {
    test("should return Category 4 for unilocular cyst with 1-3 papillary projections", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page
        .locator('label[for="us_solid_component-papillary_1_3"]')
        .click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10-50%")).toBeVisible();
      await expect(
        page.locator("text=gyn-oncology consultation"),
      ).toBeVisible();
    });

    test("should return Category 4 for multilocular with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10-50%")).toBeVisible();
    });

    test("should return Category 4 for multilocular with solid component and low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-solid"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
    });

    test("should return Category 4 for solid smooth lesion with CS 2-3", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-3"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(
        page.locator("text=MRI for further characterization"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 5 - High Risk", () => {
    test("should return Category 5 for unilocular with >=4 papillary projections", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page
        .locator('label[for="us_solid_component-papillary_4_plus"]')
        .click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*50%/)).toBeVisible();
      await expect(
        page.locator("text=Gynecologic oncologist referral"),
      ).toBeVisible();
    });

    test("should return Category 5 for multilocular with solid component and high CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-solid"]').click();
      await page.locator('label[for="us_color_score-3"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });

    test("should return Category 5 for solid lesion with irregular contour", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-irregular"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(
        page.locator("text=Gynecologic oncologist referral"),
      ).toBeVisible();
    });

    test("should return Category 5 for solid smooth lesion with CS 4", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-4"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 0 - Incomplete", () => {
    test("should return Category 0 for incomplete MRI study", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-no"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 0 - Incomplete"),
      ).toBeVisible();
      await expect(
        page.locator("text=Additional imaging required"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 1 - Normal", () => {
    test("should return Category 1 for normal ovaries on MRI", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-normal"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 1 - Normal")).toBeVisible();
      await expect(page.getByText("PPV: 0%")).toBeVisible();
      await expect(page.locator("text=No follow-up needed")).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 2 - Almost Certainly Benign", () => {
    test("should return Category 2 for paraovarian cyst", async ({ page }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-paraovarian"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("PPV: <0.5%")).toBeVisible();
    });

    test("should return Category 2 for unilocular simple cyst without wall enhancement", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-unilocular_simple"]').click();
      await page.locator('label[for="mri_wall_enhancement-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("PPV: <0.5%")).toBeVisible();
    });

    test("should return Category 2 for unilocular non-simple without solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page
        .locator('label[for="mri_finding-unilocular_nonsimple"]')
        .click();
      await page.locator('label[for="mri_solid_tissue-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(
        page.locator("text=endometrioma/hemorrhagic cyst"),
      ).toBeVisible();
    });

    test("should return Category 2 for dermoid without significant solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-lipid"]').click();
      await page.locator('label[for="mri_lipid_solid-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Lesion: Dermoid")).toBeVisible();
    });

    test("should return Category 2 for T2 dark/DWI dark solid (fibroma-type)", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-dark_t2_dwi"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("consistent with fibroma")).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 3 - Low Risk", () => {
    test("should return Category 3 for unilocular simple cyst with smooth wall enhancement", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-unilocular_simple"]').click();
      await page.locator('label[for="mri_wall_enhancement-smooth"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~5%")).toBeVisible();
      await expect(page.locator("text=Follow-up imaging")).toBeVisible();
    });

    test("should return Category 3 for multilocular cyst without solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-multilocular"]').click();
      await page.locator('label[for="mri_solid_tissue-none"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~5%")).toBeVisible();
    });

    test("should return Category 3 for solid tissue with low-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-solid_enhancing"]').click();
      await page.locator('label[for="mri_tic-low"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 3 - Low Risk")).toBeVisible();
      await expect(
        page.getByText("Lesion: Enhancing solid tissue, low-risk TIC"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 4 - Intermediate Risk", () => {
    test("should return Category 4 for dermoid with large enhancing solid tissue", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-lipid"]').click();
      await page.locator('label[for="mri_lipid_solid-present"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("PPV: ~50%")).toBeVisible();
      await expect(page.locator("text=malignant transformation")).toBeVisible();
    });

    test("should return Category 4 for solid tissue with intermediate-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-solid_enhancing"]').click();
      await page.locator('label[for="mri_tic-intermediate"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("PPV: ~50%")).toBeVisible();
    });

    test("should return Category 4 for multilocular with solid tissue and intermediate TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-multilocular"]').click();
      await page.locator('label[for="mri_solid_tissue-present"]').click();
      await page.locator('label[for="mri_tic-intermediate"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS MRI 4 - Intermediate Risk"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS MRI Category 5 - High Risk", () => {
    test("should return Category 5 for solid tissue with high-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-solid_enhancing"]').click();
      await page.locator('label[for="mri_tic-high"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~90%")).toBeVisible();
      await expect(
        page.locator("text=Gynecologic oncologist referral"),
      ).toBeVisible();
    });

    test("should return Category 5 for multilocular with solid tissue and high-risk TIC", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-multilocular"]').click();
      await page.locator('label[for="mri_solid_tissue-present"]').click();
      await page.locator('label[for="mri_tic-high"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("PPV: ~90%")).toBeVisible();
    });
  });

  test.describe("Peritoneal Disease - Category 5", () => {
    test("should return MRI Category 5 when peritoneal disease present", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="mri_finding-unilocular_simple"]').click();
      await page.locator('label[for="mri_wall_enhancement-none"]').click();
      await page.locator('label[for="peritoneal-present"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS MRI 5 - High Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: ~90%")).toBeVisible();
      await expect(page.locator("text=Peritoneal disease")).toBeVisible();
    });
  });

  test.describe("Input Validation", () => {
    test("should show error when modality not selected", async ({ page }) => {
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select imaging modality"),
      ).toBeVisible();
    });

    test("should show error for US when primary finding not selected", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      // Don't select primary finding

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select the primary US finding"),
      ).toBeVisible();
    });

    test("should show error for MRI when primary finding not selected", async ({
      page,
    }) => {
      await page.locator('label[for="modality-mri"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      // Don't select primary finding

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please select the primary MRI finding"),
      ).toBeVisible();
    });
  });

  test.describe("References", () => {
    test("should display O-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await page.getByRole("button", { name: /more references/i }).click();
      await expect(page.getByText("Andreotti RF").first()).toBeVisible();
      await expect(page.getByText("Thomassin-Naggara").first()).toBeVisible();
    });

    test("should have correct number of reference links", async ({ page }) => {
      const refLinks = page.locator(".references-section li a");
      const before = await refLinks.count();
      const expand = page.getByRole("button", { name: /show \d+ more references?/i });
      const [, hidden] = (await expand.innerText()).match(/show (\d+) more/i);
      await expand.click();
      await expect(refLinks).toHaveCount(before + Number(hidden));
      await expect(refLinks.filter({ hasText: /v2022 Governing Concepts/i })).toHaveAttribute("href", /Governing-Concepts\.pdf$/);
      await expect(refLinks.filter({ hasText: /FAQ-216/ })).toHaveAttribute("href", /radssupport\.acr\.org/);
      await expect(refLinks.filter({ hasText: /assessment categories, page 1/i })).toHaveAttribute("href", /Assessment-Categories\.pdf$/);
      await expect(refLinks.filter({ hasText: /assessment categories, page 2/i })).toHaveAttribute("href", /Assessment-Categories\.pdf#page=2$/);
    });

    test("should have valid PubMed links for primary sources", async ({
      page,
    }) => {
      await page.getByRole("button", { name: /more references/i }).click();
      const usLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/31687921/"]',
      );
      await expect(usLink).toBeVisible();
      await expect(usLink).toContainText("Radiology. 2020");

      const mriLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/35040672/"]',
      );
      await expect(mriLink).toBeVisible();
      await expect(mriLink).toContainText("Radiology. 2022");
    });

    test("should have links to ACR O-RADS official resources", async ({
      page,
    }) => {
      // The ACR resource links are in the expanded bibliography.
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/O-RADS/Ultrasound"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("ACR");
    });
  });
});
