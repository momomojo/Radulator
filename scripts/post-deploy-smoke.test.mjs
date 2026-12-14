#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { smokeSite } from "./post-deploy-smoke.mjs";

const deployed = { schema: "radulator-pages/v1", sha: "a".repeat(40), runId: 71, attempt: 2 };
const expected = { expectedSha: deployed.sha, runId: 71, runAttempt: 2, delayMs: 0, attempts: 1 };
for (const stale of [{ runId: 69 }, { attempt: 1 }, { sha: "b".repeat(40) }, { schema: "legacy" }]) {
  for (const slot of [0, 1]) {
    const reads = [];
    const result = await smokeSite("https://radulator.com", { ...expected, fetchImpl: async (url, options) => {
      const path = new URL(url).pathname;
      if (path === "/releases/deployment.json") {
        assert.equal(options.redirect, "error");
        assert.equal(options.cache, "no-store");
        assert.ok(new URL(url).searchParams.get("check"));
        reads.push(url);
        return Response.json(reads.length === slot + 1 ? { ...deployed, ...stale } : deployed);
      }
      if (path.startsWith("/releases/")) return Response.json({ schema: "radulator-release/v1", sha: deployed.sha });
      return new Response("Radulator MELD-Na Score Calculator /calculators/meld-na/");
    } });
    assert.equal(result.ok, false, "the same SHA cannot prove which deployment smoke exercised");
    assert.equal(result.reasonCode, "SERVING_ATTEMPT_MISMATCH");
    assert.equal(result.receipt, undefined);
    assert.equal(new Set(reads).size, slot + 1);
  }
}
await assert.rejects(smokeSite("https://radulator.com", { ...expected, runAttempt: 0 }), /attempt/);

async function withServer(routes, test) {
  const server = http.createServer((request, response) => {
    const route = routes[request.url.split("?")[0]] || { status: 404, body: "not found" };
    response.writeHead(route.status, { "content-type": route.type || "text/html; charset=utf-8" });
    response.end(route.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await test(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

await withServer({
  "/releases/deployment.json": { status: 200, body: JSON.stringify(deployed) },
  [`/releases/${"a".repeat(40)}.json`]: {
    status: 200,
    type: "application/json",
    body: JSON.stringify({ schema: "radulator-release/v1", sha: "a".repeat(40) }),
  },
  "/": { status: 200, body: "<title>Radulator | Medical Calculators</title>" },
  "/calculators/meld-na/": { status: 200, body: "<title>MELD-Na Score Calculator | Radulator</title>" },
  "/sitemap.xml": { status: 200, type: "application/xml", body: "<loc>https://radulator.com/calculators/meld-na/</loc>" },
}, async (site) => {
  const result = await smokeSite(site, expected);
  assert.equal(result.ok, true);
  assert.equal(result.receipt, `${deployed.sha}/71/2`);
  assert.deepEqual(result.checks.map((check) => check.name), ["release-sha", "deployment-start", "home", "known-calculator", "sitemap", "deployment-end"]);
  assert.equal(result.checks.every((check) => check.status === 200 && check.sha256.length === 64), true);
  const work = await mkdtemp(join(tmpdir(), "radulator-smoke-"));
  try {
    const stepOutput = join(work, "step");
    const report = join(work, "production-smoke.json");
    const cli = attempt => promisify(execFile)(process.execPath, [
      fileURLToPath(new URL("./post-deploy-smoke.mjs", import.meta.url)), "--base-url", site,
      "--expected-sha", deployed.sha, "--run-id", "71", "--run-attempt", String(attempt),
      "--attempts", "1", "--output", report,
    ], { env: { GITHUB_OUTPUT: stepOutput } });
    await assert.rejects(cli(3), error => error.code === 1);
    assert.equal(JSON.parse(await readFile(report, "utf8")).reasonCode, "SERVING_ATTEMPT_MISMATCH");
    await assert.rejects(readFile(stepOutput), { code: "ENOENT" });
    await cli(2);
    assert.equal(JSON.parse(await readFile(report, "utf8")).receipt, result.receipt);
    assert.equal(await readFile(stepOutput, "utf8"), `receipt=${result.receipt}\n`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

await withServer({
  [`/releases/${"a".repeat(40)}.json`]: {
    status: 200,
    type: "application/json",
    body: JSON.stringify({ schema: "radulator-release/v1", sha: "b".repeat(40) }),
  },
  "/": { status: 200, body: "Radulator" },
}, async (site) => {
  const result = await smokeSite(site, expected);
  assert.equal(result.ok, false);
  assert.equal(result.reasonCode, "RELEASE_SHA_MISMATCH");
  assert.equal(result.failedCheck, "release-sha");
});

await withServer({
  "/": { status: 200, body: "not the expected site" },
  "/calculators/meld-na/": { status: 200, body: "MELD-Na Score Calculator | Radulator" },
  "/sitemap.xml": { status: 200, body: "meld-na" },
}, async (site) => {
  const result = await smokeSite(site, { attempts: 1, delayMs: 0 });
  assert.equal(result.ok, false);
  assert.equal(result.reasonCode, "CONTENT_MISMATCH");
  assert.equal(result.failedCheck, "home");
});

await withServer({
  "/": { status: 200, body: "Radulator" },
  "/calculators/meld-na/": { status: 503, body: "unavailable" },
  "/sitemap.xml": { status: 200, body: "meld-na" },
}, async (site) => {
  const result = await smokeSite(site, { attempts: 1, delayMs: 0 });
  assert.equal(result.ok, false);
  assert.equal(result.reasonCode, "HTTP_FAILURE");
  assert.equal(result.failedCheck, "known-calculator");
});

console.log("post-deployment smoke tests passed");
