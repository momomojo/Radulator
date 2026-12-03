import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import process from "node:process";
import test from "node:test";
import { finishApprovedRecovery, parseTarget } from "./finish-approved-recovery.mjs";

const revision = "1".repeat(40);
const base = "2".repeat(40);
const head = "3".repeat(40);
const fingerprint = "4".repeat(64);
const args = [revision, "351", base, head];
const target = { revision, pr: 351, base, head };
const start = Date.parse("2026-12-03T00:00:00.000Z");
const ruleMissing = "Production protection must strictly require authorization from the release App.";
const gate = (mode, reasonCode = "PASS", conclusion = "success") => ({ mode, pr: 351, head, fingerprint, reasonCode, conclusion });
const missing = gate("rehearse", "MISSING_JUDGE_ROLE", "neutral");
const receipt = {
  mode: "merge", pr: 351, head, reasonCode: "MERGED", merged: true, mergeSha: "5".repeat(40),
  mergeReceipt: { parents: [base, head], treeSha: "6".repeat(40) }, deploymentDispatched: false,
};

function scenario(outcomes, lifetime = 900_000) {
  const recovery = { repository: "momomojo/Radulator", repositoryId: 1027532341, pr: 351, base, candidate: head,
    approvalCommentId: 12, clinical: "7".repeat(40), tooling: "8".repeat(40), compositionSha256: "9".repeat(64),
    expiresAt: new Date(start + lifetime).toISOString() };
  const state = { time: start, recovery, modes: [], waits: [], events: [] };
  const dependencies = {
    async readRecovery() { return { ...state.recovery }; },
    async invoke(argv) {
      const [mode] = argv;
      state.modes.push(mode);
      assert.deepEqual(argv.slice(1), ["--pr", "351", "--base", base, "--head", head,
        "--app-key-file", "/Library/RadulatorRelease/config/app.pem",
        "--judge-public-keys-file", "/Library/RadulatorRelease/config/judge-public-keys.json",
        "--recovery-file", "/Library/RadulatorRelease/config/recovery.json"]);
      assert.ok(outcomes.length, "unexpected wrapper call");
      const next = outcomes.shift();
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next(state) : next;
    },
    now: () => state.time,
    async wait(ms) { state.waits.push(ms); state.time += ms; },
    report(event) { state.events.push(event); },
  };
  return { state, run: () => finishApprovedRecovery(target, dependencies) };
}

test("only exact stdin arguments identify the sealed production target", () => {
  assert.deepEqual(parseTarget(args), target);
  for (const bad of [[revision, "0", base, head], [revision, "1e2", base, head], [revision, "351", base, base],
    ["../release", "351", base, head], [revision, "351", base, "HEAD"], [...args, "--extra"]]) {
    assert.throws(() => parseTarget(bad), /TARGET/);
  }
});

test("only neutral missing quorum and the exact pre-write missing-rule signal wait", async () => {
  const s = scenario([missing, missing, gate("rehearse"), gate("publish"), new Error(ruleMissing), new Error(ruleMissing), receipt]);
  const merged = await s.run();
  assert.deepEqual(s.state.modes, ["rehearse", "rehearse", "rehearse", "publish", "merge", "merge", "merge"]);
  assert.ok(s.state.waits.length === 4 && s.state.waits.every((ms) => ms > 0 && ms <= 60_000));
  assert.deepEqual(s.state.events.map((event) => event.event), ["waiting_for_judges", "rehearsed", "published", "waiting_for_rule", "merged"]);
  assert.deepEqual(merged.mergeReceipt, receipt.mergeReceipt);
  assert.equal(merged.mergeSha, receipt.mergeSha);
  assert.equal(s.state.events[1].fingerprint, fingerprint);
  assert.equal(s.state.events[2].fingerprint, fingerprint);
});

const concurrent = gate("rehearse", "CONCURRENT_STATE_CHANGE", "failure");
const socketReset = new TypeError("fetch failed", { cause: Object.assign(new Error("private connection"), { code: "ECONNRESET" }) });
const unavailable = new Error("GitHub rejected GET /private/location?private=query (HTTP 503).");

test("only a fresh matching rehearsal PASS after bounded exact read failures can reach publication", async () => {
  for (const temporary of [concurrent, socketReset, unavailable]) {
    const s = scenario([temporary, temporary, gate("rehearse"), gate("publish"), receipt]);
    await s.run();
    assert.deepEqual(s.state.modes, ["rehearse", "rehearse", "rehearse", "publish", "merge"]);
    assert.deepEqual(s.state.events.map((e) => e.event), ["rehearsal_retry", "rehearsal_retry", "rehearsed", "published", "merged"]);
    assert.deepEqual(s.state.waits, [60_000, 60_000]);
    assert.doesNotMatch(JSON.stringify(s.state.events), /private/);
  }
});

