// ACR O-RADS US v2022 Assessment Categories p. 1, incl. *, **, †, †† and glossary.
// https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/O-RADS/O-RADS--Ultrasound-v2022-Assessment-Categories.pdf
// ACR FAQs 209, 210, 212–216 clarify solid components, Doppler and ascites.
// https://radssupport.acr.org/support/solutions/articles/11000124644-lexicon-descriptors-and-definitions
import assert from "node:assert/strict";
import test from "node:test";
import { ORADS } from "../src/components/calculators/ORADS.jsx";

const base = {
  modality: "us",
  study_complete: "yes",
  us_finding: "unilocular",
  us_size: "6",
  us_inner_wall: "smooth",
  us_solid_component: "none",
  us_menopausal: "premenopausal",
  peritoneal: "none",
};
const score = (overrides) => ORADS.compute({ ...base, ...overrides });
const grade = (result, expected) => {
  assert.equal(
    result["O-RADS Category"]?.split(" ")[2],
    String(expected),
    JSON.stringify(result),
  );
  assert.equal(
    result["Malignancy Risk"],
    { 2: "<1%", 3: "1 to <10%", 4: "10 to <50%", 5: "≥50%" }[expected],
  );
  assert.match(result.Source, /O-RADS US v2022/);
  if (expected === 4)
    assert.match(result.Management, /gynecologic oncologist consultation/i);
  if (expected === 5)
    assert.match(result.Management, /gynecologic oncologist.*protocol/i);
};

for (const us_finding of ["unilocular", "bilocular"]) {
  test(us_finding + " smooth without solid tissue, initial management", () => {
    for (const [us_size, us_menopausal, category, interval] of [
      ["3", "premenopausal", 2, /No imaging follow-up/],
      ["3", "postmenopausal", 2, /12 months.*earlier/i],
      ["3.01", "postmenopausal", 2, /6 months.*earlier/i],
      ["9.99", "premenopausal", 2, /6 months.*earlier/i],
      ["10", "", 3, /Gynecologist.*within 6 months/],
    ]) {
      const result = score({
        us_finding,
        us_size,
        us_menopausal,
        us_color_score: "4",
      });
      grade(result, category);
      assert.match(result.Management, interval);
    }
  });
}

test("unilocular, other solid component or 1–3 projections is US 4 at any CS", () => {
  for (const us_solid_component of ["solid", "papillary_1_3"]) {
    for (const us_color_score of ["", "1", "3", "4"]) {
      grade(score({ us_solid_component, us_color_score }), 4);
    }
  }
  grade(score({ us_solid_component: "papillary_4_plus" }), 5);
  grade(score({ us_inner_wall: "irregular" }), 3);
});

for (const us_finding of ["bilocular", "multilocular"]) {
  test(
    us_finding +
      " with solid tissue uses color, irrespective of papillary count",
    () => {
      for (const us_solid_component of [
        "solid",
        "papillary_1_3",
        "papillary_4_plus",
      ]) {
        for (const [us_color_score, expected] of [
          ["1", 4],
          ["2", 4],
          ["3", 5],
          ["4", 5],
        ]) {
          grade(
            score({ us_finding, us_solid_component, us_color_score }),
            expected,
          );
        }
        for (const us_color_score of ["", "0", "2a", "5"]) {
          const result = score({
            us_finding,
            us_solid_component,
            us_color_score,
          });
          assert.equal(result["O-RADS Category"], undefined);
          assert.match(
            result.Management,
            /gynecologic oncologist consultation/i,
          );
          assert.match(result.Reassessment, /color score/i);
        }
      }
      grade(score({ us_finding, us_inner_wall: "irregular" }), 4);
    },
  );
}

