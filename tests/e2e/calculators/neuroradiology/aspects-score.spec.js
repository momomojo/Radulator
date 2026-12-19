import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
  verifyMobileResponsive,
} from "../../../helpers/calculator-test-helper.js";

const regions = [
  "caudate",
  "lentiform",
  "internal_capsule",
  "insular",
  "m1",
  "m2",
  "m3",
  "m4",
  "m5",
  "m6",
];

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "ASPECTS Score");
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "ASPECTS Score",
  );
});

async function calculate(page) {
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return page.getByRole("status", { name: "Calculator results" });
}

async function verifyLimits(result) {
  await expect(result).toContainText("urgent stroke team assessment");
  await expect(result).toContainText(
    "cannot determine thrombectomy eligibility",
  );
  await expect(result).toContainText("vascular imaging");
  await expect(result).toContainText(
    "Internal capsule convention: Posterior limb only",
  );
  await expect(result).not.toContainText(
    /eligible|eligibility criteria met|candidate|prognosis|normal CT|infarct core|proximal M1|collateral|lenticulostriate|predominantly subcortical|Time Window Assessment/i,
  );
}

test("explains scoring, MCA territory and the reviewed 10-region template", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  for (const text of [
    "noncontrast CT",
    "10 regions",
    "GANGLIONIC LEVEL",
    "SUPRAGANGLIONIC LEVEL",
    "• M3 - Posterior MCA cortex",
    "subtract 1 point for each region",
    "M1–M6 here are cortical regions",
  ]) {
    await expect(info).toContainText(text);
  }
  await expect(info).not.toContainText(/Posterior temporal lobe|behind M2/);
  await expect(page.locator("#m1")).toHaveCount(0);
  await expect(page.getByText(/Changing sides clears/)).toBeVisible();
  await page.locator("#laterality-left").check();
  for (const id of regions)
    await expect(page.locator(`label[for="${id}"]`)).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Left hemisphere reviewed" }),
  ).toBeVisible();
  await expect(page.locator("#reviewed_side-right")).toHaveCount(0);
  await page.locator("#laterality-right").check();
  await expect(page.locator("#reviewed_side-left")).toHaveCount(0);
  await expect(
    page.getByRole("radio", { name: "Right hemisphere reviewed" }),
  ).toBeVisible();
  await expect(
    page.getByText("Unchecked regions count as unaffected.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText(/Some readers in Pexman et al. assessed both limbs/),
  ).toBeVisible();
  const refs = page.locator("section.references-section");
  const more = refs.getByRole("button", { name: /more reference/ });
  if (await more.isVisible()) await more.click();
  for (const text of [
    "Barber PA, Demchuk",
    "Pexman JH",
    "2026 AHA/ASA",
    "Chalela JA",
  ]) {
    await expect(
      refs.getByRole("link").filter({ hasText: text }).first(),
    ).toBeVisible();
  }
  await verifyThemeConsistency(page);
});

test("no score or treatment guidance before a complete one-sided review", async ({
  page,
}) => {
  const result = await calculate(page);
  await expect(result).toContainText("Complete the 10-region review");
  await expect(result).not.toContainText("/ 10");
  await page.locator("#laterality-left").check();
  await page.locator("#m1").check();
  await calculate(page);
  await expect(result).not.toContainText("/ 10");
  await page.locator("#reviewed_side-incomplete").check();
  await calculate(page);
  await expect(result).not.toContainText("/ 10");
  await page.locator("#reviewed_side-left").check();
  await calculate(page);
  await expect(result).toContainText("9 / 10");
  await page.locator("#m2").check();
  await expect(result).toBeHidden();
  await expect(page.locator("#reviewed_side-left")).not.toBeChecked();
  await calculate(page);
  await expect(result).not.toContainText("/ 10");
  await page.locator("#reviewed_side-left").check();
  await calculate(page);
  await expect(result).toContainText("8 / 10");
});

