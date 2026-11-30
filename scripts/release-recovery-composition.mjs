#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { classifyRisk, digest } from "./release-policy.mjs";

const SHA = /^[0-9a-f]{40}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const REPOSITORY = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const AUTHORIZATION_FIELDS = "approvalCommentId,base,candidate,clinical,compositionSha256,expiresAt,pr,repository,repositoryId,tooling";
const verifiedProofs = new WeakSet();
const WORKFLOW = ".github/workflows/e2e-tests.yml";
const LOCKFILE = "package-lock.json";
const BROWSER_JOBS = ["smoke-tests", "targeted-tests", "full-tests"];
const SUPPORTED_CHROMIUM_RUNNERS = new Set(["ubuntu-24.04"]);
const CLINICAL_PATHS = [
  /^src\/(components\/calculators|clinical)\//,
  /^tests\/(fixtures\/compute|e2e\/calculators)\//,
  /^docs\/verification\/(calculators\/|calculator-inventory\.(json|md)$)/,
  /^scripts\/audit-[a-z0-9-]+-source(\.test)?\.mjs$/,
  /^ops\/hermes\/radulator\/(guideline-registry\.test\.mjs|skills\/radulator-operations\/references\/guideline-versions\.json)$/,
];

function changedPaths(git, base, head) {
  const output = git(
    "diff", "--raw", "--no-abbrev", "--no-renames", "--no-ext-diff",
    "--no-relative", "--ignore-submodules=none", "-z", base, head,
  );
  if (!output) return new Map();
  const entries = output.split("\0");
  if (entries.pop() !== "" || entries.length % 2) throw new Error("Malformed Git change records.");
  const paths = new Map();
  for (let index = 0; index < entries.length; index += 2) {
    const record = entries[index];
    const path = entries[index + 1];
    const match = /^:(000000|100644|100755) (000000|100644|100755) ([0-9a-f]{40}) ([0-9a-f]{40}) ([ADM])$/.exec(record);
    if (!match || !/^[a-zA-Z0-9_./-]+$/.test(path) || paths.has(path)) {
      throw new Error("Recovery requires unique regular-file changes with explicit blob identities.");
    }
    const [, oldMode, newMode, , , status] = match;
    if (status === "M" && oldMode !== newMode) throw new Error(`Recovery cannot change the mode of ${path}.`);
    paths.set(path, { record, status });
  }
  return paths;
}

function normalizeBrowserRunners(contents) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(contents);
  } catch {
    throw new Error("The browser workflow must be valid UTF-8.");
  }
  const runners = new Map();
  let inJobs = false;
  let job;
  const normalized = text.split("\n").map((line) => {
    if (/^\S/.test(line)) {
      inJobs = line === "jobs:";
      job = undefined;
    }
    if (!inJobs) return line;
    if (/^ {2}\S/.test(line)) job = /^ {2}([a-z-]+):$/.exec(line)?.[1];
    if (!BROWSER_JOBS.includes(job) || !/^ {4}runs-on: /.test(line)) return line;
    const runner = /^ {4}runs-on: (ubuntu-(?:latest|\d{2}\.\d{2}))$/.exec(line);
    if (!runner || runners.has(job)) {
      throw new Error("Recovery may change only browser runner labels.");
    }
    runners.set(job, runner[1]);
    return "    runs-on: verified-ubuntu-runner";
  }).join("\n");
  if (runners.size !== BROWSER_JOBS.length) throw new Error("Recovery may change only browser runner labels.");
  return { normalized, runners };
}

function componentDigest(paths) {
  return digest([...paths.keys()].sort().map((name) => [name, paths.get(name).record]));
}

