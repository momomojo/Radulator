import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

const report = (page) =>
  page.locator('div[role="status"][aria-atomic="false"]');
const download = (page) =>
  page.getByRole("button", { name: "Download Results as CSV", exact: true });
const calculate = (page) =>
  page.getByRole("button", { name: "Calculate", exact: true }).click();
const nativeState = (field) =>
  field.evaluate((input) => ({ value: input.value, bad: input.validity.badInput }));
const technicalArmVerdict = /Cannulation Success|✓ Successful|✗ Failed/;

async function expectHistoricalComparisonReport(page, statuses) {
  const current = report(page);
  await expect(current.getByText("Historical epinephrine comparison", { exact: true })).toBeVisible();
  for (const [status, count] of Object.entries(statuses)) {
    await expect(current.getByText(status, { exact: true })).toHaveCount(count);
  }
  await expect(current).toContainText("day 2 of dexamethasone administration");
  await expect(current).toContainText("Numerical comparison only");
  await expect(current).toContainText("does not establish cannulation");
  await expect(current).not.toContainText(technicalArmVerdict);
}

function expectHistoricalComparisonCsv(csv, statuses) {
  for (const [side, status] of Object.entries(statuses)) {
    expect(csv).toContain(`${side} epinephrine comparison,${status}`);
  }
  expect(csv).toContain("day 2 of dexamethasone administration");
  expect(csv).toContain("Numerical comparison only");
  expect(csv).toContain("does not establish cannulation");
  expect(csv).not.toMatch(technicalArmVerdict);
}

