#!/usr/bin/env node
import { fileURLToPath } from "node:url";

import {
  readCommitChecks,
  countedPaged,
  configuredPublicKeys,
  ENFORCEMENT_CONTEXT,
  evaluateGate,
  findPullNumbers,
  gateStateFingerprint,
  githubRequest,
  loadGateState,
  paged,
  pendingAuthorizationStatusPayload,
  relevantLabelsDigest,
  RELEVANT_LABELS,
  RELEVANT_TIMELINE_EVENTS,
  requireCurrentController,
  REQUIRED_CONTEXT,
} from "./independent-review-gate.mjs";
import {
  evaluateProductionSingleFlight,
  loadProductionSingleFlightEvidence,
  productionLaneApi,
} from "./auto-merge-production-lane.mjs";
export { evaluateProductionSingleFlight, loadProductionSingleFlightEvidence } from "./auto-merge-production-lane.mjs";

const ALLOWED_BASE_REFS = new Set(["develop", "main"]);
const ACTIONS_APP_ID = 15368;
const ACTIONS_BOT_ID = 41898282;

function requiresStrictAuthorization(rules, appId) {
  return appId === ACTIONS_APP_ID && Array.isArray(rules) && rules.some(rule =>
    rule?.type === "required_status_checks" &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    Array.isArray(rule.parameters.required_status_checks) &&
    rule.parameters.required_status_checks.some(check =>
      check?.context === ENFORCEMENT_CONTEXT && check.integration_id === appId));
}

function blocked(reasonCode, summary) {
  return { ok: false, reasonCode, summary };
}

