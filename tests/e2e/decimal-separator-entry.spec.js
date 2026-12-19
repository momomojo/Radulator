import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

const formatAlert = (page) =>
  page.getByRole("alert").filter({ hasText: "Ambiguous number format" });

test.describe("native decimal separator safety", () => {
  test("rejects a comma typed sequentially and requires clearing before re-entry", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    await page.locator("#roi1_area").fill("30");

    const stiffness = page.locator("#roi1_kpa");
    await stiffness.pressSequentially("3,8");
    await expect(stiffness).toHaveValue("3");
    await expect(formatAlert(page)).toBeVisible();

    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(page.getByRole("status", { name: "Calculator results" })).toHaveCount(0);

    await stiffness.press(".");
    await stiffness.press("8");
    await expect(formatAlert(page)).toBeVisible();
    await stiffness.click({ clickCount: 3 });
    await stiffness.press("Backspace");
    await expect(stiffness).toHaveValue("");
    await stiffness.pressSequentially("3.8");
    await expect(stiffness).toHaveValue("3.8");
    await expect(formatAlert(page)).not.toBeVisible();
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("3.80");
  });

  test("rejects comma paste without changing the existing number", async ({ page }) => {
    await navigateToCalculator(page, "Hip Dysplasia");
    const age = page.locator("#ac_right");
    await age.fill("6");

    await age.evaluate((input) => {
      input.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          inputType: "insertFromPaste",
          data: "6,5",
        }),
      );
    });

    await expect(age).toHaveValue("6");
    await expect(formatAlert(page)).toBeVisible();
    await page.locator("#ac_left").fill("10");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(formatAlert(page)).toBeVisible();
  });

  test("a rejected leading comma cannot turn a fractional entry into an integer", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await page.locator("#roi1_area").fill("30");
    await stiffness.pressSequentially(",8");
    await expect(stiffness).toHaveValue("");
    await expect(formatAlert(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Calculate", exact: true })).toBeDisabled();
    await expect(page.getByRole("status", { name: "Calculator results" })).toHaveCount(0);
    await stiffness.press("Backspace");
    await stiffness.pressSequentially("0.8");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(page.getByRole("status", { name: "Calculator results" })).toContainText("0.80");
  });

  test("each invalid field must be cleared separately", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    const area = page.locator("#roi1_area");
    const calculate = page.getByRole("button", { name: "Calculate", exact: true });
    const result = page.getByRole("status", { name: "Calculator results" });
    await stiffness.fill("3");
    await area.fill("30");
    await calculate.click();
    await expect(result).toContainText("3.00");
    await stiffness.pressSequentially(",8");
    await expect(result).toHaveCount(0);
    await area.pressSequentially(",5");
    await area.clear();
    await area.fill("30.5");
    await calculate.click();
    await expect(formatAlert(page)).toBeVisible();
    await expect(result).toHaveCount(0);
    await stiffness.clear();
    await stiffness.fill("3.8");
    await calculate.click();
    await expect(result).toContainText("3.80");
  });

  test("hiding an invalid measurement cannot revive its numeric prefix", async ({ page }) => {
    await navigateToCalculator(page, "Milan Criteria (HCC)");
    const count = page.locator("#tumorCount");
    const second = page.locator("#tumor2Size");
    await count.selectOption("2");
    await page.locator("#tumor1Size").fill("2");
    await page.locator("#macrovascularInvasion-no").check();
    await page.locator("#extrahepaticDisease-no").check();
    await second.pressSequentially("3,8");
    await expect(formatAlert(page)).toBeVisible();
    await count.selectOption("1");
    await expect(second).toHaveCount(0);
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    const result = page.getByRole("status", { name: "Calculator results" });
    await expect(result).toContainText(/Largest Tumor Diameter:\s*2\.0 cm/);
    await count.selectOption("2");
    await expect(second).toHaveValue("");
    await second.pressSequentially("3.8");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(result).toContainText(/Largest Tumor Diameter:\s*3\.8 cm/);
  });

  test("reselecting an active form clears its rejected entry and warning together", async ({ page }) => {
    await navigateToCalculator(page, "PESI Score");
    const temperature = page.locator("#temperature_c");
    await temperature.pressSequentially("36,5");
    await expect(formatAlert(page)).toBeVisible();
    await page.locator('button[data-calculator-id="pesi"]').first().click();
    await expect(temperature).toHaveValue("");
    await expect(formatAlert(page)).not.toBeVisible();
    await temperature.pressSequentially("36.5");
    await expect(temperature).toHaveValue("36.5");
  });

  test("keeps dot typing and scientific notation native in a comma-decimal locale", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await stiffness.pressSequentially("3.8");
    await expect(stiffness).toHaveValue("3.8");
    await stiffness.fill("");
    await stiffness.pressSequentially("1e");
    await expect.poll(() => stiffness.evaluate((input) => input.validity.badInput)).toBe(true);
  });

  test("keeps native arrow stepping on fractional number controls", async ({ page }) => {
    await navigateToCalculator(page, "ALBI Score");
    const albumin = page.locator("#albumin");
    await albumin.fill("2");
    await albumin.press("ArrowUp");
    await expect(albumin).toHaveValue("2.1");
  });

  test.use({ locale: "de-DE" });
  test("rejects a comma in a locale that displays decimal commas instead of risking reinterpretation", async ({ page }) => {
    await navigateToCalculator(page, "Hip Dysplasia");
    const angle = page.locator("#ac_right");
    await angle.pressSequentially("6,5");
    await expect(angle).toHaveValue("6");
    await expect(formatAlert(page)).toBeVisible();
  });
});

for (const [analyte, values] of [
  ["Aldosterone", {
    "Post infrarenal IVC aldosterone": "10",
    "Post infrarenal IVC cortisol": "10",
    "Post Left Adrenal Vein sample 1 aldosterone": "1000",
    "Post Left Adrenal Vein sample 1 cortisol": "100",
    "Post Right Adrenal Vein sample 1 aldosterone": "100",
    "Post Right Adrenal Vein sample 1 cortisol": "100",
  }],
  ["Cortisol", {
    "Infrarenal IVC cortisol": "10",
    "Infrarenal IVC epinephrine": "100",
    "Left adrenal vein sample 1 cortisol": "100",
    "Left adrenal vein sample 1 epinephrine": "1000",
    "Right adrenal vein sample 1 cortisol": "20",
    "Right adrenal vein sample 1 epinephrine": "1000",
  }],
]) {
  test(analyte + " AVS rejects the edit before recalculation or export", async ({ page }) => {
    await navigateToCalculator(page, "Adrenal Vein Sampling – " + analyte);
    for (const [label, value] of Object.entries(values))
      await page.getByLabel(label, { exact: true }).fill(value);
    const calculate = page.getByRole("button", { name: "Calculate", exact: true });
    const csv = page.getByRole("button", { name: "Download Results as CSV" });
    await calculate.click();
    await expect(csv).toBeVisible();
    const field = page.getByLabel(Object.keys(values)[0], { exact: true });
    await field.press("End");
    await field.pressSequentially(",5");
    await expect(csv).toHaveCount(0);
    await calculate.click();
    await expect(csv).toHaveCount(0);
    await expect(field).toBeFocused();
    if (analyte === "Aldosterone") {
      await page.locator('input[name="avs-aldo-protocol"][value="pre"]').click();
      await expect(page.locator('input[name="avs-aldo-protocol"][value="post"]')).toBeChecked();
    }
    await field.clear();
    await field.fill("10.5");
    await calculate.click();
    await expect(csv).toBeVisible();
  });
}
