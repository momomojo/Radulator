import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });

const calculate = (page) =>
  page.getByRole("button", { name: "Calculate", exact: true }).click();

async function enterNativeBadNumber(page, input, raw = "-") {
  await input.focus();
  await input.selectText();
  if (raw === "1e") await page.keyboard.insertText(raw);
  else await page.keyboard.type(raw);
  await expect.poll(() => input.evaluate((element) => element.validity.badInput)).toBe(true);
}

async function clearBadNumberAndType(page, input, value) {
  await input.press("ControlOrMeta+a");
  await input.press("Backspace");
  await page.keyboard.type(value);
  await expect(input).toHaveValue(value);
}

test.describe("shared native number entry guard", () => {
  test("blocks a bad CAC age edit from retaining exports and recovers", async ({ page }) => {
    await navigateToCalculator(page, "CAC/MESA Calculator");

    await page.locator("#score").fill("252");
    await calculate(page);
    await expect(results(page)).toBeVisible();

    const age = page.locator("#age");
    await enterNativeBadNumber(page, age);

    await expect(results(page)).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Copy results", exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Print Results", exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "Enter a valid number" }),
    ).toBeVisible();

    await calculate(page);
    await expect(results(page)).not.toBeVisible();

    await clearBadNumberAndType(page, age, "60");
    await calculate(page);
    await expect(results(page)).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "Enter a valid number" }),
    ).not.toBeVisible();

    await page.locator("#score").fill("0");
    await calculate(page);
    await expect(results(page)).toContainText("No calcified coronary plaque");
  });

  test("keeps the guard active until each of two invalid fields is corrected", async ({ page }) => {
    await navigateToCalculator(page, "CAC/MESA Calculator");

    const score = page.locator("#score");
    const age = page.locator("#age");
    await score.fill("252");
    await age.fill("55");
    await calculate(page);
    await expect(results(page)).toBeVisible();

    await enterNativeBadNumber(page, age);
    await enterNativeBadNumber(page, score, "1e");
    await expect(results(page)).not.toBeVisible();

    await clearBadNumberAndType(page, score, "253");
    await calculate(page);
    await expect(results(page)).not.toBeVisible();
    await expect(age).toBeFocused();
    await clearBadNumberAndType(page, age, "60");
    await calculate(page);
    await expect(results(page)).toBeVisible();
  });

  test("guards the optional CT-only number and preserves decimal recovery", async ({ page }) => {
    await navigateToCalculator(page, "Radiation Dose Converter");

    await page.locator('label[for="conversion_mode-absorbed"]').click();
    await page.locator("#input_value").fill("1");
    await page.locator("#absorbed_unit").selectOption("Gy");
    await page.locator('label[for="include_ct_dose"]').click();
    await page.locator("#ctdi_vol").waitFor({ state: "visible" });
    await page.locator("#ctdi_vol").fill("10");
    await page.locator("#scan_length").fill("10");
    await page.locator("#body_region").selectOption("chest");
    await page.locator("#patient_age").selectOption("adult");
    await page.locator("#ct_phantom").selectOption("32");
    await calculate(page);
    await expect(results(page)).toContainText("1.4 mSv");

    const ctdi = page.locator("#ctdi_vol");
    await ctdi.fill("-");
    await expect(ctdi).toHaveValue("-");
    await expect(results(page)).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Copy results", exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Enter a valid number" }),
    ).toBeVisible();

    await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Print Results", exact: true })).not.toBeVisible();
    await expect(results(page)).not.toBeVisible();

    await ctdi.fill("1e");
    await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
    await clearBadNumberAndType(page, ctdi, "12.5");
    await calculate(page);
    await expect(results(page)).toContainText("1.8 mSv");
  });

  test("a hidden malformed input cannot leave a prompt or revive an old result", async ({ page }) => {
    await navigateToCalculator(page, "Radiation Dose Converter");
    await page.locator('label[for="conversion_mode-absorbed"]').click();
    await page.locator("#input_value").fill("1");
    await page.locator("#absorbed_unit").selectOption("Gy");
    const includeCT = page.locator('label[for="include_ct_dose"]');
    await includeCT.click();
    await page.locator("#ctdi_vol").fill("-");
    await expect(page.locator("#ctdi_vol")).toHaveValue("-");
    const error = page.getByRole("status").filter({ hasText: "Enter a valid number" });
    await expect(error).toBeVisible();
    await includeCT.click();
    await expect(error).not.toBeVisible();
    await expect(results(page)).not.toBeVisible();
    await calculate(page);
    await expect(results(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy results", exact: true })).toBeVisible();
  });

  test("keeps an unfinished PESI vital sign visible until it is corrected", async ({ page }) => {
    await navigateToCalculator(page, "PESI Score");
    const section = page.getByRole("button", { name: /^Vital Signs/ });
    const pulse = page.locator("#pulse");
    await enterNativeBadNumber(page, pulse, "1e");
    await section.click();
    await expect(section).toHaveAttribute("aria-expanded", "true");
    await expect(pulse).toBeFocused();
    await expect(results(page)).toHaveCount(0);
    await clearBadNumberAndType(page, pulse, "90");
    await section.click();
    await expect(section).toHaveAttribute("aria-expanded", "false");
    await section.click();
    await expect(pulse).toHaveValue("90");
  });

  test("reset clears an incomplete number even if its DOM value was already empty", async ({ page }) => {
    await navigateToCalculator(page, "PESI Score");
    await enterNativeBadNumber(page, page.locator("#age_years"));
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Enter a valid number" })).not.toBeVisible();
    await expect(page.locator("#age_years")).toHaveValue("");
    expect(await page.locator("#age_years").evaluate((el) => el.validity.badInput)).toBe(false);
  });

  test("a measurement reset also clears unfinished digits in its dependent field", async ({ page }) => {
    await navigateToCalculator(page, "Fleischner 2017 Pulmonary Nodules");
    for (const [field, value] of Object.entries({
      guideline_applicability: "eligible",
      nodule_characterization: "indeterminate_thin_section",
      thoracic_exam_coverage: "complete_thoracic",
      nodule_type: "solid",
      nodule_count: "single",
      size_mode: "measured",
    })) {
      await page.locator(`input[name="${field}"][value="${value}"]`).check();
    }
    await page.locator("#nodule_size").fill("10");
    const axis = page.locator("#nodule_long_axis");
    // Measurements retain unfinished text instead of using native number inputs.
    await axis.fill("1e");
    await expect(axis).toHaveValue("1e");
    // Both measurements leave the axis field mounted. The old digits must go.
    await page.locator("#nodule_size").fill("12");
    await expect(axis).toHaveValue("");
    await axis.press("End");
    await axis.press("2");
    await expect(axis).toHaveValue("2");
  });
});
