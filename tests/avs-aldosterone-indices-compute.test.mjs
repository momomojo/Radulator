import test from "node:test";
import { buildPhase } from "../src/components/calculators/avsAldosteroneReport.js";
import assert from "node:assert/strict";
import { calculateAldosteroneIndices } from "../src/components/calculators/avsAldosteroneIndices.js";

// Independent one-pair standard-unit examples; discovered by test:compute.
const anchor = () => ({
  peripheral: { aldosterone: 10, cortisol: 10 },
  left: { aldosterone: 1000, cortisol: 100 },
  right: { aldosterone: 100, cortisol: 100 },
});
const unavailable = metric => {
  assert.equal(metric.value, null);
  assert.ok(metric.reason.length > 0);
};

test("single-pair indices retain independent anchor values", () => {
  const result = calculateAldosteroneIndices(anchor());
  for (const [key, expected] of Object.entries({ leftSI: 10, rightSI: 10, leftAC: 10, rightAC: 1, peripheralAC: 1, li: 10, cr: 1, avIvc: 10 })) {
    assert.deepEqual(result[key], { value: expected, reason: null });
  }
  assert.equal(result.numericHigherSide, "Left");
});

test("missing peripheral aldosterone preserves SI and LI but not peripheral-normalized indices", () => {
  const input = anchor();
  delete input.peripheral.aldosterone;
  const result = calculateAldosteroneIndices(input);
  assert.equal(result.leftSI.value, 10);
  assert.equal(result.rightSI.value, 10);
  assert.equal(result.li.value, 10);
  for (const key of ["peripheralAC", "cr", "avIvc"]) unavailable(result[key]);
});

test("missing peripheral cortisol preserves both adrenal ratios and LI", () => {
  const input = anchor();
  delete input.peripheral.cortisol;
  const result = calculateAldosteroneIndices(input);
  assert.equal(result.leftAC.value, 10);
  assert.equal(result.rightAC.value, 1);
  assert.equal(result.li.value, 10);
  for (const key of ["leftSI", "rightSI", "peripheralAC", "cr", "avIvc"]) unavailable(result[key]);
});

test("missing adrenal aldosterone preserves its SI and the opposite adrenal ratio", () => {
  const input = anchor();
  delete input.left.aldosterone;
  const result = calculateAldosteroneIndices(input);
  assert.equal(result.leftSI.value, 10);
  assert.equal(result.rightAC.value, 1);
  unavailable(result.leftAC);
  unavailable(result.li);
  assert.equal(result.numericHigherSide, null);
});

test("zero, negative, nonfinite and nonnumeric inputs cannot become indices", () => {
  for (const value of [0, -1, Infinity, -Infinity, NaN, "10", "", null]) {
    const input = anchor();
    input.peripheral.aldosterone = value;
    const result = calculateAldosteroneIndices(input);
    for (const key of ["peripheralAC", "cr", "avIvc"]) unavailable(result[key]);
    assert.equal(result.li.value, 10);
  }
});

test("finite division overflow and underflow are unavailable rather than infinite or zero indices", () => {
  for (const [aldosterone, cortisol] of [[Number.MAX_VALUE, Number.MIN_VALUE], [Number.MIN_VALUE, Number.MAX_VALUE]]) {
    const input = anchor();
    input.left = { aldosterone, cortisol };
    const result = calculateAldosteroneIndices(input);
    unavailable(result.leftAC);
    assert.match(result.leftAC.reason, /range/i);
    unavailable(result.li);
  }
});

test("equal adrenal ratios have LI one but no unique higher side", () => {
  const input = anchor();
  input.right.aldosterone = 1000;
  const result = calculateAldosteroneIndices(input);
  assert.equal(result.li.value, 1);
  assert.equal(result.numericHigherSide, null);
});

