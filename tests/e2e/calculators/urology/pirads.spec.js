import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

/**
 * E2E Tests for PI-RADS v2.1 Calculator
 * Prostate Imaging Reporting and Data System
 *
 * PI-RADS v2.1 scoring principles:
 * - Peripheral Zone (PZ): DWI is the dominant sequence
 * - Transition Zone (TZ): T2W is the dominant sequence
 * - DCE can upgrade PZ lesions from PI-RADS 3 to 4
 * - TZ upgrades apply to T2W 2 with DWI 4–5 and T2W 3 with DWI 5
 *
 * Categories:
 * - PI-RADS 1: Very low (clinically significant cancer highly unlikely)
 * - PI-RADS 2: Low (clinically significant cancer unlikely)
 * - PI-RADS 3: Intermediate (equivocal)
 * - PI-RADS 4: High (clinically significant cancer likely)
 * - PI-RADS 5: Very High (clinically significant cancer highly likely)
 */

test.describe("PI-RADS v2.1 Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "PI-RADS v2.1");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId("calculator-title").first()).toContainText(
        "PI-RADS v2.1",
      );
      await expect(
        page.locator("text=Prostate MRI risk stratification"),
      ).toBeVisible();
    });

    test("should have all required input fields", async ({ page }) => {
      await expect(
        page.locator('label:has-text("Anatomic Zone")'),
      ).toBeVisible();
      await expect(page.locator('label[for="lesion_size"]')).toContainText(
        "T2W (cm)",
      );
      await expect(page.locator('label[for="dwi_size"]')).toContainText(
        "DWI/ADC (cm)",
      );
      await expect(page.locator('label:has-text("T2-Weighted")')).toBeVisible();
      await expect(
        page.locator('label:has-text("DWI/ADC Score")'),
      ).toBeVisible();
      await expect(
        page.locator('label:has-text("Dynamic Contrast Enhanced")'),
      ).toBeVisible();
    });

    test("should display info section with PI-RADS explanation", async ({
      page,
    }) => {
      await expect(
        page.getByText("Peripheral Zone (PZ)").first(),
      ).toBeVisible();
      await expect(
        page.getByText("DWI is the dominant sequence").first(),
      ).toBeVisible();
    });
  });

  test.describe("Peripheral Zone (PZ) Scoring - DWI Dominant", () => {
    test("should calculate PI-RADS 1 for normal PZ findings", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("1 - Normal (no abnormality")')
        .click(); // DWI
      await page
        .locator('label:has-text("1 - Normal (uniform hyperintense")')
        .click(); // T2W
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 1").first()).toBeVisible();
      await expect(page.getByText("Very Low").first()).toBeVisible();
    });

    test("should calculate PI-RADS 2 for low-risk PZ findings", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped hypointensity")')
        .click(); // DWI
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped or indistinct")')
        .click(); // T2W
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 2").first()).toBeVisible();
      await expect(
        page.getByText("Dominant Sequence: DWI").first(),
      ).toBeVisible();
    });

    test("should calculate PI-RADS 3 for equivocal PZ findings", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page.locator('label:has-text("3 - Focal low ADC")').click(); // DWI = 3
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click(); // T2W = 3
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 3").first()).toBeVisible();
      await expect(page.getByText("Equivocal").first()).toBeVisible();
    });

    test("should upgrade PZ from PI-RADS 3 to 4 with positive DCE", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page.locator('label:has-text("3 - Focal low ADC")').click(); // DWI = 3
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click(); // T2W = 3
      await page.locator('label:has-text("Positive - Focal early")').click(); // DCE positive - upgrades 3 to 4

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("4 - High").first()).toBeVisible();
      await expect(
        page.getByText("upgraded to PI-RADS 4 due to positive DCE").first(),
      ).toBeVisible();
    });

    test("should calculate PI-RADS 4 for high-risk PZ findings", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("4 - Focal, markedly hypointense")')
        .click(); // DWI = 4
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click(); // T2W = 3
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("4 - High").first()).toBeVisible();
      await expect(
        page.getByText("Clinically significant cancer likely").first(),
      ).toBeVisible();
    });

    test("should calculate PI-RADS 5 for very high-risk PZ findings", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      // Select T2W first (unique label)
      await page
        .locator('label:has-text("4 - Circumscribed, homogeneous")')
        .click(); // T2W = 4
      // Select DWI 5 using nth(1) - second instance is in DWI section
      await page
        .locator('label:has-text("5 - Same as 4 but ≥1.5 cm")')
        .nth(1)
        .click(); // DWI = 5
      await page.locator('label:has-text("Positive - Focal early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("5 - Very High").first()).toBeVisible();
      await expect(page.getByText("highly likely").first()).toBeVisible();
    });
  });

  test.describe("Transition Zone (TZ) Scoring - T2W Dominant", () => {
    test("should use T2W as dominant sequence for TZ", async ({ page }) => {
      await page.getByText("Transition Zone (TZ)", { exact: true }).click();
      await page.locator('label:has-text("3 - Focal low ADC")').click(); // DWI = 3
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click(); // T2W = 3
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.getByText("Dominant Sequence: T2W").first(),
      ).toBeVisible();
    });

    test("should calculate PI-RADS 2 for TZ with low T2W score", async ({
      page,
    }) => {
      await page.getByText("Transition Zone (TZ)", { exact: true }).click();
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped hypointensity")')
        .click(); // DWI = 2
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped or indistinct")')
        .click(); // T2W = 2
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 2").first()).toBeVisible();
    });

    test("should upgrade TZ T2W 3 with DWI 5", async ({ page }) => {
      await page.getByText("Transition Zone (TZ)", { exact: true }).click();
      // Select T2W 3 first (unique label)
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click(); // T2W = 3
      // Select DWI 5 using nth(1) - second instance is in DWI section
      await page
        .locator('label:has-text("5 - Same as 4 but ≥1.5 cm")')
        .nth(1)
        .click(); // DWI = 5
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      // DWI 5 upgrades T2W 3 in TZ to PI-RADS 4
      await expect(page.getByText("4 - High").first()).toBeVisible();
      await expect(
        page.getByText("upgraded to PI-RADS 4 due to DWI").first(),
      ).toBeVisible();
    });
  });

  for (const [t2w, dwi, expected] of [
    [1, 4, 1],
    [1, 5, 1],
    [2, 4, 3],
    [2, 5, 3],
    [3, 4, 3],
  ]) {
    test(`TZ T2W ${t2w} and DWI ${dwi} give category ${expected}`, async ({
      page,
    }) => {
      for (const id of [
        "zone-tz",
        `t2w_score-${t2w}`,
        `dwi_score-${dwi}`,
        "dce-positive",
      ]) {
        await page.locator(`label[for="${id}"]`).click();
      }
      await page
        .getByRole("button", { name: "Calculate", exact: true })
        .click();
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText(`PI-RADS Category: ${expected}`);
      await expect(result).not.toContainText("Consider biopsy.");
      await expect(result).not.toContainText("%");
    });
  }

  test("reconcile sequence-specific dimensions before a DWI-driven TZ upgrade", async ({
    page,
  }) => {
    for (const id of [
      "zone-tz",
      "t2w_score-3",
      "dwi_score-5",
      "epe-no",
      "svi-no",
    ]) {
      await page.locator('label[for="' + id + '"]').click();
    }
    const run = page.getByRole("button", { name: "Calculate", exact: true });
    const result = page.getByRole("status", { name: "Calculator results" });
    await page.locator("#lesion_size").fill("1.1");
    await run.click();
    await expect(result).toContainText("DWI 5 below 1.5 cm");
    await expect(result).not.toContainText("PI-RADS Category");
    await expect(
      page.getByRole("button", { name: "Copy results", exact: true }),
    ).toHaveCount(0);
    await page.locator("#dwi_size").fill("1.5");
    await run.click();
    await expect(result).toContainText("PI-RADS Category: 4");
    await expect(result).toContainText("DWI/ADC Size: 1.5 cm");
    await page.locator('label[for="dwi_score-4"]').click();
    await run.click();
    await expect(result).toContainText("DWI 4 requires");
    await page.locator("#dwi_size").fill("1.49");
    await run.click();
    await expect(result).toContainText("PI-RADS Category: 3");
  });

  test("a typical extruded PZ or CZ nodule is excluded explicitly, not inferred from DCE", async ({
    page,
  }) => {
    const run = page.getByRole("button", { name: "Calculate", exact: true });
    const result = page.getByRole("status", { name: "Calculator results" });
    for (const id of [
      "zone-pz",
      "t2w_score-2",
      "dwi_score-4",
      "dce-negative",
    ]) {
      await page.locator('label[for="' + id + '"]').click();
    }
    await run.click();
    await expect(result).toContainText("PI-RADS Category: 4");
    await page.locator('label[for="zone-extruded_bph"]').click();
    await run.click();
    await expect(result).toContainText("PI-RADS 2");
    await expect(result).toContainText("low ADC");
    await expect(result).not.toContainText("Biopsy Context");
    await expect(
      page.getByRole("button", { name: "Copy results", exact: true }),
    ).toHaveCount(0);
    await page.locator('label[for="dce-positive"]').click();
    await run.click();
    await expect(result).toContainText("Reconcile");
  });

  test.describe("EPE/SVI Staging", () => {
    test("should show EPE staging options", async ({ page }) => {
      await expect(
        page.getByText("Extraprostatic Extension (EPE)"),
      ).toBeVisible();
    });

    test("should reconcile discordant EPE and dominant-component scores", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("4 - Focal, markedly hypointense")')
        .click(); // DWI = 4
      await page
        .locator('label:has-text("4 - Circumscribed, homogeneous")')
        .click(); // T2W = 4
      await page.locator('label:has-text("Positive - Focal early")').click();
      await page.locator('input[type="number"]').first().fill("1.2");

      // Select definite EPE
      await page.getByText("Definite EPE", { exact: true }).click();

      await page.click('button:has-text("Calculate")');

      const card = page.getByRole("status", { name: "Calculator results" });
      await expect(card).toContainText("Definite invasion reported");
      await expect(card).not.toContainText("PI-RADS Category");
      await page.locator('label[for="dwi_score-5"]').click();
      await page
        .getByRole("button", { name: "Calculate", exact: true })
        .click();
      await expect(card).toContainText("T2W 4 requires");
      await page.locator('label[for="t2w_score-5"]').click();
      await page
        .getByRole("button", { name: "Calculate", exact: true })
        .click();
      await expect(card).toContainText("PI-RADS Category: 5");
    });
  });

  test.describe("Lesion Size Assessment", () => {
    test("should flag discordance between size and the dominant score", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("4 - Focal, markedly hypointense")')
        .click();
      await page
        .locator('label:has-text("4 - Circumscribed, homogeneous")')
        .click();
      await page.locator('label:has-text("Positive - Focal early")').click();
      await page.locator('input[type="number"]').first().fill("1.8");

      await page.click('button:has-text("Calculate")');

      await expect(
        page.getByRole("status", { name: "Calculator results" }),
      ).toContainText("less than 1.5 cm");
    });
  });

  test.describe("DCE Assessment", () => {
    test("should not upgrade PI-RADS 4 with positive DCE", async ({ page }) => {
      // DCE only upgrades PI-RADS 3, not 4 or 5
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("4 - Focal, markedly hypointense")')
        .click(); // DWI = 4
      await page
        .locator('label:has-text("4 - Circumscribed, homogeneous")')
        .click(); // T2W = 4
      await page.locator('label:has-text("Positive - Focal early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 4").first()).toBeVisible();
    });

    test("should handle DCE not performed", async ({ page }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page.locator('label:has-text("3 - Focal low ADC")').click();
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click();
      await page.locator('label:has-text("Not performed")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("PI-RADS Category: 3").first()).toBeVisible();
    });
  });

  test.describe("Input Validation", () => {
    test("should show error when zone not selected", async ({ page }) => {
      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("Please select").first()).toBeVisible();
    });

    test("should show error when DWI score not selected", async ({ page }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("Please select").first()).toBeVisible();
    });
  });

  test.describe("Clinical Recommendations", () => {
    test("should recommend against biopsy for PI-RADS 1-2", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped hypointensity")')
        .click();
      await page
        .locator('label:has-text("2 - Linear/wedge-shaped or indistinct")')
        .click();
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.getByText("Biopsy generally not recommended").first(),
      ).toBeVisible();
    });

    test("should indicate individualized decision for PI-RADS 3", async ({
      page,
    }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page.locator('label:has-text("3 - Focal low ADC")').click();
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click();
      await page.locator('label:has-text("Negative - No early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(page.getByText("clinical factors").first()).toBeVisible();
    });

    test("should contextualize biopsy for PI-RADS 4-5", async ({ page }) => {
      await page.locator('label[for="zone-pz"]').click();
      await page
        .locator('label:has-text("4 - Focal, markedly hypointense")')
        .click();
      await page
        .locator('label:has-text("3 - Heterogeneous or non-circumscribed")')
        .click();
      await page.locator('label:has-text("Positive - Focal early")').click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.getByRole("status", { name: "Calculator results" }),
      ).toContainText("Consider biopsy.");
    });
  });

  test.describe("References", () => {
    test("should display PI-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.getByText("Turkbey").first()).toBeVisible();
    });

    test("should have correct number of reference links", async ({ page }) => {
      // Expand collapsed references to show all 6
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const refLinks = page.locator(
        'a[href^="https://doi.org"], a[href^="https://www.acr.org"]',
      );
      await expect(refLinks).toHaveCount(6);
    });

    test("should have valid DOI links for primary sources", async ({
      page,
    }) => {
      // PI-RADS v2.1 Update (Turkbey et al. 2019) - within first 3 references
      const pirads21 = page.locator(
        'a[href="https://doi.org/10.1016/j.eururo.2019.02.033"]',
      );
      await expect(pirads21).toBeVisible();
      await expect(pirads21).toContainText("Eur Urol. 2019");

      // PI-RADS v2 (Weinreb et al. 2016) - within first 3 references
      const pirads2 = page.locator(
        'a[href="https://doi.org/10.1016/j.eururo.2015.08.052"]',
      );
      await expect(pirads2).toBeVisible();
      await expect(pirads2).toContainText("Eur Urol. 2016");

      // PRECISION Trial (Kasivisvanathan et al. 2018) is the 4th reference -
      // expand collapsed references first
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const precision = page.locator(
        'a[href="https://doi.org/10.1056/NEJMoa1801993"]',
      );
      await expect(precision).toBeVisible();
      await expect(precision).toContainText("N Engl J Med. 2018");
    });

    test("should have link to ACR PI-RADS official resources", async ({
      page,
    }) => {
      // Expand collapsed references to show all 6
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/PI-RADS"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("American College of Radiology");
    });
  });
});
