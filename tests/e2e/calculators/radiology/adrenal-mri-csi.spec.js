import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";
const { testCases } = JSON.parse(
  readFileSync(
    new URL(
      "../../../fixtures/adrenal-mri-csi-test-data.json",
      import.meta.url,
    ),
  ),
);
const base = { a_ip: 200, a_op: 167, s_ip: 100, s_op: 100 };
const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });

async function calculate(page, inputs, scope) {
  if (scope) await page.locator("#scope-" + scope).check();
  for (const [field, value] of Object.entries(inputs))
    await page.locator("#" + field).fill(String(value));
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return results(page);
}
test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "Adrenal MRI Chemical Shift");
});

test("explains magnitude, reference and field strength limits", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  for (const text of [
    "magnitude-image ROI",
    "above 16.5%",
    "below 0.71",
    "1.5 T",
    "3 T",
    "75%",
    "opposed-phase before in-phase",
    "same breath-hold",
    "Splenic iron",
  ])
    await expect(info).toContainText(text);
  await expect(
    page.getByRole("radio", { name: /1.5 T and/ }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("textbox", { name: /Adrenal SI opposed/ }),
  ).toBeVisible();
  for (const link of ["7198474", "22805662", "25714282"])
    await expect(page.locator('a[href*="' + link + '"]')).toBeVisible();
});

for (const { inputs, expected } of testCases) {
  test("measurement " + Object.values(inputs).join("/"), async ({ page }) => {
    const result = await calculate(page, inputs);
    if (expected.error) {
      await expect(result).toContainText("above zero");
      await expect(result).not.toContainText(/NaN|Infinity|adenoma/);
      await expect(
        page.getByRole("button", { name: /Copy results|Print Results/ }),
      ).toHaveCount(0);
      return;
    }
    for (const [key, value] of Object.entries(expected))
      await expect(result).toContainText(key + ": " + value);
    await expect(result).toContainText("Measurements only");
    await expect(result).not.toContainText(
      /Suggests lipid|non.adenoma|Both study/,
    );
  });
}

for (const [a_op, expected] of [
  [167, "Equality does not qualify"],
  [142, "Equality does not qualify"],
  [166.999, "displayed precision"],
  [150, "Discordant measurements"],
  [120, "Both study criteria"],
  [190, "Neither study criterion"],
  [0, "signal is zero"],
]) {
  test("study comparison for opposed signal " + a_op, async ({ page }) => {
    const result = await calculate(page, { ...base, a_op }, "confirmed");
    await expect(result).toContainText(expected);
    await expect(result).toContainText("cannot diagnose adenoma");
    if (a_op === 167) {
      await expect(result).toContainText("Signal Intensity Index (%): 16.5");
      await expect(result).toContainText("CSI Ratio: 0.835");
    }
  });
}

test("an unreliable ratio cannot produce a concordant result or report", async ({
  page,
}) => {
  const result = await calculate(
    page,
    { a_ip: "8e-250", a_op: "6e-250", s_ip: "1e74", s_op: "1e74" },
    "confirmed",
  );
  await expect(result).toContainText("cannot be represented reliably");
  await expect(result).not.toContainText(/Both study criteria|CSI Ratio/);
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
  await calculate(page, { a_ip: 8, a_op: 6, s_ip: 100, s_op: 100 });
  await expect(result).toContainText("Signal Intensity Index (%): 25.0");
  await expect(result).toContainText("CSI Ratio: 0.75");
  await expect(result).toContainText("Discordant measurements");
});

test("mobile context edits remove old comparisons and invalid inputs withhold reports", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 850 });
  const result = await calculate(page, { ...base, a_op: 100 }, "confirmed");
  await expect(result).toContainText("Both study criteria");
  await calculate(page, {}, "other");
  await expect(result).toContainText("Measurements only");
  await expect(result).not.toContainText("Both study");
  await calculate(page, {}, "heterogeneous");
  await expect(result).toContainText("unsuitable");
  await expect(result).not.toContainText("CSI Ratio");
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
  await calculate(page, { s_ip: "" }, "confirmed");
  await expect(result).toContainText("all four");
  await calculate(page, base);
  await expect(result).toContainText("Equality");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(result).toBeHidden();
  await expect(page.locator("#scope-confirmed")).not.toBeChecked();
});

test("switching to CT and back clears MRI measurements and applicability", async ({
  page,
}) => {
  const result = await calculate(page, base, "confirmed");
  await expect(result).toContainText("16.5");
  await navigateToCalculator(page, "Adrenal CT Washout");
  await expect(result).toBeHidden();
  await navigateToCalculator(page, "Adrenal MRI Chemical Shift");
  await expect(result).toBeHidden();
  await expect(page.locator("#scope-confirmed")).not.toBeChecked();
  await expect(page.locator("#a_ip")).toHaveValue("");
});

test("preserves ambiguous edits and withholds stale reports until corrected", async ({
  page,
}) => {
  const result = await calculate(page, { ...base, a_op: 100 }, "confirmed");
  await expect(result).toContainText("Both study criteria");
  const field = page.locator("#a_op");
  for (const raw of ["1,7", "17."]) {
    await field.fill("");
    await field.pressSequentially(raw);
    await expect(field).toHaveValue(raw);
    await expect(result).toHaveCount(0);
    await calculate(page, {});
    await expect(result).toContainText("Use a period");
    await expect(
      page.getByRole("button", { name: /Copy results|Print Results/ }),
    ).toHaveCount(0);
  }
  await calculate(page, { ...base, a_op: 100 });
  await expect(result).toContainText("Both study criteria");
});

test("blocks multiline transfers for every single measurement and recovers", async ({
  page,
}) => {
  await page.locator("#scope-confirmed").check();
  await page.locator("#a_ip").fill("200");
  await page.locator("#a_op").fill("100");
  await page.locator("#s_ip").fill("100");
  await page.locator("#s_op").fill("100");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await checkMeasurementTransfers(
    page,
    ["a_ip", "a_op", "s_ip", "s_op"],
    "Signal Intensity Index (%): 50.0",
  );
});