test("changing snapshots and network errors stop after three unsuccessful rehearsals", async () => {
  for (const [error, reason] of [[concurrent, "CONCURRENT_STATE_CHANGE"], [socketReset, "NETWORK_READ_FAILED"], [unavailable, "GITHUB_HTTP_503"]]) {
    const s = scenario([error, error, error]);
    await assert.rejects(s.run, { message: reason });
    assert.deepEqual(s.state.events.at(-1), { event: "stopped", pr: 351, head, phase: "rehearse", reason });
    assert.deepEqual(s.state.modes, ["rehearse", "rehearse", "rehearse"]);
    assert.equal(s.state.waits.length, 2);
  }
});

test("retires read retries when authorization expires or changes, or when clinical evidence is adverse", async () => {
  const expired = scenario([concurrent], 2500);
  await assert.rejects(expired.run, /EXPIRED/);
  assert.deepEqual(expired.state.modes, ["rehearse"]);
  const changed = scenario([state => { state.recovery.approvalCommentId++; throw socketReset; }]);
  await assert.rejects(changed.run, /CHANGED/);
  assert.deepEqual(changed.state.modes, ["rehearse"]);
  const adverse = scenario([concurrent, gate("rehearse", "NEEDS_FIX", "failure")]);
  await assert.rejects(adverse.run, { message: "NEEDS_FIX" });
  assert.deepEqual(adverse.state.modes, ["rehearse", "rehearse"]);
});

test("only known diagnostic reasons leave the trusted supervisor without exception text or request paths", async () => {
  for (const [input, phase, reason, endpoint] of [
    [[gate("rehearse", "MIXED_TRUST_DOMAIN_CHANGE", "failure")], "rehearse", "MIXED_TRUST_DOMAIN_CHANGE"],
    [[gate("rehearse", "PRIVATE_INFORMATION", "failure")], "rehearse", "REHEARSAL_DENIED"],
    [[new Error("GitHub rejected GET /private?query=private (HTTP 403).")], "rehearse", "GITHUB_HTTP_403"],
    [[new Error("GitHub rejected POST /app/installations/123/access_tokens (HTTP 503).")], "rehearse", "GITHUB_HTTP_503", "installation_grant"],
    [[new Error("GitHub rejected GET /installation/repositories?per_page=2 (HTTP 403).")], "rehearse", "GITHUB_HTTP_403", "installation_scope"],
    [[new TypeError("fetch failed")], "rehearse", "REHEARSE_UNCONFIRMED"],
    [[new Error("The issued token did not have exactly the requested permissions and a live expiry.")], "rehearse", "INVALID_INSTALLATION_GRANT"],
    [[gate("rehearse"), unavailable], "publish", "GITHUB_HTTP_503"],
    [[gate("rehearse"), new Error("The trusted release CLI failed. Check GitHub for the exact PR before retrying.")], "publish", "TRUSTED_CLI_FAILED"],
    [[gate("rehearse"), gate("publish"), socketReset], "merge", "MERGE_UNCONFIRMED"],
    [[gate("rehearse"), new Error("unexpected private exception")], "publish", "PUBLISH_UNCONFIRMED"],
  ]) {
    const s = scenario([...input]);
    await assert.rejects(s.run, { message: reason });
    assert.equal(s.state.modes.length, input.length);
    assert.deepEqual(s.state.waits, []);
    assert.deepEqual(s.state.events.at(-1), { event: "stopped", pr: 351, head, phase, reason, ...(endpoint && { endpoint }) });
    assert.doesNotMatch(JSON.stringify(s.state.events), /private|PRIVATE_INFORMATION/i);
  }
});

test("a denial, stale evidence, malformed proof, or wrong identity ends rehearsal", async () => {
  for (const denial of [gate("rehearse", "NEEDS_FIX", "failure"), gate("rehearse", "STALE_ATTESTATION", "neutral"),
    gate("rehearse", "MISSING_JUDGE_ROLE", "failure"), gate("rehearse", "CI_NOT_STARTED", "neutral"),
    { ...missing, pr: 352 }, { ...missing, head: base }, { ...missing, mode: "publish" },
    { ...concurrent, head: base }, { ...concurrent, conclusion: "neutral" },
    { ...gate("rehearse"), fingerprint: null }, { ...missing, fingerprint: [fingerprint] }, null, new Error(ruleMissing)]) {
    const s = scenario([denial]);
    await assert.rejects(s.run);
    assert.deepEqual(s.state.modes, ["rehearse"]);
    assert.deepEqual(s.state.waits, []);
  }
});

