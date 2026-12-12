import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  checkBindsPull, configuredPublicKeys, ENFORCEMENT_CONTEXT, evaluateGate, gateReceiptId, githubRequest, InsufficientStatusCapacity,
  currentGateCheck, listGateChecks, loadGateState, paged, passOutputMatches, RECORD_SCHEMA, recoverableFailures, REQUIRED_CONTEXT, requirePublicationCapacity,
} from "./independent-review-gate.mjs";

const FILE = "clinical-authorization-catch-up.yml";
const BOT = 41898282;
const BOOTSTRAP = 24 * 60 * 60 * 1000;
const OPEN_BATCH = 40; // Bound full gate reads independently of issue activity.
const CLOSED_BATCH = 20;

function actionsStatus(status) {
  return status.creator?.id === BOT && status.creator.login === "github-actions[bot]";
}

function interruptedOwner(row, repoUrl) {
  if (row.context !== ENFORCEMENT_CONTEXT) return null;
  const match = row.state === "pending"
    ? /^Evaluating exact state for PR #([1-9]\d*) in run ([1-9]\d*)(?: check ([1-9]\d*))?$/.exec(row.description)
    : row.state === "failure" && /^Publication interrupted for PR #([1-9]\d*) in run ([1-9]\d*) check ([1-9]\d*) pending ([1-9]\d*)$/.exec(row.description);
  return match && row.target_url === `${repoUrl}/actions/runs/${match[2]}`
    ? { number: Number(match[1]), run: Number(match[2]), check: Number(match[3]), pending: Number(match[4]) } : null;
}

// An interrupted start is bound to one immutable check. A completed
// denial, an unbound legacy start or an uncertain read never wakes a
// writer. A split PASS or wait requires a fresh PASS and new publication.
async function interruptedReceipt(api, row, repoUrl, head, history) {
  const owner = interruptedOwner(row, repoUrl);
  if (!actionsStatus(row) || !Number.isSafeInteger(owner?.number) ||
      !await completedWriter(api, owner.run, row.target_url)) return null;
  const prNumber = owner.number;
  if (!Number.isSafeInteger(owner.check)) return null;
  const preceding = history.filter(s => s.context === ENFORCEMENT_CONTEXT && s.id < row.id).sort((a, b) => b.id - a.id);
  const failed = row.state === "failure";
  let superseded;
  if (failed) {
    // The writer may have revoked its own PASS between the pending
    // and failed statuses. No other intervening publication is valid.
    if (preceding[0]?.state === "success") {
      superseded = preceding.shift();
      if (!actionsStatus(superseded) || superseded.target_url !== `${repoUrl}/runs/${owner.check}` ||
          !/^PASS [a-f0-9]{64}$/.test(superseded.description)) return null;
    }
    const start = preceding.shift();
    const binding = start && interruptedOwner(start, repoUrl);
    if (start?.state !== "pending" || !actionsStatus(start) || start.id !== owner.pending ||
        binding?.number !== prNumber || binding.run !== owner.run || binding.check !== owner.check) return null;
  }
  const check = await api.get(`/check-runs/${owner.check}`);
  const url = `${repoUrl}/runs/${owner.check}`;
  if (check?.id !== owner.check || check.html_url !== url || check.head_sha !== head ||
      check.name !== REQUIRED_CONTEXT || check.app?.id !== 15368 || check.app.slug !== "github-actions") return null;
  const previous = preceding[0];
  if (check.status === "in_progress") {
    if (check.conclusion !== null || check.external_id !== `radulator-clinical-gate/v2/pending/${owner.run}/${prNumber}` ||
        (check.details_url !== url && check.details_url !== `${repoUrl}/pull/${prNumber}`)) return null;
    if (!checkBindsPull(check, api.repository, prNumber)) return null;
    const start = JSON.parse(check.output.text);
    if (start.head_sha !== head || start.run !== String(owner.run) || start.previous_status !== (previous?.id ?? null)) return null;
    return { owner: prNumber, retryOnly: true };
  }
  if (check.status !== "completed" || !checkBindsPull(check, api.repository, prNumber)) return null;
  const result = JSON.parse(check.output.text);
  const fp = result.evaluation_fingerprint;
  if (result.schema !== RECORD_SCHEMA || result.policy_mode !== "active" || result.head_sha !== head ||
      !/^[a-f0-9]{40}$/.test(result.base_sha) || !/^[a-f0-9]{64}$/.test(fp)) return null;
  if (check.conclusion === "failure" && result.reason_code === "EVALUATION_ERROR") {
    // A failed initial write has no verified pending ID. Later failures
    // also bind the precise pending status the publisher read back.
    const marker = result.interruption;
    if (result.eligible !== false || marker?.run !== String(owner.run) ||
        marker.previous_status !== (previous?.id ?? null) ||
        (failed ? marker.pending_status !== owner.pending : marker.pending_status !== null && marker.pending_status !== row.id)) return null;
    const revoked = /^radulator-clinical-gate\/v2\/[1-9]\d*\/([a-f0-9]{64})\/revoked\/[1-9]\d*$/.exec(check.external_id)?.[1];
    if (superseded && superseded.description !== `PASS ${revoked}`) return null;
    const expected = revoked ? `${gateReceiptId(prNumber, revoked)}/revoked/${owner.run}` : gateReceiptId(prNumber, fp);
    return check.external_id === expected ? { owner: prNumber, retryOnly: true } : null;
  }
  if (check.external_id !== gateReceiptId(prNumber, fp)) return null;
  if (superseded && (result.reason_code !== "POST_PUBLISH_STATE_CHANGE" ||
      result.revoked_pass?.run !== String(owner.run) || superseded.description !== `PASS ${result.revoked_pass.fingerprint}`)) return null;
  if (check.conclusion === "success") {
    if (result.reason_code !== "PASS" || result.eligible !== true) return null;
  } else {
    if (!["neutral", "failure"].includes(check.conclusion)) return null;
    const state = check.conclusion === "neutral" ? "pending" : check.conclusion;
    if (result.eligible !== false || !deferredReason({ state, description: `${result.reason_code} ${fp}` })) return null;
  }
  return { owner: prNumber, retryOnly: true };
}

