import assert from "node:assert/strict";
import test from "node:test";
import { ORADS } from "../src/components/calculators/ORADS.jsx";

const classic = { modality: "us", study_complete: "yes", us_finding: "classic_benign" };
const pre = { us_menopausal: "premenopausal" };
const post = { us_menopausal: "postmenopausal" };
const size = us_size => ({ us_size });
function eligible(state) {
  const { us_classic_confirmation_plan, ...fields } = state;
  const confirmed = select({ us_ascites: "none", us_peritoneal_nodules: "none", ...fields }, "us_simple_applicability", "diagnostic_adnexal");
  return { ...confirmed, us_classic_confirmation_plan };
}
const evaluate = (us_classic_subtype, details = {}) => ORADS.compute(eligible({
  ...classic, us_classic_subtype, us_classic_confidence: "typical", ...details,
}));
const ultrasound = /(?:ultrasound|\bUS\b)/i;
const noImaging = /no (?:routine )?(?:imaging|follow.up)/i;
const confirmation = /2[–-]3 months.*(?:ultrasound|US) specialist.*MRI/i;

function category(report, expected) {
  assert.match(report["O-RADS Category"] ?? "", new RegExp("O-RADS US " + expected + "\\b"));
}

function pending(report) {
  assert.equal(report["O-RADS Category"], undefined);
  assert.equal(report["Malignancy Risk"], undefined);
}

function select(state, id, value) {
  const field = ORADS.fields.find(item => item.id === id && (!item.showIf || item.showIf(state)));
  assert.ok(field, id + " is visible");
  if (field.type === "radio") {
    assert.ok(field.opts.some(option => option.value === value && (!option.showIf || option.showIf(state))));
  }
  const cleared = typeof field.clearOnChange === "function" ? field.clearOnChange(state, value) : field.clearOnChange;
  return { ...state, ...Object.fromEntries((cleared || []).map(key => [key, ""])),
    ...field.updatesOnChange?.(state, value), [id]: value };
}

test("untyped and incomplete answers stay distinct from suggestive and atypical findings", () => {
  const legacy = evaluate(undefined, size("8"));
  const missing = evaluate("hemorrhagic", { ...size("8"), ...pre, us_classic_confidence: undefined });
  const suggestive = evaluate("hemorrhagic", { ...size("8"), ...pre, us_classic_confidence: "suggestive" });
  const atypical = evaluate("hemorrhagic", { ...size("8"), ...pre, us_classic_confidence: "atypical" });

  for (const report of [legacy, missing, suggestive, atypical]) {
    pending(report);
    assert.doesNotMatch(report.Management, noImaging);
  }
  assert.match(legacy.Management, /subtype/i);
  assert.doesNotMatch(missing.Management, /within 3 months/i);
  assert.match(suggestive.Management, /consider.*(?:ultrasound|US).*within 3 months/i);
  assert.match(atypical.Management, /lexicon|reassess|recharacteriz/i);
  assert.doesNotMatch(atypical.Management, /within 3 months/i);
});

test("typical premenopausal hemorrhagic cyst follows the 5 cm and 10 cm bands", () => {
  const small = evaluate("hemorrhagic", { ...pre, ...size("5") });
  category(small, 2);
  assert.match(small.Management, noImaging);

  const intermediate = evaluate("hemorrhagic", { ...pre, ...size("5.01") });
  category(intermediate, 2);
  assert.match(intermediate.Management, ultrasound);
  assert.match(intermediate.Management, /2[–-]3 months/i);

  const large = evaluate("hemorrhagic", { ...pre, ...size("10") });
  category(large, 3);
  assert.match(large.Management, /gynecolo/i);
  assert.match(large.Management, /if not (?:surgically )?excised.*within 6 months/i);
});

test("postmenopausal hemorrhagic cyst distinguishes confirmation from recategorization", () => {
  const early = evaluate("hemorrhagic", { ...post, ...size("8"), us_classic_postmenopause: "early" });
  category(early, 2);
  assert.match(early.Management, confirmation);

  for (const diameter of ["8", "10"]) {
    const late = evaluate("hemorrhagic", { ...post, ...size(diameter), us_classic_postmenopause: "late" });
    pending(late);
    assert.match(late.Management, /recategor|reassess|lexicon/i);
  }

  const unknown = evaluate("hemorrhagic", { ...post, ...size("8"), us_classic_postmenopause: "uncertain" });
  pending(unknown);
  assert.doesNotMatch(unknown.Management, noImaging);
});

test("hemorrhagic cyst age fallback preserves the exact 50 and 55 boundaries", () => {
  const fallback = { ...size("5"), us_menopausal: "uncertain_or_uterus_absent" };
  const unresolved = evaluate("hemorrhagic", { ...fallback, us_simple_age: "50" });

  pending(unresolved);
  assert.match(unresolved.Management, /clarify.*menopausal status/i);
  assert.match(unresolved.Management, /premenopausal[^.!?]*no imaging/i);
  assert.match(unresolved.Management, confirmation);
  assert.match(unresolved.Management, /5 years or more.*(?:lexicon|reassess)/i);

  for (const age of ["50.01", "54.99"]) {
    const early = evaluate("hemorrhagic", { ...fallback, us_simple_age: age });
    category(early, 2);
    assert.match(early.Management, confirmation);
  }
  const late = evaluate("hemorrhagic", { ...fallback, us_simple_age: "55" });
  pending(late);
  assert.match(late.Management, /late postmenopaus.*(?:lexicon|reassess)/i);
  const missingConfidence = evaluate("hemorrhagic", { ...fallback, us_simple_age: "55", us_classic_confidence: "" });
  pending(missingConfidence);
  assert.equal(missingConfidence.Management, late.Management);

  const documentedPre = evaluate("hemorrhagic", { ...fallback, ...pre, us_simple_age: "55" });
  category(documentedPre, 2);
  assert.match(documentedPre.Management, noImaging);

  const documentedEarly = evaluate("hemorrhagic", {
    ...fallback, ...post, us_simple_age: "55", us_classic_postmenopause: "early",
  });
  category(documentedEarly, 2);
  assert.match(documentedEarly.Management, confirmation);
});

test("typical dermoid and endometrioma retain their distinct surveillance language", () => {
  const small = evaluate("dermoid", size("3"));
  category(small, 2);
  assert.match(small.Management, /may consider.*12 months/i);

  const intermediate = evaluate("dermoid", size("3.01"));
  category(intermediate, 2);
  assert.match(intermediate.Management, /if not (?:surgically )?excised.*12 months/i);

  const endometrioma = evaluate("endometrioma", { ...pre, ...size("8") });
  category(endometrioma, 2);
  assert.match(endometrioma.Management, /if not (?:surgically )?excised.*12 months/i);

  const initial = evaluate("endometrioma", { ...post, ...size("8"), us_classic_endometrioma_exam: "initial" });
  category(initial, 2);
  assert.match(initial.Management, confirmation);
  assert.match(initial.Management, /if not (?:surgically )?excised.*12 months/i);

  const confirmed = evaluate("endometrioma", { ...post, ...size("8"), us_classic_endometrioma_exam: "confirmed" });
  category(confirmed, 2);
  assert.match(confirmed.Management, /if not (?:surgically )?excised.*12 months/i);
  assert.doesNotMatch(confirmed.Management, /2[–-]3 months|MRI/i);
});

