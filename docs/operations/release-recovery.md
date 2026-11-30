# Recovering from coupled CI failures

Use this procedure when a tooling PR and a clinical PR each fix a required check that the other needs, and the two fixes can pass together. Keep the two source PRs, review records, and commit IDs. Use the same GitHub release history and production smoke checks as any clinical release.

## Prove the composition

1. Record the failing jobs on the current protected base and on each component. Capture the base, tooling head, clinical head, and composed head as full commit IDs.
2. Run `node /path/to/trusted/scripts/release-recovery-composition.mjs BASE TOOLING CLINICAL CANDIDATE` from a checkout with all four objects and a Git version that supports `merge-tree --merge-base`. Load the verifier and its release-policy import from the same independently pinned controller revision. The verifier reconstructs the expected tree from the pinned base and compares its complete Git object ID to the candidate. Retain the output alongside the candidate PR's full CI run.
3. The tooling component may update the existing lockfile and move the three Chromium jobs to the proven Ubuntu 24.04 image. All other workflow bytes must match the base. Review lockfile provenance and the production dependency audit. The clinical component stays within calculator and source-evidence paths and requires independent clinical review. Any overlapping path, altered file, extra file, or base advance requires a new composition.
4. Run the existing exact-revision workflow on the candidate. The required result includes smoke, targeted tests, the full Playwright suite, all current clinical source audits, and the production dependency audit. Record the check identities and conclusions.

The composition report establishes what would ship. Release authorization additionally requires the repository's independent primary and verification approvals and the trusted merge controller.

## Provision and verify the trusted recovery path

The recovery path is for a direct production hotfix against the exact current `main` commit. It keeps integration promotions single-domain. A repository maintainer must first provision the independently reviewed gate, merge controller, and both Hermes judge consumers. Review and pin that revision separately from the clinical and tooling candidates. Confirm its authority on a test repository with the same branch protection and both judge roles before enabling it for Radulator.

Set `RADULATOR_RELEASE_RECOVERY_JSON` in the trusted workflows and both judge profiles. The owner supplies one JSON object with these exact keys.

| Fields | Required value |
| --- | --- |
| `repository`, `repositoryId`, `pr` | Canonical repository name, numeric repository ID, and numeric hotfix PR number |
| `base`, `candidate` | Exact protected main and candidate commits |
| `tooling`, `clinical` | Exact independently inspected component commits |
| `compositionSha256` | Digest from the trusted verifier |
| `expiresAt` | UTC timestamp in JavaScript ISO form, including milliseconds |
| `approvalCommentId` | Numeric ID of the repository owner's live approval comment |

The owner posts the marker returned by `recoveryApprovalMarker(record)` as the whole PR comment. The marker hashes all fields except `approvalCommentId`, which GitHub allocates after posting. The evaluator requires the trusted configuration and an unedited comment authenticated to the repository owner's account. Keep write access to the workflow variable under maintainer control, separate from the judge jobs. Editing or deleting the comment revokes authority. The merger checks the comment and its edit history again immediately before submitting the merge. A later authorization requires a new comment ID.

From the reviewed controller checkout, print the marker for the prepared JSON record before adding the comment ID.

```bash
node --input-type=module -e 'import { readFileSync } from "node:fs"; import { recoveryApprovalMarker } from "./scripts/release-recovery-composition.mjs"; console.log(recoveryApprovalMarker(JSON.parse(readFileSync(process.argv[1], "utf8"))));' /path/to/recovery.json
```

Add the resulting comment's numeric ID to the record and set the same record in all three consumers. Keep each component commit reachable in the repository until the recovery ends. Clear the configuration after successful production smoke or revocation.

The evaluator fetches the exact Git objects into an isolated bare repository and recomputes the proof. The two judge signatures bind the authorization digest, expiration, and five authenticated checks from a single successful E2E attempt. Full CI includes the production dependency audit and every live source audit on the main-targeted candidate.

Exercise refusal on a stale base, expired maintainer authorization, an altered workflow or composition, a failed source audit, a missing or stale signature, and a changed merge head. A test with both fresh signatures and green full CI must make precisely the approved head eligible for the existing protected merge and deployment.

An advance to `main` requires a new composition, a new approval, full CI, and both fresh signatures. Validate the served SHA and the changed calculator on radulator.com before closing the source-drift issue and the recovery record.

## Prevent the same outage

Use the existing source-audit reporting cadence to surface a new live source revision as soon as it fails. Monitor the production dependency audit and browser-runner support before those failures block open PRs. Keep test runners on a supported image, upgrade them through a tooling PR, and treat a drift alert as existing release work with an owner. Retain the composition proof for simultaneous failures that still require an atomic recovery.
