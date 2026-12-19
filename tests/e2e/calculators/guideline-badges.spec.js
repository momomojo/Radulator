/**
 * Guideline Version Badges - E2E Tests
 *
 * Tests that calculators with guidelineVersion display a badge below the title,
 * and that calculators without it do not.
 */

import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../helpers/calculator-test-helper.js";

test.describe("Guideline Version Badges", () => {
  const badgeSelector = '[data-testid="guideline-badge"]';

  test.describe("Calculators with badges", () => {
    const badgeTests = [
      { name: "AAST Trauma Grading", expected: "AAST OIS 2018/2025" },
      { name: "ACR TI-RADS", expected: "ACR TI-RADS 2017" },
      { name: "PI-RADS v2.1", expected: "PI-RADS v2.1 (2019)" },
      { name: "LI-RADS v2018", expected: "LI-RADS v2018" },
      { name: "Lung-RADS v2022", expected: "Lung-RADS v2022" },
      {
        name: "BI-RADS Assessment Calculator (Legacy 2013)",
        expected:
          "Legacy ACR BI-RADS 5th Ed. (2013) with public 2025 assessment-summary constraints",
      },
      { name: "CAD-RADS 2.0", expected: "CAD-RADS 2.0 (2022)" },
      { name: "ACR NI-RADS", expected: "ACR NI-RADS 2018 / MRI v2025" },
      {
        name: "ACR O-RADS",
        expected: "ACR O-RADS US v2022 for simple cysts and selected non-simple lesions",
      },
      { name: "Fleischner 2017", expected: "Fleischner 2017" },
      { name: "Wells Criteria for PE", expected: "Wells Criteria (2000)" },
      { name: "Wells Criteria for DVT", expected: "Modified Wells DVT / NICE NG158" },
      { name: "Child-Pugh Score", expected: "Child-Pugh (Pugh 1973)" },
      {
        name: "MELD-Na Score",
        expected: "MELD 3.0 (OPTN Policy 9.1.D)",
      },
      { name: "BCLC Staging", expected: "BCLC 2022" },
      { name: "Mehran CIN Risk Score", expected: "Mehran Score (2004)" },
      {
        name: "Bosniak Classification (Renal Cysts)",
        expected: "Bosniak v2019",
      },
      {
        name: "IV Contrast Dosing",
        expected:
          "ACR Manual on Contrast Media 2026 (renal safety and warming context)",
      },
    ];

    for (const { name, expected } of badgeTests) {
      test(`should display "${expected}" badge for ${name}`, async ({
        page,
      }) => {
        await navigateToCalculator(page, name);
        const badge = page.locator(badgeSelector);
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText(expected);
      });
    }
  });

  test.describe("Calculators without badges", () => {
    const noBadgeCalcs = [
      "Adrenal CT Washout",
      "Adrenal MRI Chemical Shift",
      "Prostate Volume",
    ];

    for (const name of noBadgeCalcs) {
      test(`should not display badge for ${name}`, async ({ page }) => {
        await navigateToCalculator(page, name);
        await expect(page.locator(badgeSelector)).not.toBeVisible();
      });
    }
  });

  test.describe("Badge styling", () => {
    test("should render badge with correct styling", async ({ page }) => {
      await navigateToCalculator(page, "AAST Trauma Grading");
      const badge = page.locator(badgeSelector);
      await expect(badge).toBeVisible();
      // Badge should be below the description
      const desc = page.locator('[data-testid="calculator-description"]');
      await expect(desc).toBeVisible();
      const descBox = await desc.boundingBox();
      const badgeBox = await badge.boundingBox();
      expect(badgeBox.y).toBeGreaterThan(descBox.y);
    });
  });

  test.describe("Version history disclosure", () => {
    test("should keep Bosniak version history collapsed until requested", async ({
      page,
    }) => {
      await navigateToCalculator(page, "Bosniak Classification (Renal Cysts)");

      const toggle = page.getByRole("button", {
        name: /Why v2019\? .*version history/i,
      });
      const panel = page.getByTestId("version-history-panel");

      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toHaveAttribute("aria-controls", /version-history-/);
      await expect(panel).toBeHidden();

      await toggle.press("Enter");

      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("Bosniak v2019 (2019)");
      await expect(panel).toContainText(
        "active calculator version; the retired 2005 logic is retained only as historical context",
      );
      await expect(panel).toContainText(
        "retired 2005 logic is retained only as historical context",
      );
      await expect(panel).toContainText("wall and septal thickness");
      await expect(panel).toContainText("intrarenal location");

      const silvermanCitation = panel.getByRole("link", {
        name: /Silverman SG et al\. Radiology 2019/,
      });
      await expect(silvermanCitation).toHaveAttribute(
        "href",
        "https://doi.org/10.1148/radiol.2019182646",
      );

      await toggle.press("Space");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden();
    });
  });
});