test.describe("AVS cortisol current-input report ownership", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Adrenal Vein Sampling – Cortisol");
    for (const [name, value] of [
      ["Infrarenal IVC cortisol", "10"],
      ["Infrarenal IVC epinephrine", "100"],
      ["Left adrenal vein sample 1 cortisol", "100"],
      ["Left adrenal vein sample 1 epinephrine", "1000"],
      ["Right adrenal vein sample 1 cortisol", "20"],
      ["Right adrenal vein sample 1 epinephrine", "1000"],
    ])
      await page.getByRole("spinbutton", { name, exact: true }).fill(value);
  });

  test("deleting a reported draw keeps the field empty until replacement", async ({
    page,
  }) => {
    const left = page.getByLabel("Left adrenal vein sample 1 cortisol", {
      exact: true,
    });
    const confirm = page.locator("#avs-cortisol-protocol");
    await page.getByLabel("Side of Nodule").selectOption("Bilateral");
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Criteria met for a LEFT");

    await left.click({ clickCount: 3 });
    await left.press("Backspace");
    await expect(left).toHaveValue("");
    await expect(confirm).not.toBeChecked();
    await expect(report(page)).toHaveCount(0);
    await expect(download(page)).toHaveCount(0);

    await left.press("3");
    await expect(left).toHaveValue("3");
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Unilateral criteria not met");
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv).toContain("Left 1,—,3,1000,900.00,Included");
    expect(csv).toContain("Unilateral criteria not met");
  });

  const edits = {
    "peripheral cortisol": (page) =>
      page.getByLabel("Infrarenal IVC cortisol", { exact: true }).fill("20"),
    "peripheral epinephrine": (page) =>
      page
        .getByLabel("Infrarenal IVC epinephrine", { exact: true })
        .fill("200"),
    "adrenal cortisol": (page) =>
      page
        .getByLabel("Right adrenal vein sample 1 cortisol", { exact: true })
        .fill("200"),
    "adrenal epinephrine": (page) =>
      page
        .getByLabel("Left adrenal vein sample 1 epinephrine", { exact: true })
        .fill("2000"),
    "cortisol units": async (page) => {
      let warningType;
      let warningMessage;
      page.once("dialog", async (warning) => {
        warningType = warning.type();
        warningMessage = warning.message();
        await warning.accept();
      });
      await page
        .getByLabel("Cortisol Units", { exact: true })
        .selectOption("nmol/L");
      expect(warningType).toBe("confirm");
      expect(warningMessage).toMatch(
        /cortisol units to nmol\/L.*clear every cortisol reading/i,
      );
    },
    initials: (page) =>
      page.getByLabel("Patient Initials", { exact: true }).fill("SYNTHETIC"),
    "procedure date": (page) =>
      page.getByLabel("Date of Procedure", { exact: true }).fill("2026-09-08"),
    "nodule side": (page) =>
      page.getByLabel("Side of Nodule", { exact: true }).selectOption("Left"),
    "sample time": (page) =>
      page
        .getByLabel("Left adrenal vein sample 1 time drawn", { exact: true })
        .fill("10:00"),
  };
  for (const [name, edit] of Object.entries(edits))
    test(`${name} withdraws old report and export`, async ({ page }) => {
      await calculate(page);
      await expect(download(page)).toBeVisible();
      await edit(page);
      await expect(report(page)).toHaveCount(0);
      await expect(download(page)).toHaveCount(0);
    });

  for (const side of ["Left", "Right"])
    for (const action of ["add", "remove"]) {
      test(`${side} sample ${action} withdraws report and preserves remaining inputs`, async ({
        page,
      }) => {
        const add = page.getByRole("button", {
          name: `+ Add ${side} Sample`,
          exact: true,
        });
        if (action === "remove") await add.click();
        await calculate(page);
        await expect(download(page)).toBeVisible();
        if (action === "add") await add.click();
        else
          await page
            .getByRole("button", {
              name: `Remove ${side.toLowerCase()} adrenal vein sample 2`,
              exact: true,
            })
            .click();
        await expect(report(page)).toHaveCount(0);
        await expect(download(page)).toHaveCount(0);
        await expect(
          page.getByLabel(`${side} adrenal vein sample 1 cortisol`, {
            exact: true,
          }),
        ).toHaveValue(side === "Left" ? "100" : "20");
      });
    }

  test("keeps an unfinished draw after removing a different draw", async ({
    page,
  }) => {
    await page.getByLabel("Side of Nodule", { exact: true }).selectOption("Bilateral");
    const confirm = page.getByRole("checkbox", { name: /ACTH-independent/ });
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Criteria met for a LEFT");

    const add = page.getByRole("button", {
      name: "+ Add Right Sample",
      exact: true,
    });
    await add.click();
    await add.click();
    const unfinished = page.getByLabel(
      "Right adrenal vein sample 3 cortisol",
      { exact: true },
    );
    await unfinished.pressSequentially("82e");
    await unfinished.blur();
    expect(await nativeState(unfinished)).toMatchObject({ bad: true });

    await page
      .getByRole("button", {
        name: "Remove right adrenal vein sample 2",
        exact: true,
      })
      .click();
    const survivor = page.getByLabel("Right adrenal vein sample 2 cortisol", {
      exact: true,
    });
    expect(await nativeState(survivor)).toMatchObject({ bad: true });

    await confirm.check();
    await calculate(page);
    await expect(report(page).getByRole("alert")).toContainText(
      "Right adrenal vein sample 2 cortisol",
    );
    await expect(survivor).toBeFocused();
    await expect(confirm).not.toBeChecked();
    await expect(download(page)).toHaveCount(0);

    await survivor.fill("82");
    await page
      .getByLabel("Right adrenal vein sample 2 epinephrine", { exact: true })
      .fill("1200");
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Descriptive means only");
    await expect(download(page)).toBeVisible();

    await page
      .getByRole("button", {
        name: "Remove right adrenal vein sample 2",
        exact: true,
      })
      .click();
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Criteria met for a LEFT");
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv).not.toContain("Right 2,");
  });

  test("recalculation and actual CSV use the edited concentrations", async ({
    page,
  }) => {
    await calculate(page);
    await expect(report(page)).toContainText(
      /CLR \(Side-to-side Ratio\):\s*5\.000/,
    );
    await page
      .getByLabel("Right adrenal vein sample 1 cortisol", { exact: true })
      .fill("200");
    await expect(download(page)).toHaveCount(0);
    await calculate(page);
    await expect(report(page)).toContainText(
      /CLR \(Side-to-side Ratio\):\s*2\.000/,
    );
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv).toContain("Right AV/PV Ratio:,20.000");
    expect(csv).toContain(
      "Side-to-side Cortisol Lateralization Ratio (CLR):,2.000",
    );
    await page.getByLabel("Patient Initials", { exact: true }).focus();
    await expect(report(page)).toBeVisible();
    await expect(download(page)).toBeVisible();
  });

  test.describe("mobile report recovery", () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test("keyboard recalculation replaces the stale ratio without horizontal overflow", async ({
      page,
    }, testInfo) => {
      const button = page.getByRole("button", {
        name: "Calculate",
        exact: true,
      });
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(report(page)).toContainText(
        /CLR \(Side-to-side Ratio\):\s*5\.000/,
      );
      await page
        .getByLabel("Right adrenal vein sample 1 cortisol", { exact: true })
        .fill("200");
      await expect(report(page)).toHaveCount(0);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(report(page)).toContainText(
        /CLR \(Side-to-side Ratio\):\s*2\.000/,
      );
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await report(page).screenshot({
        path: testInfo.outputPath("avs-cortisol-mobile-report.png"),
      });
    });
  });
});

