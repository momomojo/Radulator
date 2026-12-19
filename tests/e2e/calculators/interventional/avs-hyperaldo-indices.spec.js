import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { navigateToCalculator } from "../../../helpers/calculator-test-helper.js";

const fields = [
  "infrarenal IVC aldosterone",
  "infrarenal IVC cortisol",
  "Left Adrenal Vein sample 1 aldosterone",
  "Left Adrenal Vein sample 1 cortisol",
  "Right Adrenal Vein sample 1 aldosterone",
  "Right Adrenal Vein sample 1 cortisol",
  "suprarenal IVC aldosterone",
  "suprarenal IVC cortisol",
];
const report = (page) =>
  page.locator('div[role="status"][aria-atomic="false"]');
async function fill(page, values, phase = "Post") {
  for (const [index, value] of values.entries()) {
    await page
      .getByLabel(phase + " " + fields[index], { exact: true })
      .fill(String(value));
  }
}
async function run(page) {
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  const result = report(page);
  await expect(result).toBeVisible();
  await expect(result).not.toContainText(
    /Infinity|\bNaN\b|adrenalectomy|surgery recommended/i,
  );
  return result;
}
async function csv(page) {
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Results as CSV" }).click();
  const data = await readFile(await (await file).path(), "utf8");
  expect(data).not.toMatch(/Infinity|\bNaN\b|adrenalectomy/);
  return data;
}
test.beforeEach(async ({ page }) => {
  await navigateToCalculator(page, "Adrenal Vein Sampling – Aldosterone");
});

// ANZ consensus §§4.1–4.2 and Endocrine Society 2025 Table 9.
// Values in ng/dL and µg/dL. Numerical asymmetry does not establish a diagnosis.
for (const [name, samples, expected] of [
  [
    "complete",
    [10, 10, 1000, 100, 100, 100],
    [
      "Left SI: 10.00",
      "Right SI: 10.00",
      "LI: 10.00",
      "CR: 1.00",
      "RASI: 10.00",
    ],
  ],
  [
    "blank peripheral aldosterone",
    ["", 10, 1000, 100, 100, 100],
    [
      "Left SI: 10.00",
      "Right SI: 10.00",
      "LI: 10.00",
      "CR: Unavailable",
      "RASI: Unavailable",
      "Peripheral aldosterone is missing",
    ],
  ],
  [
    "blank peripheral cortisol",
    [10, "", 1000, 100, 100, 100],
    [
      "Left SI: Unavailable",
      "Right SI: Unavailable",
      "LI: 10.00",
      "CR: Unavailable",
      "Peripheral cortisol is missing",
    ],
  ],
  [
    "zero right aldosterone",
    [10, 10, 1000, 100, 0, 100],
    [
      "Left SI: 10.00",
      "Right SI: 10.00",
      "LI: Unavailable",
      "Right adrenal aldosterone must be",
    ],
  ],
  [
    "negative left cortisol",
    [10, 10, 1000, -10, 100, 100],
    [
      "Left SI: Unavailable",
      "Right SI: 10.00",
      "LI: Unavailable",
      "Left adrenal cortisol must be",
    ],
  ],
  [
    "nonselective left",
    [10, 10, 1000, 10, 100, 100],
    [
      "Left SI: 1.00",
      "Right SI: 10.00",
      "LI: 100.00",
      "Lateralization assessment unavailable",
    ],
  ],
  [
    "equal adrenal ratios",
    [10, 10, 100, 100, 200, 200],
    ["LI: 1.00", "Equal adrenal A/C", "No unique higher side"],
  ],
  [
    "overflow",
    [10, 10, "1e308", "1e-300", 100, 100],
    ["LI: Unavailable", "outside the supported numerical range"],
  ],
  [
    "thresholds",
    [10, 10, 200, 50, 100, 100],
    ["Left SI: 5.00", "LI: 4.00", "ANZ", "Endocrine Society", "boundary"],
  ],
]) {
  test(name, async ({ page }) => {
    await fill(page, samples);
    const summary = await run(page);
    for (const value of expected) await expect(summary).toContainText(value);
    const exported = await csv(page);
    for (const value of expected) {
      const [key, result] = value.split(": ");
      if (result)
        expect(exported).toContain(
          (key === "LI" ? "Lateralization Index (LI)" : key) +
            ":," +
            result +
            ",",
        );
      else expect(exported).toContain(value);
    }
  });
}