for (const [from, to] of [
  ["left", "right"],
  ["right", "left"],
]) {
  for (const incomplete of [false, true]) {
    test(`changing from ${from} to ${to} clears the exam${incomplete ? " via incomplete review" : ""}`, async ({
      page,
      context,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.locator("#laterality-" + from).check();
      for (const id of regions) await page.locator("#" + id).check();
      await page.locator("#time_from_onset").fill("1");
      await page.locator("#reviewed_side-" + from).check();
      const result = await calculate(page);
      await expect(result).toContainText("ASPECTS Score: 0 / 10");
      if (incomplete) await page.locator("#reviewed_side-incomplete").check();
      await page.locator("#laterality-" + to).check();
      await expect(result).toBeHidden();
      for (const id of regions)
        await expect(page.locator("#" + id)).not.toBeChecked();
      await expect(page.locator("#time_from_onset")).toHaveValue("");
      await expect(page.locator("#reviewed_side-" + from)).toHaveCount(0);
      await expect(page.locator("#reviewed_side-" + to)).not.toBeChecked();
      await expect(page.locator("#reviewed_side-incomplete")).not.toBeChecked();
      await calculate(page);
      await expect(result).toContainText("Complete the 10-region review");
      await expect(result).not.toContainText("/ 10");
      await expect(
        page.getByRole("button", { name: "Copy results", exact: true }),
      ).toHaveCount(0);
      await page.locator("#reviewed_side-" + to).check();
      await calculate(page);
      await expect(result).toContainText("ASPECTS Score: 10 / 10");
      const side = to === "right" ? "Right" : "Left";
      await expect(result).toContainText("Hemisphere reviewed: " + side);
      await page
        .getByRole("button", { name: "Copy results", exact: true })
        .first()
        .click();
      await expect(
        page
          .getByRole("button", { name: "Results copied", exact: true })
          .first(),
      ).toBeVisible();
      const report = await page.evaluate(() => navigator.clipboard.readText());
      expect(report).toContain("Hemisphere reviewed: " + side);
      expect(report).toContain("10 / 10");
      expect(report).not.toMatch(/Time from onset|Regions Affected: C \(/);
    });
  }
}

test("reset clears the previous hemisphere, findings, time and report", async ({
  page,
}) => {
  await page.locator("#laterality-left").check();
  await page.locator("#m1").check();
  await page.locator("#time_from_onset").fill("1");
  await page.locator("#reviewed_side-left").check();
  const result = await calculate(page);
  await expect(result).toContainText("9 / 10");
  const reset = page.getByRole("button", { name: "Reset", exact: true });
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(result).toBeHidden();
  await expect(page.locator("#laterality-left")).not.toBeChecked();
  await page.locator("#laterality-right").check();
  await expect(page.locator("#m1")).not.toBeChecked();
  await expect(page.locator("#time_from_onset")).toHaveValue("");
  await page.locator("#reviewed_side-right").check();
  await calculate(page);
  await expect(result).toContainText("10 / 10");
  await expect(result).toContainText("Hemisphere reviewed: Right");
  await expect(result).not.toContainText("Time from onset");
});

for (let count = 0; count <= 10; count++) {
  test(`${count} marked regions score ${10 - count} without inferring treatment`, async ({
    page,
  }) => {
    await page.locator("#laterality-right").check();
    for (const id of regions.slice(0, count))
      await page.locator("#" + id).check();
    await page.locator("#reviewed_side-right").check();
    const result = await calculate(page);
    await expect(result).toContainText(`${10 - count} / 10`);
    await expect(result).toContainText("Hemisphere reviewed: Right");
    if (count === 0)
      await expect(result).toContainText("does not exclude stroke");
    if (count === 4)
      await expect(result).toContainText(
        "Subcortical (C, L, IC): 3/3 | Ganglionic cortical (I, M1-M3): 1/4 | Supraganglionic (M4-M6): 0/3",
      );
    if (count === 10)
      await expect(result).toContainText("M1, M2, M3, M4, M5, M6");
    await verifyLimits(result);
  });
}

for (const hours of ["0", "1", "2.5", "6", "16", "24", "50"]) {
  test(`M1 cortical finding at ${hours} h gives 9 points without a treatment window`, async ({
    page,
  }) => {
    await page.locator("#laterality-left").check();
    await page.locator("#m1").check();
    await page.locator("#reviewed_side-left").check();
    await page.locator("#time_from_onset").fill(hours);
    const result = await calculate(page);
    await expect(result).toContainText("9 / 10");
    await expect(result).toContainText("Hemisphere reviewed: Left");
    await expect(result).toContainText("Regions Affected: M1");
    await expect(result).toContainText(`Time from onset: ${hours} h`);
    await verifyLimits(result);
  });
}

test("invalid time clears the prior result and cannot authorize treatment", async ({
  page,
}) => {
  await page.locator("#laterality-left").check();
  await page.locator("#reviewed_side-left").check();
  const result = await calculate(page);
  await expect(result).not.toContainText("Time from onset");
  await page.locator("#time_from_onset").fill("-1");
  await expect(result).toBeHidden();
  await calculate(page);
  await expect(result).toContainText("nonnegative time");
  await expect(result).not.toContainText("/ 10");
});

test("mobile assessment is usable", async ({ page }) => {
  await verifyMobileResponsive(page);
  await page.setViewportSize({ width: 375, height: 810 });
  await page.locator("#laterality-left").check();
  await page.locator("#insular").check();
  await page.locator("#lentiform").check();
  await page.locator("#reviewed_side-left").check();
  const result = await calculate(page);
  await expect(result).toContainText("8 / 10");
  await verifyLimits(result);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});