test("publication happens once and must confirm the same successful fingerprint", async () => {
  for (const partial of [new Error("private exception"), gate("publish", "MISSING_JUDGE_ROLE", "neutral"),
    { ...gate("publish"), fingerprint: "0".repeat(64) }, { ...gate("publish"), head: base }, null]) {
    const s = scenario([gate("rehearse"), partial]);
    await assert.rejects(s.run, (error) => !error.message.includes("private exception"));
    assert.deepEqual(s.state.modes, ["rehearse", "publish"]);
    assert.deepEqual(s.state.waits, []);
  }
});

test("every ambiguous merge outcome stops without replay", async () => {
  for (const partial of [new Error("lost connection after merge with private text"), new Error(ruleMissing + " extra"),
    { ...receipt, merged: false }, { ...receipt, reasonCode: "MERGE_AUTHORIZED" }, { ...receipt, mergeSha: "bad" },
    { ...receipt, mergeReceipt: { parents: [head, base], treeSha: receipt.mergeReceipt.treeSha } },
    { ...receipt, mergeReceipt: { parents: [base, head], treeSha: [receipt.mergeReceipt.treeSha] } },
    { ...receipt, mergeSha: [receipt.mergeSha] }, { ...receipt, mergeSha: head },
    { ...receipt, mergeReceipt: null }, { ...receipt, deploymentDispatched: true }, null]) {
    const s = scenario([gate("rehearse"), gate("publish"), partial]);
    await assert.rejects(s.run, (error) => !error.message.includes("private text"));
    assert.deepEqual(s.state.modes, ["rehearse", "publish", "merge"]);
    assert.deepEqual(s.state.waits, []);
    assert.ok(!s.state.events.some((e) => e.event === "merged"));
  }
});

test("the original authorization limits waits and cannot be renewed in the running process", async () => {
  for (const [steps, expected] of [[[missing], ["rehearse"]], [[gate("rehearse"), gate("publish"), new Error(ruleMissing)], ["rehearse", "publish", "merge"]]]) {
    const s = scenario(steps, 2_500);
    await assert.rejects(s.run, /EXPIRED/);
    assert.deepEqual(s.state.modes, expected);
    assert.deepEqual(s.state.waits, [2_500]);
  }
  for (const change of [{ approvalCommentId: 13 }, { expiresAt: new Date(start + 1_800_000).toISOString() }]) {
    const s = scenario([(state) => { Object.assign(state.recovery, change); return gate("rehearse"); }]);
    await assert.rejects(s.run, /CHANGED/);
    assert.deepEqual(s.state.modes, ["rehearse"]);
  }
  const s = scenario([gate("rehearse"), (state) => { state.time += 2_501; return gate("publish"); }], 2_500);
  await assert.rejects(s.run, /EXPIRED/);
  assert.deepEqual(s.state.modes, ["rehearse", "publish"]);
  const inFlight = scenario([gate("rehearse"), gate("publish"), (state) => { state.time += 2_501; return receipt; }], 2_500);
  await assert.rejects(inFlight.run, /EXPIRED/);
  assert.deepEqual(inFlight.state.modes, ["rehearse", "publish", "merge"]);
  assert.ok(!inFlight.state.events.some((event) => event.event === "merged"));
});

test("invalid initial recovery inputs never call the wrapper", async () => {
  for (const change of [{ pr: 352 }, { candidate: base }, { base: head }, { repository: "other/repository" },
    { expiresAt: "yesterday" }, { expiresAt: new Date(start).toISOString() }]) {
    const s = scenario([]);
    Object.assign(s.state.recovery, change);
    await assert.rejects(s.run);
    assert.deepEqual(s.state.modes, []);
  }
});

for (const [location, cwd] of [["the repository", process.cwd()], ["the filesystem root", "/"]]) {
  test(`stdin entry from ${location} rejects execution outside the sealed service account`, async () => {
    const source = await readFile(new URL("./finish-approved-recovery.mjs", import.meta.url));
    const run = spawnSync(process.execPath, ["--input-type=module", "-", ...args], { cwd, input: source, encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr.trimEnd(), "UNTRUSTED_HOST");
  });
}

test("importing the driver from another stdin module starts no release", () => {
  const moduleUrl = new URL("./finish-approved-recovery.mjs", import.meta.url).href;
  const run = spawnSync(process.execPath, ["--input-type=module", "-"], {
    cwd: "/", input: "await import(" + JSON.stringify(moduleUrl) + ")", encoding: "utf8",
  });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
  assert.equal(run.stderr, "");
});
