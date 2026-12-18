// Single-line inputs can discard pasted separators before onChange.
// Keep a visible, invalid draft so the previous report is withdrawn.
export function singleMeasurementEvents(setValue) {
  function guard(event) {
    const data = event.clipboardData ?? event.dataTransfer;
    if (/[\t\r\n\u0085\u2028\u2029]/.test(data?.getData("text/plain"))) {
      event.preventDefault();
      setValue("↵");
    }
  }

  return {
    onChange: (event) => setValue(event.target.value),
    onPaste: guard,
    onDrop: guard,
  };
}
