#!/usr/bin/env node
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { configuredReleasePublisher } from "../../../scripts/independent-review-gate.mjs";
import { resolveCiIdentity } from "./github-ci-identity.mjs";

const REPOSITORY = "momomojo/Radulator";
const REPOSITORY_ID = 1027532341;
const REPO_PATH = "/repos/" + REPOSITORY;
const APP = Object.freeze({ id: 5999291, slug: "radulator-clinical-release", bot: 363274941 });
const INSTALLATION_ID = 187642669;
const CONFIG_DIR = "/Library/RadulatorRelease/config";
// SHA-256 of the sorted [key ID, role, profile, public SPKI DER hex] tuples
// from the independently maintained RADULATOR_JUDGE_PUBLIC_KEYS_JSON.
const JUDGE_TRUST_DIGEST = "ab8e65a6d8a1cddf571daea3eb18a3d12a13a24349d91eb32a0c9bf19d0bc69d";
const IDENTITIES = Object.freeze({
  RADULATOR_RELEASE_APP_ID: String(APP.id),
  RADULATOR_RELEASE_APP_SLUG: APP.slug,
  RADULATOR_RELEASE_APP_BOT_ID: String(APP.bot),
  RADULATOR_E2E_WORKFLOW_ID: "227376261",
  RADULATOR_CI_APP_ID: "15368",
});
const READ = Object.freeze({ actions: "read", checks: "read", contents: "read", issues: "read", pull_requests: "read", statuses: "read" });
const WRITE = Object.freeze({
  publish: { ...READ, checks: "write", statuses: "write" },
  merge: { ...READ, contents: "write" },
});
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SHA = /^[0-9a-f]{40}$/;
const RECOVERY_FIELDS = "approvalCommentId,base,candidate,clinical,compositionSha256,expiresAt,pr,repository,repositoryId,tooling";
const SAFE_CODE = /^[A-Z][A-Z0-9_]{0,89}$/;
const MODES = ["rehearse", "publish", "merge"];
const runNode = promisify(execFile);

// Only these messages can reach stderr. GitHub bodies, subprocess output and
// exceptions from the filesystem/crypto provider may contain sensitive data.
class ReleaseError extends Error {}
function requireState(condition, message) {
  if (!condition) throw new ReleaseError(message);
}

function parseOptions(argv) {
  const [mode, ...args] = argv;
  requireState(MODES.includes(mode), "Choose rehearse, publish, or merge.");
  const { values, tokens } = parseArgs({ args, strict: true, allowPositionals: false, tokens: true, options: {
    pr: { type: "string" }, base: { type: "string" }, head: { type: "string" },
    "app-key-file": { type: "string" }, "judge-public-keys-file": { type: "string" }, "recovery-file": { type: "string" },
  } });
  requireState(new Set(tokens.map((t) => t.name)).size === tokens.length, "Duplicate release option.");
  requireState(/^[1-9]\d*$/.test(values.pr || "") && Number.isSafeInteger(Number(values.pr)), "An exact positive PR number is required.");
  requireState(SHA.test(values.base || "") && SHA.test(values.head || "") && values.base !== values.head,
    "Distinct full base and head commit IDs are required.");
  for (const name of ["app-key-file", "judge-public-keys-file", ...(values["recovery-file"] === undefined ? [] : ["recovery-file"])]) {
    requireState(typeof values[name] === "string" && isAbsolute(values[name]), "Release inputs require absolute file paths.");
  }
  return { mode, pr: Number(values.pr), base: values.base, head: values.head, key: values["app-key-file"],
    publicKeys: values["judge-public-keys-file"], recovery: values["recovery-file"] };
}

async function verifyInstalledHost(target) {
  requireState(typeof process.geteuid === "function" && process.geteuid() > 0 && userInfo().username === "_radrelease",
    "Use the unprivileged _radrelease service account.");
  requireState(target.key === join(CONFIG_DIR, "app.pem") && target.publicKeys === join(CONFIG_DIR, "judge-public-keys.json") &&
    (!target.recovery || target.recovery === join(CONFIG_DIR, "recovery.json")), "Use the installed control files.");
  for (let path = CONFIG_DIR; ; path = dirname(path)) {
    const info = await lstat(path);
    requireState(info.isDirectory() && info.uid === 0 && !(info.mode & 0o022), "The installed control directory must have root-owned, protected parents.");
    if (path === dirname(path)) break;
  }
}

