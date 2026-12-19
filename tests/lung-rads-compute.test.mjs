import assert from "node:assert/strict";
import test from "node:test";
import { LUNGRADS } from "../src/components/calculators/LUNGRADS.jsx";

// ACR Lung-RADS v2026, pp. 1–2. Values are whole-mm mean diameters.
// https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/Lung-RADS/Lung-RADS-v2026-Table-and-Notes.pdf
const current = { prior_ct: "yes", suspicious_features: "none" };
const baseline = { ...current, prior_ct: "no_not_expected" };
const assess = (v) => LUNGRADS.compute(v);
const finding = (v, grade) => {
  const result = assess(v);
  assert.equal(
    result["Lung-RADS Category"],
    grade,
    JSON.stringify({ v, result }),
  );
  assert.match(result.Management, /CT|refer|evaluation|sample/i);
  assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|%/);
  return result;
};
const hold = (v) => {
  const result = assess(v);
  assert.ok(result.Error, JSON.stringify({ v, result }));
  assert.equal(result["Lung-RADS Category"], undefined);
  assert.equal(result.Management, undefined);
};
const solid = (mm, change, exam = change ? current : baseline) => ({
  ...exam,
  nodule_type: "solid",
  solid_size: mm,
  solid_change: change,
});
const mixed = (total, part, change) => ({
  ...(change ? current : baseline),
  nodule_type: "part_solid",
  part_solid_total: total,
  part_solid_solid: part,
  part_solid_change: change,
});
const ggn = (size, change) => ({
  ...(change ? current : baseline),
  nodule_type: "ground_glass",
  ggn_size: size,
  ggn_change: change,
});
test("new solid nodules cross at 4, 6 and 8 mm, not the baseline cutoffs", () => {
  for (const [size, grade] of [
    [1, "2"],
    [3, "2"],
    [4, "3"],
    [5, "3"],
    [6, "4A"],
    [7, "4A"],
    [8, "4B"],
    [15, "4B"],
  ])
    finding(solid(size, "new"), grade);
});
test("baseline and growing solid nodules, including slow growth over multiple exams", () => {
  for (const [size, grade] of [
    [1, "2"],
    [5, "2"],
    [6, "3"],
    [7, "3"],
    [8, "4A"],
    [14, "4A"],
    [15, "4B"],
  ])
    finding(solid(size), grade);
  for (const [change, below] of [
    ["growing", "4A"],
    ["slow", "2"],
  ]) {
    finding(solid(7, change), below);
    finding(solid(8, change), "4B");
  }
  finding(solid(1, "slow"), "2");
  finding(solid(2, "growing"), "4A");
  finding(solid(8, "crossed"), "4A");
  finding({ ...solid(5, "stable"), stability_history: "routine" }, "2");
  hold(solid(8, "stable"));
});
test("infection follow-up, chronic disease and temporary zero have distinct next steps", () => {
  assert.match(finding({ prior_ct: "no_expected" }, "0").Management, /compar/i);
  assert.match(
    finding({ prior_ct: "incomplete" }, "0").Management,
    /additional/i,
  );
  assert.match(
    finding({ ...current, nodule_type: "infection" }, "0").Management,
    /1–3/,
  );
  hold({ prior_ct: "after_zero", nodule_type: "infection" });
  finding(solid(9, "new", { ...current, prior_ct: "after_zero" }), "2");
  assert.match(
    finding({ ...current, nodule_type: "chronic" }, "2").Management,
    /refer/i,
  );
  hold({ prior_ct: "cancer" });
});
test("negative, resolved, typical juxtapleural and benign solid findings", () => {
  for (const nodule_type of ["none", "benign", "resolved"])
    finding({ ...current, nodule_type }, "1");
  for (const change of [undefined, "new", "growing"]) {
    finding({ ...solid(9, change), nodule_type: "perifissural" }, "1");
    hold({ ...solid(10, change), nodule_type: "perifissural" });
  }
});
test("part-solid total and component are separate, and component growth is explicit", () => {
  for (const [total, part, change, grade] of [
    [5, 3, undefined, "2"],
    [6, 3, undefined, "3"],
    [11, 5, undefined, "3"],
    [11, 6, undefined, "4A"],
    [12, 7, undefined, "4A"],
    [12, 8, undefined, "4B"],
    [9, 1, "new_solid", "4A"],
    [5, 2, "new", "3"],
    [8, 3, "new", "4A"],
    [10, 4, "new", "4B"],
    [10, 3, "new_solid", "4A"],
    [9, 3, "growing_solid", "4A"],
    [9, 4, "growing_solid", "4B"],
    [9, 2, "growing_solid", "4A"],
    [9, 4, "slow", "4B"],
  ])
    finding(mixed(total, part, change), grade);
  for (const row of [
    mixed(4, 5),
    mixed(8, 0),
    mixed(8, 3, "slow"),
    mixed(12, 3, "growing_total"),
  ])
    hold(row);
});
test("incompatible at-least-2-mm growth histories are held without changing new findings", () => {
  for (const suspicious_features of ["none", "lymphadenopathy"]) {
    const solidResult = assess({
      ...solid(1, "growing"),
      suspicious_features,
    });
    assert.match(solidResult.Error, /below 2 mm.*at least 2 mm/);
    hold({ ...solid(1, "growing"), suspicious_features });

    const partResult = assess({
      ...mixed(9, 1, "growing_solid"),
      suspicious_features,
    });
    assert.match(partResult.Error, /below 2 mm.*at least 2 mm/);
    hold({ ...mixed(9, 1, "growing_solid"), suspicious_features });
  }
  finding(solid(1, "new"), "2");
  finding(mixed(9, 1, "new_solid"), "4A");
  finding(solid(2, "growing"), "4A");
  finding(mixed(9, 2, "growing_solid"), "4A");
});
// Notes 2, 3 and 12. A change of less than 2 whole mm can only
// reach the next cutoff, not pass it, at this short-interval CT.
test("a one-step size crossing must fit the 1–3 month comparison", () => {
  const short = (row) => ({ ...row, prior_ct: "after_zero" });
  for (const [row, grade] of [
    [solid(6, "crossed"), "3"],
    [solid(8, "crossed"), "4A"],
    [solid(15, "crossed"), "4B"],
    [mixed(6, 3, "crossed"), "3"],
    [mixed(11, 6, "crossed"), "4A"],
    [mixed(11, 8, "crossed"), "4B"],
    [ggn(6, "crossed"), "2"],
    [ggn(30, "crossed"), "3"],
  ])
    finding(short(row), grade);
  for (const row of [
    solid(7, "crossed"),
    solid(14, "crossed"),
    solid(16, "crossed"),
    mixed(7, 5, "crossed"),
    mixed(11, 7, "crossed"),
    mixed(11, 9, "crossed"),
    ggn(29, "crossed"),
    ggn(31, "crossed"),
  ]) {
    hold(short(row));
    hold(short({ ...row, suspicious_features: "spiculation" }));
  }
  finding(short(ggn(31, "growing")), "4B");
  finding(ggn(31, "crossed"), "3"); // The comparison can span >12 months.
});
test("pure ground-glass table splits at 6 and 30 mm", () => {
  for (const change of [undefined, "new"])
    for (const [size, grade] of [
      [5, "1"],
      [6, "2"],
      [29, "2"],
      [30, "3"],
    ])
      finding(ggn(size, change), grade);
  finding(ggn(30, "slow"), "2");
  finding(ggn(29, "growing"), "2");
  finding(ggn(30, "growing"), "4B");
});
test("airway location and persistence control referral", () => {
  for (const [airway, code] of [
    ["sub", "2"],
    ["proximal", "4A"],
    ["persistent", "4B"],
    ["growing_sub", "4B"],
  ]) {
    const result = finding({ ...current, nodule_type: "airway", airway }, code);
    if (code === "4B") {
      assert.match(result.Management, /refer/i);
      assert.doesNotMatch(result.Management, /PET|tissue/i);
    }
  }
  for (const airway of [
    "secretions",
    "persistent",
    "growing_sub",
    "stable_sub",
  ])
    hold({ ...baseline, nodule_type: "airway", airway });
});
test("cyst wall, cystic component and multilocular components are different findings", () => {
  for (const [cyst_features, code] of [
    ["thick_wall", "4A"],
    ["multi", "3"],
    ["multi_solid", "4B"],
  ])
    finding({ ...baseline, nodule_type: "atypical_cyst", cyst_features }, code);
  for (const [cyst_features, code] of [
    ["cyst_grows", "3"],
    ["becomes_multi", "3"],
    ["multi_grows", "4A"],
    ["multi_ggn", "4A"],
    ["wall_grows", "4B"],
    ["multi_solid", "4B"],
  ])
    finding({ ...current, nodule_type: "atypical_cyst", cyst_features }, code);
  for (const cyst_features of ["thin", "associated", "wall_grows"])
    hold({ ...baseline, nodule_type: "atypical_cyst", cyst_features });
});
// Table pp. 1–2 and notes 6, 12. Size alone cannot clear an outstanding workup.
test("a stable or smaller finding cannot silently cancel earlier surveillance", () => {
  finding(solid(5, "growing"), "4A");
  finding(mixed(5, 4, "new_solid"), "4B");
  finding(ggn(30, "growing"), "4B");
  for (const prior of [
    solid(5, "stable"),
    mixed(5, 4, "stable"),
    ggn(30, "stable"),
    ggn(29, "decreased"),
    ggn(6, "stable"),
    { ...current, nodule_type: "airway", airway: "stable_sub" },
  ]) {
    for (const history of [
      undefined,
      "unresolved",
      "uncertain",
      "infection",
      "invalid",
    ])
      hold({ ...prior, stability_history: history });
    const routine = finding({ ...prior, stability_history: "routine" }, "2");
    assert.match(routine.Basis, /prior category 1 or 2/i);
    const short = { ...prior, prior_ct: "after_zero" };
    hold(short);
    hold({ ...short, stability_history: "routine" });
    finding({ ...short, stability_history: "infection" }, "2");
  }
  for (const row of [
    solid(6, "stable"),
    mixed(6, 2, "stable"),
    ggn(30, "decreased"),
  ])
    hold({ ...row, stability_history: "routine" });
  finding({ ...solid(5, "new"), stability_history: "routine" }, "3");
  finding({ ...mixed(5, 4, "new_solid"), stability_history: "routine" }, "4B");
});
test("stepped management uses explicit eligible prior category, interval and findings", () => {
  for (const [step, grade] of [
    ["three", "2"],
    ["four_a", "3"],
    ["four_b", "4A"],
  ]) {
    finding({ ...current, nodule_type: "step", step }, grade);
    hold({ ...baseline, nodule_type: "step", step });
  }
});
test("additional suspicious features produce 4X with diagnostic guidance and S remains independent", () => {
  const small = finding(
    {
      ...solid(5, "new"),
      suspicious_features: "spiculation",
      significant: true,
    },
    "4X",
  );
  assert.match(small.Modifier, /^S/);
  assert.doesNotMatch(small.Management, /PET/);
  assert.match(
    finding({ ...solid(8), suspicious_features: "other" }, "4X").Management,
    /PET/,
  );
  assert.doesNotMatch(finding(solid(8), "4A").Management, /PET/);
  assert.match(finding(solid(8, "new"), "4B").Management, /PET/);
  assert.doesNotMatch(finding(mixed(11, 4, "new"), "4B").Management, /PET/);
  assert.doesNotMatch(finding(ggn(30, "growing"), "4B").Management, /PET/);
  hold({ ...solid(3), suspicious_features: "other" });
});
test("unanswered, inapplicable or impossible entries never yield routine screening advice", () => {
  for (const invalid of [
    "",
    0,
    -1,
    "2.1",
    "9mm",
    null,
    Infinity,
    "1e999",
    false,
    {},
  ])
    hold(solid(invalid));
  for (const row of [
    {},
    current,
    { ...solid(5, "new"), suspicious_features: "" },
    { ...solid(5, "new"), solid_change: "" },
    { ...solid(7), prior_ct: "maybe" },
    { ...solid(5), nodule_type: "?" },
  ])
    hold(row);
});
test("hidden state cannot change a new assessment", () => {
  const stale = {
    solid_change: "new",
    part_solid_solid: 22,
    ggn_change: "growing",
    airway: "persistent",
    cyst_features: "multi_solid",
    step: "three",
  };
  assert.deepEqual(assess({ ...solid(7), ...stale }), assess(solid(7)));
  assert.deepEqual(assess({ ...ggn(30), ...stale }), assess(ggn(30)));
  assert.deepEqual(
    assess({
      ...solid(20),
      ...stale,
      prior_ct: "no_expected",
      suspicious_features: "other",
    }),
    assess({ prior_ct: "no_expected" }),
  );
});

