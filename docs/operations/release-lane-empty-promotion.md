# Release lane: empty promotion

## Symptom

- A promotion PR (`release/promote-<main>-<develop>`) changes no files: merging develop into main gives main's own tree.
- The clinical gate refuses any PR without changed files (`INCOMPLETE_FILE_LIST`), so that promotion can never merge.
- Develop's head therefore never becomes part of main. The merge controller holds every develop PR without the `release-remediation` label (`UNRELEASED_DEVELOP_HEAD`), and the release queue stops.

## Cause

The same change landed on main and on develop, for example a hotfix to main and its develop counterpart, so the develop commit adds nothing main lacks.

On 2026-10-03 this happened with the `braces` advisory fix:
- it went to main as #334 and to develop as #335, with an identical lockfile so the two would not conflict;
- the promotion carrying #335, #336, was empty.

## Recovery

1. Merge one `release-remediation` PR into develop that carries a real, low-risk change. This runbook was that change. The label lets it merge past `UNRELEASED_DEVELOP_HEAD`.
2. The promoter replaces the empty promotion with one that carries the stuck develop commit plus that change. Its diff is not empty, so it goes through the gate and judges as usual.
3. Once that promotion merges, develop's head is part of main and the lane reopens for every develop PR.

## Prevention

- **Pair the counterpart with real content.** A develop PR whose content main already has must not be the only unreleased develop change. Put real content in the same PR. Or give the counterpart the `release-remediation` label and merge it while another develop change is still unreleased. Without the label, the controller holds it as `UNRELEASED_DEVELOP_HEAD` as soon as that other change has merged. Either way, the promotion that carries it is not empty.
- **Code fix (follow-up).** The controller could treat develop as released when the promotion of develop's exact head has main's tree. Until then, use the recovery above.

## Recovering an interrupted authorization

GitHub [limits commit statuses](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status) to 1,000 per commit and context. Three free slots are required to publish a pending status and decision with room for revocation. At capacity, use a fresh PR head and repeat CI and signed review.

Only protected main starts a writer. An ordinary developer push to develop that starts E2E reaches the main workflow through E2E completion. The publisher and merger check the calling workflow, job, queue and immutable workflow SHA against the trusted checkout before using any write API. An old develop push or queued workflow that checks out newer code must stop. A job that already loaded the old executable cannot acquire a new lock retroactively.

### One-time activation of the #357 writers

Before replacing the live controller, the owner runs `gh workflow run independent-review-gate.yml --ref codex/clinical-gate-publication-readback` with the activation marker absent. Verify the exact candidate SHA and first attempt in the staging evaluation and nested merge. Both use the same steps as production. Verify only read access to contents and metadata in both runner setup logs and skipped production jobs. The [reusable workflow inherits the permissions of its caller](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow). Both guards must confirm the dispatched checkout, reject its parent, restore the checkout and demonstrate that the production writer refuses the topic. Both release steps must be skipped. Require the same run and attempt on the empty handoff. Retain both job links. An absent or skipped guard stops rollout while the previous controller remains live. The staging route closes on activation.

Leave the repository variable `RADULATOR_CUTOVER_357` absent through the deployment. This disables new writes. The merger has no independent event or dispatch entry point. Keep the existing review, branch and CI requirements enabled. The previous controller completes its own deployment handoff.

1. Verify the signed #357 merge, production deployment and marker. Stop if the main SHA changes. Wait for the legacy runs to finish. Do not rerun old workflow definitions.
2. Run `gh workflow run independent-review-gate.yml --ref main` on the deployed revision. This manual entry only exercises the two protected jobs. Require a successful first attempt on that exact main SHA, with both guards successful and both release commands skipped. Verify the logs for the caller, SHA, rejected first parent and restored checkout in each job. A skipped job, missing proof or an older attempt provides no evidence.
3. Check [active run counts](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow) twice for both the clinical gate and automatic merge workflows. Require zero for each of `requested`, `pending`, `waiting`, `queued` and `in_progress`, including reruns. Retain the proof run link, exact SHA and timestamped drain results. On any error, incomplete response, active job or changed revision leave the marker absent.
4. Only after verifying both the protected handoff and the drain, have the supervised repository operator set `RADULATOR_CUTOVER_357` to `drained-and-proven` and confirm readback. The jobs have no permission to set this variable. It records the one-time migration and grants no PR approval. Confirm a fresh lifecycle signal on the next PR and verify that the protected jobs use the deployed revision. Remove the marker to stop new writer runs if cutover verification fails. Already running jobs still need to drain.

A public green status can appear while GitHub readback is still in progress. Only a successful protected evaluation can pass the verified PR, check and status IDs to its nested merge job. That job requires the same run and attempt. It compares both IDs during preflight and again against the latest receipts before merge. A failed publisher blocks the whole handoff. Rerunning just the merger cannot reuse the previous attempt. In proof mode the two jobs pass a verified empty list and skip both release commands.

### A rollback request failed before deployment

A rejected rollback can leave the prior production build untouched. The gate skips that run only for a trusted rollback dispatch on the same main when **every** attempt failed the authorization step and the build, deploy and rollback-request jobs were skipped without steps. It examines at most ten recent runs and ten rejected attempts. Incomplete or conflicting evidence, a rollback that actually ran, an active deployment or exhaustion of this bound keeps the lane closed. No recovery deploy is needed for a proven rejection. The active Pages receipt, prior authorization, live smoke and uncached marker must still match the trusted deployment of current main.

