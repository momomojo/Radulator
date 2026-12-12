import assert from "node:assert/strict";

import { evaluateAutoMerge } from "./auto-merge.mjs";
import { discoverCatchUp, reconcileScheduled, stalePass } from "./independent-review-gate-catch-up.mjs";
import {
  catchUpEligible, checkCompletionPayload, completeAndVerifyCheck, ENFORCEMENT_CONTEXT, publishAuthorizationStatus, REQUIRED_CONTEXT, runGateForPullRequest,
} from "./independent-review-gate.mjs";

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
const baseSha = "c".repeat(40);
const freshPass = { headSha: head, baseSha, fingerprint, eligible: true, conclusion: "success", reasonCode: "PASS" };
const receipt = {
  id: 7, html_url: pass.target_url, details_url: `${repoUrl}/pull/347`, app: { id: 15368, slug: "github-actions" },
  name: REQUIRED_CONTEXT, head_sha: head, status: "completed", conclusion: "success",
  external_id: `radulator-clinical-gate/v2/347/${fingerprint}`,
  output: checkCompletionPayload(freshPass, 347, repository).output,
};
const workflowPath = `.github/workflows/${file}`;

function fixture(options = {}) {
  const calls = [];
  const summary = { ...pass };
  delete summary.creator; // GitHub omits this field on combined /status.
  const workflow = { path: workflowPath, created_at: "2026-12-05T15:00:00Z", ...options.workflow };
  let summaries = 0;
  let currentPr;
  return {
    calls, repository, repositoryId: 10, runNumber: options.runNumber ?? 1,
    async get(route) {
      calls.push(route);
      if (route === `/actions/workflows/${file}`) return workflow;
      if (route === "/actions/runs/70") return {
        id: 70, html_url: started.target_url, repository: { id: 10 }, path: workflowPath,
        status: "completed", conclusion: "cancelled", head_branch: "main",
        event: options.run?.path === ".github/workflows/independent-review-gate.yml" ? "issue_comment" : "schedule",
        ...options.run,
      };
      if (route.startsWith("/pulls/")) {
        currentPr = Number(route.slice(7));
        const state = options.open?.some(pr => pr.number === currentPr) ? "open" : "closed";
        return { number: currentPr, state, head: { sha: head, repo: { id: 10 } }, base: { ref: "main", sha: baseSha, repo: { id: 10 } },
          draft: false, labels: [{ name: "ready-for-gate" }], ...options.pr, ...options.overrides?.[currentPr] };
      }
      assert.equal(route, "/check-runs/7");
      return { ...receipt, ...(options.bindCurrent ? {
        details_url: `${repoUrl}/pull/${currentPr}`, external_id: `radulator-clinical-gate/v2/${currentPr}/${fingerprint}`,
        output: checkCompletionPayload(freshPass, currentPr, repository).output,
      } : {}), ...options.check };
    },
    async listCheckRuns(sha) {
      assert.equal(sha, head);
      return [await this.get("/check-runs/7")];
    },
    async list(route, key) {
      calls.push(route);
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
      if (options.failRead || number === options.failedPR) throw new Error("temporary read failure");
      return { pr: { number, repositoryId: 10, baseRef: "main", headSha: options.currentHead ?? head,
        baseSha: options.currentBase ?? baseSha } };
    },
    evaluate: () => options.fresh ? { ...freshPass, ...options.fresh } : { eligible: false, fingerprint: "c".repeat(64) },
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
const legacy = { external_id: `radulator-clinical-gate/v1/${fingerprint}`, details_url: null };
const shared = [pass, started, { ...started, description: started.description.replace("#347", "#348") }];
assert.equal(await stalePass(fixture({ check: { ...legacy, details_url: pass.target_url } }), 347), head);
assert.equal(await stalePass(fixture({ check: legacy }), 342), null);
await assert.rejects(stalePass(fixture({ check: legacy, history: shared }), 347), /unique/);
await assert.rejects(stalePass(fixture({ check: legacy, history: [pass] }), 347), /unique/);
assert.equal(await stalePass(fixture({ check: { details_url: pass.target_url }, history: shared }), 347), head);
for (const output of [null, { text: "{}" }, { text: JSON.stringify({ pull_request_url: `${repoUrl}/pull/348` }) }]) {
  await assert.rejects(stalePass(fixture({ check: { details_url: pass.target_url, output }, history: shared }), 347), /PR link/);
}
for (const details_url of [null, `${repoUrl}/pull/348`, "https://github.com/other/repo/pull/347"]) {
  for (const number of [347, 348]) {
    await assert.rejects(stalePass(fixture({ check: { details_url }, history: shared }), number), /PR link/);
  }
}
assert.equal(await stalePass(fixture({ history: shared }), 347), head);
assert.equal(await stalePass(fixture({ history: shared }), 348), null);
for (const options of [
  { history: [{ ...pass, id: 6 }] }, { history: [{ ...pass, creator: { ...bot, id: 14 } }] },
  { history: [{ ...pass, target_url: "https://other/runs/7" }] }, { check: { app: { id: 9 } } },
  { check: { external_id: "other" } }, { check: { head_sha: "c".repeat(40) } }, { changeDuringEvaluation: true },
]) await assert.rejects(stalePass(fixture(options), 347));

const now = Date.parse("2026-12-10T16:00:00Z");
const touches = [{ number: 347, pull_request: {} }, { number: 347, pull_request: {} }, { number: 356 }];
const tick = fixture({ issues: touches });
assert.deepEqual(await discoverCatchUp(tick, now), { targets: [{ number: 347, head }], errors: [], incomplete: false });
assert.ok(tick.calls.includes("/issues?state=closed&sort=created&direction=asc&since=2026-12-04T15%3A00%3A00.000Z"));
assert.ok(tick.calls.includes("/pulls?state=open"), "steady state also checks for external evidence drift");

const open = [{ number: 347 }];
const target = [{ number: 347, head }];
const drift = fixture({ open });
drift.loadState = async () => ({ pr: { headSha: head }, alignment: { deploymentAttempt: 2 } });
drift.evaluate = ({ alignment }) => {
  assert.equal(alignment.deploymentAttempt, 2);
  return { eligible: false, reasonCode: "PRODUCTION_ALIGNMENT_UNVERIFIED" };
};
assert.deepEqual((await discoverCatchUp(drift, now)).targets, target, "a redeploy can revoke PASS without an issue update");
for (const next of [fingerprint, "c".repeat(64)]) {
  const missedHandoff = fixture({ open, fresh: { eligible: true, fingerprint: next } });
  assert.deepEqual((await discoverCatchUp(missedHandoff, now)).targets, target, "resume either unchanged or refreshed eligible handoff");
  assert.equal(await stalePass(missedHandoff, 347, head), head, "confirmed again inside the gate");
}

// No lifecycle event on #348. The current SHA-level receipt was issued
// for #347 before it closed. Only a fresh evaluation of #348 can publish.
for (const [state, conclusion, reason] of [
  ["success", "success", "PASS"], ["pending", "neutral", "PR_NOT_OPEN_READY"], ["failure", "failure", "PR_NOT_OPEN_READY"],
  ["pending", "neutral", "MISSING_JUDGE_ROLE"], ["pending", "neutral", "CI_NOT_EXACT_SUCCESS"],
  ["failure", "failure", "CONCURRENT_STATE_CHANGE"],
]) {
  const row = { ...pass, state, description: `${reason} ${fingerprint}` };
  const check = { ...receipt, conclusion, output: { text: JSON.stringify({
    ...JSON.parse(receipt.output.text), reason_code: reason,
    evaluation_fingerprint: fingerprint, eligible: state === "success",
  }) } };
  const sibling = { open: [{ number: 348 }], issues: [{ number: 347, pull_request: {} }],
    summary: [row], history: [row, started], check, fresh: freshPass };
  const denial = { ...freshPass, eligible: false, reasonCode: "NEEDS_FIX", conclusion: "failure" };
  // A closed owner's previous PASS may still need independent revocation.
  assert.deepEqual((await discoverCatchUp(fixture({ ...sibling, fresh: denial }), now)).targets,
    state === "success" ? [{ number: 347, head }] : []);
  assert.deepEqual((await discoverCatchUp(fixture(sibling), now)).targets, [{ number: 348, head }]);
  let evaluations = 0;
  const recover = changes => reconcileScheduled(fixture({ ...sibling, ...changes }), 348, head, () => {
    evaluations++;
    return "fresh evaluation for #348";
  });
  assert.equal(await recover({}), "fresh evaluation for #348");
  assert.equal(await recover({ fresh: denial }), null);
  const reopened = fixture(sibling);
  const get = reopened.get;
  let reads = 0;
  reopened.get = async path => {
    const result = await get(path);
    if (path === "/pulls/347" && ++reads === 2) result.state = "open";
    return result;
  };
  assert.equal(await reconcileScheduled(reopened, 348, head, () => assert.fail("owner reopened")), null);
  for (const previous of [{ state: "open" }, { head: { sha: "d".repeat(40), repo: { id: 10 } } },
    { head: { sha: head, repo: { id: 99 } } }, { base: { repo: { id: 99 } } }, { number: 349 }]) {
    assert.equal(await recover({ overrides: { 347: previous } }), null, "an unrelated or reopened owner cannot yield");
  }
  const evaluated = { history: [row, ...shared.slice(1)], fresh: freshPass };
  assert.equal(await recover(evaluated), "fresh evaluation for #348", "an earlier start cannot strand a signed sibling");
  for (const changed of [
    { currentHead: baseSha }, { currentBase: head }, { fresh: { ...freshPass, baseSha: head } },
    { fresh: { eligible: false, reasonCode: "NEEDS_FIX", conclusion: "failure" } },
    { overrides: { 347: { state: "open" } } },
  ]) assert.equal(await recover({ ...evaluated, ...changed }), null);
  assert.equal(await recover({ overrides: { 348: { draft: true } } }), null);
  assert.equal(await recover({ check: { ...check, output: { text: JSON.stringify({ pull_request_url: `${repoUrl}/pull/347` }) } } }), null);
  await assert.rejects(recover({ changeDuringEvaluation: true }), /changed/);
  assert.equal(evaluations, 2);
}

// A held PR can outlive hundreds of sweeps. Preserve the last available
// status by handing off an unchanged PASS without a new publication.
const healthy = { ...pass, id: 999 };
const nearCap = [healthy, ...Array.from({ length: 998 }, (_, i) => ({ ...started, id: i + 1 }))];
const held = fixture({ open, summary: [healthy], history: nearCap,
  fresh: { eligible: true, conclusion: "success", reasonCode: "PASS", fingerprint } });
for (let sweep = 0; sweep < 3; sweep++) {
  assert.deepEqual((await discoverCatchUp(held, now)).targets, target);
  assert.deepEqual(await reconcileScheduled(held, 347, head, () => assert.fail("unchanged PASS was rewritten")),
    { handoffOnly: true });
}
assert.equal(nearCap.length, 999);
const changedPass = { ...freshPass, fingerprint: "e".repeat(64) };
for (const remaining of [0, 1, 2, 3]) {
  const history = [...nearCap.slice(0, 999 - remaining), { ...started, id: 0, context: ENFORCEMENT_CONTEXT.toLowerCase() },
    { context: "other" }];
  const changed = fixture({ open, summary: [healthy], history, fresh: changedPass });
  let writes = 0;
  const attempt = () => reconcileScheduled(changed, 347, head, () => ++writes);
  if (remaining === 3) {
    assert.equal(await attempt(), 1);
    continue;
  }
  await assert.rejects(attempt(), /fresh head.*fresh CI and signed approvals/);
  const warnings = [];
  const warn = console.warn;
  try {
    console.warn = line => warnings.push(line);
    assert.deepEqual(await discoverCatchUp(changed, now), { targets: [], incomplete: false, errors: [] });
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /PR #347: Insufficient authorization status capacity/);
  const direct = await runGateForPullRequest({
    prNumber: 347, initial: { headSha: head, baseSha }, dryRun: false,
    api: {
      listStatuses: async () => history, loadState: async () => assert.fail("gate started"),
      publishStatus: async () => ++writes, createCheck: async () => ++writes, completeAndVerify: async () => ++writes,
    },
  });
  assert.match(direct.error.message, /Insufficient authorization status capacity/);
  assert.equal(direct.result.eligible, false);
  assert.equal(writes, 0);
}
for (const change of [
  { schema: "other" }, { policy_mode: "report" }, { reason_code: "NEEDS_FIX" }, { eligible: false },
  { head_sha: baseSha }, { base_sha: head }, { evaluation_fingerprint: "e".repeat(64) },
]) {
  const key = Object.keys(change)[0];
  for (const value of [undefined, change[key]]) {
    const output = { text: JSON.stringify({ ...JSON.parse(receipt.output.text), [key]: value }) };
    const damaged = fixture({ open, fresh: freshPass, check: { output } });
    assert.equal(await reconcileScheduled(damaged, 347, head, () => assert.fail("damaged PASS")), null, key);
  }
}
const missing = { open, summary: [], history: [] };
assert.deepEqual((await discoverCatchUp(fixture(missing), now)).targets, target);
for (const pr of [{ draft: true }, { labels: [] }, { state: "closed" }, { head: { sha: head, repo: { id: 11 } } }]) {
  assert.equal(await stalePass(fixture({ ...missing, pr }), 347), null);
}
await assert.rejects(stalePass(fixture({ ...missing, history: [started] }), 347), /missing from combined/);
assert.equal(await reconcileScheduled(fixture(missing), 347, head, () => "first publication"), "first publication");
assert.equal(await reconcileScheduled(fixture(missing), 347, "e".repeat(40), () => assert.fail("wrong head")), null);

// Exhaust reads of both the PASS and its fail-closed receipt. No PR edit,
// new signature or successful workflow is available to wake another run.
for (const failAt of ["check", "status", "replacement rejected", "ownership unavailable"]) {
  const history = [];
  let storedCheck;
  const confirmed = [];
  const pr = { headSha: head, baseSha: "c".repeat(40) };
  let reads = 0;
  const attempt = (runId, verdict) => runGateForPullRequest({
    prNumber: 347, initial: pr, runId, runUrl: `${repoUrl}/actions/runs/${runId}`, dryRun: false,
    fingerprintImpl: () => "stable",
    evaluateGateImpl: () => ({ ...pr, fingerprint, eligible: verdict === "PASS", reasonCode: verdict,
      conclusion: verdict === "PASS" ? "success" : "failure" }),
    api: {
      loadState: async () => ({ pr }),
      createCheck: async () => ({ ...receipt }),
      async completeAndVerify(check, result) {
        return completeAndVerifyCheck("test", "momomojo", "Radulator", check.id, result, 347, {
          async request(_token, _path, options = {}) {
            if (options.method === "PATCH") {
              storedCheck = { ...check, ...JSON.parse(options.body) };
            } else {
              if (runId === 70 && failAt === "check" && result.eligible) throw new Error("check readback exhausted");
              confirmed.push(storedCheck.conclusion);
            }
            return storedCheck;
          },
          wait: async () => {},
        });
      },
      listStatuses: async () => {
        if (runId === 70 && history.length && failAt === "ownership unavailable") throw new Error("cannot load ownership");
        return history;
      },
      publishStatus: (sha, payload) => publishAuthorizationStatus("test", "momomojo", "Radulator", sha, payload, {
        async request() {
          if (runId === 70 && payload.state === "failure" && failAt === "replacement rejected") {
            throw new Error("rejected before delivery");
          }
          const row = { ...payload, url: `https://api.github.com/repos/${repository}/statuses/${sha}`,
            id: history.length + 1, creator: bot };
          history.unshift(row);
          return row;
        },
        async list() {
          if (runId === 70 && payload.state !== "pending") { reads++; return []; }
          return history;
        },
        wait: async () => {},
      }),
    },
  });
  const failed = await attempt(70, "PASS");
  assert.equal(reads, failAt === "status" ? 8 : 4);
  assert.match(failed.publicationError.message, /failed exact readback|rejected before delivery|cannot load ownership/);
  assert.equal(catchUpEligible(failed, head, false), false);
  const stranded = ["replacement rejected", "ownership unavailable"].includes(failAt);
  assert.equal(history[0].state, stranded ? "success" : "failure");
  assert.equal(storedCheck.conclusion, "failure");
  assert.deepEqual(confirmed, failAt === "check" ? ["failure"] : ["success", "failure"]);
  const decision = evaluateAutoMerge({
    pr: { ...pr, number: 347, repositoryFullName: repository, baseRef: "main", state: "open" },
    gateResult: { ...pr, reasonCode: "PASS", conclusion: "success", eligible: true, fingerprint },
    branchRules: [{ type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: true,
      required_status_checks: [{ context: ENFORCEMENT_CONTEXT, integration_id: 15368 }],
    } }],
    expectedGateAppId: 15368, checkRuns: [storedCheck], commitStatuses: history,
  });
  assert.equal(decision.reasonCode, "GATE_CHECK_NOT_SUCCESS");
  const scan = (overrides = {}) => fixture({ open, summary: [history[0]], history, check: storedCheck,
    run: { conclusion: "failure" }, fresh: freshPass, ...overrides });
  if (!stranded) {
    const denied = checkCompletionPayload({ ...freshPass, eligible: false, conclusion: "failure", reasonCode: "NEEDS_FIX" }, 347, repository);
    for (const check of [{ ...storedCheck, ...denied }, { ...storedCheck, id: 8 }, { ...storedCheck, head_sha: baseSha },
      { ...storedCheck, external_id: "unbound" }, { ...storedCheck, output: {} }]) {
      assert.equal(await stalePass(scan({ check }), 347), null);
    }
    const missing = scan();
    const get = missing.get;
    missing.get = route => route === "/check-runs/7" ? null : get(route);
    assert.equal(await stalePass(missing, 347), null);
    assert.equal(await stalePass(scan({ history: [history[0]] }), 347), null);
    const start = history.at(-1);
    for (const change of [{ id: 0 }, { creator: recoveryApp }, { target_url: "other" },
      { description: start.description.replace("check 7", "check 8") }]) {
      assert.equal(await stalePass(scan({ history: [...history.slice(0, -1), { ...start, ...change }] }), 347), null);
    }
    assert.equal(await stalePass(scan({ fresh: { eligible: false, reasonCode: "NEEDS_FIX" } }), 347), null);
  }
  if (stranded) {
    assert.equal(await stalePass(scan({ run: { status: "in_progress" } }), 347), null);
    assert.equal(await stalePass(scan({ history: [history[0]] }), 347), null);
    assert.equal(await stalePass(scan({ check: { ...storedCheck, external_id: "other" } }), 347), null);
    assert.equal(await stalePass(scan(), 348), null);
  }
  assert.deepEqual((await discoverCatchUp(scan(), now)).targets, target);
  assert.equal(await stalePass(scan(), 347, head), head);
  assert.equal(await stalePass(scan(), 347, "d".repeat(40)), null);
  const fresh = await attempt(71, failAt === "status" ? "NEEDS_FIX" : "PASS");
  assert.equal(catchUpEligible(fresh, head, false), failAt !== "status");
  if (!fresh.result.eligible) assert.equal(await stalePass(scan(), 347, head), null, "never retry a clinical denial");
}

const interrupted = { ...started, id: 6, description: started.description + " check 7" };
const pending = { ...receipt, status: "in_progress", conclusion: null,
  output: { text: JSON.stringify({ pull_request_url: `${repoUrl}/pull/347`, run: "70", previous_status: pass.id, head_sha: head }) },
  external_id: "radulator-clinical-gate/v2/pending/70/347" };
const unfinished = { open, summary: [interrupted], history: [interrupted, pass, started], check: pending, fresh: freshPass };
for (const changed of [{ id: 8 }, { head_sha: baseSha }, { app: recoveryApp }, { name: "other" },
  { external_id: "radulator-clinical-gate/v2/pending/71/347" }, { external_id: "radulator-clinical-gate/v2/pending/70/348" },
  { conclusion: "failure" }, { details_url: "other" }, { status: "completed" }, { status: "queued" }]) {
  assert.equal(await stalePass(fixture({ ...unfinished, check: { ...pending, ...changed } }), 347), null);
}
assert.equal(await stalePass(fixture({ ...unfinished, summary: [started], history: [started] }), 347), null);
for (const decision of [freshPass,
  { ...freshPass, eligible: false, conclusion: "neutral", reasonCode: "MISSING_JUDGE_ROLE" },
  { ...freshPass, eligible: false, conclusion: "failure", reasonCode: "NEEDS_FIX" }]) {
  const split = { ...unfinished, fresh: null, check: { ...receipt, ...checkCompletionPayload(decision, 347, repository) } };
  assert.equal(await stalePass(fixture(split), 347), null, "a completed check alone cannot wake a writer");
  const plan = await reconcileScheduled(fixture({ ...split, fresh: freshPass }), 347, head, () => "republish");
  assert.equal(plan, decision.reasonCode === "NEEDS_FIX" ? null : "republish");
}
for (const path of [workflowPath, ".github/workflows/independent-review-gate.yml"]) {
  const cancelled = fixture({ ...unfinished, run: { path } });
  assert.deepEqual((await discoverCatchUp(cancelled, now)).targets, target, "retry an interrupted pending write without a PR edit");
  assert.equal(await stalePass(cancelled, 347, head), head);
}
for (const run of [{ status: "in_progress" }, { id: 71 }, { repository: { id: 20 } }, { path: "untrusted" }, { html_url: "other" }]) {
  assert.equal(await stalePass(fixture({ ...unfinished, run }), 347), null);
}
for (const row of [
  { ...interrupted, creator: recoveryApp }, { ...interrupted, creator: { ...bot, login: "other" } },
  { ...interrupted, description: interrupted.description.replace("#347", "#348") },
  { ...interrupted, target_url: `${repoUrl}/actions/runs/71` }, { ...interrupted, target_url: "https://other/actions/runs/70" },
  { ...interrupted, description: `READY_LABEL_MISSING ${fingerprint}`, target_url: pass.target_url }, { ...pass, state: "failure" },
]) {
  const idle = fixture({ open, summary: [row], history: [row] });
  assert.deepEqual((await discoverCatchUp(idle, now)).targets, [], "ignore foreign records and completed waiting or blocked decisions");
  assert.ok(!idle.calls.includes("load:347"));
}
await assert.rejects(stalePass(fixture({ ...unfinished, changeDuringEvaluation: true }), 347), /changed/);
const retry = await discoverCatchUp(fixture({ issues: touches, failRead: true }), now);
assert.equal(retry.incomplete, true);
assert.match(retry.errors[0], /temporary read failure/);
const manyTouches = (n) => Array.from({ length: n }, (_, i) => ({ number: i + 1, pull_request: {} }));
const untouched = manyTouches(89).reverse();
const visited = [];
for (const runNumber of [1, 2, 3]) {
  const sweep = await discoverCatchUp(fixture({
    runNumber, open: untouched, bindCurrent: true, fresh: { eligible: true, fingerprint },
  }), now);
  assert.equal(sweep.incomplete, false, "open and closed PRs rotate independently");
  assert.ok(sweep.targets.length <= 40);
  visited.push(...sweep.targets.map(t => t.number));
}
assert.deepEqual(visited, manyTouches(89).map(pr => pr.number), "unchanged open PASSes cannot starve a later batch");
// A controller merge to develop need not emit any downstream event. In a
// stable 41-PR queue, even the untouched last head is reached in two ticks.
const afterMerge = manyTouches(41);
const changedBase = fixture({ open: afterMerge, bindCurrent: true, runNumber: 2,
  fresh: { eligible: false, reasonCode: "MISSING_JUDGE_ROLE" } });
const secondTick = await discoverCatchUp(changedBase, now);
assert.deepEqual(secondTick.targets, [{ number: 41, head }]);
assert.equal(await reconcileScheduled(changedBase, 41, head, () => "revoke stale PASS"), "revoke stale PASS");
const backlog = await discoverCatchUp(fixture({ bindCurrent: true, issues: manyTouches(17) }), now);
assert.equal(backlog.targets.length, 17);
assert.equal(backlog.incomplete, false, "an ordinary backlog can complete in one screened run");
// No PR changes and no publication succeeds. Even with the first read
// repeatedly failing, later closed PRs get their slot and the failures recur.
const attempts = new Map();
const closed = manyTouches(257).reverse();
for (let runNumber = 1; runNumber <= 14; runNumber++) {
  const scan = fixture({ bindCurrent: true, issues: closed, open: [{ number: 348 }], runNumber, failedPR: 1 });
  const sweep = await discoverCatchUp(scan, now);
  assert.equal(sweep.incomplete, runNumber === 1 || runNumber === 14);
  assert.ok(sweep.targets.some(t => t.number === 348));
  for (const { number } of sweep.targets) {
    if (number === 348) continue;
    await assert.rejects(reconcileScheduled(scan, number, head, () => {
      attempts.set(number, (attempts.get(number) ?? 0) + 1);
      throw new Error("failed before publishing");
    }), /failed before publishing/);
  }
}
assert.equal(attempts.size, 256);
assert.equal(attempts.get(257), 1);
assert.equal(attempts.get(2), 2);
for (const workflow of [{ path: "other" }, { created_at: "invalid" }, { created_at: "2030-01-01" }]) {
  await assert.rejects(discoverCatchUp(fixture({ workflow }), now), /baseline/);
}
console.log("clinical authorization catch-up tests passed");
