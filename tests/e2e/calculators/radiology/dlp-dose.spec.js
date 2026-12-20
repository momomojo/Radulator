import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });
const defaultExam = {
  dlp: "500",
  body_region: "chest",
  age_group: "adult",
  ct_phantom: "32",
};
async function calculate(page, inputs) {
  for (const [field, value] of Object.entries(inputs)) {
    if (field === "dlp") await page.locator("#dlp").fill(value);
    else await page.locator("#" + field).selectOption(value);
  }
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return results(page);
}
test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "DLP to Effective Dose");
});

test("specifies units, phantom basis, missing exams and the exact source table", async ({
  page,
}) => {
  await expect(
    page.getByRole("textbox", { name: /Dose Length Product.*mGy·cm/ }),
  ).toBeVisible();
  const info = page.getByTestId("calculator-info");
  for (const text of [
    "DLP (mGy·cm) × k",
    "historical",
    "16 cm",
    "32 cm",
    "spine or extremity",
  ])
    await expect(info).toContainText(text);
  await expect(
    page.locator(
      'a[href="https://www.aapm.org/pubs/reports/RPT_96.pdf#page=19"]',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /ICRP Publication 147/ }),
  ).toBeVisible();
});

// Table 3, ordered from newborn to adult, per 1,000 mGy·cm.
const ages = ["newborn", "child_1", "child_5", "child_10", "adult"];
for (const [body_region, adultBasis, doses] of [
  ["head_neck", "16", [13, 8.5, 5.7, 4.2, 3.1]],
  ["head", "16", [11, 6.7, 4, 3.2, 2.1]],
  ["neck", "16", [17, 12, 11, 7.9, 5.9]],
  ["chest", "32", [39, 26, 18, 13, 14]],
  ["abdomen_pelvis", "32", [49, 30, 20, 15, 15]],
  ["trunk", "32", [44, 28, 19, 14, 15]],
]) {
  for (const [index, age_group] of ages.entries()) {
    test(
      body_region + " at " + age_group + " with the matching phantom",
      async ({ page }) => {
        const ct_phantom = age_group === "adult" ? adultBasis : "16";
        const result = await calculate(page, {
          dlp: "1000",
          body_region,
          age_group,
          ct_phantom,
        });
        await expect(result).toContainText(
          "Effective Dose: " + doses[index].toPrecision(2) + " mSv",
        );
        await expect(result).toContainText(
          "CTDI Phantom: " + ct_phantom + " cm",
        );
        await expect(result).toContainText(
          "does not determine an individual's cancer probability",
        );
        await expect(result).not.toContainText(
          /Dose Alert|Typical DLP Range|risk.*%|negligible|X-rays equivalent|background radiation/i,
        );
      },
    );
  }
}

for (const [name, edits, error] of [
  ["empty input", { dlp: "" }, "valid DLP"],
  ["zero input", { dlp: "0" }, "valid DLP"],
  ["negative input", { dlp: "-1" }, "valid DLP"],
  ["unlisted region", { body_region: "other" }, "listed anatomical region"],
  ["unlisted age", { age_group: "other" }, "listed reference age"],
  ["unknown phantom", { ct_phantom: "unknown" }, "32 cm CTDI phantom"],
  ["adult body with 16 cm", { ct_phantom: "16" }, "32 cm CTDI phantom"],
  ["adult head with 32 cm", { body_region: "head" }, "16 cm CTDI phantom"],
  ["child with 32 cm", { age_group: "child_1" }, "16 cm CTDI phantom"],
]) {
  test("invalidates report actions for " + name, async ({ page }) => {
    const result = await calculate(page, defaultExam);
    await expect(result).toContainText("7.0 mSv");
    await calculate(page, edits);
    await expect(result).toContainText(error);
    await expect(result).not.toContainText(/7\.0 mSv|K-Factor Used/);
    await expect(
      page.getByRole("button", {
        name: /Copy results|Copy Report Snippet|Print Results/,
      }),
    ).toHaveCount(0);
    await calculate(page, defaultExam);
    await expect(result).toContainText("7.0 mSv");
  });
}

for (const field of ["body_region", "age_group", "ct_phantom"]) {
  test("requires explicit " + field, async ({ page }) => {
    const inputs = { ...defaultExam };
    delete inputs[field];
    const result = await calculate(page, inputs);
    await expect(result).toContainText(/Select a listed|Estimate withheld/);
    await expect(result).not.toContainText("Effective Dose:");
  });
}

test("keyboard entry, small positive values, successive exams and mobile reset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 820 });
  await page.locator("#dlp").focus();
  for (const field of ["body_region", "age_group", "ct_phantom"]) {
    await page.keyboard.press("Tab");
    await expect(page.locator("#" + field)).toBeFocused();
  }
  for (const [dlp, dose] of [
    ["0.1", "0.0014"],
    ["123.45", "1.7"],
    ["466", "6.5"],
    ["5000", "70"],
  ]) {
    const result = await calculate(page, { ...defaultExam, dlp });
    await expect(result).toContainText(dose + " mSv");
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(results(page)).toBeHidden();
  await expect(page.locator("#ct_phantom")).toHaveValue("");
});

test("decimal drafts remain visible, reject comma input, clear stale output and recover", async ({
  page,
}) => {
  const input = page.locator("#dlp");
  const result = results(page);
  await calculate(page, defaultExam);
  await expect(result).toContainText("7.0 mSv");

  await input.fill("");
  await input.pressSequentially("1,7");
  await expect(input).toHaveValue("1,7");
  await expect(
    page.getByRole("button", { name: "Calculate", exact: true }),
  ).toBeDisabled();
  await expect(page.locator("#dlp-dose-calculate-requirements")).toContainText(
    "Use a period for decimals",
  );
  await expect(result).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: /Copy results|Copy Report Snippet|Print Results/ }),
  ).toHaveCount(0);

  await input.fill("1.");
  await expect(
    page.getByRole("button", { name: "Calculate", exact: true }),
  ).toBeDisabled();
  await input.fill("1.7");
  await calculate(page, { body_region: "chest", age_group: "adult", ct_phantom: "32" });
  await expect(result).toContainText("0.024 mSv");
});

test("blocks multiline DLP transfers and recovers", async ({ page }) => {
  await calculate(page, defaultExam);
  await checkMeasurementTransfers(page, ["dlp"], "Effective Dose: 7.0 mSv");
});
