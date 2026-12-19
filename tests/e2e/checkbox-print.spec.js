import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

const printState = (page, id) =>
  page.locator(
    `[data-testid="checkbox-print-state"][data-checkbox-id="${id}"]`,
  );

const checkboxLabel = (page, id) => page.locator(`label[for="${id}"]`);

const switchControl = (page, id) =>
  page.locator(`button[role="switch"][id="${id}"]`);

test("prints explicit shared checkbox states without stale hidden switches", async ({
  page,
  browserName,
}) => {
  await navigateToCalculator(page, "AAST Trauma Grading");

  // No organ is selected yet, so organ-specific switches must not exist in
  // either screen or print markup.
  await expect(checkboxLabel(page, "multiple_injuries")).toHaveCount(0);
  await expect(printState(page, "multiple_injuries")).toHaveCount(0);

  await checkboxLabel(page, "organ-liver").click();
  await expect(checkboxLabel(page, "liver_major_vein")).toBeVisible();
  await expect(checkboxLabel(page, "multiple_injuries")).toBeVisible();
  await expect(printState(page, "liver_major_vein")).toBeHidden();
  await expect(printState(page, "multiple_injuries")).toBeHidden();

  // Create a mixed state: one selected switch and one unchecked switch.
  await checkboxLabel(page, "liver_major_vein").click();
  await expect(switchControl(page, "liver_major_vein")).toHaveAttribute(
    "aria-checked",
    "true",
  );

  await page.emulateMedia({ media: "print" });
  await expect(switchControl(page, "liver_major_vein")).toBeHidden();
  await expect(switchControl(page, "multiple_injuries")).toBeHidden();
  await expect(printState(page, "liver_major_vein")).toHaveText("Selected");
  await expect(printState(page, "multiple_injuries")).toHaveText(
    "Not selected",
  );

  // A state transition must update print text, including the unchecked state
  // after a previously selected switch is turned off again.
  await page.emulateMedia({ media: "screen" });
  await checkboxLabel(page, "multiple_injuries").click();
  await expect(switchControl(page, "multiple_injuries")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.emulateMedia({ media: "print" });
  await expect(printState(page, "multiple_injuries")).toHaveText("Selected");

  await page.emulateMedia({ media: "screen" });
  await checkboxLabel(page, "multiple_injuries").click();
  await expect(switchControl(page, "multiple_injuries")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.emulateMedia({ media: "print" });
  await expect(printState(page, "multiple_injuries")).toHaveText(
    "Not selected",
  );

  // Switching to the 2018 kidney path hides the multiple-injury switch. Its
  // print annotation must disappear with it, while the visible bilateral
  // switch still receives an explicit unchecked status.
  await page.emulateMedia({ media: "screen" });
  await checkboxLabel(page, "organ-kidney").click();
  await checkboxLabel(page, "kidney_ois_version-2018").click();
  await expect(checkboxLabel(page, "multiple_injuries")).toHaveCount(0);
  await expect(printState(page, "multiple_injuries")).toHaveCount(0);
  await expect(checkboxLabel(page, "kidney_2018_bilateral")).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expect(printState(page, "multiple_injuries")).toHaveCount(0);
  await expect(printState(page, "kidney_2018_bilateral")).toHaveText(
    "Not selected",
  );

  if (browserName === "chromium") {
    const pdf = await page.pdf({ printBackground: true });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  }
});
