import assert from "node:assert/strict";
import test from "node:test";
import {
  compareCortisol,
  cortisolRatio,
  epinephrineDelta,
  ratioText,
} from "../src/components/calculators/avsCortisolMath.js";

// Johnson et al., JVIR 2021;32(5):S84, abstract 191, Materials and Methods.
// Bilateral adrenal masses with ACTH-independent cortisol excess. Cortisol
// and epinephrine were obtained from each AV and the IVC. The selection rule reads
// “plasma epinephrine concentration in AV-IVC was > 100 pg/mL”
// https://www.jvir.org/article/S1051044321005820/pdf#page=1
// https://doi.org/10.1016/j.jvir.2021.03.197
//
// Young et al. supply the sampling day in Patients and Methods.
// “Adrenal venous sampling was performed on the second day of dexamethasone administration.”
// https://onlinelibrary.wiley.com/doi/10.1007/s00268-007-9332-8
test("epinephrine selection and displayed delta agree across the strict threshold", () => {
  for (const [vein, text, included] of [
    ["1024.12", "99.99", false],
    ["1024.1299", "99.9999", false],
    ["1024.13", "100.00", false],
    ["1024.1301", "100.0001", true],
    ["1024.14", "100.01", true],
    ["924.13", "0.00", false],
    ["900", "-24.13", false],
  ]) {
    assert.deepEqual(epinephrineDelta(vein, "924.13"), { text, included });
  }
});
test("different decimal scales and exponents are aligned before subtraction", () => {
  assert.deepEqual(epinephrineDelta("1.001e3", "900.99"), {
    text: "100.01",
    included: true,
  });
  assert.deepEqual(epinephrineDelta(".0001", "0.0000"), {
    text: "0.0001",
    included: false,
  });
  assert.deepEqual(epinephrineDelta("2e2", "1e2"), {
    text: "100.00",
    included: false,
  });
  assert.equal(epinephrineDelta("invalid", "10"), null);
});

// Johnson et al., abstract 191 above, specifies the following AV/IVC cortisol ratios
// “> 6.5 on one side and ≤3.3 on the contralateral side with CLR ≥ 2.3”
// Test one boundary at a time, keeping the other two satisfied. The 2023
// post hoc thresholds are a different analysis and are not substituted here.
test("nearby decimals retain their side of each interpretation threshold", () => {
  const assess = (left, right) =>
    compareCortisol(cortisolRatio([left], "10"), cortisolRatio([right], "10"));
  for (const [left, right, expected] of [
    ["65", "20", false],
    ["65.00000000000001", "20", true],
    ["90", "33", true],
    ["90", "33.00000000000001", false],
    ["68.99999999999999", "30", false],
    ["69", "30", true],
    ["6.9e1", "3e1", true],
    ["30", "69.00000000000001", true],
  ]) {
    const result = assess(left, right);
    assert.equal(result.met, expected, left + "/" + right);
  }
  assert.equal(assess("20", "20").side, "No higher side");
  assert.equal(assess("20", "20.000000000000001").side, "RIGHT");
  assert.equal(ratioText(assess("68.99999999999999", "30").clr), "<2.300");
  assert.equal(ratioText(assess("69", "30").clr), "2.300");
  assert.equal(ratioText(cortisolRatio(["40", "90"], "10")), "6.500");
  assert.equal(ratioText(cortisolRatio(["65.00000000000001"], "10")), ">6.500");
  assert.equal(ratioText(cortisolRatio(["0.00001"], "10")), "<0.001");
});

test("an unsupported ratio cannot yield a clinical decision", () => {
  assert.equal(cortisolRatio(["1e308"], "1e-300"), null);
  assert.equal(cortisolRatio(["1e-300"], "1e308"), null);
  assert.equal(
    compareCortisol(cortisolRatio(["1e200"], "1"), cortisolRatio(["1e-200"], "1")),
    null,
  );
});