test("a malformed optional IVC value invalidates the report until cleared", async ({
  page,
}) => {
  await fill(page, [10, 10, 400, 100, 100, 100]);
  const result = await run(page);
  const download = page.getByRole("button", { name: "Download Results as CSV" });
  const extra = page.getByLabel("Post suprarenal IVC cortisol", { exact: true });
  await expect(result).toContainText("LI: 4.00");
  await extra.press("-");
  await expect(result).toBeHidden();
  await expect(download).toBeHidden();
  await run(page);
  await expect(result.getByRole("alert")).toContainText(
    "Post suprarenal IVC cortisol",
  );
  await expect(result).not.toContainText("LI ≥4 met");
  await expect(download).toBeHidden();
  await extra.press("Backspace");
  await expect(await run(page)).toContainText("LI: 4.00");
  await expect(download).toBeVisible();
});

test("an incomplete exponent in a repeat draw cannot be exported as a blank", async ({
  page,
}) => {
  await fill(page, [10, 10, 400, 100, 100, 100]);
  await page
    .getByRole("button", { name: "Add Post Right Adrenal Vein sample" })
    .click();
  await page.getByLabel("Post Right draw for comparison").selectOption("0");
  const result = await run(page);
  await expect(result).toContainText("Right AV 2 is empty");
  const label = "Post Right Adrenal Vein sample 2 aldosterone";
  const repeat = page.getByLabel(label, { exact: true });
  await repeat.pressSequentially("1e");
  await expect(result).toBeHidden();
  await run(page);
  await expect(result.getByRole("alert")).toContainText(label);
  await expect(result).not.toContainText("LI ≥4 met");
  await expect(
    page.getByRole("button", { name: "Download Results as CSV" }),
  ).toBeHidden();
  await repeat.fill("100.25");
  await run(page);
  await expect(result).toContainText("Right AV 2 is incomplete");
  await expect(result).toContainText("LI: 4.00");
  expect(await csv(page)).toContain("Right AV 2,—,100.25,—");
});

for (const label of [
  "Post Left Adrenal Vein sample 1 time",
  "Date of Procedure",
]) {
  test(`an incomplete ${label} must be corrected or cleared before export`, async ({
    page,
  }) => {
    await fill(page, [10, 10, 400, 100, 100, 100]);
    const result = await run(page);
    const control = page.getByLabel(label, { exact: true });
    await control.press("1");
    await expect(result).toBeHidden();
    await run(page);
    await expect(result.getByRole("alert")).toContainText(label);
    await expect(
      page.getByRole("button", { name: "Download Results as CSV" }),
    ).toBeHidden();
    await control.press("Backspace");
    await run(page);
    await expect(result).toContainText("selected draw times are missing");
    expect(await csv(page)).toContain("Lateralization Index (LI):,4.00,");
  });
}

test("IVC edits distinguish missing, zero, excluded and present suppression on screen and CSV", async ({ page }) => {
  await fill(page, [10, 10, 100, 100, 20, 100]);
  for (const value of ["10", "", "20", "0", "10"]) {
    await fill(page, [value]);
    const summary = await run(page);
    const data = await csv(page);
    await expect(summary).toContainText("LI: 5.00");
    expect(data).toContain("Lateralization Index (LI):,5.00,");
    for (const side of ["Left", "Right"]) {
      await expect(summary).toContainText(side + " SI: 10.00");
      expect(data).toContain(side + " SI:,10.00,");
    }
    for (const text of [await summary.innerText(), data]) {
      if (value === "10") {
        expect(text).toContain("Bilateral suppression pattern excluded on the entered pair");
        expect(text).toContain("ANZ 2024 · LI ≥4 met");
        expect(text).toContain("Naruse 2021 · LI >4 met");
        expect(text).toContain("Table 9 LI ≥4 met");
        continue;
      }
      if (value === "20") {
        expect(text).toContain("Bilateral suppression pattern present");
      } else {
        expect(text).toContain("Cannot assess bilateral aldosterone suppression");
        expect(text).toContain("Bilateral suppression pattern unassessable");
        expect(text).toContain("LI interpretation indeterminate pending a valid IVC A/C");
        expect(text).not.toContain("Both adrenal A/C ratios are below IVC");
      }
      expect(text).toContain("ANZ 2024 · LI ≥4 unavailable");
      expect(text).toContain("Naruse 2021 · LI >4 unavailable");
      expect(text).toContain("Table 9 LI ≥4 unavailable");
      expect(text).not.toMatch(/LI [≥>]4 (not )?met|CSI <1 (not )?met/);
    }
  }
});

