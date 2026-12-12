#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parse } from "yaml";
import { assertWriterRevision } from "./independent-review-gate.mjs";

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

// All authorized production writers share the same non-cancelling queue.
assert.deepEqual(deploy.concurrency, { group: "pages", queue: "max", "cancel-in-progress": false });
assert.deepEqual(merge.jobs.merge.concurrency, deploy.concurrency);
assert.equal(merge.jobs.merge.env.RADULATOR_WRITE_GROUP, deploy.concurrency.group);
assert.equal(merge.concurrency.group, "radulator-auto-merge");
assert.equal(merge.concurrency["cancel-in-progress"], false);
assert.equal(deploy.on.repository_dispatch.types.includes("radulator-verified-rollback-deploy"), true);

assert.equal(gate.jobs.evaluate.permissions.statuses, "write");
assert.equal(
  gate.jobs["reconcile-merge"].permissions.statuses,
  "read",
  "the reusable merge caller must pass commit-status read permission",
);
assert.equal(merge.permissions, undefined, "the merger inherits the permissions of its caller");
assert.equal(merge.jobs.merge.permissions, undefined);
const signal = await workflow("../.github/workflows/pr-lifecycle-signal.yml");
assert.deepEqual(signal.on, {
  pull_request: { types: ["opened", "reopened", "closed", "synchronize", "edited", "labeled", "unlabeled", "ready_for_review", "converted_to_draft"] },
});
assert.deepEqual(signal.permissions, {});
assert.deepEqual(signal.jobs, { signal: { "runs-on": "ubuntu-latest", steps: [{ run: "true" }] } });
assert.deepEqual(gate.on, {
  workflow_dispatch: null,
  issue_comment: { types: ["created", "edited", "deleted"] },
  workflow_run: { workflows: [e2e.name, signal.name], types: ["completed"] },
  push: { branches: ["main"] },
});
assert.deepEqual(Object.keys(merge.on), ["workflow_call"], "no public check or direct dispatch can independently trigger a merge");
assert.equal(gate.jobs.evaluate.steps[1].env.SIGNAL_RUN_ID, "${{ github.event.workflow_run.id }}");
for (const privileged of [gate.jobs.evaluate, merge.jobs.merge]) {
  const checkouts = privileged.steps.filter((step) => step.uses);
  assert.deepEqual(checkouts.map((step) => step.uses), ["actions/checkout@v4"]);
  assert.equal(checkouts[0].with.ref, "${{ github.event_name == 'workflow_dispatch' && github.sha || format('refs/heads/{0}', github.event.repository.default_branch) }}");
  assert.equal(checkouts[0].with["persist-credentials"], false);
}

const cutover = "vars.RADULATOR_CUTOVER_357 == 'drained-and-proven'";
assert.deepEqual(gate.concurrency, {
  group: "radulator-clinical-authorization-publication", queue: "max", "cancel-in-progress": false,
}, "comments, lifecycle signals, CI and pushes share one writer");
const gateJob = gate.jobs.evaluate;
const handoff = gate.jobs["reconcile-merge"];
assert.equal(gateJob.permissions.contents, "read");
assert.equal(gateJob.permissions["pull-requests"], "read");
assert.equal(gateJob.permissions.deployments, "read");
assert.deepEqual(handoff.permissions, {
  contents: "write", "pull-requests": "write", issues: "read", actions: "read",
  deployments: "read", checks: "read", statuses: "read",
});
const stage = gate.jobs["stage-evaluate"];
const stagedCall = gate.jobs["stage-reconcile-merge"];
assert.deepEqual(stage.permissions, { contents: "read" });
assert.deepEqual(stagedCall.permissions, { contents: "read" });
assert.deepEqual(stage.steps, gateJob.steps);
assert.deepEqual(stage.outputs, gateJob.outputs);
assert.deepEqual(stage.env, { RADULATOR_WRITE_GROUP: gate.concurrency.group });
assert.equal(stagedCall.needs, "stage-evaluate");
assert.equal(stagedCall.uses, handoff.uses);
assert.deepEqual(stagedCall.with, {
  guard_only: true, publications: "${{ needs.stage-evaluate.outputs.publications }}",
});
assert.equal(stagedCall.if.replace(/\s+/g, " "), "github.event_name == 'workflow_dispatch' && " +
  "needs.stage-evaluate.result == 'success' && needs.stage-evaluate.outputs.publications != '' && " +
  "needs.stage-evaluate.outputs.proven_sha == github.sha");
