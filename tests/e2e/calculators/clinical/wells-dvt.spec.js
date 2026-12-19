import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

test.describe("Wells DVT reviewed report workflow", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Wells Criteria for DVT");
  });
  test("inclusive calf criterion crosses the likely boundary and clears stale results", async ({ page }) => {
    const report = page.getByRole("status", { name: "Calculator results" });
    await page.locator("#previous_dvt").click();
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(report).toContainText("DVT Unlikely");
    await page.getByText("Calf swelling at least 3 cm larger than the asymptomatic leg. Measure both calves 10 cm below the tibial tuberosity. If both legs are symptomatic, the more symptomatic leg must be at least 3 cm larger than the less symptomatic leg.", { exact: true }).click();
    await expect(report).toHaveCount(0);
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(report).toContainText("2 points");
    await expect(report).toContainText("DVT Likely");
    await expect(report).toContainText("the more symptomatic leg must be at least 3 cm larger than the less symptomatic leg");
    await expect(report).toContainText("If the scan result cannot be obtained within 4 hours");
    await expect(report).toContainText("interim therapeutic anticoagulation");
    await expect(report).toContainText("result available within 24 hours");
    await expect(report).toContainText("negative proximal scan and positive D-dimer");
    await page.locator("#calf_swelling").click();
    await expect(report).toHaveCount(0);
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(report).toContainText("1 points");
    await expect(report).toContainText("DVT Unlikely");
  });
  test("qualifying details are visible and actionable at data entry", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 845 });
    for (const name of [
      /Active cancer.*treatment.*6 months.*palliative/,
      /Paralysis.*lower extremities/,
      /surgery.*12 weeks.*general or regional anesthesia/,
      /Calf swelling.*10 cm below the tibial tuberosity/,
      /Alternative diagnosis.*-2/,
    ]) await expect(page.getByRole("switch", { name })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test("actual copy preserves scope, source-specific pathway and cohort caveat; print retains report", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.locator("#bedridden_surgery").click();
    await page.locator("#previous_dvt").click();
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.getByRole("button", { name: "Copy results", exact: true }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    for (const expected of ["2 points", "NICE NG158", "ASH", "not individual probabilities", "at least 3 days", "6–8 days", "Assess every clinical item before calculating", "unchecked item counts as zero"]) expect(copied).toContain(expected);
    expect(copied).not.toContain("DVT is effectively excluded");
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("status", { name: "Calculator results" })).toBeVisible();
  });
  test.describe("fresh mobile report", () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test("keyboard calculation and complete report remain within bounds", async ({ page }, testInfo) => {
      await page.locator("#alternative_diagnosis").click();
      await page.getByRole("button", { name: "Calculate", exact: true }).focus();
      await page.keyboard.press("Enter");
      const report = page.getByRole("status", { name: "Calculator results" });
      await expect(report).toContainText("-2 points");
      await expect(report).toContainText("does not diagnose or exclude DVT");
      await expect.poll(() => report.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return [...el.querySelectorAll("span")].filter(span => {
          const rect = span.getBoundingClientRect();
          return rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || span.scrollWidth > span.clientWidth + 1;
        }).map(span => span.textContent);
      })).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath("wells-dvt-mobile.png"), fullPage: true });
    });
  });
});

/**
 * E2E Tests for Wells DVT Calculator
 * Wells Criteria for Deep Vein Thrombosis
 *
 * Scoring:
 * - Each positive criterion: +1 point
 * - Alternative diagnosis as likely: -2 points
 *
 * Risk Levels:
 * - 3-Tier: Low (<1), Moderate (1-2), High (>=3)
 * - 2-Tier: DVT Unlikely (<2), DVT Likely (>=2)
 */