test("multilocular smooth without solid tissue uses the 10 cm and CS 4 boundaries", () => {
  const us_finding = "multilocular";
  grade(score({ us_finding, us_size: "9.99", us_color_score: "3" }), 3);
  grade(score({ us_finding, us_color_score: "4" }), 4);
  const large = score({ us_finding, us_size: "10" });
  grade(large, 4);
  assert.deepEqual(
    score({ us_finding, us_size: "10", us_color_score: "4" }),
    large,
  );
});

test("solid contour, color and qualifying shadowing, ignoring stale cyst answers", () => {
  const solid = {
    us_finding: "solid",
    us_solid_contour: "smooth",
    us_solid_component: "papillary_4_plus",
  };
  const low = score({ ...solid, us_color_score: "1" });
  grade(low, 3);
  assert.match(low.Management, /US specialist.*MRI/);
  grade(score({ ...solid, us_color_score: "4" }), 5);
  grade(score({ ...solid, us_solid_contour: "irregular" }), 5);
  for (const us_color_score of ["2", "3"]) {
    grade(score({ ...solid, us_color_score, us_shadowing: "yes" }), 3);
    grade(score({ ...solid, us_color_score, us_shadowing: "no" }), 4);
  }
});

test("missing or invalid decisive descriptors cannot become benign answers", () => {
  for (const incomplete of [
    { study_complete: "" },
    { peritoneal: "" },
    { us_inner_wall: "" },
    { us_solid_component: "" },
    { us_solid_component: "unknown" },
    { us_size: "" },
    { us_size: "0" },
    { us_size: "-1" },
    { us_size: "3cm" },
    { us_size: "Infinity" },
    { us_size: "3", us_menopausal: "" },
    { us_finding: "multilocular" },
    { us_finding: "solid" },
    { us_finding: "solid", us_solid_contour: "smooth" },
    { us_finding: "solid", us_solid_contour: "smooth", us_color_score: "2" },
  ]) {
    const result = score(incomplete);
    assert.equal(
      result["O-RADS Category"],
      undefined,
      JSON.stringify(incomplete),
    );
    assert.ok(result.Error || result.Reassessment);
  }
});

test("incomplete measurements and ambiguous separators cannot select a size-dependent row", () => {
  for (const us_finding of ["simple_cyst", "unilocular", "bilocular", "multilocular"]) {
    for (const us_size of ["1,7", "1,000", "1.", "1,7x", "9.99999999999999999", "3.0000000000000001"]) {
      const result = score({ us_finding, us_size, us_color_score: "2" });
      assert.equal(result["O-RADS Category"], undefined, us_size);
      assert.match(result.Error, /period|decimal/i);
    }
  }
  const simple = (us_size) => score({ us_finding: "simple_cyst", us_size });
  assert.match(simple("1.7").Lesion, /Follicle 1\.7cm/);
  assert.match(simple("10.0")["O-RADS Category"], /US 3 /);
  assert.match(simple("8").Management, /12 months.*earlier imaging/);
  grade(score({ us_size: "1.7" }), 2);
  // A size-independent positive finding must remain actionable.
  grade(score({ us_size: "1,7", us_finding: "multilocular", us_color_score: "4" }), 4);
});

test("peritoneal findings need attribution and cannot suppress an independent risk signal", () => {
  const positive = {
    us_solid_component: "papillary_1_3",
    peritoneal: "present",
  };
  for (const us_attribution of ["", "uncertain"]) {
    const result = score({ ...positive, us_attribution });
    assert.equal(result["O-RADS Category"], undefined);
    assert.match(result.Morphology, /O-RADS US 4/);
    assert.match(result.Management, /gynecologic oncologist consultation/i);
    const low = score({ peritoneal: "present", us_attribution });
    assert.equal(low["O-RADS Category"], undefined);
    assert.doesNotMatch(
      JSON.stringify(low),
      /No imaging follow-up|in 6 months/,
    );
    grade(
      score({
        ...positive,
        us_attribution,
        us_solid_component: "papillary_4_plus",
      }),
      5,
    );
  }
  grade(score({ ...positive, us_attribution: "other" }), 4);
  grade(score({ ...positive, us_attribution: "lesion" }), 5);
  grade(score({ us_attribution: "lesion" }), 2);
  const lowRisk = score({
    us_size: "10",
    peritoneal: "present",
    us_attribution: "uncertain",
  });
  assert.match(lowRisk.Management, /Gynecologist evaluation/);
  assert.doesNotMatch(lowRisk.Management, /within 6 months/);
  const partial = score({
    ...positive,
    us_solid_component: "",
    us_attribution: "uncertain",
  });
  assert.match(partial["Critical Finding"], /ascites/i);
  assert.match(partial.Reassessment, /solid component/i);
});