async function readControlFile(path, owner, isPrivate = false) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    requireState(info.isFile() && info.size > 0 && info.size <= 64 * 1024 &&
      info.uid === owner && !(info.mode & 0o022),
    "Control inputs must be owner-controlled regular files.");
    if (isPrivate) {
      requireState(info.nlink === 1 && [0o400, 0o600].includes(info.mode & 0o7777),
        "The private App key requires a single-link regular file owned by the service account with mode 0400 or 0600.");
    }
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export function publicJudgeMap(bytes) {
  return normalizeJudgeMap(bytes, JUDGE_TRUST_DIGEST);
}

function normalizeJudgeMap(bytes, expectedDigest) {
  const map = JSON.parse(bytes);
  requireState(map && typeof map === "object" && !Array.isArray(map), "A public judge trust map is required.");
  const expectedProfiles = { "radulator-primary-v1": ["primary", "radulator"], "radulator-verification-v1": ["verification", "default"] };
  const ids = Object.keys(map).sort();
  requireState(ids.length === 2 && ids.every((id) => Object.hasOwn(expectedProfiles, id)), "Both pinned judge key IDs are required.");
  const records = [];
  const clean = Object.create(null);
  for (const id of ids) {
    const entry = map[id];
    const [role, profile] = expectedProfiles[id];
    requireState(entry?.role === role && entry.profile === profile &&
      typeof entry.publicKey === "string" && /^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----\s*$/.test(entry.publicKey),
    "Malformed public judge trust entry.");
    const key = createPublicKey(entry.publicKey);
    requireState(key.asymmetricKeyType === "ed25519", "The judge trust map requires Ed25519 public keys.");
    const fingerprint = key.export({ format: "der", type: "spki" }).toString("hex");
    records.push([id, role, profile, fingerprint]);
    clean[id] = { role: entry.role, profile: entry.profile, publicKey: key.export({ format: "pem", type: "spki" }) };
  }
  requireState(records[0][3] !== records[1][3] && createHash("sha256").update(JSON.stringify(records)).digest("hex") === expectedDigest,
    "The operator's public judge keys do not match the pinned independent release authorities.");
  return JSON.stringify(clean);
}

async function appJwt(path) {
  const bytes = await readControlFile(path, process.geteuid(), true);
  try {
    const key = createPrivateKey(bytes);
    requireState(key.asymmetricKeyType === "rsa" && key.asymmetricKeyDetails.modulusLength >= 2048,
      "The GitHub App requires its RSA private key.");
    const second = Math.floor(Date.now() / 1000);
    const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
    const payload = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({ iat: second - 60, exp: second + 480, iss: String(APP.id) });
    return payload + "." + sign("RSA-SHA256", Buffer.from(payload), key).toString("base64url");
  } finally {
    bytes.fill(0);
  }
}

function repositoryMatches(repo) {
  return repo?.id === REPOSITORY_ID && repo.full_name === REPOSITORY && repo.fork === false;
}

function createApi(fetchImpl) {
  return async (path, token, method = "GET", data) => {
    const response = await fetchImpl("https://api.github.com" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "Content-Type": "application/json",
        "User-Agent": APP.slug, "X-GitHub-Api-Version": "2022-11-28" },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    if (!response.ok) throw new ReleaseError(`GitHub rejected ${method} ${path} (HTTP ${response.status}).`);
    return response.status === 204 ? null : response.json();
  };
}

async function identifyInstallation(api, jwt) {
  const app = await api("/app", jwt);
  requireState(app?.id === APP.id && app.slug === APP.slug, "GitHub authenticated a different App.");
  const installation = await api(REPO_PATH + "/installation", jwt);
  requireState(installation?.id === INSTALLATION_ID && installation.app_id === APP.id &&
    installation.app_slug === APP.slug && installation.account?.id === 35302851 &&
    installation.account.login === "momomojo" && installation.suspended_at === null &&
    installation.repository_selection === "selected", "An active, selected-repository installation of the release App is required.");
  return installation.id;
}