test("initial postmenopausal confirmation includes 10 cm, independently of the US 3 boundary", () => {
  for (const stage of [post, { us_menopausal: "uncertain_or_uterus_absent", us_simple_age: "51" }]) {
    for (const us_size of ["9.99", "10", "10.01"]) {
      const base = { ...stage, us_size, us_classic_endometrioma_exam: "initial", us_classic_confirmation_plan: "mri" };
      const report = evaluate("endometrioma", base);
      category(report, +us_size < 10 ? 2 : 3);
      if (+us_size <= 10) {
        assert.match(report.Management, confirmation);
        assert.match(report["Selected confirmation plan"], /O-RADS MRI/);
      } else {
        assert.doesNotMatch(report.Management, confirmation);
        assert.equal(report["Selected confirmation plan"], undefined);
      }
      if (+us_size >= 10) {
        assert.match(report.Management, /^Gynecologist evaluation\./i);
        if (us_size === "10") assert.match(report.Management, /gynecologist evaluation\..*options to confirm.*once confirmed, if not surgically excised, consider follow-up ultrasound within 6 months/i);
        else assert.match(report.Management, /if not surgically excised, consider follow-up ultrasound within 6 months/i);
        assert.doesNotMatch(report.Management, /12 months/);
      } else assert.match(report.Management, /12 months/);
    }
  }
  const confirmed = evaluate("endometrioma", { ...post, ...size("10"), us_classic_endometrioma_exam: "confirmed" });
  assert.doesNotMatch(confirmed.Management, /2[–-]3 months|12 months/);
  const unknown = evaluate("endometrioma", { ...post, ...size("10") });
  assert.match(unknown.Management, /confirm.*2[–-]3 months.*within 6 months/i);
});

test("same-target classic lesions use the separate findings and never infer a referral from a combined answer", () => {
  const dermoid = { ...classic, us_classic_subtype: "dermoid", us_classic_confidence: "typical", us_size: "8" };
  const visible = id => ORADS.fields.find(f => f.id === id).showIf(dermoid);
  assert.ok(!visible("peritoneal"));
  assert.ok(visible("us_ascites") && visible("us_peritoneal_nodules") && visible("us_simple_applicability"));
  pending(ORADS.compute(dermoid));
  pending(ORADS.compute(select(dermoid, "us_simple_applicability", "pid")));
  for (const fluid of ["none", "nonqualifying", "qualifying_other_cause", "qualifying_unexplained"]) {
    const state = select(eligible(dermoid), "us_ascites", fluid);
    const report = ORADS.compute(state);
    category(report, 2);
    assert.doesNotMatch(JSON.stringify(report), /US 5|oncolog|legacy high-risk/i);
    if (fluid === "qualifying_unexplained") assert.match(report.Management, /investigate other causes/i);
    else assert.match(report.Management, /12 months/);
    const large = eligible(select(state, "us_size", "10"));
    category(ORADS.compute(large), fluid === "qualifying_unexplained" ? 5 : 3);
  }
  const marked = eligible({ ...dermoid, us_size: "10", us_lesion_number: "1", us_peritoneal_nodules: "lesion_attributed" });
  pending(ORADS.compute(marked));
  category(ORADS.compute(select(marked, "us_nodule_target", "2")), 3);
  const linked = select(marked, "us_nodule_target", "1");
  category(ORADS.compute(linked), 5);
  assert.match(JSON.stringify(ORADS.compute(select(linked, "us_finding", "normal"))), /oncolog/i);
  pending(ORADS.compute(eligible({ ...dermoid, us_peritoneal_nodules: "unexplained" })));
});

test("typical ovarian subtypes require a valid measurement", () => {
  for (const subtype of ["hemorrhagic", "dermoid", "endometrioma"]) {
    for (const diameter of ["", 0, "-1", "8 cm"]) {
      const report = evaluate(subtype, { ...pre, ...size(diameter) });
      pending(report);
      assert.match(report.Management, /diameter|measure/i);
    }
  }
});

test("extraovarian subtypes use their own row even when restored with a large diameter", () => {
  for (const subtype of ["paraovarian", "peritoneal_inclusion", "hydrosalpinx"]) {
    for (const diameter of [undefined, "12"]) {
      const report = evaluate(subtype, size(diameter));
      category(report, 2);
      assert.match(report.Management, noImaging);
    }
  }
});

test("changing subtype requires a new assessment of typical features", () => {
  let state = select(classic, "us_classic_subtype", "dermoid");
  state = select(state, "us_classic_confidence", "typical");
  state = eligible(select(state, "us_size", "8"));
  category(ORADS.compute(state), 2);

  state = select(state, "us_classic_subtype", "endometrioma");
  assert.ok(!state.us_classic_confidence);
  pending(ORADS.compute(state));

  state = select(state, "us_finding", "unilocular");
  state = select(state, "us_finding", "classic_benign");
  assert.ok(!state.us_classic_subtype);
  pending(ORADS.compute(state));
});

function fromLegacyExam() {
  const legacy = select({ ...classic, us_finding: "unilocular" }, "peritoneal", "present");
  return select(legacy, "us_finding", "classic_benign");
}

test("a prior legacy referral is distinct from a raw combined observation", () => {
  pendingObservation(ORADS.compute(fromLegacyExam()));
  const raw = ORADS.compute({ ...classic, peritoneal: "present" });
  pending(raw);
  assert.doesNotMatch(JSON.stringify(raw), /oncolog|US 5/i);
  const mri = ORADS.compute({ ...classic, modality: "mri", mri_finding: "normal" });
  const cleanMri = ORADS.compute({ modality: "mri", study_complete: "yes", mri_finding: "normal" });
  assert.match(cleanMri["O-RADS Category"] ?? "", /O-RADS MRI/);
  assert.deepEqual(mri, cleanMri);
});

const confirmationPlan = "us_classic_confirmation_plan";
const selectedPlan = "Selected confirmation plan";
const confirmationState = subtype => eligible({
  ...classic, ...post, ...size("8"), us_classic_subtype: subtype, us_classic_confidence: "typical",
  ...(subtype === "hemorrhagic" ? { us_classic_postmenopause: "early" } : { us_classic_endometrioma_exam: "initial" }),
});

function switchToSimple(state, number, diameter = "3") {
  const next = select(state, "us_lesion_number", number);
  return [
    ["us_finding", "simple_ovarian_cyst"], ["us_simple_applicability", "applicable"],
    ["us_simple_morphology", "confirmed_v2022_no_septa"], ["us_size", diameter],
  ].reduce((form, [id, value]) => select(form, id, value), next);
}

function numberedClassic(details) {
  const state = eligible({
    ...classic, ...post, us_lesion_number: "1", us_classic_subtype: "endometrioma",
    us_classic_confidence: "typical", us_classic_endometrioma_exam: "initial", us_size: "8", ...details,
  });
  return state;
}

