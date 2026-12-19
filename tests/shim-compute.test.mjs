import test from "node:test";
import assert from "node:assert/strict";
import { SHIMCalculator } from "../src/components/calculators/SHIMCalculator.jsx";
const { compute } = SHIMCalculator;

test("all 6480 possible answer patterns distinguish valid screens, non-applicability and conflict", () => {
  const counts = { screened: 0, unavailable: 0, conflicts: 0 };
  for (let confidence = 1; confidence <= 5; confidence++) {
    for (let n = 0; n < 6 ** 4; n++) {
      const [q2, q3, q4, q5] = n
        .toString(6)
        .padStart(4, "0")
        .split("")
        .map(Number);
      const result = compute({ q1: confidence, q2, q3, q4, q5 });
      if (q2 * q3 * q4 * q5) {
        counts.screened++;
        const score = confidence + q2 + q3 + q4 + q5;
        const band =
          score < 8
            ? "Severe ED"
            : score < 12
              ? "Moderate ED"
              : score < 17
                ? "Mild-to-Moderate ED"
                : score < 22
                  ? "Mild ED"
                  : "No ED";
        assert.equal(result["Total SHIM Score"], score + " / 25");
        assert.equal(result["ED Severity"], band);
        continue;
      }
      assert.equal(result["Total SHIM Score"], undefined);
      assert.equal(result["ED Severity"], undefined);
      if (q3 + q4 + q5 === 0) {
        counts.unavailable++;
        assert.equal(result._severity, "info");
        assert.ok(result["Scoring status"]);
      } else {
        counts.conflicts++;
        assert.deepEqual(Object.keys(result), ["Error"]);
      }
    }
  }
  assert.deepEqual(counts, {
    screened: 3125,
    unavailable: 30,
    conflicts: 3325,
  });
});

test("reject missing, fractional, malformed and out-of-range responses", () => {
  const valid = { q1: 5, q2: 5, q3: 5, q4: 5, q5: 5 };
  for (const field of Object.keys(valid)) {
    for (const value of [
      null,
      undefined,
      NaN,
      "",
      true,
      [],
      {},
      "  ",
      "5x",
      "1.0",
      2.5,
      6,
      -1,
      Infinity,
    ]) {
      assert.deepEqual(
        Object.keys(compute({ ...valid, [field]: value })),
        ["Error"],
        field + " " + String(value),
      );
    }
  }
  assert.deepEqual(Object.keys(compute({ ...valid, q1: "0" })), ["Error"]);
});