async function issueToken(api, jwt, installationId, permissions, issued) {
  const data = await api(`/app/installations/${installationId}/access_tokens`, jwt, "POST", { repository_ids: [REPOSITORY_ID], permissions });
  requireState(typeof data?.token === "string" && data.token.length > 0, "GitHub returned an invalid installation token.");
  issued.push(data.token);
  const expected = { ...permissions, metadata: "read" };
  requireState(data.permissions && Object.entries(permissions).every(([k, v]) => data.permissions[k] === v) &&
    Object.entries(data.permissions).every(([k, v]) => expected[k] === v) && Date.parse(data.expires_at) > Date.now(),
  "The issued token did not have exactly the requested permissions and a live expiry.");
  const accessible = await api("/installation/repositories?per_page=2", data.token);
  requireState(accessible?.total_count === 1 && accessible.repositories?.length === 1 &&
    repositoryMatches(accessible.repositories[0]), "Installation access is not restricted to the pinned repository.");
  return data.token;
}

async function verifyTarget(api, token, target) {
  const pull = await api(REPO_PATH + "/pulls/" + target.pr, token);
  requireState(pull?.number === target.pr && pull.state === "open" && pull.base?.ref === "main" &&
    pull.base.sha === target.base && pull.head?.sha === target.head &&
    repositoryMatches(pull.base.repo) && repositoryMatches(pull.head.repo),
  "The open same-repository main PR no longer matches the authorized base and head.");
  return pull;
}

async function mergePermissions(api, token, target, pull) {
  const count = pull.changed_files;
  requireState(Number.isSafeInteger(count) && count > 0 && count <= 3000, "The changed-file list is unavailable or exceeds GitHub's review limit.");
  const paths = new Set();
  let workflowChanged = false;
  for (let page = 1; paths.size < count; page++) {
    const files = await api(REPO_PATH + "/pulls/" + target.pr + "/files?per_page=100&page=" + page, token);
    requireState(Array.isArray(files) && files.length === Math.min(100, count - paths.size), "The changed-file list is incomplete.");
    for (const file of files) {
      requireState(typeof file?.filename === "string" && file.filename && !paths.has(file.filename) &&
        (file.status !== "renamed" || typeof file.previous_filename === "string"), "Invalid or duplicate changed-file metadata.");
      paths.add(file.filename);
      if ([file.filename, file.previous_filename].some((name) => typeof name === "string" && name.startsWith(".github/workflows/"))) workflowChanged = true;
    }
  }
  await verifyTarget(api, token, target);
  return workflowChanged ? { ...WRITE.merge, workflows: "write" } : WRITE.merge;
}

async function requireAppRule(api, token) {
  const context = configuredReleasePublisher(IDENTITIES).statusContext;
  const rules = await api(REPO_PATH + "/rules/branches/main?per_page=100", token);
  requireState(Array.isArray(rules) && rules.some((rule) => rule.type === "required_status_checks" &&
    rule.parameters?.strict_required_status_checks_policy === true && rule.parameters.required_status_checks?.some(
      (check) => check.context === context && check.integration_id === APP.id)),
  "Production protection must strictly require authorization from the release App.");
}

async function executeCli(script, args, env) {
  try {
    return await runNode(process.execPath, [script, ...args], {
      cwd: ROOT, shell: false, env, encoding: "utf8", maxBuffer: 256 * 1024, timeout: 12 * 60 * 1000,
    });
  } catch {
    throw new ReleaseError("The trusted release CLI failed. Check GitHub for the exact PR before retrying.");
  }
}

function safeResult({ mode, pr, base, head }, stdout) {
  const result = JSON.parse(stdout);
  requireState(SAFE_CODE.test(result?.reasonCode || ""), "The release CLI returned an invalid result.");
  if (mode === "merge") {
    if (result.merged === true) {
      const receipt = result.mergeReceipt;
      requireState(result.ok === true && result.reasonCode === "MERGED" && result.pr === pr &&
        result.headSha === head && SHA.test(result.mergeSha || "") && result.deploymentDispatched === false &&
        Array.isArray(receipt?.parents) && receipt.parents.length === 2 && receipt.parents[0] === base && receipt.parents[1] === head && SHA.test(receipt.treeSha || ""),
      "The trusted merge CLI did not verify the expected App merge.");
      return { mode, pr, head, reasonCode: result.reasonCode, merged: true, mergeSha: result.mergeSha,
        mergeReceipt: { parents: [base, head], treeSha: receipt.treeSha }, deploymentDispatched: false };
    }
    requireState(result.ok === false, "The trusted merger did not report a definite outcome.");
    return { mode, pr, head, reasonCode: result.reasonCode, merged: false };
  }
  requireState(result.pr === pr && result.headSha === head && result.dryRun === (mode === "rehearse") &&
    ["success", "failure", "neutral"].includes(result.conclusion) && /^[0-9a-f]{64}$/.test(result.fingerprint || ""),
  "The trusted release gate did not report the expected PR and revision.");
  return { mode, pr, head, reasonCode: result.reasonCode, conclusion: result.conclusion, fingerprint: result.fingerprint };
}

