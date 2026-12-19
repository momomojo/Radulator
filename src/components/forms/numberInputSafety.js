// Native number editors can discard a separator before React sees the value.
// Keep the warning on the affected element so edits in another field, including
// a second error, cannot make this value eligible for calculation.
const unsupported = /[^0-9eE+.-]/u;
const rejected = new WeakSet();
const message =
  "Ambiguous number format. Clear this field with Backspace or Delete, then re-enter using a period for decimals and no grouping separators.";

// Keep the original text, including trailing zeros and incomplete exponents.
// A nonzero mantissa must not silently underflow to zero.
export function completeNumber(raw) {
  const match = /^(-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))(?:[eE][+-]?[0-9]+)?$/u.exec(raw);
  const value = Number(raw);
  return !!match && Number.isFinite(value) && (value !== 0 || !/[1-9]/.test(match[1]));
}

function markInvalid(input, detail) {
  input.setCustomValidity(detail);
  input.setAttribute("aria-invalid", "true");
  input.removeAttribute("aria-valuenow");
}

function reject(input) {
  rejected.add(input);
  markInvalid(input, message);
}

export function clearNumberIssue(input) {
  rejected.delete(input);
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
}

export function incompleteEntry(input) {
  return input.validity.customError || (input.value !== "" && !completeNumber(input.value));
}

export function incompleteNumber(root) {
  return Array.from(root?.querySelectorAll("input[data-number-entry]:enabled") ?? [])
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

// Delegate keyboard increments to a detached native control. Typed values never pass through it.
function stepNumber(input, direction) {
  const proxy = document.createElement("input");
  proxy.type = "number";
  // With step="any", increment from this value, not a grid anchored at min.
  if (input.step === "any" && input.value) {
    proxy.defaultValue = input.value;
  } else {
    proxy.min = input.min;
    proxy.max = input.max;
    if (input.step !== "any") proxy.step = input.step;
  }
  proxy.value = input.value;
  if (direction === "ArrowUp") proxy.stepUp();
  else proxy.stepDown();
  if (input.value === proxy.value || !proxy.value) return;
  if (input.min && proxy.valueAsNumber < Number(input.min)) return;
  if (input.max && proxy.valueAsNumber > Number(input.max)) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(input, proxy.value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function guard(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.hasAttribute("data-number-entry")) return;
  const blocked = rejected.has(input);
  if (event.type === "input") {
    // Do not set React state in capture. React must read the edit first.
    // The notification for a rejected paste in an empty field is not a deletion.
    if (blocked && (input.value || !event.isTrusted)) return;
    if (unsupported.test(input.value)) {
      reject(input);
      return;
    }
    clearNumberIssue(input);
    if (input.value && !completeNumber(input.value)) {
      markInvalid(input, "Finish entering a valid number or clear the field.");
    }
    return;
  }

  let text = event.data;
  if (event.type === "keydown") {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Some platforms scroll the page on End after refocusing a text field.
    // Keep an unmodified Home or End edit on the intended side of the digits.
    if (!event.shiftKey && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      const position = event.key === "End" ? input.value.length : 0;
      input.setSelectionRange(position, position);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      // A paste rejected in an empty field leaves nothing to delete.
      if (blocked && !input.value) {
        clearNumberIssue(input);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      if (!incompleteEntry(input) && !input.readOnly) stepNumber(input, event.key);
      return;
    }
    if (event.key.length !== 1) return;
    text = event.key;
  }
  if (event.type === "paste") text = event.clipboardData?.getData("text");
  if (event.type === "drop") text = event.dataTransfer?.getData("text");
  if (event.inputType?.startsWith("delete")) return;
  // Treat an empty insertion as ambiguous. Deletions are handled separately.
  const discarded = event.inputType === "insertText" && text === "";
  if (!blocked && !discarded && !unsupported.test(text || "")) return;

  event.preventDefault();
  if (blocked) return;
  reject(input);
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