test("a pooled classic benign label cannot select a subtype-specific interval (p. 2)", () => {
  for (const us_size of ["6", "10"]) {
    const result = score({ us_finding: "classic_benign", us_size });
    assert.equal(result["O-RADS Category"], undefined);
    assert.match(result.Reassessment, /Classic Benign Lesions.*page 2/i);
  }
});

test("review prior findings and referral before dropping papillary projections", () => {
  const field = ORADS.fields.find((item) => item.id === "us_finding");
  const previous = { ...base, us_solid_component: "papillary_4_plus" };
  for (const next of ["normal", "simple_cyst", "classic_benign", "solid"]) {
    const warning = field.confirmChange(previous, next);
    assert.match(warning, /≥4 papillary/);
    assert.match(warning, /O-RADS US 5/);
    assert.match(warning, /gynecologic oncologist referral/i);
    assert.ok(field.clearOnChange(previous, next).includes("us_solid_component"));
  }
  assert.equal(field.confirmChange(previous, "bilocular"), undefined);
});

test("adding septa re-asks prior negative observations while retaining positive ones", () => {
  const findingField = ORADS.fields.find((field) => field.id === "us_finding");
  const reset = findingField.clearOnChange(
    {
      ...base,
      us_finding: "unilocular",
      us_solid_component: "none",
      us_inner_wall: "smooth",
    },
    "bilocular",
  );
  assert.ok(reset.includes("us_solid_component"));
  assert.ok(reset.includes("us_inner_wall"));

  const keepPositive = findingField.clearOnChange(
    {
      ...base,
      us_finding: "unilocular",
      us_solid_component: "papillary_1_3",
      us_inner_wall: "irregular",
    },
    "bilocular",
  );
  assert.equal(keepPositive.includes("us_solid_component"), false);
  assert.equal(keepPositive.includes("us_inner_wall"), false);
});

test("a retained irregular wall stays actionable through an intermediate cyst type", () => {
  const findingField = ORADS.fields.find((field) => field.id === "us_finding");
  const initial = {
    ...base,
    us_finding: "bilocular",
    us_solid_component: "none",
    us_inner_wall: "irregular",
  };
  const firstClear = findingField.clearOnChange(initial, "multilocular");
  assert.equal(firstClear.includes("us_inner_wall"), false);
  const intermediate = {
    ...initial,
    ...Object.fromEntries(firstClear.map((field) => [field, ""])),
    us_finding: "multilocular",
  };
  assert.equal(intermediate.us_inner_wall, "irregular");
  const warning = findingField.confirmChange(intermediate, "simple_cyst");
  assert.match(warning, /irregular inner wall or septum/i);
  assert.match(warning, /O-RADS US 4/i);
  assert.match(warning, /gynecologic oncologist consultation/i);
});

test("a retained irregular wall remains in US 0 concerns while tissue is rechecked", () => {
  const pending = score({
    us_finding: "multilocular",
    us_solid_component: "",
    us_inner_wall: "irregular",
  });
  assert.equal(pending["O-RADS Category"], undefined);
  assert.match(pending.Morphology, /at least O-RADS US 4/i);
  assert.match(pending.Management, /gynecologic oncologist consultation/i);
  assert.match(pending.Reassessment, /solid component/i);

  const incomplete = ORADS.compute({
    ...base,
    study_complete: "no",
    us_finding: "multilocular",
    us_solid_component: "",
    us_inner_wall: "irregular",
  });
  assert.match(incomplete["Retained Concerns"], /irregular inner wall/i);
});