export async function runReleaseApp(argv, {
  fetchImpl = fetch, execute = executeCli, verifyHost = verifyInstalledHost, trustOwner = 0, trustDigest = JUDGE_TRUST_DIGEST,
} = {}) {
  const target = parseOptions(argv);
  await verifyHost(target);
  const publicKeys = normalizeJudgeMap(await readControlFile(target.publicKeys, trustOwner), trustDigest);
  const recovery = target.recovery ? JSON.parse(await readControlFile(target.recovery, trustOwner)) : null;
  if (target.recovery) {
    const expires = Date.parse(recovery?.expiresAt);
    requireState(recovery?.repository === REPOSITORY && recovery.repositoryId === REPOSITORY_ID &&
      Object.keys(recovery).sort().join(",") === RECOVERY_FIELDS && recovery.pr === target.pr &&
      recovery.base === target.base && recovery.candidate === target.head && [recovery.clinical, recovery.tooling].every((sha) => SHA.test(sha)) &&
      /^[0-9a-f]{64}$/.test(recovery.compositionSha256) && Number.isSafeInteger(recovery.approvalCommentId) && recovery.approvalCommentId > 0 &&
      expires > Date.now() && new Date(expires).toISOString() === recovery.expiresAt,
    "The recovery authorization must be exact, unexpired and match the target PR and revisions.");
  }
  const api = createApi(fetchImpl);
  const jwt = await appJwt(target.key);
  const installation = await identifyInstallation(api, jwt);
  const issued = [];
  try {
    const read = await issueToken(api, jwt, installation, READ, issued);
    const bot = await api("/users/" + encodeURIComponent(APP.slug + "[bot]"), read);
    requireState(bot?.id === APP.bot && bot.login === APP.slug + "[bot]" && bot.type === "Bot", "GitHub returned a different App bot identity.");
    const pull = await verifyTarget(api, read, target);
    await resolveCiIdentity({ token: read, owner: "momomojo", repo: "Radulator", env: IDENTITIES,
      request: (token, path) => api(path, token) });
    let permissions = WRITE[target.mode];
    if (target.mode === "merge") {
      await requireAppRule(api, read);
      permissions = await mergePermissions(api, read, target, pull);
    }
    const token = target.mode === "rehearse" ? read : await issueToken(api, jwt, installation, permissions, issued);
    const env = {
      PATH: "/usr/bin:/bin", GITHUB_TOKEN: token, GITHUB_REPOSITORY: REPOSITORY, PR_NUMBER: String(target.pr),
      RADULATOR_RELEASE_TARGET_BASE_SHA: target.base, RADULATOR_RELEASE_TARGET_HEAD_SHA: target.head,
      RADULATOR_JUDGE_PUBLIC_KEYS_JSON: publicKeys, ...IDENTITIES,
      ...(recovery ? { RADULATOR_RELEASE_RECOVERY_JSON: JSON.stringify(recovery) } : {}),
      ...(target.mode === "merge" ? { RADULATOR_AUTO_MERGE_ENABLED: "true" } : {}),
    };
    const script = join(ROOT, "scripts", target.mode === "merge" ? "auto-merge.mjs" : "independent-review-gate.mjs");
    const { stdout } = await execute(script, target.mode === "rehearse" ? ["--dry-run"] : [], env);
    return safeResult(target, stdout);
  } finally {
    // Installation tokens also expire server-side. A cleanup failure must not
    // hide a completed merge or suggest that it should be submitted again.
    await Promise.allSettled(issued.map((token) => api("/installation/token", token, "DELETE")));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runReleaseApp(process.argv.slice(2)).then((result) => {
    console.log(JSON.stringify(result));
    if (result.mode === "merge" ? !result.merged : result.conclusion !== "success") process.exitCode = 2;
  }).catch((error) => {
    console.error(error instanceof ReleaseError ? error.message : "Release App failed to validate its inputs or GitHub response.");
    process.exitCode = 1;
  });
}
