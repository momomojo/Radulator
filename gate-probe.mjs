// Isolated exercise of the pinned candidate. No credentials, GitHub API or live signing keys.
import process from "node:process";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const mode = process.argv[2];
assert.ok(["pass", "missing", "revoked"].includes(mode));
assert.ok(process.env.GITHUB_OUTPUT, "A disposable output file is required");
globalThis.fetch = () => { throw new Error("Network disabled in synthetic rehearsal"); };
const root = new URL("./scripts/", import.meta.url);
const pins = {
  "independent-review-gate.mjs": "2b2fbc47afc6fb822dbee61a923057e9b119ab877c63cb6c93b55c5157f9471f",
  "independent-review-gate.test.mjs": "5c53dd0a97dfcac0a173991b48b994aeff6d345e0252872f1b117f06e89a4b22",
  "promotion-chain.mjs": "0527038d47a88d8561c059ade8dd962cf9398c8dc51f1811539dc02695a826d5",
  "release-policy.mjs": "d867c0a742aa813f8d8e8a81df184587705ef00e27febcdafde8363b349c3d10",
};
const sources = {};
for (const [name, pin] of Object.entries(pins)) {
  const text = await readFile(new URL(name, root), "utf8");
  assert.equal(createHash("sha256").update(text).digest("hex"), pin, name);
  sources[name] = text;
}
const { runGateForPullRequest } = await import(new URL("independent-review-gate.mjs", root));
const test = sources["independent-review-gate.test.mjs"];
const gate = sources["independent-review-gate.mjs"];
// Import only the test helpers and candidate's original terminal output block, in memory.
const helpers = test.slice(test.indexOf("import assert"), test.indexOf("function expectBlocked"))
  .replaceAll('from "./', 'from "' + root.href);
const terminal = gate.slice(gate.indexOf("    const { result } = outcome;", gate.indexOf("async function run()")),
                            gate.indexOf("\n}\n\nif (process.argv[1]"));
assert.ok(terminal.includes("authorized=true"));
const moduleSource = helpers + `
import { appendFile } from "node:fs/promises";
export function states() {
  const missing = gateFixture({ files: HIGH_FILES });
  const verification = signedRecord(VERIFICATION, exactState(missing.pr, missing.ci, missing.files),
                                    { reviewed_at: "2026-08-23T20:01:30Z" });
  const pass = { ...missing, reviews: [...missing.reviews, carrier(verification, 813)] };
  return { pass, missing };
}
export async function emit(outcome, prNumber, dryRun) {
  let authorized = false;
  {
` + terminal + "\n}";
const { states, emit } = await import("data:text/javascript;base64," + Buffer.from(moduleSource).toString("base64"));
const { pass, missing } = states();
const events = [];
const testUrl = "https://github.com/momomojo/Radulator/runs/5001";
const dryRun = false; // Only the in-memory callbacks below can receive publications.
const outcome = await runGateForPullRequest({
  prNumber: pass.pr.number, initial: pass.pr, runId: "5001", runUrl: testUrl, dryRun,
  api: {
    async loadState() {
      return mode === "missing" || (mode === "revoked" && events.includes("success")) ? missing : pass;
    },
    async publishStatus(_, payload) { events.push(payload.state); },
    async publishCheck(result) {
      return { head_sha: result.headSha, id: 5001, html_url: testUrl };
    },
  },
});
assert.ifError(outcome.error);
assert.ifError(outcome.publicationError);
assert.equal(outcome.result.reasonCode, { pass:"PASS", missing:"MISSING_JUDGE_ROLE", revoked:"POST_PUBLISH_STATE_CHANGE" }[mode]);
assert.equal(outcome.result.eligible, mode === "pass");
if (mode === "pass") assert.deepEqual(outcome.result.judgeRoles, ["primary", "verification"]);
if (mode === "revoked") assert.deepEqual(events, ["pending", "success", "pending", "failure"]);
console.log(JSON.stringify({ mode, synthetic: true, simulatedStatuses: events }));
await emit(outcome, pass.pr.number, dryRun);
