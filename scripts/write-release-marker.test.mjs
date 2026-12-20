#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { writeReleaseMarker } from "./write-release-marker.mjs";

const SHA = "a".repeat(40);
const temporary = await mkdtemp(path.join(os.tmpdir(), "radulator-release-marker-"));
try {
  const input = { distDir: temporary, sha: SHA, runId: 54, attempt: 1 };
  const result = await writeReleaseMarker(input);
  assert.equal(result.sha, SHA);
  assert.equal(result.artifact, `github-pages-${SHA}-54-1`);
  const marker = JSON.parse(await readFile(result.path, "utf8"));
  assert.deepEqual(marker, { schema: "radulator-release/v1", sha: SHA });
  const serving = () => readFile(path.join(temporary, "releases", "deployment.json"), "utf8").then(JSON.parse);
  assert.deepEqual(await serving(), { schema: "radulator-pages/v1", sha: SHA, runId: 54, attempt: 1 });
  await writeReleaseMarker({ ...input, runId: 40, attempt: 2 });
  assert.deepEqual(await serving(), { schema: "radulator-pages/v1", sha: SHA, runId: 40, attempt: 2 });
  for (const invalid of [{ runId: undefined }, { runId: -1 }, { attempt: 0 }, { attempt: 1.5 }]) {
    await assert.rejects(() => writeReleaseMarker({ ...input, ...invalid }), /attempt/);
  }
  await assert.rejects(() => writeReleaseMarker({ distDir: temporary, sha: "main" }), /SHA/);
} finally {
  await rm(temporary, { recursive: true, force: true });
}

console.log("immutable release marker tests passed");
