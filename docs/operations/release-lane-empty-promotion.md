# Keeping the promotion queue moving

The promoter compares the complete trees of the protected heads. When they match it leaves production alone. Before admitting another PR the merge controller still verifies the deployment of current main, authorization, live smoke and public release marker. A tree match never approves a PR.

For a nonempty promotion, Git computes the merge tree without checking out application code. The promoter creates or reuses only a commit with that tree and exactly two parents, main then develop. A conflict stops publication. If the branches differ but their merge would add nothing to main, use one real, reviewed `release-remediation` change on develop. The ordinary gate and production review still apply. Never create a dummy change to satisfy the gate.

## Normal handoff

The promoter opens the PR with only the `promotion` label. It never adds, restores or removes `ready-for-gate`. A GitHub label event can trigger a review before a second API read returns. The promoter cannot confirm that write in time to make it safe. A restart, an old receipt or a successful smoke check must never restore withdrawn readiness.

The supervised operator uses the submission guard once. It verifies signed history, checks the [rework limits](../../AGENTS.md#rework-stops) and reserves the decision before writing. A lost write response requires readback. A signed veto ends this attempt. Verify the current protected main and develop commits, the promotion’s two parents and computed tree, the PR head and the latest successful CI attempt including source audits. Stop on duplicate or unbound runs, a hold, a previous withdrawal or incomplete evidence. Resolve ambiguity before requesting readiness. The gate independently verifies full CI and fresh signed approvals for the batch. Jev remains advisory.

The gate sets the required status to pending, publishes a completed check and verifies the linked status. A missing receipt allows two short read retries. Conflicting evidence stops the operation. A missed event can be replayed through the same gate. Replaying a rejection or a disputed check cannot approve it.

An old in-progress check can survive a canceled run. Replay can supersede it only when the original workflow's first attempt was canceled before a newer verified PASS on the same commit. The merger checks GitHub's run record, the original pending status, the PR, publisher and timestamps for every unfinished check. An active run, a rerun or missing evidence stops the merge. Never delete old checks or create a replacement status by hand.

## Controller and approval freshness

The evaluator and merger check out the same workflow commit and verify it against protected main. A PR targeting an older develop still runs the main controller. The default-branch E2E completion event reconciles develop pushes. Let any pre-upgrade runs finish before recovery. Replay a missed event from current main.

After checking the signed quorum and publication evidence, the merger reads the current PR, labels, relevant timeline events, main revision, comment count and every reviewed comment together. The latest relevant event must be the event the judges signed. Removing and reapplying a label changes that event even when all visible fields match. A changed or partial response, including a timeline window that no longer contains the signed event, stops the write.

The merger makes no other network reads before submitting the reviewed head. GitHub enforces the required status and [PR head SHA](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) at merge. Its API has no condition on comment revisions. A withdrawal after the final response can still race a merge. The Pages job therefore rechecks approval after the merge and build, immediately before publication. It reads the signed comments, current labels, timeline, latest CI attempt and GitHub Actions authorization directly. Each required production role must have a single current approval at merge and publication. An earlier CI attempt or duplicate signature cannot substitute for a withdrawal. It compares the title and description against the signed evidence digest. A single GraphQL response checks the PR, relevant events and every comment revision. Reads on either side must establish the same signed CI attempt and authorization. A queued gate event cannot delay this check. Both main pushes and automatic deployment requests require a matching merged PR. Verified rollback repeats its independent last-known-good selection.

If approval is withdrawn, publication stops and Pages keeps the previous version. Check the merge SHA and the serving marker separately. Resolve a disputed merge through a reviewed correction or revert. GitHub has no atomic comparison of all these resources at publication. A change after the last read of its resource can race the remaining requests, including an edit during the final CI read. Use the protected rollback process for an unsafe published release.

### Merged PR publication rehearsal

[Actions run 49586936559, attempt 1](https://github.com/momomojo/Radulator/actions/runs/49586936559/job/152693349033) tested the unmodified publication command at [806aea1](https://github.com/momomojo/Radulator/commit/806aea150853afe8dfea153bf87841f542fcc7c1). The [disposable workflow](https://github.com/momomojo/Radulator/blob/4112645fa1d50073a68a0cf2c312c53a838b7497/.github/workflows/publication-proof.yml) used Node 20 and the deploy job’s five read permissions. It had no write permissions, Pages step or deployment environment.

Both simulated event payloads used real GitHub data for [merged PR #364](https://github.com/momomojo/Radulator/pull/364). GitHub recorded source-branch deletion at 23:59:49 UTC on December 11. The signed base `4af18a2a`, head `01570308`, approval epoch, CI attempt, authorization status and final GraphQL snapshot passed after cleanup. Explicit dispatch and push lookup both selected `af98a0f16f1d3e78c2751552d26e7a985e87e0d9`. Replacing only [the verification comment](https://github.com/momomojo/Radulator/pull/364#issuecomment-7639399110) in the local HTTP response made the same push command refuse publication. No GitHub comment or release changed.

The gate and publication job select the latest CI run for the reviewed PR. After source deletion, a missing PR link requires a matching source branch, repository identities and exact signed workflow, run, suite and attempt. [Hosted check](https://github.com/momomojo/Radulator/actions/runs/49600637166/job/152743010280) accepted both deployment entry points using #364’s real detached run 48899886061. [Local response changes on the runner](https://github.com/momomojo/Radulator/blob/1ee1ba976c1b2ed906afd8a5aba6e21e3322b1fa/.github/workflows/association-proof.yml) confirmed a later run on another PR sharing the head was ignored. A newer same-PR run, unknown association, superseding attempt and withdrawn signature each stopped publication. Loopback smoke passed on the original upload.

[Publication timing check](https://github.com/momomojo/Radulator/actions/runs/49606803495/job/152765135305) exercised both real authorization paths with #364, then [modified local copies of the API responses](https://github.com/momomojo/Radulator/blob/de4ec2086fee4a434a7bbe5872bdf2cbed4bbc9c/.github/workflows/state-proof.yml). An edit before the first PR read, an edit in the GraphQL response, a newer CI run and an incremented attempt after that response all prevented publication. The same job repeated the shared-head and withdrawal cases above and verified the unchanged upload on loopback.

## Live deployment proof

Smoke checks the [serving artifact](https://radulator.com/releases/deployment.json) before and after requesting the home page, known calculator and sitemap. Only a matching SHA, workflow run and attempt can produce a successful receipt. The detailed smoke report is archived per attempt. The authenticated upload step retains the receipt in its name. The controller requires this receipt and the same live artifact before admitting the next change into develop. Retry only after proving the previous attempt never published. Rerun the entire workflow in that case. [GitHub retains upstream outputs during partial retries](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs). The marker writer names each upload with the authorized SHA, run ID and attempt. The deploy job compares that name and the [upload ID](https://github.com/actions/upload-pages-artifact/blob/v3/action.yml) with GitHub’s artifact record before passing the same name to [Pages](https://github.com/actions/deploy-pages/blob/v4/action.yml). This also applies to verified rollback.

[Read-only retry rehearsal](https://github.com/momomojo/Radulator/blob/d5b0aeb29bfc0b04309416386c646d5a21b4396a/.github/workflows/pages-proof.yml) on merged PR #364 used real uploads and served the downloaded archive on loopback. It had no Pages permission.

| Attempt | Result |
|---|---|
| [1, full run](https://github.com/momomojo/Radulator/actions/runs/49591325283/job/152709552540) | Upload 16905047223 matched both deployment entry points and passed smoke. |
| [2, downstream job only](https://github.com/momomojo/Radulator/actions/runs/49591325283/job/152710249545) | With unchanged SHA and mode, the inherited upload 16905047223 was rejected before use. |
| [3, complete rerun](https://github.com/momomojo/Radulator/actions/runs/49591325283/job/152711078979) | Fresh upload 16904547973 passed both authorization paths. Smoke verified `af98a0f16f1d3e78c2751552d26e7a985e87e0d9/49591325283/3`. |

The public artifact identifies the run and attempt to verify. An older run can publish last after a rerun. Competing runs for that SHA must have finished before the serving attempt. An active deployment, a later failure or uncertain ordering stops admission. A failed Pages call can still publish after its job ends. Allow the entire possible publication window to close. Recheck both public markers against the exact attempt and retained smoke evidence. A verified rollback restores its source revision and keeps admission closed for the failed main. Never dispatch that failed revision again to clear a hold.

## First rollout and recovery

The prior deployment has only a SHA marker. Keep develop closed until a new authorized deployment supplies its own attempt marker, successful smoke step and matching recorded receipt. To recover, select the last verified source revision and rebuild it with the current marker writer and smoke verifier. Do not reuse an old artifact or treat a rollback as proof that the failed main revision is serving.

[Hosted rehearsal, attempt 1](https://github.com/momomojo/Radulator/actions/runs/49472541504/attempts/1) used the controller at `0b0895d`. The [isolated branch](https://github.com/momomojo/Radulator/commit/4f781287ec79f19835393bfeea608f47d4e3b41b) added only a read-only workflow. The builds ran on loopback. There was no production write, deployment or release approval.

| Check | Observed result |
|---|---|
| [Final snapshot](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296221247) | The Actions token used the merger's read scopes, with contents and pull requests restricted to read. REST and GraphQL agreed on 13 comments and timeline event 39397603175. The real PR remained blocked. A prior readiness event and a changed comment each failed the snapshot check. |
| [First build](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296221116) | GitHub recorded the full dynamic step name with the rehearsal commit, run 49472541504 and attempt 1. Artifact 16847712760 was named `production-smoke-49472541504-1`. Its ZIP SHA-256 was `df0e8b677c3b4efebfc3a1f649fe5a5227bdefda5ff6781a872c72e4602974f0`. |
| [Recovery build](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296220690) | With a simulated failure the selector and authorizer chose [prior deployment 48902353233](https://github.com/momomojo/Radulator/actions/runs/48902353233) and rejected the wrong target. Rebuilding that revision produced receipt `af98a0f16f1d3e78c2751552d26e7a985e87e0d9/49472541504/1`. Recovery ZIP 16847512982 had SHA-256 `a63a63604b645fb86acd1313b0e89282fafa1fc880e4891d8d4c9ea26a3be54c`. |

Both ZIPs matched GitHub's digests, six smoke checks and both serving marker hashes. The release monitor rejected both rehearsal identities as production. A disposable replay mapped the workflow identity, branch, Pages step and origin to test the installed archive reader. It selected the first attempt's actual ZIP by name, stored and reread the original bytes and rejected a stale attempt. The recovery ZIP was verified separately. At rollout always check the real Pages job, public markers and archive again.

## Develop handoff rehearsal

On December 15, 2026, a private Actions repository exercised a real `pull_request_target` PR to `develop`. The [reviewed revision](https://github.com/momomojo/Radulator/commit/7eacd9c0f4e221367cc520d7e46216acec79dc7f) supplied the gate, reusable merger and deploy workflow (Git blobs `b157026b`, `168d4a7f`, `9a3a7a9a`) and unmodified gate module `2519798c`. The rehearsal kept the checkout refs, output, job condition, local workflow call and concurrency groups. It restricted execution to the test PR, reduced permissions to read, disabled credential persistence and replaced writes with in-memory publication and checkout assertions. Two ephemeral keys signed the synthetic high-risk fixture.

| Event and Actions run, attempt 1 | Observed outcome |
|---|---|
| Opened, 49573536395 | Missing verification returned `MISSING_JUDGE_ROLE`. GitHub skipped the merger without starting any steps. |
| Edited, 49573636440 | Removing verification after simulated publication returned `POST_PUBLISH_STATE_CHANGE`. GitHub again skipped the merger. |
| Synchronize, 49573773231 | Both test signatures passed. Evaluation finished at 15:17:12 UTC. At 15:17:15 job 152646206921 was pending with no steps while job 152645866324 held `pages`. |
| Lock holder, 49573701886 | The independent holder ran from 15:16:50 to 15:18:27 UTC. The reusable job started its first step at 15:18:30, 78 seconds after evaluation. |

Both jobs asserted that `GITHUB_WORKFLOW_SHA`, the checked-out commit and the default branch were `78d29ae4e581d6726df05e6be5b391b467338d21`. GitHub's referenced-workflow record independently resolved the local merger to that revision. The target was `913ec870` and the synchronized head was `3bafcabd`. Neither target nor head supplied executable code. All refs matched after the run and the draft stayed unmerged. The private archive retains the job records and assertions (receipt SHA-256 `c96166f2ae196541002de27907229813c75ef99ed2ce1034682e024b421a0c13`).

The public [companion run](https://github.com/momomojo/Radulator/actions/runs/49477317577) exposes the [signature probe](https://github.com/momomojo/Radulator/blob/df327f0ddcf8aaef390e8072adafe7bce916eaa6/gate-probe.mjs), [missing role](https://github.com/momomojo/Radulator/actions/runs/49477317667), [withdrawal](https://github.com/momomojo/Radulator/actions/runs/49477317576) and [lock holder](https://github.com/momomojo/Radulator/actions/runs/49477317716) on an isolated push. Only the private run tested PR event resolution. Neither run confers release authority.

## Missed events

Run `gh workflow run independent-review-gate.yml --ref main -f pr_number=NUMBER` once for the affected PR after the review queue drains. Only a verified PASS can start the trusted merger. Review events wait in a separate queue with one active caller. At most one such caller can request the Pages lock. The merger acquires that lock before reading fresh evidence and holds it through the protected write and readback. Deployment and rollback requests retain their own capacity even when review events fill their queue. The merger never runs PR code.

## Mixed changes

The ordinary controller cannot authorize a combined change to release controls and clinical evidence. A branch name, dispatch, exact copy of a production tree or previous review cannot change this rule. When the two branches already have identical content, the promoter avoids creating an empty PR. The merger still verifies the deployment, the live artifact and the incoming PR's checks.
