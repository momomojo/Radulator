import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator, prepareReportClipboard } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const { testCases } = JSON.parse(readFileSync("tests/fixtures/milan-criteria-test-data.json", "utf8"));
const results = page => page.getByRole("status", { name: "Calculator results" });
const calculate = page => page.getByRole("button", { name: "Calculate", exact: true }).click();
const three = {
  tumorCount: "3", tumor1Size: "2", tumor2Size: "6", tumor3Size: "2",
  macrovascularInvasion: "no", extrahepaticDisease: "no",
};

async function enter(page, inputs) {
  if (inputs.tumorCount) await page.locator("#tumorCount").selectOption(inputs.tumorCount);
  const count = inputs.tumorCount === "4 or more" ? 0 : Number(inputs.tumorCount);
  for (let i = 1; i <= count; i++) {
    const id = `tumor${i}Size`;
    await page.locator("#" + id).fill(inputs[id]);
  }
  for (const id of ["macrovascularInvasion", "extrahepaticDisease"]) {
    if (inputs[id]) await page.locator(`input[name="${id}"][value="${inputs[id]}"]`).check();
  }
}

test.describe("Milan and UCSF HCC criteria", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Milan Criteria (HCC)");
  });

  test("shows the scope, clinical source and labeled inputs", async ({ page }) => {
    await expect(page.getByTestId("calculator-title").first()).toContainText("Milan Criteria (HCC)");
    await expect(page.getByText(/Assess treated lesions and downstaging separately.*transplant team determines eligibility for listing/)).toBeVisible();
    await expect(page.getByRole("link", { name: /Mazzaferro/ })).toHaveAttribute("href", /8594428/);
    await expect(page.getByRole("link", { name: /UCSF tumor thresholds/ })).toHaveAttribute("href", /11391528/);
    await expect(page.getByRole("combobox", { name: "Number of Tumors (pretreatment)" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Unknown" })).toHaveCount(2);
  });

  for (const [index, { inputs, milan, ucsf }] of testCases.entries()) {
    test(`case ${index + 1}, Milan ${milan}, UCSF ${ucsf}`, async ({ page }) => {
      await enter(page, inputs);
      await calculate(page);
      const report = results(page);
      await expect(report).toContainText("Milan Criteria: " + milan);
      await expect(report).toContainText("UCSF Criteria: " + ucsf);
      await expect(report).toContainText("transplant team");
      await expect(report).toContainText("Use pretreatment HCC measurements");
      await expect(report).toContainText("Assess treated lesions and downstaging separately");
      await expect(report).not.toContainText(/eligible|survival|absolute contraindication|%/i);
      if (Object.values(inputs).includes("unknown")) {
        await expect(report).toContainText("Clarify unknown");
      }
    });
  }

  test("0.9 cm HCC retains the historical and listing limits on screen, copy and print", async ({
    page, browserName,
  }) => {
    await enter(page, {
      tumorCount: "1", tumor1Size: "0.9",
      macrovascularInvasion: "no", extrahepaticDisease: "no",
    });
    await calculate(page);

    const checkReport = (text) => {
      const report = text.replace(/\s+/g, " ");
      expect(report).toContain("Largest Tumor Diameter: 0.9 cm");
      expect(report).toContain("Milan Criteria: WITHIN CRITERIA");
      expect(report).toContain("UCSF Criteria: WITHIN CRITERIA");
      expect(report).toContain("Use pretreatment HCC measurements");
      expect(report).toContain("historical criteria set upper limits");
      expect(report).toContain("A subcentimeter tumor can meet these limits here");
      expect(report).toContain("AASLD (2023) describes a minimum of 1 cm per lesion for Milan transplant selection");
      expect(report).toContain("The transplant team determines candidacy and applies listing policies");
      expect(report).not.toMatch(/eligible|approved for listing/i);
    };

    const report = results(page);
    await expect(report).toBeVisible();
    checkReport(await report.innerText());

    const readClipboard = await prepareReportClipboard(page, browserName);
    await page.getByRole("button", { name: "Copy results", exact: true }).click();
    await expect.poll(readClipboard).toContain("0.9 cm");
    checkReport(await readClipboard());

    await page.evaluate(() => {
      window.print = () => { window.__printRequested = true; };
    });
    await page.getByRole("button", { name: "Print Results" }).click();
    await expect.poll(() => page.evaluate(() => window.__printRequested)).toBe(true);
    await page.emulateMedia({ media: "print" });
    await expect(report).toBeVisible();
    checkReport(await report.innerText());
  });

  test("shrinking and re-expanding the count cannot retain hidden tumor sizes", async ({ page }) => {
    await enter(page, three);
    await calculate(page);
    await expect(results(page)).toContainText("Largest Tumor Diameter: 6.0 cm");
    await page.locator("#tumorCount").selectOption("1");
    await expect(results(page)).toHaveCount(0);
    await expect(page.locator("#tumor2Size, #tumor3Size")).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("Largest Tumor Diameter: 2.0 cm");
    await expect(results(page)).not.toContainText(/6\.0 cm|Total Tumor Diameter/);
    await page.locator("#tumorCount").selectOption("3");
    await expect(page.locator("#tumor2Size")).toHaveValue("");
    await expect(page.locator("#tumor3Size")).toHaveValue("");
    await calculate(page);
    await expect(results(page)).toContainText("second tumor");
  });

  test("four or more tumors exceed both count limits without inventing diameters", async ({ page }) => {
    await enter(page, three);
    await page.locator("#tumorCount").selectOption("4 or more");
    await expect(page.locator("#tumor1Size, #tumor2Size, #tumor3Size")).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("4 or more");
    await expect(results(page)).not.toContainText(/Largest Tumor Diameter|Total Tumor Diameter/);
    await page.locator("#tumorCount").selectOption("1");
    await expect(page.locator("#tumor1Size")).toHaveValue("");
  });

  for (const [field, error] of [
    ["tumorCount", "number of tumors"],
    ["tumor1Size", "first tumor"], ["tumor2Size", "second tumor"], ["tumor3Size", "third tumor"],
    ["macrovascularInvasion", "macrovascular invasion status"],
    ["extrahepaticDisease", "extrahepatic disease status"],
  ]) {
    test(`missing ${field} holds without a report`, async ({ page }) => {
      await enter(page, { ...three, [field]: "" });
      await calculate(page);
      await expect(results(page)).toContainText(error);
      await expect(results(page)).not.toContainText("WITHIN");
      await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);
    });
  }

  test("keyboard calculation on mobile retains both sides of the 8 cm boundary", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 765 });
    await enter(page, { ...three, tumor1Size: "4.48", tumor2Size: "2.97", tumor3Size: "0.55" });
    await page.getByRole("button", { name: "Calculate", exact: true }).press("Enter");
    await expect(results(page)).toContainText("UCSF Criteria: WITHIN");
    await expect(results(page)).toContainText("Total Tumor Diameter: 8.0 cm");
    await page.locator("#tumor3Size").fill("0.56");
    await calculate(page);
    await expect(results(page)).toContainText("UCSF Criteria: BEYOND");
    await expect(results(page)).toContainText("Total Tumor Diameter: 8.01 cm");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("preserves raw comma and unfinished edits instead of normalizing them into a larger tumor", async ({ page }) => {
    await page.locator("#tumorCount").selectOption("1");
    await page.locator("#macrovascularInvasion-no").check();
    await page.locator("#extrahepaticDisease-no").check();

    const tumor = page.getByRole("textbox", { name: "First Tumor Diameter (cm)" });
    await expect(tumor).toHaveAttribute("inputmode", "decimal");
    await expect(tumor).toHaveValue("");

    await tumor.pressSequentially("1,7");
    await expect(tumor).toHaveValue("1,7");
    await calculate(page);
    await expect(results(page)).toContainText("positive diameter for the first tumor");
    await expect(results(page)).toContainText("Use a period for decimals");
    await expect(results(page)).not.toContainText("17 cm");

    await tumor.fill("1.7");
    await calculate(page);
    await expect(results(page)).toContainText("Milan Criteria: WITHIN CRITERIA");
    await expect(results(page)).toContainText("Largest Tumor Diameter: 1.7 cm");

    await tumor.fill("1,7");
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("positive diameter for the first tumor");
    await expect(results(page)).not.toContainText("17 cm");

    await tumor.fill("1.");
    await expect(results(page)).toHaveCount(0);
    await calculate(page);
    await expect(results(page)).toContainText("positive diameter for the first tumor");
    await expect(results(page)).not.toContainText("1.0 cm");
  });

  test("rejects multiline paste and drop for every tumor diameter and recovers", async ({ page }) => {
    await enter(page, three);
    await calculate(page);

    await checkMeasurementTransfers(
      page,
      ["tumor1Size", "tumor2Size", "tumor3Size"],
      /Milan Criteria:\s*BEYOND CRITERIA/,
    );
  });
});
