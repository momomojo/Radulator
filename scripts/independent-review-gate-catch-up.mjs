import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  checkBindsPull, configuredPublicKeys, ENFORCEMENT_CONTEXT, evaluateGate, gateReceiptId, githubRequest, InsufficientStatusCapacity,
  loadGateState, paged, passOutputMatches, RECORD_SCHEMA, REQUIRED_CONTEXT, requirePublicationCapacity,
} from "./independent-review-gate.mjs";

const FILE = "clinical-authorization-catch-up.yml";
const BOT = 41898282;
const OVERLAP = 15 * 60 * 1000;
const BOOTSTRAP = 24 * 60 * 60 * 1000;
const OPEN_BATCH = 40; // Bound full gate reads independently of issue activity.
const MATRIX_LIMIT = 256; // GitHub Actions maximum jobs in a single matrix.

function actionsStatus(status) {
  return status.creator?.id === BOT && status.creator.login === "github-actions[bot]";
}

function interruptedOwner(row, repoUrl) {
  if (row.context !== ENFORCEMENT_CONTEXT) return null;
  const match = row.state === "pending"
    ? /^Evaluating exact state for PR #([1-9]\d*) in run ([1-9]\d*)$/.exec(row.description)
    : row.state === "failure" && /^Publication interrupted for PR #([1-9]\d*) in run ([1-9]\d*)$/.exec(row.description);
  return match && row.target_url === `${repoUrl}/actions/runs/${match[2]}`
    ? { number: Number(match[1]), run: Number(match[2]) } : null;
}

async function completedWriter(api, runId, url) {
  const run = await api.get(`/actions/runs/${runId}`);
  return run.id === runId && run.repository?.id === api.repositoryId && run.html_url === url &&
    [`.github/workflows/${FILE}`, ".github/workflows/independent-review-gate.yml"].includes(run.path) &&
    run.status === "completed";
}

function ready(pr) {
  return pr.state === "open" && pr.draft === false && ["develop", "main"].includes(pr.base.ref) &&
    pr.head.repo?.id === pr.base.repo.id && pr.labels?.some(label => label.name === "ready-for-gate");
}

function deferredReason(row) {
  if (row?.state === "failure") return /^(PRODUCTION_ALIGNMENT_UNVERIFIED|PR_NOT_OPEN_READY) [a-f0-9]{64}$/.exec(row.description)?.[1];
  if (row?.state === "pending") {
    return /^(MISSING_JUDGE_ROLE|STALE_ATTESTATION|PROMOTION_READ_UNAVAILABLE|CI_NOT_EXACT_SUCCESS|READY_LABEL_MISSING|PR_NOT_OPEN_READY) [a-f0-9]{64}$/.exec(row.description)?.[1];
  }
}

