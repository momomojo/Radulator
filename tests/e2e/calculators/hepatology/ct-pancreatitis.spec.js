import { test, expect } from "@playwright/test";
import {
  navigateToCalculator,
  verifyThemeConsistency,
} from "../../../helpers/calculator-test-helper.js";

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "CT Severity Index (CTSI)");
  await expect(page.getByTestId("calculator-title").first()).toContainText(
    "CT Severity Index (CTSI)",
  );
});

async function calculate(page, values) {
  for (const [name, value] of Object.entries(values)) {
    await page.locator(`#${name}-${value}`).check();
  }
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return page.getByRole("status", { name: "Calculator results" });
}

test("the two published scoring systems and their input definitions are visible", async ({
  page,
}) => {
  const info = page.getByTestId("calculator-info");
  await expect(info).toContainText("Original CTSI");
  await expect(info).toContainText("Modified CTSI");
  await expect(info).toContainText("exactly 30%");
  await expect(
    page
      .getByRole("radiogroup", { name: "Balthazar CT grade" })
      .getByRole("radio"),
  ).toHaveCount(6);
  await expect(
    page.getByRole("radio", { name: "Over 30% through 50%" }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /^Peripancreatic fat necrosis/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /Grade D .*phlegmon/i }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /Exactly 30%.*Ortiz Morales/ }),
  ).toBeVisible();
  await expect(page.getByText(/Include pleural effusion/)).toBeVisible();
  const refs = page.locator("section.references-section");
  const more = refs.getByRole("button", { name: /more reference/ });
  if (await more.isVisible()) await more.click();
  for (const text of [
    "Balthazar EJ",
    "Mortele KJ",
    "Ortiz Morales",
    "Banks PA",
  ]) {
    await expect(
      refs.getByRole("link").filter({ hasText: text }).first(),
    ).toBeVisible();
  }
  await verifyThemeConsistency(page);
});

// Ortiz Morales et al., Radiología 2019, Tables 5–6, p. 460.
// Grade E does not establish the presence of a collection if based on gas alone.
const cases = [
  ["A", "none", "normal", "none", "0/10 Mild", "0/10 Mild"],
  ["B", "under30", "abnormal", "none", "3/10 Mild", "4/10 Moderate"],
  ["C", "under30", "abnormal", "one_or_more", "4/10 Moderate", "6/10 Moderate"],
  ["C", "exact30", "abnormal", "none", "6/10 Moderate", "4/10 Moderate"],
  ["C", "through50", "abnormal", "one_or_more", "6/10 Moderate", "8/10 Severe"],
  ["C", "none", "fat_necrosis", "none", "2/10 Mild", "4/10 Moderate"],
  ["B", "none", "intrapancreatic", "none", "1/10 Mild", "4/10 Moderate"],
  [
    "D_phlegmon",
    "through50",
    "abnormal",
    "none",
    "7/10 Severe",
    "6/10 Moderate",
  ],
  ["D_phlegmon", "none", "fat_necrosis", "none", "3/10 Mild", "4/10 Moderate"],
  ["D", "none", "collection", "none", "3/10 Mild", "4/10 Moderate"],
  ["D", "under30", "collection", "none", "5/10 Moderate", "6/10 Moderate"],
  ["D", "through50", "collection", "none", "7/10 Severe", "8/10 Severe"],
  ["D", "over50", "collection", "none", "9/10 Severe", "8/10 Severe"],
  ["E", "none", "collection", "none", "4/10 Moderate", "4/10 Moderate"],
  ["E", "under30", "collection", "none", "6/10 Moderate", "6/10 Moderate"],
  ["E", "through50", "collection", "none", "8/10 Severe", "8/10 Severe"],
  ["E", "over50", "abnormal", "none", "10/10 Severe", "6/10 Moderate"],
  ["E", "over50", "collection", "one_or_more", "10/10 Severe", "10/10 Severe"],
];

for (const [
  grade,
  necrosis,
  inflammation,
  extra,
  original,
  modified,
] of cases) {
  test(`Grade ${grade}, ${necrosis}, ${inflammation}, ${extra}`, async ({
    page,
  }) => {
    const result = await calculate(page, {
      balthazar_grade: grade,
      necrosis_extent: necrosis,
      modified_inflammation: inflammation,
      extrapancreatic: extra,
    });
    await expect(result).toContainText(`CT Severity Index (CTSI): ${original}`);
    await expect(result).toContainText(`Modified CTSI: ${modified}`);
    if (necrosis === "exact30") {
      await expect(result).toContainText(
        /Ortiz Morales.*4 original.*2 modified/,
      );
    }
    if (grade === "D_phlegmon") {
      await expect(result).toContainText(/Grade D .*phlegmon/i);
    }
    await expect(result).toContainText(
      "Revised Atlanta clinical severity requires assessment",
    );
    await expect(result).not.toContainText(
      /persistent organ failure likely|Mortality Risk|admission|12\/10/,
    );
  });
}

test("reassessment clears previous results and missing data never imply no complications", async ({
  page,
}) => {
  const result = await calculate(page, {
    balthazar_grade: "D",
    necrosis_extent: "none",
  });
  await expect(result).toContainText("Modified CTSI: Not scored");
  await calculate(page, { modified_inflammation: "collection" });
  await expect(result).toContainText("Modified CTSI: Not scored");
  await calculate(page, { extrapancreatic: "one_or_more" });
  await expect(result).toContainText("Modified CTSI: 6/10 Moderate");
  await page.locator("#extrapancreatic-unknown").check();
  await expect(result).toBeHidden();
  await calculate(page, {});
  await expect(result).toContainText("Modified CTSI: Not scored");
  await expect(result).not.toContainText("6/10");
  await calculate(page, { balthazar_grade: "A" });
  await expect(result).toContainText("conflict");
  await expect(result).not.toContainText("/10");
});

test("incomplete or incompatible inputs do not assign a score", async ({
  page,
}) => {
  const result = await calculate(page, {});
  await expect(result).toContainText("Select a Balthazar");
  await calculate(page, { balthazar_grade: "A" });
  await expect(result).toContainText("assessable extent");
  await calculate(page, { necrosis_extent: "unknown" });
  await expect(result).not.toContainText("/10");
  await calculate(page, { necrosis_extent: "over50" });
  await expect(result).toContainText("Reconcile");
  await expect(result).not.toContainText("/10");
});

test("mobile timing advice flags early CT without prescribing a scan", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const result = await calculate(page, {
    balthazar_grade: "B",
    necrosis_extent: "none",
    timing: "early",
  });
  await expect(result).toContainText("Early CT may underestimate");
  await calculate(page, { timing: "middle" });
  await expect(result).toContainText("Early CT may underestimate");
  await calculate(page, { timing: "late" });
  await expect(result).not.toContainText(/Timing note|repeat CT/);
  await expect(result).toContainText("1/10 Mild");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("a peripancreatic collection cannot be scored as isolated intrapancreatic disease", async ({
  page,
}) => {
  const result = await calculate(page, {
    balthazar_grade: "B",
    necrosis_extent: "none",
    modified_inflammation: "intrapancreatic",
    extrapancreatic: "none",
  });
  await expect(result).toContainText("1/10 Mild");
  await calculate(page, { modified_inflammation: "collection" });
  await expect(result).toContainText("conflict");
  await expect(result).not.toContainText("/10");
  await calculate(page, { balthazar_grade: "D" });
  await expect(result).toContainText("3/10 Mild");
  await expect(result).toContainText("4/10 Moderate");
});
