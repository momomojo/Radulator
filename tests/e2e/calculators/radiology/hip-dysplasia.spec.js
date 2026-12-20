import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
} from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "Hip Dysplasia");
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "Hip Dysplasia",
  );
});

async function calculate(page) {
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return page.getByRole("status", { name: "Calculator results" });
}

test("loads the measurement diagram on the home and direct calculator routes", async ({
  page,
}) => {
  const diagram = page.getByAltText("Hip Dysplasia reference diagram");
  const width = () => diagram.evaluate((img) => img.naturalWidth);
  await expect.poll(width).toBeGreaterThan(0);
  await page.goto("/calculators/hip-dysplasia/#/hip-dysplasia");
  await expect.poll(width).toBeGreaterThan(0);
});

test("teaches the full-width convention with the original diagram and identifies the reference methods", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  await expect(info).toContainText("100 × a / (a + b)");
  await expect(info).toContainText("medial edge of the head");
  await expect(info).toContainText("ossified femoral head");
  await expect(info).toContainText("Gothic arch");
  await expect(info).toContainText("midpoint");
  await expect(info).not.toContainText(
    /to center of femoral head|10°|Subluxation|Dislocation/,
  );
  await expect(
    info.getByRole("button", { name: /AI reference table/ }),
  ).toBeVisible();
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  await expect(
    page.getByLabel("Age at imaging in months", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: /sourcil/ })).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /Bony acetabular/ }),
  ).toBeVisible();
  await verifyThemeConsistency(page);
});

for (const [a, b, want] of [
  ["0", "10", "0.0%"],
  ["1", "9", "10.0%"],
  ["5", "95", "5.0%"],
  ["11", "39", "22.0%"],
  ["33", "67", "33.0%"],
  ["6", "4", "60.0%"],
  ["9", "1", "90.0%"],
  ["12", "0", "100.0%"],
  ["2.5", "7.5", "25.0%"],
]) {
  test(`right a=${a} and b=${b} gives ${want} without diagnosis`, async ({
    page,
  }) => {
    await page.locator("#mi_right_a").fill(a);
    await page.locator("#mi_right_b").fill(b);
    const result = await calculate(page);
    await expect(result).toContainText(`Migration Index (Right): ${want}`);
    await expect(result).not.toContainText(
      /\(Left\)|Normal|Subluxation|Dislocation|Borderline|At risk|NaN|Infinity/i,
    );
    await expect(result).toContainText("do not diagnose DDH");
    await expect(result.locator(":scope > div").first()).not.toHaveClass(
      /--result-success-bg/,
    );
  });
}

test("decimal punctuation stays visible and invalid input withdraws stale results", async ({
  page,
}) => {
  const rightA = page.locator("#mi_right_a");
  const rightB = page.locator("#mi_right_b");
  await rightA.fill("1.7");
  await rightB.fill("8.3");
  const result = await calculate(page);
  await expect(result).toContainText("Migration Index (Right): 17.0%");

  await rightA.fill("1,7");
  await expect(rightA).toHaveValue("1,7");
  await expect(result).toBeHidden();
  await calculate(page);
  await expect(result).toContainText("Right widths must be nonnegative");
  await expect(result).not.toContainText("17.0%");

  await rightA.fill("1.");
  await expect(rightA).toHaveValue("1.");
  await calculate(page);
  await expect(result).toContainText("Right widths must be nonnegative");
  await expect(result).not.toContainText("17.0%");
});

test("blocks multiline transfers for every single measurement and recovers", async ({
  page,
}) => {
  await page.locator("#mi_right_a").fill("1");
  await page.locator("#mi_right_b").fill("9");
  await page.locator("#mi_left_a").fill("2");
  await page.locator("#mi_left_b").fill("8");
  await page.locator("#age_months").fill("6");
  await page.locator("#gender-female").check();
  await page.locator("#landmark-sourcil").check();
  await page.locator("#ac_right").fill("24.1");
  await page.locator("#ac_left").fill("25");
  await page.locator("#ccd_right").fill("130");
  await page.locator("#ccd_left").fill("132");
  await calculate(page);
  await checkMeasurementTransfers(
    page,
    [
      "mi_right_a",
      "mi_right_b",
      "mi_left_a",
      "mi_left_b",
      "age_months",
      "ac_right",
      "ac_left",
      "ccd_right",
      "ccd_left",
    ],
    "Migration Index (Right): 10.0%",
  );
});