assert.equal(handoff.uses, "./.github/workflows/auto-merge.yml");
assert.match(gateJob.if, /github.event_name != 'issue_comment' \|\| github.event.issue.pull_request/);
const publisher = gateJob.steps.at(-1);
assert.equal(publisher.id, "gate");
assert.equal(publisher.run, "node scripts/independent-review-gate.mjs");
assert.equal(publisher.env.PR_NUMBER, "${{ steps.signal.outputs.pr_number || github.event.issue.number || 0 }}");
assert.ok(publisher.if.includes("steps.signal.outputs.pr_number > 0"));
assert.equal(gateJob.env.CHECK_SUITE_HEAD_SHA, "${{ github.event.workflow_run.path == '.github/workflows/e2e-tests.yml' && github.event.workflow_run.head_sha || '' }}");

// A skipped publisher has no receipts. A failed publisher cannot hand off
// even if its last external write succeeded before the interruption.
assert.equal(gateJob.outputs.publications, "${{ steps.gate.outputs.publications || steps.guard.outputs.publications }}");
assert.equal(handoff.needs, "evaluate");
assert.equal(handoff.if.replace(/\s+/g, " "),
  "needs.evaluate.result == 'success' && needs.evaluate.outputs.publications != '' && " +
  "(github.event_name != 'workflow_dispatch' || needs.evaluate.outputs.proven_sha == github.sha)");
assert.deepEqual(handoff.with, {
  guard_only: "${{ github.event_name == 'workflow_dispatch' }}",
  publications: "${{ needs.evaluate.outputs.publications }}",
});
assert.deepEqual(merge.on.workflow_call.inputs, {
  guard_only: { type: "boolean", default: false },
  publications: { type: "string", required: true },
});
assert.equal(merge.jobs.merge.env.PUBLISHED_RECEIPTS, "${{ inputs.publications }}");
assert.deepEqual(merge.jobs.merge.steps.at(-2), {
  name: "Verify alignment handoff ${{ fromJSON(inputs.publications).binding }}",
  if: "${{ !inputs.guard_only && fromJSON(inputs.publications).binding != '' }}",
  run: "node scripts/auto-merge.mjs --verify-alignment",
});
for (const selector of ["PR_NUMBER", "BASE_REF", "CHECK_SUITE_HEAD_SHA"]) {
  assert.equal(merge.jobs.merge.env[selector], undefined, "only the gate resolves PRs");
}
// With the repository marker absent, only a proof-only dispatch
// can enter both jobs. A gate dispatch can never invoke a release command.
assert.ok(gateJob.if.includes(`(github.event_name == 'workflow_dispatch' || ${cutover}) &&`));
const trustedRef = "(github.ref == 'refs/heads/main' || (github.event_name == 'workflow_dispatch' && github.actor == 'momomojo' && " +
  "github.ref == 'refs/heads/codex/clinical-gate-publication-readback' && !vars.RADULATOR_CUTOVER_357)) && ";
assert.ok(gateJob.if.startsWith("github.ref == 'refs/heads/main' && "));
assert.ok(trustedRef.includes("(" + stage.if.replace(/\s+/g, " ") + ")"));
assert.equal(merge.jobs.merge.if.replace(/\s+/g, " "),
  trustedRef + "inputs.publications != '' && " +
  "((inputs.guard_only && github.event_name == 'workflow_dispatch') || " +
  `(!inputs.guard_only && github.event_name != 'workflow_dispatch' && ${cutover}))`);
assert.equal(merge.on.workflow_call.outputs.proven_sha.value, "${{ jobs.merge.outputs.proven_sha }}");

