import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";
import { checkMeasurementTransfers } from "../../../helpers/measurement-transfer.js";

const { testCases } = JSON.parse(
  readFileSync(
    new URL(
      "../../../fixtures/renal-nephrometry-test-cases.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const results = (page) =>
  page.getByRole("status", { name: "Calculator results" });

test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "RENAL Nephrometry Score");
});

async function calculate(page, inputs) {
  for (const [field, value] of Object.entries(inputs)) {
    if (field === "radius") await page.locator("#radius").fill(value);
    else await page.locator(`input[name="${field}"][value="${value}"]`).check();
  }
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  return results(page);
}

test("shows distinct intervals for extension and nearness, plus the correct hilar structure", async ({
  page,
}) => {
  await expect(
    page.getByRole("textbox", { name: /Maximum tumor diameter \(cm\)/ }),
  ).toBeVisible();
  const nearness = page.getByRole("radiogroup", {
    name: /collecting system or renal sinus \(mm\)/,
  });
  for (const name of [
    "7 mm or more",
    "More than 4 mm but less than 7 mm",
    "4 mm or less",
  ]) {
    await expect(
      nearness.getByRole("radio", { name, exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByRole("radio", {
      name: "More than 0% but less than 50% exophytic",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", {
      name: /entirely between the polar lines/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("radiogroup", { name: /main renal artery or vein/ }),
  ).toBeVisible();
  await expect(page.getByTestId("calculator-info")).toContainText("4–6");
  await expect(
    page.getByRole("button", { name: /Scoring table and examples/ }),
  ).toBeVisible();
  await expect(
    page.locator('a[href="https://pubmed.ncbi.nlm.nih.gov/19616235/"]'),
  ).toBeVisible();
});

// Kutikov et al., Table 1 (PMC3124570), and Leng et al., Fig. 2.
// Follow the visible imaging criteria, not the stored option values.
test("a polar crossing at half, just over half and across the axial renal midline", async ({
  page,
}) => {
  await expect(
    page.getByRole("radiogroup", { name: /kidney.s coronal plane/ }),
  ).toBeVisible();
  await expect(page.getByText(/medial rim of renal parenchyma/)).toBeVisible();
  await expect(page.getByText(/midline is halfway between/)).toBeVisible();
  await page.locator("#radius").fill("5");
  for (const name of [
    "At least 50% exophytic",
    "7 mm or more",
    "No predominant anterior or posterior position (x)",
    "No",
  ]) {
    await page.getByRole("radio", { name, exact: true }).check();
  }

  for (const [finding, criterion, score, l, complexity] of [
    [
      "51% inside",
      /More than 50% between the polar lines/,
      "7x", 3, "Moderate",
    ],
    [
      "50% inside, no midline crossing",
      /50% or less between the polar lines.*does not cross/,
      "6x", 2, "Low",
    ],
    [
      "50% inside with midline crossing",
      /or crosses the axial renal midline/,
      "7x", 3, "Moderate",
    ],
  ]) {
    await test.step(finding, async () => {
      await page.getByRole("radio", { name: criterion }).check();
      await page.getByRole("button", { name: "Calculate", exact: true }).click();
      await expect(results(page)).toContainText("Total Score: " + score);
      await expect(results(page)).toContainText("R 2, E 1, N 1, L " + l);
      await expect(results(page)).toContainText(complexity + " complexity");
      await expect(results(page)).toContainText(
        "No predominant anterior or posterior position (x)",
      );
    });
  }
});

for (const { id, inputs, expected } of testCases) {
  test(id, async ({ page }) => {
    const result = await calculate(page, inputs);
    const { R, E, N, L } = expected.scoreBreakdown;
    await expect(result).toContainText("Total Score: " + expected.totalScore);
    await expect(result).toContainText(expected.complexity);
    await expect(result).toContainText(`R ${R}, E ${E}, N ${N}, L ${L}`);
    await expect(result).toContainText(
      inputs.hilar === "yes"
        ? "Abuts the main renal artery or vein"
        : "Does not abut the main renal artery or vein",
    );
    await expect(result).toContainText("describes anatomy only");
    await expect(result).not.toContainText(
      /%|nephrectomy|success rate|fold higher/i,
    );
  });
}

const baseline = testCases[0].inputs;
for (const [field, message] of Object.entries({
  radius: "positive maximum tumor diameter",
  exophytic: "Select the exophytic",
  nearness: "Select the distance",
  anterior: "coronal plane",
  polar: "Select the location",
  hilar: "Confirm whether",
})) {
  test(`withholds score and actions if ${field} is missing`, async ({
    page,
  }) => {
    const input = { ...baseline };
    delete input[field];
    const result = await calculate(page, input);
    await expect(result).toContainText(message);
    await expect(result).not.toContainText(/Total Score|complexity/i);
    await expect(
      page.getByRole("button", { name: /Copy results|Print Results/ }),
    ).toHaveCount(0);
  });
}

test("a blank form never produces 0x", async ({ page }) => {
  const result = await calculate(page, {});
  await expect(result).toContainText("positive maximum tumor diameter");
  await expect(result).not.toContainText(/0x|complexity/i);
});

test("edits from valid to invalid clear the previous score and reset clears exam data on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 820 });
  const result = await calculate(page, baseline);
  await expect(result).toContainText("Total Score: 4a");
  for (const radius of ["0", "-1", ""]) {
    await calculate(page, { radius });
    await expect(result).toContainText("positive maximum tumor diameter");
    await expect(result).not.toContainText("4a");
    await expect(
      page.getByRole("button", { name: "Copy results" }),
    ).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(result).toBeHidden();
  await expect(page.locator("input:checked")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("holds a comma or unfinished decimal instead of crossing a diameter threshold", async ({
  page,
}) => {
  const radius = page.getByRole("textbox", {
    name: /Maximum tumor diameter \(cm\)/,
  });
  await expect(radius).toHaveAttribute("inputmode", "decimal");
  const report = await calculate(page, testCases[0].inputs);
  await expect(report).toContainText("Total Score: 4a");
  for (const raw of ["1,7", "4."]) {
    await radius.clear();
    await radius.pressSequentially(raw);
    await expect(radius).toHaveValue(raw);
    await expect(report).toHaveCount(0);
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await expect(report).toContainText("positive maximum tumor diameter");
    await expect(report).not.toContainText(/Total Score|complexity/i);
    await expect(page.getByRole("button", { name: /Copy results|Print Results/ })).toHaveCount(0);
  }

  await radius.fill("4.000");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(results(page)).toContainText("Total Score: 4a");
});

test("rejects multiline paste and drop for the tumor diameter measurement", async ({
  page,
}) => {
  await calculate(page, testCases[0].inputs);
  await checkMeasurementTransfers(page, ["radius"], "Total Score: 4a");
});
