import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const { testCases } = JSON.parse(
  readFileSync(new URL("./prostate-volume-test-data.json", import.meta.url)),
);
const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });
const valid = { length: 4, height: 3, width: 5, psa: 0 };
async function calculate(page, input) {
  for (const [field, value] of Object.entries(input))
    await page.locator("#" + field).fill(value == null ? "" : String(value));
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return results(page);
}

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "Prostate Volume & PSA Density");
});

test("explains measurement planes, units, estimation limits and optional PSA", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  for (const text of [
    "mid-sagittal",
    "axial",
    "length × height × width × 0.52",
    "Irregular gland shape",
    "1 mL = 1 cc",
  ])
    await expect(info).toContainText(text);
  await expect(
    page.getByRole("textbox", { name: /PSA \(ng\/mL\).*Optional/ }),
  ).toBeVisible();
  await expect(page.locator('a[href*="PIRADS-Revisions.pdf"]')).toBeVisible();
  await expect(page.locator('a[href*="uroweb.org"]')).toBeVisible();
});

test("opens the PI-RADS sector map in a separate page", async ({ page }) => {
  const [map] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: /PI-RADS Sector Map/ }).click(),
  ]);
  await expect(map).toHaveURL(/pirads_map/);
  await map.close();
});

for (const { input, expected } of testCases) {
  test("measured values " + JSON.stringify(input), async ({ page }) => {
    const result = await calculate(page, input);
    await expect(page.getByText(/Normal prostate volume/i)).toHaveCount(0);
    if (expected.error) {
      await expect(result).toContainText(expected.error);
      await expect(result).not.toContainText("Prostate Volume (mL)");
      return;
    }
    await expect(result).toContainText(
      "Prostate Volume (mL): " + expected.volume,
    );
    await expect(result).toContainText(
      "PSA Density (ng/mL/cc): " + (expected.density ?? "PSA not entered"),
    );
    await expect(result).toContainText("unrounded volume");
    await expect(result).not.toContainText(
      /normal|enlarged|benign|elevated|NaN|Infinity/i,
    );
  });
}

test("empty form returns no estimate or report actions", async ({ page }) => {
  const result = await calculate(page, {});
  await expect(result).toContainText("Enter positive values");
  await expect(page.getByText(/Normal prostate volume/i)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);
});

test("malformed optional PSA holds the result until cleared or replaced", async ({
  page,
}) => {
  const result = await calculate(page, valid);
  await expect(result).toContainText("PSA Density (ng/mL/cc): 0.000");

  const psa = page.locator("#psa");
  await psa.fill("2e");
  await expect(psa).toHaveValue("2e");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(result).toContainText("nonnegative serum PSA");
  await expect(result).not.toContainText("Prostate Volume (mL)");
  await expect(
    page.getByRole("button", { name: /Copy results|Print Results/ }),
  ).toHaveCount(0);

  await psa.fill("");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(result).toContainText("PSA Density (ng/mL/cc): PSA not entered");
  await expect(page.getByRole("button", { name: /Copy results/ })).toHaveCount(1);

  await psa.fill("0");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(result).toContainText("PSA Density (ng/mL/cc): 0.000");
});

test("raw comma and unfinished dimensions are rejected without stale results", async ({
  page,
}) => {
  const result = await calculate(page, valid);
  await expect(result).toContainText("Prostate Volume (mL): 31.2");

  for (const [field, raw] of [
    ["length", "1,7"],
    ["height", "2e"],
    ["width", "3."],
  ]) {
    const input = page.locator(`#${field}`);
    await input.fill("");
    await input.pressSequentially(raw);
    await expect(input).toHaveValue(raw);
    await expect(result).toHaveCount(0);

    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(result).toContainText("positive values");
    await expect(result).not.toContainText("Prostate Volume (mL)");
    await expect(
      page.getByRole("button", { name: /Copy results|Print Results/ }),
    ).toHaveCount(0);

    await input.fill(String(valid[field]));
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(result).toContainText("Prostate Volume (mL): 31.2");
  }
});

test("PSA density equality and neighboring values use decimal-safe display", async ({
  page,
}) => {
  const result = await calculate(page, { ...valid, psa: "0.0312" });
  await expect(result).toContainText("PSA Density (ng/mL/cc): 0.001");

  await calculate(page, { ...valid, psa: "0.031199" });
  await expect(result).toContainText("PSA Density (ng/mL/cc): <0.001");
  await calculate(page, { ...valid, psa: "0.031201" });
  await expect(result).toContainText("PSA Density (ng/mL/cc): 0.001");
});

test("volume display stays stable when axes are permuted", async ({ page }) => {
  const result = await calculate(page, {
    length: "4.1",
    height: "2.5",
    width: "5",
  });
  await expect(result).toContainText("Prostate Volume (mL): 26.7");

  await calculate(page, {
    length: "5",
    height: "2.5",
    width: "4.1",
  });
  await expect(result).toContainText("Prostate Volume (mL): 26.7");
});

for (const field of Object.keys(valid)) {
  test(
    "withholds a report after an invalid edit to " + field,
    async ({ page }) => {
      const result = await calculate(page, valid);
      await expect(result).toContainText("31.2");
      for (const value of field === "psa" ? [-1] : [-1, 0, ""]) {
        await calculate(page, { [field]: value });
        await expect(result).toContainText(
          field === "psa" ? "nonnegative serum PSA" : "positive values",
        );
        await expect(result).not.toContainText("31.2");
        await expect(
          page.getByRole("button", { name: /Copy results|Print Results/ }),
        ).toHaveCount(0);
      }
      await calculate(page, { [field]: valid[field] });
      await expect(result).toContainText("31.2");
    },
  );
}

test("switching calculators clears the previous examination", async ({
  page,
}) => {
  await calculate(page, valid);
  await page
    .getByRole("button", { name: "Adrenal CT Washout", exact: true })
    .first()
    .click();
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "Adrenal CT Washout",
  );
  await page
    .getByRole("button", { name: "Prostate Volume & PSA Density", exact: true })
    .first()
    .click();
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "Prostate Volume",
  );
  await expect(page.locator("#length")).toHaveValue("");
  await expect(results(page)).toBeHidden();
});

for (const width of [375, 768, 1280]) {
  test(
    "accessible dimensions and reset at " + width + "px",
    async ({ page }) => {
      await page.setViewportSize({ width, height: 820 });
      await page.getByRole("textbox", { name: /Length.*cm/ }).focus();
      for (const [role, name] of [
        ["textbox", /Height.*cm/],
        ["textbox", /Width.*cm/],
        ["textbox", /PSA.*ng\/mL/],
      ]) {
        await page.keyboard.press("Tab");
        await expect(page.getByRole(role, { name })).toBeFocused();
      }
      await expect(page.locator("#psa")).toHaveAttribute("inputmode", "decimal");
      const result = await calculate(page, valid);
      await expect(result).toContainText("31.2");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.getByRole("button", { name: "Reset", exact: true }).click();
      await expect(result).toBeHidden();
      await expect(page.locator("#length")).toHaveValue("");
    },
  );
}

test("rejects multiline paste and drop for every measurement field", async ({
  page,
}) => {
  await calculate(page, valid);
  await checkMeasurementTransfers(
    page,
    ["length", "height", "width", "psa"],
    "Prostate Volume (mL): 31.2",
  );
});
