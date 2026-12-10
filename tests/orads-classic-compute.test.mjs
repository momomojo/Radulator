import assert from "node:assert/strict";
import test from "node:test";
import { ORADS } from "../src/components/calculators/ORADS.jsx";

const classic = { modality: "us", study_complete: "yes", us_finding: "classic_benign" };
const pre = { us_menopausal: "premenopausal" };
const post = { us_menopausal: "postmenopausal" };
const size = us_size => ({ us_size });
const evaluate = (us_classic_subtype, details = {}) => ORADS.compute({
  ...classic, us_classic_subtype, us_classic_confidence: "typical", ...details,
});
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
  state = select(state, "us_size", "8");
  category(ORADS.compute(state), 2);

  state = select(state, "us_classic_subtype", "endometrioma");
  assert.ok(!state.us_classic_confidence);
  pending(ORADS.compute(state));

  state = select(state, "us_finding", "unilocular");
  state = select(state, "us_finding", "classic_benign");
  assert.ok(!state.us_classic_subtype);
  pending(ORADS.compute(state));
});

test("untyped classic morphology preserves the pre-existing high-risk and MRI routes", () => {
  const high = ORADS.compute({ ...classic, peritoneal: "present" });
  pending(high);
  assert.match(high["Legacy high-risk alert"], /O-RADS US 5 - High Risk/);
  assert.match(high.Management, /oncolog/i);
  const mri = ORADS.compute({ ...classic, modality: "mri", mri_finding: "normal" });
  const cleanMri = ORADS.compute({ modality: "mri", study_complete: "yes", mri_finding: "normal" });
  assert.match(cleanMri["O-RADS Category"] ?? "", /O-RADS MRI/);
  assert.deepEqual(mri, cleanMri);
});

const confirmationPlan = "us_classic_confirmation_plan";
const selectedPlan = "Selected confirmation plan";
const confirmationState = subtype => ({
  ...classic, ...post, ...size("8"), us_classic_subtype: subtype, us_classic_confidence: "typical",
  ...(subtype === "hemorrhagic" ? { us_classic_postmenopause: "early" } : { us_classic_endometrioma_exam: "initial" }),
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
    { ...hemorrhagic, peritoneal: "present" },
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
