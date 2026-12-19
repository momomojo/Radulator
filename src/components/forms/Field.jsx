import React, { useState, useRef, useLayoutEffect } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import FieldLabel from "./FieldLabel";

function FileImportField({ f, onBatch, vals }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);
  const statusId = `${f.id}-import-status`;

  // An import may clear a prior confirmation before awaiting file.text().
  // Any intervening edit outside that import invalidates its remaining writes.
  const pending = useRef(null);
  useLayoutEffect(() => {
    const job = pending.current;
    if (job && Object.keys(vals).some((key) => vals[key] !== job.expected[key])) {
      job.canceled = true;
    }
  }, [vals]);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const input = e.currentTarget;
    const job = { expected: vals, canceled: false };
    pending.current = job;
    const active = () => pending.current === job && fileRef.current === input;
    const update = (patch) => {
      if (!active() || job.canceled) return;
      job.expected = { ...job.expected, ...patch };
      onBatch(patch);
    };

    setLoading(true);
    setStatus(null);
    let result;
    try {
      result = await f.onImport(file, update);
    } catch {
      result = { success: false, error: "Unexpected error reading file." };
    }
    if (!active()) return;
    pending.current = null;
    setStatus(job.canceled
      ? { success: false, error: "Import canceled. Your newer entries were kept." }
      : result);
    setLoading(false);
    input.value = "";
  };

  return (
    <div className="space-y-2 md:col-span-2">
      <FieldLabel htmlFor={f.id} label={f.label} subLabel={f.subLabel} />
      <div className="flex items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept={f.accept || ".csv"}
          onChange={handleFile}
          className="hidden"
          id={f.id}
          aria-describedby={status ? statusId : undefined}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md border border-input bg-background text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          aria-describedby={status ? statusId : undefined}
          aria-label={`Import ${f.label} from CSV`}
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
            />
          </svg>
          {loading ? "Importing..." : "Import from CSV"}
        </button>
      </div>
      {status && (
        <p
          id={statusId}
          role={status.success ? "status" : "alert"}
          className={`text-sm ${status.success ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
        >
          {status.success ? status.message : status.error}
        </p>
      )}
    </div>
  );
}

/**
 * Generic Field Renderer
 * Renders form fields based on field type configuration
 * Supports: number, date, textarea, select, radio, checkbox, derived, file-import
 */
function Field({ f, val, vals, on, onBatch }) {
  const visibleOptions = (f.opts || []).filter(
    (option) =>
      typeof option !== "object" ||
      !option.showIf ||
      option.showIf(vals || {}),
  );

  if (f.type === "file-import") {
    return <FileImportField f={f} onBatch={onBatch} vals={vals} />;
  }
  if (f.type === "derived") {
    const derivedValue = f.derive(vals || {});
    return (
      <div className="space-y-1">
        <FieldLabel
          htmlFor={f.id}
          label={f.label}
          subLabel={f.subLabel}
          helpText={f.helpText}
        />
        <output
          id={f.id}
          className="flex min-h-10 w-full items-center rounded-md border border-input bg-muted px-3 py-2 text-sm text-foreground"
          aria-live="polite"
        >
          {derivedValue || f.emptyText || "—"}
        </output>
      </div>
    );
  }
  if (f.type === "textarea") {
    return (
      <div className="space-y-1 md:col-span-2">
        <FieldLabel
          htmlFor={f.id}
          label={f.label}
          subLabel={f.subLabel}
          helpText={f.helpText}
        />
        <textarea
          id={f.id}
          className="w-full border border-input bg-background text-foreground rounded-md p-2 min-h-[120px] focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent font-mono text-sm placeholder:text-muted-foreground transition-colors"
          value={val ?? ""}
          onChange={(e) => on(f.id, e.target.value)}
          placeholder={f.subLabel}
        />
      </div>
    );
  }
  if (f.type === "select") {
    return (
      <div className="space-y-1">
        <FieldLabel htmlFor={f.id} label={f.label} helpText={f.helpText} />
        <Select
          id={f.id}
          value={val || ""}
          onChange={(e) => on(f.id, e.target.value)}
          placeholder="Select…"
        >
          {visibleOptions.map((o) => {
            // Support both string options and {value, label} objects
            const optValue = typeof o === "object" ? o.value : o;
            const optLabel = typeof o === "object" ? o.label : o;
            return (
              <option key={optValue} value={optValue}>
                {optLabel}
              </option>
            );
          })}
        </Select>
      </div>
    );
  }
  if (f.type === "radio") {
    return (
      <div className="space-y-2 md:col-span-2">
        <FieldLabel
          label={f.label}
          subLabel={f.subLabel}
          helpText={f.helpText}
        />
        <div
          className="grid grid-cols-1 sm:grid-cols-2 gap-2"
          role="radiogroup"
          aria-label={f.label}
          aria-required={f.required || undefined}
        >
          {visibleOptions.map((opt) => (
            <div
              key={opt.value}
              className="flex min-h-11 items-center space-x-2 rounded-md border border-border px-3"
            >
              <input
                id={`${f.id}-${opt.value}`}
                type="radio"
                name={f.id}
                value={opt.value}
                checked={val === opt.value}
                onChange={(e) => on(f.id, e.target.value)}
                required={f.required}
                className="text-primary focus:ring-primary accent-primary"
              />
              <Label
                htmlFor={`${f.id}-${opt.value}`}
                className="flex min-h-10 flex-1 cursor-pointer items-center text-sm font-normal text-foreground"
              >
                {opt.label}
              </Label>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (f.type === "checkbox") {
    return (
      <div className="space-y-1">
        <div className="flex items-center space-x-2">
          <Switch
            id={f.id}
            checked={!!val}
            onCheckedChange={(c) => on(f.id, c)}
          />
          <FieldLabel htmlFor={f.id} label={f.label} helpText={f.helpText} />
        </div>
      </div>
    );
  }
  // A single-line input silently joins digits across newlines. For fields
  // that opt in, make the break visible so validation can reject the edit.
  function markLineBreaks(event) {
    const text = (event.clipboardData ?? event.dataTransfer).getData("text/plain");
    if (/[\r\n]/.test(text)) {
      event.preventDefault();
      // A paste replaces only the selected range. Drop targets are ambiguous,
      // so require a fresh value for a multiline drop.
      const { value, selectionStart, selectionEnd } = event.currentTarget;
      const marked = text.replace(/\r\n?|\n/g, "↵");
      on(f.id, event.type === "paste"
        ? value.slice(0, selectionStart) + marked + value.slice(selectionEnd)
        : "↵");
    }
  }

  return (
    <div className={`space-y-1 ${f.type === "date" ? "md:col-span-2" : ""}`}>
      <FieldLabel
        htmlFor={f.id}
        label={f.label}
        subLabel={f.subLabel}
        helpText={f.helpText}
      />
      <Input
        id={f.id}
        type={f.type}
        value={val ?? ""}
        onChange={(e) => on(f.id, e.target.value)}
        placeholder={f.subLabel}
        required={f.required}
        min={f.min}
        max={f.max}
        step={f.step}
        inputMode={f.inputMode}
        onPaste={f.markLineBreaks ? markLineBreaks : undefined}
        onDrop={f.markLineBreaks ? markLineBreaks : undefined}
      />
    </div>
  );
}

export default Field;
