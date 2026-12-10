import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { sourceAuditCommand, parseArgs } from "../run-source-audits.mjs";

const file = "scripts/audit-fleischner-primary-source.test.mjs";
const wrapper = "scripts/verify-fleischner-source-reuse.mjs";
const audit = { id: "fleischner", test: file, command: ["node", file] };

test("only an installed, unchanged protected policy can reuse evidence", t => {
  const cwd = mkdtempSync(join(tmpdir(), "fleischner-policy-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "Policy test");
  git("config", "user.email", "test@example.invalid");
  const commit = () => { git("add", "."); git("commit", "-qm", "state"); return git("rev-parse", "HEAD"); };
  writeFileSync(join(cwd, "unrelated"), "before");
  const noPolicy = commit();
  const paths = [wrapper, "scripts/lib/fleischner-signed-evidence.mjs", "scripts/lib/fleischner-reuse-contract.mjs",
    "scripts/release-policy.mjs", "docs/evidence/fleischner-2017-source-receipt.json"];
  for (const path of paths) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), "reviewed");
  }
  const base = commit();
  writeFileSync(join(cwd, "unrelated"), "after");
  const head = commit();
  const choose = (overrides = {}) => sourceAuditCommand({ cwd, audit, base, head, ...overrides });
  assert.deepEqual(choose(), ["node", wrapper]);
  for (const opts of [{ base: noPolicy, head: base }, { base: "" }, { base: head, head: base },
    { freshSources: true }, { head: "invalid" }]) assert.deepEqual(choose(opts), audit.command);
  const other = { ...audit, id: "aast" };
  assert.deepEqual(choose({ audit: other }), other.command);
  for (const path of paths) {
    git("checkout", "-q", "--detach", head);
    writeFileSync(join(cwd, path), "candidate replacement");
    assert.deepEqual(choose({ head: commit() }), audit.command, path);
  }
  assert.ok(parseArgs(["--all", "--fresh-sources"], cwd).freshSources);
});
