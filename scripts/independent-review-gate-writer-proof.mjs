import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { assertWriterRevision } from "./independent-review-gate.mjs";

// No API client or token. Exercise the real jobs at cutover and before
// scheduled repairs. The runner checkout is disposable.
const job = process.argv[2];
const env = process.env;
assert.ok(job === "evaluate" || job === "merge");
const caller = env.GITHUB_EVENT_NAME === "schedule" ? "clinical-authorization-catch-up" : "independent-review-gate";
assert.ok(["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME));
assert.equal(env.GITHUB_WORKFLOW_REF, `${env.GITHUB_REPOSITORY}/.github/workflows/${caller}.yml@refs/heads/main`);
assert.ok(!env.GITHUB_TOKEN);
assertWriterRevision(job, env);

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const parent = git("rev-parse", "HEAD^");
assert.notEqual(parent, env.GITHUB_SHA);
try {
  git("checkout", "--quiet", "--detach", parent);
  assert.throws(() => assertWriterRevision(job, env), /different workflow revision/);
} finally {
  git("checkout", "--quiet", "--detach", env.GITHUB_SHA);
}
assertWriterRevision(job, env);
console.log(JSON.stringify({
  job, caller: env.GITHUB_WORKFLOW_REF, workflow: env.GITHUB_WORKFLOW_SHA,
  event: env.GITHUB_SHA, checkout: git("rev-parse", "HEAD"), refused: parent,
}));
appendFileSync(env.GITHUB_OUTPUT, `proven_sha=${env.GITHUB_SHA}\n`);
