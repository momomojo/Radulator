# Keeping the promotion queue moving

The promoter compares the complete trees of the protected heads. When they match it leaves production alone. Before admitting another PR the merge controller still verifies the deployment of current main, authorization, live smoke and public release marker. A tree match never approves a PR.

For a nonempty promotion, Git computes the merge tree without checking out application code. The promoter creates or reuses only a commit with that tree and exactly two parents, main then develop. A conflict stops publication. If the branches differ but their merge would add nothing to main, use one real, reviewed `release-remediation` change on develop. The ordinary gate and production review still apply. Never create a dummy change to satisfy the gate.

## Catching up after production hotfixes

When develop is strictly behind main and older tooling blocks both halves of an update, bring back only the exact deployed production tree. First confirm that the protected default controller and the installed judges and promoter all include this protocol.

1. Fetch both protected branches. Verify that develop is an ancestor of current main and that the latest authorized deployment and live smoke succeeded for that main commit.
2. From that exact main commit create `release/align-develop-<full-main-sha>` with one empty commit as its only child on the topic. This gives CI and the signatures a distinct identity. Never modify a file or merge another branch onto this topic.
3. Open the PR against develop. Include the deployment evidence and the `<!-- radulator-risk: high -->` marker in the body. Add `ready-for-gate` only after exact smoke succeeds. The trusted default-branch workflow handles E2E completion and signed review events while the older develop controller still rejects mixed work.
4. Both judges must sign the exact PR, base, tree, deployment attempt and five successful CI jobs. A changed branch, tree or deployed version requires fresh evidence. All other mixed changes remain blocked. Only the trusted merge controller may merge. It checks that the resulting commit preserves both parents and the complete production tree.
5. Confirm that no empty promotion opens and that the next ordinary improvement reaches main through the normal full production review, deployment and live check. Jev remains advisory.
