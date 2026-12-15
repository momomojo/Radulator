#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { parse } from "yaml";
import { findPullNumbers, requireCurrentController } from "./independent-review-gate.mjs";

const clinicalJudgeSkill = await readFile(
  new URL("../ops/hermes/radulator/skills/radulator-clinical-judge/SKILL.md", import.meta.url),
  "utf8",
);

async function workflow(path) {
  return parse(await readFile(new URL(path, import.meta.url), "utf8"));
}

const gate = await workflow("../.github/workflows/independent-review-gate.yml");
const merge = await workflow("../.github/workflows/auto-merge.yml");
const deploy = await workflow("../.github/workflows/deploy.yml");
const rollback = await workflow("../.github/workflows/rollback-deployment.yml");
const e2e = await workflow("../.github/workflows/e2e-tests.yml");

assert.deepEqual(
  e2e.on.pull_request?.types,
  ["opened", "reopened", "synchronize", "edited"],
  "editing the canonical high-risk marker must launch a fresh exact-head E2E run",
);
const scopeStep = e2e.jobs["smoke-tests"].steps.find((step) => step.id === "scope");
assert.ok(scopeStep, "Smoke keeps its trust-domain scope step");
assert.match(scopeStep.run, /git show "\$BASE_SHA:scripts\/ci-scope\.mjs"/, "scope rules come from the base commit");
assert.match(scopeStep.run, /git show "\$BASE_SHA:scripts\/release-policy\.mjs"/, "the classifier comes from the base commit");
assert.doesNotMatch(scopeStep.run, /\.\/scripts\/(release-policy|ci-scope)\.mjs/, "the PR head never decides its own scope");
assert.match(scopeStep.run, /clinical=true\\ndeps=true/, "any failure runs every world-state check");
const fullSuite = e2e.jobs["full-tests"];
assert.equal(fullSuite.name, "Full Test Suite", "the signed CI context name must stay stable");
assert.equal(
  fullSuite.if,
  "github.event.inputs.full_suite == 'true' || (github.event_name == 'pull_request' && (github.base_ref == 'main' || contains(github.event.pull_request.body, '<!-- radulator-risk: high -->')))",
  "only manual dispatch, main PRs, or the canonical high-risk marker may schedule Full Test Suite",
);
assert.equal(
  fullSuite.steps.find((step) => step.name === "Checkout").with.ref,
  "${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || github.sha }}",
  "Full Test Suite must continue to execute the exact PR source head",
);
assert.equal(
  fullSuite.steps.find((step) => step.name === "Run full test suite").run,
  "npx playwright test --project=chromium",
);
assert.equal(e2e.permissions.contents, "read", "PR-controlled full-suite code keeps a read-only token");

