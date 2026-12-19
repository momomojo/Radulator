// App.jsx – RadCalc Clone v2.0 (Refactored with Context + Hooks)
// React + Tailwind + shadcn/ui components
// All formulas mirror radcalc.online calculators with referenced studies.

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Check, ClipboardList } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FieldsWithSections } from "@/components/forms";
import { clearNumberIssue, guardNumberEntries, incompleteEntry, incompleteNumber } from "@/components/forms/numberInputSafety";
import {
  ResultDisplay,
  CollapsibleReferences,
  VersionHistoryDisclosure,
} from "@/components/display";
import { CalculatorProvider, useCalculator } from "@/context";
import { usePreferences, useUrlSync, usePageMeta } from "@/hooks";
import StaticCalculatorShell from "@/components/StaticCalculatorShell";
// Auto-discovered calculator registry
import { calcDefs as registryCalcDefs } from "@/components/calculators/registry";
import ErrorBoundary from "@/components/ErrorBoundary";
import {
  trackCalculatorSelected,
  trackCalculation,
  trackOutboundLink,
  trackCSVDownload,
  trackResultViewed,
  trackResultsCopied,
  trackOnboarding,
} from "@/lib/analytics";
import {
  buildReportSnippet,
  canBuildReportSnippet,
} from "@/lib/reportSnippets";
import {
  WelcomeCard,
  GuideButton,
  GuideOverlay,
} from "@/components/onboarding";

function BoundaryRecoversOnRetry() {
  if (window.__RADULATOR_TEST_SHOULD_THROW_ON_RETRY_CALC__) {
    throw new Error("Boundary test render error");
  }
  return "Recovered test calculator panel";
}

function BoundaryAlwaysThrows() {
  throw new Error("Persistent boundary test render error");
}

function CalculatorLoadState({ calculator, error }) {
  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-100">
        <h2 className="text-sm font-semibold">Calculator unavailable</h2>
        <p className="mt-1 text-sm">{calculator.name} could not be loaded. Reload the page to get the latest calculator files, or choose another calculator from the menu and try again.</p>
        <Button type="button" className="mt-3" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-busy="true" data-testid="calculator-loading" className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
      Loading {calculator.name}…
    </div>
  );
}

function computeTestCalculator() {
  if (
    typeof window !== "undefined" &&
    window.__RADULATOR_TEST_SHOULD_THROW_ON_COMPUTE__ !== false
  ) {
    throw new Error("Synthetic compute error");
  }

  return {
    "Recovery status": "Compute completed",
  };
}

function getTestCalculatorDefs() {
  if (typeof window === "undefined") return [];
  const params = new URLSearchParams(window.location.search);
  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(
    window.location.hostname,
  );
  if (!isLocalhost || !params.has("__radulator_boundary_test")) return [];
  window.__RADULATOR_TEST_SHOULD_THROW_ON_RETRY_CALC__ = true;
  window.__RADULATOR_TEST_SHOULD_THROW_ON_COMPUTE__ = true;
  return [
    {
      id: "boundary-recovers-on-retry",
      category: "Test",
      name: "Boundary Recovers On Retry",
      desc: "Test-only calculator that recovers after the retry path resets the boundary.",
      isCustomComponent: true,
      Component: BoundaryRecoversOnRetry,
    },
    {
      id: "boundary-always-throws",
      category: "Test",
      name: "Boundary Always Throws",
      desc: "Test-only calculator that always throws during render.",
      isCustomComponent: true,
      Component: BoundaryAlwaysThrows,
    },
    {
      id: "compute-throws-on-calculate",
      category: "Test",
      name: "Compute Throws On Calculate",
      desc: "Test-only calculator that throws from compute during the Calculate click handler.",
      fields: [
        {
          id: "test_value",
          label: "Test value:",
          type: "number",
        },
      ],
      compute: computeTestCalculator,
    },
  ];
}

const calcDefs = [...getTestCalculatorDefs(), ...registryCalcDefs].sort((a, b) =>
  a.name.localeCompare(b.name),
);

const categories = calcDefs.reduce((acc, calc) => {
  const category = calc.category || "Other";
  if (!acc[category]) {
    acc[category] = [];
  }
  acc[category].push(calc.id);
  return acc;
}, {});

const allTags = [...new Set(calcDefs.flatMap((calc) => calc.tags || []))].sort();

/*******************************************************************
  App Wrapper - Provides Context
  Calculator definitions and categories are auto-discovered from registry
*******************************************************************/
export default function App() {
  const [showStaticShell, setShowStaticShell] = useState(() => {
    if (typeof window === "undefined") return false;
    return Boolean(window.__RADULATOR_STATIC_PAGE__);
  });

  useEffect(() => {
    if (!showStaticShell) return undefined;
    const frame = window.requestAnimationFrame(() => setShowStaticShell(false));
    return () => window.cancelAnimationFrame(frame);
  }, [showStaticShell]);

  if (showStaticShell) {
    return <StaticCalculatorShell />;
  }

  return <InteractiveApp />;
}

function InteractiveApp() {
  // Get initial calculator from URL
  const { initialId } = useUrlSync(calcDefs, null);

  return (
    <CalculatorProvider defaultCalculatorId={initialId}>
      <AppContent />
    </CalculatorProvider>
  );
}