test("the higher reading from a failed draw cannot supply a named RASI or CSI", async ({ page }) => {
  await fill(page, [10, 10, 100, 100, 1000, 10]);
  const summary = await run(page);
  const data = await csv(page);
  for (const [key, value] of [
    ["Right SI", "1.00"], ["AV/IVC", "100.00"], ["CR", "1.00"],
    ["RASI", "Unavailable"], ["CSI", "Unavailable"],
  ]) {
    await expect(summary).toContainText(key + ": " + value);
    expect(data).toContain(key + ":," + value + ",");
  }
  for (const text of [await summary.innerText(), data]) {
    expect(text).toContain("Lateralization assessment unavailable");
    expect(text).toContain("Confirm bilateral selectivity");
    expect(text).not.toMatch(/LI [≥>]4 (not )?met|CSI <1 (not )?met/);
  }
});

test("a high LI cannot resolve apparent bilateral suppression in the UI or CSV", async ({
  page,
}) => {
  await fill(page, [20, 10, 100, 100, 20, 100]);
  const summary = await run(page);
  await expect(summary).toContainText("LI: 5.00");
  for (const text of [await summary.innerText(), await csv(page)]) {
    expect(text).toContain("Both adrenal A/C ratios are below IVC");
    expect(text).toContain("Do not infer laterality");
    expect(text).not.toMatch(/LI [≥>]4 met|CSI <1 met/);
  }
});

test("split peripheral samples cannot become a composite pair", async ({
  page,
}) => {
  await fill(page, ["", 10, 1000, 100, 100, 100, 20, ""]);
  let summary = await run(page);
  await expect(summary).toContainText("Select one IVC site");
  await expect(summary).toContainText("Left SI: Unavailable");
  await expect(summary).toContainText("LI: 10.00");
  const select = page.getByLabel("Post IVC reference site");
  await select.selectOption("infra");
  summary = await run(page);
  await expect(summary).toContainText("Left SI: 10.00");
  await expect(summary).toContainText("RASI: Unavailable");
  expect(await csv(page)).toContain("Infrarenal IVC");
  await select.selectOption("supra");
  summary = await run(page);
  await expect(summary).toContainText("Left SI: Unavailable");
  await expect(summary).toContainText("RASI: Unavailable");
});

test("stimulated SI 5 and LI 4 retain their exact operators after unit conversion", async ({
  page,
}) => {
  await page.locator("#avs-aldo-aldosterone-units").selectOption("pg/mL");
  await page.locator("#avs-aldo-cortisol-units").selectOption("nmol/L");
  await fill(page, [10, 110, 80, 550, 20, 550]);
  const result = await run(page);
  await expect(result).toContainText("Left SI: 5.00");
  await expect(result).toContainText("SI ≥5 — left met, right met");
  await expect(result).toContainText("SI >5 — left not met, right not met");
  await expect(result).toContainText("ANZ 2024 · LI ≥4 met");
  await expect(result).toContainText("Table 9 LI ≥4 unavailable");
  await expect(result).toContainText("CSI: Unavailable");
  expect(await csv(page)).toContain("RASI:,Unavailable,");
  await fill(page, [10, 100, 80, 550, 20, 550]);
  await run(page);
  const boundary =
    "Table 9 LI ≥4 met. If continuous cosyntropin, text LI >4 not met.";
  await expect(result).toContainText(boundary);
  expect(await csv(page)).toContain(boundary);
});

