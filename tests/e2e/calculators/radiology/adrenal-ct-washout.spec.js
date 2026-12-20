import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const { testCases } = JSON.parse(
  readFileSync(
    new URL(
      "../../../fixtures/adrenal-ct-washout-test-data.json",
      import.meta.url,
    ),
  ),
);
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
  await navigateToCalculator(page, "Adrenal CT Washout");
});

test("explains the times, technical limits and alternatives before comparison", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  for (const text of [
    "60-second",
    "15-minute",
    "75%",
    "pheochromocytoma",
    "above 58%",
    "hypervascular",
  ])
    await expect(info).toContainText(text);
  await expect(
    page.getByRole("radio", { name: /All listed/ }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("textbox", { name: /Post.*contrast HU.*60 s/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /more reference/i }).click();
  for (const link of ["topicId=30", "7198474", "34813495", "23151828"])
    await expect(page.locator('a[href*="' + link + '"]')).toBeVisible();
});
for (const { inputs, expected } of testCases) {
  test(
    "measurements only " + Object.values(inputs).join("/"),
    async ({ page }) => {
      const result = await calculate(page, inputs);
      for (const [key, value] of Object.entries(expected))
        await expect(result).toContainText(key + ": " + value);
      await expect(result).toContainText("Measurements only");
      await expect(result).not.toContainText(
        /Suggests adrenal|non.adenoma|above 58%/i,
      );
    },
  );
}

for (const [delayed, expected] of [
  [41, "above 58%"],
  [42, "Equality does not qualify"],
  [43, "below 58%"],
  [41.99, "displayed precision"],
  [15, "below baseline"],
  [100, "No attenuation decrease"],
  [110, "No attenuation decrease"],
]) {
  test("ESE comparison at delayed HU " + delayed, async ({ page }) => {
    const result = await calculate(
      page,
      { unenh: 20, portal: 100, delayed },
      "confirmed",
    );
    await expect(result).toContainText(expected);
    await expect(result).toContainText("Washout alone cannot");
  });
}

test("cancer history or uncertainty removes the comparison at 59% relative washout", async ({
  page,
}) => {
  await page
    .getByRole("radio", { name: /no current or prior extra-adrenal malignancy/i })
    .check();
  const result = await calculate(page, { unenh: 20, portal: 100, delayed: 41 });
  await expect(result).toContainText("favoring benignity");

  await page
    .getByRole("radio", {
      name: /^Current or prior extra-adrenal malignancy.*remission.*uncertainty.*measurements only/i,
    })
    .check();
  await expect(result).toBeHidden();
  await calculate(page, {});
  await expect(result).toContainText("59.0");
  await expect(result).toContainText("Measurements only");
  await expect(result).toContainText("No washout criterion applied");
  await expect(result).not.toContainText(/favoring benignity|above 58%/);
});

test("removes inference and report actions on inapplicable or invalid input", async ({
  page,
}) => {
  const result = await calculate(
    page,
    { unenh: 20, portal: 100, delayed: 40 },
    "confirmed",
  );
  await expect(result).toContainText("above 58%");
  await calculate(page, { unenh: 10 });
  await expect(result).toContainText("noncontrast attenuation");
  await calculate(page, { delayed: 110 });
  await expect(result).toContainText("noncontrast attenuation");
  await expect(result).toContainText("No attenuation decrease");
  await calculate(page, { delayed: -30 });
  await expect(result).toContainText("below baseline");
  await calculate(page, { unenh: 20, portal: "1e9", delayed: 40 });
  await expect(result).toContainText("conventional");
  await expect(result).not.toContainText("favoring benignity");
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
  await calculate(page, { portal: 100 });
  await calculate(page, {}, "other");
  await expect(result).toContainText("Measurements only");
  await calculate(page, {}, "heterogeneous");
  await expect(result).toContainText("unsuitable");
  await expect(result).not.toContainText("Absolute Washout");
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
});

test("original nonenhancing case, blank, recovery and mobile reset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 850 });
  const result = await calculate(
    page,
    { unenh: 100, portal: 80, delayed: 100 },
    "confirmed",
  );
  await expect(result).toContainText("greater than zero");
  await expect(result).not.toContainText(/adenoma|100.0|NaN|Infinity/i);
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
  await calculate(page, { unenh: "" });
  await expect(result).toContainText("all three");
  await calculate(page, { unenh: 20, delayed: 50 });
  await expect(result).toContainText("Absolute Washout (%): 50.0");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(result).toBeHidden();
  await expect(page.locator("#scope-confirmed")).not.toBeChecked();
});

test("keeps the low enhancement warning with the arithmetic until the phases are corrected", async ({
  page,
}) => {
  const result = await calculate(
    page,
    { unenh: 20, portal: 21, delayed: 20 },
    "confirmed",
  );
  await expect(result).toContainText("under 10 HU");
  await expect(result).toContainText("Absolute Washout (%): 100.0");
  await expect(result).not.toContainText("58%");
  await page.locator("#portal").fill("30");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(result).toContainText("below 58%");
  await expect(result).not.toContainText("under 10 HU");
});

test("preserves ambiguous edits and withholds stale reports until corrected", async ({
  page,
}) => {
  const result = await calculate(page, { unenh: 20, portal: 80, delayed: 50 }, "confirmed");
  await expect(result).toContainText("Absolute Washout (%): 50.0");
  const field = page.locator("#unenh");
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
  await calculate(page, { unenh: 20, portal: 80, delayed: 50 });
  await expect(result).toContainText("Absolute Washout (%): 50.0");
});

test("blocks multiline transfers for every single measurement and recovers", async ({
  page,
}) => {
  await page.locator("#scope-confirmed").check();
  await page.locator("#unenh").fill("20");
  await page.locator("#portal").fill("100");
  await page.locator("#delayed").fill("40");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await checkMeasurementTransfers(
    page,
    ["unenh", "portal", "delayed"],
    "Relative Washout (%): 60.0",
  );
});
