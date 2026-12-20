#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { appendFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const CHECKS = [
  { name: "home", path: "/", expected: /Radulator/i },
  { name: "known-calculator", path: "/calculators/meld-na/", expected: /MELD-Na Score Calculator/i },
  { name: "sitemap", path: "/sitemap.xml", expected: /\/calculators\/meld-na\//i },
];
const SHA_PATTERN = /^[0-9a-f]{40}$/;

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function wait(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function deploymentChecks(sha, runId, attempt) {
  const deployment = {
    path: "/releases/deployment.json", mismatch: "SERVING_ATTEMPT_MISMATCH",
    accepts: data => data?.schema === "radulator-pages/v1" && data.sha === sha &&
      data.runId === runId && data.attempt === attempt,
  };
  return [
    { name: "release-sha", path: `/releases/${sha}.json`, mismatch: "RELEASE_SHA_MISMATCH",
      accepts: data => data?.schema === "radulator-release/v1" && data.sha === sha },
    { name: "deployment-start", ...deployment },
    ...CHECKS,
    { name: "deployment-end", ...deployment },
  ];
}

async function smokeAttempt(baseUrl, fetchImpl, targets) {
  const checks = [];
  for (const check of targets) {
    const url = new URL(check.path, baseUrl);
    url.searchParams.set("check", randomUUID());
    const failure = (reasonCode, summary) => ({ ok: false, reasonCode, failedCheck: check.name, summary, checks });
    let response, body;
    try {
      response = await fetchImpl(url.toString(), {
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
        headers: { "cache-control": "no-cache", "user-agent": "radulator-post-deploy-smoke/v1" },
      });
      body = await response.text();
    } catch (error) {
      return failure("NETWORK_FAILURE", `${check.name} request failed: ${error.message}`);
    }
    checks.push({ name: check.name, url: url.toString(), status: response.status, sha256: sha256(body) });
    if (!response.ok || response.status !== 200) return failure("HTTP_FAILURE", `${check.name} returned HTTP ${response.status}.`);
    if (check.accepts) {
      let data;
      try { data = JSON.parse(body); } catch { data = null; }
      if (!check.accepts(data)) return failure(check.mismatch, `${check.name} does not match the expected release.`);
    } else if (!check.expected.test(body)) {
      return failure("CONTENT_MISMATCH", `${check.name} did not contain its expected content.`);
    }
  }
  return { ok: true, reasonCode: "SMOKE_PASS", summary: "Production home, known calculator, and sitemap passed.", checks };
}

export async function smokeSite(baseUrl, {
  fetchImpl = fetch, attempts = 6, delayMs = 10_000, expectedSha = null, runId, runAttempt,
} = {}) {
  if (!Number.isSafeInteger(attempts) || attempts < 1) throw new Error("attempts must be a positive integer.");
  if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error("delayMs must be non-negative.");
  const normalized = `${baseUrl || ""}`.replace(/\/+$/, "");
  const parsed = new URL(normalized);
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) throw new Error("baseUrl must use HTTP or HTTPS.");
  if (expectedSha !== null && !SHA_PATTERN.test(expectedSha)) throw new Error("expectedSha must be an immutable 40-character SHA.");

  if (expectedSha && ![runId, runAttempt].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error("Production smoke requires the workflow run ID and attempt.");
  }
  const targets = expectedSha ? deploymentChecks(expectedSha, runId, runAttempt) : CHECKS;
  let result;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    result = await smokeAttempt(normalized, fetchImpl, targets);
    result.attempt = attempt;
    if (result.ok) break;
    if (attempt < attempts && delayMs) await wait(delayMs);
  }
  return {
    ...result,
    ...(result.ok && expectedSha && { receipt: `${expectedSha}/${runId}/${runAttempt}` }),
    baseUrl: normalized,
    attemptsConfigured: attempts,
    verifiedAt: new Date().toISOString(),
  };
}

function argument(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback;
}

async function run() {
  const baseUrl = argument("--base-url", "https://radulator.com");
  const attempts = Number(argument("--attempts", "6"));
  const delayMs = Number(argument("--delay-ms", "10000"));
  const output = argument("--output");
  const expectedSha = argument("--expected-sha");
  if (!expectedSha) throw new Error("--expected-sha is required for production smoke verification.");
  const result = await smokeSite(baseUrl, {
    attempts, delayMs, expectedSha,
    runId: Number(argument("--run-id")), runAttempt: Number(argument("--run-attempt")),
  });
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (output) await writeFile(output, serialized, "utf8");
  if (result.ok && process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `receipt=${result.receipt}\n`);
  }
  console.log(serialized.trimEnd());
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
