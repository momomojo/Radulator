/**
 * NI-RADS Calculator - E2E Tests
 *
 * Tests the ACR Neck Imaging Reporting and Data System calculator for
 * post-treatment head and neck cancer surveillance.
 *
 * Test Coverage:
 * - NI-RADS 0: Incomplete (prior imaging unavailable but will be obtained)
 * - NI-RADS 1: No evidence of recurrence
 * - NI-RADS 2a: Low suspicion (superficial/mucosal - direct visualization)
 * - NI-RADS 2b: Low suspicion (deep - short-term follow-up)
 * - NI-RADS 3: High suspicion (biopsy recommended)
 * - NI-RADS 4: Known/definite recurrence
 * - Primary site and neck node separate categories
 * - PET/CT concordance rules
 * - Site-specific output without pooled patient risk estimates
 * - Reference verification, clipboard, and print behavior
 */

import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
} from "../../../helpers/calculator-test-helper.js";

const CALCULATOR_NAME = "ACR NI-RADS";
const LEGACY_RATES_HEADING =
  "Legacy NI-RADS recurrence rates by category (Krieger et al., AJNR 2017; positive disease across 618 primary-site and neck targets):";
const LEGACY_RATES_SCOPE =
  "These rates come from a 2017 study that predates MRI v2025, so they are not MRI v2025 estimates.";

async function expectNoPooledStatistics(resultSection) {
  await expect(resultSection).not.toContainText("Overall Assessment");
  await expect(resultSection).not.toContainText("Estimated Recurrence Risk");
  await expect(resultSection).not.toContainText(/~\d+%|100%/);
}

async function expandReferences(page) {
  const expandButton = page.locator(
    '.references-section button:has-text("more reference")',
  );
  if ((await expandButton.count()) > 0 && (await expandButton.isVisible())) {
    await expandButton.click();
  }
}

/**
 * Helper to select a radio option by its exact label text within the calculator form
 * @param {import('@playwright/test').Page} page
 * @param {string} labelText - The exact label text of the radio option
 */
async function selectRadioOption(page, labelText) {
  // Target the radio's own label in the main content area. On mobile a section
  // summary can repeat the selected value (e.g. "2018 CT/PET-CT"), so prefer the
  // <label> element and fall back to any exact text match inside main.
  const label = page.locator("main label").getByText(labelText, { exact: true });
  if ((await label.count()) === 1) {
    await label.click();
    return;
  }
  await page.locator("main").getByText(labelText, { exact: true }).click();
}

/**
 * Start again from a clean form. NI-RADS does not enable the shared Reset
 * button (its definition leaves showReset off), so reload the calculator page.
 * @param {import('@playwright/test').Page} page
 */
async function resetCalculator(page) {
  await page.reload();
  await expect(page.getByTestId("calculator-title").first()).toContainText("ACR NI-RADS");
}

