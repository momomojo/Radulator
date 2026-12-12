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
- The controller requires a matching tree and the same signed alignment proof used for promotion before opening the ordinary develop lane. It reuses the immutable Git graph and rechecks the alignment PR, timeline, signed comments and authorization status on subsequent gate and merge reads. If a feature and its revert cancel out, the controller checks each intervening squash and its signed evidence before admitting the next PR. The merger checks the current PR immediately before and after revalidating signed history and the active deployment. The history digest must match preflight. Once those reads finish, the merger rechecks the current PR’s quorum and CI, then both publication receipts and strict branch protection. The queues serialize controller writes. GitHub does not provide an atomic comparison of comments on historical PRs with the subsequent merge request, so a change after the last read remains possible. The promoter waits for an actual change on develop before opening a production PR. An earlier promotion may stay open after a revert. Every gate read, including the final check under the merge queue, verifies its exact second parent against the live develop ref. A superseded promotion cannot ship even with a full review or a retained PASS.

## Recovering an interrupted authorization

GitHub [limits commit statuses](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status) to 1,000 per commit and context. A writer needs space for a pending status, the result and a possible revocation. An unchanged PASS can still go to the merge controller without a write. When fewer than three slots remain and the decision changes, push a fresh head for new CI and signed review. The sweep warns and skips this commit while continuing to check other PRs.

Only protected main starts a writer. An ordinary developer push to develop that starts E2E reaches the main workflow through E2E completion. The publisher and merger check the calling workflow, job, queue and immutable workflow SHA against the trusted checkout before using any write API. An old develop push or queued workflow that checks out newer code must stop. A job that already loaded the old executable cannot acquire a new lock retroactively.

### One-time activation of the #357 writers

Leave the repository variable `RADULATOR_CUTOVER_357` absent through the deployment. This disables new event and scheduled writes, including direct merge dispatches. Keep the existing review, branch and CI requirements enabled. The previous controller completes its own deployment handoff.

1. Verify the signed #357 merge, production deployment and marker. Stop if the main SHA changes. Wait for the legacy runs to finish. Do not rerun old workflow definitions.
2. Run `gh workflow run independent-review-gate.yml --ref main` on the deployed revision. This manual entry only exercises the two protected jobs. Require a successful first attempt on that exact main SHA, with both guards successful and both release commands skipped. Verify the logs for the caller, SHA, rejected first parent and restored checkout in each job. A skipped job, missing proof or an older attempt provides no evidence.
3. Check [active run counts](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow) twice for both the clinical gate and automatic merge workflows. Require zero for each of `requested`, `pending`, `waiting`, `queued` and `in_progress`, including reruns. Retain the proof run link, exact SHA and timestamped drain results. On any error, incomplete response, active job or changed revision leave the marker absent.
4. Only after verifying both the protected handoff and the drain, have the supervised repository operator set `RADULATOR_CUTOVER_357` to `drained-and-proven` and confirm readback. The jobs have no permission to set this variable. It records the one-time migration and grants no PR approval. Confirm the next fresh lifecycle signal on the alignment PR. Remove the marker to stop new writer runs if cutover verification fails. Already running jobs still need to drain.

### Scheduled recovery