test("clarify competing small part-solid rows without assigning a routine interval", () => {
  const overlap = mixed(5, 4, "new");
  hold(overlap);
  assert.match(assess(overlap).Error, /category 3.*4B/);
  finding(mixed(5, 4, "new_solid"), "4B");
});
test("mural nodularity, pure ground-glass referral and PET caveats follow the ACR change document", () => {
  finding(
    { ...baseline, nodule_type: "atypical_cyst", cyst_features: "mural" },
    "4B",
  );
  assert.match(
    finding(ggn(32, "growing"), "4B").Management,
    /multidisciplinary/,
  );
  assert.doesNotMatch(
    JSON.stringify(finding(mixed(9, 4, "new_solid"), "4B")),
    /PET/,
  );
  assert.match(
    finding(solid(12, "new"), "4B")["Multidisciplinary review"],
    /negative/,
  );
});

// Page 2 separates 4B referral for airway and pure ground-glass findings
// from diagnostic options for solid, part-solid and cystic findings.
test("4X keeps the management pathway of the underlying nodule type", () => {
  for (const input of [
    ggn(30, "new"),
    ggn(30),
    ggn(30, "growing"),
    { ...current, nodule_type: "airway", airway: "proximal" },
    { ...current, nodule_type: "airway", airway: "persistent" },
    { ...current, nodule_type: "airway", airway: "growing_sub" },
  ]) {
    const result = finding(
      { ...input, suspicious_features: "lymphadenopathy" },
      "4X",
    );
    assert.match(result.Management, /Refer for .*clinical evaluation/);
    assert.doesNotMatch(
      result.Management,
      /tissue sampling|PET|LDCT|Low-dose CT/i,
    );
  }
  assert.match(
    finding({ ...solid(8, "new"), suspicious_features: "other" }, "4X")
      .Management,
    /PET/,
  );
});
