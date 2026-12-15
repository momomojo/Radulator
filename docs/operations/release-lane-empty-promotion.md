# Keeping the promotion queue moving

The promoter compares the complete trees of the protected heads. When they match it leaves production alone. Before admitting another PR the merge controller still verifies the deployment of current main, authorization, live smoke and public release marker. A tree match never approves a PR.

For a nonempty promotion, Git computes the merge tree without checking out application code. The promoter creates or reuses only a commit with that tree and exactly two parents, main then develop. A conflict stops publication. If the branches differ but their merge would add nothing to main, use one real, reviewed `release-remediation` change on develop. The ordinary gate and production review still apply. Never create a dummy change to satisfy the gate.

## Normal handoff

The promoter opens the PR with only the `promotion` label. It never adds, restores or removes `ready-for-gate`. A GitHub label event can trigger a review before a second API read returns. The promoter cannot confirm that write in time to make it safe. A restart, an old receipt or a successful smoke check must never restore withdrawn readiness.

For now the supervised release operator requests review once. Verify the current protected main and develop commits, the promotion’s two parents and computed tree, the PR head and the latest successful CI attempt including source audits. Stop on duplicate or unbound runs, a hold, a previous withdrawal or incomplete evidence. Resolve ambiguity explicitly before applying `ready-for-gate`. The gate independently verifies full CI and fresh signed approvals for the batch. Jev remains advisory.

The gate sets the required status to pending, publishes a completed check and verifies the linked status. A missing receipt allows two short read retries. Conflicting evidence stops the operation. A missed event can be replayed through the same gate. Replaying a rejection or a disputed check cannot approve it.

An old in-progress check can survive a canceled run. Replay can supersede it only when the original workflow's first attempt was canceled before a newer verified PASS on the same commit. The merger checks GitHub's run record, the original pending status, the PR, publisher and timestamps for every unfinished check. An active run, a rerun or missing evidence stops the merge. Never delete old checks or create a replacement status by hand.

## Controller and approval freshness

The evaluator and merger check out the same workflow commit and verify it against protected main. A PR targeting an older develop still runs the main controller. The default-branch E2E completion event reconciles develop pushes. Let any pre-upgrade runs finish before recovery. Replay a missed event from current main.

After checking the signed quorum and publication evidence, the merger reads the current PR, labels, relevant timeline events, main revision, comment count and every reviewed comment together. The latest relevant event must be the event the judges signed. Removing and reapplying a label changes that event even when all visible fields match. A changed or partial response, including a timeline window that no longer contains the signed event, stops the write.

The merger makes no other network reads before submitting the reviewed head. GitHub enforces the required status and [PR head SHA](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) at merge. Its API has no condition on comment revisions. A withdrawal after the final response can still race a merge. If that happens, check the merge result immediately and follow the protected rollback process for an unsafe release.

## Live deployment proof

Smoke checks the [serving artifact](https://radulator.com/releases/deployment.json) before and after requesting the home page, known calculator and sitemap. Only a matching SHA, workflow run and attempt can produce a successful receipt. The detailed smoke report is archived per attempt. The authenticated upload step retains the receipt in its name. The controller requires this receipt and the same live artifact before admitting the next change into develop. After a partial retry that reused another attempt's build, require a complete authorized deployment.

The public artifact identifies the run and attempt to verify. An older run can publish last after a rerun. Competing runs for that SHA must have finished before the serving attempt. An active deployment, a later failure or uncertain ordering stops admission.

## First rollout and recovery

The prior deployment has only a SHA marker. Keep develop closed until a new authorized deployment supplies its own attempt marker, successful smoke step and matching recorded receipt. To recover, select the last verified source revision and rebuild it with the current marker writer and smoke verifier. Do not reuse an old artifact or treat a rollback as proof that the failed main revision is serving.

[Hosted rehearsal, attempt 1](https://github.com/momomojo/Radulator/actions/runs/49472541504/attempts/1) used the controller at `0b0895d`. The [isolated branch](https://github.com/momomojo/Radulator/commit/4f781287ec79f19835393bfeea608f47d4e3b41b) added only a read-only workflow. The builds ran on loopback. There was no production write, deployment or release approval.

| Check | Observed result |
|---|---|
| [Final snapshot](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296221247) | The Actions token used the merger's read scopes, with contents and pull requests restricted to read. REST and GraphQL agreed on 13 comments and timeline event 39397603175. The real PR remained blocked. A prior readiness event and a changed comment each failed the snapshot check. |
| [First build](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296221116) | GitHub recorded the full dynamic step name with the rehearsal commit, run 49472541504 and attempt 1. Artifact 16847712760 was named `production-smoke-49472541504-1`. Its ZIP SHA-256 was `df0e8b677c3b4efebfc3a1f649fe5a5227bdefda5ff6781a872c72e4602974f0`. |
| [Recovery build](https://github.com/momomojo/Radulator/actions/runs/49472541504/job/152296220690) | With a simulated failure the selector and authorizer chose [prior deployment 48902353233](https://github.com/momomojo/Radulator/actions/runs/48902353233) and rejected the wrong target. Rebuilding that revision produced receipt `af98a0f16f1d3e78c2751552d26e7a985e87e0d9/49472541504/1`. Recovery ZIP 16847512982 had SHA-256 `a63a63604b645fb86acd1313b0e89282fafa1fc880e4891d8d4c9ea26a3be54c`. |

Both ZIPs matched GitHub's digests, six smoke checks and both serving marker hashes. The release monitor rejected both rehearsal identities as production. A disposable replay mapped the workflow identity, branch, Pages step and origin to test the installed archive reader. It selected the first attempt's actual ZIP by name, stored and reread the original bytes and rejected a stale attempt. The recovery ZIP was verified separately. At rollout always check the real Pages job, public markers and archive again.

## Missed events

Run `gh workflow run independent-review-gate.yml --ref main -f pr_number=NUMBER` once for the affected PR after the review queue drains. Only a verified PASS can start the trusted merger. Review events wait in a separate queue with one active caller. At most one such caller can request the Pages lock. The merger acquires that lock before reading fresh evidence and holds it through the protected write and readback. Deployment and rollback requests retain their own capacity even when review events fill their queue. The merger never runs PR code.

## Mixed changes

The ordinary controller cannot authorize a combined change to release controls and clinical evidence. A branch name, dispatch, exact copy of a production tree or previous review cannot change this rule. When the two branches already have identical content, the promoter avoids creating an empty PR. The merger still verifies the deployment, the live artifact and the incoming PR's checks.