test.describe("ACR NI-RADS Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, CALCULATOR_NAME);

    // Verify calculator loaded
    await expect(page.getByTestId('calculator-title').first()).toContainText("ACR NI-RADS");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("ACR NI-RADS");
      await expect(page.getByTestId("calculator-description")).toContainText(
        "Neck Imaging Reporting and Data System",
      );
    });

    test("should display info section with NI-RADS explanation", async ({
      page,
    }) => {
      // Check within the info section specifically
      const infoSection = page.getByTestId("calculator-info");
      await expect(
        infoSection.getByText("PRIMARY TUMOR SITE").first(),
      ).toBeVisible();
      await expect(infoSection.getByText("CERVICAL LYMPH NODES")).toBeVisible();
      // Legacy recurrence percentages carry their source (Krieger 2017) and are never read as MRI v2025 risks.
      await expect(infoSection).toContainText(LEGACY_RATES_HEADING);
      await expect(infoSection).toContainText(LEGACY_RATES_SCOPE);
      await expect(infoSection.getByText("NI-RADS 0")).toBeVisible();
      await expect(infoSection.getByText("NI-RADS 1")).toBeVisible();
    });

    test("should have imaging modality selection", async ({ page }) => {
      const legacyModality = page.getByRole("radiogroup", { name: "Imaging Modality" });
      await expect(legacyModality).toBeVisible();
      await expect(legacyModality.getByRole("radio", { name: "Contrast-Enhanced CT" })).toBeVisible();
      await expect(legacyModality.getByRole("radio", { name: "PET/CT" })).toBeVisible();
      // The 2018 CT/PET-CT system has no MRI option; MRI surveillance uses the 2025 MRI path.
      await expect(legacyModality.getByRole("radio", { name: "MRI", exact: true })).toHaveCount(0);
    });

    test("should have prior imaging availability selection", async ({
      page,
    }) => {
      await expect(
        page
          .locator("main")
          .getByText("Prior Imaging Available for Comparison"),
      ).toBeVisible();
      await expect(
        page.locator("main").getByText("Yes - prior available"),
      ).toBeVisible();
      await expect(
        page.locator("main").getByText("No - will be obtained"),
      ).toBeVisible();
      await expect(
        page.locator("main").getByText("No - cannot be obtained"),
      ).toBeVisible();
    });

    test("should have primary site and neck node assessment sections", async ({
      page,
    }) => {
      await expect(
        page.locator("main").getByText("PRIMARY SITE ASSESSMENT"),
      ).toBeVisible();
      await expect(
        page.locator("main").getByText("NECK LYMPH NODE ASSESSMENT"),
      ).toBeVisible();
    });
  });

  test.describe("NI-RADS 0 - Incomplete", () => {
    test("should calculate NI-RADS 0 when prior imaging pending", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "No - will be obtained");
      await selectRadioOption(page, "New post-treatment baseline");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("0 - Incomplete").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText("Obtain prior imaging for comparison"),
      ).toBeVisible();
      await expect(resultSection.getByText("reassign category")).toBeVisible();
    });
  });

  test.describe("NI-RADS 1 - No Evidence of Recurrence", () => {
    test("should calculate NI-RADS 1 for expected post-treatment changes at primary site", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: expected post-treatment changes
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck: no abnormal lymph nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("1 - No Evidence of Recurrence").first(),
      ).toBeVisible();
      await expect(
        resultSection
          .getByText("Routine surveillance")
          .first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should calculate NI-RADS 1 for residual stable nodal tissue", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(
        page,
        "Residual nodal tissue - hypoenhancing, stable",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      await expect(
        resultSection.getByText("1 - No Evidence of Recurrence").first(),
      ).toBeVisible();
    });
  });

  test.describe("NI-RADS 2a - Low Suspicion (Superficial)", () => {
    test("should calculate NI-RADS 2a for focal mucosal abnormality", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: focal mucosal abnormality
      await selectRadioOption(
        page,
        "Focal mucosal abnormality (non-masslike enhancement)",
      );

      // Neck: no abnormal nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("2a - Low Suspicion (Superficial)"),
      ).toBeVisible();
      await expect(
        resultSection.getByText(
          "Direct visual inspection (laryngoscopy/endoscopy)",
        ),
      ).toBeVisible();
    });
  });

  test.describe("NI-RADS 2b - Low Suspicion (Deep)", () => {
    test("should calculate NI-RADS 2b for deep soft tissue changes", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: deep soft tissue
      await selectRadioOption(
        page,
        "Ill-defined deep soft tissue with mild differential enhancement",
      );

      // Neck: no abnormal nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("2b - Low Suspicion (Deep)"),
      ).toBeVisible();
      await expect(
        resultSection
          .getByText("Short-interval follow-up imaging (3 months) or PET after CT alone")
          .first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should calculate NI-RADS 2 for new/enlarging neck node without necrosis", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: expected changes
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck: new/enlarging without necrosis
      await selectRadioOption(
        page,
        "New or enlarging node without definitive abnormal morphology",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      // The neck category remains separate from the primary-site category.
      await expect(
        resultSection.getByText("2 - Low Suspicion").first(),
      ).toBeVisible();
      await expect(
        resultSection
          .getByText("Short-interval follow-up imaging (3 months) or PET after CT alone")
          .first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should calculate NI-RADS 2 for persistent heterogeneous residual nodal tissue", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(
        page,
        "Residual nodal tissue - persistent heterogeneous enhancement",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Neck NI-RADS: 2 - Low Suspicion");
      await expect(resultSection).toContainText(
        "Short-interval follow-up imaging (3 months) or PET after CT alone",
      );
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("NI-RADS 3 - High Suspicion", () => {
    test("should calculate NI-RADS 3 for discrete mass at primary site", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: discrete mass
      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );

      // Neck: no abnormal nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("3 - High Suspicion").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText("Image-guided or clinical biopsy if clinically indicated"),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should calculate NI-RADS 3 for neck node with necrosis", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: expected changes
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck: necrosis/ENE
      await selectRadioOption(
        page,
        "New/enlarging node WITH necrosis or extranodal extension",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      await expect(
        resultSection.getByText("3 - High Suspicion").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText("Image-guided or clinical biopsy if clinically indicated"),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should retain NI-RADS 3 for an enhancing CT mass with new bone erosion", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: discrete mass
      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );

      // Bone erosion question should appear
      await selectRadioOption(page, "Yes - new bone erosion");

      // Neck: no abnormal nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("Primary Site NI-RADS"),
      ).toBeVisible();
      await expect(
        resultSection.getByText("3 - High Suspicion").first(),
      ).toBeVisible();
    });
  });

  test("changing the primary finding keeps positive erosion visible until reconciled", async ({ page }) => {
    const results = page.getByRole("status", { name: "Calculator results" });
    const calculate = page.getByRole("button", { name: "Calculate", exact: true });
    const erosion = page.locator('input[name="primary_bone"][value="yes"]');
    await selectRadioOption(page, "No — post-treatment surveillance");
    await selectRadioOption(page, "Contrast-Enhanced CT");
    await selectRadioOption(page, "Yes - prior available");
    await selectRadioOption(page, "New or enlarging discrete nodule/mass with intense enhancement");
    await erosion.check();
    await selectRadioOption(page, "No abnormal lymph nodes");
    await calculate.click();
    await expect(results).toContainText(
      "Image-guided or clinical biopsy if clinically indicated",
    );
    await expectNoPooledStatistics(results);

    await selectRadioOption(page, "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)");
    await expect(erosion).toBeVisible();
    await expect(erosion).toBeChecked();
    await calculate.click();
    await expect(results).toContainText("Reconcile the primary site");
    await expect(results).toContainText("New bone erosion is still selected");
    await expectNoPooledStatistics(results);
    await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);

    await selectRadioOption(page, "New/enlarging node WITH necrosis or extranodal extension");
    await calculate.click();
    await expect(results).toContainText("Reconcile the primary site");
    await expect(results).toContainText(
      "Image-guided or clinical biopsy if clinically indicated",
    );
    await expectNoPooledStatistics(results);

    await selectRadioOption(page, "No new bone erosion");
    await expect(erosion).toBeVisible();
    await expect(erosion).not.toBeChecked();
    await calculate.click();
    await expect(results).toContainText("Primary Site NI-RADS: 1 - No Evidence of Recurrence");
    await expect(results).toContainText("Neck NI-RADS: 3 - High Suspicion");
    await expect(results).toContainText(
      "Image-guided or clinical biopsy if clinically indicated",
    );
    await expectNoPooledStatistics(results);
  });

  test("erosion and PET/CT discordance remain explicit and require reconciliation", async ({ page }) => {
    const results = page.getByRole("status", { name: "Calculator results" });
    await selectRadioOption(page, "No — post-treatment surveillance");
    await selectRadioOption(page, "PET/CT");
    await selectRadioOption(page, "Yes - prior available");
    await selectRadioOption(page, "New or enlarging discrete nodule/mass with intense enhancement");
    await selectRadioOption(page, "Yes - new bone erosion");
    await selectRadioOption(page, "No abnormal lymph nodes");
    await selectRadioOption(page, "No abnormal nodal uptake");
    await selectRadioOption(page, "No abnormal uptake");
    await page.click('button:has-text("Calculate")');
    await expect(results).toContainText("Reconcile the primary site");
    await expect(results).toContainText(
      "Review new bone erosion with the mass and its FDG uptake",
    );
    await expectNoPooledStatistics(results);

    await selectRadioOption(page, "No new bone erosion");
    await page.click('button:has-text("Calculate")');
    await expect(results).toContainText("original tumor was FDG avid");
    await expectNoPooledStatistics(results);

    await selectRadioOption(page, "Yes — FDG avid");
    await page.click('button:has-text("Calculate")');
    await expect(results).toContainText("Primary Site NI-RADS: 2b - Low Suspicion (Deep)");
    await expect(results).not.toContainText("3 - High Suspicion");

    await selectRadioOption(page, "Intense focal uptake to discrete nodule/mass");
    await page.click('button:has-text("Calculate")');
    await expect(results).toContainText("Primary Site NI-RADS: 3 - High Suspicion");
    await expect(results).toContainText(
      "Image-guided or clinical biopsy if clinically indicated",
    );
    await expectNoPooledStatistics(results);
  });

  test.describe("NI-RADS 4 - Known Recurrence", () => {
    test("should calculate NI-RADS 4 for pathologically proven recurrence at primary site", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: definite recurrence
      // Note: there are two "Definite recurrence" options - one for primary site and one for neck
      // The primary site one comes first in the DOM
      await page
        .locator("main")
        .getByText("Definite recurrence (pathologically proven)")
        .first()
        .click();

      // Neck: no abnormal nodes
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("4 - Known Recurrence").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText(
          "Clinical management or treatment of disease, with or without biopsy",
        ).first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should calculate NI-RADS 4 for pathologically proven nodal recurrence", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: expected changes
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck: definite nodal recurrence
      await selectRadioOption(
        page,
        "Definite nodal recurrence (pathologically proven)",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      await expect(
        resultSection.getByText("4 - Known Recurrence").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText(
          "Clinical management or treatment of disease, with or without biopsy",
        ).first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("Reassessment after a finding changes", () => {
    async function calculate(page, answers) {
      for (const [name, value] of Object.entries(answers)) {
        await page.locator(`main input[name="${name}"][value="${value}"]`).check();
      }
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      return page.getByRole("status", { name: "Calculator results" });
    }

    async function expectPrimaryHeld(page, reason) {
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText(reason);
      await expect(result).not.toContainText("Primary Site NI-RADS:");
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
    }

    test("reconfirms the CT correlate before reusing mass-specific uptake", async ({ page }) => {
      const result = await calculate(page, {
        nirads_version: "ct_pet_2018",
        during_treatment: "no",
        modality: "pet_ct",
        prior_available: "yes",
        primary_ct_finding: "discrete_mass",
        primary_bone: "no",
        primary_pet_finding: "intense_focal",
        neck_ct_finding: "no_abnormal",
        neck_pet_finding: "none",
      });
      await expect(result).toContainText("Primary Site NI-RADS: 3");
      await calculate(page, { primary_ct_finding: "focal_mucosal" });
      await expectPrimaryHeld(page, "discrete nodule or mass");
      await expect(result).toContainText("Neck NI-RADS: 1");
      await calculate(page, {
        primary_ct_finding: "expected",
        primary_pet_finding: "focal_no_correlate",
      });
      await expectPrimaryHeld(page, "original tumor was FDG avid");
      await calculate(page, { legacy_original_tumor_fdg_avid: "yes" });
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await expect(page.getByRole("button", { name: "Copy results" })).toBeVisible();
    });

    test("checks avidity only at the low-uptake boundary of a discrete mass", async ({ page }) => {
      const result = await calculate(page, {
        during_treatment: "no",
        modality: "pet_ct",
        prior_available: "yes",
        primary_ct_finding: "discrete_mass",
        primary_pet_finding: "mild_deep",
        primary_bone: "no",
        neck_ct_finding: "no_abnormal",
        neck_pet_finding: "none",
      });
      await expectPrimaryHeld(page, "original tumor was FDG avid");
      for (const avidity of ["yes", "no", "unknown"]) {
        await calculate(page, { legacy_original_tumor_fdg_avid: avidity });
        if (avidity === "yes") {
          await expect(result).toContainText("Primary Site NI-RADS: 2b");
        } else {
          await expectPrimaryHeld(page, "original tumor was FDG avid");
        }
        await expect(result).toContainText("Neck NI-RADS: 1");
      }
      await calculate(page, { primary_pet_finding: "moderate_deep" });
      await expect(page.locator('input[name="legacy_original_tumor_fdg_avid"]')).toHaveCount(0);
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await calculate(page, { primary_pet_finding: "mild_deep" });
      await expectPrimaryHeld(page, "original tumor was FDG avid");
    });

    test("worsening effacement takes precedence over smooth post-radiation enhancement", async ({ page }) => {
      const result = await calculate(page, {
        nirads_version: "mri_2025",
        during_treatment: "no",
        assessment_site: "primary",
        primary_tumor_status: "known",
        primary_assessable: "yes",
        primary_prior_status: "available",
        primary_pattern_id: "p2b_progressive_perineural_non_nodular",
        post_radiation: "yes",
      });
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await expect(page.getByText(/foraminal effacement on precontrast T1, even with smooth/)).toBeVisible();
      await calculate(page, { primary_pattern_id: "p3_perineural_structural_progression" });
      await expect(result).toContainText("Primary Site NI-RADS: 3");
      await expect(result).toContainText("biopsy if clinically indicated");
      await expect(result).toContainText("multidisciplinary discussion");
      await expect(result).not.toContainText("MRI Follow-up Note");
      await calculate(page, { primary_prior_status: "unavailable_not_pending" });
      await expectPrimaryHeld(page, "requires comparison");
    });

    test("limits increasing nonnodular perineural enhancement to a post-radiation comparison", async ({ page }) => {
      const result = await calculate(page, {
        nirads_version: "mri_2025",
        during_treatment: "no",
        assessment_site: "primary",
        primary_tumor_status: "known",
        primary_assessable: "yes",
        primary_prior_status: "available",
        primary_pattern_id: "p2b_progressive_perineural_non_nodular",
      });
      await expectPrimaryHeld(page, "follows radiation therapy");
      await calculate(page, { post_radiation: "no" });
      await expectPrimaryHeld(page, "follows radiation therapy");
      await calculate(page, { post_radiation: "yes" });
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await calculate(page, { primary_pattern_id: "p2b_baseline_thin_smooth_perineural" });
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await calculate(page, { post_radiation: "no" });
      await expectPrimaryHeld(page, "radiation therapy");
      await expect(page.locator('input[name="post_radiation"][value="no"]')).toBeChecked();
      await calculate(page, { post_radiation: "yes" });
      await expect(result).toContainText("Primary Site NI-RADS: 2b");
      await calculate(page, { primary_prior_status: "unavailable_not_pending" });
      await expectPrimaryHeld(page, "This MRI pattern requires comparison");
      await calculate(page, { primary_pattern_id: "p1_expected_changes" });
      await expect(result).toContainText("Primary Site NI-RADS: 1");
      await expect(page.getByRole("button", { name: "Copy results" })).toBeVisible();
    });

    test("keeps timing evidence specific to each neck finding and each site", async ({ page }) => {
      const result = await calculate(page, {
        nirads_version: "mri_2025",
        during_treatment: "no",
        assessment_site: "neck",
        neck_assessable: "yes",
        neck_prior_status: "unavailable_not_pending",
        neck_node_temporal_status: "residual",
        neck_pattern_id: "n2_residual_heterogeneous",
        neck_node_temporal_basis: "documented",
      });
      await expect(result).toContainText("Neck NI-RADS: 2");
      await calculate(page, {
        neck_node_temporal_status: "new_or_enlarging",
        neck_pattern_id: "n3_new_enlarging_necrosis_cystic",
      });
      await expect(result).toContainText("documented temporal basis");
      await expect(result).not.toContainText("Neck NI-RADS: 3");
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await calculate(page, { neck_node_temporal_basis: "documented" });
      await expect(result).toContainText("Neck NI-RADS: 3");

      await calculate(page, {
        neck_node_temporal_status: "not_applicable",
        neck_pattern_id: "n2_pet_mri_discordance",
        original_tumor_fdg_avid: "yes",
      });
      await expect(result).toContainText("Neck NI-RADS: 2");
      await expect(page.locator('input[name="neck_node_temporal_basis"]')).toHaveCount(0);
      await calculate(page, { assessment_site: "primary", primary_tumor_status: "known" });
      await expect(page.locator('input[name="original_tumor_fdg_avid"]')).toHaveCount(0);
      await expect(page.locator('input[name="primary_assessable"]:checked')).toHaveCount(0);
      await expect(result).not.toContainText("Neck NI-RADS:");
      await calculate(page, { primary_assessable: "no", primary_technical_reason: "outside_fov" });
      await expect(result).toContainText("P-x");
      await calculate(page, { primary_tumor_status: "unknown" });
      await expect(result).toContainText("P-unknown primary");
    });

    test("withdraws MRI perineural notes when the form changes to category 0", async ({ page }) => {
      const result = await calculate(page, {
        nirads_version: "mri_2025",
        during_treatment: "no",
        assessment_site: "primary",
        primary_tumor_status: "known",
        primary_assessable: "yes",
        primary_prior_status: "available",
        primary_pattern_id: "p2b_baseline_thin_smooth_perineural",
        post_radiation: "yes",
      });
      await expect(result).toContainText("MRI Follow-up Note");
      await calculate(page, {
        primary_prior_status: "known_pending",
        primary_timepoint: "new_baseline",
      });
      await expect(result).toContainText("Primary Site NI-RADS: 0 - Incomplete");
      await expect(result).not.toContainText("MRI Follow-up Note");
      await expect(result).not.toContainText("Short-interval MRI or PET");
      await expectNoPooledStatistics(result);
    });
  });

  test.describe("PET/CT Concordance Rules", () => {
    test("should show PET-specific options when PET/CT selected", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");

      await expect(
        page.locator("main").getByText("Primary Site FDG Uptake (PET)"),
      ).toBeVisible();
      await expect(
        page.locator("main").getByText("No abnormal uptake"),
      ).toBeVisible();
      // Use more specific text to avoid ambiguity
      await expect(
        page
          .locator("main")
          .getByText("Intense focal uptake to discrete nodule/mass"),
      ).toBeVisible();
    });

    test("holds discordance for a discrete mass without uptake until original FDG avidity is reconciled", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");

      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );
      await selectRadioOption(page, "No new bone erosion");
      await selectRadioOption(page, "No abnormal uptake");

      // Neck
      await selectRadioOption(page, "No abnormal lymph nodes");
      await selectRadioOption(page, "No abnormal nodal uptake");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("Reconcile the primary site").first(),
      ).toBeVisible();
      await expect(
        resultSection.getByText("original tumor was FDG avid"),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);

      await selectRadioOption(page, "Yes — FDG avid");
      await page.click('button:has-text("Calculate")');
      await expect(
        resultSection.getByText("Primary Site NI-RADS: 2b - Low Suspicion (Deep)"),
      ).toBeVisible();
      await expect(resultSection).toContainText("PET findings incorporated using concordance rules");
      await expectNoPooledStatistics(resultSection);
    });

    test("requires bone assessment before a PET-driven mass downgrade", async ({ page }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );
      await selectRadioOption(page, "No abnormal uptake");
      await selectRadioOption(page, "No abnormal lymph nodes");
      await selectRadioOption(page, "No abnormal nodal uptake");
      await selectRadioOption(page, "Yes — FDG avid");
      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("bone-erosion assessment");
      await expect(resultSection).not.toContainText("Primary Site NI-RADS:");
      await expect(resultSection).toContainText("Neck NI-RADS: 1");

      await selectRadioOption(page, "No new bone erosion");
      await page.click('button:has-text("Calculate")');
      await expect(resultSection).toContainText("Primary Site NI-RADS: 2b - Low Suspicion (Deep)");
      await expectNoPooledStatistics(resultSection);
    });

    test("holds missing PET descriptor per site while preserving an independent neck action", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );
      await selectRadioOption(page, "New/enlarging node WITH necrosis or extranodal extension");
      await selectRadioOption(page, "Intense focal uptake in a residual, new or enlarging node");

      // Leave primary FDG unanswered. The neck's category and biopsy action
      // remain independently visible while the primary site is held.
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      const resultSection = page.getByRole("status", { name: "Calculator results" });
      await expect(resultSection).toContainText("primary-site FDG uptake is unanswered");
      await expect(resultSection).toContainText("Neck NI-RADS: 3 - High Suspicion");
      await expect(resultSection).toContainText(
        "Image-guided or clinical biopsy if clinically indicated",
      );
      await expect(resultSection).not.toContainText("Primary Site NI-RADS:");
      await expectNoPooledStatistics(resultSection);
      await expect(page.getByRole("button", { name: "Copy results" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Print Results" })).toHaveCount(0);
    });

    test("keeps a discrete mass with clearly moderate PET uptake at site-specific NI-RADS 2b", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: discrete mass (would be 3 on CT alone)
      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );

      await selectRadioOption(page, "Clearly moderate uptake at deep tissue or a mass");

      // Bone erosion question may appear - select no
      const boneQuestion = page
        .locator("main")
        .getByText("No new bone erosion");
      if (await boneQuestion.isVisible()) {
        await boneQuestion.click();
      }

      // Neck
      await selectRadioOption(page, "No abnormal lymph nodes");
      await selectRadioOption(page, "No abnormal nodal uptake");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("2b - Low Suspicion (Deep)"),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });

    test("should upgrade neck node to NI-RADS 3 with intense focal uptake", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "PET/CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "No abnormal uptake");

      // Neck: new/enlarging node (would be 2 on CT alone)
      await selectRadioOption(
        page,
        "New or enlarging node without definitive abnormal morphology",
      );

      // PET: intense uptake -> upgrade to 3
      await selectRadioOption(
        page,
        "Intense focal uptake in a residual, new or enlarging node",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      await expect(
        resultSection.getByText("3 - High Suspicion").first(),
      ).toBeVisible();
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("Combined Primary Site and Neck Assessment", () => {
    test("should report different categories for primary and neck", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: expected changes (NI-RADS 1)
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck: necrosis (NI-RADS 3)
      await selectRadioOption(
        page,
        "New/enlarging node WITH necrosis or extranodal extension",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      // Should have different categories
      await expect(
        resultSection.getByText("Primary Site NI-RADS"),
      ).toBeVisible();
      await expect(resultSection.getByText("Neck NI-RADS")).toBeVisible();
      await expect(
        resultSection.getByText("Primary site and neck categories differ"),
      ).toBeVisible();

      // A higher site grade does not create a pooled patient-level category.
      await expectNoPooledStatistics(resultSection);
    });

    test("should preserve separate site categories without a pooled maximum", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Primary site: NI-RADS 2a
      await selectRadioOption(
        page,
        "Focal mucosal abnormality (non-masslike enhancement)",
      );

      // Neck: NI-RADS 4
      await selectRadioOption(
        page,
        "Definite nodal recurrence (pathologically proven)",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText(
        "Primary Site NI-RADS: 2a - Low Suspicion (Superficial)",
      );
      await expect(resultSection).toContainText("Neck NI-RADS: 4 - Known Recurrence");
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("Prior Imaging Unavailable", () => {
    test("should note when prior unavailable but categories still assigned", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "No - cannot be obtained");

      // Primary site
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      // Neck
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText(
          "Categories assigned without prior comparison (prior unavailable)",
        ),
      ).toBeVisible();
    });

    test("holds interval-dependent CT findings without a comparison or documented temporal basis", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "No - cannot be obtained");
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "Residual nodal tissue - hypoenhancing, stable");
      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Reconcile the neck nodes");
      await expect(resultSection).toContainText("documented temporal basis");
      await expect(resultSection).toContainText("Primary Site NI-RADS: 1");
      await expect(resultSection).not.toContainText("Neck NI-RADS:");
      await expectNoPooledStatistics(resultSection);

      await selectRadioOption(page, "Yes — documented temporal basis is available");
      await page.click('button:has-text("Calculate")');
      await expect(resultSection).toContainText("Neck NI-RADS: 1 - No Evidence of Recurrence");
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("Input Validation", () => {
    test("should ask for CT or PET/CT and show no 2018 result when modality not selected", async ({
      page,
    }) => {
      // Skip the modality; everything else would otherwise give NI-RADS 1 (~4%).
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("Please select the imaging modality (Contrast-Enhanced CT or PET/CT)."),
      ).toBeVisible();
      await expect(resultSection.getByText("1 - No Evidence of Recurrence")).toHaveCount(0);
      await expect(resultSection.getByText("~4%")).toHaveCount(0);
    });

    test("should show error when primary site findings not selected", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Skip primary site, only select neck
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("Please select primary site findings"),
      ).toBeVisible();
    });

    test("should show error when neck findings not selected", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Select primary site, skip neck
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(
        resultSection.getByText("Please select neck lymph node findings"),
      ).toBeVisible();
    });
  });

  test.describe("Site-specific output and recurrence-rate limits", () => {
    test("should report separate NI-RADS 1 site categories without a pooled risk", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Primary Site NI-RADS: 1 - No Evidence of Recurrence");
      await expect(resultSection).toContainText("Neck NI-RADS: 1 - No Evidence of Recurrence");
      await expectNoPooledStatistics(resultSection);
    });

    test("should report NI-RADS 2b without converting the site rate into patient risk", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      await selectRadioOption(
        page,
        "Ill-defined deep soft tissue with mild differential enhancement",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Primary Site NI-RADS: 2b - Low Suspicion (Deep)");
      await expectNoPooledStatistics(resultSection);
    });

    test("should report NI-RADS 3 management without a pooled risk estimate", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      await selectRadioOption(
        page,
        "New or enlarging discrete nodule/mass with intense enhancement",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Primary Site NI-RADS: 3 - High Suspicion");
      await expect(resultSection).toContainText(
        "Image-guided or clinical biopsy if clinically indicated",
      );
      await expectNoPooledStatistics(resultSection);
    });

    test("should report NI-RADS 4 clinical management without a 100% risk claim", async ({
      page,
    }) => {
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");

      // Use first match for primary site definite recurrence
      await page
        .locator("main")
        .getByText("Definite recurrence (pathologically proven)")
        .first()
        .click();
      await selectRadioOption(page, "No abnormal lymph nodes");

      await page.click('button:has-text("Calculate")');

      const resultSection = page.getByRole('status', { name: 'Calculator results' });
      await expect(resultSection).toContainText("Primary Site NI-RADS: 4 - Known Recurrence");
      await expect(resultSection).toContainText(
        "Clinical management or treatment of disease, with or without biopsy",
      );
      await expectNoPooledStatistics(resultSection);
    });
  });

  test.describe("References", () => {
    test("should display NI-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(
        page.locator(
          'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/NI-RADS"]',
        ),
      ).toBeVisible();
      await expect(
        page.locator(
          'a[href="https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-PET-CT-Management-Table.pdf"]',
        ),
      ).toBeVisible();
      await expect(
        page.locator(
          'a[href="https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/NI-RADS/NIRADS-MRI-2025-Assessment-Categories.pdf"]',
        ),
      ).toBeVisible();
      await expandReferences(page);
      for (const file of [
        "NIRADS-Primary-Site-Categories-and-Management.pdf#page=1",
        "NI-RADS-MRI-v2025-Primary-Site-Assessment-Categories-Algorithm.pdf",
      ]) {
        await expect(page.locator('a[href$="/' + file + '"]')).toBeVisible();
      }
    });

    test("should have reference to NI-RADS white paper", async ({ page }) => {
      await expandReferences(page);
      const whitePaperLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/29983244/"]',
      );
      await expect(whitePaperLink).toBeVisible();
      await expect(whitePaperLink).toContainText("J Am Coll Radiol. 2018");
    });

    test("should have reference to validation study", async ({ page }) => {
      await expandReferences(page);
      const validationLink = page.locator(
        'a[href="https://pubmed.ncbi.nlm.nih.gov/28364010/"]',
      );
      await expect(validationLink).toBeVisible();
      await expect(validationLink).toContainText("AJNR");
    });

    test("should have link to ACR NI-RADS resources", async ({ page }) => {
      // ACR resources is intentionally in the first three visible references.
      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/NI-RADS"]',
      );
      await expect(acrLink).toBeVisible();
    });
  });

  test.describe("Responsiveness and Theme", () => {
    test("should maintain theme consistency", async ({ page }) => {
      await verifyThemeConsistency(page);
    });

    test("should be responsive on mobile devices", async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });

      // Verify calculator is still usable on mobile
      await expect(page.getByTestId('calculator-title').first()).toContainText("NI-RADS");
      await expect(page.getByRole('button', { name: 'Calculate' })).toBeVisible();

      // Verify the main content is still accessible
      await expect(page.locator("main")).toBeVisible();

      // Reset to desktop
      await page.setViewportSize({ width: 1280, height: 720 });
    });
  });

  test.describe("MRI v2025 reviewed pathway", () => {
    test("the 2018 CT/PET-CT path offers no MRI modality and points MRI users to 2025 MRI", async ({
      page,
    }) => {
      const legacyModality = page.getByRole("radiogroup", { name: "Imaging Modality" });
      await expect(legacyModality).toBeVisible();
      await expect(legacyModality.getByRole("radio", { name: "Contrast-Enhanced CT" })).toBeVisible();
      await expect(legacyModality.getByRole("radio", { name: "PET/CT" })).toBeVisible();
      await expect(legacyModality.getByRole("radio", { name: "MRI", exact: true })).toHaveCount(0);
      await expect(page.locator("main")).toContainText(
        "CT or PET/CT only. For MRI, choose 2025 MRI under NI-RADS Modality / Version.",
      );
    });

    test("shows MRI users that the recurrence rates are sourced legacy data, not MRI v2025 estimates", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await expect(
        page.getByRole("radiogroup", {
          name: "Is imaging being performed during active treatment?",
        }),
      ).toBeVisible();

      const infoSection = page.getByTestId("calculator-info");
      await expect(infoSection.getByText(LEGACY_RATES_HEADING).first()).toBeVisible();
      await expect(infoSection.getByText(LEGACY_RATES_SCOPE).first()).toBeVisible();

      // Every percentage in the info text sits under the sourced legacy heading, never before it.
      const text = await infoSection.innerText();
      const scope = text.indexOf(LEGACY_RATES_HEADING);
      expect(scope).toBeGreaterThan(-1);
      expect(text.search(/~\d+%/)).toBeGreaterThan(scope);
    });

    test("MRI and CT/PET-CT results both avoid unsupported recurrence-risk output", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Known primary site");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await selectRadioOption(
        page,
        "NI-RADS 2a: Focal reduced diffusion at a superficial or mucosal site",
      );
      await page.getByRole("button", { name: "Calculate" }).click();
      const mriResults = page.getByRole("status", { name: "Calculator results" });
      await expect(mriResults.getByText("2a - Low Suspicion")).toBeVisible();
      await expect(mriResults).not.toContainText("Estimated Recurrence Risk");
      await expect(mriResults).not.toContainText(/~\d+%/);

      await selectRadioOption(page, "2018 CT/PET-CT");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");
      await page.getByRole("button", { name: "Calculate" }).click();
      const legacyResults = page.getByRole("status", { name: "Calculator results" });
      await expect(legacyResults).toContainText("Primary Site NI-RADS: 1 - No Evidence of Recurrence");
      await expect(legacyResults).toContainText("Neck NI-RADS: 1 - No Evidence of Recurrence");
      await expectNoPooledStatistics(legacyResults);
    });

    test("exposes an accessible modality/version selector and switches paths", async ({
      page,
    }) => {
      const selector = page.getByRole("radiogroup", {
        name: "NI-RADS Modality / Version",
      });
      await expect(selector).toBeVisible();
      await expect(selector.getByRole("radio", { name: "2018 CT/PET-CT" })).toBeVisible();
      await expect(selector.getByRole("radio", { name: "2025 MRI" })).toBeVisible();
      await expect(page.getByRole("radiogroup", { name: "Imaging Modality" })).toBeVisible();

      await selector.getByRole("radio", { name: "2025 MRI" }).check();
      await expect(page.getByRole("radiogroup", { name: "Imaging Modality" })).toBeHidden();
      await expect(
        page.getByRole("radiogroup", {
          name: "Is imaging being performed during active treatment?",
        }),
      ).toBeVisible();

      await selector.getByRole("radio", { name: "2018 CT/PET-CT" }).check();
      await expect(page.getByRole("radiogroup", { name: "Imaging Modality" })).toBeVisible();
    });

    test("classifies primary 2a, shows management/provenance, and copies versioned output", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Known primary site");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await selectRadioOption(
        page,
        "NI-RADS 2a: Focal reduced diffusion at a superficial or mucosal site",
      );
      await page.getByRole("button", { name: "Calculate" }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("2025 MRI")).toBeVisible();
      await expect(results.getByText("2a - Low Suspicion")).toBeVisible();
      await expect(results.getByText("Direct visual inspection.")).toBeVisible();
      await expect(results.getByText("ACR source-provided; ungraded.")).toBeVisible();
      await expect(results.getByText(/no numeric ADC cutoff/i)).toBeVisible();

      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async (text) => {
              window.__niradsCopiedText = text;
            },
          },
        });
      });
      await page.getByRole("button", { name: "Copy results" }).click();
      await expect(page.getByRole("button", { name: "Results copied" })).toBeVisible();
      const copied = await page.evaluate(() => window.__niradsCopiedText);
      expect(copied).toContain("Modality / Version: 2025 MRI");
      expect(copied).toContain("Primary Site NI-RADS: 2a - Low Suspicion");
      expect(copied).toContain("Management: Direct visual inspection.");

      await page.emulateMedia({ media: "print" });
      await expect(results).toContainText("Primary Site NI-RADS: 2a - Low Suspicion");
      await expect(results).toContainText("ACR source-provided; ungraded.");
      await expect(page.getByRole("button", { name: "Print Results" })).toBeHidden();
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => {
        window.__niradsPrintCalls = 0;
        window.print = () => {
          window.__niradsPrintCalls += 1;
        };
      });
      await page.getByRole("button", { name: "Print Results" }).click();
      await expect.poll(() => page.evaluate(() => window.__niradsPrintCalls)).toBe(1);
    });

    test("enforces the category-0 new-baseline guard", async ({ page }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Known primary site");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Known to exist and pending");
      await selectRadioOption(page, "New post-treatment baseline");
      await page.getByRole("button", { name: "Calculate" }).click();

      let results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("0 - Incomplete")).toBeVisible();
      await expect(results.getByText(/add the score in an addendum/i)).toBeVisible();

      await selectRadioOption(page, "Subsequent post-treatment study");
      await page.getByRole("button", { name: "Calculate" }).click();
      results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText(/requires a new baseline/i)).toBeVisible();
      await expect(results.getByText("category_0_requires_new_baseline")).toBeVisible();
    });

    test("keeps P-unknown primary, P-x, and N-x distinct from category 0", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Unknown primary (P-unknown primary)");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(
        page.getByRole("status", { name: "Calculator results" }).getByText("P-unknown primary"),
      ).toBeVisible();

      await resetCalculator(page);
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Known primary site");
      await selectRadioOption(page, "No — technically not assessed");
      await selectRadioOption(page, "Artifact");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(
        page.getByRole("status", { name: "Calculator results" }).getByText("P-x"),
      ).toBeVisible();

      await resetCalculator(page);
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Neck Nodes");
      await selectRadioOption(page, "No — technically not assessed");
      await selectRadioOption(page, "Outside field of view");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(
        page.getByRole("status", { name: "Calculator results" }).getByText("N-x"),
      ).toBeVisible();
    });

    test("keeps a new/enlarging node without high-suspicion morphology at neck 2", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Neck Nodes");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await selectRadioOption(page, "New or enlarging node");
      await selectRadioOption(
        page,
        "NI-RADS 2: New/enlarging node without high-suspicion morphology",
      );
      await page.getByRole("button", { name: "Calculate" }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("2 - Low Suspicion")).toBeVisible();
      await expect(results.getByText("Short-interval MRI or PET.")).toBeVisible();
    });

    test("refuses a normal-node finding for a node declared new or enlarging instead of returning neck 1", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Neck Nodes");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await selectRadioOption(page, "New or enlarging node");
      await selectRadioOption(page, "NI-RADS 1: No abnormal cervical nodes");
      await page.getByRole("button", { name: "Calculate" }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(
        results.getByText("A new or enlarging node is at least NI-RADS 2.", { exact: false }),
      ).toBeVisible();
      await expect(results.getByText("Neck NI-RADS")).toHaveCount(0);

      // Definitive recurrence remains a valid finding for a new or enlarging node.
      await selectRadioOption(
        page,
        "NI-RADS 4: Pathologically proven recurrence or definite radiologic and clinical progression",
      );
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(results.getByText("4 - Definitive Recurrence")).toBeVisible();
    });

    test("fails closed for insufficient inputs and FDG avidity while preventing conflicts", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Primary Site");
      await selectRadioOption(page, "Known primary site");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await page.getByRole("button", { name: "Calculate" }).click();
      let results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("insufficient_pattern")).toBeVisible();

      const lowPattern = page.getByRole("radio", {
        name: "NI-RADS 2b: Deep ill-defined nonnodular soft tissue",
      });
      const highPattern = page.getByRole("radio", {
        name: "NI-RADS 3: Discrete new/enlarging mass matching the original tumor's MRI features",
      });
      await lowPattern.check();
      await highPattern.check();
      await expect(lowPattern).not.toBeChecked();
      await expect(highPattern).toBeChecked();

      await resetCalculator(page);
      await selectRadioOption(page, "2025 MRI");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Neck Nodes");
      await selectRadioOption(page, "Yes — assessable");
      await selectRadioOption(page, "Available now");
      await selectRadioOption(page, "No temporal qualifier needed");
      await selectRadioOption(
        page,
        "NI-RADS 2: PET/MRI discordance when the original tumor was FDG avid",
      );

      await page.getByRole("button", { name: "Calculate" }).click();
      results = page.getByRole("status", { name: "Calculator results" });
      await expect(
        results.getByText("discordance_rule_requires_original_fdg_avid"),
      ).toBeVisible();

      await selectRadioOption(page, "No — not FDG avid");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(
        results.getByText("discordance_rule_requires_original_fdg_avid"),
      ).toBeVisible();

      await selectRadioOption(page, "Unknown");
      await page.getByRole("button", { name: "Calculate" }).click();
      await expect(
        results.getByText("discordance_rule_requires_original_fdg_avid"),
      ).toBeVisible();
    });

    test("does not expose archived 1f/2f categories or a numeric ADC cutoff", async ({
      page,
    }) => {
      await selectRadioOption(page, "2025 MRI");
      const formText = await page.locator("main").innerText();
      expect(formText).not.toMatch(/NI-RADS\s+(?:1f|2f)\b/);
      expect(formText).not.toMatch(/ADC\s*(?:<|>|≤|≥|=)|\b\d+(?:\.\d+)?\s*mm²/i);
    });

    test("preserves the explicit 2018 CT/PET-CT result on mobile", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await selectRadioOption(page, "2018 CT/PET-CT");
      await selectRadioOption(page, "No — post-treatment surveillance");
      await selectRadioOption(page, "Contrast-Enhanced CT");
      await selectRadioOption(page, "Yes - prior available");
      await selectRadioOption(
        page,
        "Expected post-treatment changes only (distortion, scar, diffuse linear enhancement)",
      );
      await selectRadioOption(page, "No abnormal lymph nodes");
      await page.getByRole("button", { name: "Calculate" }).click();

      const results = page.getByRole("status", { name: "Calculator results" });
      await expect(results.getByText("1 - No Evidence of Recurrence").first()).toBeVisible();
      await expect(results).toContainText("Primary Site NI-RADS: 1 - No Evidence of Recurrence");
      await expectNoPooledStatistics(results);
      await expect(results).not.toContainText("2025 MRI");
    });
  });
});