// Reproduce the migration boundary with the real executables and no
// credentials. An older queued run may check out the current main.
assert.equal(gateJob.env.RADULATOR_WRITE_GROUP, gate.concurrency.group);
assert.match(gateJob.env.BASE_REF, /workflow_run.event == 'push' && github.event.workflow_run.head_branch == 'develop'/);
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const prior = "82d65322baf7f1cca848ef790601823e9c516a32";
for (const [job, writer, file] of [
  ["evaluate", gateJob, "independent-review-gate"],
  ["merge", merge.jobs.merge, "auto-merge"],
]) {
  assert.match(writer.if, /github.ref == 'refs\/heads\/main'/);
  const context = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    GITHUB_ACTIONS: "true", GITHUB_JOB: job, GITHUB_REPOSITORY: "momomojo/Radulator",
    GITHUB_REF: "refs/heads/main", GITHUB_SHA: revision, GITHUB_WORKFLOW_SHA: revision,
    GITHUB_WORKFLOW_REF: "momomojo/Radulator/.github/workflows/independent-review-gate.yml@refs/heads/main",
    RADULATOR_WRITE_GROUP: writer.env.RADULATOR_WRITE_GROUP,
  };
  assertWriterRevision(job, context);
  for (const [change, reason] of [
    [{ GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/develop", GITHUB_SHA: prior, GITHUB_WORKFLOW_SHA: prior,
      GITHUB_WORKFLOW_REF: context.GITHUB_WORKFLOW_REF.replace("heads/main", "heads/develop"),
      RADULATOR_WRITE_GROUP: undefined }, /outside the protected workflow queues/],
    [{ RADULATOR_WRITE_GROUP: undefined }, /outside the protected workflow queues/],
    [{ GITHUB_WORKFLOW_REF: context.GITHUB_WORKFLOW_REF.replace("independent-review-gate", "auto-merge") },
      /outside the protected workflow queues/],
    [{ GITHUB_WORKFLOW_REF: context.GITHUB_WORKFLOW_REF.replace("independent-review-gate", "unrelated") },
      /outside the protected workflow queues/],
    [{ GITHUB_SHA: prior, GITHUB_WORKFLOW_SHA: prior }, /different workflow revision/],
  ]) {
    const result = spawnSync(process.execPath, [`scripts/${file}.mjs`], { encoding: "utf8", env: { ...context, ...change } });
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason, "refuse before constructing a write client");
  }
}