async function completedWriter(api, runId, url, legacyWait = null) {
  const run = await api.get(`/actions/runs/${runId}`);
  if (run.id !== runId || run.repository?.id !== api.repositoryId || run.html_url !== url ||
      run.status !== "completed") return false;
  if (legacyWait && (run.event === "pull_request_target" || (run.event === "push" && run.head_branch === "develop"))) {
    // Historical v1 neutral receipts only. The run's immutable SHA is
    // authoritative, while GitHub may update the PR association's head.
    if (run.workflow_id !== 325360961 || run.path !== ".github/workflows/independent-review-gate.yml" ||
        run.conclusion !== "success" || run.head_repository?.id !== api.repositoryId) return false;
    if (run.event === "push") return run.head_sha === legacyWait.base;
    const pull = run.pull_requests?.[0];
    return run.head_sha === legacyWait.head && run.pull_requests?.length === 1 && pull?.number === legacyWait.prNumber &&
      pull.head?.repo?.id === api.repositoryId && pull.base?.repo?.id === api.repositoryId &&
      Boolean(run.head_branch) && run.head_branch === pull.head.ref && ["main", "develop"].includes(pull.base.ref);
  }
  return run.head_branch === "main" &&
    ((run.path === `.github/workflows/${FILE}` && run.event === "schedule") ||
      (run.path === ".github/workflows/independent-review-gate.yml" && ["issue_comment", "workflow_run", "push"].includes(run.event)));
}

function ready(pr) {
  return pr.state === "open" && pr.draft === false && ["develop", "main"].includes(pr.base.ref) &&
    pr.head.repo?.id === pr.base.repo.id && pr.labels?.some(label => label.name === "ready-for-gate");
}

function deferredReason(row) {
  if (row?.state === "failure") {
    const reason = /^([A-Z_]+) [a-f0-9]{64}$/.exec(row.description)?.[1];
    if (reason === "PR_NOT_OPEN_READY" || recoverableFailures.includes(reason)) return reason;
  }
  if (row?.state === "pending") {
    return /^(MISSING_JUDGE_ROLE|STALE_ATTESTATION|PROMOTION_READ_UNAVAILABLE|CI_NOT_EXACT_SUCCESS|READY_LABEL_MISSING|PR_NOT_OPEN_READY) [a-f0-9]{64}$/.exec(row.description)?.[1];
  }
}

