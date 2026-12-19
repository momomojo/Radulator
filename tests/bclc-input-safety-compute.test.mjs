import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BCLCStaging } from "../src/components/calculators/BCLCStaging.jsx";

// Reig et al., J Hepatol 2022, Fig 1 and stage definitions.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC8866082/
const exam = {
  tumor_number: "single", largest_tumor_size: "2", all_tumors_size: "na",
  vascular_invasion: "none", extrahepatic_spread: "none", ecog_ps: "0",
  bilirubin: "1", albumin: "4", inr: "1", ascites: "none",
  encephalopathy: "none", transplant_candidate: "unknown", liver_reserve: "preserved",
};

function expectHold(input, reason = /\S/) {
  const result = BCLCStaging.compute(input);
  assert.deepEqual(Object.keys(result), ["Error"]);
  assert.match(result.Error, reason);
}

test("blank or malformed inputs cannot produce a stage, treatment or prognosis", () => {
  for (const malformed of [undefined, null, {}, [], Object.create(exam)]) expectHold(malformed);
  for (const key of Object.keys(exam)) {
    for (const value of [" ", "invalid", [], true, null, Number.NaN]) {
      expectHold({ ...exam, [key]: value });
    }
    const incomplete = { ...exam };
    delete incomplete[key];
    if (key !== "all_tumors_size") expectHold(incomplete);
    else assert.equal(BCLCStaging.compute(incomplete)["BCLC Stage"], "0");
  }
});

test("measurements must be complete positive decimal values", () => {
  for (const key of ["largest_tumor_size", "bilirubin", "albumin", "inr"]) {
    for (const value of ["", "2cm", "1,2", "0x2", "1e999", Infinity, "0", 0, -1]) {
      expectHold({ ...exam, [key]: value });
    }
  }
});

test("tumor count, greatest diameter and multifocal answer must agree", () => {
  expectHold({ ...exam, all_tumors_size: "yes" });
  for (const tumor_number of ["2-3", ">3"]) {
    for (const [largest_tumor_size, all_tumors_size] of [
      [7, "yes"], [3, "no"], [3.01, "na"], [2.9, ""], [3, undefined],
    ]) {
      expectHold({ ...exam, tumor_number, largest_tumor_size, all_tumors_size });
    }
  }
});

test("complete exams preserve size boundaries and confirmed advanced findings", () => {
  const multifocal = { tumor_number: "2-3", largest_tumor_size: 3, all_tumors_size: "yes" };
  for (const [changes, expected] of [
    [{}, "0"], [{ largest_tumor_size: "2.01" }, "A"], [multifocal, "A"],
    [{ ...multifocal, largest_tumor_size: 3.01, all_tumors_size: "no" }, "B"],
    [{ ...multifocal, tumor_number: ">3" }, "B"],
    [{ vascular_invasion: "portal_main" }, "C"],
    [{ extrahepatic_spread: "distant", ecog_ps: "2" }, "C"],
    [{ ecog_ps: "3" }, "D"],
  ]) {
    const result = BCLCStaging.compute({ ...exam, ...changes });
    assert.equal(result["BCLC Stage"], expected);
    assert.equal(result["Child-Pugh Score"], "5 points (Class A)");
  }
});

test("an unresolved transplant decision is not evidence of ineligibility", () => {
  const severe = { ...exam, bilirubin: 4, albumin: 2, inr: 3, ascites: "moderate", liver_reserve: "severe" };
  for (const transplant_candidate of ["", "unknown", "yes"]) {
    expectHold({ ...severe, transplant_candidate }, /transplant/i);
  }
  const result = BCLCStaging.compute({ ...severe, transplant_candidate: "no" });
  assert.equal(result["BCLC Stage"], "D");
  assert.equal(result["Child-Pugh Score"], "13 points (Class C)");
});