### Recover after an older deployment runs again

A rerun keeps the original run’s creation time. If an older run deploys after a newer run for the same main SHA, the controller intentionally returns `PAGES_WRITE_UNVERIFIED`. Matching code and a green smoke check alone cannot resolve conflicting deployment identities.

1. Compare the current main ref, the latest-created `deploy.yml` run and its attempt-specific jobs with the active Pages deployment and status log URL. Confirm both runs were trusted deployments of the **same** current main, the original signed PR is merged, both authorized and passed smoke, Pages is idle, and the protected ref and [live marker](https://radulator.com/) agree. Check the marker at `/releases/<main-sha>.json` without caching. Stop for rollback, a different SHA, an unknown writer, any active run or missing evidence.
2. An authorized operator may [rerun the entire latest-created deployment](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) once with `gh run rerun RUN_ID`. Use the verified automatic merge dispatch that rechecks current main and its merged PR. Never rerun just one job or the older writer. If unavailable or outside the rerun window, retain the hold for a new reviewed release.
3. Require successful authorization, deployment and smoke in the new attempt, the new job URL in the active Pages status, the original main still current and the matching uncached marker. Confirm the Pages queue is idle and recheck the PR below. The rehearsal probe and admission check enforce the same evidence. A stale job URL, unauthorized writer or failed recovery leaves admission closed.

### Recheck a single interrupted PR

[GitHub suppresses pull request events during conflicts](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request). A default-branch check at minutes 17 and 47 of each hour searches open PRs for a current PR-bound success whose head now conflicts. Only the trusted publisher can replace that success with a blocking result. It cannot authorize a release or invoke the merger. GitHub can delay schedules. A normal fresh event after conflict resolution must pass the full gate. The scan does not repair unrelated interruptions or legacy checks without a PR identity. After cutover and after a controller merge to develop, check open PRs against their new base and inspect any recent closures with a retained PASS. Multiple PRs can share one commit. Verify the PR in the check identifier and output. Stop on ambiguous ownership. Never replay a closed PR over an open sibling. [GitHub can suppress events caused by the workflow token](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). A stale status can remain visible after a missed event. The merge controller checks live state again and refuses it.

1. Confirm the PR, head, base, CI attempt and signed reviews. Resolve denials on a new head. Wait for a pending job or outstanding review. A changed base requires fresh evidence. Pause after any [rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit) until reads are available again.
2. If a write was interrupted or the expected event never arrived, identify the latest completed PR lifecycle signal. Use `gh api "repos/{owner}/{repo}/actions/workflows/pr-lifecycle-signal.yml/runs?event=pull_request&head_sha=$head&status=completed"`. Verify its repository, one associated PR, current commit and unmodified permissionless workflow. [Rerun](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) just that signal once with `gh run rerun SIGNAL_ID`. Do not rerun a previous writer, change labels or repeatedly dispatch CI.
3. Without a matching signal, the next normal PR update or signed review will trigger evaluation. An authorized operator can also record the interruption once in a plain PR comment. A comment grants no approval. Check that a new protected workflow ran for that PR on the current main. A manual gate dispatch only tests the guards.
4. Confirm that the newest check and bot status identify the same PR, head and decision. For a PASS, check the current base, CI and signed quorum against the fingerprint, then verify the automatic merge result. A cancelled first write, an older green status or a successful Actions job alone cannot authorize release. Stop and investigate if the new evaluation is missing or its receipts disagree.

In the [isolated GitHub round trip](https://github.com/momomojo/Radulator/actions/runs/48920640441/job/150458697023), GitHub returned the check URL in `details_url` when supplied the PR URL. The v2 check embeds the PR number in `external_id` and the exact repository and PR URL in its output. The publisher and merger require both and reject unrelated links. The gate test replays the captured check and status responses through the production validators. Only the non-enforcing names are mapped. The test deliberately ended with its own synthetic approval revoked.

The read-only **Rehearse clinical authorization handoffs** workflow runs on changes to the release gate. It resolves the completed GitHub lifecycle signal, passes its PR, commit and a synthetic publication through the same job output format to a typed reusable workflow, and verifies the active Pages deployment against the actual attempt-specific job. This rehearsal cannot publish a status or merge anything. After deployment, check the real default-branch gate separately.

The rehearsal is a separate Actions run from **E2E Tests**. Include both job links in the PR evidence after each revision. To locate it without relying on a previous commit's links, run the following from the candidate checkout.

```sh
head=$(git rev-parse HEAD)
gh api "repos/{owner}/{repo}/actions/runs?event=pull_request&head_sha=$head&per_page=100" \
  --jq '.workflow_runs[] | select(.path == ".github/workflows/clinical-authorization-rehearsal.yml") | [.id,.head_sha,.run_attempt,.conclusion,.html_url]'
```

Check the PR and head on the run, then inspect the successful attempt with `gh run view RUN_ID --attempt ATTEMPT --log`. In `discover`, verify the lifecycle run ID against the matching successful PR signal. In `reconcile / probe`, verify the exact read-only handoff, deployed main SHA, Pages deployment ID, attempt and job link against the active deployment. A prior run, a unit fixture or the isolated publication test cannot establish this receipt.