function linkedPull(check) {
  return Number(/^radulator-clinical-gate\/v2\/([1-9]\d*)\//.exec(check.external_id)?.[1]);
}

// A commit status is shared, but its authorization always belongs to
// one PR. Never hand a sibling's receipt to the merger.
async function recoverSibling(api, pr, owner, head) {
  if (!ready(pr)) return false;
  const closedOwner = async () => {
    const previous = await api.get(`/pulls/${owner}`);
    return previous.number === owner && previous.state === "closed" &&
      previous.base?.repo?.id === api.repositoryId && previous.head?.repo?.id === api.repositoryId &&
      previous.head.sha === head;
  };
  if (!await closedOwner()) return false;
  // A missed close signal can leave a pre-close wait on this SHA. Require
  // this PR's own complete quorum even if it has never published before.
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
        start.state !== "pending" || !actionsStatus(start) ||
        !await completedWriter(api, owner.run, start.target_url, { prNumber, head, base: result.base_sha })) return false;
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
  } else if (summary.state !== "success" && !interruptedOwner(summary, repoUrl)) return null;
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
  const receipt = deferred ? { owner: await deferralOwner(api, current, head, deferred, history, prNumber), retryOnly: true }
    : current.state === "success" ? await passReceipt(api, current, history, repoUrl, prNumber, head)
      : await interruptedReceipt(api, current, repoUrl, head, history);
  if (!receipt) return null;
  const { owner } = receipt;
  if (owner && owner !== prNumber) {
    if (!await recoverSibling(api, pr, owner, head)) return null;
  } else if (receipt.retryOnly) {
    if (owner !== prNumber || !ready(pr)) return null;
    const state = await api.loadState(prNumber);
    if (state.pr.number !== prNumber || state.pr.repositoryId !== api.repositoryId ||
        state.pr.headSha !== head || state.pr.baseSha !== pr.base.sha || state.pr.baseRef !== pr.base.ref) return null;
    const fresh = api.evaluate(state);
    // Re-evaluate without writing until the missing evidence produces
    // a fresh PASS. This plan only requests a new full publication.
    if (!fresh.eligible || fresh.reasonCode !== "PASS" || fresh.conclusion !== "success" ||
        fresh.headSha !== head || fresh.baseSha !== pr.base.sha || (deferred === "PRODUCTION_ALIGNMENT_UNVERIFIED" && !fresh.risk?.alignment) ||
        (deferred === "PROMOTION_READ_UNAVAILABLE" && !fresh.promotionChain?.topologyVerified)) return null;
  } else if (current.state === "success") {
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
  const latest = currentGateCheck(await api.listCheckRuns(head), head);
  if (!latest) return null;
  if (latest.id !== check.id) {
    // Resolve the publisher independently of the PR being scanned.
    // A closed owner can yield only through recoverSibling, which
    // verifies the live target quorum and never reuses this PASS.
    const owner = linkedPull(check);
    if (!Number.isSafeInteger(owner) || check.conclusion !== "success" ||
        !checkBindsPull(check, api.repository, owner)) return null;
    const baseSha = JSON.parse(check.output.text).base_sha;
    if (!passOutputMatches(check, api.repository, owner, { eligible: true, reasonCode: "PASS", conclusion: "success",
      headSha: head, baseSha, fingerprint })) return null;
    // The abandoned attempt may be the old owner's close or the
    // replacement PR's first write. Do not infer a third PR's identity.
    const writer = checkBindsPull(latest, api.repository, owner) ? owner : prNumber;
    if (latest.id < check.id || latest.app?.id !== 15368 || latest.app.slug !== "github-actions" ||
        !checkBindsPull(latest, api.repository, writer)) return null;
    const result = JSON.parse(latest.output.text);
    const start = latest.status === "in_progress" ? result : result.interruption;
    const run = Number(start?.run);
    if (result.head_sha !== head || start?.previous_status !== current.id ||
        !Number.isSafeInteger(run) || run <= 0 || start.run !== String(run)) return null;
    if (latest.status === "in_progress") {
      if (latest.conclusion !== null || latest.external_id !== `radulator-clinical-gate/v2/pending/${run}/${writer}`) return null;
    } else if (start.pending_status !== null || latest.status !== "completed" || latest.conclusion !== "failure" ||
        result.schema !== RECORD_SCHEMA || result.policy_mode !== "active" || result.eligible !== false ||
        !/^[a-f0-9]{40}$/.test(result.base_sha) || result.reason_code !== "EVALUATION_ERROR" ||
        !/^[a-f0-9]{64}$/.test(result.evaluation_fingerprint) ||
        latest.external_id !== gateReceiptId(writer, result.evaluation_fingerprint)) return null;
    if (!await completedWriter(api, run, `${repoUrl}/actions/runs/${run}`)) return null;
    return { owner, retryOnly: true };
  }
  if (latest.conclusion !== check.conclusion || latest.external_id !== check.external_id ||
      latest.status !== check.status || latest.output?.text !== check.output?.text ||
      latest.app?.id !== check.app.id || latest.app.slug !== check.app.slug) return null;
  // If replacing the status failed before delivery, the revoked check and
  // preceding start identify the interrupted run. This only schedules work.
  if (check.conclusion === "failure") {
    const start = history.filter(row => row.context === ENFORCEMENT_CONTEXT && row.id < current.id)
      .sort((a, b) => b.id - a.id)[0];
    const owner = start && interruptedOwner(start, repoUrl);
    if (!owner || !actionsStatus(start) || start.state !== "pending" ||
        (Number.isSafeInteger(owner.check) && owner.check !== check.id) ||
        !checkBindsPull(check, api.repository, owner.number) ||
        !await completedWriter(api, owner.run, start.target_url)) return null;
    if (check.external_id === `${gateReceiptId(owner.number, fingerprint)}/revoked/${owner.run}`) {
      return { owner: owner.number, retryOnly: true };
    }
    // A verified drift check keeps its own failure ID in case the failure
    // status was delivered. The old green status can only request a retry.
    const result = JSON.parse(check.output.text);
    if (result.schema !== RECORD_SCHEMA || result.policy_mode !== "active" || result.eligible !== false ||
        result.reason_code !== "POST_PUBLISH_STATE_CHANGE" || result.head_sha !== head ||
        !/^[a-f0-9]{40}$/.test(result.base_sha) || !/^[a-f0-9]{64}$/.test(result.evaluation_fingerprint) ||
        check.external_id !== gateReceiptId(owner.number, result.evaluation_fingerprint) ||
        result.revoked_pass?.fingerprint !== fingerprint || result.revoked_pass.run !== String(owner.run)) return null;
    return { owner: owner.number, retryOnly: true };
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

// Failed reads and failed publications stay in their own rotation. A run's
// success never advances a timestamp past work deferred by another run.
function batch(numbers, run, size) {
  const ordered = [...numbers].sort((a, b) => a - b);
  const offset = ((run - 1) % Math.max(1, Math.ceil(ordered.length / size))) * size;
  return ordered.slice(offset, offset + size);
}

export async function discoverCatchUp(api, now = Date.now()) {
  const run = api.runNumber;
  if (!Number.isSafeInteger(run) || run < 1) throw new Error("Invalid scheduled run number.");
  const workflow = await api.get(`/actions/workflows/${FILE}`);
  const created = Date.parse(workflow.created_at);
  if (workflow.path !== `.github/workflows/${FILE}` || !Number.isFinite(created) || created > now) {
    throw new Error("Missing registered catch-up workflow baseline.");
  }
  const since = encodeURIComponent(new Date(created - BOOTSTRAP).toISOString());
  const issues = await api.list(`/issues?state=closed&sort=created&direction=asc&since=${since}`);
  const open = new Set((await api.list("/pulls?state=open")).map(pr => pr.number));
  const closed = new Set(issues.filter(i => i.pull_request && !open.has(i.number)).map(i => i.number));
  const active = batch(open, run, OPEN_BATCH);
  const inactive = batch(closed, run, CLOSED_BATCH);
  // Interleave the two lists so a heavy first group cannot monopolize reads.
  const pulls = [];
  for (let i = 0; i < Math.max(active.length, inactive.length); i++) {
    if (i < active.length) pulls.push(active[i]);
    if (i < inactive.length) pulls.push(inactive[i]);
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
      // blocked without failing discovery for unrelated PRs.
      if (error instanceof InsufficientStatusCapacity) console.warn(`::warning::PR #${number}: ${error.message}`);
      else errors.push(`PR #${number}: ${error.message}`);
    }
  }
  return { targets, incomplete: errors.length > 0, errors };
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
    repository, repositoryId: Number(env.GITHUB_REPOSITORY_ID),
    runNumber: Number(env.GITHUB_RUN_NUMBER),
    get: (route) => githubRequest(token, path + route),
    list: (route, key) => paged(token, path + route, key),
    listCheckRuns: head => listGateChecks(token, owner, repo, head),
    loadState: (number) => loadGateState(token, owner, repo, number, config),
    evaluate: evaluateGate,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { targets, incomplete, errors } = await discoverCatchUp(catchUpApi(process.env));
  for (const error of errors) console.error(error);
  await appendFile(process.env.GITHUB_OUTPUT, `targets=${JSON.stringify(targets)}\nincomplete=${incomplete}\n`);
}
