import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { publicJudgeMap, runReleaseApp } from "./release-app.mjs";
const repo = { id: 1027532341, full_name: "momomojo/Radulator", fork: false };
const app = { id: 5999291, slug: "radulator-clinical-release" };
const bot = { id: 363274941, login: app.slug + "[bot]", type: "Bot" };
const base = "1".repeat(40);
const head = "2".repeat(40);
const current = { number: 351, state: "open", changed_files: 1, base: { repo, ref: "main", sha: base }, head: { repo, sha: head } };
const repoPath = "/repos/momomojo/Radulator";
const appKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = () => generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" });
const judges = {
  "radulator-primary-v1": { role: "primary", profile: "radulator", publicKey: publicPem() },
  "radulator-verification-v1": { role: "verification", profile: "default", publicKey: publicPem() },
};
const trustDigest = createHash("sha256").update(JSON.stringify(Object.entries(judges).sort(([a], [b]) => a.localeCompare(b))
  .map(([id, v]) => [id, v.role, v.profile, createPublicKey(v.publicKey).export({ format: "der", type: "spki" }).toString("hex")]))).digest("hex");
const rule = { type: "required_status_checks", parameters: { strict_required_status_checks_policy: true,
  required_status_checks: [{ context: "Radulator Release App Authorization", integration_id: app.id }] } };

async function fixture(t, mode, change = () => {}) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), "radulator-release-app-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = join(dir, "app.pem");
  const publicKeys = join(dir, "judges.json");
  await writeFile(key, appKeys.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  await writeFile(publicKeys, JSON.stringify(judges), { mode: 0o600 });
  const argv = [mode, "--pr", "351", "--base", base, "--head", head, "--app-key-file", key,
    "--judge-public-keys-file", publicKeys];
  const mints = [];
  const children = [];
  const routes = [];
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(options.redirect, "error");
    const path = new URL(url).pathname;
    routes.push(path);
    let body;
    const jwt = options.headers.Authorization.replace(/^Bearer /, "");
    const tokenEndpoint = /^\/app\/installations\/\d+\/access_tokens$/.test(path);
    if (path === "/app" || path === repoPath + "/installation" || tokenEndpoint) {
      const [h, p, s] = jwt.split(".");
      assert.equal(JSON.parse(Buffer.from(h, "base64url")).alg, "RS256");
      const claims = JSON.parse(Buffer.from(p, "base64url"));
      assert.equal(String(claims.iss), String(app.id));
      assert.ok(claims.exp - claims.iat <= 600);
      assert.ok(verify("RSA-SHA256", Buffer.from(h + "." + p), appKeys.publicKey, Buffer.from(s, "base64url")));
    } else {
      assert.ok(jwt.startsWith("synthetic-installation-"));
    }
    if (path === "/installation/token" && options.method === "DELETE") return new Response(null, { status: 204 });
    if (path === "/app") body = app;
    else if (path === repoPath + "/installation") body = { id: 187642669, app_id: app.id, app_slug: app.slug,
      account: { login: "momomojo", id: 35302851 }, repository_selection: "selected", suspended_at: null };
    else if (tokenEndpoint) {
      const request = JSON.parse(options.body);
      mints.push(request);
      assert.deepEqual(request.repository_ids, [repo.id]);
      body = { token: "synthetic-installation-" + mints.length, expires_at: new Date(Date.now() + 3600_000).toISOString(),
        permissions: { metadata: "read", ...request.permissions }, repository_selection: "selected", repositories: [repo] };
    } else if (path === "/installation/repositories") body = { total_count: 1, repositories: [repo] };
    else if (decodeURIComponent(path) === "/users/" + bot.login) body = bot;
    else if (path === repoPath + "/pulls/351") body = current;
    else if (path === repoPath + "/pulls/351/files") body = [{ filename: ".github/workflows/e2e-tests.yml", status: "modified" }];
    else if (path === repoPath + "/actions/workflows/e2e-tests.yml") body = { id: 227376261, state: "active", path: ".github/workflows/e2e-tests.yml" };
    else if (path === repoPath + "/rules/branches/main") body = [rule];
    else throw new Error("unexpected test endpoint");
    const altered = change(path, structuredClone(body));
    return Response.json(altered === undefined ? body : altered, { status: options.method === "POST" ? 201 : 200 });
  };
  const execute = async (script, args, env) => {
    children.push({ script: basename(script), args, env });
    return { stdout: mode === "merge"
      ? JSON.stringify({ ok: true, reasonCode: "MERGED", merged: true, pr: 351, headSha: head, mergeSha: "3".repeat(40),
        mergeReceipt: { parents: [base, head], treeSha: "8".repeat(40) }, deploymentDispatched: false })
      : JSON.stringify({ pr: 351, conclusion: "success", reasonCode: "PASS", headSha: head, fingerprint: "a".repeat(64), dryRun: mode === "rehearse" }) };
  };
  return { argv, key, publicKeys, dir, mints, children, routes,
    run: () => runReleaseApp(argv, { fetchImpl, execute, verifyHost: async () => {}, trustOwner: process.geteuid(), trustDigest }) };
}

