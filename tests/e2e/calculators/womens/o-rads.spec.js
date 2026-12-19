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
 * - 3: Low risk (1 to <10% malignancy)
 * - 4: Intermediate risk (10 to <50% malignancy)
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
 * - ACR O-RADS US v2022 Assessment Categories (simple and selected non-simple US lesions)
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
        page.getByText("US v2022 guidance covers simple ovarian cysts and selected non-simple cystic and solid lesions."),
      ).toBeVisible();
      await expect(
        page.getByText(/Radulator requires “None” for peritoneal findings/),
      ).toBeVisible();
      await expect(page.getByText("MRI (O-RADS MRI):")).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 0 - Incomplete", () => {
    test("should return Category 0 for incomplete US study", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-no"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 0 - Incomplete")).toBeVisible();
      await expect(
        page.locator("text=Additional imaging required"),
      ).toBeVisible();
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
    test("should return Category 2 for simple cyst <10cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_cyst"]').click();
      await page.fill('input[id="us_size"]', "5");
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
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
    });
  });

  test.describe("O-RADS US Category 3 - Low Risk", () => {
    test("should return Category 3 for large simple cyst >=10cm", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_cyst"]').click();
      await page.fill('input[id="us_size"]', "12");
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1 to <10%")).toBeVisible();
      await expect(page.locator("text=Gynecologist evaluation")).toBeVisible();
    });

    test("should return Category 3 for unilocular cyst with irregular wall", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-unilocular"]').click();
      await page.fill('input[id="us_size"]', "4");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1 to <10%")).toBeVisible();
    });

    test("should return Category 3 for multilocular cyst with smooth walls, small size, low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-smooth"]').click();
      await page.locator('label[for="us_color_score-2"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.locator("text=consider follow-up US within 6 months")).toBeVisible();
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
      await expect(page.locator("text=Also consider a US specialist")).toBeVisible();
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
      await page
        .locator('label[for="us_solid_component-papillary_1_3"]')
        .click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10 to <50%")).toBeVisible();
      await expect(
        page.locator("text=gynecologic oncologist consultation"),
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
      await page.locator('label[for="us_solid_component-none"]').click();
      await page.locator('label[for="us_inner_wall-irregular"]').click();
      await expect(page.locator('input[name="us_color_score"]')).toHaveCount(0);
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 10 to <50%")).toBeVisible();
    });

    test("should return Category 4 for multilocular with solid component and low CS", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-multilocular"]').click();
      await page.fill('input[id="us_size"]', "5");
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
      await page.locator('label[for="us_shadowing-no"]').click();
      await page.locator('label[for="peritoneal-none"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 4 - Intermediate Risk"),
      ).toBeVisible();
      await expect(
        page.locator("text=MRI with an O-RADS MRI score"),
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

  test.describe("US v2022 non-simple morphology and reassessment", () => {
    const choose = (page, id) => page.locator(`label[for="${id}"]`).click();
    async function start(page, finding) {
      for (const id of ["modality-us", "study_complete-yes", "us_menopausal-premenopausal", "us_finding-" + finding, "peritoneal-none"]) {
        await choose(page, id);
      }
      await page.fill("#us_size", "6");
    }
    async function calculate(page, expected) {
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText(expected);
      return result;
    }

    test("a change that removes suspicious tissue requires explicit correction", async ({ page }) => {
      await start(page, "unilocular");
      await page.fill("#us_size", "4");
      await choose(page, "us_solid_component-papillary_4_plus");
      const result = await calculate(page, "O-RADS US 5");
      let warning;
      page.once("dialog", (dialog) => {
        warning = dialog.message();
        return dialog.dismiss();
      });
      await choose(page, "us_finding-simple_cyst");
      expect(warning).toContain("≥4 papillary projections");
      expect(warning).toContain("Gynecologic oncologist referral");
      await expect(page.locator("#us_finding-unilocular")).toBeChecked();
      await expect(page.locator("#us_solid_component-papillary_4_plus")).toBeChecked();
      await expect(result).toContainText("O-RADS US 5");

      page.once("dialog", (dialog) => dialog.accept());
      await choose(page, "us_finding-simple_cyst");
      await expect(result).toHaveCount(0);
      await calculate(page, "O-RADS US 2");
      await choose(page, "us_finding-unilocular");
      await expect(page.locator("#us_solid_component-papillary_4_plus")).not.toBeChecked();
      await calculate(page, "Assess the cyst for a qualifying solid component");
    });

    test("adding a septum requires reinspection before another low-risk report", async ({ page }) => {
      await start(page, "unilocular");
      await page.fill("#us_size", "3");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      await calculate(page, "O-RADS US 2");
      await choose(page, "us_finding-bilocular");
      await expect(page.locator("#us_solid_component-none")).not.toBeChecked();
      await choose(page, "us_solid_component-none");
      await expect(page.locator("#us_inner_wall-smooth")).not.toBeChecked();
      await choose(page, "us_inner_wall-irregular");
      await calculate(page, "O-RADS US 4");
    });

    test("retains an irregular wall through cyst switches and protects the normal path", async ({ page }) => {
      await start(page, "bilocular");
      await page.fill("#us_size", "4");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-irregular");
      await calculate(page, "O-RADS US 4");

      await choose(page, "us_finding-multilocular");
      await expect(page.locator("#us_inner_wall-irregular")).toBeChecked();
      await expect(page.locator('label[for="us_inner_wall-irregular"]')).toBeVisible();
      const pending = await calculate(page, "At least O-RADS US 4");
      await expect(pending).toContainText("gynecologic oncologist consultation");
      await expect(pending).toContainText("irregular wall or septum");

      let warning;
      page.once("dialog", async (dialog) => {
        warning = dialog.message();
        await dialog.dismiss();
      });
      await choose(page, "us_finding-simple_cyst");
      expect(warning).toContain("irregular inner wall or septum");
      await expect(page.locator("#us_finding-multilocular")).toBeChecked();
      await expect(pending).toContainText("At least O-RADS US 4");

      let normalWarning;
      page.once("dialog", async (dialog) => {
        normalWarning = dialog.message();
        await dialog.accept();
      });
      await choose(page, "us_finding-normal");
      expect(normalWarning).toContain("irregular inner wall or septum");
      await expect(page.locator("#us_finding-normal")).toBeChecked();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(page.getByRole("status", { name: "Calculator results" })).toContainText(
        "O-RADS US 1",
      );
    });

    test("keeps retained observations in an incomplete report", async ({ page }) => {
      await start(page, "bilocular");
      await page.fill("#us_size", "4");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-irregular");
      await choose(page, "us_finding-multilocular");
      await choose(page, "study_complete-no");
      const result = await calculate(page, "O-RADS US 0");
      await expect(result).toContainText("Irregular inner wall or septation");
      await expect(result).toContainText("Largest diameter: 4 cm");
      await expect(result).toContainText("Keep any previously indicated specialist referral active");
    });

    test("keeps referral-driving color visible while reassessing a wall", async ({ page }) => {
      await start(page, "multilocular");
      await page.fill("#us_size", "4");
      await choose(page, "us_solid_component-solid");
      await choose(page, "us_color_score-4");
      await calculate(page, "O-RADS US 5");
      await choose(page, "us_solid_component-none");
      await expect(page.locator("#us_color_score-4")).toBeChecked();
      await expect(page.locator('label[for="us_color_score-4"]')).toBeVisible();
      const result = await calculate(page, "At least O-RADS US 4");
      await expect(result).toContainText("gynecologic oncologist consultation");
      await choose(page, "us_inner_wall-smooth");
      await expect(page.locator("#us_color_score-4")).toBeChecked();
      await calculate(page, "O-RADS US 4");
    });

    test("keeps same-lesion positive findings through reversible edits", async ({ page }) => {
      await start(page, "multilocular");
      await page.fill("#us_size", "4");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_color_score-4");
      await choose(page, "us_inner_wall-irregular");
      await choose(page, "us_inner_wall-smooth");
      await expect(page.locator("#us_color_score-4")).toBeChecked();
      await calculate(page, "O-RADS US 4");

      let warning;
      page.once("dialog", async (dialog) => {
        warning = dialog.message();
        await dialog.dismiss();
      });
      await choose(page, "us_finding-simple_cyst");
      expect(warning).toMatch(/CS 4|very strong Doppler flow/i);
      await expect(page.locator("#us_finding-multilocular")).toBeChecked();

      await choose(page, "us_inner_wall-irregular");
      await choose(page, "us_solid_component-solid");
      await choose(page, "us_solid_component-none");
      await expect(page.locator("#us_inner_wall-irregular")).toBeChecked();
      await calculate(page, "O-RADS US 4");

      await page.getByRole("button", { name: "Reset", exact: true }).click();
      await start(page, "solid");
      await choose(page, "us_solid_contour-smooth");
      await choose(page, "us_color_score-4");
      await choose(page, "us_solid_contour-irregular");
      await choose(page, "us_solid_contour-smooth");
      await expect(page.locator("#us_color_score-4")).toBeChecked();
      await calculate(page, "O-RADS US 5");
    });

    test("a large lesion cannot silently become normal via an incomplete reclassification", async ({ page }) => {
      await start(page, "multilocular");
      await page.fill("#us_size", "11");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      await calculate(page, "O-RADS US 4");
      await choose(page, "us_finding-bilocular");
      const pending = await calculate(page, "At least O-RADS US 3");
      await expect(pending).toContainText("Gynecologist evaluation");
      let warning;
      page.once("dialog", async (dialog) => {
        warning = dialog.message();
        await dialog.dismiss();
      });
      await choose(page, "us_finding-normal");
      expect(warning).toMatch(/bilocular cyst.*11 cm/i);
      await expect(page.locator("#us_finding-bilocular")).toBeChecked();
      await expect(pending).toContainText("Gynecologist evaluation");
    });

    test("requires confirmation before discarding high Doppler flow on a cyst switch", async ({ page }) => {
      await start(page, "multilocular");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_color_score-4");
      const result = await calculate(page, "O-RADS US 4");

      let warning;
      page.once("dialog", async (dialog) => {
        warning = dialog.message();
        await dialog.dismiss();
      });
      await choose(page, "us_finding-bilocular");
      expect(warning).toContain("CS 4");
      await expect(page.locator("#us_finding-multilocular")).toBeChecked();
      await expect(page.locator("#us_color_score-4")).toBeChecked();
      await expect(result).toContainText("O-RADS US 4");
    });

    test("10 cm hides the color field but requires confirmation before losing CS 4", async ({ page }) => {
      await start(page, "multilocular");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      await choose(page, "us_color_score-4");
      await calculate(page, "O-RADS US 4");
      await page.fill("#us_size", "10");
      await expect(page.locator("#us_color_score-4")).toHaveCount(0);
      const prior = await calculate(page, "O-RADS US 4");
      const prompts = [];
      page.once("dialog", async (dialog) => {
        prompts.push(dialog.message());
        await dialog.dismiss();
      });
      await choose(page, "us_finding-bilocular");
      expect(prompts[0]).toContain("CS 4");
      expect(prompts[0]).toContain("gynecologic oncologist consultation");
      await expect(page.locator("#us_finding-multilocular")).toBeChecked();
      await expect(prior).toContainText("gynecologic oncologist consultation");

      await choose(page, "study_complete-no");
      const incomplete = await calculate(page, "O-RADS US 0");
      await expect(incomplete).toContainText("Doppler color score: 4");
      await choose(page, "study_complete-yes");
      page.once("dialog", async (dialog) => {
        prompts.push(dialog.message());
        await dialog.accept();
      });
      await choose(page, "us_finding-bilocular");
      expect(prompts[1]).toContain("CS 4");
      await expect(page.locator("#us_finding-bilocular")).toBeChecked();
      await calculate(page, "At least O-RADS US 3");
      await choose(page, "study_complete-no");
      const corrected = await calculate(page, "O-RADS US 0");
      await expect(corrected).toContainText("bilocular cyst");
      await expect(corrected).not.toContainText("Doppler color score");
    });

    test("US 0 retains observed CS 4 after a solid contour change without assigning US 5", async ({ page }) => {
      await start(page, "solid");
      await choose(page, "us_solid_contour-smooth");
      await choose(page, "us_color_score-4");
      await calculate(page, "O-RADS US 5");
      await choose(page, "us_solid_contour-irregular");
      await expect(page.locator("#us_color_score-4")).toHaveCount(0);
      await choose(page, "study_complete-no");
      const result = await calculate(page, "O-RADS US 0");
      await expect(result).toContainText("Irregular outer contour");
      await expect(result).toContainText("Doppler color score: 4");
      await expect(result).toContainText("Keep any previously indicated specialist referral active");
      await expect(result).not.toContainText("O-RADS US 5");
    });

    test("technically incomplete Doppler keeps the observations in the US 0 report", async ({ page }) => {
      await start(page, "multilocular");
      await choose(page, "us_solid_component-papillary_1_3");
      await choose(page, "peritoneal-present");
      await choose(page, "study_complete-no");
      const result = await calculate(page, "O-RADS US 0");
      await expect(result).toContainText("1–3 papillary projections");
      await expect(result).toContainText("Ascites or peritoneal nodules");
      await expect(result).toContainText("Repeat US study or MRI");
    });

    test("nonpapillary unilocular tissue needs oncology consultation without Doppler", async ({ page }) => {
      await start(page, "unilocular");
      await choose(page, "us_solid_component-solid");
      await expect(page.locator('input[name="us_color_score"]')).toHaveCount(0);
      const result = await calculate(page, "O-RADS US 4 - Intermediate Risk");
      await expect(result).toContainText("gynecologic oncologist consultation");
      await choose(page, "peritoneal-present");
      await choose(page, "us_attribution-uncertain");
      await calculate(page, "At least O-RADS US 4");
      await expect(result).toContainText("gynecologic oncologist consultation");
      await expect(result).not.toContainText("O-RADS Category:");
      await choose(page, "us_attribution-other");
      await calculate(page, "O-RADS US 4 - Intermediate Risk");
      await choose(page, "peritoneal-none");
      await choose(page, "peritoneal-present");
      await expect(page.locator("#us_attribution-other")).not.toBeChecked();
      await calculate(page, "Resolve attribution before final scoring");
      page.once("dialog", (dialog) => dialog.accept());
      await choose(page, "us_finding-normal");
      await expect(page.locator("#peritoneal-present")).toBeChecked();
      await calculate(page, "Reconcile the peritoneal findings");
      await expect(result).not.toContainText("O-RADS Category:");
    });

    test("1–3 projections in a septated cyst use color and retain referral while incomplete", async ({ page }) => {
      await start(page, "multilocular");
      await choose(page, "us_solid_component-papillary_1_3");
      const result = await calculate(page, "Select the Doppler color score");
      await expect(result).toContainText("gynecologic oncologist consultation");
      await choose(page, "us_color_score-2");
      await calculate(page, "O-RADS US 4 - Intermediate Risk");
      await choose(page, "us_color_score-3");
      await calculate(page, "O-RADS US 5 - High Risk");
      await choose(page, "us_finding-unilocular");
      await expect(page.locator("#us_solid_component-papillary_1_3")).toBeChecked();
      await expect(page.locator('input[name="us_color_score"]')).toHaveCount(0);
      await calculate(page, "O-RADS US 4 - Intermediate Risk");
      await choose(page, "us_finding-bilocular");
      await expect(page.locator("#us_color_score-3")).toBeChecked();
      await calculate(page, "O-RADS US 5 - High Risk");
    });

    test("a smooth bilocular cyst uses 6 months below 10 cm and US 3 at exactly 10 cm", async ({ page }) => {
      await start(page, "bilocular");
      await choose(page, "us_solid_component-none");
      await choose(page, "us_inner_wall-smooth");
      const result = await calculate(page, "O-RADS US 2 - Almost Certainly Benign");
      await expect(result).toContainText("Follow-up US in 6 months");
      await page.fill("#us_size", "10");
      await calculate(page, "O-RADS US 3 - Low Risk");
      await expect(result).toContainText("Gynecologist evaluation");
    });

    test("a smooth solid lesion needs color and, for CS 2–3, qualifying shadowing", async ({ page }) => {
      await start(page, "solid");
      await choose(page, "us_solid_contour-smooth");
      await calculate(page, "Select the Doppler color score");
      await choose(page, "us_color_score-2");
      await calculate(page, "Assess broad or diffuse acoustic shadowing");
      await choose(page, "us_shadowing-yes");
      await calculate(page, "O-RADS US 3 - Low Risk");
      await choose(page, "us_solid_contour-irregular");
      await calculate(page, "O-RADS US 5 - High Risk");
      await choose(page, "us_solid_contour-smooth");
      await calculate(page, "Select the Doppler color score");
      await choose(page, "us_color_score-3");
      await expect(page.locator("#us_shadowing-yes")).not.toBeChecked();
    });

    for (const size of ["4", "11"]) {
      test(`pooled classic benign ${size} cm needs subtype-specific assessment`, async ({ page }) => {
        await start(page, "classic_benign");
        await page.fill("#us_size", size);
        const result = await calculate(page, "Classic Benign Lesions table, page 2");
        await expect(result).not.toContainText("O-RADS Category:");
        await expect(result).not.toContainText("no imaging follow-up");
      });
    }
  });

  test.describe("O-RADS US simple cyst - ACR O-RADS US v2022 rows", () => {
    // Expected results follow the simple cyst rows of the ACR O-RADS US v2022
    // assessment categories chart (release date November 2022). The complete
    // row set, with a citation per row, is in tests/fixtures/compute/orads.json.
    // Pass peritoneal: null to leave the peritoneal question unanswered.
    async function enterSimpleCyst(
      page,
      { menopausal, size, peritoneal = "none" },
    ) {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      if (menopausal) {
        await page.locator(`label[for="us_menopausal-${menopausal}"]`).click();
      }
      await page.locator('label[for="us_finding-simple_cyst"]').click();
      if (size) {
        await page.fill('input[id="us_size"]', size);
      }
      if (peritoneal) {
        await page.locator(`label[for="peritoneal-${peritoneal}"]`).click();
      }
      await page.click('button:has-text("Calculate")');
    }

    const GUIDANCE_ASSUMES =
      "Guidance Assumes: Initial exam of a confirmed ovarian simple cyst in an average-risk patient with no acute symptoms; size is the single largest diameter";

    test("premenopausal 8 cm simple cyst defaults to 12 months with an earlier imaging option", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { menopausal: "premenopausal", size: "8" });

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: <1%")).toBeVisible();
      await expect(
        page.getByText(
          "Management: Follow-up US in 12 months is the default. Consider earlier imaging if clinical factors warrant it.",
        ),
      ).toBeVisible();
      await expect(page.locator("text=No follow-up needed")).toHaveCount(0);
    });

    test("premenopausal 5 cm simple cyst needs no follow-up", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { menopausal: "premenopausal", size: "5" });

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(
        page.getByText("Management: No follow-up needed"),
      ).toBeVisible();
    });

    test("premenopausal 3 cm simple cyst is a follicle (Category 1)", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { menopausal: "premenopausal", size: "3" });

      await expect(
        page.locator("text=O-RADS US 1 - Normal/Physiologic"),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk: N/A")).toBeVisible();
      await expect(
        page.getByText("Management: No follow-up needed"),
      ).toBeVisible();
      await expect(page.getByText("Lesion: Follicle 3cm")).toBeVisible();
    });

    test("keeps ambiguous US measurements visible and withholds size-based results until corrected", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-simple_cyst"]').click();

      const size = page.locator("#us_size");
      await size.focus();
      await page.keyboard.type("1,7");
      await expect(size).toHaveValue("1,7");
      await page.locator('label[for="peritoneal-none"]').click();
      await page.getByRole("button", { name: "Calculate" }).click();
      const report = page.getByRole("status", { name: "Calculator results" });
      await expect(report).toContainText("Use a period for decimals");
      await expect(report).not.toContainText("O-RADS Category");
      await expect(page.getByRole("button", { name: "Copy results", exact: true })).toHaveCount(0);

      await size.fill("1.7");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(report).toContainText("O-RADS US 1 - Normal/Physiologic");
      await expect(report).toContainText("Lesion: Follicle 1.7cm");
      await size.fill("1,000");
      await expect(report).toHaveCount(0);
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(report).toContainText("Use a period for decimals");
      await expect(report).not.toContainText("Malignancy Risk");
    });

    test("postmenopausal 3 cm simple cyst needs no follow-up", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { menopausal: "postmenopausal", size: "3" });

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(
        page.getByText("Management: No follow-up needed"),
      ).toBeVisible();
    });

    test("postmenopausal 4 cm simple cyst defaults to 12 months with an earlier imaging option", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { menopausal: "postmenopausal", size: "4" });

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Management: Follow-up US in 12 months is the default. Consider earlier imaging if clinical factors warrant it.",
        ),
      ).toBeVisible();
    });

    test("simple cyst of exactly 10 cm is Category 3", async ({ page }) => {
      await enterSimpleCyst(page, { menopausal: "premenopausal", size: "10" });

      await expect(page.locator("text=O-RADS US 3 - Low Risk")).toBeVisible();
      await expect(page.getByText("Malignancy Risk: 1 to <10%")).toBeVisible();
      await expect(
        page.getByText(
          "Management: Gynecologist evaluation; if not surgically excised, consider follow-up US within 6 months",
        ),
      ).toBeVisible();
    });

    test("simple cyst without a size asks for the size", async ({ page }) => {
      await enterSimpleCyst(page, { menopausal: "premenopausal" });

      await expect(
        page.locator("text=Please enter the lesion size in cm."),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk:")).toHaveCount(0);
    });

    test("simple cyst without menopausal status asks for the status", async ({
      page,
    }) => {
      await enterSimpleCyst(page, { size: "4" });

      await expect(
        page.locator("text=Please select menopausal status."),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk:")).toHaveCount(0);
    });

    test("postmenopausal 3 cm simple cyst without a peritoneal answer asks for it", async ({
      page,
    }) => {
      await enterSimpleCyst(page, {
        menopausal: "postmenopausal",
        size: "3",
        peritoneal: null,
      });

      await expect(
        page.locator("text=Please select peritoneal/omental findings."),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk:")).toHaveCount(0);
      await expect(page.locator("text=No follow-up needed")).toHaveCount(0);
    });

    test("premenopausal 2 cm simple cyst without a peritoneal answer asks for it", async ({
      page,
    }) => {
      await enterSimpleCyst(page, {
        menopausal: "premenopausal",
        size: "2",
        peritoneal: null,
      });

      await expect(
        page.locator("text=Please select peritoneal/omental findings."),
      ).toBeVisible();
      await expect(page.getByText("Malignancy Risk:")).toHaveCount(0);
      await expect(page.locator("text=No follow-up needed")).toHaveCount(0);
    });

    test("answering None after the peritoneal prompt gives the routine result", async ({
      page,
    }) => {
      await enterSimpleCyst(page, {
        menopausal: "postmenopausal",
        size: "3",
        peritoneal: null,
      });
      await expect(
        page.locator("text=Please select peritoneal/omental findings."),
      ).toBeVisible();

      await page.locator('label[for="peritoneal-none"]').click();
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=O-RADS US 2 - Almost Certainly Benign"),
      ).toBeVisible();
      await expect(
        page.getByText("Management: No follow-up needed"),
      ).toBeVisible();
      await expect(
        page.locator("text=Please select peritoneal/omental findings."),
      ).toHaveCount(0);
    });

    // ACR assessment table, note ††. A combined positive answer does not
    // establish that the cyst caused the finding, even when size is known.
    for (const inputs of [
      { menopausal: "postmenopausal", size: "3" },
      { menopausal: "premenopausal" },
      { size: "8" },
    ]) {
      test(`positive peritoneal findings require attribution (${inputs.menopausal ?? "no status"}, ${inputs.size ?? "no size"})`, async ({
        page,
      }) => {
        await enterSimpleCyst(page, { ...inputs, peritoneal: "present" });
        await expect(
          page.getByText("Ascites or peritoneal nodules require assessment"),
        ).toBeVisible();
        await expect(
          page.getByText(/other causes of ascites.*O-RADS US 1 or 2/),
        ).toBeVisible();
        await expect(
          page.getByText(/If the findings are attributable.*O-RADS US 5.*refer to a gynecologic oncologist/),
        ).toBeVisible();
        await expect(page.getByText("O-RADS Category:")).toHaveCount(0);
        await expect(page.getByText("Guidance Assumes:")).toHaveCount(0);
        await expect(page.getByText(/Source:.*v2022.*††/)).toBeVisible();
      });
    }

    test("clearing a positive answer restores routine guidance only after explicit None", async ({
      page,
    }) => {
      await enterSimpleCyst(page, {
        menopausal: "premenopausal",
        size: "8",
        peritoneal: "present",
      });
      await expect(page.getByText("Attribution:")).toBeVisible();
      await page.locator('label[for="peritoneal-none"]').click();
      await page.click('button:has-text("Calculate")');
      await expect(page.getByText("O-RADS US 2 - Almost Certainly Benign")).toBeVisible();
      await expect(page.getByText("Attribution:")).toHaveCount(0);
      await expect(page.getByText(/refer to a gynecologic oncologist/)).toHaveCount(0);
    });

    test("simple cyst option names a confirmed ovarian cyst and size is the largest diameter", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();

      await expect(
        page.locator('label[for="us_finding-simple_cyst"]'),
      ).toHaveText(
        "Simple ovarian cyst (confirmed ovarian, not paraovarian; unilocular, anechoic, smooth thin wall)",
      );

      await page.locator('label[for="us_finding-simple_cyst"]').click();

      await expect(page.locator('label[for="us_size"]')).toContainText(
        "Lesion Size (cm)",
      );
      await expect(page.locator('label[for="us_size"]')).toContainText(
        "Single largest diameter",
      );
    });

    test("every simple cyst result states what the guidance assumes", async ({
      page,
    }) => {
      // One case per result type: follicle, no follow-up, 12 months, Category 3.
      // The lesion line differs in every case, so each pass reads a new result.
      const cases = [
        { menopausal: "premenopausal", size: "2", lesion: "Follicle 2cm" },
        { menopausal: "premenopausal", size: "4", lesion: "Simple cyst 4cm" },
        { menopausal: "postmenopausal", size: "5", lesion: "Simple cyst 5cm" },
        {
          menopausal: "postmenopausal",
          size: "10",
          lesion: "Large simple cyst 10cm",
        },
      ];
      for (const { lesion, ...simpleCyst } of cases) {
        await enterSimpleCyst(page, simpleCyst);
        await expect(page.getByText(`Lesion: ${lesion}`)).toBeVisible();
        await expect(page.getByText(GUIDANCE_ASSUMES)).toHaveCount(1);
        await expect(
          page.getByText("Source: ACR O-RADS US v2022, Assessment Categories, p. 1. See the first reference for surveillance guidance."),
        ).toBeVisible();
        await expect(page.locator(".references-section a").first()).toHaveAttribute(
          "href",
          "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf",
        );
      }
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

  test.describe("Peritoneal findings", () => {
    test("requires attribution for an otherwise US 3 solid lesion", async ({
      page,
    }) => {
      await page.locator('label[for="modality-us"]').click();
      await page.locator('label[for="study_complete-yes"]').click();
      await page.locator('label[for="us_menopausal-premenopausal"]').click();
      await page.locator('label[for="us_finding-solid"]').click();
      await page.fill('input[id="us_size"]', "5");
      await page.locator('label[for="us_solid_contour-smooth"]').click();
      await page.locator('label[for="us_color_score-1"]').click();
      await page.locator('label[for="peritoneal-present"]').click();

      await page.click('button:has-text("Calculate")');
      await expect(page.getByText(/Resolve attribution before final scoring/)).toBeVisible();
      await expect(page.getByText("O-RADS Category:")).toHaveCount(0);
      await page.locator('label[for="us_attribution-lesion"]').click();
      await page.click('button:has-text("Calculate")');
      await expect(page.locator("text=O-RADS US 5 - High Risk")).toBeVisible();
      await expect(page.getByText(/Malignancy Risk:.*50%/)).toBeVisible();
      await expect(page.getByText(/Imaging per gynecologic oncologist protocol/)).toBeVisible();
    });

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

    test("should have correct number of reference links", async ({ page }) => {
      // Expand the references to include the governing concepts.
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const refLinks = page.locator(".references-section a.reference-link");
      await expect(refLinks).toHaveCount(7);
      await expect(refLinks.filter({ hasText: "Governing Concepts" })).toHaveAttribute(
        "href",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS-Ultrasound-v2022-Governing-Concepts.pdf",
      );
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
      // Expand the references to expose the ACR resource page.
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        '.references-section a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/O-Rads"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("ACR");
    });
  });
});
