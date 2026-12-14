# Keeping the promotion queue moving

The promoter compares the complete trees of the protected heads. When they match it leaves production alone. Before admitting another PR the merge controller still verifies the deployment of current main, authorization, live smoke and public release marker. A tree match never approves a PR.

For a nonempty promotion, Git computes the merge tree without checking out application code. The promoter creates or reuses only a commit with that tree and exactly two parents, main then develop. A conflict stops publication. If the branches differ but their merge would add nothing to main, use one real, reviewed `release-remediation` change on develop. The ordinary gate and production review still apply. Never create a dummy change to satisfy the gate.

## Normal handoff

The promoter opens the PR with only the promotion label. The next scheduled check requests review once the current attempt's Smoke Tests pass. A hold or withdrawal stops automatic readiness. The signed gate still requires the full production suite and a fresh review of the batch. Jev is advisory.

The gate sets the required status to pending, publishes a completed check and verifies the linked status. A missing receipt allows two short read retries. Conflicting evidence stops the operation. A missed event can be replayed through the same gate. Replaying a rejection or a disputed check cannot approve it.

## Missed events

Run `gh workflow run independent-review-gate.yml --ref main -f pr_number=NUMBER` once for the affected PR after the review queue drains. Only a verified PASS can start the trusted merger. Review events wait in a separate queue with one active caller. At most one such caller can request the Pages lock. The merger acquires that lock before reading fresh evidence and holds it through the protected write and readback. Deployment and rollback requests retain their own capacity even when review events fill their queue. The merger never runs PR code.

## Mixed changes

The ordinary controller cannot authorize a combined change to release controls and clinical evidence. A branch name, dispatch, exact copy of a production tree or previous review cannot change this rule. When the two branches already have identical content, the promoter avoids creating an empty PR. The merger still verifies the deployment, the live artifact and the incoming PR's checks.
