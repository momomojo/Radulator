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
        page.getByText("ULTRASOUND (O-RADS US v2022)"),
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
    test("should return Category 2 for classic benign lesion <10cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-classic_benign"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="peritoneal-none"]').click();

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

  test.describe("Simple ovarian cyst on ultrasound", () => {
    const choose = (page, id) => page.locator(`label[for="${id}"]`).click();
    const result = page => page.getByRole("status", { name: "Calculator results" });
    const managementContext = /Management context:\s*Initial management guidance is for average-risk patients without acute symptoms/i;
    const calculate = page => page.getByRole("button", { name: "Calculate", exact: true }).click();

    async function simple(page, menopause, size, applicability = "applicable") {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-simple_ovarian_cyst");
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

    test("diagnostic eligibility confirms the current cyst and intended malignancy risk assessment", async ({ page }) => {
      await simple(page, "premenopausal", "8", "");
      await separateFindings(page);
      const diagnosticScope = page.locator('label[for="us_simple_applicability-applicable"]');
      await expect(diagnosticScope).toContainText(/confirm.*current diagnostic simple ovarian cyst.*intended to assess this cyst.s malignancy risk/i);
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

    test("menopause is defined at entry and the age fallback uses strictly over 50 years", async ({ page }) => {
      await simple(page, "uncertain_or_uterus_absent", "5");
      await expect(page.locator("body")).toContainText(/(?:≥|at least|one year|1 year).{0,30}amenorrhea|amenorrhea.{0,30}(?:≥|at least|one year|1 year)/i);
      await expect(page.locator("body")).toContainText(/(?:>|over|older than|greater than).{0,10}50/i);
      await separateFindings(page);
      for (const age of ["", "49.99", "50", "50.01"]) {
        await page.locator("#us_simple_age").fill(age);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 2 -");
        if (age === "50.01") await expect(result(page)).toContainText(/12 months/i);
        else {
          await expect(result(page)).toContainText(/menopaus/i);
          await expect(result(page)).not.toContainText(/12 months|no routine/i);
        }
      }
      await page.locator("#us_size").fill("3");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await page.locator("#us_simple_age").fill("50");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await choose(page, "us_menopausal-premenopausal");
      await expect(page.locator("#us_simple_age")).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 1 -");
    });

    test("diagnostic eligibility and incomplete descriptors do not establish a technical US target", async ({ page, context, browserName }) => {
      await simple(page, "", "");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await page.locator("#us_size").fill("3");
      await calculate(page);
      await expect(result(page)).toContainText(/menopaus/i);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await page.locator("#us_size").fill("4");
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
      await choose(page, "us_finding-simple_ovarian_cyst");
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

    async function checkReports(page, context, expected, excluded = []) {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByRole("button", { name: /^copy results$/i }).click();
      const copy = await page.evaluate(() => navigator.clipboard.readText());
      await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = "yes"; }; });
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
        // Chromium can wrap a printed compound word immediately after its hyphen.
        const printText = pages.join("\n").replace(/([a-z]-)\n+(?=[a-z])/gi, "$1").replace(/\s+/g, " ");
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
        await choose(page, "us_finding-simple_ovarian_cyst");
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
      await choose(page, "us_technical_scope_resolution-corrected_applicable");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 0 - Incomplete/i);
    });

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
      await choose(page, "us_technical_scope_resolution-corrected_applicable");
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
        if (start === "simple") await choose(page, "us_finding-simple_ovarian_cyst");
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

    for (const [scope, diagnosis, finding] of [
      ["ectopic", /ectopic pregnancy/i, "unilocular"],
      ["pid", /pelvic inflammatory disease/i, "solid"],
    ]) {
      test(`an unretracted ${scope} exclusion withholds ACR lesion management after reclassification as ${finding}`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "8", "");
        await identifyLesion(page, "1");
        await choose(page, "us_simple_applicability-" + scope);
        await separateFindings(page, "qualifying_other_cause", "unexplained");
        await choose(page, "us_finding-" + finding);
        await page.locator("#us_size").fill("8");
        if (finding === "unilocular") await choose(page, "us_solid_component-papillae_1_3_confirmed");
        else await choose(page, "us_solid_contour-irregular");
        await calculate(page);
        const observations = [diagnosis, /clinical pathway/i, /ascites.*separate cause/i, /(?:evaluate|investigate).*nodules/i];
        const lesionActions = [/Lesion management:|Conditional cyst plan:|O-RADS Category:|Malignancy Risk:/i,
          /(?:apply|use|select).{0,55}ACR.{0,65}(?:table|row)/i, /\b(?:referral|refer to|oncolog\w*)|follow-up ultrasound/i];
        await checkReports(page, context, observations, lesionActions);

        if (finding === "solid") {
          await identifyLesion(page, "2");
          await choose(page, "us_finding-solid");
          await page.locator("#us_size").fill("8");
          await choose(page, "us_solid_contour-irregular");
          await choose(page, "us_simple_applicability-different_target_applicable");
        } else {
          await choose(page, "us_simple_applicability-diagnostic_corrected_applicable");
        }
        await calculate(page);
        if (finding === "unilocular") {
          await checkReports(page, context, [diagnosis, /explicitly corrected/i, /O-RADS US 5 -/, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i]);
        } else {
          await checkReports(page, context, [diagnosis, /Lesion management:/i, /ACR solid lesion descriptors/i, /if.{0,100}US 3.{0,35}5/i,
            /gynecologic oncologist/i, /own clinical pathway/i], [/O-RADS Category:|Malignancy Risk:/i]);
        }
      });
    }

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
        await choose(page, "us_finding-simple_ovarian_cyst");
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

    test("correcting the assessment for lesion one leaves the other excluded lesion's care open", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10", "");
      await identifyLesion(page, "1");
      await choose(page, "us_simple_applicability-ectopic");
      await identifyLesion(page, "2");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await choose(page, "us_simple_applicability-pid");
      await identifyLesion(page, "1");
      await choose(page, "us_finding-simple_ovarian_cyst");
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
      await choose(page, "us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_simple_applicability-diagnostic_corrected_applicable")).toHaveCount(0);
      await choose(page, "us_simple_applicability-different_target_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy.{0,160}corrected/i,
        /lesion #?2/i, /within 6 months/i,
      ], [/address this earlier finding under its own clinical pathway/i]);

      await identify("1");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await choose(page, "us_simple_applicability-ectopic");
      await calculate(page);
      await checkReports(page, context, [/not applicable/i, /ectopic pregnancy/i, /clinical pathway/i], [/O-RADS Category:/i]);
      await identify("2");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("10");
      await choose(page, "us_simple_applicability-different_target_applicable");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 3 -/i, /lesion #?1.{0,100}ectopic pregnancy.{0,160}own clinical pathway/i,
      ], [/ectopic pregnancy.{0,160}explicitly corrected/i]);
    });

    for (const handoff of [false, true]) {
      test(`numbering an unnumbered excluded lesion ${handoff ? "after handoff keeps its earlier pathway open" : "in place identifies the same lesion"}`, async ({ page }) => {
        await simple(page, "premenopausal", "10", "ectopic");
        if (handoff) await choose(page, "us_finding-normal");
        await identifyLesion(page, "1");
        if (handoff) {
          await choose(page, "us_finding-simple_ovarian_cyst");
          await page.locator("#us_size").fill("10");
        }
        await separateFindings(page);
        const current = handoff ? "different_target_applicable" : "diagnostic_corrected_applicable";
        const other = handoff ? "diagnostic_corrected_applicable" : "different_target_applicable";
        await expect(page.locator("#us_simple_applicability-" + other)).toHaveCount(0);
        await choose(page, "us_simple_applicability-" + current);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 3 -");
        await expect(result(page)).toContainText(/ectopic pregnancy/i);
        await expect(result(page)).toContainText(handoff ? /unnumbered.{0,150}clinical pathway/i : /corrected/i);
      });
    }

    test("a diagnostically clear peritoneum requires characterization of a grouped normal finding without automatic specialist referral", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await choose(page, "us_finding-normal");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /(?:normal ovary|visualized ovary)/i, /follicle|corpus luteum/i,
        /physiologic features/i, /no lesion-directed management/i, /no peritoneal fluid seen/i, /no peritoneal nodules seen/i,
      ], [/specialist|oncolog|O-RADS Category:/i]);
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await expect(result(page)).toContainText(/(?:evaluate|investigate|review).{0,60}nodules/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|referral to gynecologic oncologist/i);
    });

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

    // Every primary on the existing unscoped form can also be selected on the same US exam.
    // Include a missing-size and an incompletely described cyst: their old outputs cannot resolve nodules.
    for (const [finding, start, size, descriptors] of [
      ["normal", "technical", null, []],
      ["classic_benign", "simple", null, []],
      ["unilocular", "technical", "5", ["us_inner_wall-smooth", "us_solid_component-papillae_1_3_confirmed"]],
      ["multilocular", "simple", "8", ["us_inner_wall-smooth", "us_solid_component-none", "us_color_score-2"]],
      ["solid", "technical", "8", ["us_solid_contour-smooth", "us_color_score-2"]],
    ]) {
      test(`same-exam ${start} to ${finding} keeps ascites and nodules in the assessment`, async ({ page, context, browserName }) => {
        if (start === "technical") {
          await choose(page, "modality-us");
          await choose(page, "study_complete-us_simple_technical");
          await choose(page, "us_simple_applicability-technical_ovarian");
        } else {
          await simple(page, "premenopausal", "8");
        }
        await separateFindings(page, "qualifying_other_cause", "unexplained");
        if (start === "technical") await choose(page, "study_complete-yes");
        await choose(page, "us_menopausal-premenopausal");
        await choose(page, "us_finding-" + finding);
        if (size) await page.locator("#us_size").fill(size);
        for (const choice of descriptors) await choose(page, choice);
        await choose(page, "us_simple_applicability-diagnostic_adnexal");
        await expect(page.locator("#us_ascites-qualifying_other_cause")).toBeChecked();
        await expect(page.locator("#us_peritoneal_nodules-unexplained")).toBeChecked();
        await expect(page.locator("#peritoneal-present")).toHaveCount(0);
        await calculate(page);
        const observations = [/ascites.{0,90}separate cause/i, /nodules.{0,90}no other identified cause/i];
        const lesionName = finding === "classic_benign" ? /classic/i : new RegExp(finding, "i");
        const pending = [/category pending/i, /Lesion:/i, lesionName, ...observations, /(?:evaluate|investigate|review|reconcile)/i];
        const noFinal = [/O-RADS Category:|Malignancy Risk:/i];
        const papillary = finding === "unilocular";
        const expected = papillary ? [...observations, /O-RADS US 5 -/, /papillary projections/i, /gynecologic oncologist/i] : pending;
        for (const item of expected) await expect(result(page)).toContainText(item);
        if (!papillary) for (const item of noFinal) await expect(result(page)).not.toContainText(item);
        if (browserName === "chromium" && (finding === "normal" || papillary)) {
          await checkReports(page, context, expected, papillary ? [] : noFinal);
        }
        await choose(page, "us_peritoneal_nodules-other_cause");
        await calculate(page);
        await expect(result(page)).toContainText(/nodules.{0,80}(?:confirmed )?separate cause/i);
        await expect(result(page)).toContainText(/ascites.{0,80}(?:confirmed )?separate cause/i);
        await expect(result(page)).toContainText(papillary ? /O-RADS US 4 -/ : /category pending/i);
        await expect(result(page)).not.toContainText(/nodules with no other identified cause/i);
        if (!papillary) await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
        await separateFindings(page, "none", "none");
        await calculate(page);
        await expect(result(page)).toContainText(/No peritoneal fluid seen/i);
        await expect(result(page)).toContainText(/No peritoneal nodules seen/i);
        await expect(result(page)).toContainText(papillary ? /O-RADS US 4 -/ : /category pending/i);
        await expect(result(page)).not.toContainText(/nodules with no other identified cause/i);
        if (!papillary) await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
        if (finding === "unilocular") await expect(result(page)).toContainText(/papillary projections/i);
      });
    }

    test("four confirmed papillary projections retain oncology management after a simple cyst is reclassified", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_inner_wall-smooth");
      const tissueGuide = page.locator("#us_cyst_tissue_definition");
      await expect(tissueGuide).toBeVisible();
      for (const criterion of [
        /flat calcification can have a smooth margin/i,
        /under 3 mm is wall or septal irregularity/i,
        /focal thickening or protrusion of at least 3 mm counts as a solid component/i,
        /including a calcific protrusion when typical dermoid features are absent/i,
        /fluid surrounds the projection on three sides/i,
      ]) await expect(tissueGuide).toContainText(criterion);
      await choose(page, "us_solid_component-papillae_4_plus_confirmed");
      await calculate(page);
      await expect(result(page)).not.toContainText(/O-RADS Category:|gynecologic oncologist/i);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      const highRisk = [/O-RADS US 5 -/, /papillary projections/i, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i];
      await checkReports(page, context, [...highRisk, /No peritoneal nodules seen/i], [/category pending|12 months/i]);

      await choose(page, "us_peritoneal_nodules-uncertain");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await choose(page, "us_solid_component-papillae_1_3_confirmed");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText(/pending/i);
      await expect(result(page)).toContainText(/gynecologic oncolog/i);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await checkReports(page, context, [/O-RADS US 4 -/, /gynecologic oncolog/i, /(?:ultrasound|US) specialist|specialist ultrasound/i, /O-RADS MRI score/i]);
    });

    test("a diameter-only correction retains US 5 for the same numbered papillary lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      const enterPapillaryMorphology = async diameter => {
        await choose(page, "us_finding-unilocular");
        await page.locator("#us_size").fill(diameter);
        await choose(page, "us_inner_wall-smooth");
        await choose(page, "us_solid_component-papillae_4_plus_confirmed");
      };
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await identifyLesion(page, "1");
      await enterPapillaryMorphology("8");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");

      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      const linked = /nodules attributed on imaging to this adnexal lesion/i;
      await expect(result(page)).toContainText(linked);
      await page.locator("#us_size").fill("8.2");
      await expect(page.locator("#us_lesion_number")).toHaveValue("1");
      await expect(page.locator("#us_nodule_target")).toHaveValue("");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 -/, /Assessed lesion number:\s*1\b/i, /8\.2 cm/i, /papillary projections/i,
        /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i,
        /reconfirm whether that attribution applies/i, managementContext,
      ], [linked, /category pending|within 6 months|12 months/i]);

      await identifyLesion(page, "2");
      await enterPapillaryMorphology("8.2");
      await expect(page.locator("#us_simple_applicability-diagnostic_adnexal")).not.toBeChecked();
      await calculate(page);
      await expect(result(page)).toContainText(/Assessed lesion number:\s*2/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|gynecologic oncologist/i);
    });

    async function restoreSolidContour(page, contour) {
      // The current cyst form hides this historical descriptor.
      await page.locator("#modality-us").evaluate((node, value) => {
        const key = Object.keys(node).find(k => k.startsWith("__reactFiber$"));
        for (let fiber = node[key]; fiber; fiber = fiber.return) {
          const app = fiber.memoizedProps?.value;
          if (app?.active === "orads" && app.vals?.us_finding === "unilocular" && typeof app.batchUpdateFields === "function") {
            app.batchUpdateFields({ us_solid_contour: value });
            return;
          }
        }
        throw new Error("Could not restore the retained contour to the active O-RADS form");
      }, contour);
      await expect(result(page)).toBeHidden();
    }

    test("a restored competing contour preserves both independent conditional US 5 pathways", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page, "qualifying_unexplained", "none");
      await choose(page, "us_finding-unilocular");
      await choose(page, "us_solid_component-papillae_4_plus_confirmed");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText(/O-RADS US 5 -/);
      await expect(page.locator("#us_solid_contour-smooth")).toHaveCount(0);

      await restoreSolidContour(page, "smooth");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /reconcile the cystic finding with the recorded primarily solid lesion descriptors/i,
        /Management:\s*If either a unilocular cyst with four or more true papillary projections or cystic solid tissue with unexplained qualifying ascites is confirmed for this target, assign US 5, refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
        managementContext,
      ], [/O-RADS Category:|Lesion malignancy risk:/i]);
    });

    for (const [component, description] of [["papillae_1_3_confirmed", "1–3 papillae"], ["none", "no cystic solid component"], ["", "unanswered cystic tissue"]]) {
      test(`a restored irregular contour preserves conditional US 5 care with ${description}`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
        await simple(page, "premenopausal", "11");
        await separateFindings(page);
        await choose(page, "us_finding-unilocular");
        await page.locator("#us_size").fill("11");
        await choose(page, "us_inner_wall-smooth");
        if (component) await choose(page, "us_solid_component-" + component);
        await choose(page, "us_simple_applicability-diagnostic_adnexal");
        if (component === "none") await choose(page, "us_unilocular_management_row-generic_confirmed");
        await calculate(page);
        if (component === "papillae_1_3_confirmed") {
          await expect(result(page)).toContainText(/O-RADS US 4 -/);
        } else if (component === "none") {
          await expect(result(page)).toContainText(/Manual O-RADS US scoring required/i);
          await expect(result(page)).toContainText(/within 6 months/i);
        } else {
          await expect(result(page)).toContainText(/category pending/i);
        }
        await expect(page.locator("#us_solid_contour-irregular")).toHaveCount(0);
        await restoreSolidContour(page, "irregular");
        await calculate(page);
        await checkReports(page, context, [
          /category pending/i, /Competing solid finding:\s*A saved irregular outer contour conflicts with the current cyst description. Reconcile both observations for this lesion/i,
          /Management:.{0,950}If at least 80% of the lesion is confirmed as solid tissue excluding blood products and dermoid contents, and an irregular outer contour is confirmed, assign US 5 and refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
          managementContext,
        ], [/O-RADS Category:|Lesion malignancy risk:|within 6 months/i]);
      });
    }

    test("an assessed possible fourth papillary projection uses the higher category and records the uncertainty", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await choose(page, "us_finding-unilocular");
      await choose(page, "us_solid_component-tissue_confirmed");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await checkReports(page, context, [
        /at least O-RADS US 4/i, /gynecologic oncology consultation/i, /specialist ultrasound/i, managementContext,
      ], [/O-RADS Category:/i]);

      await choose(page, "us_solid_component-papillae_threshold_equivocal");
      await expect(page.locator("input[name=us_color_score]")).toHaveCount(0);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 5 -/, /possible fourth/i, /higher.risk/i, /gynecologic oncologist/i, /imaging per gynecologic oncology protocol/i,
      ], [/four confirmed papillary projections|at least four definite papillary projections/i]);
    });

    test("a septated cyst with confirmed tissue uses lesion Doppler flow to distinguish intermediate and high risk", async ({ page }) => {
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await choose(page, "us_finding-multilocular");
      await choose(page, "us_solid_component-tissue_confirmed");
      const equivocalScore = page.locator('label[for="us_color_score-lesion_3"]');
      await expect(equivocalScore).toContainText(/choose CS 3 if the assessed score is equivocal between CS 2 and CS 3/i);
      await expect(equivocalScore).toContainText(/leave the score blank if flow was not assessed/i);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText(/category pending/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:/i);
      for (const [score, grade] of [[1, 4], [2, 4], [3, 5], [4, 5]]) {
        await choose(page, "us_color_score-lesion_" + score);
        if (score === 3) {
          await calculate(page);
          await expect(result(page)).toContainText(/eligibility pending/i);
          await expect(result(page)).not.toContainText("O-RADS Category:");
        }
        await choose(page, "us_simple_applicability-diagnostic_adnexal");
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${grade} -`);
        await expect(result(page)).toContainText(/gynecologic oncolog/i);
      }
    });

    test("an 11 cm paraovarian handoff requires a separate decision before using the generic cyst plan", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "postmenopausal", "11", "other_adnexal");
      await separateFindings(page);
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("11");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_solid_component-none");
      await expect(page.locator("#us_unilocular_management_row-generic_confirmed")).toHaveCount(0);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await expect(page.locator('label[for="us_unilocular_management_row-generic_confirmed"]')).toBeVisible();
      const noGenericCare = [/O-RADS Category:|Gynecologist evaluation|within 6 months/i];
      await calculate(page);
      await expect(result(page)).not.toContainText(noGenericCare[0]);
      await choose(page, "us_unilocular_management_row-classic_possible");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /11 cm/i, /Earlier target assessment:.*paraovarian/i, /Lesion management:.*(?:classic|typical|paraovarian)/i,
      ], noGenericCare);
      await choose(page, "us_unilocular_management_row-generic_confirmed");
      await calculate(page);
      await checkReports(page, context, [
        /Manual O-RADS US scoring required/i, /does not assign an automated grade/i, /meet the ACR O-RADS US 3 criteria/i, /Gynecologist evaluation/i, /within 6 months/i,
      ], [/O-RADS Category:/i]);
    });

    test("a reclassified 11 cm non-simple cyst reports when peritoneal findings require US 5 management", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "11");
      await identifyLesion(page, "1");
      await separateFindings(page, "qualifying_unexplained", "none");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("11");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText(/category pending/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:|within 6 months/i);
      await choose(page, "us_solid_component-none");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await choose(page, "us_unilocular_management_row-generic_confirmed");
      await calculate(page);
      const noGrade = /O-RADS Category:|Malignancy Risk:/i;
      const noSurveillance = [noGrade, /within 6 months|confirm the morphology/i];
      const manual = [/Manual O-RADS US scoring required/i, /does not assign an automated grade.*use the ACR report to record the score/i];
      const establishedHighCare = [...manual, /meet the ACR O-RADS US 5 criteria/i,
        /Management:\s*Referral to gynecologic oncologist\. Imaging per gynecologic oncology protocol/i];
      const lowRiskCare = [
        /gynecologist evaluation/i, /if not (?:surgically )?excised.{0,30}consider.{0,30}ultrasound within 6 months/i,
      ];
      const establishedLowCare = [...manual, /meet the ACR O-RADS US 3 criteria/i, ...lowRiskCare];
      await checkReports(page, context, [
        /11 cm/i, /ascites with no other identified cause/i, ...establishedHighCare, managementContext,
      ], noSurveillance);

      const noOncology = /gynecologic oncologist|oncology protocol/i;
      await choose(page, "us_ascites-qualifying_other_cause");
      await calculate(page);
      await expect(result(page)).toContainText(/ascites with a confirmed separate cause/i);
      await expect(result(page)).not.toContainText(noOncology);
      await choose(page, "us_ascites-qualifying_cause_uncertain");
      await calculate(page);
      await expect(result(page)).toContainText(/ascites.{0,100}uncertain/i);
      await expect(result(page)).toContainText(/if a peritoneal finding is confirmed to qualify, assign US 5/i);

      await separateFindings(page, "none", "present_cause_uncertain");
      await calculate(page);
      await checkReports(page, context, [
        /category pending/i, /nodules.{0,100}cause.*uncertain/i, /evaluate|clarify|investigate/i,
        /at least 10 cm.*meets US 3 morphology criteria/i, ...lowRiskCare, managementContext,
        /if no peritoneal finding qualifies for escalation, follow the US 3 plan/i,
        /if a peritoneal finding is confirmed to qualify, assign US 5 and refer to a gynecologic oncologist and obtain imaging per gynecologic oncology protocol/i,
      ], [noGrade, /ACR criteria met:/i]);

      await separateFindings(page, "none", "lesion_attributed");
      await page.locator("#us_nodule_target").fill("2");
      await calculate(page);
      await checkReports(page, context, [
        /nodules attributed on imaging to lesion #2/i, /current assessment is for lesion #1/i, ...establishedLowCare, managementContext,
      ], [noGrade, noOncology]);
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      for (const pattern of establishedLowCare) await expect(result(page)).toContainText(pattern);
      await expect(result(page)).not.toContainText(noGrade);
      await expect(result(page)).not.toContainText(noOncology);
      await choose(page, "us_peritoneal_nodules-lesion_attributed");
      await page.locator("#us_nodule_target").fill("2");
      await choose(page, "us_ascites-qualifying_unexplained");
      await calculate(page);
      for (const pattern of establishedHighCare) await expect(result(page)).toContainText(pattern);
      await choose(page, "us_ascites-none");
      await page.locator("#us_nodule_target").fill("1");
      await calculate(page);
      await checkReports(page, context, [/nodules attributed on imaging to this adnexal lesion/i, ...establishedHighCare, managementContext], noSurveillance);

      await choose(page, "us_finding-normal");
      await separateFindings(page, "qualifying_unexplained", "none");
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await calculate(page);
      await expect(result(page)).toContainText(/other causes/i);
      await expect(result(page)).not.toContainText(noOncology);
    });

    test("a second simple cyst cannot inherit the first cyst's nodule attribution", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText(/category pending/i);
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_peritoneal_nodules-lesion_attributed")).toBeChecked();
      await expect(page.locator("#us_nodule_target")).toHaveValue("");
      await calculate(page);
      await checkReports(page, context, [/category pending/i, /nodules/i, /US 3 by cyst morphology/i, /within 6 months/i], [/O-RADS Category:|referral to gynecologic oncologist/i]);
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/gynecologic oncologist.*imaging per gynecologic oncology protocol/i);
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
          await choose(page, "us_finding-simple_ovarian_cyst");
          await expect(page.locator("#us_size")).toHaveValue("");
          await expect(page.locator("#us_simple_applicability-applicable")).not.toBeChecked();
          await page.locator("#us_size").fill("8");
          await calculate(page);
          await expect(result(page)).not.toContainText(/O-RADS Category:|Simple ovarian cyst 10 cm/i);
          await choose(page, "us_simple_applicability-applicable");
          await calculate(page);
          await checkReports(page, context, [
            /O-RADS US 2 -/, /Assessed lesion number:\s*2/i, /Simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i,
          ], [/Simple ovarian cyst 10 cm/i]);
        }
      });
    }

    test("a lower-risk second cyst does not replace the exam management plan", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "10");
      await identifyLesion(page, "1");
      await separateFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/gynecologist evaluation.{0,100}within 6 months/i);

      await identifyLesion(page, "2");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("8");
      await expect(page.locator("#us_ascites-none")).toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-none")).toBeChecked();
      await calculate(page);
      await checkReports(page, context, [
        /O-RADS US 2 -/, /Assessed lesion number:\s*2/i, /Simple ovarian cyst 8 cm/i, /follow-up ultrasound in 12 months/i,
        /each eligible lesion.s own score and plan/i, /overall management by the lesion with the highest O-RADS US score/i,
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
        await choose(page, "us_finding-simple_ovarian_cyst");
        await choose(page, "us_simple_applicability-applicable");
        await page.locator("#us_size").fill(size);
        await expect(page.locator("#us_peritoneal_nodules-lesion_attributed")).toBeChecked();
        await expect(page.locator("#us_nodule_target")).toHaveValue("");
        await calculate(page);
        await expect(result(page)).toContainText(/category pending/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");

        await page.locator("#us_nodule_target").fill("1");
        await calculate(page);
        await checkReports(page, context, [
          new RegExp(`O-RADS US ${grade} -.{0,75}lesion #2`, "i"), plan, /Lesion malignancy risk:/i, /nodules attributed on imaging to lesion #1/i,
          /current assessment is for lesion #2/i, /Overall management:.{0,180}highest.{0,40}(?:O-RADS|score|category)/i,
          /Separate peritoneal care:.{0,200}lesion #1/i,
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

    test("smooth solid reclassification with color score 2 or 3 directs review of shadowing without assuming an intermediate-risk lesion", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard and PDF checks use Chromium.");
      await simple(page, "premenopausal", "8");
      await separateFindings(page);
      await choose(page, "us_finding-solid");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_solid_contour-smooth");
      for (const color of ["2", "3"]) {
        await choose(page, "us_color_score-" + color);
        for (const shadow of ["yes", "no"]) {
          await choose(page, "us_shadowing-" + shadow);
          await choose(page, "us_simple_applicability-diagnostic_adnexal");
          await calculate(page);
          const neutral = [/category pending/i, /Lesion management:/i, /shadowing/i, /(?:specialist|ACR|source)/i];
          const premature = [/O-RADS Category:|Malignancy Risk:|gynecologic.oncology consultation|oncologist.s protocol/i];
          for (const expected of neutral) await expect(result(page)).toContainText(expected);
          for (const forbidden of premature) await expect(result(page)).not.toContainText(forbidden);
          if (color === "3" && shadow === "yes") await checkReports(page, context, neutral, premature);
        }
      }
    });

    test("an old lesion-specific nodule attribution must be reconfirmed for the reselected lesion", async ({ page }) => {
      await simple(page, "premenopausal", "10");
      await separateFindings(page, "none", "lesion_attributed");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("5");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_solid_component-papillae_1_3_confirmed");
      await expect(page.locator("#us_peritoneal_nodules-lesion_attributed")).toBeChecked();
      await expect(page.locator("#us_nodule_target")).toHaveValue("");
      await calculate(page);
      await expect(result(page)).toContainText(/nodules/i);
      await expect(result(page)).not.toContainText(/O-RADS Category:|Malignancy Risk:/i);
      await page.locator("#us_nodule_target").fill("2");
      await calculate(page);
      await expect(result(page)).toContainText(/pending/i);
      await choose(page, "us_simple_applicability-diagnostic_adnexal");
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText(/nodules.*(?:attributed|linked)/i);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/gynecologic oncologist/i);
      await choose(page, "us_finding-simple_ovarian_cyst");
      await choose(page, "us_simple_applicability-applicable");
      await page.locator("#us_size").fill("10");
      await expect(page.locator("#us_nodule_target")).toHaveValue("");
      await calculate(page);
      await expect(result(page)).not.toContainText(/O-RADS Category:/i);
      await matchNodulesToTarget(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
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
      await choose(page, "us_finding-simple_ovarian_cyst");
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
    test("should return Category 3 for classic benign >=10cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-classic_benign"]').click();
      await page.fill('input[id="us_size"]', "11");
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1-10%")).toBeVisible();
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
      await expect(refLinks.filter({ hasText: /v2022 assessment categories/ })).toHaveAttribute("href", /Assessment-Categories\.pdf$/);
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
