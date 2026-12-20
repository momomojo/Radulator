import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const { estimates, outside } = JSON.parse(readFileSync("tests/fixtures/spleen-size-test-data.json", "utf8"));
const result = page => page.getByRole("status", { name: "Calculator results" });
const calculate = page => page.getByRole("button", { name: "Calculate", exact: true }).click();
const select = (page, name) => page.getByRole("radio", { name, exact: true }).check();
const fill = (page, height) => page.getByRole("textbox", { name: "Body Height (cm)" }).fill(String(height));

async function expectHeld(page, reason) {
  await calculate(page);
  await expect(result(page)).toContainText(reason);
  await expect(result(page)).not.toContainText(/ULN|95%|extrapolated|95th percentile/);
  await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);
}

test.describe("Spleen size reference estimates", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Spleen Size");
  });

  test("shows ultrasound scope, both study intervals and source", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Spleen Size" })).toBeVisible();
    await expect(page.getByText("Ultrasound estimates of the upper limits")).toBeVisible();
    await expect(page.getByText(/women 155–179 cm and men 165–199 cm/)).toBeVisible();
    const link = page.getByRole("link", { name: /Chow KU.*Radiology.*2016/ });
    await expect(link).toHaveAttribute("href", "https://doi.org/10.1148/radiol.2015150887");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: /SplenoCalc.*upper limit/i })).toHaveAttribute("href", "https://splenocalc.de/upper-limit");
    await expect(page.getByTestId("guideline-badge")).toHaveText("SplenoCalc · Chow 2016 ranges");
  });

  for (const [gender, height, length, volume] of estimates) {
    test(`${gender} at ${height} cm preserves both estimates and units`, async ({ page }) => {
      await select(page, gender);
      await fill(page, height);
      expect(await page.getByRole("textbox", { name: "Body Height (cm)" }).evaluate(input => input.checkValidity())).toBe(true);
      await calculate(page);
      await expect(result(page)).toContainText("Length ULN: " + length + " cm");
      await expect(result(page)).toContainText("Volume ULN: " + volume + " cm³");
      await expect(result(page)).toContainText("95th percentile");
      await expect(result(page)).toContainText(/SplenoCalc.*height ranges.*Chow/i);
      await expect(result(page)).not.toContainText(/should not exceed|within 95%/);
    });
  }

  for (const [gender, heights] of Object.entries(outside)) {
    test(`${gender} outside the study interval holds without extrapolation`, async ({ page }) => {
      await select(page, gender);
      for (const height of heights) {
        await fill(page, height);
        await expectHeld(page, gender === "female" ? "155–179 cm" : "165–199 cm");
      }
    });
  }

  test("rechecks domain on group change and clears stale results", async ({ page }) => {
    await fill(page, 180);
    await expectHeld(page, "reference group");
    await select(page, "male");
    await calculate(page);
    await expect(result(page)).toContainText("331 cm³");
    await select(page, "female");
    await expect(result(page)).toHaveCount(0);
    await expectHeld(page, "155–179 cm");
    await fill(page, "");
    await expectHeld(page, "centimeters");
  });

  test("preserves a comma edit, withdraws the old report, and recovers with a period decimal", async ({ page }) => {
    await select(page, "male");
    await fill(page, 175);
    await calculate(page);
    await expect(result(page)).toContainText("Volume ULN: 309 cm³");

    const height = page.getByRole("textbox", { name: "Body Height (cm)" });
    await height.focus();
    await height.selectText();
    await page.keyboard.type("1,70");
    await expect(height).toHaveValue("1,70");
    await expect(result(page)).toHaveCount(0);

    await calculate(page);
    await expect(result(page)).toContainText(/period for decimals/i);
    await expect(result(page)).not.toContainText(/ULN|95th percentile/);

    await fill(page, "167.5");
    await calculate(page);
    await expect(result(page)).toContainText("Reference Group: Male, 167.5 cm");
    await expect(result(page)).toContainText("95th percentile");
  });

  test("rejects multiline paste and drop for height and recovers", async ({ page }) => {
    await select(page, "male");
    await fill(page, 175);
    await calculate(page);

    await checkMeasurementTransfers(page, ["height"], /Volume ULN:\s*309 cm³/);
  });

  for (const width of [375, 768]) {
    test(`keyboard calculation and sex-specific estimates at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await fill(page, 170);
      await select(page, "female");
      await page.getByRole("button", { name: "Calculate", exact: true }).press("Enter");
      await expect(result(page)).toContainText("267 cm³");
      await select(page, "male");
      await calculate(page);
      await expect(result(page)).toContainText("288 cm³");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
