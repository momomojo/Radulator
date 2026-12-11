import assert from "node:assert/strict";
import test from "node:test";
import { verifyOrRefresh } from "../verify-fleischner-source-reuse.mjs";

const candidate = "1".repeat(40);
const previous = "2".repeat(40);
function scenario(overrides = {}) {
  const log = [];
  let refreshes = 0;
  const execute = () => verifyOrRefresh({
    root: ".", head: candidate, log: line => log.push(line),
    historical: () => ({ historicalHead: previous, runId: 123, sourceJobId: 456, artifactDigest: "sha256:example" }),
    checkInputs: async () => ({ eligible: true, head: candidate, historicalHead: previous, executedVectors: 113 }),
    corroborate: async () => {}, fresh: () => { refreshes++; return 7; }, ...overrides,
  });
  return { execute, log, refreshes: () => refreshes };
}

test("successful result distinguishes the current cases from the signed historical source job", async () => {
  const run = scenario();
  assert.equal(await run.execute(), 0);
  assert.equal(run.refreshes(), 0);
  const evidence = JSON.parse(run.log[0]);
  assert.equal(evidence.source_acquisition, "historical-signed");
  assert.equal(evidence.current_head, candidate);
  assert.equal(evidence.historical_head, previous);
  assert.equal(evidence.current_vectors, 113);
  assert.match(run.log.at(-1), /job 456/);
});

test("missing evidence, switched historical identity, mismatched head and ineligible inputs preserve live exit status", async () => {
  for (const overrides of [
    { historical() { throw new Error("signature mismatch"); } },
    ...[{ eligible: false, reason: "fixture changed" }, { eligible: true, historicalHead: candidate, head: candidate },
      { eligible: true, historicalHead: previous, head: previous }].map(value => ({ checkInputs: () => value })),
  ]) {
    const run = scenario(overrides);
    assert.equal(await run.execute(), 7);
    assert.equal(run.refreshes(), 1);
  }
});

test("missing or failed current guideline verification cannot return success", async () => {
  for (const corroborate of [undefined, async () => { throw new Error("drift"); }]) {
    const run = scenario({ corroborate });
    await assert.rejects(run.execute(), /corroborate|drift/);
    assert.equal(run.log.length, 0);
    assert.equal(run.refreshes(), 0);
  }
});

test("a failing current clinical assertion fails the job", async () => {
  const run = scenario({ checkInputs() { throw new Error("management vector mismatch"); } });
  await assert.rejects(run.execute(), /management vector mismatch/);
  assert.equal(run.refreshes(), 0);
});

test("the current checkout passes every Fleischner fixture case", async () => {
  await import("../register-jsx-loader.mjs");
  const { Fleischner } = await import("../../src/components/calculators/Fleischner.jsx");
  const { readFileSync } = await import("node:fs");
  const { assertFixtureExpectation } = await import("../audit-fleischner-primary-source.mjs");
  const fixture = JSON.parse(readFileSync(new URL("../../tests/fixtures/compute/fleischner.json", import.meta.url)));
  assert.equal(fixture.calculatorId, Fleischner.id);
  assert.ok(fixture.cases.length > 0);
  for (const { id, inputs, expect } of fixture.cases) {
    assertFixtureExpectation(Fleischner.compute({ ...inputs }), expect, id);
  }
});