// All automatic events go through the evaluator first. Missed events can be
// recovered for one PR on protected main, through the exact same gate.
assert.deepEqual(Object.keys(merge.on), ["workflow_call"]);
// GitHub permits 100 pending runs with queue: max. Model admission using
// the actual workflow groups. An open PR can produce many comment events.
{
  const pending = new Map();
  const enqueue = workflow => {
    const policy = workflow.concurrency;
    assert.equal(policy["cancel-in-progress"], false);
    assert.equal(policy.queue, "max");
    const key = policy.group.toLowerCase();
    const count = pending.get(key) || 0;
    if (count >= 100) return false;
    pending.set(key, count + 1);
    return true;
  };
  for (let n = 0; n < 100; n++) assert.equal(enqueue(gate), true);
  assert.equal(enqueue(gate), false, "review queue saturated");
  assert.equal(enqueue(deploy), true, "approved deployment can still queue");
  assert.equal(enqueue(rollback), true, "rollback selection can still queue");
  assert.equal(enqueue(deploy), true, "selected rollback can still deploy");
  assert.equal(enqueue(merge), true, "the already evaluated PR can finish");
}
assert.equal(gate.concurrency.group, "radulator-clinical-gate");
assert.equal(gate.jobs.evaluate.concurrency, undefined, "ordinary evaluation must never acquire Pages");
assert.equal(deploy.concurrency.group, "pages");
assert.deepEqual(merge.concurrency, deploy.concurrency, "fresh preflight and the protected write share the Pages lock");
assert.deepEqual(Object.keys(gate.on.workflow_dispatch.inputs), ["pr_number"]);
assert.deepEqual(Object.keys(gate.jobs), ["evaluate", "reconcile-merge"]);
assert.notEqual(gate.concurrency.group, merge.concurrency.group);
assert.deepEqual(gate.on.workflow_dispatch.inputs.pr_number, {
  description: "Re-evaluate one pull request after a missed event",
  required: true, type: "number",
});
assert.match(gate.jobs.evaluate.if, /github.ref == 'refs\/heads\/main'/);
assert.match(gate.jobs.evaluate.env.PR_NUMBER, /inputs.pr_number/);
const reconcile = gate.jobs["reconcile-merge"];
assert.equal(reconcile.needs, "evaluate");
assert.equal(reconcile.uses, "./.github/workflows/auto-merge.yml");
// Dispatch can deliver a numeric PR as text. The reusable workflow receives
// the original event and lets findPullNumbers parse it for both jobs.
assert.equal(reconcile.with, undefined);
assert.equal(merge.on.workflow_call?.inputs, undefined);
assert.match(gate.jobs.evaluate.env.PR_NUMBER, /github\.event\.inputs\.pr_number/);
for (const key of ["PR_NUMBER", "BASE_REF", "CHECK_SUITE_HEAD_SHA"]) {
  assert.equal(merge.jobs.merge.env[key], gate.jobs.evaluate.env[key]);
}
assert.equal(reconcile.if, "needs.evaluate.result == 'success' && needs.evaluate.outputs.authorized == 'true'");
assert.equal(gate.jobs.evaluate.steps.find(step => step.id === "gate").run, "node scripts/independent-review-gate.mjs");
assert.equal(gate.jobs.evaluate.outputs.authorized, "${{ steps.gate.outputs.authorized }}");
assert.equal(merge.jobs.merge.steps[0].with.ref, gate.jobs.evaluate.steps[0].with.ref);
assert.equal(gate.jobs.evaluate.permissions.statuses, "write");
assert.equal(
  gate.jobs["reconcile-merge"].permissions.statuses,
  "read",
  "the reusable merge caller must pass commit-status read permission",
);
assert.equal(
  merge.permissions.statuses,
  "read",
  "the reusable merge workflow must request commit-status read permission",
);
// A pull_request_target run comes from main even while the PR base still
// has the old controller (which cannot emit the authorized handoff).
{
  const revisions = { main: "a".repeat(40), develop: "b".repeat(40) };
  const event = { workflow_sha: revisions.main, pull_request: { number: 42, base: { ref: "develop" } } };
  const env = { GITHUB_REPOSITORY: "momomojo/Radulator", GITHUB_WORKFLOW_SHA: event.workflow_sha,
    PR_NUMBER: String(event.pull_request.number) };
  const main = async () => ({ ref: "refs/heads/main", object: { type: "commit", sha: revisions.main } });
  assert.ok(gate.on.pull_request_target.branches.includes("develop"));
  assert.deepEqual(await findPullNumbers(null, "momomojo", "Radulator", env), [42]);
  for (const job of [gate.jobs.evaluate, merge.jobs.merge]) {
    assert.equal(job.steps[0].with.ref, "${{ github.workflow_sha }}");
    await requireCurrentController(env, main, () => event.workflow_sha);
    await assert.rejects(requireCurrentController(env, main, () => revisions[event.pull_request.base.ref]), /checkout/);
  }
  const old = { ...env, GITHUB_WORKFLOW_SHA: revisions.develop };
  await assert.rejects(requireCurrentController(old, main, () => revisions.main), /checkout/);
  await assert.rejects(requireCurrentController(old, main, () => revisions.develop), /no longer current/);
  assert.deepEqual(gate.on.push.branches, ["main"]);
  assert.ok(e2e.on.push.branches.includes("develop") && gate.on.workflow_run.workflows.includes(e2e.name));
  assert.match(gate.jobs.evaluate.env.BASE_REF, /workflow_run\.event == 'push'.*head_branch == 'develop'/);
}