function checkSort(left, right) {
  const time = Date.parse(right.completed_at || 0) - Date.parse(left.completed_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

function statusSort(left, right) {
  const time = Date.parse(right.created_at || 0) - Date.parse(left.created_at || 0);
  return time || (right.id || 0) - (left.id || 0);
}

export function readGateChecks(token, owner, repo, head, request = githubRequest) {
  return readCommitChecks(token, owner, repo, head, REQUIRED_CONTEXT, request);
}

async function requestBaseRefresh(client, prNumber, headSha, extras = {}) {
  const refresh = await client.updateBranch(prNumber, { expected_head_sha: headSha });
  if (!refresh?.accepted) {
    throw new Error(`GitHub refused base refresh for PR #${prNumber}.`);
  }
  return {
    ok: true,
    reasonCode: "BASE_REFRESH_REQUESTED",
    pr: prNumber,
    headSha,
    baseRefreshRequested: true,
    ...extras,
  };
}

export function evaluateAutoMerge({ pr, gateResult, checkRuns, commitStatuses, branchRules, expectedGateAppId }) {
  if (pr?.merged) return blocked("ALREADY_MERGED", "Pull request is already merged.");
  if (!pr || pr.state !== "open" || pr.draft) return blocked("PR_NOT_OPEN_READY", "Pull request is not open and ready.");
  if (!ALLOWED_BASE_REFS.has(pr.baseRef)) return blocked("UNSUPPORTED_BASE", "Pull request base is outside develop/main.");
  if (!gateResult?.eligible || gateResult.conclusion !== "success" || gateResult.reasonCode !== "PASS") {
    return blocked("LIVE_GATE_NOT_PASSING", "Fresh in-process clinical gate evaluation did not pass.");
  }
  if (gateResult.headSha !== pr.headSha || gateResult.baseSha !== pr.baseSha) {
    return blocked("GATE_STATE_MISMATCH", "Gate result does not bind the current pull request head/base.");
  }
  if (!requiresStrictAuthorization(branchRules, expectedGateAppId)) {
    return blocked(
      "BASE_UPDATE_NOT_SERVER_ENFORCED",
      "Base branch protection must strictly require the exact-head clinical gate before automatic merge.",
    );
  }

  const exactChecks = (checkRuns || [])
    .filter((check) => check.name === REQUIRED_CONTEXT && check.head_sha === pr.headSha)
    .sort(checkSort);
  const current = exactChecks[0];
  if (!current) return blocked("MISSING_GATE_CHECK", "No published clinical gate check exists on the exact head.");
  if (exactChecks.some(check => check.status !== "completed")) {
    return blocked("GATE_CHECK_UNFINISHED", "An unfinished clinical gate check prevents automatic merge.");
  }
  if (current.app?.id !== expectedGateAppId || current.app?.slug !== "github-actions") {
    return blocked("GATE_CHECK_IDENTITY_MISMATCH", "Current gate check has the wrong publisher identity.");
  }
  if (current.conclusion !== "success") {
    return blocked("GATE_CHECK_NOT_SUCCESS", "Current exact-head gate check is not a completed success.");
  }
  if (current.external_id !== `radulator-clinical-gate/v1/${gateResult.fingerprint}`) {
    return blocked("GATE_CHECK_FINGERPRINT_MISMATCH", "Published check does not match the fresh gate evaluation fingerprint.");
  }
  const authorization = (commitStatuses || [])
    .filter((status) => status.context === ENFORCEMENT_CONTEXT)
    .sort(statusSort)[0];
  if (!authorization) {
    return blocked("MISSING_GATE_AUTHORIZATION_STATUS", "No server-enforced clinical authorization status exists on the exact head.");
  }
  if (authorization.creator?.id !== ACTIONS_BOT_ID || authorization.creator?.login !== "github-actions[bot]") {
    return blocked("GATE_AUTHORIZATION_STATUS_IDENTITY_MISMATCH", "Clinical authorization status has the wrong publisher identity.");
  }
  if (authorization.state !== "success") {
    return blocked("GATE_AUTHORIZATION_STATUS_NOT_SUCCESS", "Current clinical authorization status is not successful.");
  }
  if (authorization.description !== `PASS ${gateResult.fingerprint}`) {
    return blocked("GATE_AUTHORIZATION_STATUS_FINGERPRINT_MISMATCH", "Clinical authorization status does not bind the fresh gate fingerprint.");
  }
  if (authorization.target_url !== current.html_url) {
    return blocked("GATE_AUTHORIZATION_STATUS_CHECK_LINK_MISMATCH", "Clinical authorization status does not link to the verified exact-head gate check.");
  }

  return {
    ok: true,
    reasonCode: "MERGE_AUTHORIZED",
    payload: {
      sha: pr.headSha,
      // A production promotion must retain the exact develop head as a parent
      // of main. Squashing disconnects the branch histories and makes every
      // later promotion appear to require an unsafe back-merge.
      merge_method: pr.baseRef === "main" ? "merge" : "squash",
      commit_title: `PR #${pr.number}: exact-head clinical gate passed`,
    },
  };
}

// The old publisher opened a check before evaluation. Cancellation could
// strand that check forever. Require both a later, independently valid PASS
// and proof of cancellation for every unfinished check on the same commit.
const LEGACY_PENDING = /^radulator-clinical-gate\/v1\/pending\/([1-9]\d*)\/([1-9]\d*)$/;

async function loadLegacyRuns(client, pr, checks) {
  const runs = new Map();
  if (!client.getGateRun) return runs;
  for (const check of checks) {
    if (check.name !== REQUIRED_CONTEXT || check.head_sha !== pr.headSha ||
        check.status !== "in_progress" || check.app?.id !== ACTIONS_APP_ID) continue;
    const match = LEGACY_PENDING.exec(check.external_id);
    const id = Number(match?.[1]);
    if (Number.isSafeInteger(id) && match[2] === String(pr.number) && !runs.has(id)) {
      runs.set(id, await client.getGateRun(id));
    }
  }
  return runs;
}

function evaluatePublishedGate(runs, input) {
  const decision = evaluateAutoMerge(input);
  if (decision.reasonCode !== "GATE_CHECK_UNFINISHED" || !runs.size) return decision;
  const { pr, checkRuns, commitStatuses } = input;
  if (pr.repositoryId !== 1027532341 || pr.repositoryFullName !== "momomojo/Radulator") return decision;
  const exact = checkRuns.filter(check => check.name === REQUIRED_CONTEXT && check.head_sha === pr.headSha);
  const completed = exact.filter(check => check.status === "completed").sort(checkSort);
  const replay = evaluateAutoMerge({ ...input, checkRuns: completed });
  if (!replay.ok) return decision;
  const [current] = completed;
  const seen = new Set();
  for (const check of exact) {
    if (check.status === "completed") continue;
    const match = LEGACY_PENDING.exec(check.external_id);
    const id = Number(match?.[1]);
    if (!Number.isSafeInteger(id) || seen.has(id) || match[2] !== String(pr.number) ||
        check.status !== "in_progress" || check.conclusion !== null || check.completed_at !== null ||
        check.app?.id !== ACTIONS_APP_ID || check.app?.slug !== "github-actions" ||
        !Number.isSafeInteger(check.id) || check.id < 1 || !(check.id < current.id)) return decision;
    seen.add(id);
    const url = `https://github.com/${pr.repositoryFullName}/actions/runs/${id}`;
    const expected = pendingAuthorizationStatusPayload(url, pr.number, id);
    const prior = commitStatuses.filter(s => s.context === expected.context && s.target_url === url);
    if (prior.length !== 1 || prior[0].state !== expected.state || prior[0].description !== expected.description ||
        prior[0].creator?.id !== ACTIONS_BOT_ID || prior[0].creator?.login !== "github-actions[bot]") return decision;
    const run = runs.get(id);
    if (run?.id !== id || run.workflow_id !== 325360961 || run.path !== ".github/workflows/independent-review-gate.yml" ||
        run.repository?.id !== pr.repositoryId || run.repository.full_name !== pr.repositoryFullName ||
        run.run_attempt !== 1 || run.status !== "completed" || run.conclusion !== "cancelled" ||
        !(Date.parse(run.created_at) <= Date.parse(prior[0].created_at) &&
          Date.parse(prior[0].created_at) <= Date.parse(check.started_at) &&
          Date.parse(check.started_at) <= Date.parse(run.updated_at) &&
          Date.parse(run.updated_at) < Date.parse(current.completed_at))) return decision;
  }
  return replay;
}

function defaultApi(env) {
  const token = env.GITHUB_TOKEN || "";
  const repository = env.GITHUB_REPOSITORY || "";
  if (!token || !repository.includes("/")) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  const [owner, repo] = repository.split("/");
  const config = {
    expectedWorkflowId: Number(env.RADULATOR_E2E_WORKFLOW_ID || 0),
    expectedCiAppId: Number(env.RADULATOR_CI_APP_ID || 0),
    publicKeys: configuredPublicKeys(env),
  };
  const api = {
    findPullNumbers: async () => {
      if (env.RADULATOR_AUTO_MERGE_ENABLED === "true") {
        await requireCurrentController(env, path => githubRequest(token, path));
      }
      return findPullNumbers(token, owner, repo, env);
    },
    loadGateState: (prNumber) => loadGateState(token, owner, repo, prNumber, config),
    listCheckRuns: (headSha) => readGateChecks(token, owner, repo, headSha),
    getGateRun: (id) => githubRequest(token, `/repos/${owner}/${repo}/actions/runs/${id}`),
    listCommitStatuses: (headSha) => paged(token, `/repos/${owner}/${repo}/commits/${headSha}/statuses`),
    getBranchRules: (baseRef) => paged(token, `/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(baseRef)}`),
    merge: (prNumber, payload) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}/merge`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
    getMergeSnapshot: state => readMergeSnapshot(state, env.GITHUB_WORKFLOW_SHA, payload =>
      githubRequest(token, "/graphql", { method: "POST", body: JSON.stringify(payload) })),
    updateBranch: async (prNumber, payload) => {
      const response = await githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}/update-branch`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      return { accepted: true, response };
    },
    getPr: (prNumber) => githubRequest(token, `/repos/${owner}/${repo}/pulls/${prNumber}`),
    ...productionLaneApi(owner, repo, (path) => githubRequest(token, path), (path, key) => countedPaged(token, path, key)),
    dispatchDeployment: async (payload) => {
      await githubRequest(token, `/repos/${owner}/${repo}/dispatches`, {
        method: "POST",
        body: JSON.stringify({ event_type: "radulator-auto-merge-deploy", client_payload: payload }),
      });
      return { accepted: true, eventType: "radulator-auto-merge-deploy" };
    },
  };
  api.loadProductionSingleFlightEvidence = (pr) => loadProductionSingleFlightEvidence(api, pr);
  return api;
}

