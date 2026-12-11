/**
 * IV Contrast Dosing Calculator - E2E Tests
 *
 * Tests the iodinated contrast dosing calculator for CT studies with
 * weight-based dosing, lean body weight adjustment, and renal risk assessment.
 *
 * Test Coverage:
 * - Weight-based dosing calculations (TBW and LBW)
 * - BMI calculation and LBW adjustment for BMI >= 30
 * - Iodine Delivery Rate (IDR) calculations
 * - Flow rate recommendations by IV access type
 * - eGFR/AKI renal-safety pathways (ACR Manual 2026)
 * - Unit conversions (kg/lbs, cm/in)
 * - Study type protocol variations
 * - Maximum volume capping
 * - Input validation
 * - Reference verification
 */

import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
  verifyMobileResponsive,
} from "../../../helpers/calculator-test-helper.js";

const CALCULATOR_NAME = "IV Contrast Dosing";

test.describe("IV Contrast Dosing Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, CALCULATOR_NAME);

    // Verify calculator loaded
    await expect(page.getByTestId('calculator-title').first()).toContainText("IV Contrast Dosing");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("IV Contrast Dosing");
      await expect(
        page.getByText("Iodinated contrast protocol-planning aid").first(),
      ).toBeVisible();
    });

    test("should display info section with dosing explanation", async ({
      page,
    }) => {
      await expect(page.getByText("Weight-based dosing").first()).toBeVisible();
      await expect(page.getByText("Iodine Delivery Rate").first()).toBeVisible();
      await expect(page.getByText("ACR Manual on Contrast Media 2026").first()).toBeVisible();
      await expect(
        page.getByText("encoded planning defaults").first(),
      ).toBeVisible();
    });

    test("should have all required input fields", async ({ page }) => {
      // Patient demographics
      await expect(page.getByText("Weight Unit").first()).toBeVisible();
      await expect(page.getByText("Patient Weight").first()).toBeVisible();
      await expect(page.getByText("Height Unit").first()).toBeVisible();
      await expect(page.getByText("Patient Height").first()).toBeVisible();
      await expect(page.getByText("Sex").first()).toBeVisible();

      // Renal function
      await expect(page.getByText("eGFR").first()).toBeVisible();
      await expect(page.getByText("Renal Function Status").first()).toBeVisible();

      // Contrast selection
      await expect(page.getByText("Contrast Agent").first()).toBeVisible();
      await expect(page.getByText("Study Type").first()).toBeVisible();
      await expect(page.getByText("IV Access Type").first()).toBeVisible();
    });
  });

  test.describe("Standard Weight Dosing (BMI < 30)", () => {
    test("should calculate contrast volume for routine CT in normal BMI patient", async ({
      page,
    }) => {
      // Patient: 70kg, 175cm, male (BMI ~22.9)
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      // Standard setup
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      // 70kg * 400 mg I/kg / 300 mg I/mL = ~93 mL
      await expect(
        page.locator("text=Recommended Contrast Volume").first(),
      ).toBeVisible();
      await expect(page.locator("text=93 mL").first()).toBeVisible();
      await expect(page.locator("text=Total Body Weight").first()).toBeVisible();
    });

    test("should calculate contrast volume for hepatic CT", async ({
      page,
    }) => {
      // Patient: 70kg, 175cm, male
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      // Hepatic CT (550 mg I/kg)
      await page.locator('select[id="contrast_agent"]').selectOption("350");
      await page.locator('select[id="study_type"]').selectOption("hepatic");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      // 70kg * 550 mg I/kg / 350 mg I/mL = 110 mL
      await expect(page.locator("text=110 mL").first()).toBeVisible();
      await expect(page.locator("text=550 mg I/kg").first()).toBeVisible();
    });

    test("should calculate contrast volume for CTA", async ({ page }) => {
      // Patient: 80kg, 180cm, male
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "80");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "180");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      // CTA (350 mg I/kg)
      await page.locator('select[id="contrast_agent"]').selectOption("370");
      await page.locator('select[id="study_type"]').selectOption("cta");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      // 80kg * 350 mg I/kg / 370 mg I/mL = ~76 mL
      await expect(page.locator("text=76 mL").first()).toBeVisible();
      await expect(
        page.locator("text=bolus tracking or test bolus").first(),
      ).toBeVisible();
    });
  });

  test.describe("Lean Body Weight Dosing (BMI >= 30)", () => {
    test("should use LBW-based dosing for obese patient", async ({ page }) => {
      // Patient: 110kg, 170cm, male (BMI ~38)
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "110");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "170");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=LBW").first()).toBeVisible();
      await expect(page.locator("text=BMI").first()).toBeVisible();
      await expect(page.locator("text=630 mg I/kg").first()).toBeVisible();
      await expect(page.locator("text=Volume reduced").first()).toBeVisible();
    });

    test("should calculate LBW correctly using Boer formula for female", async ({
      page,
    }) => {
      // Patient: 100kg, 165cm, female (BMI ~36.7)
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "100");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "165");
      await page.getByRole("radio", { name: /^Female$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=LBW (BMI").first()).toBeVisible();
      // Female LBW = 0.252 * 100 + 0.473 * 165 - 48.3 = ~56.5 kg
      await expect(page.locator("text=Body Composition").first()).toBeVisible();
    });
  });

  test.describe("Unit Conversions", () => {
    test("should convert pounds to kilograms correctly", async ({ page }) => {
      // Patient: 154 lbs = 70 kg
      await page.getByText("Pounds (lbs)").click();
      await page.fill('input[id="weight"]', "154");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      // Should be similar to 70kg result
      await expect(page.locator("text=93 mL").first()).toBeVisible();
      await expect(page.locator("text=TBW: 69.").first()).toBeVisible(); // ~69.9 kg
    });

    test("should convert inches to centimeters correctly", async ({ page }) => {
      // Patient: 70kg, 69 inches = 175.26 cm
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Inches (in)").click();
      await page.fill('input[id="height"]', "69");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=93 mL").first()).toBeVisible();
    });
  });

  test.describe("Iodine Delivery Rate (IDR)", () => {
    test("should calculate IDR and show assessment for CTA", async ({
      page,
    }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("370");
      await page.locator('select[id="study_type"]').selectOption("cta");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=Iodine Delivery Rate").first()).toBeVisible();
      await expect(page.locator("text=g I/s").first()).toBeVisible();
    });

    test("should warn if IDR is below optimal for CTA", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      // Low concentration with restricted IV access
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("cta");
      await page.locator('select[id="iv_access"]').selectOption("22g_hand");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=Below optimal for CTA").first()).toBeVisible();
      await expect(
        page.locator("text=consider higher concentration").first(),
      ).toBeVisible();
    });
  });

  test.describe("IV Access and Flow Rate", () => {
    test("should limit flow rate for hand/wrist IV", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("22g_hand");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("1-1.5 mL/s")).toBeVisible();
      await expect(
        page.locator("text=Hand/wrist IV: Flow rate limited").first(),
      ).toBeVisible();
    });

    test("should show appropriate flow rate for 18G access", async ({
      page,
    }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("370");
      await page.locator('select[id="study_type"]').selectOption("hepatic");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=4-5 mL/s").first()).toBeVisible();
    });
  });

  test.describe("Renal Safety Context (eGFR and AKI)", () => {
    test("should fail closed when eGFR is entered without renal stability status", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "25");
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("stability and AKI status are unknown");
      await expect(results).toContainText("Assess for AKI");
      await expect(results).not.toContainText("IV isotonic volume expansion is indicated");
    });

    test("should omit the high-risk exception for stable eGFR above 45", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "60");
      await page
        .getByRole("radio", { name: "Stable renal function / no known AKI" })
        .check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Prophylaxis is not indicated").first(),
      ).toBeVisible();
      await expect(
        page.locator("text=no evidence of elevated CI-AKI risk").first(),
      ).toBeVisible();
    });

    test("keeps stable eGFR risk and conditional prophylaxis separate at 44, 44.5, 45 and 45.1", async ({ page, browserName }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page
        .getByRole("radio", { name: "Stable renal function / no known AKI" })
        .check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      const results = page.getByRole("status", { name: "Calculator results" });
      for (const [egfr, riskText, excludedRisk, conditional] of [
        ["44", "CI-AKI risk is low, if present", /no evidence of elevated CI-AKI risk/i, true],
        ["44.5", "The ACR manual does not assign a CI-AKI risk estimate between eGFR 44 and 45.", /\b(?:low|elevated)\b/i, true],
        ["45", "no evidence of elevated CI-AKI risk", /CI-AKI risk is low/i, true],
        ["45.1", "no evidence of elevated CI-AKI risk", /CI-AKI risk is low/i, false],
      ]) {
        await page.locator("#egfr").fill(egfr);
        await page.getByRole("button", { name: "Calculate", exact: true }).click();
        const risk = results.getByText(`Stable eGFR ${egfr} mL/`);
        const advice = results.getByText("Prophylaxis is not indicated for stable eGFR");
        await expect(risk).toContainText(riskText);
        await expect(risk).not.toContainText(excludedRisk);
        await expect(advice).toContainText("without major risk factors");
        if (conditional) {
          await expect(advice).toContainText("individual high-risk circumstances");
        } else {
          await expect(advice).not.toContainText("individual high-risk circumstances");
        }
        await expect(results).not.toContainText(/ensure adequate hydration|strongly recommended/i);
        if (egfr === "44.5" && browserName === "chromium") {
          await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
          await page.getByRole("button", { name: "Copy results", exact: true }).click();
          const report = await page.evaluate(() => navigator.clipboard.readText());
          expect(report).toContain("Renal Safety Context: Stable eGFR 44.5");
          expect(report).toContain(riskText);
          expect(report).toContain("individual high-risk circumstances");
          expect(report).not.toMatch(/CI-AKI risk is low|no evidence of elevated CI-AKI risk/i);
        }
      }
    });

    test("should indicate individualized isotonic prophylaxis for stable eGFR < 30", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "25");
      await page
        .getByRole("radio", { name: "Stable renal function / no known AKI" })
        .check();
      await page
        .getByRole("radio", {
          name: "No known heart failure or hypervolemic condition",
        })
        .check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=IV isotonic volume expansion is indicated").first(),
      ).toBeVisible();
      await expect(page.locator("text=0.9% normal saline is preferred").first()).toBeVisible();
      await expect(page.locator("text=ideal infusion rate and volume are unknown").first()).toBeVisible();
      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).not.toContainText("1 mL/kg/hr for 12h pre and post");
      await expect(results).toContainText("Do not reduce the diagnostic contrast dose");
    });

    test("should treat AKI as a higher-risk pathway even when eGFR is 45", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "45");
      await page
        .getByRole("radio", { name: "Known or suspected AKI" })
        .check();
      await page
        .getByRole("radio", {
          name: "Heart failure, hypervolemia, or uncertain volume tolerance",
        })
        .check();
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("AKI takes priority over a single eGFR");
      await expect(results).toContainText("IV isotonic volume expansion is indicated");
      await expect(results).toContainText("Heart failure or hypervolemia");
    });

    test("keeps the dialysis fluid decision individualized in the result and copied report", async ({ page, browserName }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.locator("#weight").fill("70");
      await page.getByText("Centimeters (cm)").click();
      await page.locator("#height").fill("175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.getByRole("radio", { name: /Maintenance dialysis with residual kidney function/ }).check();
      await page.getByRole("radio", { name: "No known heart failure or hypervolemic condition" }).check();
      await page.locator("#contrast_agent").selectOption("300");
      await page.locator("#study_type").selectOption("routine");
      await page.locator("#iv_access").selectOption("20g");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("If residual kidney function is present, prophylaxis is recommended");
      await expect(results).toContainText("agree with the treating team on whether fluid is appropriate");
      await expect(results).not.toContainText("apply the institutional isotonic-fluid protocol");

      if (browserName === "chromium") {
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.getByRole("button", { name: "Copy results", exact: true }).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("If residual kidney function is present, prophylaxis is recommended");
        expect(copied).toContain("Volume Expansion Safety: Confirm residual kidney function");
        expect(copied).toContain("agree with the treating team on whether fluid is appropriate");
        expect(copied).not.toContain("apply the institutional isotonic-fluid protocol");
      }
    });

    test("should not recommend CI-AKI prophylaxis for anuric maintenance dialysis", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page
        .getByRole("radio", {
          name: "Anuric maintenance dialysis without a functioning transplant",
        })
        .check();
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Confirm absence of residual kidney function");
      await expect(results).toContainText(
        "Prophylaxis is not indicated for contrast-induced acute kidney injury (CI-AKI) prevention",
      );
    });
  });

  test.describe("Volume Capping", () => {
    test("should report capped iodine from final volume in rendered and copied results", async ({
      page,
      browserName,
    }) => {
      // CAPPED-TBW: 110 kg, 200 cm, hepatic, 300 mg I/mL, 18G.
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "110");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "200");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "60");
      await page
        .getByRole("radio", { name: "Stable renal function / no known AKI" })
        .check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("hepatic");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Recommended Contrast Volume:");
      await expect(results).toContainText("150 mL");
      await expect(results).toContainText(
        "45,000 mg I (409 mg I/kg Total Body Weight)",
      );
      await expect(results).toContainText(
        "60,500 mg I (550 mg I/kg Total Body Weight; before 150 mL cap)",
      );
      await expect(results).toContainText(
        "the cap reduces planned iodine below target",
      );

      await expect(
        page.getByRole("button", { name: "Copy results" }),
      ).toBeVisible();

      // Native clipboard read/write is covered only on Chromium; rendered
      // result assertions above run on every configured browser.
      if (browserName === "chromium") {
        await page.context().grantPermissions([
          "clipboard-read",
          "clipboard-write",
        ]);
        await page.getByRole("button", { name: "Copy results" }).click();
        const clipboardText = await page.evaluate(() =>
          navigator.clipboard.readText(),
        );
        expect(clipboardText).toContain(
          "Total Iodine Dose: 45,000 mg I (409 mg I/kg Total Body Weight)",
        );
        expect(clipboardText).toContain(
          "Uncapped Iodine Target: 60,500 mg I (550 mg I/kg Total Body Weight; before 150 mL cap)",
        );
        expect(clipboardText).toContain(
          "the cap reduces planned iodine below target",
        );
      }
    });

    test("should cap volume at 150 mL for large patients", async ({ page }) => {
      // Very large patient
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "150");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("hepatic");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=150 mL").first()).toBeVisible();
      await expect(page.locator("text=Volume capped").first()).toBeVisible();
    });
  });

  test.describe("Input Validation", () => {
    test("should show error when patient demographics not provided", async ({
      page,
    }) => {
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please enter patient weight, height, and sex").first(),
      ).toBeVisible();
    });

    test("should show error when contrast selection not complete", async ({
      page,
    }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator(
          "text=Please select contrast agent, study type, and IV access",
        ),
      ).toBeVisible();
    });
  });

  test.describe("Protocol Notes", () => {
    test("should show hepatic protocol note", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("350");
      await page.locator('select[id="study_type"]').selectOption("hepatic");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=High flow rate for optimal parenchymal enhancement").first(),
      ).toBeVisible();
    });

    test("should not recommend routine warming for a lower-viscosity 300 mg I/mL agent", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText(
        "Routine warming is not supported for lower-viscosity 300 mg I/mL agents",
      );
      await expect(results).not.toContainText("Warm contrast to 37");
    });

    test("should make higher-viscosity warming selective rather than routine", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.locator('select[id="contrast_agent"]').selectOption("370");
      await page.locator('select[id="study_type"]').selectOption("cta");
      await page.locator('select[id="iv_access"]').selectOption("18g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText(
        "Warming may be considered selectively to reduce viscosity and injection pressure",
      );
      await expect(results).toContainText("not established as a routine requirement");
    });

    test("should not render a duplicate injection-rate range", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Injection Rate: 3 mL/s");
      await expect(results).not.toContainText("3-3 mL/s");
    });

    test("should show injection duration and saline flush", async ({
      page,
    }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=Injection Duration").first()).toBeVisible();
      await expect(page.locator("text=seconds").first()).toBeVisible();
      await expect(page.locator("text=Saline Flush").first()).toBeVisible();
      await expect(page.locator("text=30 mL").first()).toBeVisible();
    });
  });

  test.describe("References", () => {
    test("should display contrast dosing references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.getByText("ACR Manual").first()).toBeVisible();
    });

    test("should have link to ACR Manual on Contrast Media", async ({
      page,
    }) => {
      const acrLink = page.locator(
        'a[href*="ACR-Manual-on-Contrast-Media.pdf"]',
      );
      await expect(acrLink.first()).toBeVisible();
    });

    test("should link the official adult and pediatric reaction cards", async ({ page }) => {
      const results = page.locator('a[href*="Contrast-Reaction-Card-"]');
      await expect(results).toHaveCount(2);
      await expect(
        page.getByText("ACR Adult Contrast Reaction Card").first(),
      ).toBeVisible();
      await expect(
        page.getByText("ACR Pediatric Contrast Reaction Card").first(),
      ).toBeVisible();
    });

    test("should have reference to ACR/NKF consensus", async ({ page }) => {
      await page.getByRole("button", { name: /Show \d+ more references/ }).click();
      await expect(page.getByText("Davenport MS").first()).toBeVisible();
      await expect(page.getByText("National Kidney Foundation").first()).toBeVisible();
    });
  });

  test.describe("Responsiveness and Theme", () => {
    test("should maintain theme consistency", async ({ page }) => {
      await verifyThemeConsistency(page);
    });

    test("should be responsive on mobile devices", async ({ page }) => {
      await verifyMobileResponsive(page);

      // Verify calculator is still usable on mobile
      await expect(page.getByTestId('calculator-title').first()).toContainText("Contrast");
      await expect(page.getByRole('button', { name: 'Calculate' })).toBeVisible();
    });
  });
});
