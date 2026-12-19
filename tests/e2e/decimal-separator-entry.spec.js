import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

const formatAlert = (page) =>
  page.getByRole("alert").filter({ hasText: "Ambiguous number format" });

test.describe("decimal separator safety", () => {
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

  test("whole-string insertions cannot join digits or revive an old report", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await page.locator("#roi1_area").fill("30");
    const calculate = page.getByRole("button", { name: "Calculate", exact: true });
    const result = page.getByRole("status", { name: "Calculator results" });
    for (const raw of ["3,8", "3·8", "3\u200b8", ",8"]) {
      await stiffness.fill("3.8");
      await calculate.click();
      await expect(result).toContainText("3.80");
      await stiffness.selectText();
      await page.keyboard.insertText(raw);
      await expect(formatAlert(page)).toBeVisible();
      await expect(stiffness).toHaveAttribute("aria-invalid", "true");
      await expect(stiffness).not.toHaveAttribute("aria-valuenow");
      await calculate.click();
      await expect(result).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await stiffness.clear();
      await expect(formatAlert(page)).toHaveCount(0);
    }
    for (const raw of ["3.8", "38", "1e-3"]) {
      await stiffness.focus();
      await page.keyboard.insertText(raw);
      await expect(stiffness).toHaveValue(raw);
      await expect(stiffness).toHaveAttribute("aria-valuenow", String(Number(raw)));
      await expect(stiffness).not.toHaveAttribute("aria-invalid", "true");
      await stiffness.clear();
    }
  });

  test("real clipboard paste rejects unexpected separators and accepts exact edits", async ({
    page, context, browserName,
  }) => {
    test.skip(browserName !== "chromium", "This browser permission API is Chromium-only");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await page.locator("#roi1_area").fill("30");
    const calculate = page.getByRole("button", { name: "Calculate", exact: true });
    const result = page.getByRole("status", { name: "Calculator results" });
    const paste = async (raw) => {
      await stiffness.focus();
      await page.evaluate((text) => navigator.clipboard.writeText(text), raw);
      await stiffness.press("ControlOrMeta+v");
    };
    for (const raw of ["3·8", "3\u200b8", "3,8"]) {
      await paste(raw);
      await expect(formatAlert(page)).toBeVisible();
      await expect(stiffness).toHaveValue("");
      await expect(calculate).toBeDisabled();
      await expect(result).toHaveCount(0);
      await stiffness.press("Backspace");
      await expect(formatAlert(page)).toHaveCount(0);
    }
    await paste("1e-3");
    await expect(stiffness).toHaveValue("1e-3");
    await expect(stiffness).toHaveAttribute("aria-valuenow", "0.001");
    await stiffness.clear();
    for (const raw of ["3.8", "38e-1"]) {
      await paste(raw);
      await expect(stiffness).toHaveValue(raw);
      await calculate.click();
      await expect(result).toContainText("3.80");
      await stiffness.clear();
    }
  });

  test("a rejected or unfinished weight also withdraws the calculated BMI", async ({ page }) => {
    await navigateToCalculator(page, "Kidney Biopsy Major Bleeding Risk (KBRC)");
    const weight = page.locator("#weight");
    const bmi = page.locator("#calculated_bmi");
    await page.locator("#height").fill("175");
    await weight.fill("70");
    await expect(bmi).toContainText("22.86");
    await weight.press("End");
    await weight.press(".");
    await expect(bmi).toHaveCount(0);
    await weight.press("0");
    await expect(bmi).toContainText("22.86");
    await weight.press(",");
    await expect(bmi).toHaveCount(0);
    await weight.clear();
    await weight.fill("70");
    await expect(bmi).toContainText("22.86");
  });

  test("an edit after refocusing keeps digits on the intended side of the caret", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await stiffness.fill("38");
    await page.locator("#roi1_area").fill("30");
    await stiffness.press("End");
    await stiffness.press("ArrowLeft");
    await stiffness.press(".");
    await expect(stiffness).toHaveValue("3.8");
    await stiffness.press("Home");
    await stiffness.press("1");
    await expect(stiffness).toHaveValue("13.8");
  });

  test("arrows preserve a fractional measurement without a step grid", async ({ page }) => {
    await navigateToCalculator(page, "PESI Score");
    const temperature = page.locator("#temperature_c");
    await temperature.fill("35.8");
    await temperature.press("ArrowUp");
    await expect(temperature).toHaveValue("36.8");
    await temperature.press("ArrowDown");
    await expect(temperature).toHaveValue("35.8");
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

  test("preserves dot typing and unfinished scientific notation", async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
    const stiffness = page.locator("#roi1_kpa");
    await stiffness.pressSequentially("3.8");
    await expect(stiffness).toHaveValue("3.8");
    await stiffness.fill("");
    await stiffness.pressSequentially("1e");
    await expect.poll(() => stiffness.evaluate((input) => input.validity.customError)).toBe(true);
  });

  test("keeps arrow stepping on fractional number controls", async ({ page }) => {
    await navigateToCalculator(page, "ALBI Score");
    const albumin = page.locator("#albumin");
    await albumin.fill("2");
    await albumin.press("ArrowUp");
    await expect(albumin).toHaveValue("2.1");
  });

});

test.describe("decimal comma locale", () => {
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
