import { calculateAldosteroneIndices } from "./avsAldosteroneIndices.js";

function display(value, measurement = false) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "Invalid";
  // A rounded value must never appear to meet a cutoff that the unrounded
  // result did not, or turn a positive concentration into a displayed zero.
  const fixed = number.toFixed(2);
  return Number(fixed) !== number &&
    (measurement || [0, 1, 2, 3, 4, 5].includes(Number(fixed)))
    ? String(number)
    : fixed;
}

function read(sample, aldoUnits, cortUnits) {
  const convert = (raw, factor) => {
    if (raw == null || raw === "") return null;
    const value = Number(raw) / factor;
    return value === 0 && Number(raw) > 0 ? { rangeError: true } : value;
  };
  return {
    aldosterone: convert(sample.aldosterone, aldoUnits === "pg/mL" ? 10 : 1),
    cortisol: convert(sample.cortisol, cortUnits === "nmol/L" ? 27.59 : 1),
  };
}

function criteria(indices, stimulated, suppression) {
  const { leftSI, rightSI, li, cr, numericHigherSide } = indices;
  const comments = [];
  const status = (value, cutoff, strict = false) =>
    value == null
      ? "unavailable"
      : (strict ? value > cutoff : value >= cutoff)
        ? "met"
        : "not met";
  const siCutoff = stimulated ? 5 : 2;
  const left = leftSI.value,
    right = rightSI.value;
  const selective =
    left != null && right != null && left >= siCutoff && right >= siCutoff;
  const eligible = selective && suppression === "excluded" ? li.value : null;
  const laterality = numericHigherSide
    ? "Numerically higher A/C on the " + numericHigherSide.toLowerCase() + "."
    : li.value === null
      ? "Side comparison unavailable."
      : "Equal adrenal A/C. No unique higher side.";
  comments.push(laterality);
  // ANZ working group §§4.1–4.2 and Naruse 2021 Table 1. Results describe
  // thresholds only. There is deliberately no implied institutional protocol.
  comments.push(
    "ANZ 2024 and Naruse 2021 · SI ≥" +
      siCutoff +
      " — left " +
      status(left, siCutoff) +
      ", right " +
      status(right, siCutoff) +
      ".",
  );
  if (suppression === "present") {
    comments.push(
      "Bilateral suppression pattern present on the entered pair. Do not infer laterality from LI or CSI when both adrenal ratios are below the IVC ratio.",
    );
  } else if (suppression === "unassessable") {
    comments.push(
      "Bilateral suppression pattern unassessable. LI interpretation indeterminate pending a valid IVC A/C and both adrenal ratios.",
    );
  } else {
    comments.push("Bilateral suppression pattern excluded on the entered pair.");
  }
  if (eligible === null) {
    comments.push(
      "Lateralization assessment unavailable. Check bilateral selectivity and both adrenal A/C pairs before interpreting LI.",
    );
  }
  comments.push(
    "ANZ 2024 · LI ≥4 " + status(eligible, 4) + ". Review LI 2–4 in context.",
  );
  const naruse = stimulated ? 4 : 2;
  comments.push(
    "Naruse 2021 · LI >" +
      naruse +
      " " +
      status(eligible, naruse, true) +
      (stimulated ? "." : " (complementary only)."),
  );

  // Endocrine Society 2025 Table 9 and Implementation Strategies use
  // different LI operators. Do not silently decide which applies at 4.
  const endocrine = stimulated && left > 5 && right > 5 ? eligible : null;
  comments.push(
    stimulated
      ? "Endocrine Society 2025 · SI >5 — left " +
          status(left, 5, true) +
          ", right " +
          status(right, 5, true) +
          "."
      : "Endocrine Society 2025 · Unstimulated SI thresholds vary (>1.4 to 3). Confirm local selectivity before applying LI criteria.",
  );
  comments.push(
    "Endocrine Society 2025 · Table 9 LI ≥4 " +
      status(endocrine, 4) +
      (stimulated
        ? ". If continuous cosyntropin, text LI >4 "
        : ". Text LI >4 ") +
      status(endocrine, 4, true) +
      ". Values 3–4 require clinical context.",
  );
  if (li.value === 4 || (stimulated && (left === 5 || right === 5))) {
    comments.push(
      "At this boundary the published criteria differ. Reconcile with the sampling protocol.",
    );
  }
  // Only name side-specific indices on a pair that passes all displayed
  // stimulated selectivity criteria. Raw ratios remain available separately.
  const named = endocrine !== null && numericHigherSide !== null;
  const csi = named ? cr.value : null;
  comments.push(
    "Endocrine Society 2025 · CSI <1 " +
      (csi === null ? "unavailable" : csi < 1 ? "met" : "not met") +
      ". Suppression is an adjunct with uncertain clinical utility.",
  );
  comments.push(
    "Ratios are arithmetic only. Review sampling quality, timing, cortisol cosecretion and discordant pre/post results with the AVS team. No single threshold selects treatment.",
  );
  return { comments, named };
}