function sameApprovalEpoch(pr, timeline) {
  if (!pr.epochNodeId || !pr.stateEpoch?.eventId || timeline?.pageInfo?.hasNextPage !== false ||
      !Array.isArray(timeline.nodes)) return false;
  // The signed event must be present in the returned suffix. Ignore only
  // labels the signed policy ignores. A truncated suffix cannot prove a match.
  for (const event of timeline.nodes.toReversed()) {
    if (!event?.id || !event.__typename) return false;
    if (["LabeledEvent", "UnlabeledEvent"].includes(event.__typename)) {
      const name = event.label?.name;
      if (typeof name !== "string" || !name) return false;
      if (!RELEVANT_LABELS.has(name.toLowerCase())) continue;
    }
    return event.id === pr.epochNodeId;
  }
  return false;
}

// Read the PR and every reviewed comment together after all slow evidence
// work. Count alone misses edits, and reading only PASSes misses a new veto.
// GitHub allows 100 IDs per nodes field. All fields share one HTTP response.
export async function readMergeSnapshot({ pr, reviews }, controller, request) {
  if (!reviews?.length) return null;
  const ids = reviews.map(review => review.nodeId);
  const remaining = new Map(reviews.map(review => [review.nodeId, review]));
  if (ids.some(id => typeof id !== "string" || !id) || remaining.size !== ids.length) return null;
  const variables = {
    number: pr.number,
    events: [...RELEVANT_TIMELINE_EVENTS, "labeled", "unlabeled"].map(name => name.toUpperCase() + "_EVENT"),
  };
  const fields = [];
  const params = [];
  for (let i = 0; i * 100 < ids.length; i++) {
    variables[`ids${i}`] = ids.slice(i * 100, (i + 1) * 100);
    params.push(`$ids${i}: [ID!]!`);
    fields.push(`c${i}: nodes(ids: $ids${i}) { ... on IssueComment { id body updatedAt issue { number } } }`);
  }
  const query = `query($number: Int!, $events: [PullRequestTimelineItemsItemType!]!, ${params.join(", ")}) {
    repository(owner: "momomojo", name: "Radulator") {
      databaseId nameWithOwner defaultBranchRef { name target { oid } }
      pullRequest(number: $number) {
        number state isDraft updatedAt title body mergeStateStatus
        headRefOid baseRefOid headRefName baseRefName headRepository { nameWithOwner }
        labels(first: 100) { totalCount nodes { name } }
        comments(first: 1) { totalCount }
        timelineItems(last: 100, itemTypes: $events) {
          pageInfo { hasNextPage }
          nodes {
            __typename ... on Node { id }
            ... on LabeledEvent { label { name } }
            ... on UnlabeledEvent { label { name } }
          }
        }
      }
    }
    ${fields.join("\n")}
  }`;
  const { data, errors } = await request({ query, variables });
  const repo = data?.repository;
  const current = repo?.pullRequest;
  if (errors || !current || repo.defaultBranchRef?.name !== "main" ||
      repo.defaultBranchRef.target?.oid !== controller || current.comments?.totalCount !== ids.length ||
      !Array.isArray(current.labels?.nodes) || current.labels.nodes.length !== current.labels.totalCount ||
      !current.mergeStateStatus || !sameApprovalEpoch(pr, current.timelineItems)) return null;
  for (let i = 0; i < fields.length; i++) {
    const page = data[`c${i}`];
    if (!Array.isArray(page) || page.length !== variables[`ids${i}`].length) return null;
    for (const node of page) {
      const signed = remaining.get(node?.id);
      if (!signed || node.issue?.number !== pr.number || node.body !== signed.body ||
          node.updatedAt !== signed.updatedAt || !Number.isFinite(Date.parse(node.updatedAt))) return null;
      remaining.delete(node.id);
    }
  }
  if (remaining.size) return null;
  return {
    number: current.number, state: current.state?.toLowerCase(), draft: current.isDraft,
    updated_at: current.updatedAt, title: current.title, body: current.body, labels: current.labels.nodes,
    mergeable_state: current.mergeStateStatus.toLowerCase(),
    head: { ref: current.headRefName, sha: current.headRefOid, repo: { full_name: current.headRepository?.nameWithOwner } },
    base: { ref: current.baseRefName, sha: current.baseRefOid, repo: { id: repo.databaseId, full_name: repo.nameWithOwner } },
  };
}

