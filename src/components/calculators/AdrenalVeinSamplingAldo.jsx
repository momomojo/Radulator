import { buildPhase } from "./avsAldosteroneReport.js";
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const AVSHyperaldo = {
  id: "avs-hyperaldo",
  category: "Interventional",
  name: "Adrenal Vein Sampling – Aldosterone",
  desc: "Comprehensive primary aldosteronism AVS indices with sample selection and pre/post-ACTH comparison.",
  keywords: ["AVS", "aldosterone", "hyperaldosteronism", "Conn syndrome", "PA"],
  tags: ["Interventional", "Endocrinology", "Adrenal"],
  metaDesc:
    "Free Adrenal Vein Sampling Calculator for primary hyperaldosteronism. Calculate selectivity index, lateralization index, CSI and RASI with protocol-specific context. CSV export included.",
  info: {
    text: "Compare aldosterone and cortisol from selected adrenal and peripheral samples for primary aldosteronism. Review each protocol separately. If both IVC sites are entered, choose one for both hormones. For repeated draws, review each SI and A/C, then select paired samples according to your protocol.\n\nConfirm selectivity before interpreting lateralization. Published criteria differ at stimulated SI 5 and LI 4. Timing, cortisol cosecretion, medications, assay limits and local protocol matter. The calculator does not select a treatment.",
  },
  isCustomComponent: true,
  Component: function AVSHyperaldoCalculator() {
    const nextSampleId = React.useRef(0);
    const makeSample = () => ({
      id: `avs-aldo-draw-${nextSampleId.current++}`,
      time: "",
      aldosterone: "",
      cortisol: "",
    });

    // Patient metadata
    const [patientInitials, setPatientInitials] = useState("");
    const [procedureDate, setProcedureDate] = useState("");
    const [sideOfNodule, setSideOfNodule] = useState("");
    const [notes, setNotes] = useState("");

    // Protocol selection
    const [protocol, setProtocol] = useState("post"); // "pre", "post", or "both"

    // PRE-ACTH measurements
    const [preInfrarenalIVCAld, setPreInfrarenalIVCAld] = useState("");
    const [preInfrarenalIVCCort, setPreInfrarenalIVCCort] = useState("");
    const [preSuprarenalIVCAld, setPreSuprarenalIVCAld] = useState("");
    const [preSuprarenalIVCCort, setPreSuprarenalIVCCort] = useState("");
    const [preLeftSamples, setPreLeftSamples] = useState(() => [makeSample()]);
    const [preRightSamples, setPreRightSamples] = useState(() => [makeSample()]);

    // POST-ACTH measurements
    const [postInfrarenalIVCAld, setPostInfrarenalIVCAld] = useState("");
    const [postInfrarenalIVCCort, setPostInfrarenalIVCCort] = useState("");
    const [postSuprarenalIVCAld, setPostSuprarenalIVCAld] = useState("");
    const [postSuprarenalIVCCort, setPostSuprarenalIVCCort] = useState("");
    const [postLeftSamples, setPostLeftSamples] = useState(() => [makeSample()]);
    const [postRightSamples, setPostRightSamples] = useState(() => [makeSample()]);

    const calculator = React.useRef(null);
    const [results, setResults] = useState(null);

    // Unit selections
    const [aldoUnits, setAldoUnits] = useState("ng/dL"); // "ng/dL" or "pg/mL"
    const [cortUnits, setCortUnits] = useState("µg/dL"); // "µg/dL" or "nmol/L"

    // Helper functions for managing samples
    const addSample = (setter, samples, maxCount, prefix, side) => {
      if (samples.length < maxCount) {
        setResults(null);
        choose(prefix, side, undefined);
        setter([...samples, makeSample()]);
      }
    };

    const removeSample = (setter, samples, index, prefix, side) => {
      if (samples.length > 1) {
        setResults(null);
        choose(prefix, side, undefined);
        setter(samples.filter((_, i) => i !== index));
      }
    };

    const updateSample = (setter, samples, index, field, value) => {
      const updated = [...samples];
      updated[index] = { ...updated[index], [field]: value };
      setter(updated);
    };

    const [comparisons, setComparisons] = useState({ Pre: {}, Post: {} });

    function choose(prefix, key, value) {
      setResults(null);
      setComparisons((previous) => ({
        ...previous,
        [prefix]: { ...previous[prefix], [key]: value },
      }));
    }

    const inputs = [
      {
        prefix: "Pre",
        infra: {
          aldosterone: preInfrarenalIVCAld,
          cortisol: preInfrarenalIVCCort,
        },
        supra: {
          aldosterone: preSuprarenalIVCAld,
          cortisol: preSuprarenalIVCCort,
        },
        left: preLeftSamples,
        right: preRightSamples,
      },
      {
        prefix: "Post",
        infra: {
          aldosterone: postInfrarenalIVCAld,
          cortisol: postInfrarenalIVCCort,
        },
        supra: {
          aldosterone: postSuprarenalIVCAld,
          cortisol: postSuprarenalIVCCort,
        },
        left: postLeftSamples,
        right: postRightSamples,
      },
    ];
    function changeUnits(hormone, unit) {
      const populated =
        inputs.some(({ infra, supra, left, right }) =>
          [infra, supra, ...left, ...right].some(
            (sample) => sample[hormone] !== "",
          ),
        ) ||
        Array.from(
          calculator.current.querySelectorAll(`[data-analyte="${hormone}"]`),
        ).some((field) => field.validity.badInput);
      const isAldosterone = hormone === "aldosterone";
      if (populated) {
        if (
          !window.confirm(
            "Switch to " +
              unit +
              " and clear all " +
              hormone +
              " readings in both pre- and post-ACTH samples, including hidden draws? Re-enter them in the new units. Other measurements and times will be kept.",
          )
        )
          return;

        const clearIVC = isAldosterone
          ? [
              setPreInfrarenalIVCAld,
              setPreSuprarenalIVCAld,
              setPostInfrarenalIVCAld,
              setPostSuprarenalIVCAld,
            ]
          : [
              setPreInfrarenalIVCCort,
              setPreSuprarenalIVCCort,
              setPostInfrarenalIVCCort,
              setPostSuprarenalIVCCort,
            ];
        for (const setValue of clearIVC) setValue("");
        for (const setDraws of [
          setPreLeftSamples,
          setPreRightSamples,
          setPostLeftSamples,
          setPostRightSamples,
        ]) {
          setDraws((draws) =>
            draws.map((draw) => ({ ...draw, [hormone]: "" })),
          );
        }
        setComparisons({ Pre: {}, Post: {} });
      }
      if (isAldosterone) setAldoUnits(unit);
      else setCortUnits(unit);
    }

    // An unfinished date or time segment may not fire an input event.
    const invalidateIncomplete = ({ target }) => {
      if (results?.phases && target.validity?.badInput) setResults(null);
    };

    // An unfinished native entry exposes the same value as a blank field.
    // Resolve it before unmounting its phase, so the browser keeps the edit.
    const incompleteEntry = (selector) => {
      for (const input of calculator.current.querySelectorAll(selector)) {
        if (!input.validity.badInput) continue;
        const label =
          input.getAttribute("aria-label") || input.labels[0]?.textContent;
        setResults({
          error: `Check ${label}. Enter a complete ${input.type} or clear the field before continuing.`,
        });
        input.focus();
        return true;
      }
      return false;
    };

    const changeProtocol = ({ target: { value } }) => {
      const outgoing = value === "pre" ? "Post" : "Pre";
      if (value !== "both" && incompleteEntry(`[data-phase="${outgoing}"] input`))
        return;
      setProtocol(value);
    };

    const calculate = () => {
      if (incompleteEntry("input")) return;
      const phases = inputs
        .filter(
          ({ prefix }) =>
            protocol === "both" || prefix.toLowerCase() === protocol,
        )
        .map((phase) =>
          buildPhase({
            ...phase,
            selection: comparisons[phase.prefix],
            aldoUnits,
            cortUnits,
          }),
        );
      if (phases.every((phase) => phase.empty)) {
        setResults({
          error:
            "Insufficient data. Enter measured concentrations before calculating.",
        });
        return;
      }
      const warning =
        phases.length === 2 && phases.some((phase) => phase.incomplete)
          ? "Incomplete data for comparison view. Review missing values separately for each protocol."
          : "";
      setResults({ phases, warning });
    };

    const units =
      "A/C uses aldosterone (ng/dL) divided by cortisol (µg/dL). SI is adrenal / IVC cortisol. LI is higher / lower adrenal A/C.";
    const ratios =
      "CR and AV/IVC are raw ratios of the lower and higher measured A/C to IVC A/C, respectively. This report labels them CSI and RASI only for a distinct higher side, both post-ACTH SI >5 and an excluded bilateral suppression pattern. The numerical ranking alone cannot establish clinical dominance.";
    const headings = [
      "Sample",
      "Time",
      "Aldosterone (" + aldoUnits + ")",
      "Cortisol (" + cortUnits + ")",
    ];
    const downloadCSV = () => {
      const lines = [
        ["AVS – Aldosterone"],
        ["Initials", patientInitials],
        ["Procedure date", procedureDate],
        ["Side of nodule", sideOfNodule],
        ["Notes", notes],
        [units],
        [ratios],
        [results.warning],
      ];
      for (const phase of results.phases) {
        lines.push(
          [phase.prefix + "-ACTH Results"],
          [phase.summary],
          headings,
          ...phase.rows,
          ["Index", "Value", "Reason"],
          ...phase.fields.map(([name, value, reason]) => [
            name === "LI" ? "Lateralization Index (LI):" : name + ":",
            value,
            reason,
          ]),
          ...phase.warnings.map((text) => ["Verify", text]),
          ...phase.comments.map((text) => ["Interpretation", text]),
        );
      }
      const escape = (value) => {
        const text = String(value);
        const plain =
          /^\s*[=@+-]/.test(text) && !Number.isFinite(Number(text))
            ? "'" + text
            : text;
        return /[",\r\n]/.test(plain)
          ? '"' + plain.replaceAll('"', '""') + '"'
          : plain;
      };
      const csv = lines.map((line) => line.map(escape).join(",")).join("\r\n");
      const link = document.createElement("a");
      link.download = "AVS_Aldosterone.csv";
      link.href = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };

    const renderSampleInputs = (
      samples,
      setter,
      maxCount,
      label,
      prefix,
      side,
    ) => (
      <div>
        <h4 className="font-medium mb-2">{label}</h4>
        {samples.map((sample, index) => (
          <div
            key={sample.id}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-2 items-end"
          >
            <div className="space-y-1">
              <Label className="text-xs">Time</Label>
              <Input
                type="time"
                aria-label={`${label} sample ${index + 1} time`}
                value={sample.time}
                onChange={(e) =>
                  updateSample(setter, samples, index, "time", e.target.value)
                }
              />
            </div>
            <div className="space-y-1">
              <Label
                className="text-xs"
                title="Aldosterone measured in this adrenal draw."
              >
                Aldosterone <span className="text-gray-500">({aldoUnits})</span>
              </Label>
              <Input
                key={`${sample.id}-${aldoUnits}`}
                type="number"
                aria-label={`${label} sample ${index + 1} aldosterone`}
                data-analyte="aldosterone"
                value={sample.aldosterone}
                onChange={(e) =>
                  updateSample(
                    setter,
                    samples,
                    index,
                    "aldosterone",
                    e.target.value,
                  )
                }
              />
            </div>
            <div className="space-y-1">
              <Label
                className="text-xs"
                title="Cortisol from the same draw as aldosterone."
              >
                Cortisol <span className="text-gray-500">({cortUnits})</span>
              </Label>
              <Input
                key={`${sample.id}-${cortUnits}`}
                type="number"
                aria-label={`${label} sample ${index + 1} cortisol`}
                data-analyte="cortisol"
                value={sample.cortisol}
                onChange={(e) =>
                  updateSample(
                    setter,
                    samples,
                    index,
                    "cortisol",
                    e.target.value,
                  )
                }
              />
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => removeSample(setter, samples, index, prefix, side)}
              disabled={samples.length === 1}
              aria-label={`Remove ${label} sample ${index + 1}`}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => addSample(setter, samples, maxCount, prefix, side)}
          disabled={samples.length >= maxCount}
          aria-label={`Add ${label} sample`}
        >
          + Add Sample
        </Button>
      </div>
    );

    const renderProtocolInputs = (
      prefix,
      infraAld,
      setInfraAld,
      infraCort,
      setInfraCort,
      supraAld,
      setSupraAld,
      supraCort,
      setSupraCort,
      leftSamples,
      setLeftSamples,
      rightSamples,
      setRightSamples,
    ) => (
      <div data-phase={prefix} className="space-y-4 border rounded-md p-4 bg-gray-50">
        <h3 className="font-semibold text-lg">{prefix}-Cosyntropin Protocol</h3>

        {/* IVC */}
        <div>
          <h4 className="font-medium mb-2">IVC Measurements</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label
                className="text-xs"
                title="Peripheral vein baseline aldosterone level. Used to calculate A:C ratio for comparison with adrenal vein samples."
              >
                Infrarenal IVC Aldosterone{" "}
                <span className="text-gray-500">({aldoUnits})</span>
              </Label>
              <Input
                key={`${prefix}-infra-aldosterone-${aldoUnits}`}
                type="number"
                aria-label={`${prefix} infrarenal IVC aldosterone`}
                data-analyte="aldosterone"
                value={infraAld}
                onChange={(e) => {
                  choose(prefix, "site", undefined);
                  setInfraAld(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label
                className="text-xs"
                title="Peripheral vein baseline cortisol level. Used to verify cannulation (Selectivity Index = AV Cortisol / IVC Cortisol)."
              >
                Infrarenal IVC Cortisol{" "}
                <span className="text-gray-500">({cortUnits})</span>
              </Label>
              <Input
                key={`${prefix}-infra-cortisol-${cortUnits}`}
                type="number"
                aria-label={`${prefix} infrarenal IVC cortisol`}
                data-analyte="cortisol"
                value={infraCort}
                onChange={(e) => {
                  choose(prefix, "site", undefined);
                  setInfraCort(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                Suprarenal IVC Aldosterone{" "}
                <span className="text-gray-500">({aldoUnits})</span>
              </Label>
              <Input
                key={`${prefix}-supra-aldosterone-${aldoUnits}`}
                type="number"
                aria-label={`${prefix} suprarenal IVC aldosterone`}
                data-analyte="aldosterone"
                value={supraAld}
                onChange={(e) => {
                  choose(prefix, "site", undefined);
                  setSupraAld(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                Suprarenal IVC Cortisol{" "}
                <span className="text-gray-500">({cortUnits})</span>
              </Label>
              <Input
                key={`${prefix}-supra-cortisol-${cortUnits}`}
                type="number"
                aria-label={`${prefix} suprarenal IVC cortisol`}
                data-analyte="cortisol"
                value={supraCort}
                onChange={(e) => {
                  choose(prefix, "site", undefined);
                  setSupraCort(e.target.value);
                }}
              />
            </div>
          </div>
        </div>

        {Boolean((infraAld || infraCort) && (supraAld || supraCort)) && (
          <label className="block text-sm font-semibold">
            {prefix} IVC reference site
            <select
              className="mt-1 w-full rounded border p-2 font-normal"
              aria-label={prefix + " IVC reference site"}
              value={comparisons[prefix].site || ""}
              onChange={(e) => choose(prefix, "site", e.target.value)}
            >
              <option value="">Select one IVC site for both hormones</option>
              <option value="infra">Infrarenal IVC</option>
              <option value="supra">Suprarenal IVC</option>
            </select>
          </label>
        )}
        {(leftSamples.length > 1 || rightSamples.length > 1) && (
          <div className="space-y-2 text-sm">
            <p>
              Repeated draws can vary with timing and stimulation. Select the
              specific samples to compare under your local protocol. Check
              timing and selectivity. Samples are not pooled.
            </p>
            {[
              ["Left", leftSamples],
              ["Right", rightSamples],
            ].map(
              ([side, draws]) =>
                draws.length > 1 && (
                  <label key={side} className="block font-semibold">
                    {prefix} {side} draw for comparison
                    <select
                      className="mt-1 w-full rounded border p-2 font-normal"
                      aria-label={prefix + " " + side + " draw for comparison"}
                      value={comparisons[prefix][side.toLowerCase()] ?? ""}
                      onChange={(e) =>
                        choose(
                          prefix,
                          side.toLowerCase(),
                          e.target.value === ""
                            ? undefined
                            : Number(e.target.value),
                        )
                      }
                    >
                      <option value="">Choose sample</option>
                      {draws.map(({ time }, index) => (
                        <option key={index} value={index}>
                          {side} AV {index + 1} · {time || "time unspecified"}
                        </option>
                      ))}
                    </select>
                  </label>
                ),
            )}
          </div>
        )}
        {/* Left AV */}
        {renderSampleInputs(
          leftSamples,
          setLeftSamples,
          2,
          `${prefix} Left Adrenal Vein`,
          prefix,
          "left",
        )}

        {/* Right AV */}
        {renderSampleInputs(
          rightSamples,
          setRightSamples,
          4,
          `${prefix} Right Adrenal Vein`,
          prefix,
          "right",
        )}
      </div>
    );

    return (
      <div
        ref={calculator}
        className="space-y-6"
        onInput={() => setResults(null)}
        onChangeCapture={() => setResults(null)}
        onKeyUp={invalidateIncomplete}
        onBlur={invalidateIncomplete}
      >
        {/* Patient Metadata */}
        <div className="bg-blue-50 border border-blue-200 rounded-md p-4">
          <h3 className="font-semibold mb-3">Patient Information</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-patient-initials">
                Patient Initials
              </Label>
              <Input
                id="avs-aldo-patient-initials"
                value={patientInitials}
                onChange={(e) => setPatientInitials(e.target.value)}
                placeholder="e.g., JD"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-procedure-date">Date of Procedure</Label>
              <Input
                id="avs-aldo-procedure-date"
                type="date"
                value={procedureDate}
                onChange={(e) => setProcedureDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-side-of-nodule">Side of Nodule</Label>
              <select
                id="avs-aldo-side-of-nodule"
                className="w-full border rounded p-2"
                value={sideOfNodule}
                onChange={(e) => setSideOfNodule(e.target.value)}
              >
                <option value="">Select...</option>
                <option value="Left">Left</option>
                <option value="Right">Right</option>
                <option value="Bilateral">Bilateral</option>
                <option value="None visible">None visible</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-notes">
                Notes (e.g., microcatheter used)
              </Label>
              <Input
                id="avs-aldo-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional"
              />
            </div>
          </div>
        </div>

        {/* Unit Selection */}
        <div className="bg-gray-50 border border-gray-200 rounded-md p-4">
          <h3 className="font-semibold mb-3">Laboratory Units</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-aldosterone-units">
                Aldosterone Units
              </Label>
              <select
                id="avs-aldo-aldosterone-units"
                className="w-full border rounded p-2"
                value={aldoUnits}
                onChange={(e) => changeUnits("aldosterone", e.target.value)}
              >
                <option value="ng/dL">ng/dL (nanograms per deciliter)</option>
                <option value="pg/mL">pg/mL (picograms per milliliter)</option>
              </select>
              <p className="text-xs text-gray-600">1 ng/dL = 10 pg/mL</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-aldo-cortisol-units">Cortisol Units</Label>
              <select
                id="avs-aldo-cortisol-units"
                className="w-full border rounded p-2"
                value={cortUnits}
                onChange={(e) => changeUnits("cortisol", e.target.value)}
              >
                <option value="µg/dL">µg/dL (micrograms per deciliter)</option>
                <option value="nmol/L">nmol/L (nanomoles per liter)</option>
              </select>
              <p className="text-xs text-gray-600">1 µg/dL = 27.59 nmol/L</p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-2 italic">
            All calculations are performed using standard units (ng/dL for
            aldosterone, µg/dL for cortisol) regardless of your input units.
          </p>
        </div>

        {/* Protocol Selection */}
        <fieldset>
          <legend className="font-semibold text-foreground">Protocol</legend>
          <div className="flex gap-4 mt-2">
            <label className="flex items-center gap-2">
              <input
                name="avs-aldo-protocol"
                type="radio"
                value="pre"
                checked={protocol === "pre"}
                onChange={changeProtocol}
              />
              <span>Pre-ACTH only</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                name="avs-aldo-protocol"
                type="radio"
                value="post"
                checked={protocol === "post"}
                onChange={changeProtocol}
              />
              <span>Post-ACTH only</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                name="avs-aldo-protocol"
                type="radio"
                value="both"
                checked={protocol === "both"}
                onChange={changeProtocol}
              />
              <span>Both (comparison view)</span>
            </label>
          </div>
        </fieldset>

        {/* PRE-ACTH Inputs */}
        {(protocol === "pre" || protocol === "both") &&
          renderProtocolInputs(
            "Pre",
            preInfrarenalIVCAld,
            setPreInfrarenalIVCAld,
            preInfrarenalIVCCort,
            setPreInfrarenalIVCCort,
            preSuprarenalIVCAld,
            setPreSuprarenalIVCAld,
            preSuprarenalIVCCort,
            setPreSuprarenalIVCCort,
            preLeftSamples,
            setPreLeftSamples,
            preRightSamples,
            setPreRightSamples,
          )}

        {/* POST-ACTH Inputs */}
        {(protocol === "post" || protocol === "both") &&
          renderProtocolInputs(
            "Post",
            postInfrarenalIVCAld,
            setPostInfrarenalIVCAld,
            postInfrarenalIVCCort,
            setPostInfrarenalIVCCort,
            postSuprarenalIVCAld,
            setPostSuprarenalIVCAld,
            postSuprarenalIVCCort,
            setPostSuprarenalIVCCort,
            postLeftSamples,
            setPostLeftSamples,
            postRightSamples,
            setPostRightSamples,
          )}

        {/* Calculate Button */}
        <Button type="button" className="w-full" onClick={calculate}>
          Calculate
        </Button>

        {/* Results */}
        {results && (
          <div
            className="border-t pt-4 space-y-4"
            role="status"
            aria-live="polite"
            aria-atomic="false"
          >
            {results.error ? (
              <p className="text-red-600 font-medium" role="alert">
                {results.error}
              </p>
            ) : (
              <>
                {results.warning && <p role="alert">{results.warning}</p>}
                <div
                  className={
                    results.phases.length === 2
                      ? "grid grid-cols-1 md:grid-cols-2 gap-4"
                      : ""
                  }
                >
                  {results.phases.map((phase) => (
                    <section
                      key={phase.prefix}
                      aria-label={phase.prefix + "-ACTH report"}
                      className="min-w-0 space-y-3 rounded-md border p-4 text-sm break-words"
                    >
                      <h3 className="font-semibold text-lg">
                        {phase.prefix}-ACTH Results
                      </h3>
                      <p>{phase.summary}</p>
                      {phase.warnings.length > 0 && (
                        <div
                          className="rounded bg-amber-50 p-3 text-amber-950"
                          role="alert"
                        >
                          <h4 className="font-semibold">
                            Value Validation Warnings
                          </h4>
                          {phase.warnings.map((text) => (
                            <p key={text}>{text}</p>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1">
                        {phase.fields.map(([name, value, reason]) => (
                          <p key={name}>
                            <strong>{name}:</strong> {value}
                            {reason && " — " + reason}
                          </p>
                        ))}
                      </div>
                      <h4 className="font-semibold">
                        Interpretation by protocol
                      </h4>
                      <div className="space-y-2">
                        {phase.comments.map((text) => (
                          <p key={text}>{text}</p>
                        ))}
                      </div>
                      <details>
                        <summary className="cursor-pointer">
                          All submitted measurements
                        </summary>
                        {phase.rows.map(([name, time, a, c]) => (
                          <p key={name}>
                            {name} ({time}) · Aldosterone {a} {aldoUnits},
                            cortisol {c} {cortUnits}
                          </p>
                        ))}
                      </details>
                    </section>
                  ))}
                </div>
                <div className="space-y-2 text-sm">
                  <p>{units}</p>
                  <p>{ratios}</p>
                  <p>
                    Criteria use values before display rounding. Verify local
                    assay limits. Zero or below-limit values require separate
                    handling.
                  </p>
                </div>
                {/* Download CSV Button */}
                <Button
                  type="button"
                  className="w-full"
                  variant="secondary"
                  onClick={downloadCSV}
                >
                  Download Results as CSV
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    );
  },
  refs: [
    {
      t: "Apparent bilateral aldosterone suppression during AVS. Definition and limits of subtyping (PMID 39715354).",
      u: "https://pubmed.ncbi.nlm.nih.gov/39715354/",
    },
    {
      t: "Yang et al. Australian and New Zealand AVS working group recommendations (online 2024), §§3.1, 3.9 and 4.1–4.2.",
      u: "https://endocrinesociety.org.au/downloads/20241106%20Clinical%20Endocrinology%20-%202024%20-%20Yang%20-%20Adrenal%20Vein%20Sampling%20for%20Primary%20Aldosteronism.pdf#page=7",
    },
    {
      t: "Endocrine Society. Primary Aldosteronism guideline (2025), Table 9 and implementation text.",
      u: "https://www.sochob.cl/web1/wp-content/uploads/2025/08/Primary-Aldosteronism-An-Endocrine-Society-Clinical-Practice-Guideline-1.pdf#page=15",
    },
    {
      t: "Naruse et al. Adrenal venous sampling review (2021), Table 1.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8566130/",
    },
    {
      t: "Chow et al. Unilateral-cannulating AVS study (2024), methods. Research cutoffs are not applied here.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11619738/",
    },
    {
      t: "Variability of aldosterone measurements during AVS for primary aldosteronism. Triplicate sampling study.",
      u: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7891268/",
    },
  ],
};