// This verifies Git composition only. CI and signatures are checked by the release authority
// for the resulting exact head and base. The report itself confers no merge permission.
export function verifyRecoveryComposition({ cwd = process.cwd(), base, tooling, clinical, candidate, env = process.env }) {
  const gitBytes = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
    cwd, env, stdio: ["ignore", "pipe", "pipe"], timeout: 45000,
  });
  const git = (...args) => gitBytes(...args).toString("utf8");
  for (const revision of [base, tooling, clinical, candidate]) {
    if (typeof revision !== "string" || !SHA.test(revision) || git("cat-file", "-t", revision).trim() !== "commit") {
      throw new Error("Recovery requires exact 40-character Git commit IDs.");
    }
  }
  for (const revision of [tooling, clinical, candidate]) {
    try {
      git("merge-base", "--is-ancestor", base, revision);
    } catch {
      throw new Error(`Recovery revision ${revision} does not descend from the exact base.`);
    }
  }

  const toolingPaths = changedPaths(git, base, tooling);
  const clinicalPaths = changedPaths(git, base, clinical);
  const candidatePaths = changedPaths(git, base, candidate);
  if (!toolingPaths.size || [...toolingPaths].some(([path, { status }]) =>
    ![WORKFLOW, LOCKFILE].includes(path) || status !== "M",
  )) throw new Error("The tooling component must modify the lockfile or existing browser runner labels.");
  if (toolingPaths.has(WORKFLOW)) {
    const before = normalizeBrowserRunners(gitBytes("show", `${base}:${WORKFLOW}`));
    const after = normalizeBrowserRunners(gitBytes("show", `${tooling}:${WORKFLOW}`));
    if (before.normalized !== after.normalized) throw new Error("Recovery may change only browser runner labels.");
    for (const [job, runner] of after.runners) {
      if (runner !== before.runners.get(job) && !SUPPORTED_CHROMIUM_RUNNERS.has(runner)) {
        throw new Error(`Recovery requires a supported Chromium runner for ${job}.`);
      }
    }
  }
  const clinicalRisk = classifyRisk([...clinicalPaths].map(([filename, { status }]) => ({
    filename, status: status === "A" ? "added" : status === "D" ? "removed" : "modified", patch: "",
  })));
  if (!clinicalRisk.reasonCodes.some((code) => code.startsWith("CLINICAL_")) ||
      clinicalRisk.reasonCodes.includes("RELEASE_CONTROL_CHANGE") ||
      [...clinicalPaths.keys()].some((path) => !CLINICAL_PATHS.some((pattern) => pattern.test(path)))) {
    throw new Error("The clinical component must have calculator or clinical evidence changes within the supported paths.");
  }
  const combined = new Map([...toolingPaths, ...clinicalPaths]);
  if (combined.size !== toolingPaths.size + clinicalPaths.size ||
      combined.size !== candidatePaths.size ||
      [...combined].some(([path, { record }]) => candidatePaths.get(path)?.record !== record)) {
    throw new Error("The candidate is not the exact composition of its two disjoint components.");
  }
  const candidateTree = git("rev-parse", `${candidate}^{tree}`).trim();
  let expectedTree;
  try {
    expectedTree = git(
      "-c", "merge.renames=false", "merge-tree", "--write-tree", "--no-messages",
      `--merge-base=${base}`, tooling, clinical,
    ).trim();
  } catch {
    throw new Error("Git could not assemble the exact composition from the pinned base and components.");
  }
  if (candidateTree !== expectedTree) {
    throw new Error("The candidate Git tree is not the exact composition of its two disjoint components.");
  }

  const report = {
    schema: "radulator-release-recovery-composition/v1",
    base,
    tooling: { commit: tooling, paths: [...toolingPaths.keys()].sort(), changesDigest: componentDigest(toolingPaths) },
    clinical: { commit: clinical, paths: [...clinicalPaths.keys()].sort(), changesDigest: componentDigest(clinicalPaths) },
    candidate,
    candidateTree,
  };
  return { ...report, digest: digest(report) };
}

function authorizationMatchesPr(authorization, pr, now) {
  const expiration = Date.parse(authorization?.expiresAt);
  if (!authorization || typeof authorization !== "object" ||
      Object.keys(authorization).sort().join(",") !== AUTHORIZATION_FIELDS ||
      !REPOSITORY.test(authorization.repository || "") ||
      !Number.isSafeInteger(authorization.repositoryId) || authorization.repositoryId < 1 ||
      !Number.isSafeInteger(authorization.approvalCommentId) || authorization.approvalCommentId < 1 ||
      !Number.isSafeInteger(authorization.pr) || authorization.pr < 1 ||
      ![authorization.base, authorization.tooling, authorization.clinical, authorization.candidate]
        .every((commit) => typeof commit === "string" && SHA.test(commit)) ||
      !DIGEST.test(authorization.compositionSha256 || "") ||
      typeof authorization.expiresAt !== "string" || !(expiration > now) ||
      new Date(expiration).toISOString() !== authorization.expiresAt) {
    return false;
  }
  return pr?.baseRef === "main" &&
    pr.repositoryId === authorization.repositoryId &&
    pr.repositoryFullName === authorization.repository &&
    pr.headRepoFullName === authorization.repository &&
    pr.number === authorization.pr &&
    pr.baseSha === authorization.base &&
    pr.headSha === authorization.candidate;
}