test("rehearsal obtains an installation token with read-only permissions and runs only the dry gate", async (t) => {
  const f = await fixture(t, "rehearse");
  const result = await f.run();
  assert.equal(f.children.length, 1);
  const child = f.children[0];
  assert.equal(child.script, "independent-review-gate.mjs");
  assert.deepEqual(child.args, ["--dry-run"]);
  assert.equal(f.mints.length, 1);
  assert.ok(Object.values(f.mints[0].permissions).every((p) => p === "read"));
  assert.equal(child.env.RADULATOR_RELEASE_APP_ID, String(app.id));
  assert.equal(child.env.RADULATOR_RELEASE_APP_BOT_ID, String(bot.id));
  assert.equal(child.env.RADULATOR_CI_APP_ID, "15368");
  assert.equal(child.env.RADULATOR_RELEASE_TARGET_HEAD_SHA, head);
  assert.equal(child.env.RADULATOR_RELEASE_TARGET_BASE_SHA, base);
  assert.equal(child.env.GH_TOKEN, undefined);
  assert.equal(child.env.NODE_OPTIONS, undefined);
  assert.equal(JSON.stringify(result).includes("synthetic-installation"), false);
});

test("publication authority writes only checks and statuses", async (t) => {
  const f = await fixture(t, "publish");
  await f.run();
  assert.deepEqual(Object.keys(f.mints.at(-1).permissions).filter((k) => f.mints.at(-1).permissions[k] === "write").sort(), ["checks", "statuses"]);
  assert.deepEqual(f.children[0].args, []);
});

test("a workflow-changing merge obtains contents and workflow writes and relies on the main push", async (t) => {
  const f = await fixture(t, "merge");
  const result = await f.run();
  assert.equal(f.children[0].script, "auto-merge.mjs");
  assert.deepEqual(Object.keys(f.mints.at(-1).permissions).filter((k) => f.mints.at(-1).permissions[k] === "write").sort(), ["contents", "workflows"]);
  assert.equal(f.children[0].env.RADULATOR_AUTO_MERGE_ENABLED, "true");
  assert.equal(result.deploymentDispatched, false);
  assert.deepEqual(result.mergeReceipt, { parents: [base, head], treeSha: "8".repeat(40) });
  assert.equal(f.routes.filter((p) => p === "/installation/token").length, 2);
});

test("only changes to workflow paths can broaden a merge token", async (t) => {
  for (const [files, workflows] of [
    [[{ filename: "src/test.js", status: "modified" }], undefined],
    [[{ filename: "docs/example.yml", previous_filename: ".github/workflows/old.yml", status: "renamed" }], "write"],
  ]) {
    const f = await fixture(t, "merge", (p) => p.endsWith("/files") ? files : undefined);
    await f.run();
    assert.equal(f.mints.at(-1).permissions.workflows, workflows);
  }
  const partial = await fixture(t, "merge", (p) => p.endsWith("/files") ? [] : undefined);
  await assert.rejects(partial.run);
  assert.ok(partial.mints.every((item) => item.permissions.contents === "read"));
});

test("rejects a ruleset bound only to Actions before minting merge authority", async (t) => {
  const f = await fixture(t, "merge", (path, value) => {
    if (path.endsWith("/rules/branches/main")) {
      value[0].parameters.required_status_checks[0].integration_id = 15368;
      return value;
    }
  });
  await assert.rejects(f.run);
  assert.equal(f.children.length, 0);
  assert.ok(f.mints.every((m) => m.permissions.contents !== "write"));
});

test("rejects stale or forked targets, wrong App, bot, installation, repository scope and extra token permissions", async (t) => {
  const faults = [
    ["/app", (v) => ({ ...v, slug: "another-app" })],
    ["/installation", (v) => ({ ...v, app_id: 15368 })],
    ["/installation", (v) => ({ ...v, id: 123 })],
    ["/installation", (v) => ({ ...v, suspended_at: "2026-01-01T00:00:00Z" })],
    ["/repositories", (v) => ({ ...v, total_count: 2 })],
    ["/access_tokens", (v) => ({ ...v, permissions: { ...v.permissions, administration: "write" } })],
    ["/pulls/351", (v) => ({ ...v, base: { ...v.base, ref: "develop" } })],
    ["/pulls/351", (v) => ({ ...v, head: { ...v.head, sha: base } })],
    ["/pulls/351", (v) => ({ ...v, head: { ...v.head, repo: { ...repo, id: 1 } } })],
    ["/users/" + bot.login, (v) => ({ ...v, id: 1 })],
  ];
  for (const [suffix, replace] of faults) {
    const f = await fixture(t, "rehearse", (p, v) => decodeURIComponent(p).endsWith(suffix) ? replace(v) : undefined);
    await assert.rejects(f.run);
    assert.equal(f.children.length, 0);
  }
});

