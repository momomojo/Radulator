import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const CONFIG = "/Library/RadulatorRelease/config";
const RECOVERY = CONFIG + "/recovery.json";
const isSha = (value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const isDigest = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const FIELDS = "approvalCommentId,base,candidate,clinical,compositionSha256,expiresAt,pr,repository,repositoryId,tooling".split(",");
const RULE_MISSING = "Production protection must strictly require authorization from the release App.";
const WAIT_FOR_RULE = Symbol("missing rule before a merge token was issued");
const INTERVAL_MS = 60_000;

class Stop extends Error {}

export function parseTarget(args) {
  const [revision, number, base, head] = args;
  if (args.length !== 4 || !isSha(revision) || !isSha(base) || !isSha(head) || base === head ||
    typeof number !== "string" || !/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number))) throw new Stop("INVALID_TARGET");
  return { revision, pr: Number(number), base, head };
}

function checkedRecovery(record, target) {
  const deadline = Date.parse(record?.expiresAt);
  if (!record || Object.keys(record).sort().join() !== FIELDS.join() ||
    record.repository !== "momomojo/Radulator" || record.repositoryId !== 1027532341 || record.pr !== target.pr ||
    record.base !== target.base || record.candidate !== target.head || !isSha(record.clinical) || !isSha(record.tooling) ||
    !isDigest(record.compositionSha256) || !Number.isSafeInteger(record.approvalCommentId) || record.approvalCommentId < 1 ||
    !Number.isFinite(deadline) || new Date(deadline).toISOString() !== record.expiresAt) throw new Stop("INVALID_RECOVERY");
  return { deadline, identity: JSON.stringify(record, FIELDS) };
}

async function readInstalledRecovery() {
  const file = await open(RECOVERY, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) || stat.size < 1 || stat.size > 65_536) {
      throw new Stop("INVALID_RECOVERY");
    }
    return JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
}

function matchesGate(result, mode, target) {
  return result?.mode === mode && result.pr === target.pr && result.head === target.head && isDigest(result.fingerprint);
}

export async function finishApprovedRecovery(target, { invoke, readRecovery, now = Date.now, wait = sleep, report }) {
  const original = checkedRecovery(await readRecovery(), target);
  const args = ["--pr", String(target.pr), "--base", target.base, "--head", target.head,
    "--app-key-file", CONFIG + "/app.pem", "--judge-public-keys-file", CONFIG + "/judge-public-keys.json", "--recovery-file", RECOVERY];
  const event = (name, fields = {}) => report({ event: name, pr: target.pr, head: target.head, ...fields });
  function remaining() {
    const ms = original.deadline - now();
    if (!(ms > 0)) throw new Stop("RECOVERY_EXPIRED");
    return ms;
  }
  async function active() {
    remaining();
    if (checkedRecovery(await readRecovery(), target).identity !== original.identity) throw new Stop("RECOVERY_CHANGED");
    remaining();
  }
  async function run(mode) {
    await active();
    let result;
    try {
      result = await invoke([mode, ...args]);
    } catch (error) {
      // The sealed wrapper raises this one signal before minting a write token or invoking the merger.
      if (mode !== "merge" || error?.message !== RULE_MISSING) throw new Stop(mode.toUpperCase() + "_UNCONFIRMED");
      result = WAIT_FOR_RULE;
    }
    await active();
    return result;
  }
  const pause = () => wait(Math.min(INTERVAL_MS, remaining()));

  let announcedJudges = false;
  let rehearsal;
  for (;;) {
    rehearsal = await run("rehearse");
    if (!matchesGate(rehearsal, "rehearse", target)) throw new Stop("INVALID_REHEARSAL");
    if (rehearsal.reasonCode === "PASS" && rehearsal.conclusion === "success") break;
    if (rehearsal.reasonCode === "NEEDS_FIX" || rehearsal.reasonCode === "STALE_ATTESTATION") throw new Stop(rehearsal.reasonCode);
    if (rehearsal.reasonCode !== "MISSING_JUDGE_ROLE" || rehearsal.conclusion !== "neutral") throw new Stop("REHEARSAL_DENIED");
    if (!announcedJudges) {
      event("waiting_for_judges");
      announcedJudges = true;
    }
    await pause();
  }
  const published = await run("publish");
  if (!matchesGate(published, "publish", target) || published.conclusion !== "success" || published.reasonCode !== "PASS" ||
    published.fingerprint !== rehearsal.fingerprint) throw new Stop("PUBLICATION_UNCONFIRMED");
  event("published", { fingerprint: published.fingerprint });

  let announcedRule = false;
  let merged;
  for (;;) {
    merged = await run("merge");
    if (merged !== WAIT_FOR_RULE) break;
    if (!announcedRule) {
      event("waiting_for_rule");
      announcedRule = true;
    }
    await pause();
  }
  const receipt = merged?.mergeReceipt;
  if (merged?.mode !== "merge" || merged.pr !== target.pr || merged.head !== target.head ||
    merged.reasonCode !== "MERGED" || merged.merged !== true || merged.deploymentDispatched !== false ||
    !isSha(merged.mergeSha) || merged.mergeSha === target.base || merged.mergeSha === target.head ||
    !Array.isArray(receipt?.parents) || receipt.parents.length !== 2 ||
    receipt.parents[0] !== target.base || receipt.parents[1] !== target.head || !isSha(receipt.treeSha)) {
    throw new Stop("MERGE_UNCONFIRMED");
  }
  const result = { mergeSha: merged.mergeSha, mergeReceipt: { parents: [target.base, target.head], treeSha: receipt.treeSha } };
  event("merged", result);
  return result;
}

async function requireSealedFile(file) {
  for (let path = file; ; path = dirname(path)) {
    const stat = await lstat(path);
    if (stat.uid !== 0 || (stat.mode & 0o022) || !(path === file ? stat.isFile() : stat.isDirectory())) throw new Stop("UNTRUSTED_HOST");
    if (path === dirname(path)) return;
  }
}

async function main() {
  const target = parseTarget(process.argv.slice(2));
  if (process.argv[1] !== "-" || process.platform !== "darwin" || !(process.geteuid?.() > 0) ||
    process.getuid() !== process.geteuid() || userInfo().username !== "_radrelease") throw new Stop("UNTRUSTED_HOST");
  const root = "/Library/RadulatorRelease/revisions/" + target.revision;
  const node = root + "/bin/node";
  const app = root + "/ops/hermes/radulator/release-app.mjs";
  if (await realpath(process.execPath) !== node) throw new Stop("UNTRUSTED_HOST");
  await Promise.all([requireSealedFile(node), requireSealedFile(app), requireSealedFile(RECOVERY)]);
  const { runReleaseApp } = await import(pathToFileURL(app).href);
  await finishApprovedRecovery(target, { invoke: runReleaseApp, readRecovery: readInstalledRecovery,
    report: (event) => console.log(JSON.stringify(event)) });
}

if (process.argv[1] === "-" && resolve(fileURLToPath(import.meta.url)) === resolve("[eval1]")) {
  main().catch((error) => {
    console.error(error instanceof Stop ? error.message : "SUPERVISED_RELEASE_STOPPED");
    process.exitCode = 1;
  });
}
