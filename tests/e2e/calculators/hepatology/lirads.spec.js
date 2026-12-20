/**
 * LI-RADS v2018 Calculator - E2E Tests
 *
 * Tests the Liver Imaging Reporting and Data System calculator for
 * hepatocellular carcinoma (HCC) risk stratification in at-risk patients.
 *
 * Test Coverage:
 * - LR-1: Definitely benign (0% HCC)
 * - LR-2: Probably benign (~14% HCC)
 * - LR-3: Intermediate probability (38-40% HCC)
 * - LR-4: Probably HCC (67-74% HCC)
 * - LR-5: Definitely HCC (92-95% HCC)
 * - LR-M: Malignant, not HCC-specific (93-100% malignancy)
 *   (targetoid mass -> LR-M; nontargetoid LR-M feature -> LR-M only when LR-5
 *   criteria are not met; no dead end or stale hidden values)
 * - LR-TIV: Tumor in vein
 * - LR-NC: Not categorizable (inadequate study)
 * - Ancillary feature adjustments
 * - Diagnostic table algorithm
 * - Reference verification
 */

import { test, expect } from "@playwright/test";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";
import {
  navigateToCalculator,
  verifyThemeConsistency,
  verifyMobileResponsive,
} from "../../../helpers/calculator-test-helper.js";

const CALCULATOR_NAME = "LI-RADS v2018";

// Compare the complete findings row, separately from warnings that name exclusions.
async function expectAncillaryReport(page, expected) {
  const results = page.getByRole("status", { name: "Calculator results" });
  const value = results.getByText(expected, { exact: true });
  await expect(value).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(value).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => {
    window.copiedReport = "";
    navigator.clipboard.writeText = async (text) => { window.copiedReport = text; };
  });
  await page.getByRole("button", { name: /^(Copy results|Results copied)$/ }).click();
  const line = await page.evaluate(() =>
    window.copiedReport.split("\n").find((text) => text.startsWith("Ancillary Features:")),
  );
  expect(line).toBe("Ancillary Features: " + expected);
}

async function selectDiagnosticInputs(page) {
  await page.locator('label[for="study_adequate-adequate"]').click();
  await page.locator('label[for="observation_context-untreated_unproven"]').click();
}