test("US 0 preserves observed size and relevant flow without importing stale fields", () => {
  const incomplete = { study_complete: "no", us_color_score: "4" };
  const solid = score({
    ...incomplete, us_finding: "solid", us_solid_contour: "smooth",
  });
  grade(solid, 0);
  assert.match(solid["Retained Concerns"], /Largest diameter: 6 cm/);
  assert.match(solid["Retained Concerns"], /Doppler color score: 4/);
  const large = score({ ...incomplete, us_finding: "multilocular", us_size: "11" });
  assert.match(large["Retained Concerns"], /Largest diameter: 11 cm/);
  assert.match(large["Retained Concerns"], /Doppler color score: 4/);
  const unobserved = score({
    study_complete: "no", us_finding: "multilocular", us_size: "11",
  });
  assert.doesNotMatch(unobserved["Retained Concerns"], /Doppler/);
  const invalid = score({ ...incomplete, us_finding: "bilocular", us_size: "4x" });
  assert.doesNotMatch(invalid["Retained Concerns"], /diameter|Doppler/);
  const normal = score({ ...incomplete, us_finding: "normal" });
  assert.equal(normal["Retained Concerns"], undefined);
});

test("very strong Doppler flow requires confirmation before a cyst switch discards it", () => {
  const findingField = ORADS.fields.find((field) => field.id === "us_finding");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_solid_component: "none",
    us_inner_wall: "smooth",
    us_color_score: "4",
  };
  const warning = findingField.confirmChange(previous, "bilocular");
  assert.match(warning, /CS 4|very strong Doppler flow/i);
  assert.match(warning, /O-RADS US 4/i);
  assert.match(warning, /gynecologic oncologist consultation/i);
});

test("same multilocular lesion preserves color when only solid subtype changes", () => {
  const field = ORADS.fields.find((item) => item.id === "us_solid_component");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_solid_component: "solid",
    us_color_score: "3",
  };
  const clear = field.clearOnChange(previous, "papillary_4_plus");
  assert.equal(clear.includes("us_color_score"), false);
  assert.equal(score(previous)["O-RADS Category"], "O-RADS US 5 - High Risk");
  assert.equal(
    score({ ...previous, us_solid_component: "papillary_4_plus" })[
      "O-RADS Category"
    ],
    "O-RADS US 5 - High Risk",
  );
});

test("same multilocular lesion retains CS 4 referral while tissue is rechecked", () => {
  const field = ORADS.fields.find((item) => item.id === "us_solid_component");
  const wallField = ORADS.fields.find((item) => item.id === "us_inner_wall");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_size: "4",
    us_solid_component: "solid",
    us_color_score: "4",
  };
  const clear = field.clearOnChange(previous, "none");
  assert.equal(clear.includes("us_color_score"), false);
  const pendingValues = {
    ...previous,
    us_solid_component: "none",
    us_inner_wall: "",
  };
  assert.deepEqual(wallField.clearOnChange(pendingValues, "smooth"), []);
  const pending = score({
    ...pendingValues,
  });
  assert.equal(pending["O-RADS Category"], undefined);
  assert.match(pending.Morphology, /at least O-RADS US 4/i);
  assert.match(pending.Management, /gynecologic oncologist consultation/i);
});

test("same multilocular lesion keeps CS 4 through a wall round trip", () => {
  const field = ORADS.fields.find((item) => item.id === "us_inner_wall");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_size: "4",
    us_solid_component: "none",
    us_inner_wall: "smooth",
    us_color_score: "4",
  };
  const irregular = field.clearOnChange(previous, "irregular");
  assert.deepEqual(irregular, []);
  const roundTrip = field.clearOnChange(
    { ...previous, us_inner_wall: "irregular" },
    "smooth",
  );
  assert.deepEqual(roundTrip, []);
  const result = score({ ...previous, us_inner_wall: "smooth" });
  assert.equal(result["O-RADS Category"], "O-RADS US 4 - Intermediate Risk");
});

