import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

/**
 * E2E Tests for ACR TI-RADS Calculator
 * Thyroid Imaging Reporting and Data System
 *
 * ACR TI-RADS uses a point-based system with 5 ultrasound feature categories:
 * - Composition (0-2 pts)
 * - Echogenicity (0-3 pts)
 * - Shape (0-3 pts)
 * - Margin (0-3 pts)
 * - Echogenic Foci (0-6 pts when scored findings coexist)
 *
 * Categories:
 * - TR1 (0 pts): Benign, <=2% source-reported group estimate
 * - TR2 (2 pts): Not Suspicious, <=2% source-reported group estimate
 * - TR3 (3 pts): Mildly Suspicious, 5% source-reported group estimate
 * - TR4 (4-6 pts): Moderately Suspicious, 5-20% source-reported group estimate
 * - TR5 (≥7 pts): Highly Suspicious, >=20% source-reported group estimate
 */

test.describe("ACR TI-RADS Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "ACR TI-RADS");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title and description", async ({
      page,
    }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("ACR TI-RADS");
      await expect(
        page.getByText("ACR TI-RADS", { exact: true }).first(),
      ).toBeVisible();
    });

    test("should have all 5 ultrasound feature categories", async ({
      page,
    }) => {
      await expect(
        page.getByText("Composition", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Echogenicity", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Shape", { exact: true })).toBeVisible();
      await expect(page.getByRole("radiogroup", { name: "Margin" })).toBeVisible();
      await expect(page.getByText(/Abutment or contour bulging alone is insufficient/)).toBeVisible();
      await expect(page.getByText("Echogenic Foci").first()).toBeVisible();
    });

    test("should have nodule size input field", async ({ page }) => {
      await expect(page.getByText("Maximum Nodule Dimension")).toBeVisible();
    });

    test("should display info section with TI-RADS explanation", async ({
      page,
    }) => {
      await expect(
        page.getByText("5 ultrasound feature categories"),
      ).toBeVisible();
      await expect(page.getByText("TI-RADS category").first()).toBeVisible();
    });
  });

  test.describe("TR1 - Benign Category", () => {
    test("should calculate TR1 for purely cystic nodule (0 pts)", async ({
      page,
    }) => {
      // Select all benign features (0 points each)
      await page
        .getByText("Cystic or almost completely cystic (0 pts)")
        .click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR1 - Benign")).toBeVisible();
      await expect(page.locator("text=0 points")).toBeVisible();
      await expect(page.locator("text=<=2%")).toBeVisible();
      await expect(page.locator("text=No FNA recommended")).toBeVisible();
    });

    test("should hide and clear dependent features across solid-spongiform-solid transitions", async ({
      page,
    }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Lobulated or irregular (2 pts)").click();
      await page.getByText("Macrocalcifications (1 pt)").click();
      await page.fill('input[id="nodule_size"]', "3");

      await page.getByText("Spongiform (0 pts)").click();
      await expect(page.getByText("Hyperechoic or isoechoic (1 pt)")).not.toBeVisible();
      await expect(page.getByText("Maximum Nodule Dimension (cm)")).toBeVisible();

      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await expect(page.getByText("Hyperechoic or isoechoic (1 pt)")).toBeVisible();
      await expect(page.locator('input[id="echogenicity-hyperechoic"]')).not.toBeChecked();
      await expect(page.locator('input[id="margin-lobulated"]')).not.toBeChecked();
      await expect(page.locator('button[id="echogenic_foci_macro"]')).toHaveAttribute("data-state", "unchecked");

      await page.getByText("Spongiform (0 pts)").click();
      await page.click('button:has-text("Calculate")');
      await expect(page.locator("text=TR1 - Benign")).toBeVisible();
      await expect(page.getByText("Nodule Size: 3 cm")).toBeVisible();
    });
  });

  test.describe("TR1 - Spongiform Category", () => {
    test("should calculate TR1 for spongiform nodule (0 pts)", async ({
      page,
    }) => {
      await page.getByText("Spongiform (0 pts)").click();

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR1 - Benign")).toBeVisible();
      await expect(page.getByText("Total Points: 0 points")).toBeVisible();
      await expect(page.getByText("<=2%").first()).toBeVisible();
    });
  });

  test.describe("TR3 - Mildly Suspicious Category", () => {
    test("should calculate TR3 for 3 points", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click(); // 1 pt
      await page.getByText("Wider-than-tall (0 pts)").click(); // 0 pts
      await page.getByText("Smooth (0 pts)").click(); // 0 pts
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click(); // 0 pts

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR3 - Mildly Suspicious")).toBeVisible();
      await expect(page.getByText("Total Points: 3 points")).toBeVisible();
      await expect(page.getByText("5%").first()).toBeVisible();
    });

    test("should recommend FNA for TR3 ≥2.5 cm", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();
      await page.fill('input[id="nodule_size"]', "2.8");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=FNA recommended")).toBeVisible();
      await expect(page.locator("text=2.5 cm")).toBeVisible();
    });

    async function selectSmoothTR3(page) {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();
    }

    test("preserves period decimals and rejects comma or unfinished size text accessibly", async ({ page }) => {
      await selectSmoothTR3(page);
      const size = page.locator("#nodule_size");
      await expect(size).toHaveAttribute("type", "text");
      await expect(size).toHaveAttribute("inputmode", "decimal");
      await size.fill("1.7");
      await page.click('button:has-text("Calculate")');
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Nodule Size: 1.7 cm");

      await size.clear();
      await size.pressSequentially("1,7");
      await expect(size).toHaveValue("1,7");
      await expect(result).not.toBeVisible();
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText("Use a period for decimals");
      await expect(result.getByRole("alert")).toContainText("Use a period for decimals");

      await size.fill("1.");
      await expect(size).toHaveValue("1.");
      await expect(result).not.toBeVisible();
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText("Use a period for decimals");

      await size.fill("1.7");
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText("Nodule Size: 1.7 cm");
    });

    for (const kind of ["paste", "drop"]) {
      test(`multiline size ${kind} withdraws advice until one measurement is entered`, async ({
        page,
        context,
        browserName,
      }) => {
        await selectSmoothTR3(page);
        const size = page.locator("#nodule_size");
        const calculate = page.getByRole("button", { name: "Calculate", exact: true });
        const result = page.getByRole("status", { name: "Calculator results" });
        await size.fill("1.7");
        await calculate.click();
        await expect(result).toContainText("Follow-up at 1, 3, and 5 years");

        // A single-line input could join the readings into 17 cm and trigger FNA.
        await size.selectText();
        if (kind === "paste" && browserName === "chromium") {
          await context.grantPermissions(["clipboard-read", "clipboard-write"]);
          await page.evaluate(() => navigator.clipboard.writeText("1\n7"));
          await size.press("ControlOrMeta+v");
        } else {
          const prevented = await size.evaluate((field, type) => {
            const data = new DataTransfer();
            data.setData("text/plain", "1\r\n7");
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(event, type === "paste" ? "clipboardData" : "dataTransfer", { value: data });
            return !field.dispatchEvent(event);
          }, kind);
          expect(prevented).toBe(true);
        }
        await expect(size).toHaveValue("↵");
        await expect(result).not.toBeVisible();
        await expect(page.getByRole("button", { name: "Print Results" })).not.toBeVisible();
        await calculate.click();
        await expect(result.getByRole("alert")).toContainText("Use a period for decimals");
        await expect(result).not.toContainText(/17 cm|FNA|Follow-up at/);

        await size.fill("2.5");
        await calculate.click();
        await expect(result).toContainText("Nodule Size: 2.5 cm");
        await expect(result).toContainText("FNA recommended (>=2.5 cm)");
        await expect(result).not.toContainText("Follow-up at");
      });
    }
  });

  test.describe("TR4 - Moderately Suspicious Category", () => {
    test("should calculate TR4 for 4 points", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hypoechoic (2 pts)").click(); // 2 pts
      await page.getByText("Wider-than-tall (0 pts)").click(); // 0 pts
      await page.getByText("Smooth (0 pts)").click(); // 0 pts
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click(); // 0 pts

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=TR4 - Moderately Suspicious"),
      ).toBeVisible();
      await expect(page.locator("text=4 points")).toBeVisible();
      await expect(page.locator("text=5-20%")).toBeVisible();
    });

    test("should calculate TR4 for 6 points", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hypoechoic (2 pts)").click(); // 2 pts
      await page.getByText("Wider-than-tall (0 pts)").click(); // 0 pts
      await page.getByText("Lobulated or irregular (2 pts)").click(); // 2 pts
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click(); // 0 pts

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=TR4 - Moderately Suspicious"),
      ).toBeVisible();
      await expect(page.getByText("6 points", { exact: true })).toBeVisible();
    });

    test("should recommend FNA for TR4 ≥1.5 cm", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hypoechoic (2 pts)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();
      await page.fill('input[id="nodule_size"]', "1.8");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=FNA recommended")).toBeVisible();
      await expect(page.locator("text=1.5 cm")).toBeVisible();
    });
  });

  test.describe("TR5 - Highly Suspicious Category", () => {
    test("should add coexisting macro and punctate foci at the 1.2 cm boundary", async ({
      page,
    }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page.getByText("Punctate echogenic foci (3 pts)").click();
      await page.fill('input[id="nodule_size"]', "1.2");
      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR4 - Moderately Suspicious")).toBeVisible();
      await expect(page.getByText("6 points", { exact: true })).toBeVisible();
      await expect(page.getByText("Follow-up at 1, 2, 3, and 5 years")).toBeVisible();

      await page.getByText("Macrocalcifications (1 pt)").click();
      await page.click('button:has-text("Calculate")');
      await expect(page.locator("text=TR5 - Highly Suspicious")).toBeVisible();
      await expect(page.getByText("7 points", { exact: true })).toBeVisible();
      await expect(page.getByText("FNA recommended (>=1.0 cm)")).toBeVisible();
    });

    test("should calculate TR5 for 7+ points", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hypoechoic (2 pts)").click(); // 2 pts
      await page.getByText("Taller-than-wide (3 pts)").click(); // 3 pts
      await page.getByText("Smooth (0 pts)").click(); // 0 pts
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click(); // 0 pts

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR5 - Highly Suspicious")).toBeVisible();
      await expect(page.locator("text=7 points")).toBeVisible();
      await expect(page.locator("text=>=20%")).toBeVisible();
    });

    test("should calculate high-risk nodule with all suspicious features (12+ pts)", async ({
      page,
    }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hypoechoic (2 pts)").click(); // 2 pts
      await page.getByText("Taller-than-wide (3 pts)").click(); // 3 pts
      await page.getByText("Lobulated or irregular (2 pts)").click(); // 2 pts
      await page.getByText("Punctate echogenic foci (3 pts)").click(); // 3 pts
      await page.fill('input[id="nodule_size"]', "1.5");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR5 - Highly Suspicious")).toBeVisible();
      await expect(page.locator("text=12 points")).toBeVisible();
      await expect(page.locator("text=FNA recommended")).toBeVisible();
    });

    test("distinguishes routine TR5 FNA from selected subcentimeter cases", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Very hypoechoic (3 pts)").click(); // 3 pts
      await page.getByText("Taller-than-wide (3 pts)").click(); // 3 pts
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();
      await page.fill('input[id="nodule_size"]', "1.2");

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=TR5 - Highly Suspicious")).toBeVisible();
      await expect(page.locator("text=FNA recommended")).toBeVisible();
      await expect(page.locator("text=1.0 cm")).toBeVisible();
      await page.fill("#nodule_size", "0.7");
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      const report = page.getByRole("status", { name: "Calculator results" });
      await expect(report).toContainText("Below the 1.0 cm threshold for routine FNA");
      await expect(report).toContainText("patient and referring clinician may decide together");
      await expect(report).toContainText("Annual follow-up for up to 5 years");
      await expect(report).not.toContainText("No FNA recommended");
    });

    test("definite extension supersedes size-only reassurance and clears on reassessment", async ({
      page,
    }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hypoechoic (2 pts)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Definite extrathyroidal extension (3 pts)").click(); // 3 pts
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();

      await page.fill("#nodule_size", "0.7");
      await page.click('button:has-text("Calculate")');
      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("TR5 - Highly Suspicious");
      await expect(result).toContainText("malignant until proven otherwise");
      await expect(result).toContainText("Clinical evaluation");
      await expect(result).not.toContainText(/Annual follow-up|No FNA|group risk estimate/);

      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText("TR4 - Moderately Suspicious");
      await expect(result).toContainText("malignant until proven otherwise");
      await expect(result).not.toContainText("No FNA");

      await page.getByText("Lobulated or irregular (2 pts)").click();
      await page.click('button:has-text("Calculate")');
      await expect(result).toContainText("No FNA or routine TI-RADS follow-up");
      await expect(result).not.toContainText("malignant until proven otherwise");
    });
  });

  test.describe("Point Breakdown", () => {
    test("should display accurate point breakdown", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click(); // 2 pts
      await page.getByText("Hypoechoic (2 pts)").click(); // 2 pts
      await page.getByText("Taller-than-wide (3 pts)").click(); // 3 pts
      await page.getByText("Lobulated or irregular (2 pts)").click(); // 2 pts
      await page.getByText("Punctate echogenic foci (3 pts)").click(); // 3 pts

      await page.click('button:has-text("Calculate")');

      await expect(page.locator("text=Composition: 2")).toBeVisible();
      await expect(page.locator("text=Echogenicity: 2")).toBeVisible();
      await expect(page.locator("text=Shape: 3")).toBeVisible();
      await expect(page.locator("text=Margin: 2")).toBeVisible();
      await expect(page.locator("text=Echogenic Foci: 3")).toBeVisible();
    });
  });

  test.describe("Clinical Notes", () => {
    test("should show note for spongiform composition", async ({ page }) => {
      await page.getByText("Spongiform (0 pts)").click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Spongiform composition is a benign feature"),
      ).toBeVisible();
    });

    test("should copy and print the corrected source-qualified result", async ({
      page,
    }) => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: async (text) => { window.__radulatorClipboard = text; } },
        });
      });
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();
      await page.click('button:has-text("Calculate")');

      await page.getByRole("button", { name: "Copy results" }).click();
      const copied = await page.evaluate(() => window.__radulatorClipboard || "");
      expect(copied).toContain("TR3 - Mildly Suspicious");
      expect(copied).toContain("source-reported group estimate");

      await page.evaluate(() => { window.__radulatorPrintCalls = 0; window.print = () => { window.__radulatorPrintCalls += 1; }; });
      await page.getByRole("button", { name: "Print Results" }).click();
      await expect.poll(() => page.evaluate(() => window.__radulatorPrintCalls)).toBe(1);
    });

    test("should preserve a just-below threshold size and list the selected foci in reports", async ({
      page,
    }) => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: async (text) => { window.__radulatorClipboard = text; } },
        });
      });
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hyperechoic or isoechoic (1 pt)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page.getByText("Macrocalcifications (1 pt)").click();
      await page.getByText("Peripheral (rim) calcifications (2 pts)").click();
      await page.fill('input[id="nodule_size"]', "1.4999999999999999");
      await page.click('button:has-text("Calculate")');

      const result = page.getByRole("status", { name: "Calculator results" });
      await expect(result).toContainText("Nodule Size: 1.4999999999999999 cm");
      await expect(result).toContainText("No FNA recommended (<1.5 cm)");
      await expect(result).toContainText("Follow-up at 1, 2, 3, and 5 years");
      await expect(result).toContainText("Selected Echogenic Foci: Macrocalcifications; Peripheral (rim) calcifications");
      await expect(result).not.toContainText("Punctate echogenic foci");

      await page.getByRole("button", { name: "Copy results" }).click();
      const copied = await page.evaluate(() => window.__radulatorClipboard || "");
      expect(copied).toContain("Nodule Size: 1.4999999999999999 cm");
      expect(copied).toContain("Selected Echogenic Foci: Macrocalcifications; Peripheral (rim) calcifications");
      expect(copied).not.toContain("Punctate echogenic foci");

      await page.evaluate(() => { window.__radulatorPrintCalls = 0; window.print = () => { window.__radulatorPrintCalls += 1; }; });
      await page.getByRole("button", { name: "Print Results" }).click();
      await expect.poll(() => page.evaluate(() => window.__radulatorPrintCalls)).toBe(1);
    });

    test("should show note for punctate echogenic foci", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hypoechoic (2 pts)").click();
      await page.getByText("Wider-than-tall (0 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page.getByText("Punctate echogenic foci (3 pts)").click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=psammomatous calcifications"),
      ).toBeVisible();
      await expect(
        page.locator("text=papillary thyroid carcinoma"),
      ).toBeVisible();
    });

    test("should show note for taller-than-wide shape", async ({ page }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hypoechoic (2 pts)").click();
      await page.getByText("Taller-than-wide (3 pts)").click();
      await page.getByText("Smooth (0 pts)").click();
      await page
        .getByText("No scored echogenic foci / large comet-tail artifacts only (0 pts)")
        .click();

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=growth across tissue planes"),
      ).toBeVisible();
    });
  });

  test.describe("Input Validation", () => {
    test("should show error when features not selected", async ({ page }) => {
      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please complete the composition assessment"),
      ).toBeVisible();
    });

    test("should show error when only partial features selected", async ({
      page,
    }) => {
      await page.getByText("Solid or almost completely solid (2 pts)").click();
      await page.getByText("Hypoechoic (2 pts)").click();
      // Missing Shape, Margin, Echogenic Foci

      await page.click('button:has-text("Calculate")');

      await expect(
        page.locator("text=Please complete all ultrasound feature assessments"),
      ).toBeVisible();
    });
  });

  test.describe("References", () => {
    test("should display ACR TI-RADS references", async ({ page }) => {
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.getByText("Tessler FN").first()).toBeVisible();
    });

    test("should have correct number of reference links", async ({ page }) => {
      // Expand collapsed references to show all 7
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const refLinks = page.locator(".references-section a.reference-link");
      await expect(refLinks).toHaveCount(7);
      await expect(refLinks.filter({ hasText: "alternative chart" })).toHaveAttribute(
        "href",
        "https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/TI-RADS/TI-RADS-Assessment-Categories-Alternative-chart.pdf",
      );
    });

    test("should have valid DOI links for primary sources", async ({
      page,
    }) => {
      // Expand collapsed references to show all 7
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      // ACR TI-RADS White Paper (Tessler et al. 2017)
      const whitePaper = page.locator(
        'a[href="https://doi.org/10.1016/j.jacr.2017.01.046"]',
      );
      await expect(whitePaper).toBeVisible();
      await expect(whitePaper).toContainText("J Am Coll Radiol. 2017");

      // TI-RADS Lexicon (Grant et al. 2015)
      const lexicon = page.locator(
        'a[href="https://doi.org/10.1016/j.jacr.2015.07.011"]',
      );
      await expect(lexicon).toBeVisible();
      await expect(lexicon).toContainText("J Am Coll Radiol. 2015");

      // ATA Guidelines (Haugen et al. 2016)
      const ata = page.locator(
        'a[href="https://doi.org/10.1089/thy.2015.0020"]',
      );
      await expect(ata).toBeVisible();
      await expect(ata).toContainText("Thyroid. 2016");
    });

    test("should have link to ACR TI-RADS official resources", async ({
      page,
    }) => {
      // Expand collapsed references to show all 7
      const expandBtn = page.locator(
        '.references-section button:has-text("more reference")',
      );
      if (await expandBtn.isVisible()) {
        await expandBtn.click();
      }

      const acrLink = page.locator(
        'a[href="https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/TI-RADS"]',
      );
      await expect(acrLink).toBeVisible();
      await expect(acrLink).toContainText("ACR");
    });
  });
});
