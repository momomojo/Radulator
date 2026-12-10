import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  configuredPublicKeys, ENFORCEMENT_CONTEXT, evaluateGate, githubRequest,
  loadGateState, paged, REQUIRED_CONTEXT,
} from "./independent-review-gate.mjs";

const FILE = "clinical-authorization-catch-up.yml";
const BOT = 41898282;
const OVERLAP = 15 * 60 * 1000;
const BOOTSTRAP = 24 * 60 * 60 * 1000;
const MATRIX_LIMIT = 256; // GitHub Actions maximum jobs in a single matrix.

function actionsStatus(status) {
  return status.creator?.id === BOT && status.creator.login === "github-actions[bot]";
}

export async function stalePass(api, prNumber, expectedHead = null) {
  const pr = await api.get(`/pulls/${prNumber}`);
  if (pr.number !== prNumber || pr.base?.repo?.id !== api.repositoryId ||
      !/^[a-f0-9]{40}$/.test(pr.head?.sha || "")) throw new Error(`Bad GitHub identity for PR #${prNumber}.`);
  const head = pr.head.sha;
  if (expectedHead && head !== expectedHead) return null;
  const combined = await api.list(`/commits/${head}/status`, "statuses");
  const statuses = combined.filter((s) => s.context === ENFORCEMENT_CONTEXT);
  if (statuses.length > 1) throw new Error("Multiple current authorization statuses.");
  const summary = statuses[0];
  if (!summary || summary.state !== "success") return null;
  // The combined-status endpoint omits the publisher. Read the concrete status
  // rows before treating this as a prior authorization from the gate.
  const history = await api.list(`/commits/${head}/statuses`);
  const current = history.filter((row) => row.context === ENFORCEMENT_CONTEXT).sort((a, b) => b.id - a.id)[0];
  if (!current || current.id !== summary.id || current.state !== "success") {
    throw new Error(`Authorization changed during readback on ${head}.`);
  }

  if (Number.isSafeInteger(current.creator?.id) && current.creator.id > 0 && current.creator.id !== BOT &&
      current.creator.login && current.creator.login !== "github-actions[bot]") return null;
  const fingerprint = /^PASS ([a-f0-9]{64})$/.exec(current.description)?.[1];
  const checkId = /\/runs\/(\d+)$/.exec(current.target_url)?.[1];
  const repoUrl = `https://github.com/${api.repository}`;
  if (!actionsStatus(current) || !fingerprint || !checkId || current.target_url !== `${repoUrl}/runs/${checkId}`) {
    throw new Error(`Unrecognized successful authorization on ${head}.`);
  }
  const check = await api.get(`/check-runs/${checkId}`);
  if (String(check.id) !== checkId || check.html_url !== current.target_url ||
      check.app?.id !== 15368 || check.app.slug !== "github-actions" || check.name !== REQUIRED_CONTEXT ||
      check.head_sha !== head || check.status !== "completed" || check.conclusion !== "success" ||
      check.external_id !== `radulator-clinical-gate/v1/${fingerprint}`) throw new Error(`Invalid PASS check on ${head}.`);

  // New checks link directly to their PR. Older PASS fingerprints and statuses
  // were commit-wide. Only use them when the gate's full start-record history
  // unambiguously identifies one PR on that commit.
  const linked = /\/pull\/([1-9]\d*)$/.exec(check.details_url)?.[1];
  if (linked) {
    if (check.details_url !== `${repoUrl}/pull/${linked}`) throw new Error("Invalid linked PR repository.");
    if (Number(linked) !== prNumber) return null;
  } else {
    const owners = new Set();
    for (const item of history) {
      if (item.context !== ENFORCEMENT_CONTEXT || item.state !== "pending" || !actionsStatus(item)) continue;
      const match = /^Evaluating exact state for PR #(\d+) in run (\d+)$/.exec(item.description);
      if (match && item.target_url === `${repoUrl}/actions/runs/${match[2]}`) owners.add(Number(match[1]));
    }
    if (owners.size !== 1) throw new Error(`Legacy PASS has no unique originating PR on ${head}.`);
    if (!owners.has(prNumber)) return null;
  }
  const state = await api.loadState(prNumber);
  if (state.pr.headSha !== head) return null;
  const fresh = api.evaluate(state);
  if (fresh.eligible && fresh.fingerprint === fingerprint) return null;
  const readback = await api.list(`/commits/${head}/status`, "statuses");
  if (readback.find((s) => s.context === ENFORCEMENT_CONTEXT)?.id !== current.id) {
    throw new Error(`Authorization changed during evaluation on ${head}.`);
  }
  return head;
}