test("same multilocular lesion keeps an irregular wall through tissue round trip", () => {
  const field = ORADS.fields.find((item) => item.id === "us_solid_component");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_size: "4",
    us_solid_component: "none",
    us_inner_wall: "irregular",
  };
  const withTissue = field.clearOnChange(previous, "solid");
  assert.equal(withTissue.includes("us_inner_wall"), false);
  const withoutTissue = field.clearOnChange(
    { ...previous, us_solid_component: "solid" },
    "none",
  );
  assert.equal(withoutTissue.includes("us_inner_wall"), false);
  const result = score({ ...previous, us_solid_component: "none" });
  assert.equal(result["O-RADS Category"], "O-RADS US 4 - Intermediate Risk");
});

test("same solid lesion keeps CS 4 through a contour round trip", () => {
  const field = ORADS.fields.find((item) => item.id === "us_solid_contour");
  const previous = {
    ...base,
    us_finding: "solid",
    us_solid_contour: "smooth",
    us_color_score: "4",
  };
  assert.deepEqual(field.clearOnChange(previous, "irregular"), ["us_shadowing"]);
  assert.deepEqual(
    field.clearOnChange({ ...previous, us_solid_contour: "irregular" }, "smooth"),
    ["us_shadowing"],
  );
  const result = score({ ...previous, us_solid_contour: "smooth" });
  assert.equal(result["O-RADS Category"], "O-RADS US 5 - High Risk");
});

test("same-lesion cyst type edit retains color when solid tissue remains", () => {
  const field = ORADS.fields.find((item) => item.id === "us_finding");
  const previous = {
    ...base,
    us_finding: "multilocular",
    us_solid_component: "solid",
    us_color_score: "3",
  };
  const clear = field.clearOnChange(previous, "bilocular");
  assert.equal(clear.includes("us_color_score"), false);
  const result = score({ ...previous, us_finding: "bilocular" });
  assert.equal(result["O-RADS Category"], "O-RADS US 5 - High Risk");
});

test("CS 2 to CS 3 keeps the smooth solid lesion's shadowing assessment", () => {
  const field = ORADS.fields.find((item) => item.id === "us_color_score");
  const previous = {
    ...base,
    us_finding: "solid",
    us_solid_contour: "smooth",
    us_color_score: "2",
    us_shadowing: "no",
  };
  assert.deepEqual(field.clearOnChange(previous, "3"), []);
  const result = score({ ...previous, us_color_score: "3" });
  assert.equal(result["O-RADS Category"], "O-RADS US 4 - Intermediate Risk");
  assert.match(result.Management, /gynecologic oncologist/i);
});

test("normalization after an incomplete cyst edit requires an explicit correction", () => {
  const field = ORADS.fields.find((item) => item.id === "us_finding");
  const intermediate = {
    ...base,
    us_finding: "bilocular",
    us_size: "11",
    us_solid_component: "",
    us_inner_wall: "",
  };
  for (const us_finding of ["unilocular", "bilocular"]) {
    const pending = score({ ...intermediate, us_finding });
    assert.match(pending.Morphology, /at least O-RADS US 3/i);
    assert.match(pending.Management, /Gynecologist evaluation/);
    assert.equal(pending["O-RADS Category"], undefined);
  }
  const warning = field.confirmChange(intermediate, "normal");
  assert.match(warning, /previously recorded bilocular cyst \(11 cm\)/i);
  assert.match(warning, /Cancel.*keep these findings/i);
  assert.equal(intermediate.us_finding, "bilocular");
  assert.equal(field.confirmChange({ modality: "us" }, "normal"), undefined);
});