test("the documented Child-Pugh examples have valid inputs and add up", () => {
  const file = new URL("./fixtures/bclc-staging-test-cases.json", import.meta.url);
  for (const { name, inputs, expectedResults } of JSON.parse(readFileSync(file)).testCases) {
    const result = BCLCStaging.compute(inputs);
    if (expectedResults.Error) {
      expectHold(inputs, new RegExp(expectedResults.Error, "i"));
      continue;
    }
    assert.equal(result.Error, undefined, name);
    if (expectedResults.bclcStage) assert.equal(result["BCLC Stage"], expectedResults.bclcStage, name);
    assert.doesNotMatch(JSON.stringify(result), /median|prognosis|TACE|ablation|systemic therapy|B-C/i);
    if (expectedResults.childPughScore) {
      assert.ok(result["Child-Pugh Score"].includes(expectedResults.childPughScore), name);
    }
  }
});

// Reig 2022, "Prognosis prediction": hepatic decompensation matters even
// in Child-Pugh A. No BCLC stage is defined as "B-C".
test("preservation must be assessed, not inferred from Child-Pugh class", () => {
  expectHold({ ...exam, liver_reserve: "uncertain" }, /liver/i);
  expectHold({ ...exam, ecog_ps: "uncertain" }, /HCC/);
  for (const finding of [{ ascites: "slight" }, { encephalopathy: "grade1-2" }]) {
    expectHold({ ...exam, ...finding }, /liver/i);
    const impaired = { ...exam, ...finding, liver_reserve: "impaired" };
    for (const transplant_candidate of ["no", "unknown", "yes"]) {
      expectHold({ ...impaired, transplant_candidate }, /severity/i);
    }
  }
  expectHold({ ...exam, bilirubin: 4, albumin: 2, inr: 3 }, /liver/i);
  for (const ecog_ps of ["1", "2"]) {
    expectHold({ ...exam, ecog_ps }, /ECOG/);
    for (const invasion of ["portal_main", "portal_segmental", "hepatic_vein"]) {
      const result = BCLCStaging.compute({ ...exam, ecog_ps, vascular_invasion: invasion });
      assert.equal(result["BCLC Stage"], "C");
    }
  }
});

test("the reported INR convention is contextual and does not set BCLC stage", () => {
  // Somnay et al. 2024, Table 2. Four other parameters contribute one each.
  for (const [inr, score] of [[1.69, 5], [1.7, 6], [2.2, 6], [2.21, 7], [2.3, 7]]) {
    const result = BCLCStaging.compute({ ...exam, inr });
    assert.equal(result["BCLC Stage"], "0");
    assert.match(result["Child-Pugh Score"], new RegExp("^" + score + " points"));
    assert.match(result.Scope, /1.7–2.2/);
  }
});

// Reig 2022, end stage, p. 8 of the author manuscript. Symptom and
// liver criteria are independent. An unresolved transplant option is not "no".
test("HCC-related ECOG 3–4 establishes D independently of transplant status", () => {
  for (const ecog_ps of ["3", "4"]) {
    for (const liver_reserve of ["preserved", "uncertain", "impaired", "severe"]) {
      for (const transplant_candidate of ["yes", "unknown", "no", ""]) {
        const result = BCLCStaging.compute({ ...exam, ecog_ps, liver_reserve, transplant_candidate });
        assert.equal(result["BCLC Stage"], "D");
        assert.match(result["Stage Details"], /major cancer-related symptoms/);
        if (transplant_candidate !== "no") {
          assert.doesNotMatch(JSON.stringify(result), /unavailable|without a transplant option/i);
        }
      }
    }
  }
});

test("generic impairment plus transplant ineligibility cannot establish the liver criterion", () => {
  for (const ecog_ps of ["0", "1", "2"]) {
    const input = { ...exam, ecog_ps, ascites: "slight", liver_reserve: "impaired", transplant_candidate: "no" };
    expectHold(input, /severity/i);
    const severe = BCLCStaging.compute({ ...input, liver_reserve: "severe" });
    assert.equal(severe["BCLC Stage"], "D");
    assert.match(severe["Stage Details"], /severe liver.*without a transplant option/);
    assert.equal(severe["Child-Pugh Score"], "6 points (Class A)");
  }
});