assert.deepEqual(
  rollback.on.repository_dispatch?.types,
  ["radulator-live-smoke-rollback-request"],
  "rollback selection must use the explicit dispatch event that GITHUB_TOKEN is allowed to trigger",
);
assert.equal(
  rollback.on.workflow_run,
  undefined,
  "rollback must not rely on a suppressed workflow_run chain from an automated deployment",
);
assert.equal(
  rollback.jobs.rollback.steps.find((step) => step.id === "select").env?.FAILED_RUN_ID,
  "${{ github.event.client_payload.failedRunId }}",
  "untrusted repository-dispatch payload data must enter through the environment rather than shell interpolation",
);
assert.equal(
  rollback.jobs.rollback.steps.find((step) => step.id === "select").run,
  "node scripts/select-rollback-deployment.mjs --failed-run-id \"$FAILED_RUN_ID\" --output rollback-selection.json --dispatch",
  "the rollback handler must re-read the exact run and attempt evidence",
);
assert.equal(deploy.permissions.contents, "read", "the deploy workflow remains read-only by default");
assert.equal(
  deploy.jobs.authorize.outputs.mode,
  "${{ steps.authorize.outputs.mode }}",
  "the trusted deployment authorizer exposes its verified source mode",
);
const publication = deploy.jobs.deploy;
const publishIndex = publication.steps.findIndex(step => step.uses === "actions/deploy-pages@v4");
const approval = publication.steps[publishIndex - 1];
assert.equal(approval?.run, "node scripts/authorize-deployment.mjs --before-publish");
const upload = deploy.jobs.build.steps.find(step => step.uses === "actions/upload-pages-artifact@v3");
assert.equal(upload.with.name, "${{ steps.marker.outputs.artifact }}");
assert.equal(deploy.jobs.build.outputs.artifact, upload.with.name);
assert.equal(deploy.jobs.build.outputs.artifact_id, "${{ steps.upload.outputs.artifact_id }}");
assert.equal(approval.env.BUILT_ARTIFACT_ID, "${{ needs.build.outputs.artifact_id }}");
assert.equal(approval.env.BUILT_ARTIFACT, "${{ needs.build.outputs.artifact }}");
assert.equal(publication.steps[publishIndex].with.artifact_name, approval.env.BUILT_ARTIFACT);
assert.equal(approval.if, undefined);
assert.equal(approval["continue-on-error"], undefined);
assert.equal(approval.env.BUILT_REF, "${{ needs.build.outputs.ref }}");
assert.equal(approval.env.BUILT_MODE, "${{ needs.authorize.outputs.mode }}");
assert.equal(approval.env.RADULATOR_E2E_WORKFLOW_ID, "${{ vars.RADULATOR_E2E_WORKFLOW_ID }}");
assert.equal(approval.env.RADULATOR_JUDGE_PUBLIC_KEYS_JSON, "${{ vars.RADULATOR_JUDGE_PUBLIC_KEYS_JSON }}");
assert.equal(publication.permissions.statuses, "read");
assert.equal(publication.permissions.issues, "read");
assert.equal(publication.steps[publishIndex].if, undefined);
const rollbackClassification = deploy.jobs.deploy.steps.find((step) => step.id === "rollback-classification");
assert.equal(rollbackClassification.if, "always()");
assert.equal(rollbackClassification.run, "node scripts/rollback-request.mjs");
assert.equal(rollbackClassification.env.DEPLOYMENT_MODE, "${{ needs.authorize.outputs.mode }}");
const smoke = deploy.jobs.deploy.steps.find(step => step.id === "smoke");
assert.ok(smoke.run.includes("--expected-sha ${{ needs.build.outputs.ref }} --run-id ${{ github.run_id }} --run-attempt ${{ github.run_attempt }}"));
const receipt = deploy.jobs.deploy.steps.find(step => step.with?.path === "production-smoke.json");
assert.equal(receipt.name, "Record production smoke ${{ steps.smoke.outputs.receipt || 'failure' }}");
assert.equal(receipt.with.name, "production-smoke-${{ github.run_id }}-${{ github.run_attempt }}");
assert.equal(receipt.with["if-no-files-found"], "error");
const requestRollback = deploy.jobs["request-rollback"];
assert.equal(deploy.jobs.deploy.outputs.publication_attempt, "${{ github.run_attempt }}");
assert.equal(requestRollback.steps.at(-1).env.FAILED_ATTEMPT, "${{ needs.deploy.outputs.publication_attempt }}");
assert.equal(rollback.jobs.rollback.steps.find(step => step.id === "select").env.FAILED_ATTEMPT,
  "${{ github.event.client_payload.failedAttempt }}");