test("final ratio range checks apply even when constituent A/C values are valid", () => {
  const max = Number.MAX_VALUE;
  const min = Number.MIN_VALUE;
  const cases = [
    { key: "leftSI", peripheral: { aldosterone: min, cortisol: min }, left: { aldosterone: max, cortisol: max } },
    { key: "leftSI", peripheral: { aldosterone: max, cortisol: max }, left: { aldosterone: min, cortisol: min } },
    { key: "li", left: { aldosterone: max, cortisol: 1 }, right: { aldosterone: min, cortisol: 1 } },
    { key: "cr", peripheral: { aldosterone: max, cortisol: 1 }, right: { aldosterone: min, cortisol: 1 } },
    { key: "cr", peripheral: { aldosterone: min, cortisol: 1 }, left: { aldosterone: max, cortisol: 1 }, right: { aldosterone: max, cortisol: 1 } },
    { key: "avIvc", peripheral: { aldosterone: min, cortisol: 1 }, left: { aldosterone: max, cortisol: 1 } },
    { key: "avIvc", peripheral: { aldosterone: max, cortisol: 1 }, left: { aldosterone: min, cortisol: 1 }, right: { aldosterone: min, cortisol: 1 } },
  ];
  for (const { key, ...inputs } of cases) {
    const result = calculateAldosteroneIndices({ ...anchor(), ...inputs });
    for (const name of ["leftAC", "rightAC", "peripheralAC"]) {
      assert.equal(result[name].reason, null);
      assert.ok(Number.isFinite(result[name].value) && result[name].value > 0);
    }
    unavailable(result[key]);
    assert.match(result[key].reason, /range/i);
  }
});

test("changing right aldosterone changes LI and suppression but not selectivity", () => {
  const input = anchor();
  input.right.aldosterone = 200;
  const result = calculateAldosteroneIndices(input);
  assert.equal(result.li.value, 5);
  assert.equal(result.cr.value, 2);
  assert.equal(result.leftSI.value, 10);
  assert.equal(result.rightSI.value, 10);
});

test("unit conversion noise cannot invert a cutoff or manufacture a higher side", () => {
  const input = {
    peripheral: { aldosterone: 10, cortisol: 110 / 27.59 },
    left: { aldosterone: 80, cortisol: 550 / 27.59 },
    right: { aldosterone: 20, cortisol: 550 / 27.59 },
  };
  const exact = calculateAldosteroneIndices(input);
  assert.equal(exact.leftSI.value, 5);
  assert.equal(exact.li.value, 4);
  for (const delta of [-0.0001, 0.0001]) {
    const nearby = calculateAldosteroneIndices({
      ...input,
      left: { aldosterone: 80, cortisol: (550 + delta) / 27.59 },
    });
    assert.equal(Math.sign(nearby.leftSI.value - 5), Math.sign(delta));
    assert.equal(Math.sign(nearby.li.value - 4), -Math.sign(delta));
  }
  const tied = calculateAldosteroneIndices({
    ...input,
    left: { aldosterone: 80, cortisol: 550 / 27.59 },
    right: { aldosterone: 16, cortisol: 110 / 27.59 },
  });
  assert.equal(tied.li.value, 1);
  assert.equal(tied.numericHigherSide, null);
});

// ANZ §3.1 is a sampling recommendation. A clock time alone has no date.
test("timing advice follows only the selected draws and leaves indices unchanged", () => {
  const phase = (leftTime, rightTime, selected) => {
    const { peripheral, left, right } = anchor();
    return buildPhase({
      prefix: "Pre",
      infra: peripheral,
      supra: { aldosterone: "", cortisol: "" },
      left: [{ ...left, time: rightTime }, { ...left, time: leftTime }],
      right: [{ ...right, time: rightTime }],
      selection: { left: selected },
      aldoUnits: "ng/dL",
      cortUnits: "µg/dL",
    });
  };
  const same = phase("06:30", "18:45", 0);
  assert.deepEqual(same.warnings, []);
  for (const [left, right, reason] of [
    ["06:30", "18:45", /left 06:30.*right 18:45/],
    ["00:02", "23:59", /actual interval/],
    ["10:01", "10:00", /actual interval/],
    ["", "10:00", /missing/],
    ["10:00", "", /missing/],
    ["", "", /missing/],
  ]) {
    const result = phase(left, right, 1);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], reason);
    assert.match(result.warnings[0], /ANZ.*simultaneous.*right.*less than 5 minutes/);
    assert.deepEqual(result.fields, same.fields);
    assert.deepEqual(result.comments, same.comments);
  }
  const unselected = phase("06:30", "18:45", undefined);
  assert.doesNotMatch(unselected.warnings.join(" "), /selected draw times/i);
});