test.describe("LI-RADS v2018 Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, CALCULATOR_NAME);

    // Verify calculator loaded
    await expect(page.getByTestId('calculator-title').first()).toContainText("LI-RADS v2018");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("LI-RADS v2018");
      await expect(
        page.getByTestId('calculator-info-text'),
      ).toContainText("Liver Imaging Reporting and Data System");
    });

    test("should display info section with LI-RADS explanation", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-info-text')).toContainText("hepatocellular carcinoma");
      await expect(page.getByTestId('calculator-info-text')).toContainText("LR-1");
      await expect(page.getByTestId('calculator-info-text')).toContainText("LR-5");
    });

    test("should have initial checkbox for at-risk population", async ({
      page,
    }) => {
      await expect(
        page.getByText("Patient in LI-RADS At-Risk Population"),
      ).toBeVisible();
    });
  });

  test.describe("LR-NC - Not Categorizable (Inadequate Study)", () => {
    test("requires an eligible observation even with inadequate images", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });
      await page.locator('label[for="high_risk_population"]').click();
      await page.locator('label[for="study_adequate-inadequate"]').click();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results).toContainText("Select the observation context");
      await expect(results).not.toContainText("LR-NC");
      await page.locator('label[for="observation_context-untreated_unproven"]').click();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results).toContainText("LR-NC (Not Categorizable)");
      await expect(results).toContainText("alternative diagnostic imaging within 3 months");
    });

    test("single-phase selection withdraws a previous score or LR-NC and disables export", async ({ page }) => {
      const result = page.getByRole("status", { name: "Calculator results" });
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const exports = page.getByRole("button", { name: /^(Copy results|Print Results)$/i });
      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-definitely_benign"]').click();
      for (const [quality, category] of [["adequate", "LR-1"], ["inadequate", "LR-NC"]]) {
        await page.locator("#study_adequate-" + quality).check();
        await calculate.click();
        await expect(result).toContainText(category);
        await expect(exports).toHaveCount(2);
        await page.locator("#study_adequate-not_eligible").check();
        await expect(exports).toHaveCount(0);
        await calculate.click();
        await expect(result).toContainText("single-phase or noncontrast study is not eligible");
        await expect(result).not.toContainText("LI-RADS Category");
        await expect(exports).toHaveCount(0);
      }
    });

    for (const [context, route] of [
      ["treated", "Treatment Response"],
      ["path_proven_malignancy", "pathology diagnosis"],
      ["path_proven_nonhepatocellular_benign", "pathology diagnosis"],
    ]) {
      test(`quality changes preserve the exclusion for ${context}`, async ({ page }) => {
        const results = page.getByRole("status", { name: "Calculator results" });
        const observation = page.locator(`#observation_context-${context}`);
        await page.locator('label[for="high_risk_population"]').click();
        await page.locator('label[for="study_adequate-adequate"]').click();
        await observation.check();
        for (const quality of ["adequate", "inadequate", "adequate"]) {
          await page.locator(`#study_adequate-${quality}`).check();
          await expect(observation).toBeVisible();
          await expect(observation).toBeChecked();
          await page.getByRole("button", { name: "Calculate", exact: true }).click();
          await expect(results).toContainText(route);
          await expect(results).not.toContainText("LI-RADS Category");
          await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);
        }
      });
    }
  });

  test.describe("LR-TIV - Tumor in Vein", () => {
    test("should classify as LR-TIV when definite tumor in vein", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      // Enable at-risk population and adequate study
      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);

      // Select tumor in vein
      await page.locator('label[for="tumor_in_vein"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.getByText("LR-TIV (Tumor in Vein)", { exact: true })).toBeVisible();
      // The definition is the Core's any-vein criterion (printed p. 21), not only portal or hepatic veins.
      await expect(
        results.getByText(/^Definite tumor in vein: unequivocal enhancing soft tissue in a vein, with or without a visible parenchymal mass$/),
      ).toBeVisible();
      await expect(results.getByText(/portal or hepatic veins/)).toHaveCount(0);
      await expect(
        results.locator("text=Contraindication to liver transplantation"),
      ).toBeVisible();
    });
  });

  test.describe("LR-1 - Definitely Benign", () => {
    test("should classify as LR-1 for definitely benign observation", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);

      // Select definitely benign
      await page.locator('label[for="benign_status-definitely_benign"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-1")).toBeVisible();
      await expect(results.locator("text=Definitely Benign")).toBeVisible();
      await expect(results.locator("text=0%").first()).toBeVisible();
      await expect(
        results.locator("text=Return to routine surveillance"),
      ).toBeVisible();
    });
  });

  test.describe("LR-2 - Probably Benign", () => {
    test("should classify as LR-2 for probably benign observation", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);

      // Select probably benign
      await page.locator('label[for="benign_status-probably_benign"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        results.getByText("LR-2 (Probably Benign)", { exact: true }),
      ).toBeVisible();
      await expect(results).toContainText("already clinically assessed as LR-2");
      await expect(results.locator("text=~14%")).toBeVisible();
    });

    test("should require explicit distinctive-nodule assessment before ancillary upgrade", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      const distinctive = page.locator('label[for="benign_status-distinctive_nodule"]');
      await expect(distinctive).toContainText("background nodules");
      await distinctive.click();
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();
      await page.locator('select[id="ancillary_malignancy"]').selectOption("restricted_diffusion");
      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-3").first()).toBeVisible();
      await expect(results.locator("text=Base Category (before ancillary)")).toBeVisible();
      await expect(results).toContainText("background nodules");
      await expect(results.locator("text=LR-2").first()).toBeVisible();
    });
  });

  test.describe("LR-M - Malignant, Not HCC-Specific", () => {
    test("should classify as LR-M with targetoid features", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);

      // Select indeterminate for benign status
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Enable LR-M features
      await page.locator('label[for="has_lrm_features"]').click();

      // Major features stay on screen until a targetoid feature is selected
      await expect(page.locator('input[id="observation_size"]')).toBeVisible();

      // Select targetoid features
      await page.locator('label[for="lrm_rim_aphe"]').click();
      await page.locator('label[for="lrm_peripheral_washout"]').click();

      // A targetoid mass is LR-M whatever its major features, so they are hidden
      await expect(page.locator('input[id="observation_size"]')).toHaveCount(0);

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-M").first()).toBeVisible();
      await expect(results.locator("text=Not HCC-Specific")).toBeVisible();
      await expect(results.locator("text=93-100%")).toBeVisible();
      await expect(results.getByText("Multidisciplinary discussion for tailored workup, which often includes biopsy", { exact: true })).toBeVisible();
      await expect(results.getByText("Targetoid mass", { exact: true })).toBeVisible();
    });

    test("should keep LR-5 when a nontargetoid LR-M feature is present but LR-5 criteria are met", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.locator('label[for="has_lrm_features"]').click();
      await page.locator('label[for="lrm_necrosis"]').click();

      // Nontargetoid features need the major features to check LR-5 criteria
      await expect(page.locator('input[id="observation_size"]')).toBeVisible();

      // >=20 mm, nonrim APHE + washout meets LR-5 criteria
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-5").first()).toBeVisible();
      await expect(results.locator("text=Definitely HCC")).toBeVisible();
      await expect(
        results.locator("text=LR-M not assigned: LR-5 criteria met"),
      ).toBeVisible();
      await expect(
        results.locator("text=lower certainty of hepatocellular origin"),
      ).toBeVisible();
      await expect(results.locator("text=Not HCC-Specific")).toHaveCount(0);
    });

    test("should assign LR-M for a nontargetoid LR-M feature when LR-5 criteria are not met", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.locator('label[for="has_lrm_features"]').click();
      await page.locator('label[for="lrm_infiltrative"]').click();

      // >=20 mm, nonrim APHE, no additional major feature: diagnostic table LR-4
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-M").first()).toBeVisible();
      await expect(results.locator("text=Not HCC-Specific")).toBeVisible();
      await expect(
        results.locator(
          "text=LR-5 criteria not met (diagnostic table: LR-4)",
        ),
      ).toBeVisible();
    });

    test("should ask for a feature when LR-M Features Present has none selected", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.locator('label[for="has_lrm_features"]').click();

      // The major features are not hidden by the checkbox alone
      await expect(page.locator('input[id="observation_size"]')).toBeVisible();

      await page.click('button:has-text("Calculate")');

      await expect(
        results.getByText(/is checked but no LR-M feature is selected/),
      ).toBeVisible();
      await expect(results.locator("text=LI-RADS Category")).toHaveCount(0);
    });

    test("should ignore LR-M features hidden by unchecking LR-M Features Present", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Diagnostic table LR-4 (>=20 mm, nonrim APHE, no additional feature)
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.locator('label[for="has_lrm_features"]').click();
      await page.locator('label[for="lrm_marked_restriction"]').click();
      await page.click('button:has-text("Calculate")');
      await expect(results.locator("text=LR-M").first()).toBeVisible();

      // Unchecking the box hides the feature list; its stale value must not count
      await page.locator('label[for="has_lrm_features"]').click();
      await expect(page.locator('[id="lrm_marked_restriction"]')).toHaveCount(0);
      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(results.locator("text=Probably HCC")).toBeVisible();
      await expect(results.locator("text=Not HCC-Specific")).toHaveCount(0);
    });

    test("should classify as LR-M with rim APHE", async ({ page }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Fill in size
      await page.fill('input[id="observation_size"]', "25");

      // Select rim APHE (directly triggers LR-M)
      await page.locator('label[for="aphe-rim"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-M").first()).toBeVisible();
      await expect(
        results.locator("text=intrahepatic cholangiocarcinoma"),
      ).toBeVisible();
    });
  });

  test.describe("LR-3 - Intermediate Probability", () => {
    test("should classify as LR-3 for observation without APHE, <20mm, 0 additional features", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size <20mm, no APHE
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-3")).toBeVisible();
      await expect(results.locator("text=Intermediate Probability")).toBeVisible();
      await expect(results.locator("text=38-40%")).toBeVisible();
      await expect(
        results.locator("text=Repeat imaging in 3-6 months"),
      ).toBeVisible();
    });

    test("should classify as LR-3 for observation with APHE, <10mm, 0 additional features", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size <10mm with APHE
      await page.fill('input[id="observation_size"]', "8");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-3")).toBeVisible();
    });
  });

  test.describe("LR-4 - Probably HCC", () => {
    test("should classify as LR-4 for observation with APHE, <10mm, 1 additional feature", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size <10mm with APHE + washout
      await page.fill('input[id="observation_size"]', "8");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(results.locator("text=Probably HCC")).toBeVisible();
      await expect(results.locator("text=67-74%")).toBeVisible();
    });

    test("should classify as LR-4 for observation with APHE, >=20mm, 0 additional features", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size >=20mm with APHE only
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
    });

    test("should classify as LR-4 for 10-19mm with APHE + capsule only", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size 10-19mm with APHE + capsule (no washout or threshold growth)
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-present"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(
        results.locator(
          "text=capsule alone (without washout or threshold growth) yields LR-4",
        ),
      ).toBeVisible();
    });
  });

  test.describe("LR-5 - Definitely HCC", () => {
    test("should classify as LR-5 for observation with APHE, >=20mm, 1+ additional features", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size >=20mm with APHE + washout
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-5").first()).toBeVisible();
      await expect(results.locator("text=Definitely HCC")).toBeVisible();
      await expect(results.locator("text=92-95%")).toBeVisible();
      await expect(
        results.locator("text=Multidisciplinary discussion for consensus management"),
      ).toBeVisible();
    });

    test("should classify as LR-5 for 10-19mm with APHE + washout", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size 10-19mm with APHE + washout
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-5").first()).toBeVisible();
    });

    test("should classify as LR-5 for 10-19mm with APHE + threshold growth", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size 10-19mm with APHE + threshold growth
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-present"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-5").first()).toBeVisible();
      await expect(results.locator("text=Threshold growth").first()).toBeVisible();
    });
  });

  test.describe("Ancillary Feature Adjustments", () => {
    test("should upgrade LR-3 to LR-4 with ancillary features favoring malignancy", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Set up LR-3 scenario
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      // Add ancillary feature favoring malignancy
      await page
        .locator('select[id="ancillary_malignancy"]')
        .selectOption("restricted_diffusion");

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(
        results.locator("text=Upgraded from LR-3 to LR-4"),
      ).toBeVisible();
    });

    test("should downgrade LR-5 to LR-4 with ancillary features favoring benignity", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Set up LR-5 scenario
      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      // Add ancillary feature favoring benignity
      await page
        .locator('select[id="ancillary_benign"]')
        .selectOption("size_stability");

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(
        results.locator("text=Downgraded from LR-5 to LR-4"),
      ).toBeVisible();
    });

    test("should downgrade LR-3 to LR-2 when an ancillary feature favors benignity", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // LR-3 from the diagnostic table (<20 mm, no APHE, no additional feature)
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page
        .locator('select[id="ancillary_benign"]')
        .selectOption("size_stability");

      await page.click('button:has-text("Calculate")');

      // One category down, not to LR-1
      await expect(results.locator("text=LR-2").first()).toBeVisible();
      await expect(results.locator("text=Probably Benign")).toBeVisible();
      await expect(
        results.locator("text=Downgraded from LR-3 to LR-2"),
      ).toBeVisible();
      await expect(results.locator("text=LR-1")).toHaveCount(0);
    });

    test("should not adjust category when conflicting ancillary features present", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Set up LR-3 scenario
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      // Add conflicting ancillary features
      await page
        .locator('select[id="ancillary_malignancy"]')
        .selectOption("restricted_diffusion");
      await page
        .locator('select[id="ancillary_benign"]')
        .selectOption("size_stability");

      await page.click('button:has-text("Calculate")');

      // Conflicting ancillary features cancel out: category stays LR-3 and the
      // app applies no adjustment (the "Ancillary Adjustment" row is only shown
      // when the category actually changes), so no adjustment text is rendered.
      await expect(results.locator("text=LR-3").first()).toBeVisible();
      await expect(
        results.locator("text=Upgraded from LR-3"),
      ).toHaveCount(0);
      await expect(
        results.locator("text=Downgraded"),
      ).toHaveCount(0);
    });
  });

  test.describe("Edge Cases and Validation", () => {
    test("should require explicit at-risk population assessment", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      // Don't enable at-risk population
      await page.click('button:has-text("Calculate")');

      await expect(
        results.locator("text=Confirm whether the patient meets the LI-RADS at-risk population criteria"),
      ).toBeVisible();
    });

    test("should show error when size and APHE not provided for diagnostic table", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Don't fill in size or APHE
      await page.click('button:has-text("Calculate")');

      await expect(
        results.locator(
          "text=Please complete observation size and APHE assessment",
        ),
      ).toBeVisible();
    });

    test("requires a real measurement and distinguishes uncertainty from missing answers", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const size = page.locator("#observation_size");
      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await size.fill("-1");
      await page.locator('label[for="aphe-nonrim"]').click();
      await calculate.click();
      await expect(results).toContainText("positive observation size");
      await size.fill("15");
      await calculate.click();
      await expect(results).toContainText('Nonperipheral "Washout"');
      await expect(results).not.toContainText("HCC Probability");
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await page.locator('label[for="washout-uncertain"]').click();
      await page.locator('label[for="capsule-present"]').click();
      await calculate.click();
      await expect(results).toContainText("Complete the assessment for Threshold Growth");
      await page.locator('label[for="threshold_growth-no_prior"]').click();
      await calculate.click();
      await expect(results).toContainText("LR-4 (Probably HCC)");
      await expect(results).toContainText("Washout: Uncertain (counted as absent)");
      await expect(results).toContainText("No adequate prior CT/MRI");
      await expect(results).not.toContainText("Threshold Growth: Absent");

      await page.locator('label[for="washout-present"]').click();
      await calculate.click();
      await expect(results).toContainText("LR-5 (Definitely HCC)");
      await size.selectText();
      await size.pressSequentially("1,7");
      await expect(size).toHaveValue("1,7");
      await expect(results).toHaveCount(0);
      await calculate.click();
      await expect(results).toContainText("positive observation size");
      await size.fill("1.7");
      await calculate.click();
      await expect(results).toContainText("LR-4 (Probably HCC)");
      await checkMeasurementTransfers(page, ["observation_size"], "LR-4 (Probably HCC)");
      await page.locator('label[for="aphe-rim"]').click();
      await calculate.click();
      await expect(results).toContainText("LR-M");
      await expect(results).not.toContainText("No adequate prior CT/MRI");
    });

    test("should note that <10mm cannot be LR-5", async ({ page }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // Size <10mm with multiple features (would be LR-5 if larger)
      await page.fill('input[id="observation_size"]', "8");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-present"]').click();
      await page.locator('label[for="threshold_growth-present"]').click();

      await page.click('button:has-text("Calculate")');

      // .first(): the v2018 threshold-growth note also mentions LR-4
      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(
        results.locator("text=<10mm cannot be categorized as LR-5"),
      ).toBeVisible();
    });

    test("should show the v2018 threshold growth definition", async ({ page }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // The field distinguishes the serial-comparison intervals and does not
      // impose a 10 mm minimum on subthreshold growth.
      await expect(
        page.getByText(/Subthreshold growth is unequivocal growth below threshold/),
      ).toBeVisible();
      await expect(page.getByText(/new mass of any size at any interval/).first()).toBeVisible();

      await page.fill('input[id="observation_size"]', "20");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-present"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=≥50% size increase of a mass within ≤6 months")).toBeVisible();
      await expect(
        results.locator("text=Unequivocal growth below threshold is subthreshold growth"),
      ).toBeVisible();
      await expect(results.locator("text=new observation ≥10mm")).toHaveCount(0);
    });

    test("should keep a new 10-19 mm observation below LR-5 when entered as subthreshold growth", async ({
      page,
    }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      // 15 mm with nonrim APHE only (washout, capsule, threshold growth absent): LR-3
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      // Documented subthreshold growth is an ancillary feature favoring malignancy.
      await page
        .locator('select[id="ancillary_malignancy"]')
        .selectOption("subthreshold_growth");

      await page.click('button:has-text("Calculate")');

      await expect(results.locator("text=LR-4").first()).toBeVisible();
      await expect(results.locator("text=Upgraded from LR-3 to LR-4")).toBeVisible();
      await expect(results.locator("text=Definitely HCC")).toHaveCount(0);
    });

    test("should reject comparison-dependent ancillary features without a prior CT or MRI", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-no_prior"]').click();
      await page.locator('select[id="ancillary_malignancy"]').selectOption("subthreshold_growth");

      await page.click('button:has-text("Calculate")');
      await expect(results).toContainText("require a suitable prior CT/MRI comparison");
      await expect(results.locator("text=LR-3 (Intermediate Probability)")).toHaveCount(0);
      await expect(results.locator("text=LR-4 (Probably HCC)")).toHaveCount(0);
    });

    test("should keep a decimal just below 10 mm below LR-5", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.fill('input[id="observation_size"]', "9.9999999999999999");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');
      await expect(results.getByText("LR-4 (Probably HCC)", { exact: true })).toBeVisible();
      await expect(results.getByText("LR-5 (Definitely HCC)", { exact: true })).toHaveCount(0);
    });

    test("should preserve capsule subtype guidance and report the conflicting selection", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-present"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();
      await page.locator('select[id="ancillary_hcc"]').selectOption("nonenhancing_capsule");

      await expect(page.locator('option[value="nonenhancing_capsule"]')).toContainText("only when no enhancing rim is visible");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();

      await expect(results.getByText("LR-3 (Intermediate Probability)", { exact: true })).toBeVisible();
      await expect(results).not.toContainText("Upgraded from LR-3");
      await expect(results).toContainText("mutually exclusive subtypes");
      await expect(results).toContainText("characterize it as an enhancing capsule");
      await expectAncillaryReport(page, "None counted (see Clinical Notes)");

      await page.locator('label[for="capsule-absent"]').click();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results).toContainText("LR-4 (Probably HCC)");
      await expectAncillaryReport(
        page,
        "Favoring HCC — Nonenhancing capsule (only when no enhancing rim is visible)",
      );

      await page.locator("#ancillary_hcc").selectOption("none");
      await page.locator('label[for="threshold_growth-present"]').click();
      await page.locator("#ancillary_malignancy").selectOption("subthreshold_growth");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results).toContainText("LR-3 (Intermediate Probability)");
      await expect(results).toContainText("Only threshold growth is counted");
      await expectAncillaryReport(page, "None counted (see Clinical Notes)");
      const confirm = page.getByRole("radio", { name: "Yes, distinct comparisons" });
      await confirm.check();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results).toContainText("Upgraded from LR-3 to LR-4");
      await expectAncillaryReport(page, "Favoring malignancy — Subthreshold growth (unequivocal on CT/MRI)");
      await page.locator("#ancillary_malignancy").selectOption("none");
      await expect(confirm).toHaveCount(0);
      await page.locator("#ancillary_malignancy").selectOption("subthreshold_growth");
      await expect(confirm).not.toBeChecked();
    });

    test("should preserve LR-M while warning that threshold and subthreshold growth need different comparisons", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.locator('label[for="has_lrm_features"]').click();
      await page.locator('label[for="lrm_necrosis"]').click();
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-none"]').click();
      await page.locator('label[for="washout-absent"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-present"]').click();
      await page.locator('select[id="ancillary_malignancy"]').selectOption("subthreshold_growth");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();

      await expect(results.getByText("LR-M (Probably/Definitely Malignant, Not HCC-Specific)", { exact: true })).toBeVisible();
      await expect(results).toContainText("different comparisons");
      await expect(results).toContainText("LR-M category is preserved");
    });
  });

  test.describe("Pathology and treatment-response scope", () => {
    test("should retain pathology reporting reminders for LR-5 and LR-NC precursor observations", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="observation_context-path_proven_hepatocellular_benign"]').click();
      await page.locator('label[for="benign_status-indeterminate"]').click();
      await page.fill('input[id="observation_size"]', "15");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-no_prior"]').click();
      await page.click('button:has-text("Calculate")');
      await expect(results).toContainText("LR-5 (Definitely HCC)");
      await expect(results).toContainText("Pathology Reminder");
      await expect(results).toContainText("change since prior");
      await expect(results).toContainText("discordant");

      await page.locator('label[for="study_adequate-inadequate"]').click();
      await page.click('button:has-text("Calculate")');
      await expect(results).toContainText("LR-NC (Not Categorizable)");
      await expect(results).toContainText("which imaging features could not be characterized");
    });
  });

  test.describe("Clinical Notes", () => {
    test("should show AASLD guidelines note for LR-5", async ({ page }) => {
      const results = page.getByRole('status', { name: 'Calculator results' });

      await page.locator('label[for="high_risk_population"]').click();
      await selectDiagnosticInputs(page);
      await page.locator('label[for="benign_status-indeterminate"]').click();

      await page.fill('input[id="observation_size"]', "25");
      await page.locator('label[for="aphe-nonrim"]').click();
      await page.locator('label[for="washout-present"]').click();
      await page.locator('label[for="capsule-absent"]').click();
      await page.locator('label[for="threshold_growth-absent"]').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        results.locator("text=LR-5 is an imaging category; confirm consensus management in a multidisciplinary discussion"),
      ).toBeVisible();
      await expect(results.locator("text=OPTN criteria")).toBeVisible();
    });
  });

  test.describe("References", () => {
    test("should display LI-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.getByText("Chernyak V").first()).toBeVisible();
    });

    test("should have correct number of reference links", async ({ page }) => {
      // Expand collapsed references first
      const expand = page.getByRole('button', { name: /Show.*more/i });
      if (await expand.isVisible().catch(() => false)) await expand.click();

      const refLinks = page.locator('a[href^="https://doi.org"]');
      const count = await refLinks.count();
      expect(count).toBeGreaterThanOrEqual(8);
    });

    test("should have link to ACR LI-RADS official resources", async ({
      page,
    }) => {
      // Expand collapsed references first
      const expand = page.getByRole('button', { name: /Show.*more/i });
      if (await expand.isVisible().catch(() => false)) await expand.click();

      const acrLink = page.locator('a[href*="acr.org"]');
      await expect(acrLink.first()).toBeVisible();
      // The live ACR LI-RADS page (the former path returns HTTP 404)
      await expect(
        page.locator(
          'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/LI-RADS"]',
        ),
      ).toBeVisible();
      await expect(
        page.locator('a[href="https://www.acr.org/Clinical-Resources/Reporting-and-Data-Systems/LI-RADS"]'),
      ).toHaveCount(0);
    });
  });

  test.describe("Responsiveness and Theme", () => {
    test("should maintain theme consistency", async ({ page }) => {
      await verifyThemeConsistency(page);
    });

    test("should be responsive on mobile devices", async ({ page }) => {
      await verifyMobileResponsive(page);

      // Verify calculator is still usable on mobile
      await expect(page.getByTestId('calculator-title').first()).toContainText("LI-RADS");
      await expect(page.getByRole('button', { name: 'Calculate' })).toBeVisible();
    });
  });
});