test.describe("Cortisol sampling prerequisites and numerical report", () => {
  const controls = [
    "Infrarenal IVC cortisol",
    "Infrarenal IVC epinephrine",
    "Left adrenal vein sample 1 cortisol",
    "Left adrenal vein sample 1 epinephrine",
    "Right adrenal vein sample 1 cortisol",
    "Right adrenal vein sample 1 epinephrine",
    "Suprarenal IVC cortisol",
    "Suprarenal IVC epinephrine",
  ];
  async function enter(page, data) {
    await navigateToCalculator(page, "Adrenal Vein Sampling – Cortisol");
    for (const [index, value] of data.entries()) {
      await page
        .getByLabel(controls[index], { exact: true })
        .fill(String(value));
    }
    await calculate(page);
    await expect(report(page)).toBeVisible();
    await expect(report(page)).not.toContainText(technicalArmVerdict);
    await expect(report(page)).not.toContainText(
      /Infinity|\bNaN\b|adenoma on|hyperplasia/i,
    );
  }

  test("reviewer case stays numerical when a left nodule is unconfirmed", async ({
    page,
  }) => {
    await enter(page, [10, 10, 80, 111, 20, 150]);
    await page.getByLabel("Side of Nodule", { exact: true }).selectOption("Left");
    await calculate(page);
    await expectHistoricalComparisonReport(page, {
      "Above historical cutoff": 2,
    });
    await expect(report(page)).toContainText("Descriptive ratios only");
    await expect(report(page)).not.toContainText(/predominant cortisol|criteria not met/i);

    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expectHistoricalComparisonCsv(csv, {
      Left: "Above historical cutoff",
      Right: "Above historical cutoff",
    });
    expect(csv).toContain("Descriptive ratios only");
    expect(csv).not.toMatch(/predominant cortisol|criteria not met/i);
  });

  test("reviewer case keeps the confirmed bilateral pattern", async ({ page }) => {
    await enter(page, [10, 10, 80, 111, 20, 150]);
    await page.getByLabel("Side of Nodule", { exact: true }).selectOption("Bilateral");
    const confirm = page.getByRole("checkbox", { name: /ACTH-independent/ });
    await expect(confirm).toHaveAccessibleName(/day 2 of dexamethasone administration/i);
    await expect(confirm).toHaveAccessibleName(/Young et al\./i);
    await expect(confirm).toHaveAccessibleName(/paired .* samples timed/i);
    await confirm.check();
    await calculate(page);
    await expectHistoricalComparisonReport(page, {
      "Above historical cutoff": 2,
    });
    await expect(report(page)).toContainText("Criteria met for a LEFT");

    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expectHistoricalComparisonCsv(csv, {
      Left: "Above historical cutoff",
      Right: "Above historical cutoff",
    });
    expect(csv).toContain("Criteria met for a LEFT");
  });

  test("below-cutoff arm is explicit on screen and in CSV", async ({ page }) => {
    await enter(page, [10, 50, 100, 150, 30, 200]);
    await expectHistoricalComparisonReport(page, {
      "No draw above historical cutoff": 1,
      "Above historical cutoff": 1,
    });
    await expect(report(page)).toContainText(
      "Left has no draw above the historical epinephrine cutoff. No bilateral comparison. Assess sampling quality.",
    );

    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expectHistoricalComparisonCsv(csv, {
      Left: "No draw above historical cutoff",
      Right: "Above historical cutoff",
    });
    expect(csv).toContain(
      "Left 1,—,100,150,100.00,Excluded",
    );
    expect(csv).toContain(
      "Right 1,—,30,200,150.00,Included",
    );
    expect(csv).toContain(
      "Left has no draw above the historical epinephrine cutoff. No bilateral comparison. Assess sampling quality.",
    );
  });

  for (const [why, input] of [
    ["missing peripheral epinephrine", [10, "", 100, 150, 20, 150]],
    ["zero adrenal cortisol", [10, 100, 100, 300, 0, 300]],
    ["negative peripheral cortisol", [-10, 100, 100, 300, 20, 300]],
    ["unmatched IVC sites", ["", 100, 100, 300, 20, 300, 10, ""]],
    ["overflow", ["1e-300", 100, "1e308", 300, 20, 300]],
  ])
    test(why + " requires clarification", async ({ page }) => {
      await enter(page, input);
      await expect(report(page).getByRole("alert")).toBeVisible();
      await expect(download(page)).toHaveCount(0);
    });

  test("no automatic right dominance when the numerical ratios match", async ({
    page,
  }) => {
    await enter(page, [10, 10, 100, 200, 100, 500]);
    await expect(report(page)).toContainText("No higher side");
    await expect(report(page)).toContainText("CLR (Side-to-side Ratio): 1.000");
  });

  test("a partial or time-only row is never silently dropped", async ({
    page,
  }) => {
    await enter(page, [10, 10, 100, 200, 100, 500]);
    await page
      .getByRole("button", { name: "+ Add Left Sample", exact: true })
      .click();
    await page
      .getByLabel("Left adrenal vein sample 2 time drawn", { exact: true })
      .fill("10:00");
    await calculate(page);
    await expect(report(page)).toContainText("Left sample 2");
    await expect(download(page)).toHaveCount(0);
    await page
      .getByLabel("Left adrenal vein sample 2 cortisol", { exact: true })
      .fill("120");
    await calculate(page);
    await expect(download(page)).toHaveCount(0);
  });

  test("an unfinished number in an optional draw withdraws and blocks interpretation", async ({
    page,
  }) => {
    await enter(page, [10, 10, 80, 150, 20, 150]);
    await page.getByRole("button", { name: "+ Add Left Sample" }).click();
    await page.getByLabel("Side of Nodule").selectOption("Bilateral");
    const confirm = page.getByRole("checkbox", { name: /ACTH-independent/ });
    await confirm.check();
    await calculate(page);
    await expect(report(page)).toContainText("Criteria met for a LEFT");

    const extra = page.getByLabel("Left adrenal vein sample 2 cortisol");
    await extra.press(".");
    await expect(confirm).not.toBeChecked();
    await expect(report(page)).toHaveCount(0);
    await expect(download(page)).toHaveCount(0);
    await confirm.check();
    await calculate(page);
    await expect(report(page).getByRole("alert")).toContainText(
      "Left adrenal vein sample 2 cortisol",
    );
    await expect(extra).toBeFocused();
    await expect(confirm).not.toBeChecked();
    await expect(download(page)).toHaveCount(0);

    await extra.fill("40.5");
    await page.getByLabel("Left adrenal vein sample 2 epinephrine").fill("200");
    await calculate(page);
    await expect(report(page)).toContainText("Left AV/PV Cortisol Ratio: 6.025");
    await expect(report(page)).toContainText("Descriptive means only");
    await expect(download(page)).toBeVisible();
  });

  for (const [label, value, exported] of [
    ["Left adrenal vein sample 1 time drawn", "09:15", "Left 1,09:15,80,150"],
    ["Date of Procedure", "2026-09-08", "Procedure date,2026-09-08"],
  ]) {
    test(`an incomplete ${label} withdraws confirmation and blocks export`, async ({
      page,
    }) => {
      await enter(page, [10, 10, 80, 150, 20, 150]);
      await page.getByLabel("Side of Nodule").selectOption("Bilateral");
      const confirm = page.getByRole("checkbox", { name: /ACTH-independent/ });
      await confirm.check();
      await calculate(page);
      await expect(report(page)).toContainText("Criteria met for a LEFT");

      const field = page.getByLabel(label, { exact: true });
      await field.press("1");
      await expect(confirm).not.toBeChecked();
      await expect(report(page)).toHaveCount(0);
      await expect(download(page)).toHaveCount(0);
      await confirm.check();
      await calculate(page);
      await expect(report(page).getByRole("alert")).toContainText(label);
      await expect(field).toBeFocused();
      await expect(confirm).not.toBeChecked();
      await expect(download(page)).toHaveCount(0);

      await field.press("Backspace");
      await expect(report(page)).toHaveCount(0);
      await calculate(page);
      await expect(report(page)).toContainText("Descriptive ratios only");
      await field.fill(value);
      await confirm.check();
      await calculate(page);
      await expect(report(page)).toContainText("Criteria met for a LEFT");
      const pending = page.waitForEvent("download");
      await download(page).click();
      const csv = await readFile(await (await pending).path(), "utf8");
      expect(csv).toContain(exported);
    });
  }

  test("an excluded draw is documented but not averaged on screen or in the actual CSV", async ({
    page,
  }) => {
    await enter(page, [10, 50, 100, 150, 30, 151]);
    await expect(report(page)).toContainText("N/A");
    await page
      .getByRole("button", { name: "+ Add Left Sample", exact: true })
      .click();
    await page
      .getByLabel("Left adrenal vein sample 2 time drawn", { exact: true })
      .fill("10:10");
    await page
      .getByLabel("Left adrenal vein sample 2 cortisol", { exact: true })
      .fill("80");
    await page
      .getByLabel("Left adrenal vein sample 2 epinephrine", { exact: true })
      .fill("155");
    await calculate(page);
    await expect(report(page)).toContainText(
      "Left AV/PV Cortisol Ratio: 8.000",
    );
    await expect(report(page)).toContainText("Left 1");
    const pending = page.waitForEvent("download");
    await download(page).click();
    const file = await readFile(await (await pending).path(), "utf8");
    expect(file).toContain("Left AV/PV Ratio:,8.000");
    expect(file).toContain("Left 1,—,100,150,100.00,Excluded");
    expect(file).toContain("Left 2,10:10,80,155,105.00,Included");
    expect(file).toContain("Infrarenal IVC");
    expect(file).not.toMatch(/Infinity|\bNaN\b|adenoma on|hyperplasia/);
  });
  test("report ratios but withhold interpretation outside the bilateral protocol", async ({
    page,
  }) => {
    await enter(page, [10, 10, 80, 111, 20, 150]);
    const side = page.getByLabel("Side of Nodule", { exact: true });
    for (const choice of ["", "Right", "Left", "Bilateral"]) {
      if (choice) {
        await side.selectOption(choice);
        await expect(report(page)).toHaveCount(0);
        await calculate(page);
      }
      await expectHistoricalComparisonReport(page, {
        "Above historical cutoff": 2,
      });
      await expect(report(page)).toContainText(
        "CLR (Side-to-side Ratio): 4.000",
      );
      await expect(report(page)).toContainText("Descriptive ratios only");
      await expect(report(page)).not.toContainText(
        /predominant cortisol|criteria not met/i,
      );
      const pending = page.waitForEvent("download");
      await download(page).click();
      const csv = await readFile(await (await pending).path(), "utf8");
      expectHistoricalComparisonCsv(csv, {
        Left: "Above historical cutoff",
        Right: "Above historical cutoff",
      });
      expect(csv).toContain("Descriptive ratios only");
      expect(csv).not.toContain("dexamethasone suppression");
      expect(csv).not.toMatch(/predominant cortisol|criteria not met/i);
    }
    const confirm = page.getByRole("checkbox", { name: /ACTH-independent/ });
    await expect(confirm).toHaveAccessibleName(/AVS on day 2 of dexamethasone administration/i);
    await expect(confirm).toHaveAccessibleName(/Young et al\./i);
    await expect(confirm).toHaveAccessibleName(/paired .* samples timed/i);
    await confirm.check();
    await expect(download(page)).toHaveCount(0);
    await calculate(page);
    await expect(report(page)).toContainText("Criteria met for a LEFT");
    await page
      .getByLabel("Right adrenal vein sample 1 time drawn", { exact: true })
      .fill("17:20");
    await expect(confirm).not.toBeChecked();
    await expect(download(page)).toHaveCount(0);
    await calculate(page);
    await expect(report(page)).toContainText("Descriptive ratios only");
    await confirm.check();
    await page.getByRole("button", { name: "+ Add Left Sample" }).click();
    await expect(confirm).not.toBeChecked();
  });

  for (const [caseName, data, expected] of [
    [
      "epinephrine difference of exactly 100",
      [10, 28.02, 90, 128.02, 20, 150],
      "No draw above historical cutoff",
    ],
    [
      "higher side at exactly 6.5",
      [4.01, 20, 26.065, 140, 8, 140],
      "Unilateral criteria not met",
    ],
    [
      "opposite side at exactly 3.3",
      [4.01, 20, 40, 140, 13.233, 140],
      "Criteria met for a LEFT",
    ],
    [
      "CLR at exactly 2.3",
      [1.4, 20, 9.729, 140, 4.23, 140],
      "Criteria met for a LEFT",
    ],
    [
      "CLR just below 2.3",
      [1.4, 20, 9.72899, 140, 4.23, 140],
      "Unilateral criteria not met",
    ],
  ])
    test("decimal boundary for " + caseName, async ({ page }) => {
      await enter(page, data);
      await page
        .getByLabel("Side of Nodule", { exact: true })
        .selectOption("Bilateral");
      await page.getByRole("checkbox", { name: /ACTH-independent/ }).check();
      await calculate(page);
      await expect(report(page)).toContainText(expected);
    });

  test("a borderline CLR stays below the cutoff on screen and in CSV", async ({
    page,
  }) => {
    await enter(page, [10, 20, "68.99999999999999", 140, 30, 140]);
    await page.getByLabel("Side of Nodule").selectOption("Bilateral");
    await page.locator("#avs-cortisol-protocol").check();
    await calculate(page);
    await expect(report(page)).toContainText("<2.300");
    await expect(report(page)).toContainText("Unilateral criteria not met");
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv).toContain("Ratio (CLR):,<2.300");
    expect(csv).toContain("Unilateral criteria not met");
  });

  test("uses exact epinephrine delta in the UI and CSV at 100 pg/mL", async ({
    page,
  }) => {
    await enter(page, [10, 924.13, 80, 1024.13, 20, 1500]);
    await expectHistoricalComparisonReport(page, {
      "No draw above historical cutoff": 1,
      "Above historical cutoff": 1,
    });
    await expect(report(page)).toContainText(
      "Left has no draw above the historical epinephrine cutoff. No bilateral comparison. Assess sampling quality.",
    );
    await expect(report(page)).toContainText(
      "Left 1 (—) · Cortisol 80 µg/dL, epinephrine 1024.13 pg/mL, Δ 100.00 pg/mL · Excluded",
    );
    await expect(report(page)).toContainText(
      "Right 1 (—) · Cortisol 20 µg/dL, epinephrine 1500 pg/mL, Δ 575.87 pg/mL · Included",
    );
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expectHistoricalComparisonCsv(csv, {
      Left: "No draw above historical cutoff",
      Right: "Above historical cutoff",
    });
    expect(csv).toContain("Left 1,—,80,1024.13,100.00,Excluded");
    expect(csv).toContain("Right 1,—,20,1500,575.87,Included");
  });

  test("warns before clearing the only unfinished reading for a unit change", async ({ page }) => {
    await navigateToCalculator(page, "Adrenal Vein Sampling – Cortisol");
    const field = page.getByLabel("Infrarenal IVC cortisol", { exact: true });
    await field.pressSequentially("11e");
    const units = page.getByLabel("Cortisol Units", { exact: true });
    page.once("dialog", (dialog) => dialog.dismiss());
    await units.selectOption("nmol/L");
    await expect(units).toHaveValue("µg/dL");
    await expect.poll(() => field.evaluate((input) => input.validity.badInput)).toBe(true);
    page.once("dialog", (dialog) => dialog.accept());
    await units.selectOption("nmol/L");
    await expect(units).toHaveValue("nmol/L");
    await expect(field).toHaveValue("");
    await expect.poll(() => field.evaluate((input) => input.validity.badInput)).toBe(false);
  });

  test("requires explicit analyte-only clearing before changing cortisol units", async ({
    page,
  }) => {
    await navigateToCalculator(page, "Adrenal Vein Sampling – Cortisol");
    const values = [
      ["Infrarenal IVC cortisol", "10"],
      ["Infrarenal IVC epinephrine", "10"],
      ["Left adrenal vein sample 1 cortisol", "80"],
      ["Left adrenal vein sample 1 epinephrine", "150"],
      ["Right adrenal vein sample 1 cortisol", "20"],
      ["Right adrenal vein sample 1 epinephrine", "150"],
    ];
    for (const [name, value] of values)
      await page.getByRole("spinbutton", { name, exact: true }).fill(value);
    await page.getByRole("button", { name: "+ Add Left Sample", exact: true }).click();
    await page
      .getByLabel("Left adrenal vein sample 2 cortisol", { exact: true })
      .fill("120");
    await page
      .getByLabel("Left adrenal vein sample 2 epinephrine", { exact: true })
      .fill("200");
    await calculate(page);
    await expect(download(page)).toBeVisible();

    const units = page.getByLabel("Cortisol Units", { exact: true });
    page.once("dialog", async (dialog) => {
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toMatch(/clear every cortisol reading/i);
      await dialog.dismiss();
    });
    await units.selectOption("nmol/L");
    await expect(units).toHaveValue("µg/dL");
    await expect(
      page.getByLabel("Infrarenal IVC cortisol", { exact: true }),
    ).toHaveValue("10");
    await expect(download(page)).toBeVisible();

    page.once("dialog", async (dialog) => dialog.accept());
    await units.selectOption("nmol/L");
    await expect(units).toHaveValue("nmol/L");
    for (const name of [
      "Infrarenal IVC cortisol",
      "Left adrenal vein sample 1 cortisol",
      "Left adrenal vein sample 2 cortisol",
      "Right adrenal vein sample 1 cortisol",
    ])
      await expect(page.getByLabel(name, { exact: true })).toHaveValue("");
    for (const [name, value] of [
      ["Infrarenal IVC epinephrine", "10"],
      ["Left adrenal vein sample 1 epinephrine", "150"],
      ["Left adrenal vein sample 2 epinephrine", "200"],
      ["Right adrenal vein sample 1 epinephrine", "150"],
    ])
      await expect(page.getByLabel(name, { exact: true })).toHaveValue(value);
    await expect(report(page)).toHaveCount(0);
    await expect(download(page)).toHaveCount(0);
  });

  test("accepted cortisol unit reset remounts malformed draw inputs", async ({
    page,
  }) => {
    await navigateToCalculator(page, "Adrenal Vein Sampling – Cortisol");
    const target = page.getByLabel("Left adrenal vein sample 1 cortisol", {
      exact: true,
    });
    await target.pressSequentially("115e");
    expect(await nativeState(target)).toMatchObject({ bad: true });

    const units = page.getByLabel("Cortisol Units", { exact: true });
    page.once("dialog", async (dialog) => {
      expect(dialog.type()).toBe("confirm");
      await dialog.accept();
    });
    await units.selectOption("nmol/L");
    await expect(units).toHaveValue("nmol/L");
    expect(await nativeState(target)).toEqual({ value: "", bad: false });

    await target.press("End");
    await target.press("0");
    expect(await nativeState(target)).toEqual({ value: "0", bad: false });
  });

  test("descriptive mean of multiple qualifying draws cannot assert unilateral secretion", async ({
    page,
  }) => {
    await enter(page, [10, 10, 120, 200, 20, 200]);
    await page
      .getByRole("button", { name: "+ Add Left Sample", exact: true })
      .click();
    await page
      .getByLabel("Left adrenal vein sample 2 cortisol", { exact: true })
      .fill("40");
    await page
      .getByLabel("Left adrenal vein sample 2 epinephrine", { exact: true })
      .fill("180");
    await calculate(page);
    await expect(report(page)).toContainText(
      "Left AV/PV Cortisol Ratio: 8.000",
    );
    await expect(report(page)).toContainText("Descriptive means only");
    await expect(report(page)).not.toContainText("Criteria met for a LEFT");
    const pending = page.waitForEvent("download");
    await download(page).click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv).toContain("Descriptive means only");
    expect(csv).toContain("Ratio (CLR):,N/A");
  });
});