// Yang et al. §3.1. Clock times have no draw dates, so never infer the
// elapsed interval or apply a universal cutoff to the numerical indices.
function timingAdvice(left, right) {
  if (left && left === right) return null;
  const issue =
    left && right
      ? `Selected draw times differ (left ${left}, right ${right}).`
      : "One or both selected draw times are missing.";
  return (
    issue +
    " Confirm the actual interval and ACTH phase before interpreting lateralization. " +
    "ANZ guidance favors simultaneous sampling. For sequential sampling it suggests cannulating the right side first and collecting the samples less than 5 minutes apart."
  );
}

const present = (row) => row.aldosterone !== "" || row.cortisol !== "";

// One phase, one peripheral site, one deliberate comparison. Preserve all
// individual draws. No automatic pooling of different times or unequal sets.
export function buildPhase({
  prefix,
  infra,
  supra,
  left,
  right,
  selection,
  aldoUnits,
  cortUnits,
}) {
  const sites = { infra, supra };
  const available = Object.keys(sites).filter((site) => present(sites[site]));
  const site = available.length === 1 ? available[0] : selection.site;
  const label = { infra: "Infrarenal IVC", supra: "Suprarenal IVC" };
  const rows = [];
  const warnings = [];
  const fields = [];
  const missing = {};
  const reasonFor = (message) => {
    for (const [prefix, why] of Object.entries(missing)) {
      if (message?.startsWith(prefix)) return why;
    }
    return message || "";
  };
  const add = (key, metric) =>
    fields.push([
      key,
      metric.value === null ? "Unavailable" : display(metric.value),
      / AV \d/.test(key) && !metric.reason?.startsWith("Peripheral")
        ? metric.reason || ""
        : reasonFor(metric.reason),
    ]);
  const register = (name, row, ivc = false) => {
    const sample = read(row, aldoUnits, cortUnits);
    const rowValues = [
      name,
      row.time || "—",
      display(row.aldosterone, true),
      display(row.cortisol, true),
    ];
    for (const [key, limit] of [
      ["aldosterone", ivc ? 500 : 10000],
      ["cortisol", ivc ? 100 : 500],
    ]) {
      const value = sample[key];
      if (value > limit || (ivc && value > 0 && value < 1)) {
        const title = key === "aldosterone" ? "Aldosterone" : "Cortisol";
        warnings.push(
          name +
            " " +
            title +
            " is extremely " +
            (value > limit ? "high" : "low") +
            " for the input check. Verify entry and units.",
        );
      }
    }
    rows.push(rowValues);
    return sample;
  };
  const converted = {};
  for (const name of available)
    converted[name] = register(label[name], sites[name], true);
  const peripheral = converted[site];
  const reference = peripheral
    ? label[site]
    : available.length
      ? "Select one IVC site for both hormones."
      : "No IVC measurements.";
  if (!peripheral) missing.Peripheral = reference;
  const summary = [reference];
  function adrenal(samples, side) {
    const selected = samples.length === 1 ? 0 : selection[side.toLowerCase()];
    const draws = samples.map((row, index) => {
      const name = side + " AV " + (index + 1);
      const sample = register(name, row);
      if (samples.length > 1) {
        const key = side.toLowerCase();
        const individual = calculateAldosteroneIndices({
          peripheral,
          [key]: sample,
        });
        add(name + " SI", individual[key + "SI"]);
        add(name + " A/C", individual[key + "AC"]);
        if (!present(row))
          warnings.push(name + (row.time ? " has only a time." : " is empty."));
        else if (row.aldosterone === "" || row.cortisol === "")
          warnings.push(name + " is incomplete.");
      }
      return sample;
    });
    if (selected === undefined || !draws[selected]) {
      missing[side + " adrenal"] =
        "Choose one " + side.toLowerCase() + " sample before comparison.";
      warnings.push(
        "Select a " +
          side.toLowerCase() +
          " draw to compare. Repeated samples are not averaged.",
      );
      return undefined;
    }
    summary.push(
      side +
        " AV " +
        (selected + 1) +
        " (" +
        (samples[selected].time || "time unspecified") +
        ")",
    );
    return { ...draws[selected], time: samples[selected].time };
  }
  const leftDraw = adrenal(left, "Left");
  const rightDraw = adrenal(right, "Right");
  const indices = calculateAldosteroneIndices({
    peripheral,
    left: leftDraw,
    right: rightDraw,
  });
  const { leftSI, rightSI, leftAC, rightAC, peripheralAC, li, cr, avIvc } =
    indices;
  if (li.value !== null) {
    const advice = timingAdvice(leftDraw.time, rightDraw.time);
    if (advice) warnings.push(advice);
    if (peripheralAC.value === null) {
      warnings.push(
        "Cannot assess bilateral aldosterone suppression without a valid IVC A/C ratio. Review the IVC sample before interpreting the LI.",
      );
    }
  }
  // Compare the higher measured A/C to the same IVC reference (Yang §3.9,
  // PMID 39715354). An absent comparison cannot exclude the pattern.
  const suppression = avIvc.value === null
    ? "unassessable"
    : avIvc.value < 1
      ? "present"
      : "excluded";
  if (suppression === "present") {
    warnings.push(
      "Both adrenal A/C ratios are below IVC. Possible apparent bilateral aldosterone suppression makes lateralization unreliable. Review sample selectivity and venous anatomy with the AVS team and consider repeat sampling.",
    );
  }
  const { comments, named } = criteria(indices, prefix === "Post", suppression);
  for (const [key, metric] of [
    ["Left SI", leftSI],
    ["Right SI", rightSI],
    ["Left A/C", leftAC],
    ["Right A/C", rightAC],
    ["IVC A/C", peripheralAC],
    ["LI", li],
    ["CR", cr],
    ["AV/IVC", avIvc],
  ])
    add(key, metric);

  const incomplete = fields.some(([, , reason]) => reason);
  const sideSpecific = (metric) => {
    if (metric.reason || named) return metric;
    if (!indices.numericHigherSide)
      return { value: null, reason: "No unique higher side established." };
    return {
      value: null,
      reason: suppression === "present"
        ? "Review possible bilateral suppression."
        : "Confirm bilateral selectivity. Named indices require post-ACTH SI >5 on both sides here.",
    };
  };
  add("CSI", sideSpecific(cr));
  add("RASI", sideSpecific(avIvc));
  return {
    prefix,
    rows,
    summary: summary.join(" · "),
    fields,
    warnings,
    comments,
    empty:
      !available.length &&
      ![...left, ...right].some((row) => present(row) || row.time),
    incomplete,
  };
}