test("paired protocol reports preserve partial draws, individual SI and CSV identity", async ({
  page,
}) => {
  await page.locator('input[name="avs-aldo-protocol"][value="both"]').check();
  await fill(page, [10, 10, 300, 100, 100, 100], "Pre");
  await fill(page, [10, 10, 100, 100, 800, 100]);
  await page
    .getByRole("button", {
      name: "Add Post Left Adrenal Vein sample",
      exact: true,
    })
    .click();
  const time = page.getByLabel("Post Left Adrenal Vein sample 2 time", {
    exact: true,
  });
  await time.fill("10:15");
  const report = await run(page);
  const pre = report.getByRole("region", { name: "Pre-ACTH report" });
  const post = report.getByRole("region", { name: "Post-ACTH report" });
  await expect(pre).toContainText("LI: 3.00");
  await expect(pre).toContainText("LI >2 met (complementary only)");
  await expect(pre).toContainText("CSI: Unavailable");
  await expect(pre).toContainText("RASI: Unavailable");
  await expect(pre).toContainText("ANZ 2024 · LI ≥4 not met");
  await expect(pre).toContainText(
    "Table 9 LI ≥4 unavailable. Text LI >4 unavailable",
  );
  await expect(post).toContainText("Left AV 2 has only a time");
  await expect(post).toContainText("LI: Unavailable");
  await page
    .getByLabel("Post Left Adrenal Vein sample 2 cortisol", { exact: true })
    .fill("120");
  await run(page);
  await expect(post).toContainText("Left AV 2 SI: 12.00");
  await expect(post).toContainText("Left AV 2 A/C: Unavailable");
  await expect(post).toContainText("Left AV 2 is incomplete");
  await page.getByLabel("Post Left draw for comparison").selectOption("0");
  await run(page);
  await expect(post).toContainText("LI: 8.00");
  await expect(post).toContainText("Numerically higher A/C on the right.");
  const file = await csv(page);
  const [preText, postText] = file.split("Post-ACTH Results");
  expect(preText).toContain("Lateralization Index (LI):,3.00,");
  expect(postText).toContain("Lateralization Index (LI):,8.00,");
  expect(postText).toContain("Left AV 2,10:15,—,120.00");
  expect(postText).toContain(
    "Left AV 2 A/C:,Unavailable,Left adrenal aldosterone is missing.",
  );
});

test("CSV quotes special characters in procedure notes without breaking measurement rows", async ({
  page,
}) => {
  await page.locator("#avs-aldo-notes").fill('=1+1, "example"');
  await fill(page, [10, 10, 100, 100, 1000, 100]);
  await run(page);
  const file = await csv(page);
  expect(file).toContain('Notes,"\'=1+1, ""example"""');
  expect(file).toContain("Right AV 1,—,1000.00,100.00");
  expect(file).toContain("Left SI:,10.00,");
});

test("timing advice stays with the selected phase in the report and CSV", async ({
  page,
}) => {
  await page.locator('input[name="avs-aldo-protocol"][value="both"]').check();
  const time = (phase, side) =>
    page.getByLabel(phase + " " + side + " Adrenal Vein sample 1 time", {
      exact: true,
    });
  for (const phase of ["Pre", "Post"]) {
    await fill(page, [10, 10, 400, 100, 100, 100], phase);
    await time(phase, "Left").fill("06:30");
  }
  await time("Pre", "Right").fill("06:30");
  const right = time("Post", "Right");
  for (const [clock, expected] of [
    ["", "missing"],
    ["18:45", "left 06:30, right 18:45"],
    ["06:30", null],
  ]) {
    if (clock) {
      await right.fill(clock);
      await expect(report(page)).toBeHidden();
    }
    const result = await run(page);
    const pre = result.getByRole("region", { name: "Pre-ACTH report" });
    const post = result.getByRole("region", { name: "Post-ACTH report" });
    await expect(pre.getByRole("alert")).toHaveCount(0);
    await expect(post).toContainText("LI: 4.00");
    await expect(post).toContainText(
      "Table 9 LI ≥4 met. If continuous cosyntropin, text LI >4 not met.",
    );
    const [preCsv, postCsv] = (await csv(page)).split("Post-ACTH Results");
    expect(preCsv).not.toContain("Verify,");
    expect(postCsv).toContain("Lateralization Index (LI):,4.00,");
    if (expected) {
      const message = post.getByRole("alert").locator("p");
      await expect(message).toContainText(expected);
      await expect(message).toContainText("before interpreting");
      expect(postCsv).toContain(await message.innerText());
    } else {
      await expect(post.getByRole("alert")).toHaveCount(0);
      expect(postCsv).not.toContain("Verify,");
    }
  }
});

