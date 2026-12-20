import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  compareCortisol,
  cortisolRatio,
  epinephrineDelta,
  ratioText,
} from "./avsCortisolMath";

// Johnson et al., JVIR 2021 abstract 191 supplies the operators and IVC
// reference. The day-two timing comes from Young et al., 2008 Methods.
const thresholds =
  "Historical cutoff · AV minus IVC epinephrine >100 pg/mL per draw. Numerical comparison only. This does not establish cannulation. Use one qualifying draw per side for interpretation. Multiple qualifying draws yield descriptive means only.";
const limits =
  "The historical pattern comparison requires ACTH-independent cortisol excess with bilateral adrenal masses, paired AV and IVC samples, and AVS on day 2 of dexamethasone administration (Young et al.). PV here denotes the selected IVC. Confirm timing and sampling quality with the endocrine team. Published cutoffs vary. These ratios cannot determine pathology or treatment.";

const cutoffLabel = (ratio) =>
  ratio === null ? "No draw above historical cutoff" : "Above historical cutoff";

function finitePositive(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

function blankSample(id) {
  return { id, time: "", cortisol: "", epinephrine: "" };
}

function arm(side, samples, ivc) {
  const draws = [];
  for (const [i, row] of samples.entries()) {
    if (!row.time && row.cortisol === "" && row.epinephrine === "") continue;
    if (!finitePositive(row.cortisol) || !finitePositive(row.epinephrine)) {
      return {
        error:
          side +
          " sample " +
          (i + 1) +
          " requires both positive measured concentrations. Resolve below-limit results separately.",
      };
    }
    const delta = epinephrineDelta(row.epinephrine, ivc.epinephrine);
    if (!delta) return { error: "Check the epinephrine concentrations and units." };
    draws.push([
      side + " " + (i + 1),
      row.time || "—",
      row.cortisol,
      row.epinephrine,
      delta.text,
      delta.included ? "Included" : "Excluded",
    ]);
  }
  if (!draws.length)
    return {
      error:
        "Insufficient data. Enter a paired sample on the " +
        side.toLowerCase() +
        ".",
    };
  const selected = draws.filter((row) => row[5] === "Included");
  // Hormones are each entered in one common unit throughout. The cortisol
  // conversion cancels in AV/IVC ratios, and ng/L = pg/mL for epinephrine.
  if (!selected.length) return { side, draws, ratio: null };
  const ratio = cortisolRatio(
    selected.map((row) => row[2]),
    ivc.cortisol,
  );
  if (!ratio)
    return {
      error:
        side +
        " AV/PV ratio outside the supported range. Review concentrations and units.",
    };
  return { side, draws, ratio, repeated: selected.length > 1 };
}

function assessCortisol(ivc, left, right, confirmed) {
  if (
    !ivc ||
    !finitePositive(ivc.cortisol) ||
    !finitePositive(ivc.epinephrine)
  ) {
    return {
      error:
        "Insufficient data. Choose a single IVC site with positive measured cortisol and epinephrine. Resolve zero or below-limit results separately.",
    };
  }
  const arms = [arm("Left", left, ivc), arm("Right", right, ivc)];
  const issue = arms.find((item) => item.error);
  if (issue) return issue;
  const [l, r] = arms.map((item) => item.ratio);
  if (l === null || r === null) {
    const belowCutoff = l === null ? "Left" : "Right";
    return {
      ivc,
      arms,
      clr: null,
      side: "Unavailable",
      interpretation:
        (l === null && r === null ? "Neither side has a draw" : belowCutoff + " has no draw") +
        " above the historical epinephrine cutoff. No bilateral comparison. Assess sampling quality.",
    };
  }
  if (arms.some((item) => item.repeated)) {
    return {
      ivc,
      arms,
      clr: null,
      side: "Unavailable",
      interpretation:
        "Descriptive means only. Multiple qualifying draws may differ by timing or dilution. Review individual values and enter a matched pair for the protocol comparison.",
    };
  }
  const comparison = compareCortisol(l, r);
  if (!comparison)
    return {
      error:
        "Cortisol lateralization ratio outside the supported range. Review measurements.",
    };
  const { clr, side, met } = comparison;
  if (!confirmed) {
    return {
      ivc,
      arms,
      clr,
      side,
      interpretation:
        "Descriptive ratios only. The historical comparison requires bilateral adrenal masses, ACTH-independent cortisol excess and protocol-matched samples. Reconcile the clinical context before interpretation.",
    };
  }
  const criteria = "Higher AV/PV >6.5, opposite AV/PV ≤3.3 and CLR ≥2.3.";
  const interpretation = met
    ? "Criteria met for a " +
      side +
      "-predominant cortisol pattern in this protocol. " +
      criteria
    : "Unilateral criteria not met. " +
      criteria +
      " This does not establish bilateral hypersecretion.";
  return { ivc, arms, clr, side, interpretation };
}

export const AVSCortisol = {
  category: "Interventional",
  id: "avs-cortisol",
  name: "Adrenal Vein Sampling – Cortisol",
  desc: "Paired adrenal vein sampling measurements and historical cortisol criteria for bilateral adrenal masses.",
  keywords: [
    "AVS",
    "cortisol",
    "Cushing",
    "hypercortisolism",
    "ACTH-independent",
  ],
  tags: ["Interventional", "Endocrinology", "Adrenal"],
  metaDesc:
    "Compare AV and IVC epinephrine, review cortisol ratios and export paired samples. Historical criteria for ACTH-independent cortisol excess with bilateral adrenal masses.",
  info: {
    text: thresholds + " " + limits,
  },
  isCustomComponent: true,
  Component: function AVSCortisolCalculator() {
    // Patient metadata
    const [patientInitials, setPatientInitials] = useState("");
    const [procedureDate, setProcedureDate] = useState("");
    const [sideOfNodule, setSideOfNodule] = useState("");

    // IVC measurements
    const [infrarenalIVCCort, setInfrarenalIVCCort] = useState("");
    const [infrarenalIVCEpi, setInfrarenalIVCEpi] = useState("");
    const [suprarenalIVCCort, setSuprarenalIVCCort] = useState("");
    const [suprarenalIVCEpi, setSuprarenalIVCEpi] = useState("");

    const leftSampleSequence = React.useRef(2);
    const rightSampleSequence = React.useRef(2);

    // Left adrenal vein samples (support up to 2)
    const [leftSamples, setLeftSamples] = useState([
      blankSample("left-1"),
    ]);

    // Right adrenal vein samples (support up to 4)
    const [rightSamples, setRightSamples] = useState([
      blankSample("right-1"),
    ]);

    const calculator = React.useRef(null);
    const [results, setResults] = useState(null);
    const [reviewed, setReviewed] = useState(false);
    const confirmed = sideOfNodule === "Bilateral" && reviewed;
    const clearReport = () => {
      setReviewed(false);
      setResults(null);
    };

    // Unit selections
    const [cortUnits, setCortUnits] = useState("µg/dL"); // "µg/dL" or "nmol/L"
    const [epiUnits, setEpiUnits] = useState("pg/mL"); // "pg/mL" or "ng/L" (same numerically)

    const hasCortisolReadings = () =>
      [infrarenalIVCCort, suprarenalIVCCort].some((value) => value !== "") ||
      leftSamples.some((sample) => sample.cortisol !== "") ||
      rightSamples.some((sample) => sample.cortisol !== "") ||
      Array.from(
        calculator.current.querySelectorAll('[data-analyte="cortisol"]'),
      ).some((field) => field.validity.badInput);

    const handleCortUnitsChange = (event) => {
      const nextUnits = event.target.value;
      if (nextUnits === cortUnits) return;
      if (!hasCortisolReadings()) {
        setCortUnits(nextUnits);
        clearReport();
        return;
      }

      const confirmed = window.confirm(
        `Changing cortisol units to ${nextUnits} will clear every cortisol reading, including the IVC and all visible or additional sample rows. Epinephrine values, sample times and patient information will be kept. Clear cortisol readings and continue?`,
      );
      if (!confirmed) return;

      setInfrarenalIVCCort("");
      setSuprarenalIVCCort("");
      setLeftSamples((samples) =>
        samples.map((sample) => ({ ...sample, cortisol: "" })),
      );
      setRightSamples((samples) =>
        samples.map((sample) => ({ ...sample, cortisol: "" })),
      );
      setCortUnits(nextUnits);
      clearReport();
    };

    const addLeftSample = () => {
      if (leftSamples.length < 2) {
        clearReport();
        setLeftSamples([
          ...leftSamples,
          blankSample(`left-${leftSampleSequence.current++}`),
        ]);
      }
    };

    const addRightSample = () => {
      if (rightSamples.length < 4) {
        clearReport();
        setRightSamples([
          ...rightSamples,
          blankSample(`right-${rightSampleSequence.current++}`),
        ]);
      }
    };

    const removeLeftSample = (index) => {
      if (leftSamples.length > 1) {
        clearReport();
        setLeftSamples(leftSamples.filter((_, i) => i !== index));
      }
    };

    const removeRightSample = (index) => {
      if (rightSamples.length > 1) {
        clearReport();
        setRightSamples(rightSamples.filter((_, i) => i !== index));
      }
    };

    const updateLeftSample = (index, field, value) => {
      const updated = [...leftSamples];
      updated[index][field] = value;
      setLeftSamples(updated);
    };

    const updateRightSample = (index, field, value) => {
      const updated = [...rightSamples];
      updated[index][field] = value;
      setRightSamples(updated);
    };

    const [reference, setReference] = useState("");
    const sites = [
      {
        name: "Infrarenal IVC",
        cortisol: infrarenalIVCCort,
        epinephrine: infrarenalIVCEpi,
      },
      {
        name: "Suprarenal IVC",
        cortisol: suprarenalIVCCort,
        epinephrine: suprarenalIVCEpi,
      },
    ].filter((site) => site.cortisol !== "" || site.epinephrine !== "");
    const fieldLabel = (input) =>
      input.getAttribute("aria-label") || input.labels?.[0]?.textContent;

    // Native date and time segments can change or clear without an input event.
    const invalidateIncomplete = ({ target }) => {
      if (target.validity?.badInput) {
        if (reviewed || results?.arms) clearReport();
      } else if (
        results?.invalidField &&
        results.invalidField === fieldLabel(target)
      ) {
        setResults(null);
      }
    };

    const calculate = () => {
      for (const input of calculator.current.querySelectorAll("input")) {
        if (input.validity.badInput) {
          const label = fieldLabel(input);
          setReviewed(false);
          setResults({
            invalidField: label,
            error: `Check ${label}. Enter a complete ${input.type} or clear the field before calculating.`,
          });
          input.focus();
          return;
        }
      }
      const ivc =
        sites.length === 1
          ? sites[0]
          : sites.find((site) => site.name === reference);
      setResults(assessCortisol(ivc, leftSamples, rightSamples, confirmed));
    };
    const downloadCSV = () => {
      const { ivc, arms, clr, side, interpretation } = results;
      const lines = [
        ["Adrenal vein sampling – Cortisol"],
        ["Patient initials", patientInitials],
        ["Procedure date", procedureDate],
        ["Side of nodule", sideOfNodule || "Unspecified"],
        ["Bilateral protocol and pairing confirmed", confirmed ? "Yes" : "No"],
        ["IVC reference", ivc.name],
        [
          "Site",
          "Time",
          "Cortisol (" + cortUnits + ")",
          "Epinephrine (" + epiUnits + ")",
          "Epinephrine delta (pg/mL)",
          "In mean",
        ],
        ...sites.map((site) => [
          site.name,
          "—",
          site.cortisol,
          site.epinephrine,
          "—",
          site.name === ivc.name ? "Reference" : "Unused",
        ]),
        ...arms.flatMap((item) => item.draws),
        ...arms.map(({ side, ratio }) => [
          side + " epinephrine comparison",
          cutoffLabel(ratio),
        ]),
        ...arms.map((item) => [
          item.side + " AV/PV Ratio:",
          ratioText(item.ratio),
        ]),
        ["Side-to-side Cortisol Lateralization Ratio (CLR):", ratioText(clr)],
        ["Numerically higher side", side],
        [thresholds],
        [interpretation],
        [limits],
      ];
      const escape = (value) => {
        const raw = String(value);
        const text =
          /^\s*[=@+-]/.test(raw) && !Number.isFinite(Number(raw))
            ? "'" + raw
            : raw;
        return /[",\r\n]/.test(text)
          ? '"' + text.replaceAll('"', '""') + '"'
          : text;
      };
      const csv = lines.map((row) => row.map(escape).join(",")).join("\r\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      link.download = "AVS_Cortisol.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };

    return (
      <div
        ref={calculator}
        className="space-y-6"
        onKeyUp={invalidateIncomplete}
        onBlur={invalidateIncomplete}
        onInput={(event) => {
          // Handle blank and incomplete values after React reads the edit.
          // Clearing state during capture can restore the previous number.
          if (event.target.value === "") clearReport();
        }}
        onChangeCapture={(event) => {
          if (event.target.id === "avs-cortisol-protocol") setResults(null);
          else if (event.target.id === "avs-cortisol-cortisol-units") return;
          else clearReport();
        }}
      >
        {/* Patient Metadata */}
        <div className="bg-blue-50 border border-blue-200 rounded-md p-4">
          <h3 className="font-semibold mb-3">Patient Information</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label htmlFor="avs-cortisol-patient-initials">
                Patient Initials
              </Label>
              <Input
                id="avs-cortisol-patient-initials"
                value={patientInitials}
                onChange={(e) => setPatientInitials(e.target.value)}
                placeholder="e.g., JD"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-cortisol-procedure-date">
                Date of Procedure
              </Label>
              <Input
                id="avs-cortisol-procedure-date"
                type="date"
                value={procedureDate}
                onChange={(e) => setProcedureDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-cortisol-side-of-nodule">
                Side of Nodule
              </Label>
              <select
                id="avs-cortisol-side-of-nodule"
                className="w-full border rounded p-2"
                value={sideOfNodule}
                onChange={(e) => setSideOfNodule(e.target.value)}
              >
                <option value="">Select...</option>
                <option value="Left">Left</option>
                <option value="Right">Right</option>
                <option value="Bilateral">Bilateral</option>
              </select>
            </div>
          </div>
        </div>

        {/* Unit Selection */}
        <div className="bg-gray-50 border border-gray-200 rounded-md p-4">
          <h3 className="font-semibold mb-3">Laboratory Units</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="avs-cortisol-cortisol-units">
                Cortisol Units
              </Label>
              <select
                id="avs-cortisol-cortisol-units"
                className="w-full border rounded p-2"
                value={cortUnits}
                onChange={handleCortUnitsChange}
              >
                <option value="µg/dL">µg/dL (micrograms per deciliter)</option>
                <option value="nmol/L">nmol/L (nanomoles per liter)</option>
              </select>
              <p className="text-xs text-gray-600">1 µg/dL = 27.59 nmol/L</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="avs-cortisol-epinephrine-units">
                Epinephrine Units
              </Label>
              <select
                id="avs-cortisol-epinephrine-units"
                className="w-full border rounded p-2"
                value={epiUnits}
                onChange={(e) => setEpiUnits(e.target.value)}
                disabled
              >
                <option value="pg/mL">pg/mL (picograms per milliliter)</option>
              </select>
              <p className="text-xs text-gray-600">
                Standard unit (no conversion needed)
              </p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-2 italic">
            Use one set of units for all draws. Epinephrine in ng/L equals
            pg/mL. Cortisol ratios are unitless.
          </p>
        </div>

        {/* IVC Measurements */}
        <div>
          <h3 className="font-semibold mb-3">Peripheral (IVC) Measurements</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>
                Infrarenal IVC Cortisol{" "}
                <span className="text-gray-500 text-sm">({cortUnits})</span>
              </Label>
              <Input
                key={`infrarenal-cortisol-${cortUnits}`}
                data-analyte="cortisol"
                type="number"
                aria-label="Infrarenal IVC cortisol"
                value={infrarenalIVCCort}
                onChange={(e) => {
                  setReference("");
                  setInfrarenalIVCCort(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Infrarenal IVC Epinephrine{" "}
                <span className="text-gray-500 text-sm">({epiUnits})</span>
              </Label>
              <Input
                type="number"
                aria-label="Infrarenal IVC epinephrine"
                value={infrarenalIVCEpi}
                onChange={(e) => {
                  setReference("");
                  setInfrarenalIVCEpi(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Suprarenal IVC Cortisol{" "}
                <span className="text-gray-500 text-sm">({cortUnits})</span>
              </Label>
              <Input
                key={`suprarenal-cortisol-${cortUnits}`}
                data-analyte="cortisol"
                type="number"
                aria-label="Suprarenal IVC cortisol"
                value={suprarenalIVCCort}
                onChange={(e) => {
                  setReference("");
                  setSuprarenalIVCCort(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Suprarenal IVC Epinephrine{" "}
                <span className="text-gray-500 text-sm">({epiUnits})</span>
              </Label>
              <Input
                type="number"
                aria-label="Suprarenal IVC epinephrine"
                value={suprarenalIVCEpi}
                onChange={(e) => {
                  setReference("");
                  setSuprarenalIVCEpi(e.target.value);
                }}
              />
            </div>
          </div>
          {sites.length === 2 && (
            <label className="block mt-2 text-sm">
              IVC reference site
              <select
                className="mt-1 w-full rounded border p-2"
                value={reference}
                aria-label="IVC reference site"
                onChange={(e) => setReference(e.target.value)}
              >
                <option value="">Choose one site for both hormones</option>
                {sites.map((site) => (
                  <option key={site.name} value={site.name}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-sm mt-2">
            {thresholds} Use a single matched IVC pair. Enter complete draws
            from one protocol and confirm timing. Leave unused rows entirely
            blank.
          </p>
        </div>

        {/* Left Adrenal Vein Samples */}
        <div>
          <h3 className="font-semibold mb-3">Left Adrenal Vein Samples</h3>
          {leftSamples.map((sample, index) => (
            <div
              key={sample.id}
              className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3 items-end"
            >
              <div className="space-y-1">
                <Label>Time Drawn</Label>
                <Input
                  type="time"
                  aria-label={`Left adrenal vein sample ${index + 1} time drawn`}
                  value={sample.time}
                  onChange={(e) =>
                    updateLeftSample(index, "time", e.target.value)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>
                  Cortisol{" "}
                  <span className="text-gray-500 text-sm">({cortUnits})</span>
                </Label>
                <Input
                  key={`${sample.id}-${cortUnits}`}
                  data-analyte="cortisol"
                  type="number"
                  aria-label={`Left adrenal vein sample ${index + 1} cortisol`}
                  value={sample.cortisol}
                  onChange={(e) =>
                    updateLeftSample(index, "cortisol", e.target.value)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>
                  Epinephrine{" "}
                  <span className="text-gray-500 text-sm">({epiUnits})</span>
                </Label>
                <Input
                  type="number"
                  aria-label={`Left adrenal vein sample ${index + 1} epinephrine`}
                  value={sample.epinephrine}
                  onChange={(e) =>
                    updateLeftSample(index, "epinephrine", e.target.value)
                  }
                />
              </div>
              <Button
                type="button"
                variant="destructive"
                onClick={() => removeLeftSample(index)}
                disabled={leftSamples.length === 1}
                aria-label={`Remove left adrenal vein sample ${index + 1}`}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={addLeftSample}
            disabled={leftSamples.length >= 2}
          >
            + Add Left Sample
          </Button>
        </div>

        {/* Right Adrenal Vein Samples */}
        <div>
          <h3 className="font-semibold mb-3">Right Adrenal Vein Samples</h3>
          {rightSamples.map((sample, index) => (
            <div
              key={sample.id}
              className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3 items-end"
            >
              <div className="space-y-1">
                <Label>Time Drawn</Label>
                <Input
                  type="time"
                  aria-label={`Right adrenal vein sample ${index + 1} time drawn`}
                  value={sample.time}
                  onChange={(e) =>
                    updateRightSample(index, "time", e.target.value)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>
                  Cortisol{" "}
                  <span className="text-gray-500 text-sm">({cortUnits})</span>
                </Label>
                <Input
                  key={`${sample.id}-${cortUnits}`}
                  data-analyte="cortisol"
                  type="number"
                  aria-label={`Right adrenal vein sample ${index + 1} cortisol`}
                  value={sample.cortisol}
                  onChange={(e) =>
                    updateRightSample(index, "cortisol", e.target.value)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>
                  Epinephrine{" "}
                  <span className="text-gray-500 text-sm">({epiUnits})</span>
                </Label>
                <Input
                  type="number"
                  aria-label={`Right adrenal vein sample ${index + 1} epinephrine`}
                  value={sample.epinephrine}
                  onChange={(e) =>
                    updateRightSample(index, "epinephrine", e.target.value)
                  }
                />
              </div>
              <Button
                type="button"
                variant="destructive"
                onClick={() => removeRightSample(index)}
                disabled={rightSamples.length === 1}
                aria-label={`Remove right adrenal vein sample ${index + 1}`}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={addRightSample}
            disabled={rightSamples.length >= 4}
          >
            + Add Right Sample
          </Button>
        </div>

        {sideOfNodule === "Bilateral" ? (
          <label
            className="flex items-start gap-2 text-sm"
            htmlFor="avs-cortisol-protocol"
          >
            <input
              id="avs-cortisol-protocol"
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            I confirm ACTH-independent cortisol excess, bilateral adrenal
            masses, AVS on day 2 of dexamethasone administration (Young et al.)
            and paired adrenal and IVC samples timed to this protocol.
          </label>
        ) : (
          <p className="text-sm">
            Ratios are descriptive. The historical comparison applies only to
            bilateral adrenal masses.
          </p>
        )}

        {/* Calculate Button */}
        <Button type="button" className="w-full" onClick={calculate}>
          Calculate
        </Button>

        {/* Results */}
        {results && (
          <div
            className="border-t pt-4 space-y-3"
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
                <div className="space-y-2 bg-gray-50 p-4 rounded-md">
                  <h3 className="font-semibold text-lg">Historical epinephrine comparison</h3>
                  <p>{thresholds}</p>
                  <p>
                    Side of nodule: {sideOfNodule || "Unspecified"}. Bilateral
                    protocol and pairing confirmed: {confirmed ? "Yes" : "No"}.
                  </p>
                  <p>
                    Reference — {results.ivc.name}. Cortisol{" "}
                    {results.ivc.cortisol} {cortUnits}, epinephrine{" "}
                    {results.ivc.epinephrine} {epiUnits}.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {results.arms.map(({ side, ratio, draws }) => (
                      <div key={side} className="break-words">
                        <p className="text-sm font-medium">{side} Adrenal</p>
                        <p className="font-semibold">
                          {cutoffLabel(ratio)}
                        </p>
                        {draws.map(([name, time, cort, epi, delta, status]) => (
                          <p key={name} className="text-sm">
                            {name} ({time}) · Cortisol {cort} {cortUnits},
                            epinephrine {epi} {epiUnits}, Δ {delta} pg/mL ·{" "}
                            {status}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-1 text-sm break-words">
                  {results.arms.map(({ side, ratio }) => (
                    <p key={side}>
                      <strong>{side} AV/PV Cortisol Ratio:</strong>{" "}
                      {ratioText(ratio)}
                    </p>
                  ))}
                  <p>
                    <strong>CLR (Side-to-side Ratio):</strong>{" "}
                    {ratioText(results.clr)}
                  </p>
                  <p>
                    <strong>Numerically higher side:</strong> {results.side}
                  </p>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-md p-4 space-y-2">
                  <h3 className="font-semibold mb-2">Interpretation</h3>
                  <p className="text-sm">{results.interpretation}</p>
                  <p className="text-sm">{limits}</p>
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
      t: "Johnson et al. JVIR 2021, abstract 191, p. S84. Historical epinephrine difference, AV/IVC and CLR criteria.",
      u: "https://www.jvir.org/article/S1051044321005820/pdf#page=1",
    },
    {
      t: "Johnson et al. 2023 – Adrenal venous sampling in patients with bilateral adrenal masses. Alternative post hoc cutoffs.",
      u: "https://doi.org/10.1111/cen.14833",
    },
    {
      t: "Acharya R et al. 2019 – AVS outcomes in bilateral adrenal masses and ACTH-independent Cushing's syndrome",
      u: "https://doi.org/10.1007/s00268-018-4788-2",
    },
    {
      t: "Young WF et al. 2008 – Bilateral adrenal masses and day 2 sampling during dexamethasone administration.",
      u: "https://doi.org/10.1007/s00268-007-9332-8",
    },
  ],
};
