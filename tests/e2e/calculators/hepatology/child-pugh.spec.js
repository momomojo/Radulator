import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const examples = JSON.parse(readFileSync("tests/fixtures/child-pugh-test-data.json", "utf8"));
const results = page => page.getByRole("status", { name: "Calculator results" });
const calculate = page => page.getByRole("button", { name: "Calculate", exact: true }).click();
const baseline = { bilirubin: "1.999", albumin: "3.501", inr: "1.699", ascites: "none", encephalopathy: "none" };

async function enter(page, values) {
  for (const [field, value] of Object.entries(values)) {
    if (value == null) continue;
    if (field === "ascites" || field === "encephalopathy") {
      await page.locator(`input[name="${field}"][value="${value}"]`).check();
    } else {
      await page.locator(`#${field}`).fill(value);
    }
  }
}

test.describe("Child-Pugh Score Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Child-Pugh Score");
  });

  test("names the INR variant, source, units and clinical limitations", async ({ page }) => {
    await expect(page.getByTestId("calculator-title").first()).toContainText("Child-Pugh Score");
    await expect(page.getByRole("textbox", { name: /Total Bilirubin/ })).toHaveAttribute("inputmode", "decimal");
    await expect(page.locator('label[for="bilirubin"]')).toContainText("mg/dL");
    await expect(page.locator('label[for="albumin"]')).toContainText("g/dL");
    await expect(page.locator('label[for="inr"]')).toContainText("1.7–2.2");
    await expect(page.getByText(/from the current assessment/).first()).toBeVisible();
    await expect(page.getByText(/Some protocols extend this band through 2.3/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Song et al.*Table 1/ })).toHaveAttribute("href", "https://www.jcancer.org/v08p4155.htm");
    await expect(page.getByRole("link", { name: /Kim et al.*Table 2/ })).toHaveAttribute("href", "https://pmc.ncbi.nlm.nih.gov/articles/PMC11181825/table/blc-7-blc211536-t002/");
  });

  for (const [id, typed, corrected, points] of [
    ["bilirubin", "1,9", "1.9", "5 points"],
    ["albumin", "2,7", "2.7", "7 points"],
    ["inr", "1,7", "1.7", "6 points"],
  ]) {
    test(`retains ambiguous ${id} input until the user corrects it`, async ({ page }) => {
      await enter(page, baseline);
      await calculate(page);
      await expect(results(page)).toContainText("5 points");
      const lab = page.locator(`#${id}`);
      await lab.fill("");
      await lab.pressSequentially(typed);
      await expect(lab).toHaveValue(typed);
      await expect(results(page)).not.toBeVisible();
      await calculate(page);
      await expect(results(page)).toContainText("Use a period for decimals.");
      await expect(results(page)).not.toContainText("Child-Pugh Class");
      await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);

      await lab.fill(corrected);
      await calculate(page);
      await expect(results(page)).toContainText(points);
      await expect(results(page)).toContainText(corrected);
    });
  }

  test("rejects multiline paste and drop for every lab measurement and recovers", async ({ page }) => {
    await enter(page, baseline);
    await calculate(page);

    await checkMeasurementTransfers(page, ["bilirubin", "albumin", "inr"], /5 points/);
  });

  for (const { name, inputs, total, grade, points } of examples.testCases) {
    test(name, async ({ page }) => {
      await enter(page, inputs);
      await calculate(page);
      const report = results(page);
      await expect(report.getByText(`${total} points`, { exact: true })).toBeVisible();
      await expect(report.getByText(grade, { exact: true })).toBeVisible();
      await expect(report).toContainText("Points Breakdown");
      await expect(report).toContainText(`${inputs.bilirubin} mg/dL → ${points[0]} point`);
      await expect(report).toContainText(`${inputs.albumin} g/dL → ${points[1]} point`);
      await expect(report).toContainText(`${inputs.inr} → ${points[2]} point`);
      await expect(report).toContainText("procedure-specific risk assessment");
      await expect(report).not.toContainText(/well-compensated|mortality|%/i);
    });
  }

  const invalid = [
    ...examples.validationCases,
    ...["albumin", "inr"].flatMap(field => ["0", "-1"].map(value => ({
      name: `Reject ${field} ${value}`,
      inputs: { ...baseline, [field]: value },
      expectedError: field === "albumin" ? "valid albumin" : "valid INR",
    }))),
  ];

  for (const { name, inputs, expectedError } of invalid) {
    test(name, async ({ page }) => {
      await enter(page, inputs);
      await calculate(page);
      await expect(results(page)).toContainText(expectedError);
      await expect(results(page)).not.toContainText("Child-Pugh Class");
      await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);
    });
  }

  test("keeps full precision, invalidates a stale result and flags possible decompensation", async ({ page }) => {
    await enter(page, baseline);
    await calculate(page);
    await expect(results(page)).toContainText("5 points");
    await expect(results(page)).toContainText("1.999 mg/dL → 1 point");
    await expect(results(page)).toContainText("3.501 g/dL → 1 point");
    await expect(results(page)).toContainText("1.699 → 1 point");
    await enter(page, { ascites: "slight" });
    await expect(results(page)).toHaveCount(0);
    await expect(page.locator("#albumin")).toHaveValue("3.501");
    await calculate(page);
    await expect(results(page)).toContainText("6 points");
    await expect(results(page)).toContainText("decompensation even at six points");
    await expect(results(page)).toContainText("uncertain whether minimal ascites seen only on imaging");
    await expect(results(page).locator(":scope > div").first()).toHaveClass(/--result-warning-bg/);
  });

  test("does not mark decompensation findings as success badges in class A or C", async ({ page }) => {
    const cases = [
      {
        name: "A with slight ascites",
        inputs: { bilirubin: "1.2", albumin: "3.9", inr: "1.1", ascites: "slight", encephalopathy: "none" },
        total: "6 points",
        primaryClass: /--result-warning-bg/,
        rows: ["Clinical Context"],
      },
      {
        name: "A with grade I-II encephalopathy",
        inputs: { bilirubin: "1.2", albumin: "3.9", inr: "1.1", ascites: "none", encephalopathy: "grade1-2" },
        total: "6 points",
        primaryClass: /--result-warning-bg/,
        rows: ["Clinical Context", "Encephalopathy"],
      },
      {
        name: "C with grade I-II encephalopathy",
        inputs: { bilirubin: "4", albumin: "2.1", inr: "2.5", ascites: "none", encephalopathy: "grade1-2" },
        total: "12 points",
        primaryClass: /--result-danger-bg/,
        rows: ["Clinical Context", "Encephalopathy"],
      },
    ];

    for (const { name, inputs, total, primaryClass, rows } of cases) {
      await enter(page, inputs);
      await calculate(page);
      const report = results(page);
      await expect(report).toContainText(total);
      await expect(report.locator(":scope > div").first(), name).toHaveClass(primaryClass);
      for (const label of rows) {
        const row = report.locator("div.flex.items-start.justify-between").filter({ hasText: `${label}:` });
        await expect(row, name).toHaveCount(1);
        await expect(row.locator("span").nth(1), name).not.toHaveClass(/--result-success-bg/);
      }
    }
  });

  test("preserves clinical caveats in copied and print-media reports", async ({ page, context, browserName }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    } else {
      await page.evaluate(() => {
        let copied = "";
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async (text) => { copied = text; },
            readText: async () => copied,
          },
        });
      });
    }
    // The distinction must be visible before selecting a grade or getting a report.
    await expect(page.getByText(/HCV Guidance assigns medication-suppressed encephalopathy 2 points and refractory encephalopathy 3 points/)).toBeVisible();
    await expect(page.getByText(/check your protocol before choosing None/i)).toBeVisible();
    await expect(page.locator('label[for="albumin"]')).toContainText("divide g/L by 10");
    await enter(page, { bilirubin: "1.2", albumin: "3.9", inr: "1.1", ascites: "slight", encephalopathy: "none" });
    await calculate(page);
    await page.getByRole("button", { name: "Copy results" }).click();

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain("decompensation even at six points");
    expect(clipboardText).toContain("uncertain whether minimal ascites seen only on imaging");
    expect(clipboardText).toContain("medication-suppressed encephalopathy 2 points");
    expect(clipboardText).not.toContain("decompensation even in class A");

    await page.evaluate(() => {
      window.__radulatorPrintCalls = 0;
      window.print = () => { window.__radulatorPrintCalls += 1; };
    });
    await page.getByRole("button", { name: "Print Results" }).click();
    await expect.poll(() => page.evaluate(() => window.__radulatorPrintCalls)).toBe(1);
    await page.emulateMedia({ media: "print" });
    await expect(results(page)).toContainText("decompensation even at six points");
    await expect(results(page)).toContainText("uncertain whether minimal ascites seen only on imaging");
  });

  test("holds an ambiguous INR and restores the correct class after correction", async ({ page }) => {
    await enter(page, baseline);
    await calculate(page);
    await expect(results(page)).toContainText("5 points");
    await page.locator("#inr").fill("2.20000000000000001");
    await calculate(page);
    await expect(results(page)).toContainText("significant digits");
    await expect(page.getByRole("button", { name: /Copy results|Print Results/i })).toHaveCount(0);
    await page.locator("#inr").fill("2.21");
    await calculate(page);
    await expect(results(page)).toContainText("7 points");
    await expect(results(page).getByText("B", { exact: true })).toBeVisible();
  });

  test("distinguishes a reported zero bilirubin from a blank result", async ({ page }) => {
    await enter(page, { ...baseline, bilirubin: "0" });
    await calculate(page);
    await expect(results(page)).toContainText("0 mg/dL → 1 point");
    await page.locator("#bilirubin").fill("");
    await calculate(page);
    await expect(results(page)).toContainText("valid bilirubin");
  });

  test("mobile report retains severe findings and the INR convention", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 745 });
    await enter(page, { bilirubin: "20", albumin: "1.5", inr: "5", ascites: "moderate", encephalopathy: "grade3-4" });
    await calculate(page);
    await expect(results(page)).toContainText("15 points");
    await expect(results(page)).toContainText("Moderate to severe → 3 points");
    await expect(results(page)).toContainText("Grade III–IV → 3 points");
    await expect(results(page)).toContainText("1.7–2.2 inclusive");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
