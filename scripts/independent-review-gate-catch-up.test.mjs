import assert from "node:assert/strict";

import { discoverCatchUp, stalePass } from "./independent-review-gate-catch-up.mjs";
import { ENFORCEMENT_CONTEXT, REQUIRED_CONTEXT } from "./independent-review-gate.mjs";

const head = "a".repeat(40);
const fingerprint = "b".repeat(64);
const repository = "momomojo/Radulator";
const repoUrl = `https://github.com/${repository}`;
const file = "clinical-authorization-catch-up.yml";
const bot = { id: 41898282, login: "github-actions[bot]" };
const pass = {
  context: ENFORCEMENT_CONTEXT, state: "success", id: 5, description: `PASS ${fingerprint}`,
  target_url: `${repoUrl}/runs/7`, creator: bot,
};
const started = {
  ...pass, id: 4, state: "pending", description: "Evaluating exact state for PR #347 in run 70",
  target_url: `${repoUrl}/actions/runs/70`,
};
const receipt = {
  id: 7, html_url: pass.target_url, details_url: `${repoUrl}/pull/347`, app: { id: 15368, slug: "github-actions" },
  name: REQUIRED_CONTEXT, head_sha: head, status: "completed", conclusion: "success",
  external_id: `radulator-clinical-gate/v1/${fingerprint}`,
};
const previous = {
  id: 101, run_attempt: 1,
  path: `.github/workflows/${file}`, repository: { id: 10 }, event: "schedule", status: "completed",
  conclusion: "success", head_branch: "main", created_at: "2026-12-10T12:00:00Z",
};

function fixture(options = {}) {
  const calls = [];
  const summary = { ...pass };
  delete summary.creator; // GitHub omits this field on combined /status.
  const workflow = { path: previous.path, created_at: "2026-12-05T15:00:00Z" };
  let summaries = 0;
  let currentPr;
  return {
    calls, repository, repositoryId: 10, defaultBranch: "main",
    async get(route) {
      calls.push(route);
      if (route === `/actions/workflows/${file}/runs?event=schedule&status=success&branch=main&per_page=100&page=1`) {
        return { workflow_runs: options.prior ?? [previous] };
      }
      if (route === `/actions/workflows/${file}`) return workflow;
      if (route.startsWith("/pulls/")) {
        currentPr = Number(route.slice(7));
        return { number: currentPr, state: "closed", head: { sha: head }, base: { repo: { id: 10 } } };
      }
      assert.equal(route, "/check-runs/7");
      return { ...receipt, ...(options.bindCurrent ? { details_url: `${repoUrl}/pull/${currentPr}` } : {}), ...options.check };
    },
    async list(route, key) {
      calls.push(route);
      if (route === "/actions/runs/101/attempts/1/jobs") return [{ name: "discover", conclusion: "success", steps: [{ name: "Scan updated PRs", conclusion: "success" }] }];
      if (route === "/actions/runs/102/attempts/1/jobs") return [{ name: "discover", conclusion: "skipped" }];
      if (route.startsWith("/issues?")) return options.issues ?? [];
      if (route === "/pulls?state=open") return options.open ?? [];
      if (route === `/commits/${head}/status`) {
        assert.equal(key, "statuses");
        summaries++;
        return options.changeDuringEvaluation && summaries > 1 ? [] : (options.summary ?? [summary]);
      }
      assert.equal(route, `/commits/${head}/statuses`);
      return options.history ?? [pass, started];
    },
    async loadState(number) {
      calls.push(`load:${number}`);
      if (options.failRead) throw new Error("temporary read failure");
      return { pr: { headSha: options.currentHead ?? head } };
    },
    evaluate: () => options.fresh ?? { eligible: false, fingerprint: "c".repeat(64) },
  };
}
assert.equal(await stalePass(fixture(), 347), head);
const unchanged = fixture({ fresh: { eligible: true, fingerprint } });
assert.equal(await stalePass(unchanged, 347), null);
assert.equal(unchanged.calls.filter((call) => call.startsWith("load:")).length, 1);
const recoveryApp = { id: 921, login: "radulator-clinical-release[bot]" };
assert.equal(await stalePass(fixture({ history: [{ ...pass, creator: recoveryApp }] }), 347), null);
const noPass = fixture({ summary: [{ ...pass, state: "pending" }] });
assert.equal(await stalePass(noPass, 347), null);
assert.equal(noPass.calls.length, 2, "no clinical-state read for a PR without a live PASS");
assert.equal(await stalePass(fixture(), 342), null, "a closed sibling cannot revoke a PASS on a shared SHA");
assert.equal(await stalePass(fixture(), 347, "d".repeat(40)), null);
assert.equal(await stalePass(fixture({ currentHead: "e".repeat(40) }), 347), null);
assert.equal(await stalePass(fixture({ check: { details_url: pass.target_url } }), 347), head);
assert.equal(await stalePass(fixture({ check: { details_url: null } }), 342), null);
await assert.rejects(stalePass(fixture({ check: { details_url: "https://github.com/other/repo/pull/347" } }), 347), /repository/);
await assert.rejects(stalePass(fixture({ check: { details_url: null }, history: [pass, started, { ...started, description: started.description.replace("#347", "#348") }] }), 347), /unique/);
await assert.rejects(stalePass(fixture({ check: { details_url: null }, history: [pass] }), 347), /unique/);
for (const options of [
  { history: [{ ...pass, id: 6 }] }, { history: [{ ...pass, creator: { ...bot, id: 14 } }] },
  { history: [{ ...pass, target_url: "https://other/runs/7" }] }, { check: { app: { id: 9 } } },
  { check: { external_id: "other" } }, { check: { head_sha: "c".repeat(40) } }, { changeDuringEvaluation: true },
]) await assert.rejects(stalePass(fixture(options), 347));