test("rejects a shared or symlinked App key and missing or duplicate judge identities", async (t) => {
  const f = await fixture(t, "rehearse");
  await chmod(f.key, 0o644);
  await assert.rejects(f.run);
  await chmod(f.key, 0o600);
  const link = join(f.dir, "link.pem");
  await symlink(f.key, link);
  f.argv[f.argv.indexOf(f.key)] = link;
  await assert.rejects(f.run);
  f.argv[f.argv.indexOf(link)] = f.key;
  const primary = judges["radulator-primary-v1"];
  const verification = judges["radulator-verification-v1"];
  await writeFile(f.publicKeys, JSON.stringify({ "radulator-primary-v1": primary }));
  await assert.rejects(f.run);
  await writeFile(f.publicKeys, JSON.stringify({ ...judges, "radulator-verification-v1": { ...verification, publicKey: primary.publicKey } }));
  await assert.rejects(f.run);
  await writeFile(f.publicKeys, JSON.stringify({ ...judges, "radulator-verification-v1": { ...verification, publicKey: publicPem() } }));
  await assert.rejects(f.run);
  await writeFile(f.publicKeys, JSON.stringify({ ...judges, extra: { ...primary, publicKey: publicPem() } }));
  await assert.rejects(f.run);
  assert.deepEqual(f.routes, []);
});

test("production paths are enforced before any credentials or network use", async (t) => {
  const f = await fixture(t, "rehearse");
  await assert.rejects(() => runReleaseApp(f.argv), /service account|installed control/i);
  assert.deepEqual(f.routes, []);
});

test("provisioning always authenticates the pinned production judge map", () => {
  assert.throws(() => publicJudgeMap(JSON.stringify(judges), trustDigest), /pinned independent/);
});

test("the installer invokes the pinned public-map validator without starting the release CLI", async (t) => {
  const revision = await mkdtemp(join(tmpdir(), "release revision "));
  t.after(() => rm(revision, { recursive: true, force: true }));
  await mkdir(join(revision, "bin"));
  await symlink(process.execPath, join(revision, "bin", "node"));
  await symlink(fileURLToPath(new URL("../../", import.meta.url)), join(revision, "ops"));
  const installer = fileURLToPath(new URL("provision-release-host.sh", import.meta.url));
  const result = spawnSync("/bin/bash", ["-c", 'source "$1"; normalize_judge_map "$2"', "test", installer, revision], {
    cwd: "/", input: JSON.stringify(judges), encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /public judge keys do not match the pinned independent release authorities/);
  assert.doesNotMatch(result.stderr, /Choose rehearse, publish, or merge/);
});

test("only exact unexpired recovery input for the target reaches the trusted gate", async (t) => {
  const f = await fixture(t, "rehearse");
  const file = join(f.dir, "recovery.json");
  f.argv.push("--recovery-file", file);
  const exact = { repository: repo.full_name, repositoryId: repo.id, pr: 351, base, candidate: head,
    clinical: "4".repeat(40), tooling: "5".repeat(40), compositionSha256: "6".repeat(64),
    approvalCommentId: 123, expiresAt: new Date(Date.now() + 3600_000).toISOString() };
  for (const alter of [{ candidate: base }, { extra: true }, { expiresAt: "2000-01-01T00:00:00.000Z" }, { compositionSha256: "invalid" }]) {
    await writeFile(file, JSON.stringify({ ...exact, ...alter }), { mode: 0o600 });
    await assert.rejects(f.run, /recovery authorization/i);
  }
  assert.deepEqual(f.routes, []);
  await writeFile(file, JSON.stringify(exact));
  await f.run();
  assert.deepEqual(JSON.parse(f.children[0].env.RADULATOR_RELEASE_RECOVERY_JSON), exact);
});

test("an interrupted desktop transfer records its failure and removes the temporary recipient", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "release-transfer-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const scratch = join(dir, "scratch");
  const config = join(dir, "config");
  await mkdir(scratch);
  await mkdir(config);
  const attempt = "7".repeat(32);
  const envelope = join(dir, attempt + ".cms");
  await writeFile(envelope + ".failed", "");
  const installer = fileURLToPath(new URL("provision-release-host.sh", import.meta.url));
  const result = spawnSync("/bin/bash",
    ["-c", 'set -euo pipefail; source "$1"; receive_key "$2" unused "$3" "$4"', "test", installer, envelope, scratch, config],
    { encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Desktop could not deliver/);
  const receipt = JSON.parse(await readFile(join(config, "enrollment-result.json"), "utf8"));
  assert.equal(receipt.attempt, attempt);
  assert.equal(receipt.step, "desktop_transfer_failed");
  assert.ok(Number.isFinite(Date.parse(receipt.time)));
  assert.deepEqual(await readdir(config), ["enrollment-result.json"]);
  assert.ok(!(await readdir(scratch)).includes("recipient.key"));
});
