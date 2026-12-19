import { expect } from "@playwright/test";

// Start from an actual calculated report. A single-line input must never
// combine the two readings into 17, or keep advice from the old measurement.
export async function checkMeasurementTransfers(page, fieldIds, expected) {
  const result = page.getByRole("status", { name: "Calculator results" });
  const calculate = page.getByRole("button", { name: "Calculate", exact: true });
  await expect(result).toContainText(expected);
  for (const id of fieldIds) {
    const field = page.locator("#" + id);
    const original = await field.inputValue();
    expect(original).not.toBe("");
    for (const kind of ["paste", "drop"]) {
      const prevented = await field.evaluate((input, type) => {
        const data = new DataTransfer();
        data.setData("text/plain", type === "paste" ? "1\n7" : "1\r\n7");
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, type === "paste" ? "clipboardData" : "dataTransfer", { value: data });
        return !input.dispatchEvent(event);
      }, kind);
      expect(prevented, `${id} must reject a multiline ${kind}`).toBe(true);
      await expect(field).toHaveValue("↵");
      await expect(result).not.toBeVisible();
      await expect(page.getByRole("button", { name: "Print Results" })).not.toBeVisible();
      await field.fill(original);
      await calculate.click();
      await expect(result).toContainText(expected);
    }
  }
}