[Scheduled events run on the default branch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Every scheduled run first calls the real evaluation and nested merge jobs in proof mode. Their ordinary workflow permissions still apply, but checkout persists no credentials, the proof process receives no GitHub token, and both release commands are skipped. Each job verifies the observed scheduled caller, queue, exact workflow and checkout, rejects the actual parent checkout and restores the verified revision. The nested output must return that run’s SHA before a scheduled writer can start. Missing evidence blocks recovery even when the scan has work. Neither this operational proof nor the PR rehearsal authorizes a release. Check the two proof logs on the first protected run before considering the scheduled path operational.

For a controller merge to develop, plan on scheduled reconciliation only. [GitHub suppresses events created with the workflow token](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). Neither a push run nor a PR-close signal is guaranteed. The main schedule runs at minute 47 every four hours. Each run checks up to 40 open PRs and independently rotates through up to 20 closed PRs updated since the day before workflow registration. With stable lists of N open and C relevant closed PRs, the rotation covers each group in ceil(N/40) and ceil(C/20) scheduled runs respectively. Failed reads are reported by PR number and failed publications by matrix job. Neither advances a timestamp. Each PR is reconsidered on its next turn even if no new event arrives. Delayed, skipped or failed Actions runs can extend elapsed time. A changed base invalidates prior signatures. Reconciliation never fabricates a new CI run or approval.

A transport interruption or [explicit GitHub rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit) while loading required promotion ancestry leaves a pending check. Defer throttled reads to a later sweep without a same-run retry. The scanner can resume only after verifying the exact ancestry and signed state. A conflicting parent list or invalid alignment receipt remains a terminal failure.

During rollout, an old neutral check can only trigger evaluation within the bounded open-PR sweep. Its fingerprint, output, head, publisher, immediately preceding start, unique PR and completed workflow must agree. Ambiguous ownership and clinical denials cannot trigger recovery. A valid old wait still requires current CI and signed quorum, then a newly published and verified v2 receipt before the merge controller can act.

The gate serializes every writer to the shared commit status, including scheduled recovery and signals without a PR association. If GitHub cannot confirm publication, recovery checks that the current start or success still belongs to this run. An interrupted publication blocks release. The pending status names the run and check ID. The scheduled scan verifies the bot, PR, commit, completed workflow and that exact check. An interrupted start can be retried when the bound check is still in progress. A completed PASS or temporary wait missing its terminal status requires a new signed evaluation and publication. A completed denial, missing link or uncertain identity stops recovery. An older unbound pending start needs a fresh lifecycle event. It never treats a failure as approval or retries a delivered clinical or policy denial. A ready PR with no previous evaluation receives its first check. A closed PR can leave a PASS, a wait from before closure, or a closure receipt on a shared commit. The scanner authenticates the receipt and rechecks the closed PR at the same commit in this repository. The open PR must first pass a fresh signed evaluation on its own head and base, even for its first publication. The writer rechecks both PRs, publishes a new decision, then verifies the result before any merge handoff. An authenticated wait or temporary loss of alignment evidence is reconsidered without writing until a fresh evaluation passes. A verified concurrent change during publication also blocks the head. The scanner requires a fresh signed PASS at the current PR, head and base before it can request a new publication. Incomplete Git comparison or tree evidence cannot authorize a remediation merge. A missed signature event can then resume publication. A lost terminal status leaves a run-linked interruption, while a delivered wait keeps its matching check even after a readback timeout. When an authenticated PASS is unchanged, the scheduled run retries only the merge handoff without consuming another commit status. The locked merger independently checks the signed state, branch policy and both receipts again.

In the [isolated GitHub round trip](https://github.com/momomojo/Radulator/actions/runs/48920640441/job/150458697023), GitHub returned the check URL in `details_url` when supplied the PR URL. The v2 check embeds the PR number in `external_id` and the exact repository and PR URL in its output. The publisher, recovery scanner and merger require both and reject unrelated links. The gate test replays the captured check and status responses through the production validators. Only the non-enforcing names are mapped. The test deliberately ended with its own synthetic approval revoked.

The read-only **Rehearse clinical authorization handoffs** workflow runs on changes to the release gate. It resolves the completed GitHub lifecycle signal, passes its PR and commit through a matrix and typed reusable workflow, and verifies the active Pages deployment against the actual attempt-specific job. The permission tests bind its inputs and matrix to the scheduled workflow. This rehearsal cannot publish a status or merge anything. After deployment, check the real default-branch gate and the next scheduled run separately.

The rehearsal is a separate Actions run from **E2E Tests**. Include both job links in the PR evidence after each revision. To locate it without relying on a previous commit's links, run the following from the candidate checkout.

```sh
head=$(git rev-parse HEAD)
gh api "repos/{owner}/{repo}/actions/runs?event=pull_request&head_sha=$head&per_page=100" \
  --jq '.workflow_runs[] | select(.path == ".github/workflows/clinical-authorization-rehearsal.yml") | [.id,.head_sha,.run_attempt,.conclusion,.html_url]'
```

Check the PR and head on the run, then inspect the successful attempt with `gh run view RUN_ID --attempt ATTEMPT --log`. In `discover`, verify the lifecycle run ID against the matching successful PR signal. In `reconcile (PR, HEAD) / probe`, verify the exact read-only handoff, deployed main SHA, Pages deployment ID, attempt and job link against the active deployment. A prior run, a unit fixture or the isolated publication test cannot establish this receipt.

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

The controller makes a merge commit, verifies its parents and tree, and leaves production at the approved main revision. On the next promotion, the verifier authenticates the empty topic and alignment merge against the common production tree, the signed deployment proof, all five CI results, both signatures and the gate approval recorded at merge. This pair contributes no feature changes. A missing or invalid alignment receipt blocks the promotion even under full review. Ordinary batch changes still require verified squash merges. Jev remains advisory.

When develop has the same tree as the common production ancestor, there is no batch to ship. The feature admission check verifies all parents and every signed PR up to the separate ancestry limit, including remediation and reverted changes. This check cannot authorize a promotion. Loss of any required evidence blocks both ordinary and remediation admission for that unchanged tree. Large histories can exhaust the Actions API budget or job timeout. Missing reads block the merge and require a fresh protected evaluation.

The two alignment commits do not consume batch slots. Above 30 content commits, reviewers must review the full production change. The gate still verifies every parent and any signed alignment. It blocks if the comparison is incomplete or exceeds the [GitHub comparison limit](https://docs.github.com/en/rest/commits/commits#compare-two-commits) of 250 listed commits without pagination.

For first rollout, admit the control-only repair on main through the ordinary production gate. Update the scheduled judges' trusted collector and signer checkout to that reviewed revision and the promoter's installed script to the corresponding reviewed file. Keep both judge identities, signing keys and schedules. GitHub's existing E2E completion and PR-comment events load the gate from protected default main while develop is catching up.
