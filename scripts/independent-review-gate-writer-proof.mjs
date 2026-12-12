import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { assertStagedRevision, assertWriterRevision, publicationOutput, readPublications } from "./independent-review-gate.mjs";

// Exercise both protected jobs at cutover without a token or an API client.
const job = process.argv[2];
const env = process.env;
assert.ok(job === "evaluate" || job === "merge");
assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.ok(!env.GITHUB_TOKEN);
const staged = env.GITHUB_REF !== "refs/heads/main";
const verify = staged ? assertStagedRevision : assertWriterRevision;
if (staged) assert.throws(() => assertWriterRevision(job, env), /outside the protected workflow queues/);
verify(job, env);

if (job === "merge") assert.deepEqual(readPublications(env), []);

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const parent = git("rev-parse", "HEAD^");
assert.notEqual(parent, env.GITHUB_SHA);
try {
  git("checkout", "--quiet", "--detach", parent);
  assert.throws(() => verify(job, env), /different workflow revision/);
} finally {
  git("checkout", "--quiet", "--detach", env.GITHUB_SHA);
}
verify(job, env);
console.log(JSON.stringify({
  job, caller: env.GITHUB_WORKFLOW_REF, workflow: env.GITHUB_WORKFLOW_SHA,
  event: env.GITHUB_SHA, checkout: git("rev-parse", "HEAD"), refused: parent,
  ...(staged && { run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, writerRefused: true }),
}));
appendFileSync(env.GITHUB_OUTPUT, `proven_sha=${env.GITHUB_SHA}\n`);
if (job === "evaluate") appendFileSync(env.GITHUB_OUTPUT, publicationOutput(env, [], staged ? "a".repeat(64) : undefined));
