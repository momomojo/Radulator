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

The promoter computes the actual merge result with `git merge-tree --write-tree` on the two pinned revisions. When that tree matches main it leaves existing PRs and refs alone, including when the same fix arrived independently on both branches. A conflict requires remediation. Missing or malformed Git evidence stops the run. Before opening a promotion, the new or existing candidate must have the expected tree and exactly those two parents in order.

- **Pair the counterpart with real content.** A develop PR whose content main already has must not be the only unreleased develop change. Put real content in the same PR. Or give the counterpart the `release-remediation` label and merge it while another develop change is still unreleased. Without the label, the controller holds it as `UNRELEASED_DEVELOP_HEAD` as soon as that other change has merged. Either way, the promotion that carries it is not empty.
- The controller requires a matching tree and the same signed alignment proof used for promotion before opening the ordinary develop lane. It reuses the immutable Git graph and rechecks the alignment PR, timeline, signed comments and authorization status on subsequent gate and merge reads. If a feature and its revert cancel out, the controller checks each intervening squash and its signed evidence before admitting the next PR. The merger checks the current PR immediately before and after revalidating signed history and the active deployment. The history digest must match preflight. Once those reads finish, the merger rechecks the current PR’s quorum and CI, then both publication receipts and strict branch protection. The queues serialize controller writes. GitHub does not provide an atomic comparison of comments on historical PRs with the subsequent merge request, so a change after the last read remains possible. The promoter waits for an actual change on develop before opening a production PR. An earlier promotion may stay open after a revert. Every gate read, including the final check under the merge queue, verifies its exact second parent against the live develop ref. A superseded promotion cannot ship even with a full review or a retained PASS.

## Recovering an interrupted authorization

GitHub [limits commit statuses](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status) to 1,000 per commit and context. Three free slots are required to publish a pending status and decision with room for revocation. At capacity, use a fresh PR head and repeat CI and signed review.

Only protected main starts a writer. An ordinary developer push to develop that starts E2E reaches the main workflow through E2E completion. The publisher and merger check the calling workflow, job, queue and immutable workflow SHA against the trusted checkout before using any write API. An old develop push or queued workflow that checks out newer code must stop. A job that already loaded the old executable cannot acquire a new lock retroactively.

### One-time activation of the #357 writers

Before replacing the live controller, the owner runs `gh workflow run independent-review-gate.yml --ref codex/clinical-gate-publication-readback` with the activation marker absent. Verify the exact candidate SHA and first attempt in the staging evaluation and nested merge. Both use the same steps as production. Verify only read access to contents and metadata in both runner setup logs and skipped production jobs. The [reusable workflow inherits the permissions of its caller](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow). Both guards must confirm the dispatched checkout, reject its parent, restore the checkout and demonstrate that the production writer refuses the topic. Both release steps must be skipped. Require the same run and attempt on the empty handoff. Retain both job links. An absent or skipped guard stops rollout while the previous controller remains live. The staging route closes on activation.

Leave the repository variable `RADULATOR_CUTOVER_357` absent through the deployment. This disables new writes. The merger has no independent event or dispatch entry point. Keep the existing review, branch and CI requirements enabled. The previous controller completes its own deployment handoff.

1. Verify the signed #357 merge, production deployment and marker. Stop if the main SHA changes. Wait for the legacy runs to finish. Do not rerun old workflow definitions.
2. Run `gh workflow run independent-review-gate.yml --ref main` on the deployed revision. This manual entry only exercises the two protected jobs. Require a successful first attempt on that exact main SHA, with both guards successful and both release commands skipped. Verify the logs for the caller, SHA, rejected first parent and restored checkout in each job. A skipped job, missing proof or an older attempt provides no evidence.
3. Check [active run counts](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow) twice for both the clinical gate and automatic merge workflows. Require zero for each of `requested`, `pending`, `waiting`, `queued` and `in_progress`, including reruns. Retain the proof run link, exact SHA and timestamped drain results. On any error, incomplete response, active job or changed revision leave the marker absent.
4. Only after verifying both the protected handoff and the drain, have the supervised repository operator set `RADULATOR_CUTOVER_357` to `drained-and-proven` and confirm readback. The jobs have no permission to set this variable. It records the one-time migration and grants no PR approval. Confirm the next fresh lifecycle signal on the alignment PR. Remove the marker to stop new writer runs if cutover verification fails. Already running jobs still need to drain.

A public green status can appear while GitHub readback is still in progress. Only a successful protected evaluation can pass the verified PR, check and status IDs to its nested merge job. That job requires the same run and attempt. It compares both IDs during preflight and again against the latest receipts before merge. A failed publisher blocks the whole handoff. Rerunning just the merger cannot reuse the previous attempt. In proof mode the two jobs pass a verified empty list and skip both release commands.

### Recheck a single interrupted PR

This version is event-driven. It has no scheduled repair. After cutover and after a controller merge to develop, check open PRs against their new base and inspect any recent closures with a retained PASS. Multiple PRs can share one commit. Verify the PR in the check identifier and output. Stop on ambiguous ownership. Never replay a closed PR over an open sibling. [GitHub can suppress events caused by the workflow token](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). A stale status can remain visible after a missed event. The merge controller checks live state again and refuses it.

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

