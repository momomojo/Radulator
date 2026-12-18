import assert from "node:assert/strict";
import test from "node:test";
import { PIRADS } from "../src/components/calculators/PIRADS.jsx";

// ACR–ESUR–AdMeTech v2.1, pp. 10–11, 16. Rows T2W 1–5, columns DWI 1–5.
// https://edge.sitecorecloud.io/americancoldf5f-acrorgf92a-productioncb02-3650/media/ACR/Files/RADS/PI-RADS/PIRADS-2019.pdf#page=18
const tz = ["11111", "22233", "33334", "44444", "55555"];
for (const zone of ["tz", "pz"]) {
  for (const dce of ["negative", "positive", "not_performed"]) {
    test(`${zone} assessment table with DCE ${dce}`, () => {
      const expected =
        zone === "tz"
          ? tz
          : Array(5).fill(dce === "positive" ? "12445" : "12345");
      for (const [i, row] of expected.entries()) {
        for (const [j, score] of [...row].entries()) {
          const inputs = {
            zone,
            dce,
            t2w_score: String(i + 1),
            dwi_score: String(j + 1),
          };
          const result = PIRADS.compute(inputs);
          assert.equal(
            result["PI-RADS Category"]?.[0],
            score,
            JSON.stringify(inputs),
          );
          assert.doesNotMatch(JSON.stringify(result), /%|strongly recommended/);
        }
      }
    });
  }
}

const lesion = { zone: "pz", t2w_score: "3", dwi_score: "3" };
test("request clarification instead of guessing missing DCE, zone, score or conflicting invasion/size", () => {
  for (const input of [
    {},
    { zone: "afs" },
    { zone: "cz" },
    { zone: "other" },
    { dce: "invalid" },
    { dce: "negative", dwi_score: "2x" },
    { dce: "negative", t2w_score: "6" },
    { dce: "negative", lesion_size: "-1" },
    { zone: "tz", epe: "definite" },
    { dwi_score: "4", svi: "definite" },
    { dwi_score: "4", lesion_size: "1.5" },
    { dwi_score: "5", lesion_size: "1.4", epe: "no", svi: "no" },
  ]) {
    const result = PIRADS.compute({ ...lesion, ...input });
    assert.ok(result.Error, JSON.stringify(input));
    assert.equal(result["PI-RADS Category"], undefined);
  }
});

test("size alone does not convert an equivocal lesion to score 5", () => {
  assert.match(
    PIRADS.compute({ ...lesion, dce: "negative", lesion_size: "1.5" })[
      "PI-RADS Category"
    ],
    /^3 /,
  );
  assert.match(
    PIRADS.compute({
      ...lesion,
      dwi_score: "5",
      lesion_size: "1.4",
      epe: "definite",
    })["PI-RADS Category"],
    /^5 /,
  );
});
