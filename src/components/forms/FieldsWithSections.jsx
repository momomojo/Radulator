import React, { useState } from "react";
import Field from "./Field";

/**
 * Fields With Sections (Progressive Disclosure)
 * Groups form fields into collapsible sections for better organization
 */
function FieldsWithSections({
  fields,
  vals,
  onFieldChange,
  onBatchUpdate,
  findIncompleteNumber,
}) {
  const [expandedSections, setExpandedSections] = useState({});

  const handleFieldChange = (field, value) => {
    const message = field.confirmChange?.(vals, value);
    if (message && !window.confirm(message)) return;

    const clearOnChange =
      typeof field.clearOnChange === "function"
        ? field.clearOnChange(vals, value)
        : field.clearOnChange;

    if (!clearOnChange?.length || !onBatchUpdate) {
      onFieldChange(field.id, value);
      return;
    }

    const updates = Object.fromEntries(
      clearOnChange
        .filter((fieldId) => fieldId !== field.id)
        .map((fieldId) => [fieldId, ""]),
    );
    updates[field.id] = value;
    onBatchUpdate(updates, field.id);
  };

  // Filter visible fields
  const visibleFields = fields.filter((f) => !f.showIf || f.showIf(vals));

  // Group fields by section
  const groupedFields = visibleFields.reduce((acc, field) => {
    const section = field.section || "_default";
    if (!acc[section]) acc[section] = [];
    acc[section].push(field);
    return acc;
  }, {});

  const sections = Object.keys(groupedFields);
  const hasMultipleSections = sections.length > 1 || !groupedFields["_default"];

  // If no sections defined, render flat
  if (!hasMultipleSections && groupedFields["_default"]) {
    return (
      <div
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
        aria-label="Input fields"
      >
        {groupedFields["_default"].map((f) => (
          <Field
            key={f.id}
            f={f}
            val={vals[f.id]}
            vals={vals}
            on={(_, value) => handleFieldChange(f, value)}
            onBatch={onBatchUpdate}
          />
        ))}
      </div>
    );
  }

  // Initialize all sections as expanded by default
  const isSectionExpanded = (section) => {
    return expandedSections[section] !== false; // Default to expanded
  };

  const toggleSection = (section, sectionId) => {
    // Keep the field that blocks calculation visible and reachable.
    if (isSectionExpanded(section)) {
      const invalid = findIncompleteNumber?.(document.getElementById(sectionId));
      if (invalid) {
        invalid.focus();
        return;
      }
    }
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !isSectionExpanded(section),
    }));
  };

  return (
    <div className="space-y-4" aria-label="Input fields">
      {sections.map((section) => {
        if (section === "_default") {
          // Render default section without header
          return (
            <div
              key="_default"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {groupedFields["_default"].map((f) => (
                <Field
                  key={f.id}
                  f={f}
                  val={vals[f.id]}
                  vals={vals}
                  on={(_, value) => handleFieldChange(f, value)}
                  onBatch={onBatchUpdate}
                />
              ))}
            </div>
          );
        }

        const isExpanded = isSectionExpanded(section);
        const fieldCount = groupedFields[section].length;
        const sectionId = `input-section-${section
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "")}`;

        return (
          <div
            key={section}
            className="border border-border rounded-lg overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleSection(section, sectionId)}
              className="w-full flex items-center justify-between px-4 py-3 bg-muted/50 hover:bg-muted transition-colors text-left"
              aria-expanded={isExpanded}
              aria-controls={sectionId}
            >
              <span className="font-medium text-foreground">{section}</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {fieldCount} field{fieldCount > 1 ? "s" : ""}
                </span>
                <svg
                  className={`w-5 h-5 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </div>
            </button>
            <div
              id={sectionId}
              hidden={!isExpanded}
              className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 bg-card"
            >
              {groupedFields[section].map((f) => (
                <Field
                  key={f.id}
                  f={f}
                  val={vals[f.id]}
                  vals={vals}
                  on={(_, value) => handleFieldChange(f, value)}
                  onBatch={onBatchUpdate}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default FieldsWithSections;
