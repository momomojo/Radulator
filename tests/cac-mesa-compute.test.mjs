import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CACMesa } from "../src/components/calculators/CACMesa.jsx";
import { MESA_OBSERVED_PERCENTILES } from "../src/data/mesaObservedPercentiles.js";

// Synthetic lookups on 2026-12-19 UTC at https://tools.mesa-nhlbi.org/Calcium/input.aspx
// Enter group, sex, age and score. Read the observed percentile separately from
// the four reference scores for the 25th, 50th, 75th and 90th percentiles.
const observations = [
  ["black", "female", 58, 1, 75, 0, 0, 1, 52],
  ["black", "female", 59, 1, 73, 0, 0, 2, 62],
  ["black", "female", 59, 2, 74, 0, 0, 2, 62],
  ["black", "female", 59, 3, 75, 0, 0, 2, 62],
  ["black", "male", 49, 1, 74, 0, 0, 1, 38],
  ["black", "male", 49, 2, 76, 0, 0, 1, 38],
  ["black", "male", 50, 2, 74, 0, 0, 2, 45],
  ["black", "male", 65, 94, 74, 0, 8, 95, 330],
  ["chinese", "female", 54, 1, 75, 0, 0, 1, 38],
  ["chinese", "female", 55, 2, 74, 0, 0, 2, 47],
  ["chinese", "female", 74, 95, 74, 0, 13, 96, 300],
  ["chinese", "male", 45, 3, 75, 0, 0, 3, 50],
  ["hispanic", "female", 59, 1, 75, 0, 0, 1, 41],
  ["hispanic", "female", 60, 2, 74, 0, 0, 2, 50],
  ["hispanic", "male", 46, 1, 75, 0, 0, 1, 50],
  ["hispanic", "male", 47, 2, 74, 0, 0, 2, 59],
  ["white", "female", 55, 1, 74, 0, 0, 1, 38],
  ["white", "female", 55, 2, 76, 0, 0, 1, 38],
  ["white", "male", 46, 3, 75, 0, 0, 3, 48],
  ["white", "male", 55, 66, 74, 0, 6, 68, 234],
  ["white", "male", 55, 67, 74, 0, 6, 68, 234],
  ["white", "male", 55, 68, 75, 0, 6, 68, 234],
];

test("MESA observed scores distinguish ties on either side of the proposed 75th percentile boundary", () => {
  const ties = {};
  for (const [race, sex, age, score, percentile, p25, p50, p75, p90] of observations) {
    const key = [race, sex, age, score].join(":");
    const result = CACMesa.compute({ race, sex, age, score, vessel_count: "1" });
    assert.equal(result["MESA Reference Scores"], `25th ${p25}, 50th ${p50}, 75th ${p75}, 90th ${p90}`, key);
    assert.equal(result["Maron CAC Stage"], percentile >= 75 ? "2" : "1", key);
    if (score === p75) {
      ties[key] = percentile;
      assert.ok(result["CAC Stage Criterion"].includes(`MESA observed-score estimate ${percentile}th`), key);
    } else {
      assert.match(result["CAC Stage Criterion"], /landmark comparison only/, key);
    }
  }
  assert.deepEqual(MESA_OBSERVED_PERCENTILES, ties);
});

test("all 14 MESA ties match the observed percentile and reference scores in the official responses", () => {
  const file = new URL("fixtures/mesa-observed-responses.json", import.meta.url);
  const { source, capturedAt, records } = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(source, "https://tools.mesa-nhlbi.org/Calcium/input.aspx");
  assert.equal(capturedAt.slice(0, 10), "2026-12-20");
  const ties = observations.filter((row) => row[3] === row[7]);
  assert.equal(ties.length, 14);
  assert.equal(records.length, ties.length);
  for (const [race, sex, age, score, percentile, ...refs] of ties) {
    const key = [race, sex, age, score].join(":");
    const response = records.find((r) => r.key === key);
    assert.ok(response, key);
    assert.equal(response.Label11.split(":").at(-1).trim(), `${race} ${sex} of age ${age}`, key);
    assert.equal(response.scoreLabel, String(score), key);
    assert.equal(response.percLabel, String(percentile), key);
    assert.equal(response.Table1, "25th\t50th\t75th\t90th\n" + refs.join("\t"), key);
    assert.equal(MESA_OBSERVED_PERCENTILES[key], Number(response.percLabel), key);
  }
});