test("bilateral A/C below IVC can make a high LI misleading", () => {
  // Yang §3.9 and PMID 39715354. A/C is 2 in the IVC, 1 left, 0.2 right.
  const assess = (prefix, ivcAldosterone) => buildPhase({
    prefix,
    infra: { aldosterone: ivcAldosterone, cortisol: 10 },
    supra: { aldosterone: "", cortisol: "" },
    left: [{ aldosterone: 100, cortisol: 100, time: "09:00" }],
    right: [{ aldosterone: 20, cortisol: 100, time: "09:00" }],
    selection: {},
    aldoUnits: "ng/dL",
    cortUnits: "µg/dL",
  });
  for (const phase of ["Pre", "Post"]) {
    const result = assess(phase, 20);
    assert.equal(result.fields.find(([key]) => key === "LI")[1], "5.00");
    assert.match(result.warnings.join(" "), /apparent bilateral aldosterone suppression/i);
    assert.match(result.comments.join(" "), /Bilateral suppression pattern present/);
    assert.doesNotMatch(result.comments.join(" "), /LI [≥>]\d met|CSI <1 met/);
    // The higher A/C equals the reference. A strictly lower pair is required.
    const equal = assess(phase, 10);
    assert.doesNotMatch(equal.warnings.join(" "), /bilateral aldosterone suppression/i);
    assert.match(equal.comments.join(" "), /Bilateral suppression pattern excluded on the entered pair/);
    assert.match(equal.comments.join(" "), /LI ≥4 met/);
    for (const missing of ["", 0]) {
      const unknown = assess(phase, missing);
      assert.match(unknown.warnings.join(" "), /Cannot assess bilateral aldosterone suppression/i);
      assert.doesNotMatch(unknown.warnings.join(" "), /Both adrenal A\/C ratios are below IVC/i);
      assert.equal(unknown.fields.find(([key]) => key === "LI")[1], "5.00");
      for (const key of ["Left SI", "Right SI"]) {
        assert.equal(unknown.fields.find(([name]) => name === key)[1], "10.00");
      }
      const comments = unknown.comments.join(" ");
      assert.match(comments, /Bilateral suppression pattern unassessable/);
      assert.match(comments, /LI interpretation indeterminate pending a valid IVC A\/C/);
      assert.match(comments, /ANZ 2024 · LI ≥4 unavailable/);
      assert.match(comments, /Naruse 2021 · LI >[24] unavailable/);
      assert.match(comments, /Table 9 LI ≥4 unavailable/);
      assert.doesNotMatch(comments, /LI [≥>]\d (not )?met|CSI <1 (not )?met/);
    }
  }
});

// Yang §§3.8–4.2, Chow Table 1. A measured ratio is not proof of selectivity.
test("failed sampling keeps arithmetic and withholds side-specific indices", () => {
  for (const prefix of ["Pre", "Post"]) {
    for (const failed of ["left", "right"]) {
      for (const aldosterone of [1, 1000]) {
        const sample = { aldosterone: 100, cortisol: 100 };
        const phase = buildPhase({
          prefix,
          infra: { aldosterone: 10, cortisol: 10 },
          supra: { aldosterone: "", cortisol: "" },
          left: [sample], right: [sample],
          [failed]: [{ aldosterone, cortisol: 10 }],
          selection: {}, aldoUnits: "ng/dL", cortUnits: "µg/dL",
        });
        const fields = Object.fromEntries(phase.fields);
        assert.equal(fields.LI, aldosterone === 1000 ? "100.00" : "10.00");
        assert.equal(fields["AV/IVC"], aldosterone === 1000 ? "100.00" : "1.00");
        assert.equal(fields.CR, aldosterone === 1000 ? "1.00" : "0.10");
        assert.equal(fields.CSI, "Unavailable");
        assert.equal(fields.RASI, "Unavailable");
        assert.match(phase.comments.join(" "), /Lateralization assessment unavailable/);
        assert.doesNotMatch(phase.comments.join(" "), /LI [≥>]\d (not )?met|CSI <1 (not )?met/);
      }
    }
  }
});
