import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

async function peritonealFindings(page, fluid = "none", nodules = "none") {
  await page.locator(`label[for="us_ascites-${fluid}"]`).click();
  await page.locator(`label[for="us_peritoneal_nodules-${nodules}"]`).click();
}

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
 * - ACR O-RADS US v2022 Assessment Categories and Management table and algorithm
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
      await expect(page.getByText(/normal ovary with no lesion at any menopausal status/i)).toBeVisible();
      await expect(page.getByText("MRI (O-RADS MRI):")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 0 - Incomplete", () => {
    test("should return Category 0 for incomplete US study", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-us_technical"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 0 - Incomplete")).toBeVisible();
      await expect(
        page.locator("text=Additional imaging required"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 2 - Almost Certainly Benign", () => {
    test("should return Category 2 for a 5 cm premenopausal simple ovarian cyst", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.fill('input[id="us_size"]', "5");
      await peritonealFindings(page);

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
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 3 - Low Risk", () => {
    test("should return Category 3 for large simple cyst >10cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_ovarian_cyst"]').click();
      await page.fill('input[id="us_size"]', "12");
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1% to <10%")).toBeVisible();
      await expect(page.getByText(/Gynecologist evaluation.*within 6 months/)).toBeVisible();
    });

    test("should return Category 3 for unilocular cyst with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="us_inner_wall-irregular_lt3"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Malignancy Risk: 1% to <10%");
      await expect(result).toContainText(/gynecologist evaluation.*within 6 months/i);
    });

    test("should return Category 3 for multilocular cyst with smooth walls, small size, low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_color_score-lesion_2"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByRole("status", { name: "Calculator results" })).toContainText(/gynecologist evaluation.*within 6 months/i);
    });

    test("should return Category 3 for solid smooth lesion with CS 1", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_confirmed"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-lesion_1"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Malignancy Risk: 1% to <10%");
      await expect(result).toContainText(/gynecologist evaluation.*within 6 months/i);
      await expect(result).toContainText(/solid lesion.*specialist ultrasound or MRI/i);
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
        .locator('label[for="us_solid_component-qualified_pp_1_3"]')
        .click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Malignancy Risk: 10% to <50%");
      await expect(result).toContainText(/gynecologist with gynecologic oncology consultation/i);
      await expect(result).toContainText(/specialist ultrasound.*MRI with O-RADS MRI scor/i);
    });

    test("should return Category 4 for multilocular with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-irregular_lt3"]').click();
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_color_score-lesion_2"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Malignancy Risk: 10% to <50%");
      await expect(result).toContainText(/gynecologist with gynecologic oncology consultation/i);
    });

    test("should return Category 4 for multilocular with solid component and low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-qualified_nonpapillary"]').click();
      await page.locator('label[for="us_color_score-lesion_2"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
    });

    test("smooth solid lesion with CS 3 needs shadowing assessment before assigning Category 4", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_confirmed"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-lesion_3"]').click();
      await peritonealFindings(page);

      const result = page.getByRole("status", { name: "Calculator results" });
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText(/broad or diffuse acoustic shadowing/i);
      await expect(result).not.toContainText("O-RADS Category:");

      await page.locator('label[for="us_shadowing-no"]').click();
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(result).toContainText("Malignancy Risk: 10% to <50%");
      await expect(result).toContainText(/gynecologist with gynecologic oncology consultation/i);
      await expect(result).toContainText(/specialist ultrasound.*MRI with O-RADS MRI scor/i);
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
        .locator('label[for="us_solid_component-qualified_pp_4_plus"]')
        .click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*50%/)).toBeVisible();
      await expect(
        page.getByText(/referral to gynecologic oncologist/i),
      ).toBeVisible();
    });

    test("should return Category 5 for multilocular with solid component and high CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular_3_plus"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_solid_component-qualified_nonpapillary"]').click();
      await page.locator('label[for="us_color_score-lesion_3"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });

    test("should return Category 5 for solid lesion with irregular contour", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_confirmed"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-irregular"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(
        page.getByText(/referral to gynecologic oncologist/i),
      ).toBeVisible();
    });

    test("should return Category 5 for solid smooth lesion with CS 4", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid_confirmed"]').click();
      await page.fill('input[id="us_size"]', "3");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-lesion_4"]').click();
      await peritonealFindings(page);

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
    });
  });

  test.describe("O-RADS US v2022 simple cyst and peritoneal assessment", () => {
    const choose = (page, id) => page.locator(`label[for="${id}"]`).click();
    const result = (page) => page.getByRole("status", { name: "Calculator results" });
    const calculate = (page) => page.getByRole("button", { name: "Calculate", exact: true }).click();

    async function loadedCalculatorModule(page) {
      return page.evaluate(() => performance.getEntriesByType("resource").map(entry => entry.name).find(url =>
        /\/(?:assets\/ORADS-[^/]+\.js|src\/components\/calculators\/ORADS\.jsx)$/.test(new URL(url).pathname)));
    }

    async function startSimpleCyst(page, status, size) {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, `us_menopausal-${status}`);
      await choose(page, "us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill(size);
    }

    test("no ovarian lesion is US 1 without a menopausal-status prerequisite", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      for (const status of [null, "premenopausal", "postmenopausal"]) {
        if (status) await choose(page, `us_menopausal-${status}`);
        await choose(page, "us_finding-no_lesion");
        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 1");
        await expect(result(page)).toContainText(/malignancy risk:.*N\/A/i);
      }
    });

    test("unexplained fluid or nodules with no lesion cannot produce an oncology referral", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-postmenopausal");
      await choose(page, "us_finding-no_lesion");
      for (const [fluid, nodules, observation] of [
        ["qualifying_unexplained", "none", /ascites with no other identified cause/i],
        ["none", "unexplained", /peritoneal nodules with no other identified cause/i],
      ]) {
        await peritonealFindings(page, fluid, nodules);
        await expect(page.getByRole("radiogroup", { name: /morphology category/i })).toHaveCount(0);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 1");
        await expect(result(page)).toContainText(observation);
        await expect(result(page)).toContainText(/other causes/i);
        await expect(result(page)).not.toContainText(/referral to gynecologic oncologist/i);
      }
      await choose(page, "us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("10");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5");
      await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);
    });

    test("a physiologic cyst needs a confirmed pattern, size and premenopausal context", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_menopausal-premenopausal");
      await choose(page, "us_finding-physiologic");
      await peritonealFindings(page);
      await page.locator("#us_size").fill("3");
      await calculate(page);
      await expect(result(page).getByRole("alert")).toBeVisible();
      await choose(page, "us_physiologic_pattern-follicle");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 1");
      await choose(page, "us_physiologic_pattern-corpus_luteum");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 1");
      await choose(page, "us_menopausal-postmenopausal");
      await calculate(page);
      await expect(result(page).getByRole("alert")).toBeVisible();
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(page.getByRole("radiogroup", { name: /morphology category/i })).toHaveCount(0);
    });

    for (const [status, size, score, management] of [
      ["premenopausal", "3", 1, /no routine imaging follow-up/i],
      ["premenopausal", "5", 2, /no routine imaging follow-up/i],
      ["premenopausal", "8", 2, /follow-up ultrasound in 12 months/i],
      ["premenopausal", "9.99", 2, /follow-up ultrasound in 12 months/i],
      ["premenopausal", "10", 3, /if not surgically excised.*within 6 months/i],
      ["postmenopausal", "3", 2, /no routine imaging follow-up/i],
      ["postmenopausal", "3.01", 2, /follow-up ultrasound in 12 months/i],
    ]) {
      test(`${status} simple ovarian cyst at ${size} cm has US ${score} management`, async ({ page }) => {
        await startSimpleCyst(page, status, size);
        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        await expect(result(page)).toContainText(management);
      });
    }

    test("US 2 with unexplained ascites includes an investigation before routine surveillance", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "8");
      await peritonealFindings(page, "qualifying_unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2");
      await expect(result(page)).toContainText(/ascites with no other identified cause/i);
      await expect(result(page)).toContainText(/other causes/i);
      await expect(result(page)).not.toContainText(/oncolog/i);
      await peritonealFindings(page, "qualifying_other_cause");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2");
      await expect(result(page)).toContainText(/confirmed separate cause/i);
      await expect(result(page)).toContainText(/12 months/i);
    });

    test("the ascites control explains the fluid threshold for either uterine position", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "10");
      const question = page.getByRole("radiogroup", { name: /peritoneal fluid and ascites/i }).locator("..");
      const definition = question.getByText(/antevert.*fundus/i).filter({ visible: true }).first();
      await expect(definition).toBeVisible();
      await expect(definition).toContainText(/cul-de-sac/i);
      await expect(definition).toContainText(/retrovert.*anterior and superior/i);
      await expect(definition).toContainText(/between the uterus and (?:the )?(?:urinary )?bladder.*physiologic/i);
      await expect(question.getByRole("radio", { name: /fluid present below the threshold/i })).toBeVisible();
    });

    for (const [scenario, fluid, nodules, score, observation] of [
      ["physiologic vesicouterine fluid in a retroverted uterus", "nonqualifying", "none", 3, /below the threshold for O-RADS ascites/i],
      ["separately explained ascites", "qualifying_other_cause", "none", 3, /separate cause/i],
      ["peritoneal nodules without ascites", "none", "unexplained", 5, /peritoneal nodules/i],
      ["explained ascites with unexplained nodules", "qualifying_other_cause", "unexplained", 5, /peritoneal nodules/i],
    ]) {
      test(`${scenario} on a confirmed 10 cm cyst gives US ${score}`, async ({ page }) => {
        await startSimpleCyst(page, "premenopausal", "10");
        await peritonealFindings(page, fluid, nodules);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        await expect(result(page)).toContainText(observation);
        if (score === 3) await expect(result(page)).not.toContainText(/oncolog/i);
      });
    }

    for (const [scenario, score, finding] of [
      ["postmenopausal normal ovary and unexplained ascites", 1, "Qualifying ascites with no other identified cause"],
      ["8 cm simple cyst and unexplained nodules", 2, "Peritoneal nodules with no other identified cause"],
    ]) {
      test(`${scenario} exports the lesion category and separate investigation`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Chromium supports the clipboard and rendered PDF check.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        if (score === 1) {
          await choose(page, "modality-us");
          await choose(page, "study_complete-yes");
          await choose(page, "us_menopausal-postmenopausal");
          await choose(page, "us_finding-no_lesion");
          await peritonealFindings(page, "qualifying_unexplained");
        } else {
          await startSimpleCyst(page, "premenopausal", "8");
          await peritonealFindings(page, "none", "unexplained");
        }
        await calculate(page);
        const [screen, copied, printed] = await collectReports(page);
        for (const report of [screen, copied, printed]) {
          const compact = report.replace(/\s+/g, "").toLowerCase();
          expect(compact).toContain(`o-radsus${score}`);
          expect(compact).toContain(finding.replace(/\s+/g, "").toLowerCase());
          expect(compact).toContain("othercauses");
          if (score === 2) {
            expect(compact).toContain("conditionalcystplan");
            expect(compact).toContain("ifthecystremainsindependentlymanagedasus2aftertheperitonealevaluation");
            expect(compact).toContain("follow-upultrasoundin12months");
          }
        }
        expect(copied).not.toMatch(/referral to gynecologic oncologist/i);
        expect(copied).not.toMatch(/^Management:\s*(?:Follow-up ultrasound in 12 months|No routine imaging follow-up)\.?\s*$/im);
      });
    }

    test("a papillary lesion retains oncology follow-through while ascites is investigated", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await choose(page, "us_solid_component-qualified_pp_1_3");
      const rows = [
        ["qualifying_cause_uncertain", ["Final O-RADS US category pending", "US 4 on morphology", "Involve gynecologic oncology", "cause is uncertain"]],
        ["qualifying_other_cause", ["O-RADS US 4 - Intermediate Risk", "gynecologic oncology consultation"]],
        ["qualifying_unexplained", ["O-RADS US 5 - High Risk", "Referral to gynecologic oncologist", "Imaging per gynecologic oncology protocol"]],
      ];
      for (const [fluid, phrases] of rows) {
        await peritonealFindings(page, fluid);
        await calculate(page);
        for (const report of await collectReports(page)) {
          const compact = report.replace(/\s+/g, "").toLowerCase();
          for (const phrase of phrases) expect(compact).toContain(phrase.replace(/\s+/g, "").toLowerCase());
        }
      }
    });

    test("an explained finding cannot clear an unresolved second finding", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "10");
      await peritonealFindings(page, "qualifying_other_cause", "present_cause_uncertain");
      await calculate(page);
      await expect(result(page)).toContainText(/ascites/i);
      await expect(result(page)).toContainText(/nodul/i);
      await expect(result(page)).not.toContainText("O-RADS Category");
    });

    test("missing cyst size and uncertain ascites have distinct reporting outcomes", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "");
      await peritonealFindings(page);
      await calculate(page);
      await expect(result(page).getByRole("alert")).toContainText(/positive lesion size/i);
      await expect(result(page)).not.toContainText("O-RADS Category");
      await page.locator("#us_size").fill("10");
      await peritonealFindings(page, "uncertain");
      await calculate(page);
      await expect(result(page)).toContainText(/uncertain/i);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/morphology assessment/i);
    });

    async function collectReports(page) {
      await page.getByRole("button", { name: /^copy results$/i }).click();
      const clipboard = await page.evaluate(() => navigator.clipboard.readText());
      await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = "yes"; }; });
      await page.getByRole("button", { name: /^print results$/i }).click();
      await expect(page.locator("body")).toHaveAttribute("data-print-requested", "yes");
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const pdf = await getDocument({ data: new Uint8Array(await page.pdf()), useSystemFonts: true }).promise;
      try {
        const pages = [];
        for (let number = 1; number <= pdf.numPages; number++) {
          const printedPage = await pdf.getPage(number);
          const content = await printedPage.getTextContent();
          pages.push(content.items.map((item) => item.str).join(" "));
        }
        return [await result(page).innerText(), clipboard, pages.join(" ")];
      } finally {
        await pdf.destroy();
      }
    }

    for (const [fluid, score, reportText] of [
      ["qualifying_unexplained", 5, ["Referral to gynecologic oncologist", "Imaging per gynecologic oncology protocol"]],
      ["nonqualifying", 3, ["Fluid present below the threshold for O-RADS ascites", "Gynecologist evaluation", "within 6 months"]],
    ]) {
      test(`US ${score} with ${fluid} fluid agrees across screen, clipboard and print`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Chromium supports the clipboard and rendered PDF check.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await startSimpleCyst(page, "premenopausal", "10");
        await peritonealFindings(page, fluid);
        await calculate(page);
        for (const report of await collectReports(page)) {
          const contents = report.replace(/\s+/g, "").toLowerCase();
          expect(contents).toContain("o-radscategory:");
          for (const phrase of [`O-RADS US ${score}`, ...reportText]) {
            expect(contents).toContain(phrase.replace(/\s+/g, "").toLowerCase());
          }
        }
      });
    }

    test("US adequacy distinguishes absent or unvisualized ovaries from technical limitations", async ({ page }) => {
      await choose(page, "modality-us");
      await expect(page.locator("#study_complete-no")).toHaveCount(0);
      await choose(page, "study_complete-us_not_applicable");
      await peritonealFindings(page, "qualifying_unexplained");
      await calculate(page);
      await expect(result(page)).toContainText(/not applicable/i);
      await expect(result(page)).toContainText(/ascites with no other identified cause/i);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await choose(page, "study_complete-us_expected_not_seen");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 0");
      await expect(result(page)).toContainText(/repeat ultrasound or MRI/i);
      await expect(result(page)).toContainText(/ascites with no other identified cause/i);
      await choose(page, "study_complete-us_indeterminate");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/descriptor|character|indeterminate/i);
    });

    test("one visualized ovary can be assessed using that ovary's findings", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-us_one_visualized");
      await choose(page, "us_finding-simple_ovarian_cyst");
      await page.locator("#us_size").fill("8");
      await peritonealFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2");
      await expect(result(page)).toContainText(/12 months/i);
    });

    test("US 0 reports the observed findings in either exam-entry order", async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Chromium supports the clipboard and rendered PDF check.");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const ascites = "qualifying_unexplained";
      const nodules = "present_cause_uncertain";
      const reports = [];
      for (const initiallyComplete of [true, false]) {
        if (initiallyComplete) {
          await startSimpleCyst(page, "premenopausal", "10");
          await peritonealFindings(page, ascites, nodules);
          await choose(page, "study_complete-us_technical");
        } else {
          // Switching back from another modality starts a different US exam.
          await choose(page, "modality-mri");
          await choose(page, "modality-us");
          await expect(page.locator("#study_complete-us_technical")).not.toBeChecked();
          await choose(page, "study_complete-us_technical");
          await expect(page.locator(`#us_ascites-${ascites}`)).not.toBeChecked();
          await expect(page.locator(`#us_peritoneal_nodules-${nodules}`)).not.toBeChecked();
          await peritonealFindings(page, ascites, nodules);
        }
        await expect(page.locator(`#us_ascites-${ascites}`)).toBeChecked();
        await expect(page.locator(`#us_peritoneal_nodules-${nodules}`)).toBeChecked();
        await calculate(page);
        const [screen, copied, printed] = await collectReports(page);
        for (const text of [screen, copied, printed]) {
          const compact = text.replace(/\s+/g, "").toLowerCase();
          for (const phrase of ["O-RADS US 0", "Repeat ultrasound or MRI", "Peritoneal findings:",
            "Qualifying ascites with no other identified cause", "Peritoneal nodules are present, but their cause is uncertain"]) {
            expect(compact).toContain(phrase.replace(/\s+/g, "").toLowerCase());
          }
        }
        expect(copied).not.toMatch(/malignancy risk|oncolog/i);
        reports.push(copied);
      }
      expect(reports[1]).toBe(reports[0]);
    });

    for (const size of ["", "8", "11"]) {
      test(`an uncharacterized classic lesion at ${size || "unmeasured"} cm requires the specific ACR row`, async ({ page }) => {
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await choose(page, "us_menopausal-postmenopausal");
        await choose(page, "us_finding-classic_benign");
        await page.locator("#us_size").fill(size);
        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(/subtype|specific.*lesion|ovarian.*extraovarian/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        await expect(result(page)).not.toContainText(/no imaging follow-up needed|no routine imaging follow-up|\b0 ?cm\b/i);
        await expect(page.locator('input[name="us_morphology_baseline"]')).toHaveCount(0);
        await peritonealFindings(page, "none", "unexplained");
        await calculate(page);
        await expect(result(page)).toContainText(/nodules with no other identified cause/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");
      });
    }

    test("removing a solid component clears its Doppler score before assessing the cyst", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_solid_component-qualified_pp_1_3");
      await choose(page, "us_color_score-lesion_3");
      await peritonealFindings(page, "none", "unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await choose(page, "us_solid_component-none");
      await expect(page.locator("#us_color_score-lesion_3")).toHaveCount(0);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 2 -");
      await expect(result(page)).toContainText(/investigate other causes/i);
      await expect(result(page)).not.toContainText(/referral to gynecologic oncologist/i);
      await choose(page, "us_solid_component-qualified_pp_1_3");
      await expect(page.locator("#us_color_score-lesion_3")).not.toBeChecked();
    });

    for (const [finding, color, size, baseline] of [
      ["bilocular", 2, "9.99", 2], ["bilocular", 4, "9.99", 2],
      ["multilocular_3_plus", 2, "9.99", 3], ["multilocular_3_plus", 4, "9.99", 4],
      ["bilocular", 4, "10", 3], ["multilocular_3_plus", 2, "10", 4],
    ]) {
      test(`${finding} at ${size} cm with CS ${color} has US ${baseline} morphology`, async ({ page }) => {
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await choose(page, `us_finding-${finding}`);
        await page.locator("#us_size").fill(size);
        await choose(page, "us_inner_wall-smooth");
        await choose(page, "us_solid_component-none");
        await choose(page, `us_color_score-lesion_${color}`);
        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${baseline} -`);
        const management = { 2: /follow-up ultrasound in 6 months/i,
          3: /gynecologist evaluation.*within 6 months/i, 4: /gynecologic oncology consultation/i };
        await expect(result(page)).toContainText(management[baseline]);

        // The same observed ascites/nodules have distinct implications at a US 2 baseline.
        await peritonealFindings(page, color === 2 ? "qualifying_unexplained" : "none", color === 4 ? "unexplained" : "none");
        await calculate(page);
        await expect(result(page)).toContainText(color === 2 ? /ascites with no other identified cause/i : /nodules with no other identified cause/i);
        if (baseline === 2) {
          await expect(result(page)).toContainText("O-RADS US 2 -");
          await expect(result(page)).toContainText(/investigate other causes/i);
          await expect(result(page)).not.toContainText(/referral to gynecologic oncologist/i);
        } else {
          await expect(result(page)).toContainText("O-RADS US 5 -");
          await expect(result(page)).toContainText(/referral to gynecologic oncologist.*imaging per gynecologic oncology protocol/i);
        }
      });
    }

    test("diagnostic uncertainty about locule count uses the higher applicable category", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-septated_count_uncertain");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_solid_component-none");
      for (const [color, score] of [[2, 3], [4, 4]]) {
        await choose(page, `us_color_score-lesion_${color}`);
        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        await expect(result(page)).toContainText(score === 3 ? /within 6 months/i : /gynecologic oncology consultation/i);
        await peritonealFindings(page, "qualifying_unexplained");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 5 -");
        await expect(result(page)).toContainText(/ascites with no other identified cause/i);
      }
    });

    test("diagnostic uncertainty about the unilocular solid component uses the higher supported category", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_solid_component-qualified_pp_uncertain");
      await peritonealFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
    });

    test("unilocular cyst with a confirmed nonpapillary solid component has US 4 morphology", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("4");
      await choose(page, "us_solid_component-qualified_nonpapillary");
      await peritonealFindings(page);
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 4 -");
      await expect(result(page)).toContainText(/gynecologic oncology consultation/i);
      await peritonealFindings(page, "qualifying_unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/ascites with no other identified cause/i);
      await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
    });

    for (const [fluid, nodules, observation] of [
      ["qualifying_unexplained", "none", "Qualifying ascites with no other identified cause"],
      ["none", "unexplained", "Peritoneal nodules with no other identified cause"],
    ]) {
      test(`a confirmed primarily solid lesion with ${observation.toLowerCase()} gives US 5 before subtype`, async ({ page, context, browserName }) => {
        test.skip(browserName !== "chromium", "Chromium supports clipboard and PDF checks.");
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await expect(page.locator('label[for="us_finding-solid_confirmed"]')).toContainText(/at least 80%|≥80%/i);
        await choose(page, "us_finding-solid_confirmed");
        await page.locator("#us_size").fill("8");
        await expect(page.locator('input[id^="us_solid_contour-"]:checked, input[id^="us_color_score-"]:checked, input[id^="us_shadowing-"]:checked')).toHaveCount(0);
        await peritonealFindings(page, fluid, nodules);
        await calculate(page);
        for (const report of await collectReports(page)) {
          const text = report.replace(/\s+/g, "").toLowerCase();
          for (const phrase of ["O-RADS US 5", "8 cm", observation, "Referral to gynecologic oncologist", "Imaging per gynecologic oncology protocol"]) {
            expect(text).toContain(phrase.replace(/\s+/g, "").toLowerCase());
          }
        }

        await peritonealFindings(page);
        await calculate(page);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        await expect(result(page)).toContainText(/US 3, 4 or 5 on morphology/i);
        await expect(result(page)).toContainText(/8 cm/i);
        await expect(result(page)).not.toContainText(/referral to gynecologic oncologist/i);

        await peritonealFindings(page, fluid, nodules);
        await choose(page, "study_complete-us_technical");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 0 -");
        await expect(result(page)).toContainText(observation);
        await choose(page, "study_complete-us_not_applicable");
        await calculate(page);
        await expect(result(page)).toContainText(/not applicable/i);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        await expect(result(page)).toContainText(observation);
      });
    }

    async function restoreSharedPeritoneal(page, prior) {
      await expect(page.locator(`#peritoneal-${prior}`)).toHaveCount(0);
      // This tab briefly presents the former combined field to restore its original value.
      // Restore the real visibility rule before exercising any current inputs or reports.
      const restoreVisibility = await page.evaluateHandle(async url => {
        const definition = Object.values(await import(url)).find(item => item?.id === "orads");
        const earlier = definition.fields.find(field => field.id === "peritoneal");
        const original = earlier.showIf;
        earlier.showIf = () => true;
        return () => { earlier.showIf = original; };
      }, await loadedCalculatorModule(page));
      await page.locator("#us_size").fill("10");
      await choose(page, `peritoneal-${prior}`);
      await restoreVisibility.evaluate(restore => restore());
      await restoreVisibility.dispose();
    }

    test("separate current peritoneal observations resolve the earlier combined finding on the same exam", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "9");
      await restoreSharedPeritoneal(page, "present");

      await choose(page, "us_ascites-none");
      await calculate(page);
      await expect(result(page)).not.toContainText("O-RADS Category:");
      await expect(result(page)).toContainText(/earlier|previous|historical/i);
      await expect(result(page)).toContainText(/nodules/i);
      await choose(page, "us_peritoneal_nodules-none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/gynecologist evaluation.*within 6 months/i);
      await expect(result(page)).toContainText(/reconcil|supersed/i);
      await choose(page, "us_ascites-qualifying_other_cause");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 3 -");
      await expect(result(page)).toContainText(/ascites with a confirmed separate cause/i);
      await choose(page, "us_peritoneal_nodules-unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5 -");
      await expect(result(page)).toContainText(/nodules with no other identified cause/i);
      await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
      await expect(page.locator("#us_size")).toHaveValue("10");
    });

    for (const [finding, category] of [["simple_ovarian_cyst", 3], ["unilocular", 4]]) {
      test(`a stored shared negative cannot close the current US ${category} peritoneal assessment`, async ({ page }) => {
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await choose(page, `us_finding-${finding}`);
        await page.locator("#us_size").fill("9");
        if (finding === "unilocular") await choose(page, "us_solid_component-qualified_pp_1_3");
        await restoreSharedPeritoneal(page, "none");
        await calculate(page);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        await expect(result(page)).toContainText(/ascites|peritoneal fluid/i);
        await expect(result(page)).toContainText(/nodules/i);
        // Keep both current entries blank until one independently qualifying feature is documented.
        await choose(page, "us_peritoneal_nodules-unexplained");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 5 -");
        await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
        await choose(page, "us_peritoneal_nodules-none");
        await calculate(page);
        await expect(result(page)).not.toContainText("O-RADS Category:");
        for (const fluid of ["none", "qualifying_other_cause"]) {
          await choose(page, `us_ascites-${fluid}`);
          await calculate(page);
          await expect(result(page)).toContainText(`O-RADS US ${category} -`);
          await expect(result(page)).toContainText(category === 3 ? /gynecologist evaluation.*within 6 months/i : /gynecologic oncology consultation/i);
        }
      });
    }

    test("a restored Doppler answer without an assessable ovary cannot establish lesion flow", async ({ page }) => {
      const results = await page.evaluate(async url => {
        const def = Object.values(await import(url)).find(item => item?.id === "orads");
        return ["us_not_applicable", "us_indeterminate"].map(study_complete => def.compute({
          modality: "us", study_complete, us_color_score: "parenchymal_only",
        }));
      }, await loadedCalculatorModule(page));
      for (const restored of results) {
        expect(restored["O-RADS Category"]).toBeUndefined();
        expect(restored["Doppler assessment"]).toBeUndefined();
        expect(restored["Unresolved US observations"]).toMatch(/Doppler|flow/i);
        expect(JSON.stringify(restored)).not.toMatch(/no flow in the assessed lesion/i);
      }
    });

    test("the cystic tissue control distinguishes mimics from qualifying luminal tissue", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-unilocular");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_inner_wall-smooth");
      await peritonealFindings(page);
      const definitions = page.getByRole("radiogroup", { name: /solid.*component/i }).locator("..");
      await expect(definitions).toBeVisible();
      for (const term of [/3\s*mm/i, /wall/i, /sept/i, /lumen/i, /blood products|clot/i, /dermoid/i, /(?:three|3) sides/i]) {
        await expect(definitions).toContainText(term);
      }
      for (const [value, score] of [["excluded_contents", 2], ["qualified_nonpapillary", 4], ["qualified_pp_1_3", 4], ["qualified_pp_4_plus", 5]]) {
        await choose(page, `us_solid_component-${value}`);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        const management = { 2: /ultrasound in 6 months/i, 4: /gynecologic oncology consultation/i, 5: /imaging per gynecologic oncology protocol/i };
        await expect(result(page)).toContainText(management[score]);
      }
    });

    test("bilocular cyst with qualifying tissue uses intralesional Doppler flow", async ({ page }) => {
      await choose(page, "modality-us");
      await choose(page, "study_complete-yes");
      await choose(page, "us_finding-bilocular");
      await page.locator("#us_size").fill("8");
      await choose(page, "us_solid_component-qualified_solid");
      await peritonealFindings(page);
      const definitions = page.getByRole("radiogroup", { name: /color score/i }).locator("..");
      await expect(definitions).toBeVisible();
      await expect(definitions).toContainText(/intralesional|within the lesion|flow in the lesion/i);
      await expect(definitions).toContainText(/ovarian (?:parenchym|tissue)|parenchymal/i);
      for (const [flow, score] of [["parenchymal_only", 4], ["lesion_2", 4], ["lesion_3", 5]]) {
        await choose(page, `us_color_score-${flow}`);
        await calculate(page);
        await expect(result(page)).toContainText(`O-RADS US ${score} -`);
        await expect(result(page)).toContainText(score === 4 ? /gynecologic oncology consultation/i : /imaging per gynecologic oncology protocol/i);
        if (flow === "parenchymal_only") await expect(result(page)).toContainText(/no flow in the assessed lesion.*CS 1/i);
      }
    });

    test("legacy solid findings require confirmation even with a contour or Doppler score", async ({ page }) => {
      // The retired primary value cannot be selected in the current form. Replay its original fields
      // through the calculator module loaded by this browser, then exercise the current form.
      const samples = [
        { contour: "smooth", color: "2", shadow: "broad_diffuse", nodules: "unexplained" },
        { contour: "irregular", nodules: "none" },
        { contour: "smooth", color: "4", nodules: "none" },
      ];
      const moduleUrl = await loadedCalculatorModule(page);
      const reports = await page.evaluate(async ({ moduleUrl, samples }) => {
        const definition = Object.values(await import(moduleUrl)).find(item => item?.id === "orads");
        return samples.map(({ contour, color, shadow, nodules }) => definition.compute({
          modality: "us", study_complete: "yes", us_finding: "solid", us_size: "8",
          us_solid_contour: contour, us_color_score: color, us_shadowing: shadow,
          us_ascites: "none", us_peritoneal_nodules: nodules,
        }));
      }, { moduleUrl, samples });
      for (const [index, restored] of reports.entries()) {
        expect(restored["O-RADS Category"]).toBeUndefined();
        expect(restored["Malignancy Risk"]).toBeUndefined();
        expect(restored.Management).toMatch(/confirm|reselect|select the current/i);
        expect(JSON.stringify(restored)).toMatch(/80%/);
        expect(restored.Management).not.toMatch(/oncolog/i);
        if (samples[index].nodules === "unexplained") {
          expect(restored["Peritoneal findings"]).toMatch(/nodules with no other identified cause/i);
          expect(restored.Management).toMatch(/investigate other causes/i);
        }
      }

      for (const { contour, color, shadow, nodules } of samples) {
        await page.reload();
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await expect(page.locator("#us_finding-solid")).toHaveCount(0);
        await choose(page, "us_finding-solid_confirmed");
        await page.locator("#us_size").fill("8");
        await choose(page, `us_solid_contour-${contour}`);
        if (color) await choose(page, `us_color_score-lesion_${color}`);
        if (shadow) await choose(page, `us_shadowing-${shadow}`);
        await peritonealFindings(page, "none", nodules);
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 5 -");
        await expect(result(page)).toContainText(/referral to gynecologic oncologist/i);
        await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
      }
    });

    for (const color of [2, 3]) {
      test(`solid smooth lesion with CS ${color} distinguishes true shadowing from edge artifact`, async ({ page }) => {
        await choose(page, "modality-us");
        await choose(page, "study_complete-yes");
        await choose(page, "us_finding-solid_confirmed");
        await choose(page, "us_solid_contour-smooth");
        await choose(page, `us_color_score-lesion_${color}`);
        await peritonealFindings(page);
        for (const [shadow, score] of [["broad_diffuse", 3], ["edge_only", 4], ["no", 4]]) {
          await choose(page, `us_shadowing-${shadow}`);
          await calculate(page);
          await expect(result(page)).toContainText(`O-RADS US ${score} -`);
          await expect(result(page)).toContainText(score === 3 ? /specialist ultrasound or MRI/i : /gynecologic oncology consultation/i);
        }
        await choose(page, "us_shadowing-uncertain");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 4 -");
        await expect(result(page)).toContainText(/gynecologic oncology consultation/i);
        await peritonealFindings(page, "none", "unexplained");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 5 -");
        await expect(result(page)).toContainText(/nodules.*no other identified cause/i);
        await expect(result(page)).toContainText(/imaging per gynecologic oncology protocol/i);
        await choose(page, "study_complete-us_technical");
        await calculate(page);
        await expect(result(page)).toContainText("O-RADS US 0 -");
        await expect(result(page)).toContainText(/repeat ultrasound or MRI/i);
      });
    }

    test("changing modality starts a new exam and clears its peritoneal observation", async ({ page }) => {
      await startSimpleCyst(page, "premenopausal", "10");
      await peritonealFindings(page, "qualifying_unexplained");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS US 5");
      await choose(page, "modality-mri");
      await expect(page.locator("#study_complete-yes")).not.toBeChecked();
      await expect(result(page)).toHaveCount(0);
      await choose(page, "study_complete-yes");
      await choose(page, "mri_finding-paraovarian");
      await expect(page.locator("#peritoneal-present")).not.toBeChecked();
      await choose(page, "peritoneal-none");
      await calculate(page);
      await expect(result(page)).toContainText("O-RADS MRI 2");
      await choose(page, "modality-us");
      await expect(page.locator("#study_complete-yes")).not.toBeChecked();
      await choose(page, "study_complete-yes");
      await expect(page.locator("#us_finding-simple_ovarian_cyst")).not.toBeChecked();
      await expect(page.locator("#us_ascites-qualifying_unexplained")).not.toBeChecked();
      await expect(page.locator("#us_peritoneal_nodules-none")).not.toBeChecked();
      await expect(result(page)).toHaveCount(0);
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
      await expect(page.getByText("Andreotti RF").first()).toBeVisible();
      await expect(page.getByText("Thomassin-Naggara").first()).toBeVisible();
    });

    test("expanding references reveals the advertised sources and the ACR ultrasound lexicon", async ({ page }) => {
      const section = page.locator(".references-section");
      const links = section.getByRole("link");
      const expand = section.getByRole("button", { name: /show \d+ more references?/i });
      await expect(links).toHaveCount(3);
      const hiddenCount = Number((await expand.innerText()).match(/\d+/)[0]);
      const lexicon = section.getByRole("link", { name: /O-RADS US v2022 Lexicon/i });
      await expect(lexicon).toHaveCount(0);
      await expand.click();
      await expect(links).toHaveCount(3 + hiddenCount);
      await expect(lexicon).toBeVisible();
      await expect(lexicon).toHaveAttribute("href", /\/O-RADS-Ultrasound-v2022-Lexicon\.pdf$/);
    });

    test("should have valid PubMed links for primary sources", async ({
      page,
    }) => {
      // O-RADS US 2020 paper (within first 3 references, always visible)
      const usLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/31687921/"]',
      );
      await expect(usLink).toBeVisible();
      await expect(usLink).toContainText("Radiology. 2020");

      // O-RADS MRI paper (within first 3 references, always visible)
      const mriLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/35040672/"]',
      );
      await expect(mriLink).toBeVisible();
      await expect(mriLink).toContainText("Radiology. 2022");
    });

    test("should have links to ACR O-RADS official resources", async ({
      page,
    }) => {
      // The US assessment table and resource page are in the expanded references.
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-RADS/Ultrasound"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("ACR");
      await expect(page.getByRole("link", { name: /ACR O-RADS US v2022 Assessment Categories/ })).toHaveAttribute(
        "href",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf",
      );
    });
  });
});
