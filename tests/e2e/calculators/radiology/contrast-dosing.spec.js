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

async function fillStandardPatient(page) {
  await page.locator("#weight_unit-kg").check();
  await page.locator("#weight").fill("70");
  await page.locator("#height_unit-cm").check();
  await page.locator("#height").fill("175");
  await page.locator("#sex-male").check();
}

async function selectContrastProtocol(
  page,
  { concentration = "370", study = "cta", access = "20g_arm" } = {},
) {
  await page.locator("#contrast_agent").selectOption(concentration);
  await page.locator("#study_type").selectOption(study);
  await page.locator("#iv_access").selectOption(access);
}

async function confirmLocalRate(page, rate = "4") {
  await page.locator("#planned_injection_rate").fill(rate);
  await page.locator("#injection_system_confirmed").click();
}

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      // 70kg * 400 mg I/kg / 300 mg I/mL = ~93 mL
      await expect(
        page.locator("text=Planned Contrast Volume").first(),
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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=LBW").first()).toBeVisible();
      await expect(page.locator("text=BMI").first()).toBeVisible();
      await expect(page.locator("text=630 mg I/kg").first()).toBeVisible();
      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("preset uses estimated LBW");
      await expect(results).not.toContainText("Volume reduced");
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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=LBW (BMI").first()).toBeVisible();
      // Female LBW = 0.252 * 100 + 0.473 * 165 - 48.3 = ~56.5 kg
      await expect(page.locator("text=Body Composition").first()).toBeVisible();
    });
  });

  test.describe("Unit Conversions", () => {
    test("units must be explicit and switching them clears the corresponding measurement", async ({ page }) => {
      const results = page.getByRole("status", { name: "Calculator results" });
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await page.locator("#weight").fill("165");
      await page.locator("#height").fill("68");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.locator("#contrast_agent").selectOption("350");
      await page.locator("#study_type").selectOption("coronary");
      await page.locator("#iv_access").selectOption("20g_arm");
      await calculate.click();
      await expect(results).toContainText("Select both weight and height units");
      await expect(results).not.toContainText("mL");
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await page.getByRole("radio", { name: /Pounds/ }).check();
      await page.getByRole("radio", { name: /Inches/ }).check();
      await calculate.click();
      await expect(results).toContainText("64 mL");
      await page.getByRole("radio", { name: /Kilograms/ }).check();
      await expect(results).toHaveCount(0);
      await expect(page.locator("#weight")).toHaveValue("");
      await expect(page.locator("#height")).toHaveValue("68");
      await page.getByRole("radio", { name: /Centimeters/ }).check();
      await expect(page.locator("#height")).toHaveValue("");
      await calculate.click();
      await expect(results).toContainText("Please enter patient weight");
      await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
    });

    test("should convert pounds to kilograms correctly", async ({ page }) => {
      // Patient: 154 lbs = 70 kg
      await page.getByText("Pounds (lbs)").click();
      await page.fill('input[id="weight"]', "154");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();

      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=93 mL").first()).toBeVisible();
    });
  });

  test.describe("Iodine Delivery Rate (IDR)", () => {
    test("requires an exact confirmed local rate before deriving CTA flow results", async ({
      page,
      browserName,
    }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page);

      const results = page.getByRole("status", { name: "Calculator results" });
      const rate = page.locator("#planned_injection_rate");
      const confirmation = page.locator("#injection_system_confirmed");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      await expect(page.locator("#study_type option:checked")).toHaveText("CT Angiography");
      await expect(rate).toHaveValue("");
      await expect(confirmation).toHaveCount(0);

      await calculate.click();
      await expect(results).toContainText("Study Type: CT Angiography (350 mg I/kg)");
      await expect(results).toContainText("Injection Rate: Withheld. Enter an exact local protocol rate");
      await expect(results).not.toContainText(/Iodine Delivery Rate|Injection Duration|Saline Flush/);

      await rate.fill("4");
      await expect(confirmation).toBeVisible();
      // Print hides the switch control. Its label must not assert confirmation.
      await expect(page.locator('label[for="injection_system_confirmed"]')).toHaveText(
        /^Do the site, gauge, pressure limit, agent, temperature and device labeling support this rate\?$/,
      );
      await calculate.click();
      await expect(results).toContainText("Injection System: Not confirmed for the entered rate");
      await expect(results).toContainText("Injection Rate: Withheld. Enter an exact local protocol rate");
      await expect(results).not.toContainText(/Iodine Delivery Rate|Injection Duration|Saline Flush/);

      await confirmation.click();
      await calculate.click();
      await expect(results).toContainText("Injection System: Confirmed by user for the entered rate");
      await expect(results).toContainText("Injection Rate: 4 mL/s");
      await expect(results).toContainText("Iodine Delivery Rate (IDR): 1.48 g I/s");
      await expect(results).toContainText("Injection Duration");
      await expect(results).toContainText("Saline Flush: 30 mL example at 4 mL/s");

      if (browserName === "chromium") {
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.getByRole("button", { name: "Copy results", exact: true }).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied).toContain("Study Type: CT Angiography (350 mg I/kg)");
        expect(copied).toContain("Injection System: Confirmed by user for the entered rate");
      }
    });

    test("a decimal comma cannot silently turn 0.4 into 4 mL/s", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page);
      const rate = page.locator("#planned_injection_rate");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const results = page.getByRole("status", { name: "Calculator results" });
      await confirmLocalRate(page);
      await calculate.click();
      await expect(results).toContainText("Injection Rate: 4 mL/s");

      for (const method of ["keys", "insert"]) {
        await rate.fill("");
        if (method === "keys") await rate.pressSequentially("0,4");
        else await page.keyboard.insertText("0,4");
        await expect(results).toHaveCount(0);
        await expect(rate).toHaveValue("0,4");
        await expect(page.locator("#injection_system_confirmed")).toHaveCount(0);
        await calculate.click();
        await expect(results).toContainText("Use a period for decimals");
        await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
      }

      await confirmLocalRate(page, "0.4");
      await calculate.click();
      await expect(results).toContainText("Injection Rate: 0.4 mL/s");
      await expect(results).toContainText("0.148 g I/s");
    });

    test("flags low CTA delivery without suggesting escalation through a hand IV", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page, {
        concentration: "300",
        access: "22g_hand",
      });
      await confirmLocalRate(page, "1.25");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Below the CTA planning target");
      await expect(results).toContainText("1.25 mL/s");
      await expect(results).not.toContainText(/higher concentration|increase flow/i);
    });
  });

  test.describe("IV Access and Flow Rate", () => {
    test("changing site, study, or concentration clears the confirmed local rate", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page);
      const access = page.locator("#iv_access");
      const study = page.locator("#study_type");
      const concentration = page.locator("#contrast_agent");
      const rate = page.locator("#planned_injection_rate");
      const confirmation = page.locator("#injection_system_confirmed");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const results = page.getByRole("status", { name: "Calculator results" });
      await confirmLocalRate(page, "4");
      await calculate.click();
      await expect(results).toContainText("Injection Rate: 4 mL/s");

      await access.selectOption("20g_hand");
      await expect(results).toBeHidden();
      await expect(rate).toHaveValue("");
      await expect(confirmation).toHaveCount(0);

      await confirmLocalRate(page, "1.25");
      await calculate.click();
      await expect(results).toContainText("Injection Rate: 1.25 mL/s");

      await study.selectOption("hepatic");
      await expect(results).toBeHidden();
      await expect(rate).toHaveValue("");
      await expect(confirmation).toHaveCount(0);

      await confirmLocalRate(page, "1.25");
      await calculate.click();
      await expect(results).toContainText("Injection Rate: 1.25 mL/s");

      await concentration.selectOption("300");
      await expect(results).toBeHidden();
      await expect(rate).toHaveValue("");
      await expect(confirmation).toHaveCount(0);
    });

    test("should limit flow rate for hand/wrist IV", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page, {
        concentration: "300",
        study: "routine",
        access: "22g_hand",
      });

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Hand/wrist IV selected");
      await expect(results).toContainText("Injection Rate: Withheld");
      await expect(results).not.toContainText(/Iodine Delivery Rate|Injection Duration|Saline Flush/);
    });

    test("should withhold dependent flow outputs for central access", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page, {
        concentration: "370",
        study: "hepatic",
        access: "central",
      });

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Withheld. Verify power-injection compatibility");
      await expect(results).not.toContainText(/Iodine Delivery Rate|Injection Duration|Saline Flush/);
    });
  });

  test.describe("Renal Safety Context (eGFR and AKI)", () => {
    for (const method of ["keyboard", "paste"]) {
      test(`preserves decimal measurements through ${method}, invalidates old plans and recovers`, async ({
        page, browserName,
      }) => {
        if (method === "paste") {
          test.skip(browserName !== "chromium", "Clipboard permissions require Chromium");
          await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        }
        await fillStandardPatient(page);
        await selectContrastProtocol(page);
        await page.getByLabel("Stable renal function / no known AKI").check();
        await page.locator("#egfr").fill("60");
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const results = page.getByRole("status", { name: "Calculator results" });
        const actions = page.getByRole("button", { name: /^(Copy results|Print Results)$/i });
        await calculate.click();
        await expect(results).toContainText("Stable eGFR 60");
        await expect(results).toContainText("Planned Contrast Volume: 66 mL");
        await expect(actions).toHaveCount(2);

        const checks = [["egfr", "3,5", 66], ["egfr", "4,5", 66], ["weight", "70,5", 67], ["height", "175,5", 67]];
        if (method === "paste") checks.push(["egfr", "3\n5", 67]);
        for (const [id, raw, volume] of checks) {
          const input = page.locator(`#${id}`);
          await expect(input).toHaveAttribute("inputmode", "decimal");
          await input.selectText();
          if (method === "keyboard") {
            await input.pressSequentially(raw);
          } else {
            await page.evaluate((text) => navigator.clipboard.writeText(text), raw);
            await input.press("ControlOrMeta+v");
          }
          await expect(input).toHaveValue(raw.replace("\n", "↵"));
          await expect(results).toHaveCount(0);
          await expect(actions).toHaveCount(0);
          await calculate.click();
          await expect(results).toContainText("Use a period for decimals");
          await expect(results).not.toContainText(/Planned Contrast Volume|Renal Recommendation/);
          await expect(actions).toHaveCount(0);

          const corrected = raw.replace(/[,\n]/, ".");
          await input.fill(corrected);
          await calculate.click();
          await expect(results).toContainText(`Planned Contrast Volume: ${volume} mL`);
          if (id === "height") await expect(results).toContainText("BMI: 22.9 kg/m²");
          await expect(actions).toHaveCount(2);
          if (id === "egfr") {
            await expect(results).toContainText(`Stable eGFR ${corrected} mL/min/1.73m²`);
            await expect(results).toContainText("higher-risk <30");
            await expect(results).toContainText("is indicated when clinically feasible");
          }
        }
      });
    }

    test("a partial multiline paste preserves unselected weight digits", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Clipboard permissions require Chromium");
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await fillStandardPatient(page);
      await selectContrastProtocol(page);
      const weight = page.locator("#weight");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const results = page.getByRole("status", { name: "Calculator results" });
      await weight.fill("170");
      await weight.evaluate((input) => input.setSelectionRange(1, 3));
      await page.evaluate(() => navigator.clipboard.writeText("75\n"));
      await weight.press("ControlOrMeta+v");
      await expect(weight).toHaveValue("175↵");
      await calculate.click();
      await expect(results).toContainText("Use a period for decimals");
      await weight.focus();
      await weight.evaluate((input) => input.setSelectionRange(3, 4));
      await weight.press("Backspace");
      await expect(weight).toHaveValue("175");
      await calculate.click();
      await expect(results).toContainText("TBW: 175.0 kg");
    });

    test("a multiline drop cannot join digits or leave the old plan available", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page);
      const input = page.locator("#weight");
      const calculate = page.getByRole("button", { name: "Calculate", exact: true });
      const results = page.getByRole("status", { name: "Calculator results" });
      await calculate.click();
      await expect(results).toContainText("Planned Contrast Volume");
      await input.evaluate((element) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData("text/plain", "7\r\n5");
        element.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
      });
      await expect(input).toHaveValue("↵");
      await expect(results).toHaveCount(0);
      await calculate.click();
      await expect(results).toContainText("Use a period for decimals");
      await expect(page.getByRole("button", { name: /Copy results|Print Results/i })).toHaveCount(0);
    });

    test("should fail closed when eGFR is entered without renal stability status", async ({ page }) => {
      await page.getByText("Kilograms (kg)").click();
      await page.fill('input[id="weight"]', "70");
      await page.getByText("Centimeters (cm)").click();
      await page.fill('input[id="height"]', "175");
      await page.getByRole("radio", { name: /^Male$/ }).check();
      await page.fill('input[id="egfr"]', "25");
      await page.locator('select[id="contrast_agent"]').selectOption("300");
      await page.locator('select[id="study_type"]').selectOption("routine");
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Prophylaxis is not indicated").first(),
      ).toBeVisible();
      await expect(
        page.locator("text=no evidence of elevated CI-AKI risk").first(),
      ).toBeVisible();
    });

    test("should expose the volume-tolerance caution for stable eGFR 40", async ({ page }) => {
      await fillStandardPatient(page);
      await page.locator("#egfr").fill("40");
      await page
        .getByRole("radio", { name: "Stable renal function / no known AKI" })
        .check();
      await selectContrastProtocol(page, {
        concentration: "370",
        study: "cta",
        access: "20g_arm",
      });

      const volumeRisk = page.getByRole("radio", {
        name: "No known heart failure or hypervolemic condition",
      });
      await expect(volumeRisk).toBeVisible();
      await volumeRisk.check();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Stable eGFR 40 mL/min/1.73m²");
      await expect(results).toContainText("individual high-risk circumstances");
      await expect(results).toContainText("monitor volume tolerance");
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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=IV isotonic volume expansion is indicated").first(),
      ).toBeVisible();
      await expect(page.locator("text=0.9% normal saline is preferred").first()).toBeVisible();
      await expect(page.locator("text=ideal infusion rate and volume are unknown").first()).toBeVisible();
      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).not.toContainText("1 mL/kg/hr for 12h pre and post");
      await expect(results).toContainText("Do not reduce the diagnostic contrast dose");
      await expect(results.getByText(/0\.9% normal saline is preferred/)).toHaveClass(/result-warning-bg/);
    });

    test("retains a reported volume hazard across partial edits and renal pathway changes", async ({ page }) => {
      const egfr = page.locator("#egfr");
      const risk = page.getByRole("radio", { name: /Heart failure, hypervolemia/ });
      const stable = page.getByRole("radio", { name: /Stable renal function/ });
      await stable.check();
      await egfr.fill("25");
      await risk.check();
      // A partial edit crosses 30 temporarily. Inserting 4 before 5 yields 245, then 24.
      await egfr.focus();
      await egfr.evaluate((input) => input.setSelectionRange(1, 1));
      await egfr.press("4");
      await expect(egfr).toHaveValue("245");
      await egfr.press("Delete");
      await expect(egfr).toHaveValue("24");
      await expect(risk).toBeChecked();
      await egfr.clear();
      await expect(risk).toBeChecked();
      await egfr.fill("40");
      await expect(risk).toBeChecked();
      await page.getByRole("radio", { name: "Known or suspected AKI" }).check();
      await expect(risk).toBeChecked();
      await stable.check();
      await egfr.fill("25");
      await expect(risk).toBeChecked();
      const reassessed = page.getByRole("radio", { name: /No known heart failure/ });
      await reassessed.check();
      await expect(risk).not.toBeChecked();
      await egfr.fill("24");
      await expect(reassessed).not.toBeChecked();
      await expect(risk).not.toBeChecked();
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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("AKI takes priority over a single eGFR");
      await expect(results.getByText(/0\.9% normal saline is preferred/)).toHaveClass(/result-warning-bg/);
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
      await page.locator("#iv_access").selectOption("20g_arm");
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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Planned Contrast Volume:");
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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Verify flow and phase timing").first(),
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
      await page.locator('select[id="iv_access"]').selectOption("20g_arm");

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
      await page.locator('select[id="iv_access"]').selectOption("18g_arm");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText(
        "Warming may be considered selectively to reduce viscosity and injection pressure",
      );
      await expect(results).toContainText("not established as a routine requirement");
    });

    test("should not render a duplicate injection-rate range", async ({ page }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page, {
        concentration: "300",
        study: "routine",
        access: "20g_arm",
      });
      await confirmLocalRate(page, "3");

      await page.click('button:has-text("Calculate")');

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results).toContainText("Injection Rate: 3 mL/s");
      await expect(results).not.toContainText("3-3 mL/s");
    });

    test("should show injection duration and saline flush", async ({
      page,
    }) => {
      await fillStandardPatient(page);
      await selectContrastProtocol(page, {
        concentration: "300",
        study: "routine",
        access: "20g_arm",
      });
      await confirmLocalRate(page, "3");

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
