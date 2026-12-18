#!/usr/bin/env node
import { appendFile, mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
export const RELEASE_MARKER_SCHEMA = "radulator-release/v1";

export function pagesArtifactName({ sha, runId, attempt }) {
  if (!SHA_PATTERN.test(sha || "")) throw new Error("Release marker requires an immutable 40-character SHA.");
  if (![runId, attempt].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error("Release marker requires a positive workflow run ID and attempt.");
  }
  return `github-pages-${sha}-${runId}-${attempt}`;
}

export async function writeReleaseMarker({ distDir, sha, runId, attempt }) {
  const artifact = pagesArtifactName({ sha, runId, attempt });
  const root = path.resolve(distDir || "");
  const details = await stat(root);
  if (!details.isDirectory()) throw new Error("Release marker destination must be the completed build directory.");
  const releases = path.join(root, "releases");
  await mkdir(releases, { recursive: true });
  const destination = path.join(releases, `${sha}.json`);
  const marker = { schema: RELEASE_MARKER_SCHEMA, sha };
  await writeFile(destination, `${JSON.stringify(marker)}\n`, "utf8");
  // Keep the SHA marker stable for existing rollback consumers. The second
  // marker travels inside the same Pages artifact, including on redeploys.
  const serving = { schema: "radulator-pages/v1", sha, runId, attempt };
  await writeFile(path.join(releases, "deployment.json"), `${JSON.stringify(serving)}\n`, "utf8");
  return { ...marker, path: destination, artifact };
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : null;
}

async function run() {
  const result = await writeReleaseMarker({
    distDir: argument("--dist"), sha: argument("--sha"),
    runId: Number(process.env.GITHUB_RUN_ID), attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
  });
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `artifact=${result.artifact}\n`, "utf8");
  console.log(JSON.stringify(result));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
