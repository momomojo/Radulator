// Native number editors can discard a separator before React sees the value.
// Keep the warning on the affected element so edits in another field, including
// a second error, cannot make this value eligible for calculation.
const separator = /[,，٫٬'’\s]/u;
const message =
  "Ambiguous number format. Clear this field with Backspace or Delete, then re-enter using a period for decimals and no grouping separators.";

export function incompleteEntry(input) {
  return input.validity.badInput || input.validity.customError;
}

export function incompleteNumber(root) {
  return Array.from(root?.querySelectorAll('input[type="number"]:enabled') ?? [])
    .find(incompleteEntry);
}

// Custom AVS forms manage their own reports and sample rows.
export function blockIncompleteNumber(root) {
  const invalid = incompleteNumber(root);
  if (!invalid) return false;
  invalid.focus();
  invalid.reportValidity();
  return true;
}

function guard(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "number") return;
  const blocked = input.validity.customError;
  if (event.type === "input") {
    // Do not set React state in capture. React must read the edit first.
    // The notification for a rejected paste in an empty field is not a deletion.
    if (blocked && event.isTrusted && !input.value && !input.validity.badInput)
      input.setCustomValidity("");
    return;
  }

  let text = event.data;
  if (event.type === "keydown") {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      // A paste rejected in an empty field leaves nothing to delete.
      if (blocked && !input.value && !input.validity.badInput) {
        input.setCustomValidity("");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    if (blocked && ["ArrowUp", "ArrowDown"].includes(event.key)) event.preventDefault();
    if (event.key.length !== 1) return;
    text = event.key;
  }
  if (event.type === "paste") text = event.clipboardData?.getData("text");
  if (event.type === "drop") text = event.dataTransfer?.getData("text");
  if (event.inputType?.startsWith("delete")) return;
  // WebKit strips some separators before dispatching a blank insertion.
  const discarded = event.inputType === "insertText" && text === "";
  if (!blocked && !discarded && !separator.test(text || "")) return;

  event.preventDefault();
  if (blocked) return;
  input.setCustomValidity(message);
  // The browser won't emit input for a canceled edit. Withdraw any old report.
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.reportValidity();
}

export function guardNumberEntries(root) {
  const events = ["beforeinput", "paste", "drop", "keydown", "input"];
  for (const event of events) root.addEventListener(event, guard, true);
  return () => {
    for (const event of events) root.removeEventListener(event, guard, true);
  };
}