const now = Date.parse("2026-12-10T16:00:00Z");
const touches = [{ number: 347, pull_request: {} }, { number: 347, pull_request: {} }, { number: 356 }];
const tick = fixture({ issues: touches });
assert.deepEqual(await discoverCatchUp(tick, now), { targets: [{ number: 347, head }], errors: [], incomplete: false });
assert.ok(tick.calls.includes("/issues?state=all&sort=created&direction=asc&since=2026-12-10T11%3A45%3A00.000Z"));
assert.ok(!tick.calls.includes("/pulls?state=open"), "steady state queries only changed PRs");
const disabled = fixture({ prior: [{ ...previous, id: 102, created_at: "2026-12-10T15:00:00Z" }, previous] });
await discoverCatchUp(disabled, now);
assert.ok(disabled.calls.includes("/issues?state=all&sort=created&direction=asc&since=2026-12-10T11%3A45%3A00.000Z"));
const cold = fixture({ prior: [], open: [{ number: 347 }] });
assert.deepEqual((await discoverCatchUp(cold, now)).targets, [{ number: 347, head }]);
assert.ok(cold.calls.includes("/issues?state=all&sort=created&direction=asc&since=2026-12-04T15%3A00%3A00.000Z"));
assert.ok(cold.calls.includes("/pulls?state=open"));
const retry = await discoverCatchUp(fixture({ issues: touches, failRead: true }), now);
assert.equal(retry.incomplete, true);
assert.match(retry.errors[0], /temporary read failure/);
const manyTouches = (n) => Array.from({ length: n }, (_, i) => ({ number: i + 1, pull_request: {} }));
const backlog = await discoverCatchUp(fixture({ bindCurrent: true, issues: manyTouches(17) }), now);
assert.equal(backlog.targets.length, 17);
assert.equal(backlog.incomplete, false, "an ordinary backlog can complete in one screened run");
const overflow = await discoverCatchUp(fixture({ bindCurrent: true, issues: manyTouches(257) }), now);
assert.equal(overflow.targets.length, 256);
assert.equal(overflow.incomplete, true, "only GitHub's matrix ceiling defers remaining work");
for (const row of [
  { ...previous, path: "other" }, { ...previous, conclusion: "failure" }, { ...previous, head_branch: "develop" },
  { ...previous, event: "pull_request" }, { ...previous, repository: { id: 3 } }, { ...previous, created_at: "invalid" },
]) await assert.rejects(discoverCatchUp(fixture({ prior: [row] }), now), /cursor/);
console.log("clinical authorization catch-up tests passed");
