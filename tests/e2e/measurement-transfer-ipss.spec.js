import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

async function dispatchTransfer(field, kind, value) {
  const prevented = await field.evaluate((el, [eventKind, text]) => {
    const event = new Event(eventKind, { bubbles: true, cancelable: true });
    const data = new DataTransfer();
    data.setData("text/plain", text);
    Object.defineProperty(
      event,
      eventKind === "paste" ? "clipboardData" : "dataTransfer",
      { value: data },
    );
    return !el.dispatchEvent(event);
  }, [kind, value]);
  expect(prevented).toBe(true);
  await expect(field).toHaveValue("↵");
}

test.describe("single-measurement transfer guards", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "Inferior Petrosal Sinus Sampling (IPSS)");
  });

  test("rejects multiline paste/drop for basal and every dynamic measurement", async ({ page }) => {
    const staticField = page.locator("#basalLeftACTH");
    await staticField.fill("100");
    await dispatchTransfer(staticField, "paste", "1\r\n2");
    await expect(staticField).toHaveValue("↵");

    const labels = [
      "time in minutes",
      "left ACTH",
      "right ACTH",
      "peripheral ACTH",
      "left prolactin",
      "right prolactin",
      "peripheral prolactin",
    ];
    for (const label of labels) {
      const field = page.getByLabel(`Post-CRH sample 1 ${label}`);
      await field.fill("3");
      await dispatchTransfer(field, "drop", "1\t2");
    }
  });
});
