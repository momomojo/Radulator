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

## Missed events

Run `gh workflow run independent-review-gate.yml --ref main -f pr_number=NUMBER` once for the affected PR after the review queue drains. Only a verified PASS can start the trusted merger. Review events wait in a separate queue with one active caller. At most one such caller can request the Pages lock. The merger acquires that lock before reading fresh evidence and holds it through the protected write and readback. Deployment and rollback requests retain their own capacity even when review events fill their queue. The merger never runs PR code.

## Mixed changes

The ordinary controller cannot authorize a combined change to release controls and clinical evidence. A branch name, dispatch, exact copy of a production tree or previous review cannot change this rule. When the two branches already have identical content, the promoter avoids creating an empty PR. The merger still verifies the deployment, the live artifact and the incoming PR's checks.