test.describe("Wells Criteria for DVT Calculator", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Wells Criteria for DVT");
  });

  test.describe("Visual and UI Tests", () => {
    test("should display calculator with correct title", async ({ page }) => {
      await expect(page.getByTestId('calculator-title').first()).toContainText("Wells Criteria for DVT");
    });

    test("should have all 10 criteria as checkboxes", async ({ page }) => {
      await expect(page.getByText("Active cancer")).toBeVisible();
      await expect(
        page.getByText("Paralysis, paresis, or recent plaster immobilization"),
      ).toBeVisible();
      await expect(
        page.getByText("Recently bedridden at least 3 days or major surgery"),
      ).toBeVisible();
      await expect(
        page.getByText("Localized tenderness along deep venous system"),
      ).toBeVisible();
      await expect(page.getByText("Entire leg swollen")).toBeVisible();
      await expect(
        page.getByText("Calf swelling at least 3 cm larger than the asymptomatic leg. Measure both calves 10 cm below the tibial tuberosity. If both legs are symptomatic, the more symptomatic leg must be at least 3 cm larger than the less symptomatic leg."),
      ).toBeVisible();
      await expect(
        page.getByText("Pitting edema confined to symptomatic leg"),
      ).toBeVisible();
      await expect(
        page.getByText("Collateral superficial veins (non-varicose)"),
      ).toBeVisible();
      await expect(page.getByText("Previously documented DVT")).toBeVisible();
      await expect(
        page.getByText("Alternative diagnosis at least as likely as DVT"),
      ).toBeVisible();
    });

    test("should display info section with Wells DVT explanation", async ({
      page,
    }) => {
      await expect(
        page.getByTestId("calculator-info").getByText("Wells Criteria"),
      ).toBeVisible();
    });

    test("should have 10 checkbox switches", async ({ page }) => {
      const switches = page.locator("button[role='switch']");
      await expect(switches).toHaveCount(10);
    });
  });

  test.describe("Low Risk Calculations", () => {
    test("should calculate 0 points when no criteria selected", async ({
      page,
    }) => {
      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("0 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Low");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Unlikely");
    });

    test("should calculate -2 points with only alternative diagnosis", async ({
      page,
    }) => {
      await page.locator('button[id="alternative_diagnosis"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("-2 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Low");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Unlikely");
    });

    test("should calculate 1 point with single positive criterion", async ({
      page,
    }) => {
      await page.locator('button[id="active_cancer"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("1 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Moderate");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Unlikely");
    });
  });

  test.describe("Moderate Risk Calculations", () => {
    test("should calculate moderate risk with 2 positive criteria", async ({
      page,
    }) => {
      // Active cancer (+1) + Entire leg swollen (+1) = 2 pts
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="leg_swelling"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("2 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Moderate");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Likely");
    });

    test("should calculate 1 point with 3 positive and alternative diagnosis", async ({
      page,
    }) => {
      // 3 positive (+3) + alternative diagnosis (-2) = 1 pt
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="leg_swelling"]').click();
      await page.locator('button[id="pitting_edema"]').click();
      await page.locator('button[id="alternative_diagnosis"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("1 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Moderate");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Unlikely");
    });
  });

  test.describe("High Risk Calculations", () => {
    test("should calculate high risk with 3 positive criteria", async ({
      page,
    }) => {
      // Active cancer (+1) + leg swelling (+1) + calf swelling (+1) = 3 pts
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="leg_swelling"]').click();
      await page.locator('button[id="calf_swelling"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("3 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("High");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Likely");
    });

    test("should calculate max score with all positive criteria selected", async ({
      page,
    }) => {
      // All 9 positive criteria = 9 pts (not clicking alternative diagnosis)
      const switches = page.locator("button[role='switch']");
      const count = await switches.count();

      // Click all except the last one (alternative diagnosis)
      for (let i = 0; i < count - 1; i++) {
        await switches.nth(i).click();
      }

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("9 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("High");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Likely");
    });

    test("should calculate 7 points with all criteria including alternative diagnosis", async ({
      page,
    }) => {
      // All 10 criteria: 9 positive - 2 = 7 pts
      const switches = page.locator("button[role='switch']");
      const count = await switches.count();

      for (let i = 0; i < count; i++) {
        await switches.nth(i).click();
      }

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("7 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("High");
    });
  });

  test.describe("2-Tier Risk Classification", () => {
    test("should show DVT Unlikely for score < 2", async ({ page }) => {
      // Score of 1: single criterion
      await page.locator('button[id="tenderness_deep_veins"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("1 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Unlikely");
    });

    test("should show DVT Likely for score >= 2", async ({ page }) => {
      // Score of 2: two criteria
      await page.locator('button[id="previous_dvt"]').click();
      await page.locator('button[id="collateral_veins"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("2 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Likely");
    });
  });

  test.describe("Management Recommendations", () => {
    test("should recommend D-dimer for DVT Unlikely", async ({ page }) => {
      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Recommendation:')",
        ),
      ).toContainText("D-dimer");
    });

    test("should recommend ultrasound for DVT Likely", async ({ page }) => {
      // Score of 2: two criteria
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="paralysis_paresis"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Recommendation:')",
        ),
      ).toContainText("ultrasound");
    });
  });

  test.describe("Clinical Notes", () => {
    test("should display note about negative score", async ({ page }) => {
      await page.locator('button[id="alternative_diagnosis"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Clinical Notes:')",
        ),
      ).toContainText("Negative score");
    });

    test("high score does not prescribe anticoagulation from uncollected treatment inputs", async ({
      page,
    }) => {
      // Get to score of 3+
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="leg_swelling"]').click();
      await page.locator('button[id="calf_swelling"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Decision boundary:')",
        ),
      ).toContainText("does not issue start/stop or dosing instructions");
      await expect(page.getByRole("status", { name: "Calculator results" })).not.toContainText("empiric anticoagulation");
    });

    test("should display note about prior DVT", async ({ page }) => {
      await page.locator('button[id="previous_dvt"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Clinical Notes:')",
        ),
      ).toContainText("Prior DVT");
    });

    test("should display note about cancer-associated thrombosis", async ({
      page,
    }) => {
      await page.locator('button[id="active_cancer"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Clinical Notes:')",
        ),
      ).toContainText("Cancer-associated presentations");
    });

    test("should display common alternatives when alternative diagnosis selected", async ({
      page,
    }) => {
      await page.locator('button[id="alternative_diagnosis"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Common Alternatives:')",
        ),
      ).toContainText("Baker's cyst");
    });
  });

  test.describe("Score Breakdown", () => {
    test("should show no risk factors message when nothing selected", async ({
      page,
    }) => {
      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Score Breakdown:')",
        ),
      ).toContainText("No positive findings selected");
    });

    test("should show breakdown of selected criteria", async ({ page }) => {
      await page.locator('button[id="active_cancer"]').click();
      await page.locator('button[id="leg_swelling"]').click();

      await page.click("button:has-text('Calculate')");

      const breakdown = page.locator(
        "section[aria-live='polite'] > div:has-text('Score Breakdown:')",
      );
      await expect(breakdown).toContainText("Active cancer: +1");
      await expect(breakdown).toContainText("Entire leg swollen: +1");
    });
  });

  test.describe("Edge Cases", () => {
    test("should handle toggling criteria on and off", async ({ page }) => {
      const switchButton = page.locator('button[id="active_cancer"]');

      // Toggle on
      await switchButton.click();
      await page.click("button:has-text('Calculate')");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("1 points");

      // Toggle off
      await switchButton.click();
      await page.click("button:has-text('Calculate')");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("0 points");
    });

    test("should calculate correctly at 2-tier boundary (score = 2)", async ({
      page,
    }) => {
      // Exactly 2 points - should be DVT Likely (boundary is >= 2)
      await page.locator('button[id="bedridden_surgery"]').click();
      await page.locator('button[id="tenderness_deep_veins"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("2 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('2-Tier Assessment')",
        ),
      ).toContainText("DVT Likely");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("Moderate");
    });

    test("should calculate correctly at 3-tier moderate/high boundary (score = 3)", async ({
      page,
    }) => {
      // Exactly 3 points - should be High Probability
      await page.locator('button[id="bedridden_surgery"]').click();
      await page.locator('button[id="tenderness_deep_veins"]').click();
      await page.locator('button[id="pitting_edema"]').click();

      await page.click("button:has-text('Calculate')");

      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('Wells Score:')",
        ),
      ).toContainText("3 points");
      await expect(
        page.locator(
          "section[aria-live='polite'] > div:has-text('3-Tier Assessment:')",
        ),
      ).toContainText("High");
    });
  });

  test.describe("References", () => {
    test("should display Wells DVT references", async ({ page }) => {
      // Use the heading role to avoid matching the "Show N more references" button
      await expect(
        page.getByRole("heading", { name: "References" }),
      ).toBeVisible();
      await expect(page.locator("a[href*='doi.org']").first()).toBeVisible();
    });
  });
});