assert.equal(requestRollback.permissions.contents, "write", "only the rollback-request job can emit repository_dispatch");
assert.deepEqual(requestRollback.needs, ["authorize", "deploy"]);
assert.match(requestRollback.if, /needs\.deploy\.outputs\.rollback_required == 'true'/);
assert.match(requestRollback.if, /needs\.authorize\.outputs\.mode != 'verified-rollback'/);
assert.equal(
  requestRollback.steps.at(-1).run,
  "node scripts/select-rollback-deployment.mjs --request --failed-run-id ${{ github.run_id }}",
);

const releaseControlEvidence = e2e.jobs["hermes-release-control-tests"].steps.find(
  (step) => step.name === "Run release-control, intake, and production dependency evidence",
);
assert.match(
  releaseControlEvidence.run,
  /(?:^|\n)\s*npm run test:hermes-install-core\s*(?:\n|$)/,
  "the protected exact-head check must execute the offline installer aggregate",
);

// Network source audits run only in "Clinical Source Audits (exact head)". Smoke and Hermes Release
// Control Tests keep the offline evidence and the lane's own unit tests.
const NETWORK_AUDIT_COMMAND =
  /npm run test:(?:[a-z-]+-source|primary-source|source-audits)\b|scripts\/run-source-audits\.mjs|cac-drs-auc-boundary\.test\.mjs|audit-\*-source|audit-(?!fleischner-nlm-pinned-)[a-z0-9-]+-source\.test\.mjs/;
for (const jobId of ["smoke-tests", "hermes-release-control-tests"]) {
  for (const step of e2e.jobs[jobId].steps) {
    assert.doesNotMatch(step.run ?? "", NETWORK_AUDIT_COMMAND, `${jobId} step "${step.name}" must not run a network source audit`);
  }
}
const guardedSelectionTests =
  "if [ -f scripts/select-source-audits.test.mjs ]; then npm run test:source-audit-selection; fi";
for (const [jobId, stepName] of [
  ["smoke-tests", "Run tooling checks"],
  ["hermes-release-control-tests", "Run release-control, intake, and production dependency evidence"],
]) {
  const lines = e2e.jobs[jobId].steps.find((step) => step.name === stepName).run.split("\n").map((line) => line.trim());
  assert.equal(
    lines.filter((line) => line === guardedSelectionTests).length,
    1,
    `${jobId} runs the lane's unit tests exactly once, guarded for heads that predate the lane`,
  );
  assert.equal(lines.filter((line) => line.includes("test:source-audit-selection")).length, 1);
}
const offlineEvidence = e2e.jobs["smoke-tests"].steps.find(
  (step) => step.name === "Verify offline clinical evidence at exact head",
);
assert.equal(offlineEvidence.if, undefined, "deterministic offline evidence runs on every head");
assert.equal(
  offlineEvidence.run.trim(),
  [
    "npm run test:hermes-guideline-registry",
    "node tests/roadmap-guideline-status.test.mjs",
    "# Guarded: some open PR heads predate this offline audit (the old glob loop skipped them too).",
    "if [ -f scripts/audit-fleischner-nlm-pinned-source.test.mjs ]; then node scripts/audit-fleischner-nlm-pinned-source.test.mjs; fi",
    "for test_file in scripts/lib/*.test.mjs; do",
    '  [ -e "$test_file" ] || continue',
    '  node "$test_file"',
    "done",
    "echo \"Network source audits for this head: see job 'Clinical Source Audits (exact head)' in this run.\"",
  ].join("\n"),
  "the exact-head Smoke evidence body must stay deterministic and offline",
);
assert.equal(
  e2e.jobs["smoke-tests"].steps.some((step) => step.name === "Verify roadmap clinical source audits at exact head"),
  false,
  "Smoke no longer loops over the network audits",
);

