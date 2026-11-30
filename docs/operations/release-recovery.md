# Recovering from coupled CI failures

Use this procedure when a tooling PR and a clinical PR each fix a required check that the other needs, and the two fixes can pass together. Keep the two source PRs, review records, and commit IDs. Use the same GitHub release history and production smoke checks as any clinical release.

## Prove the composition

1. Record the failing jobs on the current protected base and on each component. Capture the base, tooling head, clinical head, and composed head as full commit IDs.
2. Run `node /path/to/trusted/scripts/release-recovery-composition.mjs BASE TOOLING CLINICAL CANDIDATE` from a checkout with all four objects and a Git version that supports `merge-tree --merge-base`. Load the verifier and its release-policy import from the same independently pinned controller revision. The verifier reconstructs the expected tree from the pinned base and compares its complete Git object ID to the candidate. Retain the output alongside the candidate PR's full CI run.
3. The tooling component may update the existing lockfile and move the three Chromium jobs to the proven Ubuntu 24.04 image. All other workflow bytes must match the base. Review lockfile provenance and the production dependency audit. The clinical component stays within calculator and source-evidence paths and requires independent clinical review. Any overlapping path, altered file, extra file, or base advance requires a new composition.
4. Run the existing exact-revision workflow on the candidate. The required result includes smoke, targeted tests, the full Playwright suite, all current clinical source audits, and the production dependency audit. Record the check identities and conclusions.

The composition report establishes what would ship. Release authorization additionally requires the repository's independent primary and verification approvals and the trusted merge controller.

## Provision and verify the trusted recovery path

The deployed gate rejects mixed clinical and release-control changes before it collects reviews. A repository maintainer must first provision an independently trusted gate and merge-controller revision. Review and pin that revision separately from the proposed clinical and tooling changes. Confirm its authority on a test repository with the same required checks and both judge roles before enabling it for Radulator.

For each recovery, the trusted path must read maintainer authorization bound to exactly one repository, PR, base, head, composition digest, and expiry. The authorization comes from maintainer-controlled configuration outside the candidate. The evaluator independently recomputes the file and blob proof, validates the established exact-revision CI, and requires fresh signatures from both configured clinical roles for the same recovery and CI evidence. The controller repeats those checks on readback immediately before merge. Keep the GitHub required checks and existing review identities in force.

Exercise refusal on a stale base, expired maintainer authorization, an altered workflow or composition, a failed source audit, a missing or stale signature, and a changed merge head. A test with both fresh signatures and green full CI must make precisely the approved head eligible for the existing protected merge and deployment.

Recompute everything against the current production base if the recovery passes through `develop`. A promotion can change the head, base, and tree, so it requires fresh full CI and both approvals. Validate the served SHA and the changed calculator on radulator.com before closing the source-drift issue and the recovery record.

## Prevent the same outage

Use the existing source-audit reporting cadence to surface a new live source revision as soon as it fails. Monitor the production dependency audit and browser-runner support before those failures block open PRs. Keep test runners on a supported image, upgrade them through a tooling PR, and treat a drift alert as existing release work with an owner. Retain the composition proof for simultaneous failures that still require an atomic recovery.
