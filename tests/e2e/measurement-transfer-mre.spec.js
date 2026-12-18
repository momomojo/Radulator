import { test, expect } from "@playwright/test";
import { navigateToCalculator } from "../helpers/calculator-test-helper.js";

async function dispatchTransfer(field, kind, value, expectedPrevented) {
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
  expect(prevented).toBe(expectedPrevented);
}

test.describe("single-measurement transfer guards", () => {
  test.beforeEach(async ({ page }) => {
    await navigateToCalculator(page, "MR Elastography (Liver)");
  });

  test("rejects multiline paste/drop for static and dynamic measurements but not CSV", async ({ page }) => {
    const staticField = page.locator("#roi1_kpa");
    const dynamicField = page.getByLabel("ROI 1 stiffness in kPa");

    for (const kind of ["paste", "drop"]) {
      await staticField.fill("3");
      await dispatchTransfer(staticField, kind, "1\r\n2", true);
      await expect(staticField).toHaveValue("↵");

      await dynamicField.fill("3");
      await dispatchTransfer(dynamicField, kind, "1\t2", true);
      await expect(dynamicField).toHaveValue("↵");
    }

    await dispatchTransfer(page.locator("#roi_csv"), "paste", "3,50\r\n4,50", false);
  });
});