test("a large multilocular lesion retains minimum referral guidance while wall assessment is pending", () => {
  const result = score({
    us_finding: "multilocular",
    us_size: "11",
    us_solid_component: "none",
    us_inner_wall: "",
    us_color_score: "",
  });
  assert.equal(result["O-RADS Category"], undefined);
  assert.match(result.Morphology, /At least O-RADS US 4/i);
  assert.match(result.Management, /gynecologic oncologist consultation/i);
  assert.match(result.Reassessment, /inner wall|septation/i);
});

test("technical US 0 retains unresolved observations and completion imaging guidance", () => {
  const result = ORADS.compute({
    ...base,
    study_complete: "no",
    us_finding: "multilocular",
    us_size: "6",
    us_solid_component: "papillary_1_3",
    us_inner_wall: "smooth",
    us_color_score: "",
    peritoneal: "present",
    us_attribution: "uncertain",
  });
  assert.equal(result["O-RADS Category"], "O-RADS US 0 - Incomplete");
  assert.match(result["Retained Concerns"], /1–3 papillary/i);
  assert.match(result["Retained Concerns"], /peritoneal|ascites/i);
  assert.match(result["Retained Concerns"], /Doppler color score/i);
  assert.match(result.Management, /repeat US.*MRI/i);
  assert.equal(result.Error, undefined);
});

test("a large non-classic multilocular cyst has at least US 4 morphology even before tissue review", () => {
  for (const component of ["", "none"]) {
    const result = score({
      us_finding: "multilocular",
      us_size: "10",
      us_solid_component: component,
      us_inner_wall: "",
    });
    assert.equal(result["O-RADS Category"], undefined);
    assert.match(result.Morphology, /at least O-RADS US 4/i);
    assert.doesNotMatch(result.Morphology, /smooth|without solid tissue/i);
    assert.match(result.Management, /gynecologic oncologist consultation/i);
  }
});

test("do not upgrade an irregular unilocular cyst to oncology during review", () => {
  const field = ORADS.fields.find((item) => item.id === "us_finding");
  const caution = field.confirmChange({ ...base, us_inner_wall: "irregular" }, "simple_cyst");
  assert.match(caution, /O-RADS US 3/);
  assert.doesNotMatch(caution, /gynecologic oncologist/i);
  const solid = field.confirmChange({ ...base, us_finding: "solid", us_solid_contour: "irregular" }, "simple_cyst");
  assert.match(solid, /irregular outer contour/);
  assert.match(solid, /gynecologic oncologist/i);
});

test("US 0 and correction prompts retain CS 4 across size, wall and contour edits only on the same lesion", () => {
  const finding = ORADS.fields.find(({ id }) => id === "us_finding");
  const color = ORADS.fields.find(({ id }) => id === "us_color_score");
  const recorded = { ...base, us_finding: "multilocular", us_color_score: "4" };
  assert.equal(color.showIf(recorded), true);
  for (const changed of [
    { us_size: "10" },
    { us_size: "12" },
    { us_inner_wall: "irregular" },
    { us_finding: "solid", us_solid_contour: "irregular" },
  ]) {
    const current = { ...recorded, ...changed };
    assert.equal(color.showIf(current), false);
    assert.match(finding.confirmChange(current, "bilocular") || "", /CS 4/);
    const incomplete = score({ ...current, study_complete: "no" });
    grade(incomplete, 0);
    assert.match(incomplete["Retained Concerns"], /Doppler color score: 4/);
    assert.equal(incomplete["Malignancy Risk"], undefined);
    assert.doesNotMatch(incomplete.Management, /US 4|US 5/);
  }

  for (const us_finding of ["normal", "simple_cyst", "classic_benign", "unilocular", "bilocular"]) {
    const unrelated = score({ ...recorded, us_finding, study_complete: "no" });
    assert.doesNotMatch(unrelated["Retained Concerns"] || "", /Doppler/);
  }
});