export function recoveryApprovalMarker(record) {
  const authorization = { ...record };
  delete authorization.approvalCommentId;
  return `<!-- radulator-release-recovery-approved/v1 ${digest(authorization)} -->`;
}

function validApproval(authorization, pr, comment, now) {
  return Number.isSafeInteger(pr.repositoryOwnerId) && pr.repositoryOwnerId > 0 &&
    comment?.id === authorization.approvalCommentId &&
    comment.user?.id === pr.repositoryOwnerId && comment.user.type === "User" &&
    !comment.performed_via_github_app &&
    comment.body?.trim() === recoveryApprovalMarker(authorization) &&
    Number.isFinite(Date.parse(comment.created_at)) && comment.updated_at === comment.created_at &&
    Date.parse(comment.created_at) <= now;
}

// Inspect only Git objects in an isolated bare repository. Neither the
// candidate tree nor its hooks, drivers, or scripts are ever checked out.
function verifyFetchedComposition(authorization) {
  const cwd = mkdtempSync(join(tmpdir(), "radulator-recovery-objects-"));
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
  const git = (...args) => execFileSync("git", ["--no-replace-objects", ...args], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 45000,
  });
  try {
    git("init", "--bare", "--quiet");
    git("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
      `https://github.com/${authorization.repository}.git`,
      authorization.base, authorization.tooling, authorization.clinical, authorization.candidate);
    return verifyRecoveryComposition({ cwd, env, ...authorization });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

// The caller supplies maintainer-side configuration only. A PR label, body,
// comment, or file cannot create recovery authority.
function configuredApproval(raw, pr, comments, now) {
  if (!raw) return null;
  try {
    const authorization = JSON.parse(raw);
    if (!authorizationMatchesPr(authorization, pr, now)) return null;
    const approval = (comments || []).find((comment) => comment.id === authorization.approvalCommentId);
    if (!validApproval(authorization, pr, approval, now)) return null;
    return { authorization, approval };
  } catch {
    return null;
  }
}

export function recoveryApprovalForPullRequest(raw, pr, comments) {
  return configuredApproval(raw, pr, comments, Date.now())?.approval ?? null;
}

export function loadRecoveryProof(raw, pr, { comments, cwd, now = Date.now() } = {}) {
  const configured = configuredApproval(raw, pr, comments, now);
  if (configured?.approval.recoveryUnedited !== true) return null;
  const { authorization, approval } = configured;
  try {
    const composition = cwd
      ? verifyRecoveryComposition({ cwd, ...authorization })
      : verifyFetchedComposition(authorization);
    if (composition.digest !== authorization.compositionSha256) return null;
    const proof = Object.freeze({
      authorization: Object.freeze(authorization),
      authorizationSha256: digest({ authorization, approvalUpdatedAt: approval.updated_at }),
      approvalUpdatedAt: approval.updated_at,
      paths: Object.freeze([...composition.tooling.paths, ...composition.clinical.paths].sort()),
    });
    verifiedProofs.add(proof);
    return proof;
  } catch {
    return null;
  }
}

export function recoveryMatchesPullRequest(proof, pr, files, now = Date.now()) {
  return verifiedProofs.has(proof) &&
    authorizationMatchesPr(proof.authorization, pr, now) &&
    files.length === proof.paths.length &&
    files.map((file) => file.filename).sort().every((path, index) => path === proof.paths[index]);
}

export function recoveryApprovalStillMatches(proof, pr, comment, now = Date.now()) {
  return verifiedProofs.has(proof) &&
    authorizationMatchesPr(proof.authorization, pr, now) &&
    comment?.recoveryUnedited === true &&
    validApproval(proof.authorization, pr, comment, now) &&
    comment.updated_at === proof.approvalUpdatedAt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , base, tooling, clinical, candidate, ...extra] = process.argv;
  try {
    if (extra.length) throw new Error("Usage: node scripts/release-recovery-composition.mjs BASE TOOLING CLINICAL CANDIDATE");
    console.log(JSON.stringify(verifyRecoveryComposition({ base, tooling, clinical, candidate }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