for (const [a, b, message] of [
  ["0", "0", "greater than zero"],
  ["-3", "12", "nonnegative"],
  ["12", "-3", "nonnegative"],
  ["", "3", "both a and b"],
  ["0", "", "both a and b"],
]) {
  test(`invalid left pair ${a} and ${b} withholds all scores until corrected`, async ({
    page,
  }) => {
    await page.locator("#mi_right_a").fill("6");
    await page.locator("#mi_right_b").fill("12");
    await page.locator("#mi_left_a").fill(a);
    await page.locator("#mi_left_b").fill(b);
    const result = await calculate(page);
    await expect(result).toContainText(message);
    await expect(result).not.toContainText(/%|NaN|Infinity|Normal/);
    await expect(
      page.getByRole("button", { name: "Copy results", exact: true }),
    ).toHaveCount(0);
    await page.locator("#mi_left_a").fill("2");
    await page.locator("#mi_left_b").fill("6");
    await calculate(page);
    await expect(result).toContainText("Migration Index (Left): 25.0%");
    await expect(result).toContainText("Migration Index (Right): 33.3%");
  });
}

// Garcia et al. Table 3, Novais columns for lateral sourcil measurements.
test("age-specific values use the matching side and sex and disappear on a landmark change", async ({
  page,
}) => {
  await page.locator("#age_months").fill("6");
  await page.locator("#gender-female").check();
  await page.locator("#ac_right").fill("24.1");
  await page.locator("#ccd_left").fill("130");
  const result = await calculate(page);
  await expect(result).not.toContainText("Right AI reference");
  await page.locator("#landmark-sourcil").check();
  await calculate(page);
  await expect(result).toContainText("Right acetabular index: 24.1°");
  await expect(result).toContainText("Left neck-shaft angle: 130°");
  await expect(result).toContainText("Right AI reference: 24.60 ± 4.2°");
  await expect(result).toContainText("Left AI reference: 25.67 ± 3.9°");
  await page.locator("#gender-male").check();
  await expect(result).toBeHidden();
  await page.locator("#age_months").fill("48");
  await calculate(page);
  await expect(result).toContainText("Right AI reference: 16.92 ± 2.7°");
  await expect(result).toContainText("Left AI reference: 16.27 ± 3.4°");
  await page.locator("#landmark-bony").check();
  await expect(result).toBeHidden();
  await calculate(page);
  await expect(result).toContainText("Tönnis columns");
  await expect(result).not.toContainText("±");
  await page.locator("#landmark-unknown").check();
  await calculate(page);
  await expect(result).toContainText("landmark is uncertain");
  await expect(result).not.toContainText("±");
});

test("no reference extrapolation or default age", async ({ page }) => {
  const result = await calculate(page);
  await expect(result).toContainText("Enter paired");
  await page.locator("#landmark-sourcil").check();
  await page.locator("#gender-male").check();
  for (const age of ["0", "1.79", "167.65", "180"]) {
    await page.locator("#age_months").fill(age);
    await calculate(page);
    await expect(result).toContainText("Outside the Novais study ages");
    await expect(result).not.toContainText("±");
  }
  await page.locator("#age_months").fill("-1");
  await calculate(page);
  await expect(result).toContainText("nonnegative age");
});

test("references include the source table, reproduction and measurement methods", async ({
  page,
}) => {
  const refs = page.locator("section.references-section");
  const more = refs.getByRole("button", { name: /more reference/ });
  if (await more.isVisible()) await more.click();
  for (const name of [
    "Reimers J",
    "AACPDM",
    "Novais EN",
    "Garcia S",
    "Maddock",
    "Health Ireland",
  ]) {
    await expect(
      refs.getByRole("link").filter({ hasText: name }),
    ).toHaveAttribute("target", "_blank");
  }
  await expect(refs.getByRole("link", { name: /Garcia S/ })).toHaveAttribute(
    "href",
    "https://link.springer.com/article/10.1007/s12178-022-09761-8/tables/3",
  );
});

for (const width of [375, 768]) {
  test(`bilateral controls are labeled and usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    const first = page.getByLabel("Right a — uncovered width", {
      exact: false,
    });
    await first.focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#mi_right_b")).toBeFocused();
    await first.fill("1");
    await page.locator("#mi_right_b").fill("3");
    await page.locator("#mi_left_a").fill("0");
    await page.locator("#mi_left_b").fill("10");
    const result = await calculate(page);
    await expect(result).toContainText("Migration Index (Right): 25.0%");
    await expect(result).toContainText("Migration Index (Left): 0.0%");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(result).toBeHidden();
    await expect(first).toHaveValue("");
  });
}
