import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

const { testCases } = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/shim-test-cases.json", import.meta.url),
  ),
);
const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "IIEF-5 (SHIM Score)");
});

async function calculate(page, answers) {
  for (const [field, value] of Object.entries(answers))
    await page.locator("#" + field + "-" + value).check();
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return results(page);
}

test("explains the scoreable range, assessment period and clinical limits", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  await expect(info).toContainText("past 6 months");
  await expect(info).toContainText("1 to 5");
  await expect(info).toContainText("no severity category");
  await expect(page.getByRole("radiogroup")).toHaveCount(5);
  await expect(page.locator('a[href*="3900472"]')).toBeVisible();
  await expect(page.locator('a[href*="auanet.org"]')).toBeVisible();
});

const prompts = [
  /confidence/,
  /stimulation/,
  /penetrated/,
  /difficult/,
  /satisfactory/,
];
for (const [idx, name] of prompts.entries()) {
  test(
    "item " + (idx + 1) + " exposes the correct choices and cannot be skipped",
    async ({ page }) => {
      const group = page.getByRole("radiogroup", { name });
      const radios = group.getByRole("radio");
      await expect(radios).toHaveCount(idx === 0 ? 5 : 6);
      if (idx > 0)
        await expect(radios.first()).toHaveAccessibleName(
          idx === 1 ? "No sexual activity" : "Did not attempt intercourse",
        );
      const answers = { ...testCases[0].inputs };
      delete answers["q" + (idx + 1)];
      const result = await calculate(page, answers);
      await expect(result).toContainText("answer all 5 questions");
      await expect(result).not.toContainText("ED Severity");
      await expect(
        page.getByRole("button", { name: /Copy results|Print Results/ }),
      ).toHaveCount(0);
    },
  );
}

for (const { id, inputs, expected } of testCases) {
  test(id, async ({ page }) => {
    const result = await calculate(page, inputs);
    await expect(result).not.toContainText(
      /PDE5|should be considered|treatment options|normal function/i,
    );
    if (expected.error || expected.status) {
      await expect(result).toContainText(expected.error ?? expected.status);
      await expect(result).not.toContainText(
        /Total SHIM Score|ED Severity|Severe ED/,
      );
      if (expected.error)
        await expect(
          page.getByRole("button", { name: "Copy results" }),
        ).toHaveCount(0);
      else await expect(result).toContainText("severity score is unavailable");
      return;
    }
    await expect(result).toContainText(
      "Total SHIM Score: " + expected["Total SHIM Score"],
    );
    await expect(result).toContainText(
      "ED Severity: " + expected["ED Severity"],
    );
    await expect(result).toContainText("6-month screening category");
  });
}

test("mobile recalculation replaces prior bands and reset clears sensitive answers", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 850 });
  const result = await calculate(page, { q1: 4, q2: 4, q3: 4, q4: 4, q5: 5 });
  await expect(result).toContainText("Mild ED");
  await calculate(page, { q1: 5 });
  await expect(result).toContainText("No ED");
  await calculate(page, { q2: 0, q3: 0, q4: 0, q5: 0 });
  await expect(result).toContainText("No sexual activity reported");
  await expect(result).not.toContainText("No ED");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(results(page)).toBeHidden();
  await expect(page.locator("input:checked")).toHaveCount(0);
});