for (const [hormone, currentUnit, nextUnit, offset] of [
  ["aldosterone", "ng/dL", "pg/mL", 0],
  ["cortisol", "µg/dL", "nmol/L", 1],
]) {
  test(
    "switching " + hormone + " units cannot relabel existing samples",
    async ({ page }) => {
      const units = page.locator("#avs-aldo-" + hormone + "-units");
      const values = [10, 10, 400, 100, 100, 100];
      await fill(page, values);
      await expect(await run(page)).toContainText("LI: 4.00");
      const messages = [];
      page.once("dialog", async (dialog) => {
        messages.push(dialog.message());
        await dialog.dismiss();
      });
      await units.selectOption(nextUnit);
      await expect(units).toHaveValue(currentUnit);
      for (const [i, v] of values.entries())
        await expect(
          page.getByLabel("Post " + fields[i], { exact: true }),
        ).toHaveValue(String(v));
      await expect(await run(page)).toContainText("LI: 4.00");
      page.once("dialog", async (dialog) => {
        messages.push(dialog.message());
        await dialog.accept();
      });
      await units.selectOption(nextUnit);
      expect(messages).toHaveLength(2);
      expect(messages[0]).toContain(hormone);
      expect(messages[0]).toContain(nextUnit);
      await expect(units).toHaveValue(nextUnit);
      await expect(report(page)).toBeHidden();
      for (const [i, v] of values.entries())
        await expect(
          page.getByLabel("Post " + fields[i], { exact: true }),
        ).toHaveValue(i % 2 === offset ? "" : String(v));
      await page
        .getByLabel("Post " + fields[4 + offset], { exact: true })
        .fill(offset === 0 ? "1000" : "2759");
      const incomplete = await run(page);
      await expect(incomplete).toContainText("LI: Unavailable");
      expect(await csv(page)).toContain(
        "Lateralization Index (LI):,Unavailable",
      );
      await fill(
        page,
        values.map((v, i) =>
          i % 2 === offset
            ? Number((v * (offset === 0 ? 10 : 27.59)).toFixed(2))
            : v,
        ),
      );
      await expect(await run(page)).toContainText("LI: 4.00");
      expect(await csv(page)).toContain("Lateralization Index (LI):,4.00");
    },
  );

  test(
    "hidden and repeated " +
      hormone +
      " measurements are cleared across phases",
    async ({ page }) => {
      await page.getByLabel("Pre-ACTH only", { exact: true }).check();
      const values = [10, 10, 400, 100, 100, 100, 20, 15];
      await fill(page, values, "Pre");
      await page
        .getByRole("button", {
          name: "Add Pre Right Adrenal Vein sample",
          exact: true,
        })
        .click();
      const second = (key) =>
        page.getByLabel("Pre Right Adrenal Vein sample 2 " + key, {
          exact: true,
        });
      await second("time").fill("08:20");
      await second(hormone).fill("123");
      await page.getByLabel("Pre Right draw for comparison").selectOption("1");
      await page.getByLabel("Post-ACTH only", { exact: true }).check();
      page.once("dialog", (dialog) => dialog.accept());
      const units = page.locator("#avs-aldo-" + hormone + "-units");
      await units.selectOption(nextUnit);
      await expect(units).toHaveValue(nextUnit);
      await page
        .locator('input[name="avs-aldo-protocol"][value="both"]')
        .check();
      for (const [i, v] of values.entries())
        await expect(
          page.getByLabel("Pre " + fields[i], { exact: true }),
        ).toHaveValue(i % 2 === offset ? "" : String(v));
      await expect(second("time")).toHaveValue("08:20");
      await expect(second(hormone)).toHaveValue("");
      await expect(
        page.getByLabel("Pre Right draw for comparison"),
      ).not.toHaveValue("1");
    },
  );
}