function sameReviewedPr(pr, fresh) {
  const sameRepo = ref => ref?.repo?.id === pr.repositoryId && ref.repo.full_name === pr.repositoryFullName;
  return fresh?.number === pr.number && fresh.state === "open" && fresh.draft === false &&
    Number.isFinite(Date.parse(pr.updatedAt)) && fresh.updated_at === pr.updatedAt &&
    fresh.title === pr.title && (fresh.body || "") === pr.body &&
    fresh.head?.repo?.full_name === pr.headRepoFullName && sameRepo(fresh.base) &&
    fresh.head.ref === pr.headRef && fresh.head.sha === pr.headSha &&
    fresh.base.ref === pr.baseRef && fresh.base.sha === pr.baseSha &&
    Array.isArray(fresh.labels) && relevantLabelsDigest(fresh.labels.map(label => label.name)).sha256 === pr.labelsDigest;
}

export async function runAutoMerge({
  env = process.env,
  api = null,
  evaluateGateImpl = evaluateGate,
  fingerprintImpl = gateStateFingerprint,
} = {}) {
  const client = api || defaultApi(env);
  const prNumbers = await client.findPullNumbers();
  const results = [];

  for (const prNumber of prNumbers) {
    const before = await client.loadGateState(prNumber);
    // A later event can reconsider an ineligible PR. Do no merge-side API
    // work for drafts, holds, incomplete CI or a missing signature.
    const initial = evaluateGateImpl(before);
    if (!initial.eligible) {
      results.push(evaluateAutoMerge({ pr: before.pr, gateResult: initial }));
      continue;
    }
    const beforeFingerprint = fingerprintImpl(before);
    const current = await client.loadGateState(prNumber);
    const currentFingerprint = fingerprintImpl(current);
    if (beforeFingerprint !== currentFingerprint) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "PR, CI, files, or judge state changed during merge preflight."));
      continue;
    }

    const gateResult = evaluateGateImpl(current);
    const [checks, statuses, branchRules] = await Promise.all([
      client.listCheckRuns(current.pr.headSha),
      client.listCommitStatuses(current.pr.headSha),
      client.getBranchRules(current.pr.baseRef),
    ]);
    const legacyRuns = await loadLegacyRuns(client, current.pr, checks);
    let decision = evaluatePublishedGate(legacyRuns, {
      pr: current.pr,
      gateResult,
      checkRuns: checks,
      commitStatuses: statuses,
      branchRules,
      expectedGateAppId: Number(env.RADULATOR_CI_APP_ID || ACTIONS_APP_ID),
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    if (current.pr.baseRef === "develop") {
      const lane = evaluateProductionSingleFlight(
        await client.loadProductionSingleFlightEvidence(current.pr),
      );
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }
    if (env.RADULATOR_AUTO_MERGE_ENABLED !== "true") {
      results.push({ ...decision, dryRun: true });
      continue;
    }

    if (current.pr.baseRef === "develop") {
      const lane = evaluateProductionSingleFlight(await client.loadProductionSingleFlightEvidence(current.pr));
      if (!lane.ok) {
        results.push(lane);
        continue;
      }
    }
    const [finalBranchRules, finalChecks, finalStatuses] = await Promise.all([
      client.getBranchRules(current.pr.baseRef),
      client.listCheckRuns(current.pr.headSha),
      client.listCommitStatuses(current.pr.headSha),
    ]);
    // Finish all paginated publication history and legacy lookups first.
    // The sole publisher is serialized through merge. GitHub enforces the
    // current required status again on the SHA-bound write.
    const finalLegacyRuns = await loadLegacyRuns(client, current.pr, finalChecks);
    const finalState = await client.loadGateState(prNumber);
    if (fingerprintImpl(finalState) !== currentFingerprint) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Gate state changed immediately before merge."));
      continue;
    }
    const finalGate = evaluateGateImpl(finalState);
    decision = evaluatePublishedGate(finalLegacyRuns, {
      pr: finalState.pr,
      gateResult: finalGate,
      checkRuns: finalChecks,
      commitStatuses: finalStatuses,
      branchRules: finalBranchRules,
      expectedGateAppId: Number(env.RADULATOR_CI_APP_ID || ACTIONS_APP_ID),
    });
    if (!decision.ok) {
      results.push(decision);
      continue;
    }
    // No more reads between this evidence comparison and the SHA-bound write.
    const mergeability = await client.getMergeSnapshot(finalState);
    if (!sameReviewedPr(finalState.pr, mergeability)) {
      results.push(blocked("CONCURRENT_GATE_STATE_CHANGE",
        "Pull request changed during mergeability preflight."));
      continue;
    }
    if (mergeability.mergeable_state === "behind") {
      results.push(await requestBaseRefresh(client, prNumber, finalState.pr.headSha));
      continue;
    }

    let merged;
    try {
      merged = await client.merge(prNumber, decision.payload);
    } catch (error) {
      if (error?.status !== 405) throw error;
      const afterRefusal = await client.getMergeSnapshot(finalState);
      if (!sameReviewedPr(finalState.pr, afterRefusal)) {
        results.push(blocked("CONCURRENT_GATE_STATE_CHANGE", "Pull request changed after protected merge refusal."));
        continue;
      }
      if (afterRefusal.mergeable_state !== "behind") throw error;
      results.push(await requestBaseRefresh(client, prNumber, finalState.pr.headSha, {
        mergeRefusalRecovered: true,
      }));
      continue;
    }
    if (!merged?.merged || typeof merged.sha !== "string" || !merged.sha) {
      throw new Error(`GitHub refused exact-head merge for PR #${prNumber}: ${merged?.message || "unknown response"}`);
    }
    const readback = await client.getPr(prNumber);
    if (!readback?.merged || readback.state !== "closed" || readback.merge_commit_sha !== merged.sha) {
      throw new Error(`Merged PR #${prNumber} failed authoritative readback verification.`);
    }
    let deploymentDispatched = false;
    if (finalState.pr.baseRef === "main") {
      const dispatch = await client.dispatchDeployment({
        ref: merged.sha,
        prNumber,
        sourceHeadSha: finalState.pr.headSha,
      });
      if (!dispatch?.accepted || dispatch.eventType !== "radulator-auto-merge-deploy") {
        throw new Error(`Production deployment dispatch for merged PR #${prNumber} was not accepted.`);
      }
      deploymentDispatched = true;
    }
    results.push({
      ok: true,
      reasonCode: "MERGED",
      merged: true,
      pr: prNumber,
      mergeSha: merged.sha,
      headSha: finalState.pr.headSha,
      deploymentDispatched,
    });
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runAutoMerge().then((results) => {
    for (const result of results) console.log(JSON.stringify(result));
  }).catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