async function previousScanStart(api, now) {
  const path = `/actions/workflows/${FILE}/runs?event=schedule&status=success&branch=${encodeURIComponent(api.defaultBranch)}`;
  for (let page = 1; ; page++) {
    const runs = await api.get(`${path}&per_page=100&page=${page}`);
    if (!Array.isArray(runs.workflow_runs)) throw new Error("Missing GitHub catch-up history.");
    for (const run of runs.workflow_runs) {
      const started = Date.parse(run.created_at);
      if (run.event !== "schedule" || run.status !== "completed" || run.conclusion !== "success" ||
          run.path !== `.github/workflows/${FILE}` || run.head_branch !== api.defaultBranch ||
          run.repository?.id !== api.repositoryId || !Number.isSafeInteger(run.id) || run.id < 1 ||
          !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1 ||
          !Number.isFinite(started) || started > now) throw new Error("Untrusted catch-up cursor.");
      const jobs = await api.list(`/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs`, "jobs");
      const discover = jobs.find((job) => job.name === "discover");
      if (discover?.conclusion === "skipped") continue;
      if (discover?.conclusion !== "success" ||
          !discover.steps?.some((step) => step.name === "Scan updated PRs" && step.conclusion === "success")) {
        throw new Error("Scheduled run lacks a verified discovery step.");
      }
      return started;
    }
    if (runs.workflow_runs.length < 100) return null;
  }
}

export async function discoverCatchUp(api, now = Date.now()) {
  const previousStart = await previousScanStart(api, now);
  let since;
  if (previousStart !== null) {
    since = previousStart - OVERLAP;
  } else {
    // First installation (or expired Actions history) needs a stable baseline:
    // repeated failed bootstrap attempts must never slide the lookback forward.
    const workflow = await api.get(`/actions/workflows/${FILE}`);
    const created = Date.parse(workflow.created_at);
    if (workflow.path !== `.github/workflows/${FILE}` || !Number.isFinite(created) || created > now) {
      throw new Error("Missing registered catch-up workflow baseline.");
    }
    since = created - BOOTSTRAP;
  }
  // Creation order is stable when concurrently updated issues join the window.
  // Updates during this run also remain in the next run's overlapped window.
  const issues = await api.list(`/issues?state=all&sort=created&direction=asc&since=${encodeURIComponent(new Date(since).toISOString())}`);
  const pulls = new Set(issues.filter((issue) => issue.pull_request).map((issue) => issue.number));
  if (previousStart === null) for (const pr of await api.list("/pulls?state=open")) pulls.add(pr.number);
  const targets = [];
  const errors = [];
  for (const number of pulls) {
    try {
      if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid PR number.");
      const head = await stalePass(api, number);
      if (head) targets.push({ number, head });
    } catch (error) {
      errors.push(`PR #${number}: ${error.message}`);
    }
    if (targets.length > MATRIX_LIMIT) break;
  }
  // The workflow finishes red after applying a partial batch. Only a fully
  // successful scan advances the timestamp, so a later sweep resumes the rest.
  return { targets: targets.slice(0, MATRIX_LIMIT), incomplete: targets.length > MATRIX_LIMIT || errors.length > 0, errors };
}

export function catchUpApi(env) {
  const token = env.GITHUB_TOKEN;
  const repository = env.GITHUB_REPOSITORY;
  const [owner, repo] = repository.split("/");
  const path = `/repos/${repository}`;
  const config = {
    expectedWorkflowId: Number(env.RADULATOR_E2E_WORKFLOW_ID),
    expectedCiAppId: Number(env.RADULATOR_CI_APP_ID),
    publicKeys: configuredPublicKeys(env),
  };
  return {
    repository, repositoryId: Number(env.GITHUB_REPOSITORY_ID), defaultBranch: env.DEFAULT_BRANCH,
    get: (route) => githubRequest(token, path + route),
    list: (route, key) => paged(token, path + route, key),
    loadState: (number) => loadGateState(token, owner, repo, number, config),
    evaluate: evaluateGate,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { targets, incomplete, errors } = await discoverCatchUp(catchUpApi(process.env));
  for (const error of errors) console.error(error);
  await appendFile(process.env.GITHUB_OUTPUT, `targets=${JSON.stringify(targets)}\nincomplete=${incomplete}\n`);
}
