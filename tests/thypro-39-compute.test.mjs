import test from "node:test";
import assert from "node:assert/strict";
import { ThyPRO39 } from "../src/components/calculators/ThyPRO39.jsx";

const { compute, fields } = ThyPRO39;
const single = { assessment_mode: "scores" };
const paired = { assessment_mode: "compare", source_checked: "yes" };

test("retired raw response records cannot be interpreted as calculated scores", () => {
  for (const assessment_mode of [undefined, "", "single", "delta", "other"]) {
    const result = compute({ assessment_mode, gs1: "2", composite: "50" });
    assert.deepEqual(Object.keys(result), ["Error"]);
  }
  assert.ok(compute({ ...single, gs1: "2", gs2: "2", gs3: "2" }).Error);
  assert.ok(
    compute({ ...paired, source_checked: "", b_goiter: "37", f_goiter: "20" })
      .Error,
  );
});

test("reported values are transcribed independently, with no inferred composite or severity", () => {
  const result = compute({
    ...single,
    goiter: "37",
    tiredness: 50,
    b_composite: 100,
    f_composite: 0,
  });
  assert.equal(result._severity, "info");
  assert.equal(result["Goiter Symptoms"], "37 / 100");
  assert.equal(result.Tiredness, "50 / 100");
  assert.ok(!("Composite Score" in result));
  assert.doesNotMatch(
    JSON.stringify(result),
    /improved|worsened|very high|moderate|stable|no meaningful change/i,
  );
});

test("each of 14 reported measures permits the endpoints and matched changes only", () => {
  const measureIds = fields
    .filter((f) => f.id.startsWith("b_"))
    .map((f) => f.id.slice(2));
  assert.equal(measureIds.length, 14);
  for (const id of measureIds) {
    const result = compute({
      ...paired,
      ["b_" + id]: 100,
      ["f_" + id]: 0,
      composite: 75,
    });
    assert.match(Object.values(result)[0], /100 → 0.*-100 points/);
    assert.ok(
      compute({ ...paired, ["b_" + id]: 55, ["f_" + id]: "", b_goiter: 20 })
        .Error,
    );
    assert.ok(compute({ ...paired, ["f_" + id]: 25 }).Error);
  }
});

test("partial pairs, malformed entries and out-of-range values block reporting", () => {
  for (const invalid of [
    -1,
    100.0001,
    "1e2",
    "3.5cm",
    "  ",
    true,
    [],
    Infinity,
    NaN,
    "0.00001",
  ]) {
    assert.ok(compute({ ...single, goiter: 37, composite: invalid }).Error);
    assert.ok(
      compute({ ...paired, b_composite: invalid, f_composite: 75 }).Error,
    );
  }
  assert.ok(
    compute({ ...paired, b_goiter: 10, f_goiter: 20, b_composite: 0 }).Error,
  );
});

test("differences use follow-up minus baseline without binary rounding or clinical cutoffs", () => {
  for (const [base, follow, change] of [
    [50, 44, "-6"],
    [50, 56, "+6"],
    [50, 50, "0"],
    [0.1, 0.3, "+0.2"],
    [1.0001, 1, "-0.0001"],
  ]) {
    const result = compute({
      ...paired,
      b_composite: base,
      f_composite: follow,
    });
    assert.match(
      result["Composite Score"],
      new RegExp("\\(" + change.replace("+", "\\+") + " points\\)"),
    );
    assert.doesNotMatch(
      JSON.stringify(result),
      /improved|worsened|very high|moderate|stable|no meaningful change/i,
    );
  }
});

const decode = (result) =>
  decodeURIComponent(result["Download CSV"].match(/charset=utf-8,([^"]+)/)[1]);
const upload = async (text) => {
  const updates = {};
  const file = new File([text], "scores.csv");
  const status = await fields
    .find((f) => f.id === "import_baseline")
    .onImport(file, (patch) => Object.assign(updates, patch));
  return { status, updates };
};
test("CSV round-trip retains zeros, exact precision and blanks, never follow-ups or source confirmation", async () => {
  const csv = decode(
    compute({ ...single, composite: 50, goiter: 0, anxiety: "8.1234" }),
  );
  const { status, updates } = await upload(csv.replaceAll("\n", "\r\n"));
  assert.ok(status.success);
  assert.equal(updates.b_goiter, "0");
  assert.equal(updates.b_composite, "50");
  assert.equal(updates.b_anxiety, "8.1234");
  assert.equal(updates.b_tiredness, "");
  assert.equal(updates.f_composite, "");
  assert.equal(updates.source_checked, "");
});

test("reject old exports, extra rows, altered headers, invalid scores and paired exports", async () => {
  const csv = decode(compute({ ...single, goiter: 37 }));
  for (const data of [
    "Date,Mode,gs1,gs2,gs3\n2026-11-01,Single,2,2,2",
    csv + "\n0,1",
    csv.replace("goiter", "anxiety"),
    csv.replace("37", "37bad"),
    csv.replace("37", "=1+1"),
    csv.replace("37", ""),
    decode(compute({ ...paired, b_composite: 0, f_composite: 12 })),
  ]) {
    const { status, updates } = await upload(data);
    assert.equal(status.success, false);
    assert.deepEqual(updates, { source_checked: "" });
  }
});