function numberIssue(input) {
  const label = input.getAttribute("aria-label") || input.labels?.[0]?.textContent?.trim() || "this field";
  const detail = input.validity.customError
    ? input.validationMessage
    : "If the field is optional, you can clear it instead.";
  return "Correct " + label + ". " + detail;
}

/*******************************************************************
  Main App Content - Uses Context
*******************************************************************/
function AppContent() {
  // Calculator state from context
  const {
    active,
    vals,
    out,
    mreRows,
    ipssRows,
    selectCalculator,
    updateField,
    batchUpdateFields,
    resetCalculator,
    setResults,
    addMreRow,
    removeMreRow,
    updateMreRow,
    addIpssRow,
    removeIpssRow,
    updateIpssRow,
  } = useCalculator();

  // User preferences
  const {
    favorites,
    toggleFavorite,
    isFavorite,
    recentCalcs,
    addToRecent,
    darkMode,
    toggleDarkMode,
    showDisclaimer,
    dismissDisclaimer,
    showWelcome,
    dismissWelcome,
  } = usePreferences();

  // UI state (local only)
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTag, setActiveTag] = useState(null);
  const [copied, setCopied] = useState(false);
  const [snippetCopied, setSnippetCopied] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [computeError, setComputeError] = useState(null);
  const [numericInputError, setNumericInputError] = useState(null);
  const computeErrorRef = useRef(null);
  const calculatorContentRef = useRef(null);
  useEffect(() => guardNumberEntries(calculatorContentRef.current), []);

  // Reset local calculator feedback when switching calculators
  useEffect(() => {
    setCopied(false);
    setSnippetCopied(false);
    setComputeError(null);
    setNumericInputError(null);
  }, [active]);

  useEffect(() => {
    if (computeError) {
      computeErrorRef.current?.focus();
    }
  }, [computeError]);

  // Navigation metadata is eager; calculator implementations load only when selected.
  const selectedDef = useMemo(() => calcDefs.find((c) => c.id === active), [active]);
  const [loadedDef, setLoadedDef] = useState(null);
  const [loadErrorId, setLoadErrorId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (typeof selectedDef?.load !== "function") {
      setLoadedDef(selectedDef || null);
      setLoadErrorId(null);
      return undefined;
    }

    setLoadedDef(null);
    setLoadErrorId(null);

    selectedDef.load()
      .then((module) => {
        const loaded = module.default || Object.values(module).find((value) => value?.id === selectedDef.id);
        if (!loaded?.id) throw new Error(`Calculator ${selectedDef.id} has no exported definition`);
        if (!cancelled) setLoadedDef(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadErrorId(selectedDef.id);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDef]);

  // Do not show a previously loaded calculator while a new route resolves.
  const def = loadedDef?.id === selectedDef.id ? loadedDef : null;

  // A mode or row change may have removed the field with the incomplete edit.
  useEffect(() => {
    if (!numericInputError) return;
    const invalid = incompleteNumber(calculatorContentRef.current);
    setNumericInputError(invalid ? numberIssue(invalid) : null);
  }, [vals, ipssRows, mreRows, numericInputError]);

  const checkNumberEntry = () => {
    const invalid = incompleteNumber(calculatorContentRef.current);
    setNumericInputError(invalid ? numberIssue(invalid) : null);
    if (invalid) {
      setResults(null);
      setCopied(false);
      setSnippetCopied(false);
      setComputeError(null);
    }
    return invalid;
  };

  // URL sync
  const { syncUrlToCalculator } = useUrlSync(calcDefs, (id) => {
    if (id !== active) {
      selectCalculator(id);
    }
  });

  // Update URL when calculator changes
  useEffect(() => {
    syncUrlToCalculator(active);
  }, [active, syncUrlToCalculator]);

  // Page meta tags
  usePageMeta(selectedDef);

  // Sync MRE rows into compute values
  useEffect(() => {
    if (def?.id === "mr-elastography") {
      updateField("roi_rows", mreRows);
    }
  }, [def?.id, mreRows, updateField]);

  // Sync IPSS rows into compute values
  useEffect(() => {
    if (def?.id === "ipss") {
      updateField("ipssRows", ipssRows);
    }
  }, [def?.id, ipssRows, updateField]);

  // Handle calculator selection
  const handleSelectCalculator = (calc, categoryName) => {
    if (active === calc.id && !def?.isCustomComponent) clearIncompleteNumbers();
    setComputeError(null);
    setNumericInputError(null);
    selectCalculator(calc.id);
    setSidebarOpen(false);
    addToRecent(calc.id);
    trackCalculatorSelected(calc.id, calc.name, categoryName);
  };

  // Run calculation
  const run = () => {
    if (!def?.compute) return;

    const invalid = checkNumberEntry();
    if (invalid) {
      invalid.focus();
      return;
    }

    setComputeError(null);

    let result;
    try {
      result = def.compute(vals);
    } catch {
      if (import.meta.env.DEV) {
        console.error("RADULATOR_COMPUTE_ERROR");
      }
      setResults(null);
      setCopied(false);
      setSnippetCopied(false);
      setComputeError({
        message:
          "The calculation could not finish. Check the inputs and try again, or choose another calculator from the menu.",
      });
      return;
    }

    setResults(result);
    setCopied(false);
    setSnippetCopied(false);

    const category =
      Object.keys(categories).find((cat) => categories[cat].includes(active)) ||
      "Unknown";
    const hasResult = result && Object.keys(result).length > 0;
    trackCalculation(def.id, def.name, category, hasResult);
    if (hasResult) {
      trackResultViewed(def.id, def.name);
    }
  };

  // React may skip a reset when the DOM value is already "". Clear only
  // incomplete edits explicitly targeted by Reset or a dependent-field reset.
  const clearIncompleteNumbers = (updates, editedId) => {
    for (const input of calculatorContentRef.current.querySelectorAll("input[data-number-entry]")) {
      if (!incompleteEntry(input)) continue;
      if (!updates || (input.id !== editedId && updates[input.id] === "")) {
        clearNumberIssue(input);
        input.value = "";
      }
    }
  };

  const applyFieldUpdates = (updates, editedId) => {
    // A conditional field loses its DOM validity when hidden. Discard its
    // rejected prefix in the same update before it can be scored or restored.
    if (numericInputError) {
      const next = { ...vals, ...updates };
      for (const input of calculatorContentRef.current.querySelectorAll("input[data-number-entry]")) {
        if (!incompleteEntry(input) || Object.hasOwn(updates, input.id)) continue;
        const field = def.fields.find((f) => f.id === input.id);
        if (field?.showIf && !field.showIf(next)) updates = { ...updates, [input.id]: "" };
      }
    }
    clearIncompleteNumbers(updates, editedId);
    batchUpdateFields(updates);
  };

  const reset = () => {
    clearIncompleteNumbers();
    resetCalculator();
    setNumericInputError(null);
    setCopied(false);
    setSnippetCopied(false);
    setComputeError(null);
  };

  const hasReportSnippet = useMemo(
    () => canBuildReportSnippet(def?.id, out),
    [def?.id, out],
  );
  const hasResultActions = Boolean(out && !Object.hasOwn(out, "Error"));

  // Format results as plain text for clipboard
  const formatResultsForClipboard = (results, calculatorName) => {
    const lines = [];
    lines.push(`${calculatorName} \u2014 Radulator`);
    lines.push("\u2500".repeat(36));

    const isSeparator = (key, value) => {
      const strValue = String(value);
      return (
        strValue.includes("\u2500") ||
        strValue.includes("\u2550") ||
        (key.trim() === "" && value === "") ||
        /^[-\u2500\u2550_]{3,}$/.test(strValue)
      );
    };

    for (const [key, value] of Object.entries(results)) {
      if (key.startsWith("_")) continue;
      if (key === "Download CSV") continue;
      if (isSeparator(key, value)) {
        lines.push("");
        continue;
      }
      if (key.trim() !== "" && String(value).trim() === "") {
        lines.push(`\n${key}`);
        continue;
      }
      lines.push(`${key}: ${value}`);
    }

    return lines.join("\n");
  };

  // Copy results to clipboard
  const handleCopyResults = async () => {
    if (!out || !def) return;
    const text = formatResultsForClipboard(out, def.name);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      trackResultsCopied(def.id, def.name);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: silently fail
    }
  };

  const handleCopyReportSnippet = async () => {
    if (!out || !def || !hasReportSnippet) return;

    const text = buildReportSnippet({ calculatorId: def.id, results: out });
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setSnippetCopied(true);
      setTimeout(() => setSnippetCopied(false), 2000);
    } catch {
      // Fallback: silently fail
    }
  };

  // Allow calculators to require complete input before calculation. MRE keeps
  // its legacy ROI-specific readiness check below.
  const canRun = useMemo(() => {
    if (typeof def?.canRun === "function" && !def.canRun(vals)) return false;
    if (def?.id !== "mr-elastography") return true;
    const parseValue = (val) => {
      if (val === undefined || val === null || val === "") return NaN;
      const parsed = parseFloat(String(val).replace(",", "."));
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : NaN;
    };
    const roisFromFields = [
      {
        kpa: parseValue(vals["roi1_kpa"]),
        area: parseValue(vals["roi1_area"]),
      },
      {
        kpa: parseValue(vals["roi2_kpa"]),
        area: parseValue(vals["roi2_area"]),
      },
      {
        kpa: parseValue(vals["roi3_kpa"]),
        area: parseValue(vals["roi3_area"]),
      },
      {
        kpa: parseValue(vals["roi4_kpa"]),
        area: parseValue(vals["roi4_area"]),
      },
    ].filter(
      (r) => Number.isFinite(r.kpa) && Number.isFinite(r.area) && r.area > 0,
    );
    const csv = String(vals["roi_csv"] || "");
    const roisFromCsv = csv
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => {
        const parts = line.split(/[;,\s]+/).filter(Boolean);
        const kpa = parseValue(parts[0]);
        const area = parseValue(parts[1]);
        return { kpa, area };
      })
      .filter(
        (r) => Number.isFinite(r.kpa) && Number.isFinite(r.area) && r.area > 0,
      );
    const roisFromRows = Array.isArray(mreRows)
      ? mreRows
          .map((r) => ({ kpa: parseValue(r?.kpa), area: parseValue(r?.area) }))
          .filter(
            (r) =>
              Number.isFinite(r.kpa) && Number.isFinite(r.area) && r.area > 0,
          )
      : [];
    return roisFromFields.length + roisFromCsv.length + roisFromRows.length > 0;
  }, [def, vals, mreRows]);

  const prostateVolumeMl = useMemo(() => {
    if (def?.id !== "prostate-volume" || !out) return NaN;
    const parsed = parseFloat(
      String(out["Prostate Volume (mL)"] ?? "").replace(/[^\d.]/g, ""),
    );
    return Number.isFinite(parsed) ? parsed : NaN;
  }, [def?.id, out]);

  return (
    <div className={`min-h-screen flex flex-col bg-background text-foreground transition-colors duration-300${showDisclaimer || showWelcome ? " pt-16 md:pt-0" : ""}`}>
      <a href="#main-content" className="skip-link">
        Skip to calculator
      </a>

      {/* Dismissible Medical Disclaimer Banner */}
      {showDisclaimer && (
        <div
          role="alert"
          className="bg-blue-50 dark:bg-sky-900/30 border-b border-blue-200 dark:border-sky-700 px-4 py-2 text-xs md:text-sm text-blue-800 dark:text-sky-200 flex items-center justify-between"
        >
          <p>
            <strong>Medical Disclaimer:</strong> For educational purposes only.
            Not a substitute for professional medical advice.{" "}
            <a
              href="/terms.html"
              className="underline ml-1 hover:text-blue-600 dark:hover:text-sky-300"
            >
              Learn more
            </a>
          </p>
          <button
            type="button"
            onClick={dismissDisclaimer}
            className="ml-4 text-blue-600 dark:text-sky-400 hover:text-blue-800 dark:hover:text-sky-200 font-medium text-sm transition-colors"
            aria-label="Dismiss medical disclaimer banner"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* One-time Welcome Card */}
      {showWelcome && (
        <WelcomeCard
          onDismiss={dismissWelcome}
          onOpenGuide={() => {
            dismissWelcome();
            setGuideOpen(true);
          }}
        />
      )}

      {/* Content wrapper for sidebar + main */}
      <div className="flex flex-1 overflow-hidden">
        {/* Mobile Header with Hamburger */}
        <div className="no-print md:hidden fixed top-0 left-0 right-0 z-40 bg-card border-b border-border shadow-sm px-4 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="p-2 -ml-2 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary transition-colors"
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            aria-controls="calculator-navigation"
          >
            <svg
              className="w-6 h-6 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
          <h1 className="text-lg font-bold text-foreground">Radulator</h1>
          <div className="flex items-center gap-0.5">
            <GuideButton
              onClick={() => {
                trackOnboarding("guide_opened", "mobile_header");
                setGuideOpen(true);
              }}
            />
            {/* Dark Mode Toggle - Mobile */}
            <button
              type="button"
              onClick={toggleDarkMode}
              className="p-2 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary transition-colors"
              aria-label={
                darkMode ? "Switch to light mode" : "Switch to dark mode"
              }
            >
              {darkMode ? (
                <svg
                  className="w-5 h-5 text-amber-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                  />
                </svg>
              ) : (
                <svg
                  className="w-5 h-5 text-slate-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Overlay */}
        {sidebarOpen && (
          <div
            className="md:hidden fixed inset-0 z-40 bg-black/60 dark:bg-black/70 backdrop-blur-sm transition-opacity"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar */}
        <aside
          id="calculator-navigation"
          aria-label="Calculator navigation"
          className={`
            fixed md:static inset-y-0 left-0 z-50 w-72 md:w-64
            bg-card border-r border-border shadow-lg md:shadow-sm
            transform transition-all duration-300 ease-in-out
            ${sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}
            p-4 space-y-2 overflow-y-auto
          `}
        >
          {/* Sidebar Header */}
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-2xl font-bold text-foreground">Radulator</h1>
            <div className="flex items-center gap-1">
              <GuideButton
                onClick={() => {
                  trackOnboarding("guide_opened", "sidebar_header");
                  setGuideOpen(true);
                }}
                className="hidden md:flex"
              />
              {/* Dark Mode Toggle - Desktop (hidden on mobile, shown in mobile header) */}
              <button
                type="button"
                onClick={toggleDarkMode}
                className="hidden md:flex p-2 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary transition-colors"
                aria-label={
                  darkMode ? "Switch to light mode" : "Switch to dark mode"
                }
              >
                {darkMode ? (
                  <svg
                    className="w-5 h-5 text-amber-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-5 h-5 text-slate-500"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                    />
                  </svg>
                )}
              </button>
              {/* Close button for mobile */}
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="md:hidden p-2 -mr-2 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary transition-colors"
                aria-label="Close navigation menu"
              >
                <svg
                  className="w-5 h-5 text-muted-foreground"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>

          {/* Calculator Search */}
          <div className="relative mb-4">
            <label htmlFor="calculator-search" className="sr-only">
              Search calculators
            </label>
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              id="calculator-search"
              type="text"
              placeholder="Search calculators..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-8 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-muted-foreground transition-colors"
              aria-label="Search calculators"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Clear search"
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
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            )}
          </div>

          {/* Tag Filter Bar */}
          {!searchQuery && (
            <div className="mb-4">
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tag) => (
                  <button
                    type="button"
                    key={tag}
                    onClick={() =>
                      setActiveTag((prev) => (prev === tag ? null : tag))
                    }
                    aria-pressed={activeTag === tag}
                    className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${
                      activeTag === tag
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              {activeTag && (
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  className="mt-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  Clear filter
                </button>
              )}
            </div>
          )}

          {/* Personal Section: Favorites + Recent */}
          {(favorites.length > 0 || recentCalcs.length > 0) && !searchQuery && (
            <div className="mb-3 p-2 bg-muted/30 dark:bg-muted/20 border border-border/50 rounded-lg space-y-2">
              {/* Favorites */}
              {favorites.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide px-1 mb-1 flex items-center gap-1">
                    <svg
                      className="w-3 h-3"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                    </svg>
                    Favorites
                  </h3>
                  <div className="space-y-0.5">
                    {favorites.map((calcId) => {
                      const calc = calcDefs.find((c) => c.id === calcId);
                      if (!calc) return null;
                      return (
                        <div
                          key={calc.id}
                          className={`w-full text-left px-2 py-1.5 rounded-md transition-colors text-sm flex items-center justify-between ${
                            calc.id === active
                              ? "bg-primary/10 text-primary font-medium border-l-2 border-primary"
                              : "hover:bg-background/60 dark:hover:bg-background/30 text-foreground"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectCalculator(calc, "Favorites")
                            }
                            className="min-w-0 flex-1 text-left"
                            aria-current={
                              calc.id === active ? "page" : undefined
                            }
                          >
                            <span className="block truncate">{calc.name}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(calc.id);
                            }}
                            className="ml-2 shrink-0 rounded p-1 text-amber-500 hover:text-amber-400 transition-colors"
                            aria-label={`Remove ${calc.name} from favorites`}
                            aria-pressed="true"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="currentColor"
                              viewBox="0 0 20 20"
                            >
                              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                            </svg>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Divider between Favorites and Recent */}
              {favorites.length > 0 &&
                recentCalcs.filter((id) => !favorites.includes(id)).length >
                  0 && <hr className="border-border/40" />}

              {/* Recent */}
              {recentCalcs.filter((id) => !favorites.includes(id)).length >
                0 && (
                <div>
                  <h3 className="text-xs font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide px-1 mb-1 flex items-center gap-1">
                    <svg
                      className="w-3 h-3"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    Recent
                  </h3>
                  <div className="space-y-0.5">
                    {recentCalcs
                      .filter((id) => !favorites.includes(id))
                      .slice(0, 3)
                      .map((calcId) => {
                        const calc = calcDefs.find((c) => c.id === calcId);
                        if (!calc) return null;
                        return (
                          <button
                            type="button"
                            key={calc.id}
                            onClick={() =>
                              handleSelectCalculator(calc, "Recent")
                            }
                            aria-current={
                              calc.id === active ? "page" : undefined
                            }
                            className={`w-full text-left px-2 py-1.5 rounded-md transition-colors text-sm ${
                              calc.id === active
                                ? "bg-primary/10 text-primary font-medium border-l-2 border-primary"
                                : "hover:bg-background/60 dark:hover:bg-background/30 text-muted-foreground"
                            }`}
                          >
                            {calc.name}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Calculator List by Category */}
          {(() => {
            const query = searchQuery.toLowerCase().trim();
            const filteredCategories = Object.entries(categories)
              .map(([categoryName, calcIds]) => {
                const filteredCalcs = calcIds.filter((calcId) => {
                  const calc = calcDefs.find((c) => c.id === calcId);
                  if (!calc) return false;
                  // Tag filter (skip when searching, since tag bar is hidden)
                  if (!query && activeTag && !calc.tags?.includes(activeTag))
                    return false;
                  if (!query) return true;
                  return (
                    calc.name.toLowerCase().includes(query) ||
                    calc.desc.toLowerCase().includes(query) ||
                    calc.id.toLowerCase().includes(query) ||
                    (calc.keywords &&
                      calc.keywords.some((kw) =>
                        kw.toLowerCase().includes(query),
                      )) ||
                    (calc.tags &&
                      calc.tags.some((tag) =>
                        tag.toLowerCase().includes(query),
                      ))
                  );
                });
                return [categoryName, filteredCalcs];
              })
              .filter(([, calcIds]) => calcIds.length > 0);

            if (query && filteredCategories.length === 0) {
              return (
                <div className="text-center py-8 text-muted-foreground">
                  <svg
                    className="w-12 h-12 mx-auto mb-3 opacity-40"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <p className="text-sm">No calculators found</p>
                  <p className="text-xs mt-1 opacity-75">
                    Try a different search term
                  </p>
                </div>
              );
            }

            return filteredCategories.map(([categoryName, calcIds]) => (
              <div key={categoryName}>
                {categoryName === "Feedback" && (
                  <hr className="border-border my-3" />
                )}
                <div className="space-y-1 mb-3">
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-2 mb-1">
                    {categoryName}
                  </h3>
                  {calcIds.map((calcId) => {
                    const calc = calcDefs.find((c) => c.id === calcId);
                    if (!calc) return null;
                    return (
                      <div
                        key={calc.id}
                        className={`w-full rounded-lg transition-colors text-sm flex items-center justify-between group ${
                          calc.id === active
                            ? "bg-primary/10 text-primary font-medium border-l-2 border-primary"
                            : "hover:bg-muted text-foreground"
                        }`}
                      >
                        <button
                          type="button"
                          data-calculator-id={calc.id}
                          data-calculator-category={categoryName}
                          onClick={() =>
                            handleSelectCalculator(calc, categoryName)
                          }
                          aria-current={
                            calc.id === active ? "page" : undefined
                          }
                          className="min-w-0 flex-1 px-3 py-2 text-left"
                        >
                          <span className="block truncate">{calc.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(calc.id);
                          }}
                          className={`mr-2 shrink-0 rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${
                            isFavorite(calc.id)
                              ? "opacity-100 text-amber-500"
                              : "text-muted-foreground hover:text-amber-500"
                          }`}
                          aria-pressed={isFavorite(calc.id)}
                          aria-label={
                            isFavorite(calc.id)
                              ? `Remove ${calc.name} from favorites`
                              : `Add ${calc.name} to favorites`
                          }
                        >
                          <svg
                            className="w-4 h-4"
                            fill={isFavorite(calc.id) ? "currentColor" : "none"}
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
                            />
                          </svg>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </aside>

        {/* Main Panel */}
        <main
          id="main-content"
          tabIndex={-1}
          aria-labelledby="calculator-heading"
          className="flex-1 p-4 pt-16 md:pt-4 md:p-8 flex justify-center overflow-y-auto"
        >
          <Card className="w-full max-w-4xl">
            <CardContent
              ref={calculatorContentRef}
              onInput={(event) => {
                if (!def?.isCustomComponent && event.target.hasAttribute("data-number-entry")) checkNumberEntry();
              }}
              className="space-y-6 p-8"
            >
              {!def ? (
                <CalculatorLoadState calculator={selectedDef} error={loadErrorId === selectedDef?.id} />
              ) : (
              <ErrorBoundary key={def.id}>
              <header>
                <h2
                  id="calculator-heading"
                  className="text-xl font-semibold mb-1 text-foreground"
                  data-testid="calculator-title"
                >
                  {def.name}
                </h2>
                <p
                  className="text-sm text-muted-foreground"
                  data-testid="calculator-description"
                >
                  {def.desc}
                </p>
                {def.guidelineVersion && (
                  <VersionHistoryDisclosure
                    calculatorId={def.id}
                    calculatorName={def.name}
                    guidelineVersion={def.guidelineVersion}
                    history={def.versionHistory}
                    onCitationClick={trackOutboundLink}
                  />
                )}
              </header>

              {def.info && (
                <div
                  className="bg-primary/5 dark:bg-primary/10 border border-primary/20 rounded-md p-4 text-sm space-y-4"
                  data-testid="calculator-info"
                >
                  <div
                    className={
                      def.info.image
                        ? "grid grid-cols-1 lg:grid-cols-2 gap-4"
                        : ""
                    }
                  >
                    <div>
                      <p
                        className="whitespace-pre-line text-foreground/90"
                        data-testid="calculator-info-text"
                      >
                        {def.info.text}
                      </p>
                      {def.info.link && (
                        <Button
                          className="mt-2"
                          aria-label={`Open ${def.info.link.label} for ${def.name}`}
                          onClick={() => {
                            trackOutboundLink(
                              def.info.link.url,
                              "info_button",
                              def.id,
                            );
                            window.open(def.info.link.url, "_blank");
                          }}
                        >
                          {def.info.link.label}
                        </Button>
                      )}
                    </div>
                    {def.info.image && (
                      <div className="flex justify-center">
                        <img
                          src={def.info.image}
                          alt={`${def.name} reference diagram`}
                          className="max-w-full h-auto rounded-md border border-border"
                          style={{ maxHeight: "300px" }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {def.isCustomComponent ? (
                <def.Component />
              ) : (
                <FieldsWithSections
                  findIncompleteNumber={incompleteNumber}
                  fields={numericInputError
                    ? def.fields.filter((field) => field.type !== "derived")
                    : def.fields}
                  vals={vals}
                  onFieldChange={(id, value) => {
                    if (numericInputError) applyFieldUpdates({ [id]: value }, id);
                    else updateField(id, value);
                  }}
                  onBatchUpdate={applyFieldUpdates}
                />
              )}

              {/* MR Elastography Dynamic Rows */}
              {def.id === "mr-elastography" && (
                <div className="space-y-3" aria-label="Dynamic ROI table">
                  <h4 className="font-medium text-foreground">Dynamic ROIs</h4>
                  <p className="text-sm text-muted-foreground">
                    Tip: You can paste multiple pairs in the CSV box above, or
                    add rows here. Use decimals and consistent units.
                  </p>
                  <div className="grid grid-cols-3 gap-4 font-medium text-foreground">
                    <div>Slice / ROI</div>
                    <div>Stiffness (kPa)</div>
                    <div>ROI Area</div>
                  </div>
                  {mreRows.map((r, i) => {
                    const parseValue = (val) => {
                      if (val === undefined || val === null || val === "")
                        return NaN;
                      const parsed = parseFloat(String(val).replace(",", "."));
                      return Number.isFinite(parsed) && parsed >= 0
                        ? parsed
                        : NaN;
                    };
                    const kpaNum = parseValue(r.kpa);
                    const areaNum = parseValue(r.area);
                    const kpaInvalid = r.kpa !== "" && !Number.isFinite(kpaNum);
                    const areaInvalid =
                      r.area !== "" &&
                      (!Number.isFinite(areaNum) || areaNum <= 0);
                    return (
                      <div
                        key={i}
                        className="grid grid-cols-3 gap-4 items-center"
                      >
                        <div className="text-muted-foreground">#{i + 1}</div>
                        <Input
                          placeholder="e.g., 2.8"
                          value={r.kpa}
                          inputMode="decimal"
                          className={kpaInvalid ? "border-red-500" : ""}
                          aria-invalid={kpaInvalid ? "true" : "false"}
                          aria-label={`ROI ${i + 1} stiffness in kPa`}
                          onChange={(e) =>
                            updateMreRow(i, { kpa: e.target.value })
                          }
                        />
                        <div className="flex gap-2">
                          <Input
                            placeholder="e.g., 50.0"
                            value={r.area}
                            inputMode="decimal"
                            className={areaInvalid ? "border-red-500" : ""}
                            aria-invalid={areaInvalid ? "true" : "false"}
                            aria-label={`ROI ${i + 1} area in cm²`}
                            onChange={(e) =>
                              updateMreRow(i, { area: e.target.value })
                            }
                          />
                          <Button
                            variant="secondary"
                            onClick={() => removeMreRow(i)}
                            disabled={mreRows.length <= 1}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  <Button variant="secondary" onClick={addMreRow}>
                    Add ROI
                  </Button>
                </div>
              )}

              {/* IPSS Dynamic Rows */}
              {def.id === "ipss" && (
                <div className="space-y-3" aria-label="Post-CRH Sample Table">
                  <h4 className="font-medium text-foreground">
                    Post-CRH Stimulation Samples
                  </h4>
                  <p className="text-sm text-muted-foreground">
                    Enter actual post-CRH sampling times and simultaneous left,
                    right and peripheral ACTH in pg/mL; optional prolactin in ng/mL.
                    Use the same units for each analyte across all samples. Enter
                    all three prolactin values or leave that set blank. Samples
                    identify the measured ACTH peak, not a surgical side.
                  </p>
                  <div className="overflow-x-auto print:overflow-visible">
                    <div className="grid grid-cols-8 gap-2 font-medium text-xs min-w-[56rem] text-foreground print:min-w-0 print:grid-cols-7">
                      <div>Time</div>
                      <div>Lt ACTH</div>
                      <div>Rt ACTH</div>
                      <div>Per ACTH</div>
                      <div>Lt PRL</div>
                      <div>Rt PRL</div>
                      <div>Per PRL</div>
                      <div className="print:hidden">Action</div>
                    </div>
                    {ipssRows.map((r, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-8 gap-2 items-center min-w-[56rem] [&>input]:min-w-0 print:min-w-0 print:grid-cols-7"
                      >
                        <Input
                          placeholder="+3"
                          value={r.time}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} time in minutes`}
                          onChange={(e) =>
                            updateIpssRow(i, { time: e.target.value })
                          }
                        />
                        <Input
                          placeholder="pg/mL"
                          value={r.leftACTH}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} left ACTH`}
                          onChange={(e) =>
                            updateIpssRow(i, { leftACTH: e.target.value })
                          }
                        />
                        <Input
                          placeholder="pg/mL"
                          value={r.rightACTH}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} right ACTH`}
                          onChange={(e) =>
                            updateIpssRow(i, { rightACTH: e.target.value })
                          }
                        />
                        <Input
                          placeholder="pg/mL"
                          value={r.periphACTH}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} peripheral ACTH`}
                          onChange={(e) =>
                            updateIpssRow(i, { periphACTH: e.target.value })
                          }
                        />
                        <Input
                          placeholder="ng/mL"
                          value={r.leftPRL}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} left prolactin`}
                          onChange={(e) =>
                            updateIpssRow(i, { leftPRL: e.target.value })
                          }
                        />
                        <Input
                          placeholder="ng/mL"
                          value={r.rightPRL}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} right prolactin`}
                          onChange={(e) =>
                            updateIpssRow(i, { rightPRL: e.target.value })
                          }
                        />
                        <Input
                          placeholder="ng/mL"
                          value={r.periphPRL}
                          inputMode="decimal"
                          className="text-sm"
                          aria-label={`Post-CRH sample ${i + 1} peripheral prolactin`}
                          onChange={(e) =>
                            updateIpssRow(i, { periphPRL: e.target.value })
                          }
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => removeIpssRow(i)}
                          disabled={ipssRows.length <= 1}
                          aria-label={`Remove Post-CRH sample ${i + 1}`}
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button variant="secondary" onClick={addIpssRow}>
                      Add Sample Time Point
                    </Button>
                  </div>
                </div>
              )}

              {!canRun && def.id === "mr-elastography" && (
                <p className="text-xs text-muted-foreground" role="note">
                  Enter at least one valid ROI (kPa and area &gt; 0) in fields,
                  CSV, or dynamic rows to enable Calculate.
                </p>
              )}
              {!canRun && def.canRunMessage && (
                <p
                  id={`${def.id}-calculate-requirements`}
                  className="text-xs text-muted-foreground"
                  role="status"
                >
                  {def.canRunMessage}
                </p>
              )}
              {numericInputError && !def.isCustomComponent && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-100"
                >
                  <h3 className="text-sm font-semibold">
                    Enter a valid number before calculating
                  </h3>
                  <p className="mt-1 text-sm text-red-800 dark:text-red-200">
                    {numericInputError}
                  </p>
                </div>
              )}
              {computeError && !def.isCustomComponent && (
                <div
                  ref={computeErrorRef}
                  role="alert"
                  tabIndex={-1}
                  aria-labelledby="compute-error-title"
                  aria-describedby="compute-error-description"
                  className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900 outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-100"
                >
                  <h3
                    id="compute-error-title"
                    className="text-sm font-semibold"
                  >
                    This calculator could not finish the calculation
                  </h3>
                  <p
                    id="compute-error-description"
                    className="mt-1 text-sm text-red-800 dark:text-red-200"
                  >
                    {computeError.message}
                  </p>
                  <Button className="mt-3" variant="secondary" onClick={run}>
                    Try calculation again
                  </Button>
                </div>
              )}
              {!def.isCustomComponent && (
                <div
                  className={def.showReset ? "grid grid-cols-2 gap-3" : undefined}
                >
                  <Button
                    className="w-full"
                    onClick={run}
                    disabled={!canRun}
                    aria-disabled={!canRun}
                    aria-describedby={
                      !canRun && def.canRunMessage
                        ? `${def.id}-calculate-requirements`
                        : undefined
                    }
                  >
                    Calculate
                  </Button>
                  {def.showReset && (
                    <Button
                      className="w-full"
                      type="button"
                      variant="secondary"
                      onClick={reset}
                      disabled={Object.keys(vals).length === 0 && !out && !numericInputError}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              )}

              {out && !def.isCustomComponent && (
                <>
                  <ResultDisplay
                    results={out}
                    calculatorId={def.id}
                    onDownload={(filename, calcId) =>
                      trackCSVDownload(filename, calcId)
                    }
                  />
                  {/* Calculator-specific interpretive notes */}
                  {def.id === "prostate-volume" &&
                    prostateVolumeMl <= 30 && (
                      <div className="mt-3 p-3 bg-green-50 dark:bg-green-950/50 border border-green-200 dark:border-green-800 rounded-lg">
                        <div className="flex items-center text-green-800 dark:text-green-300">
                          <svg
                            className="w-4 h-4 mr-2"
                            fill="currentColor"
                            viewBox="0 0 20 20"
                          >
                            <path
                              fillRule="evenodd"
                              d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                              clipRule="evenodd"
                            />
                          </svg>
                          <span className="font-medium">
                            Normal prostate volume (≤30 cm³).
                          </span>
                        </div>
                      </div>
                    )}
                  {/* Copy & Print Results Buttons */}
                  {hasResultActions && (
                  <div className="mt-4 flex flex-wrap justify-end gap-2 no-print">
                    {hasReportSnippet && (
                      <button
                        type="button"
                        onClick={handleCopyReportSnippet}
                        className="inline-flex items-center px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 rounded-md hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                        aria-label={
                          snippetCopied
                            ? "Report snippet copied"
                            : "Copy Report Snippet"
                        }
                        title="Copy values-only educational report snippet"
                      >
                        {snippetCopied ? (
                          <Check
                            aria-hidden="true"
                            className="w-4 h-4 mr-1.5"
                          />
                        ) : (
                          <ClipboardList
                            aria-hidden="true"
                            className="w-4 h-4 mr-1.5"
                          />
                        )}
                        <span aria-live="polite">
                          {snippetCopied
                            ? "Snippet Copied!"
                            : "Copy Report Snippet"}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyResults}
                      className="inline-flex items-center px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 rounded-md hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                      aria-label={copied ? "Results copied" : "Copy results"}
                    >
                      {copied ? (
                        <svg
                          className="w-4 h-4 mr-1.5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      ) : (
                        <svg
                          className="w-4 h-4 mr-1.5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3"
                          />
                        </svg>
                      )}
                      <span aria-live="polite">
                        {copied ? "Copied!" : "Copy Results"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 rounded-md hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors print-button"
                    >
                      <svg
                        className="w-4 h-4 mr-1.5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
                        />
                      </svg>
                      Print Results
                    </button>
                  </div>
                  )}
                </>
              )}

              {/* References */}
              {def.refs && def.refs.length > 0 && (
                <CollapsibleReferences
                  refs={def.refs}
                  calculatorId={def.id}
                  onLinkClick={trackOutboundLink}
                />
              )}
              </ErrorBoundary>
              )}
            </CardContent>
          </Card>
        </main>
      </div>

      {/* Footer */}
      <footer className="bg-card border-t border-border py-3 px-4 text-xs text-muted-foreground">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-2">
          <p className="text-center md:text-left">
            For educational purposes only.{" "}
            <a
              href="/terms.html"
              className="hover:underline hover:text-foreground transition-colors"
            >
              Full disclaimer
            </a>
          </p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleDarkMode}
              className="p-1.5 rounded-md hover:bg-muted transition-colors theme-toggle-animate"
              aria-label={
                darkMode ? "Switch to light mode" : "Switch to dark mode"
              }
            >
              {darkMode ? (
                <svg
                  className="w-4 h-4 text-amber-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                  />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4 text-slate-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                  />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                trackOnboarding("guide_opened", "footer");
                setGuideOpen(true);
              }}
              className="hover:text-foreground hover:underline transition-colors"
              data-testid="footer-guide-link"
            >
              Guide
            </button>
            <a
              href="/about.html"
              className="hover:text-foreground hover:underline transition-colors"
            >
              About
            </a>
            <a
              href="/privacy.html"
              className="hover:text-foreground hover:underline transition-colors"
            >
              Privacy
            </a>
            <a
              href="/terms.html"
              className="hover:text-foreground hover:underline transition-colors"
            >
              Terms
            </a>
            <span>&copy; {new Date().getFullYear()} Radulator</span>
          </div>
        </div>
      </footer>

      {/* User Guide Overlay */}
      <GuideOverlay isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