test("the latest assessment of each lesion controls its own plan when the active number changes", () => {
  for (const us_size of ["8", "10"]) {
    const first = select(numberedClassic({ us_size }), confirmationPlan, "interval_us");
    const second = switchToSimple(first, "2");
    assert.ok(!second[confirmationPlan]);
    const report = ORADS.compute(second);
    category(report, 2);
    assert.match(report.Management, /no routine imaging/i);
    assert.ok(!report[selectedPlan]);
    const earlier = report["Separate lesion follow-up"] ?? "";
    assert.match(earlier, /lesion #1.*Endometrioma/i);
    assert.match(earlier, confirmation);
    assert.match(earlier, /selected confirmation plan: follow-up ultrasound in 2–3 months/i);
    assert.match(earlier, us_size === "10" ? /gynecologist evaluation\..*options to confirm.*once confirmed, if not surgically excised, consider follow-up ultrasound within 6 months/i : /12 months/);
    assert.doesNotMatch(earlier, us_size === "10" ? /12 months/ : /within 6 months/);

    const linked = select(select(second, "us_peritoneal_nodules", "lesion_attributed"), "us_nodule_target", "1");
    const escalated = ORADS.compute(linked);
    assert.match(escalated["Separate lesion referral"], us_size === "10" ? /lesion #1.*oncology referral/i : /specialist.*lesion #1/i);
    assert.doesNotMatch(JSON.stringify(escalated), /selected confirmation plan|12 months|within 6 months/i);
    const unresolved = ORADS.compute(select(second, "us_peritoneal_nodules", "uncertain"));
    assert.doesNotMatch(JSON.stringify(unresolved), /selected confirmation plan/i);

    const corrected = switchToSimple(second, "1", "4");
    const next = ORADS.compute(switchToSimple(corrected, "2"));
    assert.doesNotMatch(JSON.stringify(next), /endometrioma|selected confirmation plan|2–3 months/i);
    assert.match(next["Separate lesion follow-up"], /lesion #1.*simple ovarian cyst 4 cm/i);
  }
});

test("switching the active lesion preserves a conditional classic plan during peritoneal uncertainty", () => {
  const uncertain = [
    ["us_ascites", "uncertain"], ["us_ascites", "qualifying_cause_uncertain"],
    ["us_peritoneal_nodules", "uncertain"], ["us_peritoneal_nodules", "present_cause_uncertain"],
    ["us_peritoneal_nodules", "lesion_attributed"],
  ];
  for (const details of [
    { us_size: "10", us_classic_confirmation_plan: "mri" },
    { us_size: "10.01" }, { us_size: "9.99" },
    { us_classic_subtype: "dermoid", us_size: "10" }, { us_classic_subtype: "dermoid" },
    { us_classic_subtype: "hemorrhagic", us_classic_postmenopause: "early" },
    { us_classic_subtype: "paraovarian" }, { us_classic_subtype: "hydrosalpinx" },
    { us_classic_subtype: "peritoneal_inclusion" },
  ]) {
    const first = numberedClassic(details);
    const second = switchToSimple(first, "2");
    for (const [field, value] of uncertain) {
      const active = ORADS.compute(select(first, field, value));
      const report = ORADS.compute(select(second, field, value));
      const plan = report["Separate lesion conditional plan"] ?? "";
      assert.match(plan, /lesion #1/i);
      assert.ok(active["Conditional lesion plan"], value);
      assert.ok(plan.includes(active["Conditional lesion plan"]), value);
      assert.ok(plan.includes(active.Management), value);
      if (active["Morphology assessment"]) assert.ok(plan.includes(active["Morphology assessment"]));
      if (details.us_size === "10" && !details.us_classic_subtype) {
        assert.match(plan, /US 3 by lesion morphology.*peritoneal assessment confirms US 3/i);
        assert.match(plan, /gynecologist evaluation\..*options to confirm.*once confirmed, if not surgically excised, consider follow-up ultrasound within 6 months/i);
      }
      assert.doesNotMatch(plan, /selected confirmation plan|gynecologic oncology referral/i);
      assert.equal(report["Separate lesion follow-up"], undefined);
    }
  }
});

test("an earlier confirmed simple target retains its conditional management under uncertainty", () => {
  for (const [diameter, status] of [
    ["10", post], ["8", post], ["3", { us_menopausal: "uncertain_or_uterus_absent", us_simple_age: "50" }],
  ]) {
    const first = { modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst", ...status,
      us_lesion_number: "1", us_simple_morphology: "confirmed_v2022_no_septa", us_simple_applicability: "applicable",
      us_size: diameter, us_peritoneal_nodules: "none", us_ascites: "none" };
    for (const [field, value] of [["us_ascites", "qualifying_cause_uncertain"],
      ["us_peritoneal_nodules", "uncertain"], ["us_peritoneal_nodules", "lesion_attributed"]]) {
      const pendingFirst = select(first, field, value);
      const active = ORADS.compute(pendingFirst);
      const other = ORADS.compute(switchToSimple(pendingFirst, "2", "8"));
      const advice = other["Separate lesion conditional plan"] ?? "";
      assert.match(advice, /lesion #1/i);
      assert.ok(advice.includes(active["Conditional cyst plan"]), diameter);
      if (diameter === "10") {
        assert.match(advice, /US 3 by cyst morphology.*if peritoneal assessment confirms US 3.*gynecologist evaluation/i);
        assert.doesNotMatch(advice, /supported gynecologist evaluation/i);
      }
      if (diameter === "3") {
        assert.match(advice, /US 1 if a premenopausal follicle.*US 2 if postmenopausal/i);
        assert.match(advice, /confirm menopausal status/i);
      }
    }
  }
  const attributed = { modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst", ...post,
    us_lesion_number: "1", us_simple_morphology: "confirmed_v2022_no_septa", us_simple_applicability: "applicable",
    us_size: "8", us_peritoneal_nodules: "lesion_attributed", us_nodule_target: "1", us_ascites: "none" };
  const prior = ORADS.compute(switchToSimple(attributed, "2"));
  assert.match(prior["Separate lesion referral"], /specialist.*lesion #1/i);
  assert.equal(prior["Separate lesion conditional plan"], undefined);
  assert.doesNotMatch(JSON.stringify(prior), /12 months/i);
  assert.equal(prior["Separate lesion follow-up"], undefined);
});

test("separate classic plans retain their subtype, stage and choice only while applicable", () => {
  for (const [details,expected,excluded] of [
    [{ us_classic_subtype: "hemorrhagic", us_classic_postmenopause: "early", us_classic_confirmation_plan: "mri" },
      /hemorrhagic cyst.*selected confirmation plan: MRI/i, /12 months/],
    [{ us_classic_endometrioma_exam: "confirmed" }, /endometrioma.*12 months/i, /selected confirmation plan|2–3 months/i],
    [{ us_classic_subtype: "dermoid", us_size: "3" }, /dermoid cyst.*may consider.*12 months/i, /selected confirmation plan/i],
    [{ us_classic_subtype: "hydrosalpinx" }, /hydrosalpinx.*no imaging follow-up/i, /12 months/],
  ]) {
    const second = switchToSimple(numberedClassic(details), "2");
    const prior = ORADS.compute(second)["Separate lesion follow-up"] ?? "";
    assert.match(prior, expected);
    assert.doesNotMatch(prior, excluded);
  }
  const second = switchToSimple(select(numberedClassic({}), confirmationPlan, "mri"), "2");
  const changed = select(second, "us_menopausal", "premenopausal");
  assert.doesNotMatch(JSON.stringify(ORADS.compute(changed)), /selected confirmation plan|2–3 months/i);
});

test("a physician may record one confirmation option or leave the choice open", () => {
  for (const subtype of ["hemorrhagic", "endometrioma"]) {
    const state = confirmationState(subtype);
    const unselected = ORADS.compute(state);
    category(unselected, 2);
    assert.match(unselected.Management, confirmation);
    assert.equal(unselected[selectedPlan], undefined);

    for (const [value, label] of [
      ["interval_us", /follow.up ultrasound in 2[–-]3 months/i],
      ["specialist_us", /ultrasound specialist if available/i],
      ["mri", /MRI with an O-RADS MRI score/i],
    ]) {
      const report = ORADS.compute(select(state, confirmationPlan, value));
      category(report, 2);
      assert.match(report[selectedPlan], label);
      assert.equal(report.Management, unselected.Management);
    }
    assert.equal(ORADS.compute({ ...state, [confirmationPlan]: "other" })[selectedPlan], undefined);
  }
});

test("confirmation-plan selection clears when the qualifying assessment changes", () => {
  const hemorrhagic = select(confirmationState("hemorrhagic"), confirmationPlan, "mri");
  const endometrioma = select(confirmationState("endometrioma"), confirmationPlan, "specialist_us");
  const ageFallback = select({
    ...confirmationState("hemorrhagic"), us_menopausal: "uncertain_or_uterus_absent", us_simple_age: "54.99",
  }, confirmationPlan, "interval_us");

  for (const [state, field, next, restored] of [
    [hemorrhagic, "us_menopausal", "premenopausal", "postmenopausal"],
    [hemorrhagic, "us_classic_postmenopause", "late", "early"],
    [hemorrhagic, "us_classic_confidence", "suggestive", "typical"],
    [hemorrhagic, "us_classic_subtype", "dermoid", "hemorrhagic"],
    [ageFallback, "us_simple_age", "55", "54.99"],
    [endometrioma, "us_classic_endometrioma_exam", "confirmed", "initial"],
    [endometrioma, "us_size", "10", "8"],
    [endometrioma, "us_size", "", "8"],
    [endometrioma, "us_ascites", "qualifying_unexplained", "none"],
    [endometrioma, "us_peritoneal_nodules", "uncertain", "none"],
  ]) {
    const changed = select(state, field, next);
    assert.ok(!changed[confirmationPlan], field + " must clear the prior choice");
    assert.equal(ORADS.compute(changed)[selectedPlan], undefined);
    assert.equal(ORADS.compute(select(changed, field, restored))[selectedPlan], undefined);
  }
});

test("stale saved confirmation plans are ignored outside their applicable rows", () => {
  const hemorrhagic = { ...confirmationState("hemorrhagic"), [confirmationPlan]: "mri" };
  const endometrioma = { ...confirmationState("endometrioma"), [confirmationPlan]: "specialist_us" };
  const field = ORADS.fields.find(item => item.id === confirmationPlan);
  assert.ok(field?.showIf);

  for (const state of [
    { ...hemorrhagic, ...pre },
    { ...hemorrhagic, us_classic_postmenopause: "late" },
    { ...hemorrhagic, us_classic_confidence: "suggestive" },
    { ...hemorrhagic, ...size("10") },
    { ...hemorrhagic, peritoneal: "present", us_peritoneal_nodules: "uncertain" },
    { ...endometrioma, us_classic_endometrioma_exam: "confirmed" },
    { ...endometrioma, us_classic_endometrioma_exam: undefined },
    { ...endometrioma, ...size("0") },
    { ...endometrioma, modality: "mri", mri_finding: "normal" },
  ]) {
    const { [confirmationPlan]: stalePlan, ...clean } = state;
    assert.ok(stalePlan);
    assert.ok(!field.showIf(state));
    assert.deepEqual(ORADS.compute(state), ORADS.compute(clean));
  }
});

test("a technical reassessment separates changed nodule attribution from earlier advice", () => {
  const first = [
    ["modality", "us"], ["study_complete", "yes"], ["us_menopausal", "premenopausal"],
    ["us_finding", "simple_ovarian_cyst"], ["us_simple_morphology", "confirmed_v2022_no_septa"],
    ["us_simple_applicability", "applicable"], ["us_size", "10"],
    ["us_first_lesion_number", "1"], ["us_first_lesion_action", "assign_current"], ["us_ascites", "none"],
  ].reduce((values, [id, value]) => select(values, id, value), {});
  function nodules(values, source) {
    const changed = select(values, "us_peritoneal_nodules", source === "1" || source === "2" ? "lesion_attributed" : source);
    return changed.us_peritoneal_nodules === "lesion_attributed" ? select(changed, "us_nodule_target", source) : changed;
  }
  for (const previous of ["1", "unexplained"]) {
    const assessed = nodules(first, previous);
    category(ORADS.compute(assessed), 5);
    const limited = select(select(assessed, "study_complete", "us_simple_technical"), "us_simple_applicability", "technical_ovarian");
    for (const next of ["unexplained", "1", "2", "none", "other_cause", "uncertain"]) {
      const report = ORADS.compute(nodules(limited, next));
      category(report, 0);
      assert.equal(report["Documented prior referral"], undefined);
      const prior = previous === "1" ? /nodules attributed on imaging to lesion #1/i : /unexplained peritoneal nodules/i;
      if (next === previous) {
        assert.match(report["Earlier lesion referral"], prior);
        assert.equal(report["Historical recommendation"], undefined);
        continue;
      }
      assert.match(report["Historical recommendation"] ?? "", prior);
      assert.match(report["Historical recommendation"], /lesion #1.*gynecologic oncology referral/i);
      assert.doesNotMatch(report["Earlier lesion referral"] ?? "", /current finding of|oncology/i);
      if (next === "1" || next === "unexplained") {
        assert.match(report["Earlier lesion reassessment"], next === "1"
          ? /evaluate peritoneal nodules attributed on imaging to lesion #1/i
          : /evaluate unexplained peritoneal nodules/i);
      }
    }
  }
});

// US 0 is its own target assessment, even before a diagnostic morphology exists.
function enterUS(state, values) {
  return Object.entries(values).reduce((current, [id, value]) => select(current, id, value), state);
}
const clearExam = { us_ascites: "none", us_peritoneal_nodules: "none" };
const technicalStudy = { study_complete: "us_simple_technical" };
const ovarianCyst = {
  us_finding: "simple_ovarian_cyst", us_menopausal: "postmenopausal", us_simple_applicability: "applicable",
  us_simple_morphology: "confirmed_v2022_no_septa", us_size: "3",
};
const repeatImaging = /repeat ultrasound or MRI/i;

for (const site of ["ovarian", "tubal", "paraovarian", "expected_ovary"]) {
  test(`US 0 for a separate ${site} target survives selection, restoration and partial reassessment`, () => {
    const first = enterUS({}, { modality: "us", ...technicalStudy, ...clearExam, us_simple_applicability: "technical_" + site });
    category(ORADS.compute(first), 0);
    const numbered = site !== "expected_ovary";
    const sources = [first];
    if (numbered) sources.push(numberCurrent(first, "1"));
    for (const source of sources) {
      const next = source.us_lesion_number ? select(source, "us_lesion_number", "2")
        : enterUS(source, { us_first_lesion_number: "2", us_first_lesion_action: "new_target" });
      const second = enterUS(JSON.parse(JSON.stringify(next)), { study_complete: "yes", ...ovarianCyst });
      const report = ORADS.compute(second);
      category(report, 2);
      assert.equal(report["Assessed lesion number"], "2");
      assert.match(report.Management, noImaging);
      assert.doesNotMatch(report.Management, repeatImaging);
      const care = report["Separate lesion follow-up"] ?? "";
      assert.match(care, /O-RADS US 0.*repeat ultrasound or MRI/i);
      assert.match(care, source.us_lesion_number ? /lesion #1/i : site === "expected_ovary" ? /expected unseen ovary/i : /unnumbered/i);
      assert.equal(care.match(/repeat ultrasound or MRI/gi).length, 1);
      if (!source.us_lesion_number) continue;
      const reopen = select(second, "us_lesion_number", "1");
      const partial = select(reopen, "us_finding", "classic_benign");
      assert.match(JSON.stringify(ORADS.compute(partial)), repeatImaging);
      const switched = select(partial, "us_lesion_number", "3");
      assert.match(ORADS.compute(switched)["Separate lesion follow-up"] ?? "", /lesion #1.*repeat ultrasound or MRI/i);
      const reassessed = site === "ovarian" ? enterUS(reopen, ovarianCyst) : enterUS(reopen, {
        us_finding: "classic_benign", us_classic_subtype: site === "tubal" ? "hydrosalpinx" : "paraovarian",
        us_classic_confidence: "typical", us_simple_applicability: "diagnostic_adnexal",
      });
      category(ORADS.compute(reassessed), 2);
      assert.doesNotMatch(JSON.stringify(ORADS.compute(reassessed)), repeatImaging);
      assert.doesNotMatch(JSON.stringify(ORADS.compute(select(reassessed, "us_lesion_number", "3"))), repeatImaging);
    }
  });
}

test("an incomplete diagnostic edit cannot erase the prior limitation or confirmed site", () => {
  const first = numberCurrent(enterUS({}, {
    modality: "us", study_complete: "yes", ...ovarianCyst, us_size: "10", ...clearExam,
  }), "1");
  const limited = enterUS(first, { ...technicalStudy, us_simple_applicability: "technical_ovarian" });
  const partial = enterUS(limited, { study_complete: "yes", us_finding: "simple_ovarian_cyst" });
  const moved = ORADS.compute(select(partial, "us_lesion_number", "2"));
  assert.match(moved["Separate lesion follow-up"] ?? "", /lesion #1.*repeat ultrasound or MRI/i);
  assert.doesNotMatch(JSON.stringify(moved), /within 6 months/i);
  for (const source of [partial, select(first, "us_finding", "unilocular")]) {
    const different = enterUS(source, { ...technicalStudy, us_simple_applicability: "technical_tubal" });
    const report = ORADS.compute(different);
    category(report, 0);
    assert.equal(report["Assessed lesion number"], undefined);
    assert.equal(report["Earlier lesion referral"], undefined);
    assert.match(report["Separate lesion referral"] ?? "", /lesion #1/i);
  }
});

test("a tubal target retains its technical plan despite exclusion from the simple ovarian pathway", () => {
  const initial = enterUS({}, { modality: "us", study_complete: "yes", us_finding: "simple_ovarian_cyst" });
  const scoped = enterUS(select(numberCurrent(initial, "1"), "us_simple_applicability", "other_adnexal"), {
    ...technicalStudy, us_simple_applicability: "technical_tubal" });
  category(ORADS.compute(scoped), 0);
  const other = ORADS.compute(select(scoped, "us_lesion_number", "2"));
  assert.match(other["Separate lesion follow-up"] ?? "", /lesion #1.*repeat ultrasound or MRI/i);
});

test("only a definite exclusion on the same technical target retires its imaging plan", () => {
  for (const [site, exclusion] of [["ovarian", "ectopic"], ["tubal", "pid"], ["expected_ovary", "no_assessable_target"]]) {
    const unseen = site === "expected_ovary";
    const technical = enterUS({}, { modality: "us", ...technicalStudy, ...(!unseen && { us_lesion_number: "1" }),
      us_simple_applicability: "technical_" + site });
    category(ORADS.compute(technical), 0);
    const excluded = select(technical, "us_simple_applicability", exclusion);
    const report = ORADS.compute(excluded);
    assert.match(JSON.stringify(report), /not applicable/i);
    assert.doesNotMatch(JSON.stringify(report), repeatImaging);
    const second = unseen ? enterUS(excluded, { us_first_lesion_number: "2", us_first_lesion_action: "new_target" })
      : select(excluded, "us_lesion_number", "2");
    assert.doesNotMatch(JSON.stringify(ORADS.compute(second)), repeatImaging);
    const uncertain = select(technical, "us_simple_applicability", "uncertain");
    assert.match(JSON.stringify(ORADS.compute(uncertain)), repeatImaging);
    if (unseen) continue;
    const unrelated = enterUS(technical, { us_lesion_number: "2", us_simple_applicability: exclusion });
    assert.match(ORADS.compute(unrelated)["Separate lesion follow-up"] ?? "", /lesion #1.*repeat ultrasound or MRI/i);
  }
});

test("switching an eligible technical site cannot silently renumber the first target", () => {
  const limited = enterUS({}, { modality: "us", ...technicalStudy, us_lesion_number: "1",
    us_simple_applicability: "technical_tubal", ...clearExam });
  const ovarian = select(limited, "us_simple_applicability", "technical_ovarian");
  assert.equal(ORADS.compute(ovarian)["Assessed lesion number"], undefined);
  const diagnostic = enterUS(numberCurrent(ovarian, "2"), { study_complete: "yes", ...ovarianCyst });
  const report = ORADS.compute(diagnostic);
  category(report, 2);
  assert.match(report["Separate lesion follow-up"] ?? "", /lesion #1.*tubal.*repeat ultrasound or MRI/i);
  assert.doesNotMatch(report["Separate lesion follow-up"], /lesion #2/);
});

test("a retained technical number cannot be assigned to another lesion", () => {
  const first = enterUS({}, { modality: "us", ...technicalStudy, us_lesion_number: "1", us_simple_applicability: "technical_tubal" });
  const other = enterUS(first, { us_lesion_number: "", study_complete: "yes", ...ovarianCyst, us_first_lesion_number: "1" });
  const action = ORADS.fields.find(field => field.id === "us_first_lesion_action");
  assert.equal(action.opts.find(o => o.value === "assign_current").showIf(other), false);
  assert.match(ORADS.compute(other)["Separate lesion follow-up"] ?? "", /lesion #1.*repeat ultrasound or MRI/i);
});

test("only confirmed diagnostic visualization of the identified ovary resolves that US 0", () => {
  const unseen = enterUS({}, { modality: "us", ...technicalStudy, us_simple_applicability: "technical_expected_ovary", ...clearExam });
  const diagnostic = select(unseen, "study_complete", "yes");
  for (const linked of ["", "different_target", "same_ovary"]) {
    const chosen = linked ? select(diagnostic, "us_expected_ovary_link", linked) : diagnostic;
    const draft = select(chosen, "us_finding", "simple_ovarian_cyst");
    assert.match(JSON.stringify(ORADS.compute(draft)), repeatImaging);
    const complete = enterUS(chosen, ovarianCyst);
    for (const state of [complete, numberCurrent(complete, "1")]) {
      const report = ORADS.compute(state);
      category(report, 2);
      assert.match(report.Management, noImaging);
      const next = enterUS(state, state.us_lesion_number ? { us_lesion_number: "2" }
        : { us_first_lesion_number: "2", us_first_lesion_action: "new_target" });
      for (const result of [report, ORADS.compute(JSON.parse(JSON.stringify(next)))]) {
        assert.equal(repeatImaging.test(JSON.stringify(result)), linked !== "same_ovary");
      }
    }
  }
  const confirmedSame = select(diagnostic, "us_expected_ovary_link", "same_ovary");
  const reassessed = enterUS(confirmedSame, ovarianCyst);
  const resized = select(reassessed, "us_size", "4");
  assert.match(JSON.stringify(ORADS.compute(resized)), repeatImaging);
  const relinked = select(resized, "us_simple_morphology", "confirmed_v2022_no_septa");
  assert.doesNotMatch(JSON.stringify(ORADS.compute(relinked)), repeatImaging);
  const corrected = select(relinked, "us_expected_ovary_link", "different_target");
  const switched = enterUS(corrected, { us_first_lesion_number: "2", us_first_lesion_action: "new_target" });
  for (const state of [corrected, switched]) assert.match(JSON.stringify(ORADS.compute(state)), repeatImaging);
  const changed = enterUS(confirmedSame, { us_finding: "classic_benign", us_classic_subtype: "hydrosalpinx",
    us_classic_confidence: "typical", us_simple_applicability: "diagnostic_adnexal" });
  assert.match(JSON.stringify(ORADS.compute(changed)), repeatImaging);
  const other = enterUS(confirmedSame, { us_finding: "simple_ovarian_cyst", us_first_lesion_number: "2", us_first_lesion_action: "new_target" });
  assert.match(JSON.stringify(ORADS.compute(enterUS(other, ovarianCyst))), repeatImaging);
});

test("editing the classic finding preserves the reason for prior high-risk advice while current grading is pending", () => {
  for (const subtype of ["hemorrhagic", "dermoid", "endometrioma"]) {
    const original = classicWithAscites(subtype, true);
    for (const state of [original, numberCurrent(original, "1")]) {
      for (const findings of [
        { us_ascites: "qualifying_unexplained", us_peritoneal_nodules: "none" },
        { us_ascites: "none", us_peritoneal_nodules: "unexplained" },
      ]) {
        const source = { ...state, ...findings };
        category(ORADS.compute(source), 5);
        for (const [id, value] of [
          ["us_classic_confidence", "suggestive"], ["us_classic_confidence", "atypical"],
          ["us_classic_subtype", subtype === "dermoid" ? "endometrioma" : "dermoid"],
          ["us_size", ""],
        ]) {
          const edited = select(source, id, value);
          const report = ORADS.compute(edited);
          pending(report);
          assert.equal(report["Documented prior referral"], undefined);
          const earlier = report["Earlier lesion referral"] ?? "";
          assert.match(earlier, /oncology referral and protocol imaging.*historical advice/i, id);
          assert.match(earlier, findings.us_ascites === "none" ? /nodules/i : /ascites/i);
          assert.match(report.Management, /promptly.*if reassessment confirms O-RADS US 3–5 morphology.*refer.*oncology protocol/i);
          const clear = ORADS.compute({ ...edited, ...clearExam });
          assert.doesNotMatch(clear.Management, /oncology protocol/i);
          if (!state.us_lesion_number) continue;
          const other = ORADS.compute(select(edited, "us_lesion_number", "2"));
          assert.match(other["Separate lesion referral"] ?? "", /lesion #1.*oncology referral and protocol imaging.*historical advice/i);
        }
      }
    }
  }
});

test("changing a classic subtype is not evidence of a separate lesion", () => {
  const first = classicWithAscites("dermoid", true);
  for (const subtype of ["hydrosalpinx", "paraovarian", "peritoneal_inclusion"]) {
    const corrected = enterUS(first, { us_classic_subtype: subtype, us_classic_confidence: "typical" });
    const atypical = select(corrected, "us_classic_confidence", "atypical");
    for (const state of [corrected, atypical]) {
      const result = ORADS.compute(state);
      assert.equal(result["Separate lesion referral"], undefined, subtype);
      assert.match(result["Earlier lesion referral"] ?? "", /oncology referral and protocol imaging.*historical advice/i, subtype);
    }
  }
});

function classicWithAscites(subtype, ovarian) {
  const values = [
    ["modality", "us"], ["study_complete", "yes"], ["us_menopausal", "premenopausal"],
    ["us_finding", "classic_benign"], ["us_classic_subtype", subtype], ["us_classic_confidence", "typical"],
    ...(ovarian ? [["us_size", "10"]] : []), ["us_simple_applicability", "diagnostic_adnexal"],
    ["us_ascites", "qualifying_unexplained"], ["us_peritoneal_nodules", "none"],
  ];
  return values.reduce((state, [id, value]) => select(state, id, value), {});
}

function numberCurrent(state, number) {
  const staged = select(state, "us_first_lesion_number", number);
  return select(staged, "us_first_lesion_action", "assign_current");
}

for (const [subtype, site] of [
  ["hemorrhagic", "ovarian"], ["dermoid", "ovarian"], ["endometrioma", "ovarian"],
  ["hydrosalpinx", "tubal"], ["paraovarian", "paraovarian"], ["peritoneal_inclusion", "peritoneal"],
]) {
  test(subtype + " history belongs only to the compatible technical target", () => {
    const ovarian = site === "ovarian";
    const first = classicWithAscites(subtype, ovarian);
    category(ORADS.compute(first), ovarian ? 5 : 2);
    const limited = select(first, "study_complete", "us_simple_technical");
    for (const target of ["ovarian", "paraovarian", "tubal", "expected_ovary"]) {
      const same = site === target;
      const selected = select(limited, "us_simple_applicability", "technical_" + target);
      const states = [selected];
      if (target !== "expected_ovary") states.push(numberCurrent(selected, "2"));
      for (const state of states) {
        const current = ORADS.compute(state);
        category(current, 0);
        assert.match(current.Management, /repeat ultrasound or MRI/i);
        assert.equal(current["Assessed lesion number"], state === selected ? undefined : "2", target);
        assert.equal(current["Documented prior referral"], undefined);
        assert.equal(Boolean(current["Earlier lesion assessment"]), same, target);
        if (state !== selected) {
          const prior = state.us_prior_lesion_findings.at(-1);
          assert.equal(prior.lesion, same ? 2 : null, target);
        }
        if (!ovarian) continue;
        const correct = same ? "Earlier lesion referral" : "Separate lesion referral";
        const incorrect = same ? "Separate lesion referral" : "Earlier lesion referral";
        assert.match(current[correct] ?? "", /gynecologic oncology referral and protocol imaging/i, target);
        assert.equal(current[incorrect], undefined, target);
        if (!same) {
          assert.match(current[correct], /earlier unnumbered lesion.*10 cm/i);
          assert.doesNotMatch(current[correct], /lesion #2|this lesion/i);
        }
      }
    }
  });
}

test("numbered and restored classic histories keep their original ovarian identity", () => {
  const first = classicWithAscites("endometrioma", true);
  for (const source of [first, numberCurrent(first, "1")]) {
    const limited = select(source, "study_complete", "us_simple_technical");
    const numbered = Boolean(source.us_lesion_number);
    const saved = limited.us_prior_lesion_findings.at(-1);
    const restored = { ...limited, us_technical_target_kind: "lesion",
      us_prior_lesion_findings: [{ ...saved, anatomy: "lesion" }] };
    for (const state of [limited, restored]) {
      for (const kind of ["technical_tubal", "technical_paraovarian"]) {
        const distinct = select(state, "us_simple_applicability", kind);
        const assigned = numberCurrent(distinct, "2");
        for (const target of [distinct, assigned]) {
          const report = ORADS.compute(target);
          category(report, 0);
          assert.equal(report["Assessed lesion number"], target === distinct ? undefined : "2");
          assert.equal(report["Earlier lesion referral"], undefined);
          assert.match(report["Separate lesion referral"] ?? "", numbered ? /lesion #1/i : /earlier unnumbered lesion/i);
          assert.match(report["Separate lesion referral"], /endometrioma.*10 cm.*oncology referral/i);
        }
      }
    }
    const same = select(limited, "us_simple_applicability", "technical_ovarian");
    const retained = ORADS.compute(same);
    assert.equal(retained["Assessed lesion number"], numbered ? "1" : undefined);
    assert.match(retained["Earlier lesion referral"], /oncology referral/i);
    assert.equal(retained["Separate lesion referral"], undefined);
  }
});

test("a confirmed numbered simple ovarian cyst cannot be reassigned by changing technical site", () => {
  const first = { modality: "us", study_complete: "yes", ...pre, us_lesion_number: "1",
    us_finding: "simple_ovarian_cyst", us_simple_morphology: "confirmed_v2022_no_septa",
    us_simple_applicability: "applicable", ...size("10"), us_ascites: "qualifying_unexplained",
    us_peritoneal_nodules: "none" };
  category(ORADS.compute(first), 5);
  const limited = select(first, "study_complete", "us_simple_technical");
  for (const site of ["technical_paraovarian", "technical_tubal"]) {
    const other = select(limited, "us_simple_applicability", site);
    for (const state of [other, numberCurrent(other, "2")]) {
      const report = ORADS.compute(state);
      category(report, 0);
      assert.match(report.Management, /repeat ultrasound or MRI/i);
      assert.match(report["Separate lesion referral"], /lesion #1.*oncology referral/i);
      assert.equal(report["Earlier lesion referral"], undefined);
    }
  }
  const current = ORADS.compute(select(limited, "us_simple_applicability", "technical_ovarian"));
  assert.equal(current["Assessed lesion number"], "1");
  assert.match(current["Earlier lesion referral"], /oncology referral/i);
});

function unverifiedObservation(report) {
  assert.match(report["Earlier combined finding review"] ?? "", /unverified.*clarify.*attribution/i);
  assert.equal(report["Legacy high-risk alert"], undefined);
  assert.equal(report["Documented prior referral"], undefined);
  assert.doesNotMatch(JSON.stringify(report), /US 5|oncolog/i);
}

function pendingObservation(report) {
  pending(report);
  unverifiedObservation(report);
}

test("uncalculated combined entries and documented referrals have independent evidence", () => {
  for (const fluid of ["nonqualifying", "qualifying_other_cause"]) {
    const state = eligible({ ...fromLegacyExam(), ...pre, us_classic_subtype: "dermoid",
      us_classic_confidence: "typical", us_size: "8", us_ascites: fluid, us_peritoneal_nodules: "uncertain" });
    const raw = ORADS.compute(state);
    pendingObservation(raw);
    const reason = select(state, "us_prior_referral_reason", "ascites");
    for (const target of ["", "0", "4.5", "not a lesion"]) {
      const incomplete = ORADS.compute({ ...reason, us_prior_referral_target: target });
      assert.match(incomplete["Documented prior referral"], /verify.*lesion number/i);
      assert.doesNotMatch(incomplete["Documented prior referral"], /lesion #/i);
      assert.equal(incomplete.Management, raw.Management);
    }
    const documented = select(reason, "us_prior_referral_target", "4");
    const history = ORADS.compute(documented);
    const label = history["Documented prior referral"];
    assert.match(label, /gynecologic oncolog.*ascites.*lesion #4/i);
    const { ["Documented prior referral"]: prior, ...current } = history;
    assert.equal(prior, label);
    assert.deepEqual(current, raw);
    const changed = select(documented, "us_prior_referral_reason", "nodules");
    assert.ok(!changed.us_prior_referral_target);
    assert.match(ORADS.compute(changed)["Documented prior referral"], /nodules.*verify.*lesion number/i);
    const corrected = select(documented, "us_peritoneal_nodules", "none");
    const reviewed = ORADS.compute(corrected);
    category(reviewed, 2);
    assert.equal(reviewed["Documented prior referral"], label);
    assert.doesNotMatch(reviewed.Management, /oncolog/i);
    const reclassified = select(corrected, "us_finding", "simple_ovarian_cyst");
    const limited = select(documented, "study_complete", "us_simple_technical");
    for (const revision of [limited, reclassified, { ...documented, us_lesion_number: "2" }]) {
      assert.equal(ORADS.compute(revision)["Documented prior referral"], label);
    }
    const reset = select(documented, "modality", "mri");
    assert.ok(!reset.us_prior_referral_reason && !reset.us_prior_referral_target);
    assert.deepEqual(ORADS.compute(select(documented, "us_prior_referral_reason", "none")), raw);
    const currentHigh = eligible(select(select(corrected, "us_size", "10"), "us_ascites", "qualifying_unexplained"));
    const indicated = ORADS.compute(currentHigh);
    category(indicated, 5);
    assert.match(indicated.Management, /oncolog/i);
    assert.equal(indicated["Documented prior referral"], label);
  }
});

test("a combined positive answer stays provisional when the classic US finding changes on the same exam", () => {
  const dermoid = { ...classic, ...pre, us_classic_subtype: "dermoid", us_classic_confidence: "typical", us_size: "8" };
  const observed = { ...fromLegacyExam(), ...dermoid };
  pendingObservation(ORADS.compute(observed));

  for (const finding of ["normal", "unilocular", "multilocular", "solid"]) {
    const revised = select(observed, "us_finding", finding);
    const report = ORADS.compute(revised);
    assert.equal(revised.us_size, "");
    assert.doesNotMatch(report.Lesion ?? "", /8 cm/);
    pendingObservation(report);
    pendingObservation(ORADS.compute(select(revised, "us_finding", "classic_benign")));
  }
});

test("a positive combined observation remains reviewable across every entry to scoped ultrasound", () => {
  const original = select({ ...classic, ...post, us_finding: "unilocular" }, "peritoneal", "present");
  const limited = select(original, "study_complete", "us_simple_technical");
  const routes = [original, select(original, "us_finding", "simple_ovarian_cyst"),
    select(original, "us_finding", "normal")];
  unverifiedObservation(ORADS.compute(routes[2]));
  for (const site of ["ovarian", "expected_ovary", "tubal", "paraovarian"]) {
    const target = select(limited, "us_simple_applicability", "technical_" + site);
    const report = ORADS.compute(target);
    category(report, 0);
    unverifiedObservation(report);
    routes.push(select(target, "study_complete", "yes"));
  }
  for (const start of routes) {
    const state = [
      ["us_finding", "classic_benign"], ["us_classic_subtype", "hemorrhagic"],
      ["us_classic_confidence", "typical"], ["us_size", "8"], ["us_classic_postmenopause", "early"],
      ["us_simple_applicability", "diagnostic_adnexal"], ["us_ascites", "none"],
    ].reduce((values, [id, value]) => select(values, id, value), start);
    pendingObservation(ORADS.compute(state));
    const cleared = select(state, "us_peritoneal_nodules", "none");
    const selected = select(cleared, confirmationPlan, "mri");
    const current = ORADS.compute(selected);
    category(current, 2);
    assert.match(current[selectedPlan], /MRI/);
    assert.match(current["Earlier combined finding review"], /corrected/i);
    assert.equal(current["Documented prior referral"], undefined);
    const explicit = select(select(selected, "us_prior_referral_reason", "ascites"), "us_prior_referral_target", "4");
    const { ["Documented prior referral"]: referral, ...unchanged } = ORADS.compute(explicit);
    assert.match(referral, /ascites.*lesion #4/i);
    assert.deepEqual(unchanged, current);
  }
});

test("restoring a scoped combined entry requires separate review and preserves an applicable selection", () => {
  const base = confirmationState("hemorrhagic");
  for (const entry of [{ peritoneal: "present" }, { peritoneal: "yes" }, { us_peritoneal: "present" },
    { us_peritoneal: "yes" }, { us_peritoneal: "us_unexplained_ascites_or_nodules" }]) {
    const restored = { ...base, ...entry };
    const selected = select(restored, confirmationPlan, "specialist_us");
    const report = ORADS.compute(selected);
    category(report, 2);
    assert.match(report[selectedPlan], /specialist/i);
    assert.match(report["Earlier combined finding review"], /corrected/i);
    const documented = select(select(selected, "us_prior_referral_reason", "nodules"), "us_prior_referral_target", "1");
    assert.match(ORADS.compute(documented)["Documented prior referral"], /nodules.*lesion #1/i);
    const changed = select(documented, "us_ascites", "qualifying_unexplained");
    assert.equal(ORADS.compute(changed)[selectedPlan], undefined);
  }
  for (const history of ["none", "other_cause"]) {
    assert.equal(ORADS.compute({ ...base, us_peritoneal: history })["Earlier combined finding review"], undefined);
  }
});

test("a fresh legacy US exam keeps its existing risk behavior until the classic pathway is used", () => {
  const fresh = select({ ...classic, us_finding: "unilocular" }, "peritoneal", "present");
  const legacy = ORADS.compute(fresh);
  category(legacy, 5);
  assert.match(legacy["Malignancy Risk"], /≥50%/);
  assert.equal(legacy["Legacy high-risk alert"], undefined);

  const enteredClassic = select(fresh, "us_finding", "classic_benign");
  pendingObservation(ORADS.compute(enteredClassic));
  const returned = select(enteredClassic, "us_finding", "unilocular");
  pendingObservation(ORADS.compute(returned));

  const partlyReviewed = select(returned, "us_ascites", "none");
  pendingObservation(ORADS.compute(partlyReviewed));

  const reviewed = select(partlyReviewed, "us_peritoneal_nodules", "none");
  const corrected = ORADS.compute(reviewed);
  assert.equal(corrected["Legacy high-risk alert"], undefined);
  assert.doesNotMatch(corrected["O-RADS Category"] ?? "", /US 5/);
  assert.doesNotMatch(corrected.Management, /referral to gynecologic oncologist/i);
});

test("separate reassessment distinguishes an unresolved combined answer from established separate causes", () => {
  const observed = fromLegacyExam();
  const revised = select(observed, "us_finding", "normal");
  const otherFluidCause = select(revised, "us_ascites", "qualifying_other_cause");
  const nodulesUncertain = select(otherFluidCause, "us_peritoneal_nodules", "uncertain");
  const unresolved = ORADS.compute(nodulesUncertain);
  pendingObservation(unresolved);
  assert.doesNotMatch(unresolved["Peritoneal findings"], /supersede|corrected/i);

  const separateCauses = select(otherFluidCause, "us_peritoneal_nodules", "other_cause");
  const report = ORADS.compute(separateCauses);
  assert.equal(report["Legacy high-risk alert"], undefined);
  assert.doesNotMatch(report["O-RADS Category"] ?? "", /US 5/);
  assert.match(report["Peritoneal findings"] ?? "", /ascites.*separate cause.*nodules.*separate cause/i);
});

test("classic history on a simple cyst requires the usual separate peritoneal assessment", () => {
  const observed = fromLegacyExam();
  const simple = select(observed, "us_finding", "simple_ovarian_cyst");
  const confirmed = select(select(select(simple, "us_simple_applicability", "applicable"),
    "us_simple_morphology", "confirmed_v2022_no_septa"), "us_size", "8");
  const incomplete = ORADS.compute(confirmed);
  pending(incomplete);

  const premenopausal = select(confirmed, "us_menopausal", "premenopausal");
  const resolved = select(select(premenopausal, "us_ascites", "none"), "us_peritoneal_nodules", "none");
  const report = ORADS.compute(resolved);
  category(report, 2);
  assert.match(report.Management, /ultrasound.*12 months/i);
  assert.equal(report["Legacy high-risk alert"], undefined);

  const uncertainFluid = ORADS.compute(select(resolved, "us_ascites", "uncertain"));
  category(uncertainFluid, 2);
  assert.match(uncertainFluid["Conditional cyst plan"], /12 months/i);
  unverifiedObservation(uncertainFluid);

  const large = select(resolved, "us_size", "10");
  const confirmedLarge = select(select(large, "us_simple_applicability", "applicable"),
    "us_simple_morphology", "confirmed_v2022_no_septa");
  category(ORADS.compute(confirmedLarge), 3);
  const qualifyingAscites = ORADS.compute(select(confirmedLarge, "us_ascites", "qualifying_unexplained"));
  category(qualifyingAscites, 5);
  assert.match(qualifyingAscites.Management, /oncolog/i);
});

test("technical reassessment retains the same examination's unresolved peritoneal observation", () => {
  const observed = fromLegacyExam();
  const limited = select(observed, "study_complete", "us_simple_technical");
  const reopened = select(limited, "study_complete", "yes");
  for (const state of [limited, reopened, select(reopened, "us_finding", "normal")]) {
    pendingObservation(ORADS.compute(state));
  }

  const technicalOvary = select(limited, "us_simple_applicability", "technical_ovarian");
  const incomplete = ORADS.compute(technicalOvary);
  category(incomplete, 0);
  unverifiedObservation(incomplete);
});

test("a modality change starts without the previous US exam alert and new MRI findings retain legacy scoring", () => {
  const observed = fromLegacyExam();
  const revised = select(observed, "us_finding", "normal");
  const switched = select(revised, "modality", "mri");
  const assess = select(select(switched, "study_complete", "yes"), "mri_finding", "solid_enhancing");

  assert.ok(!assess.peritoneal);
  const mri = ORADS.compute(select(assess, "peritoneal", "present"));
  assert.deepEqual(mri, ORADS.compute({
    modality: "mri", study_complete: "yes", mri_finding: "solid_enhancing", peritoneal: "present",
  }));
  assert.match(mri["O-RADS Category"], /O-RADS MRI 5/);
  assert.equal(mri["Legacy high-risk alert"], undefined);

  const freshUs = select(select(assess, "modality", "us"), "us_finding", "unilocular");
  const newPositive = ORADS.compute(select(freshUs, "peritoneal", "present"));
  category(newPositive, 5);
  assert.equal(newPositive["Legacy high-risk alert"], undefined);
});