function linkedPull(check) {
  return Number(/^radulator-clinical-gate\/v2\/([1-9]\d*)\//.exec(check.external_id)?.[1]);
}

// A commit status is shared, but its authorization always belongs to
// one PR. Never hand a sibling's receipt to the merger.
async function recoverSibling(api, pr, owner, head, history, repoUrl) {
  if (!ready(pr)) return false;
  const closedOwner = async () => {
    const previous = await api.get(`/pulls/${owner}`);
    return previous.number === owner && previous.state === "closed" &&
      previous.base?.repo?.id === api.repositoryId && previous.head?.repo?.id === api.repositoryId &&
      previous.head.sha === head;
  };
  if (!await closedOwner()) return false;
  const seen = history.some(row => actionsStatus(row) && interruptedOwner(row, repoUrl)?.number === pr.number);
  if (!seen) return true; // Missed first evaluation. No authorization is inferred.
  const state = await api.loadState(pr.number);
  if (state.pr.number !== pr.number || state.pr.repositoryId !== api.repositoryId ||
      state.pr.headSha !== head || state.pr.baseSha !== pr.base.sha || state.pr.baseRef !== pr.base.ref) return false;
  const fresh = api.evaluate(state);
  if (!fresh.eligible || fresh.reasonCode !== "PASS" || fresh.conclusion !== "success" ||
      fresh.headSha !== head || fresh.baseSha !== pr.base.sha) return false;
  // Check for a reopen or branch change during evidence collection.
  // The caller still needs to publish and verify a brand new receipt.
  const target = await api.get(`/pulls/${pr.number}`);
  return target.number === pr.number && ready(target) && target.base.repo.id === api.repositoryId &&
    target.head.sha === head && target.base.ref === pr.base.ref && target.base.sha === pr.base.sha && await closedOwner();
}

function legacyOwners(history, repoUrl) {
  const owners = new Set();
  for (const item of history) {
    const owner = interruptedOwner(item, repoUrl);
    if (owner && actionsStatus(item)) owners.add(owner.number);
  }
  return owners;
}

async function deferralOwner(api, row, head, reason, history, prNumber) {
  if (!reason || deferredReason(row) !== reason) return false;
  const fp = row.description.split(" ")[1];
  const id = /\/runs\/([1-9]\d*)$/.exec(row.target_url)?.[1];
  if (!id || !actionsStatus(row) ||
      row.target_url !== `https://github.com/${api.repository}/runs/${id}`) return false;
  const check = await api.get(`/check-runs/${id}`);
  if (check.id !== Number(id) || check.html_url !== row.target_url || check.name !== REQUIRED_CONTEXT ||
      check.head_sha !== head || check.app?.id !== 15368 || check.app.slug !== "github-actions" ||
      check.status !== "completed" || check.conclusion !== (row.state === "pending" ? "neutral" : "failure")) return false;
  let result;
  try { result = JSON.parse(check.output.text); } catch { return false; }
  if (result?.schema !== RECORD_SCHEMA || result.policy_mode !== "active" || !/^[a-f0-9]{40}$/.test(result.base_sha) ||
      result.head_sha !== head || result.reason_code !== reason ||
      result.evaluation_fingerprint !== fp || result.eligible !== false) return false;
  if (check.external_id === `radulator-clinical-gate/v1/${fp}`) {
    // A legacy neutral wait is a wake-up hint only. Match its actual
    // preceding bot run and reject ambiguous or cross-PR histories.
    if (row.state !== "pending" || "pull_request_url" in result ||
        (check.details_url != null && check.details_url !== check.html_url)) return false;
    const repoUrl = `https://github.com/${api.repository}`;
    const owners = legacyOwners(history, repoUrl);
    const start = history.filter(s => s.context === ENFORCEMENT_CONTEXT && s.id < row.id).sort((a, b) => b.id - a.id)[0];
    const owner = start && interruptedOwner(start, repoUrl);
    if (owners.size !== 1 || !owners.has(prNumber) || owner?.number !== prNumber ||
        start.state !== "pending" || !actionsStatus(start) || !await completedWriter(api, owner.run, start.target_url)) return false;
    return prNumber;
  }
  const number = linkedPull(check);
  return Number.isSafeInteger(number) && check.external_id === gateReceiptId(number, fp) &&
    checkBindsPull(check, api.repository, number) && number;
}

export async function stalePass(api, prNumber, expectedHead = null) {
  return (await recoveryPlan(api, prNumber, expectedHead))?.head ?? null;
}

export async function reconcileScheduled(api, prNumber, expectedHead, publish) {
  const plan = await recoveryPlan(api, prNumber, expectedHead);
  if (!plan) return null;
  return plan.handoffOnly ? { handoffOnly: true } : publish();
}

// Discovery sends only a PR and SHA. The serialized gate recalculates this
// plan, and the merge controller independently verifies both receipts.
async function recoveryPlan(api, prNumber, expectedHead = null) {
  const pr = await api.get(`/pulls/${prNumber}`);
  if (pr.number !== prNumber || pr.base?.repo?.id !== api.repositoryId ||
      !/^[a-f0-9]{40}$/.test(pr.head?.sha || "")) throw new Error(`Bad GitHub identity for PR #${prNumber}.`);
  const head = pr.head.sha;
  if (expectedHead && head !== expectedHead) return null;
  const combined = await api.list(`/commits/${head}/status`, "statuses");
  const statuses = combined.filter((s) => s.context === ENFORCEMENT_CONTEXT);
  if (statuses.length > 1) throw new Error("Multiple current authorization statuses.");
  const summary = statuses[0];
  const repoUrl = `https://github.com/${api.repository}`;
  const deferred = deferredReason(summary);
  if (!summary || deferred) {
    if (!ready(pr)) return null;
  } else if (summary.state !== "success" && interruptedOwner(summary, repoUrl)?.number !== prNumber) return null;
  // The combined-status endpoint omits the publisher. Read the concrete status
  // rows before treating this as a prior authorization from the gate.
  const history = await api.list(`/commits/${head}/statuses`);
  const current = history.filter((row) => row.context === ENFORCEMENT_CONTEXT).sort((a, b) => b.id - a.id)[0];
  if (!summary) {
    // A missed first event needs a real evaluation. A missing combined row
    // must never mask a delivered denial in the concrete status history.
    if (current) throw new Error("Authorization missing from combined status.");
    return { head, handoffOnly: false };
  }
  if (!current || current.id !== summary.id || current.state !== summary.state) {
    throw new Error(`Authorization changed during readback on ${head}.`);
  }

  if (Number.isSafeInteger(current.creator?.id) && current.creator.id > 0 && current.creator.id !== BOT &&
      current.creator.login && current.creator.login !== "github-actions[bot]") return null;
  let handoffOnly = false;
  const receipt = current.state === "success" ? await passReceipt(api, current, history, repoUrl, prNumber, head) : null;
  const owner = deferred ? await deferralOwner(api, current, head, deferred, history, prNumber) : receipt?.owner;
  if (owner && owner !== prNumber) {
    if ((deferred && deferred !== "PR_NOT_OPEN_READY") ||
        !await recoverSibling(api, pr, owner, head, history, repoUrl)) return null;
  } else if (deferred) {
    if (owner !== prNumber) return null;
    const state = await api.loadState(prNumber);
    if (state.pr.headSha !== head) return null;
    const fresh = api.evaluate(state);
    // Re-evaluate without writing until the missing evidence produces
    // a fresh PASS. This plan only requests a new full publication.
    if (!fresh.eligible || fresh.reasonCode !== "PASS" || fresh.conclusion !== "success" ||
        fresh.headSha !== head || (deferred === "PRODUCTION_ALIGNMENT_UNVERIFIED" && !fresh.risk?.alignment) ||
        (deferred === "PROMOTION_READ_UNAVAILABLE" && !fresh.promotionChain?.topologyVerified)) return null;
  } else if (current.state !== "success") {
    const owner = interruptedOwner(current, repoUrl);
    if (!actionsStatus(current) || owner?.number !== prNumber) return null;
    if (!await completedWriter(api, owner.run, current.target_url)) return null;
  } else {
    if (!receipt) return null;
    const state = await api.loadState(prNumber);
    if (state.pr.headSha !== head) return null;
    const fresh = api.evaluate(state);
    if (fresh.eligible && fresh.fingerprint === receipt.fingerprint) {
      if (pr.state !== "open") return null;
      // Retry only the handoff. Rewriting an unchanged PASS on each sweep
      // consumes the finite per-head commit status budget.
      if (receipt.check) {
        if (fresh.headSha !== head || fresh.baseSha !== state.pr.baseSha ||
            !passOutputMatches(receipt.check, api.repository, prNumber, fresh)) return null;
        handoffOnly = true;
      }
    }
  }
  const readback = await api.list(`/commits/${head}/status`, "statuses");
  if (readback.find((s) => s.context === ENFORCEMENT_CONTEXT)?.id !== current.id) {
    throw new Error(`Authorization changed during evaluation on ${head}.`);
  }
  if (!handoffOnly) requirePublicationCapacity(history, head);
  return { head, handoffOnly };
}

async function passReceipt(api, current, history, repoUrl, prNumber, head) {
  const fingerprint = /^PASS ([a-f0-9]{64})$/.exec(current.description)?.[1];
  const checkId = /\/runs\/(\d+)$/.exec(current.target_url)?.[1];
  if (!actionsStatus(current) || !fingerprint || !checkId || current.target_url !== `${repoUrl}/runs/${checkId}`) {
    throw new Error(`Unrecognized successful authorization on ${head}.`);
  }
  const check = await api.get(`/check-runs/${checkId}`);
  if (String(check.id) !== checkId || check.html_url !== current.target_url ||
      check.app?.id !== 15368 || check.app.slug !== "github-actions" || check.name !== REQUIRED_CONTEXT ||
      check.head_sha !== head || check.status !== "completed") {
    throw new Error(`Invalid PASS check on ${head}.`);
  }
  // If replacing the status failed before delivery, the revoked check and
  // preceding start identify the interrupted run. This only schedules work.
  if (check.conclusion === "failure") {
    const start = history.filter(row => row.context === ENFORCEMENT_CONTEXT && row.id < current.id)
      .sort((a, b) => b.id - a.id)[0];
    const owner = start && interruptedOwner(start, repoUrl);
    if (!owner || owner.number !== prNumber || !actionsStatus(start) || start.state !== "pending" ||
        !checkBindsPull(check, api.repository, prNumber) ||
        check.external_id !== `${gateReceiptId(prNumber, fingerprint)}/revoked/${owner.run}` ||
        !await completedWriter(api, owner.run, start.target_url)) return null;
    return { fingerprint };
  }
  if (check.conclusion !== "success") throw new Error(`Invalid PASS check on ${head}.`);
  // Only receipts published before PR binding may use unambiguous historical
  // attribution. A damaged v2 link must never fall back to a sibling PR.
  if (check.external_id === `radulator-clinical-gate/v1/${fingerprint}`) {
    if (check.details_url != null && check.details_url !== check.html_url) throw new Error("Unexpected legacy PR link.");
    const owners = legacyOwners(history, repoUrl);
    if (owners.size !== 1) throw new Error(`Legacy PASS has no unique originating PR on ${head}.`);
    if (!owners.has(prNumber)) return null;
  } else {
    const linked = linkedPull(check);
    if (!Number.isSafeInteger(linked) || !checkBindsPull(check, api.repository, linked) ||
        check.external_id !== gateReceiptId(linked, fingerprint)) throw new Error("Invalid PR link or repository receipt.");
    if (linked !== prNumber) {
      const output = JSON.parse(check.output.text);
      if (output.schema !== RECORD_SCHEMA || output.policy_mode !== "active" || !/^[a-f0-9]{40}$/.test(output.base_sha) ||
          output.reason_code !== "PASS" || output.eligible !== true || output.head_sha !== head ||
          output.evaluation_fingerprint !== fingerprint) return null;
      return { owner: linked };
    }
    return { fingerprint, check };
  }
  return { fingerprint };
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
  // A new deployment attempt or interrupted publication need not touch the PR.
  // Rotate a stable, bounded slice every scheduled run, including after failures.
  // Keep these separate from changed closed PRs so neither can fill the other's slots.
  const open = (await api.list("/pulls?state=open")).map(pr => pr.number).sort((a, b) => a - b);
  const run = api.runNumber;
  if (!Number.isSafeInteger(run) || run < 1) throw new Error("Invalid scheduled run number.");
  const start = ((run - 1) % Math.max(1, Math.ceil(open.length / OPEN_BATCH))) * OPEN_BATCH;
  const pulls = new Set(open.slice(start, start + OPEN_BATCH));
  const active = new Set(open);
  for (const issue of issues) {
    if (issue.pull_request && !active.has(issue.number)) pulls.add(issue.number);
  }
  const targets = [];
  const errors = [];
  for (const number of pulls) {
    try {
      if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid PR number.");
      const head = await stalePass(api, number);
      if (head) targets.push({ number, head });
    } catch (error) {
      // A full status history cannot recover at this SHA. Keep the PR
      // blocked without pinning the discovery cursor for unrelated PRs.
      if (error instanceof InsufficientStatusCapacity) console.warn(`::warning::PR #${number}: ${error.message}`);
      else errors.push(`PR #${number}: ${error.message}`);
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
    runNumber: Number(env.GITHUB_RUN_NUMBER),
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