// Exercise the actual guard and a real older checkout in a disposable
// repository, with the same dispatch caller for both jobs.
const temp = await mkdtemp(join(tmpdir(), "radulator-writer-"));
try {
  const env = { PATH: process.env.PATH, HOME: temp };
  const git = (...args) => execFileSync("git", args, { cwd: temp, env, encoding: "utf8" }).trim();
  git("init", "--quiet");
  const commit = title => git("-c", "user.name=Fixture", "-c", "user.email=ci@example.invalid",
    "-c", "commit.gpgSign=false", "commit", "--allow-empty", "-qm", title);
  commit("older revision");
  const older = git("rev-parse", "HEAD");
  await cp(new URL("../scripts/", import.meta.url), join(temp, "scripts"), { recursive: true });
  git("add", "scripts");
  commit("trusted revision");
  const sha = git("rev-parse", "HEAD");
  const envelope = { run: "7001", attempt: "1", receipts: [] };
  let publications;
  let stagedPublications;
  for (const [job, writer] of [["evaluate", gateJob], ["merge", merge.jobs.merge]]) {
    const guard = writer.steps.find(s => s.id === "guard");
    const proofMode = job === "evaluate" ? "github.event_name == 'workflow_dispatch'" : "inputs.guard_only";
    const writeMode = job === "evaluate" ? "github.event_name != 'workflow_dispatch'" : "!inputs.guard_only";
    assert.equal(guard.if, proofMode);
    assert.ok(writer.steps[0].with["fetch-depth"].includes(proofMode));
    assert.equal(guard.run, `node scripts/independent-review-gate-writer-proof.mjs ${job}`);
    assert.equal(writer.outputs.proven_sha, "${{ steps.guard.outputs.proven_sha }}");
    assert.ok(writer.steps.at(-1).if.startsWith("${{ " + writeMode + " "));
    assert.equal(writer.env.GITHUB_TOKEN, "${{ " + writeMode + " && github.token || '' }}");
    const output = join(temp, job);
    const args = guard.run.split(" ").slice(1);
    const guardEnv = {
      ...env, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: "momomojo/Radulator", GITHUB_ACTIONS: "true",
      GITHUB_RUN_ID: envelope.run, GITHUB_RUN_ATTEMPT: envelope.attempt,
      GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_JOB: job, RADULATOR_WRITE_GROUP: writer.env.RADULATOR_WRITE_GROUP,
      GITHUB_WORKFLOW_REF: "momomojo/Radulator/.github/workflows/independent-review-gate.yml@refs/heads/main",
      GITHUB_SHA: sha, GITHUB_WORKFLOW_SHA: sha, GITHUB_REF: "refs/heads/main",
    };
    if (job === "merge") {
      guardEnv.PUBLISHED_RECEIPTS = publications;
      const retry = spawnSync(process.execPath, args, { cwd: temp, env: {
        ...guardEnv, GITHUB_RUN_ATTEMPT: "2",
      } });
      assert.equal(retry.status, 1, "a rerun of the merge job cannot reuse an earlier attempt's proof");
    }
    const ref = "refs/heads/codex/clinical-gate-publication-readback";
    const staged = {
      ...guardEnv, GITHUB_REF: ref, GITHUB_ACTOR: "momomojo", GITHUB_OUTPUT: output + "-staged",
      GITHUB_JOB: job === "evaluate" ? "stage-evaluate" : "merge",
      GITHUB_WORKFLOW_REF: guardEnv.GITHUB_WORKFLOW_REF.replace("refs/heads/main", ref),
    };
    if (job === "merge") staged.PUBLISHED_RECEIPTS = stagedPublications;
    assert.throws(() => assertWriterRevision(job, staged), /outside the protected workflow queues/);
    for (const change of [{ GITHUB_ACTOR: "other" }, { GITHUB_EVENT_NAME: "push" }, { GITHUB_TOKEN: "present" }]) {
      assert.equal(spawnSync(process.execPath, args, { cwd: temp, env: { ...staged, ...change } }).status, 1);
    }
    const stagedProof = JSON.parse(execFileSync(process.execPath, args, { cwd: temp, encoding: "utf8", env: staged }));
    assert.equal(stagedProof.writerRefused, true);
    assert.equal(stagedProof.attempt, envelope.attempt);
    assert.equal(stagedProof.refused, older);
    if (job === "evaluate") {
      stagedPublications = (await readFile(staged.GITHUB_OUTPUT, "utf8")).trim().split("publications=")[1];
      assert.deepEqual(JSON.parse(stagedPublications), { ...envelope, binding: "a".repeat(64) });
    } else {
      assert.equal(writer.steps.at(-1).name, "Re-evaluate and merge exact authorized head" +
        "${{ fromJSON(inputs.publications).binding && format(' {0}', fromJSON(inputs.publications).binding) || '' }}");
    }
    const proof = execFileSync(process.execPath, args, { cwd: temp, encoding: "utf8", env: guardEnv });
    assert.equal(JSON.parse(proof).refused, older);
    assert.equal(git("rev-parse", "HEAD"), sha);
    const lines = (await readFile(output, "utf8")).trim().split("\n");
    if (job === "evaluate") {
      assert.deepEqual(lines, [`proven_sha=${sha}`, `publications=${JSON.stringify(envelope)}`]);
      publications = lines[1].slice("publications=".length);
    } else {
      assert.deepEqual(lines, [`proven_sha=${sha}`]);
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}

const rehearsal = await workflow("../.github/workflows/clinical-authorization-rehearsal.yml");
const probe = await workflow("../.github/workflows/clinical-authorization-probe.yml");
for (const file of [rehearsal, probe]) {
  assert.ok(Object.values(file.permissions).every(level => level === "read"));
  for (const job of Object.values(file.jobs)) {
    assert.equal(job.permissions, undefined);
    assert.equal(job.secrets, undefined);
  }
}
assert.equal(rehearsal.jobs.discover.outputs.pr_number, "${{ steps.signal.outputs.pr_number }}");
assert.equal(rehearsal.jobs.reconcile.needs, "discover");
assert.equal(rehearsal.jobs.reconcile.uses, "./.github/workflows/clinical-authorization-probe.yml");
assert.equal(rehearsal.jobs.discover.outputs.publications, "${{ steps.sample.outputs.publications }}");
assert.equal(probe.jobs.probe.env.PUBLISHED_RECEIPTS, merge.jobs.merge.env.PUBLISHED_RECEIPTS);
assert.deepEqual(rehearsal.jobs.reconcile.with, {
  publications: "${{ needs.discover.outputs.publications }}",
  pr_number: "${{ fromJSON(needs.discover.outputs.pr_number) }}",
  pr_head_sha: "${{ github.event.pull_request.head.sha }}",
});
assert.deepEqual(probe.on.workflow_call.inputs, {
  publications: merge.on.workflow_call.inputs.publications,
  pr_number: { type: "number", required: true },
  pr_head_sha: { type: "string", required: true },
});
assert.equal(probe.jobs.probe.env.PR_HEAD_SHA, "${{ inputs.pr_head_sha }}");
assert.equal(probe.jobs.probe.env.PR_NUMBER, "${{ inputs.pr_number }}");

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
  "the rollback handler must treat the request payload only as a run ID and re-read all evidence",
);
assert.equal(deploy.permissions.contents, "read", "the deploy workflow remains read-only by default");
assert.equal(
  deploy.jobs.authorize.outputs.mode,
  "${{ steps.authorize.outputs.mode }}",
  "the trusted deployment authorizer exposes its verified source mode",
);
const rollbackClassification = deploy.jobs.deploy.steps.find((step) => step.id === "rollback-classification");
assert.equal(rollbackClassification.if, "always()");
assert.equal(rollbackClassification.run, "node scripts/rollback-request.mjs");
assert.equal(rollbackClassification.env.DEPLOYMENT_MODE, "${{ needs.authorize.outputs.mode }}");
const requestRollback = deploy.jobs["request-rollback"];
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