## Aligning develop with deployed main

When develop is strictly behind main and the whole deployed baseline is intended for integration, create a unique topic on the exact live main and make one empty commit. Include the high-risk marker in the PR body so the full suite runs.

```sh
git fetch origin main develop
live_revision=$(git rev-parse origin/main)
git merge-base --is-ancestor origin/develop "$live_revision"
git switch -c "release/align-develop-$live_revision" "$live_revision"
git commit --allow-empty -m "chore(release): align develop with deployed main"
git push -u origin HEAD
```

Open the topic PR against develop with `<!-- radulator-risk: high -->` and the production deployment evidence. The trusted controller verifies both protected refs, the topic's sole parent and entire Git tree, the authorized deployment, live smoke and public release marker. Both reviewers sign that proof and all five exact CI results. Add `ready-for-gate` after green smoke. A changed head, protected base, or deployment invalidates the corresponding evidence.

The merger retains the repository-wide merge queue and also holds the same non-cancelling `pages` concurrency group as the production deployment workflow. That workflow owns every Pages write, including rollback. The merge job acquires both groups before checkout and holds them through the merge and receipt checks. A dispatch only enqueues a future deployment. No workflow waits for that deployment while holding the merge lock.

Alignment requires the protected merge job running the workflow revision signed as current main. It checks both refs, latest deployment and attempt, deployment activity and the uncached marker again immediately before the write. A stale workflow or changed observation blocks the request. Any future production writer must join the same queue before it can be enabled. GitHub's PR head condition alone cannot protect the production branch.

An older workflow can run again after a newer one finishes. The gate checks the active `github-pages` deployment and requires its successful status to link to the exact deploy job in the reviewed attempt. That job must have deployed and passed live smoke. The judges sign the deployment ID, run and attempt. Every develop admission requires the active Pages receipt, including ordinary and remediation PRs. Under the deployment queue, the merge job reads the live evidence again and refuses a superseding deployment or changed attempt even if a cached marker still matches.

The controller writes the run, attempt, check ID, status ID and a digest into the GitHub-signed alignment merge commit. The same digest appears in the protected merge step name. It binds the exact signed alignment, gate result, PR and receipt IDs to that attempt. Confirm the complete commit message, parents and tree. Wait for the original attempt to finish before checking admission. Both develop admission and promotion load the exact PR check, authorization, workflow attempt and job metadata again. Missing or expired GitHub metadata blocks both paths. Logs and artifacts are unnecessary. Before a merge request, the protected merger verifies the publisher handoff and signed decision in a separate read-only step. The write step repeats the checks. A timeout or ambiguous response permits up to four PR and four Git object reads, with no second merge request.

If develop advanced but readback failed or the runner stopped, inspect the original attempt before retrying any job. A new evaluation of the next develop PR or promotion is the recovery path. Its protected reader must verify both Git records, the original PR, the exact authorization pair, CI, signatures and the successful handoff step on that same attempt. The write step, job and original attempt must agree. A successful write followed by a failed or cancelled job needs the matching later checkout cleanup record. An interrupted write must land strictly before the original merge job releases the Pages lock. Timestamps in the same second cannot prove that order. The signed request time must fall inside the write step. Only a reported interval of 0 through 14 seconds is accepted for an interrupted write. A reported 15 seconds could be almost 16 seconds due to truncation. If settlement falls in the same second as the end of the step or later, the exact Git and comparison timestamps must agree, and GitHub’s merge event must bind the same bot, PR merge time and commit. A later or unverifiable settlement remains blocked and requires a separately reviewed controller repair. The reader reports a reconciled receipt for this case. No new write or replacement authorization is inferred. A failed evaluation, lost authorization or conflicting receipt stays blocked.

The controller leaves production at the approved main revision. On the next promotion, the verifier authenticates the empty topic and alignment merge against the common production tree, the signed deployment proof, all five CI results, both signatures and the gate approval recorded at merge. This pair contributes no feature changes. A missing or invalid alignment receipt blocks the promotion even under full review. Ordinary batch changes still require verified squash merges. Jev remains advisory.

When develop has the same tree as the common production ancestor, there is no batch to ship. The feature admission check verifies all parents and every signed PR up to the separate ancestry limit, including remediation and reverted changes. This check cannot authorize a promotion. Loss of any required evidence blocks both ordinary and remediation admission for that unchanged tree. Large histories can exhaust the Actions API budget or job timeout. Missing reads block the merge and require a fresh protected evaluation.

The two alignment commits do not consume batch slots. Above 30 content commits, reviewers must review the full production change. The gate still verifies every parent and any signed alignment. It blocks if the comparison is incomplete or exceeds the [GitHub comparison limit](https://docs.github.com/en/rest/commits/commits#compare-two-commits) of 250 listed commits without pagination.

For first rollout, admit the control-only repair on main through the ordinary production gate. Update the scheduled judges' trusted collector and signer checkout to that reviewed revision and the promoter's installed script to the corresponding reviewed file. Keep both judge identities, signing keys and schedules. GitHub's existing E2E completion and PR-comment events load the gate from protected default main while develop is catching up.