// The protected source-audit lane.
const sourceAuditManifest = JSON.parse(await readFile(new URL("./source-audit-manifest.json", import.meta.url), "utf8"));
const audits = e2e.jobs["source-audits"];
assert.ok(audits, "the E2E workflow has the protected source-audit job");
assert.equal(audits.name, "Clinical Source Audits (exact head)");
assert.equal(audits.name, sourceAuditManifest.trusted_exact_head_check, "the manifest names the job the judges cite");
assert.equal(audits.if, "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'");
assert.equal(audits.permissions, undefined, "the audit job keeps the workflow's read-only token");
assert.ok(Number.isInteger(audits["timeout-minutes"]) && audits["timeout-minutes"] <= 60);
const jobOrder = Object.keys(e2e.jobs);
assert.ok(
  jobOrder.indexOf("source-audits") > jobOrder.indexOf("hermes-release-control-tests"),
  "the lane follows Hermes Release Control Tests, whose workflow slice other contract tests read",
);
for (const [jobId, job] of Object.entries(e2e.jobs)) {
  assert.equal(job["continue-on-error"], undefined, `${jobId} must never continue on error`);
  for (const step of job.steps) {
    assert.equal(step["continue-on-error"], undefined, `${jobId} step "${step.name}" must never continue on error`);
  }
}
const auditCheckout = audits.steps.find((step) => step.name === "Checkout exact PR head");
assert.equal(
  auditCheckout.with.ref,
  "${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || github.sha }}",
  "the lane executes the exact PR head",
);
assert.equal(auditCheckout.with["fetch-depth"], 0, "the selector needs the merge base");
const selectStep = audits.steps.find((step) => step.name === "Select source audits for this exact head");
for (const file of ["select-source-audits.mjs", "run-source-audits.mjs", "source-audit-manifest.json"]) {
  assert.ok(
    selectStep.run.includes(`git show "$BASE_SHA:scripts/${file}"`),
    `${file} is read from the PR's BASE commit`,
  );
}
assert.doesNotMatch(selectStep.run, /node\s+(?:\.\/)?scripts\/select-source-audits\.mjs/, "the PR head never selects its own audits");
assert.match(selectStep.run, /node "\$trusted\/select-source-audits\.mjs" --manifest "\$trusted\/source-audit-manifest\.json"/);
assert.match(selectStep.run, /\{"schema":"radulator-source-audit-selection\/v1","mode":"all"/, "any failure runs every audit");
assert.match(selectStep.run, /rm -f "\$trusted"\/\*/, "partial base copies are never used");
assert.equal(selectStep.env.BASE_SHA, "${{ github.event.pull_request.base.sha }}");
assert.equal(selectStep.env.AUDIT_MODE, "${{ vars.RADULATOR_SOURCE_AUDIT_MODE }}");
assert.doesNotMatch(selectStep.run, /AUDIT_MODE" != "all"/,
  "the owner override is applied inside the selector (it only widens), so the selector always runs");
const runStep = audits.steps.find((step) => step.name === "Run selected source audits with bounded retries");
assert.equal(runStep.env.NCBI_API_KEY, "${{ github.event_name != 'pull_request' && secrets.NCBI_API_KEY || '' }}",
  "pull-request runs never receive the NCBI key: their audit code comes from the head");
assert.equal(runStep.env.BASE_SHA, "${{ github.event.pull_request.base.sha }}",
  "the runner knows the PR's base, so a removed discovered audit fails in every mode");
const installStep = audits.steps.find((step) => /^Install dependencies/.test(step.name ?? ""));
assert.equal(installStep.run, "npm ci --ignore-scripts", "no npm lifecycle scripts run in the audit lane");
assert.match(runStep.run, /^runner="\$RUNNER_TEMP\/source-audit-trusted\/run-source-audits\.mjs"$/m, "the runner comes from the base");
assert.match(
  runStep.run,
  /if \[ ! -s "\$runner" \]; then\n(?:\s*#[^\n]*\n)*\s*runner=scripts\/run-source-audits\.mjs\n\s*fi/,
  "the checked-out runner is only a bootstrap fallback when the base has none",
);
for (const flag of ["--attempts 3", "--backoff-seconds 60,180", "--audit-timeout-seconds 600", "--budget-seconds 3000"]) {
  assert.ok(runStep.run.includes(flag), `the runner is bounded by ${flag}`);
}
const e2eText = await readFile(new URL("../.github/workflows/e2e-tests.yml", import.meta.url), "utf8");
assert.equal((e2eText.match(/secrets\.NCBI_API_KEY/g) ?? []).length, 1, "the NCBI key reaches the runner step only");
assert.equal(e2e.env, undefined, "no workflow-level environment");
const uploadStep = audits.steps.find((step) => step.name === "Upload source-audit evidence");
assert.equal(uploadStep.if, "always()");
assert.equal(uploadStep.with["retention-days"], 90);
assert.match(uploadStep.with.path, /source-audit-results\.json/);

// The nightly drift lane.
const nightly = await workflow("../.github/workflows/source-audit-nightly.yml");
const nightlyText = await readFile(new URL("../.github/workflows/source-audit-nightly.yml", import.meta.url), "utf8");
assert.deepEqual(Object.keys(nightly.on).sort(), ["schedule", "workflow_dispatch"], "the nightly never runs for pull requests");
assert.deepEqual(nightly.on.schedule, [{ cron: "23 9 * * *" }]);
assert.deepEqual(nightly.permissions, { contents: "read" });
const nightlyAudit = nightly.jobs.audit;
assert.equal(nightlyAudit.permissions, undefined, "the job that runs audits cannot write issues");
assert.equal(
  nightlyAudit.steps.find((step) => step.name === "Checkout trusted runner (default branch)").with.ref,
  "${{ github.event.repository.default_branch }}",
);
const nightlyRuns = nightlyAudit.steps.filter((step) => (step.run ?? "").includes("run-source-audits.mjs"));
assert.equal(nightlyRuns.length, 2, "main and develop each get one full run");
for (const step of nightlyRuns) {
  assert.match(step.run, /^node controller\/scripts\/run-source-audits\.mjs --all --allow-missing --manifest controller\/scripts\/source-audit-manifest\.json /);
  assert.equal(step.env.NCBI_API_KEY, "${{ secrets.NCBI_API_KEY }}");
}
assert.equal((nightlyText.match(/secrets\.NCBI_API_KEY/g) ?? []).length, 2, "the NCBI key reaches the two audit steps only");
assert.match(nightlyText, /gh run list --repo "\$REPO" --workflow source-audit-nightly\.yml --event schedule /, "the streak compares scheduled nightlies only");
assert.equal(nightlyAudit.steps.find((step) => step.name === "Upload nightly results").with["retention-days"], 90);
const report = nightly.jobs.report;
assert.equal(report.needs, "audit");
assert.equal(report.if, "${{ !cancelled() }}");
assert.deepEqual(report.permissions, { contents: "read", issues: "write", actions: "read" });
assert.equal(
  report.steps.find((step) => step.name === "Checkout trusted reporter (default branch)").with.ref,
  "${{ github.event.repository.default_branch }}",
);
assert.match(report.steps.at(-1).run, /node scripts\/report-source-audit-drift\.mjs /);
for (const job of Object.values(nightly.jobs)) {
  assert.equal(job["continue-on-error"], undefined);
  for (const step of job.steps) assert.equal(step["continue-on-error"], undefined, `nightly step "${step.name}"`);
}

assert.match(
  clinicalJudgeSkill,
  /Never run a candidate-declared source-audit command from the judge checkout/,
  "the judge must not execute candidate commands from a stale checkout",
);
assert.match(
  clinicalJudgeSkill,
  /hardcoded claim flags are not source evidence/i,
  "the judge protocol must reject hardcoded claim booleans as source evidence",
);
assert.match(
  clinicalJudgeSkill,
  /extracts the cited source text from the verified bytes with a pinned parser/i,
  "the judge protocol must require deterministic source-text extraction",
);
assert.match(
  clinicalJudgeSkill,
  /trusted exact-head CI check ran that audit/i,
  "the judge protocol must bind deterministic audit execution to trusted exact-head CI",
);
assert.match(
  clinicalJudgeSkill,
  /`Clinical Source Audits \(exact head\)`/,
  "the judge protocol names the job that holds network source-audit evidence",
);
assert.match(clinicalJudgeSkill, /SOURCE-AUDIT SELECTION/, "the judge protocol explains the selection record");
assert.match(clinicalJudgeSkill, /SOURCE-AUDIT RESULT/, "the judge protocol explains the per-audit results");
assert.match(
  clinicalJudgeSkill,
  /that a network source audit covers but that has no selected `PASS` at `headSha` is `NEEDS_FIX`/,
  "a covered clinical change without a selected exact-head audit PASS fails closed",
);

console.log("release workflow permission contract tests passed");
