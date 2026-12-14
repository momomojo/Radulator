# Keeping the promotion queue moving

The promoter compares the complete trees of the protected heads. When they match it leaves production alone. Before admitting another PR the merge controller still verifies the deployment of current main, authorization, live smoke and public release marker. A tree match never approves a PR.

For a nonempty promotion, Git computes the merge tree without checking out application code. The promoter creates or reuses only a commit with that tree and exactly two parents, main then develop. A conflict stops publication. If the branches differ but their merge would add nothing to main, use one real, reviewed `release-remediation` change on develop. The ordinary gate and production review still apply. Never create a dummy change to satisfy the gate.

## Normal handoff

The promoter opens the PR with only the promotion label. The next scheduled check requests review once the current attempt's Smoke Tests pass. A hold or withdrawal stops automatic readiness. The signed gate still requires the full production suite and a fresh review of the batch. Jev is advisory.

The gate sets the required status to pending, publishes a completed check and verifies the linked status. A missing receipt allows two short read retries. Conflicting evidence stops the operation. A missed event can be replayed through the same gate. Replaying a rejection or a disputed check cannot approve it.

## Missed events

Run `gh workflow run independent-review-gate.yml --ref main -f pr_number=NUMBER` once for the affected PR after the review queue drains. Only a verified PASS can start the trusted merger. Review events wait in a separate queue with one active caller. At most one such caller can request the Pages lock. The merger acquires that lock before reading fresh evidence and holds it through the protected write and readback. Deployment and rollback requests retain their own capacity even when review events fill their queue. The merger never runs PR code.

## One-time recovery when develop is strictly behind

Automatic alignment is disabled. The following procedure is for a verified production tree when neither a clinical-only nor a control-only change can pass the older toolchain. Ordinary mixed changes remain prohibited. Confirm the protected default workflow, both installed judges and the promoter support this procedure.

Check [the live artifact](https://radulator.com/releases/deployment.json) against the successful deployment's SHA, run ID and attempt. A completed rerun can replace the site without changing the SHA. The gate and the locked merger read this marker independently. A missing marker, a partial retry that reused an older build or an ambiguous publication blocks recovery. Use a complete authorized production deployment to restore evidence.

1. Confirm that develop is an ancestor of the latest authorized, smoke-tested main. Create `release/align-develop-<full-main-sha>` with exactly one commit whose **only parent is develop** and whose tree is the full main tree. Use `git commit-tree <main-tree> -p <develop-sha> -m "Restore verified production tree"`. Keep this topic immutable.
2. Target develop. Include deployment evidence and `<!-- radulator-risk: high -->`. Add `ready-for-gate` after smoke passes. Wait for all five exact jobs and both signed reviews on the same PR, base, head, tree and deployment attempt. Jev remains advisory. The required authorization stays pending.
3. Only for this step, the owner must verify two additional active repository rulesets with **empty bypass lists**. One targets only main and restricts updates and deletion. The other targets only develop and requires PRs, blocks force pushes and restricts deletion. **That same develop ruleset** must require strict up-to-date checks for `Radulator Clinical Release Authorization` from the GitHub Actions App (15368). A separate rule cannot supply this condition. Both use exact full refs without exclusions. The merge identity must have no bypass. Preserve all existing protections. No workflow may grant itself these protections or alter them.
4. Read both complete rulesets with the owner's authenticated GitHub CLI. Confirm that each `bypass_actors` array exists and is empty. Read-only clients cannot attest this. Record each ID and `updated_at` as Unix milliseconds. Dispatch the same gate from main as the repository owner with the PR number and `-f alignment_guard=HEAD:MAIN_ID:MAIN_MS:DEVELOP_ID:DEVELOP_MS`. Use the full topic SHA for HEAD. No re-runs. A changed ruleset, missing protection, stale evidence or incomplete verification requires a stop.
5. Keep the rules active until the run finishes. Verify both parents and the complete tree on develop. If a write is uncertain, resolve the actual branch state and revoke outstanding authorization before removing the temporary restrictions. Never force or manually merge. Confirm no empty promotion opens.

The single-child topic makes every intervening advance of develop stale under GitHub's strict up-to-date requirement. That protection is enforced at the write. The production update restriction protects main while the shared Pages lock protects deployment. The merge receipt is an audit check. The next real improvement on develop can edit the same lines as an earlier hotfix. If its parent's complete tree equals main, the reviewed change applies exactly. Its normal two-parent promotion reconnects the histories and requires full CI, production review and live verification.
