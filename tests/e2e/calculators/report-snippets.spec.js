import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  fillInput,
  selectOption,
} from "../../helpers/calculator-test-helper.js";

test.use({
  permissions: ["clipboard-read", "clipboard-write"],
});

async function calculateAdultChestDlp(page, dlp = "400") {
  await navigateToCalculator(page, "DLP to Effective Dose");
  await fillInput(page, "Dose Length Product (DLP)", dlp);
  await selectOption(page, "Anatomical Region", "chest");
  await selectOption(page, "Patient Age Group", "adult");
  await selectOption(page, "Scanner CTDI Phantom", "32");
  await page.getByRole("button", { name: "Calculate" }).click();
  await page
    .getByRole("status", { name: "Calculator results" })
    .waitFor({ state: "visible" });
}

test.describe("Report snippets", () => {
  test("shows the DLP report snippet action only after eligible results", async ({
    page,
  }) => {
    await navigateToCalculator(page, "DLP to Effective Dose");

    await expect(
      page.getByRole("button", { name: "Copy Report Snippet" }),
    ).not.toBeVisible();

    await fillInput(page, "Dose Length Product (DLP)", "400");
    await selectOption(page, "Anatomical Region", "chest");
    await selectOption(page, "Patient Age Group", "adult");
    await selectOption(page, "Scanner CTDI Phantom", "32");
    await page.getByRole("button", { name: "Calculate" }).click();
    await page
      .getByRole("status", { name: "Calculator results" })
      .waitFor({ state: "visible" });

    await expect(
      page.getByRole("button", { name: "Copy Report Snippet" }),
    ).toBeVisible();
  });

  test("does not expose report snippets for calculators without a spec", async ({
    page,
  }) => {
    await navigateToCalculator(page, "Prostate Volume & PSA Density");

    await fillInput(page, "Length (craniocaudal, cm):", 5);
    await fillInput(page, "Height (anteroposterior, cm):", 4);
    await fillInput(page, "Width (transverse, cm):", 4.5);
    await fillInput(page, "PSA (ng/mL):", 6);
    await page.getByRole("button", { name: "Calculate" }).click();

    await expect(
      page.getByRole("button", { name: "Copy Report Snippet" }),
    ).not.toBeVisible();
  });

  test("copies only whitelisted DLP values to the report snippet", async ({
    page,
  }) => {
    await calculateAdultChestDlp(page);

    await page.getByRole("button", { name: "Copy Report Snippet" }).click();

    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );

    expect(clipboardText).toContain(
      "DLP to effective dose estimate (Radulator; educational decision support)",
    );
    expect(clipboardText).toContain("DLP: 400 mGy·cm");
    expect(clipboardText).toContain("Region: Chest");
    expect(clipboardText).toContain("CTDI phantom: 32 cm");
    expect(clipboardText).toContain("Age group: Adult");
    expect(clipboardText).toContain("Estimated effective dose: 5.6 mSv");
    expect(clipboardText).toContain("K-factor used: 0.014 mSv/(mGy·cm)");
    expect(clipboardText).toContain(
      "Source basis: AAPM Report 96 (2008), Table 3, reference estimate.",
    );
    expect(clipboardText).toContain(
      "Verify values, clinical context, and institutional reporting standards before use.",
    );

    expect(clipboardText).not.toContain("Dose Context");
    expect(clipboardText).not.toContain(
      "Estimated Additional Lifetime Cancer Risk",
    );
    expect(clipboardText).not.toContain("Typical DLP Range");
    expect(clipboardText).not.toContain("Dose Alert");
    expect(clipboardText).not.toContain("Pediatric");
    expect(clipboardText).not.toContain("chest X-rays equivalent");
    expect(clipboardText.toLowerCase()).not.toContain("protocol optimization");
    expect(clipboardText.toLowerCase()).not.toContain("negligible");
    expect(clipboardText.toLowerCase()).not.toContain("significantly above");
    expect(clipboardText.toLowerCase()).not.toContain("recommend");
  });

  test("preserves provider workflow around DLP copy actions", async ({
    page,
  }) => {
    await calculateAdultChestDlp(page);

    await page.getByRole("button", { name: "Copy Results" }).click();
    const fullResultsText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(fullResultsText).toContain("DLP to Effective Dose");
    expect(fullResultsText).toContain("Effective Dose: 5.6 mSv");
    expect(fullResultsText).toContain("Dose Context");
    expect(fullResultsText).not.toContain(
      "Estimated Additional Lifetime Cancer Risk",
    );
    expect(fullResultsText).toContain("does not determine an individual's cancer probability");

    await page.getByRole("button", { name: "Copy Report Snippet" }).click();
    const snippetText = await page.evaluate(() => navigator.clipboard.readText());
    expect(snippetText).toContain("DLP: 400 mGy·cm");
    expect(snippetText).toContain("Estimated effective dose: 5.6 mSv");
    expect(snippetText).not.toContain("Dose Context");
    expect(snippetText).not.toContain(
      "Estimated Additional Lifetime Cancer Risk",
    );

    await expect(
      page.getByRole("heading", { name: "References" }),
    ).toBeVisible();
    const icrpLink = page.getByRole("link", {
      name: /ICRP Publication 147/,
    });
    await expect(icrpLink).toBeVisible();
    await expect(icrpLink).toHaveAttribute(
      "href",
      "https://www.icrp.org/publication.asp?id=ICRP+Publication+147",
    );
    await expect(icrpLink).toHaveAttribute("target", "_blank");

    await expect(
      page.getByRole("button", { name: "Copy Report Snippet" }),
    ).toBeVisible({ timeout: 4000 });
    await page.setViewportSize({ width: 375, height: 667 });
    const snippetButton = page.getByRole("button", {
      name: "Copy Report Snippet",
    });
    await expect(snippetButton).toBeVisible();
    await snippetButton.focus();
    await expect(snippetButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: "Report snippet copied" }),
    ).toBeVisible();
  });

  test("copies the pediatric head reference phantom without unsupported pediatric advice", async ({
    page,
  }) => {
    await navigateToCalculator(page, "DLP to Effective Dose");

    await fillInput(page, "Dose Length Product (DLP)", "500");
    await selectOption(page, "Anatomical Region", "head");
    await selectOption(page, "Patient Age Group", "child_10");
    await selectOption(page, "Scanner CTDI Phantom", "16");
    await page.getByRole("button", { name: "Calculate" }).click();

    const results = page.getByRole("status", { name: "Calculator results" });
    await expect(results).toContainText("CTDI Phantom: 16 cm");
    await expect(results).not.toContainText("Dose Alert");

    await page.getByRole("button", { name: "Copy Report Snippet" }).click();

    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );

    expect(clipboardText).toContain("DLP: 500 mGy·cm");
    expect(clipboardText).toContain("Region: Head");
    expect(clipboardText).toContain("CTDI phantom: 16 cm");
    expect(clipboardText).toContain("Age group: 10-year-old");
    expect(clipboardText).toContain("Estimated effective dose: 1.6 mSv");
    expect(clipboardText).toContain("K-factor used: 0.0032 mSv/(mGy·cm)");
    expect(clipboardText).not.toContain("Pediatric Note");
    expect(clipboardText).not.toContain("Pediatric Consideration");
    expect(clipboardText).not.toContain("Image Gently");
  });
});
