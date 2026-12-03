# Recovering from coupled CI failures

Use this procedure when a tooling PR and a clinical PR each fix a required check that the other needs, and the two fixes can pass together. Keep the two source PRs, review records, and commit IDs. Use the same GitHub release history and production smoke checks as any clinical release.

## Prove the composition

1. Record the failing jobs on the current protected base and on each component. Capture the base, tooling head, clinical head, and composed head as full commit IDs.
2. Run `node /path/to/trusted/scripts/release-recovery-composition.mjs BASE TOOLING CLINICAL CANDIDATE` from a checkout with all four objects and a Git version that supports `merge-tree --merge-base`. Load the verifier and its release-policy import from the same independently pinned controller revision. The verifier reconstructs the expected tree from the pinned base and compares its complete Git object ID to the candidate. Retain the output alongside the candidate PR's full CI run.
3. The tooling component may update the existing lockfile and move the three Chromium jobs to the proven Ubuntu 24.04 image. All other workflow bytes must match the base. Review lockfile provenance and the production dependency audit. The clinical component stays within calculator and source-evidence paths and requires independent clinical review. Any overlapping path, altered file, extra file, or base advance requires a new composition.
4. Run the existing exact-revision workflow on the candidate. The required result includes smoke, targeted tests, the full Playwright suite, all current clinical source audits, and the production dependency audit. Record the check identities and conclusions.

The composition report establishes what would ship. Release authorization additionally requires the repository's independent primary and verification approvals and the trusted merge controller.

## Provision and verify the trusted recovery path

The recovery path is for a direct production hotfix against the exact current `main` commit. It keeps integration promotions single-domain. A repository maintainer must first provision the independently reviewed gate, merge controller, and both Hermes judge consumers. Review and pin that revision separately from the clinical and tooling candidates. Exercise the refusal cases using synthetic credentials, then rehearse the real candidate read-only with its exact repository, installation, CI and judge identities.

Provide the same authorization record to the trusted evaluator and both judge profiles. The Mac mini App reads the record from its root-owned configuration. The judges pass it to their collector and attestation commands as `RADULATOR_RELEASE_RECOVERY_JSON`. The owner supplies one JSON object with these exact keys.

| Fields | Required value |
| --- | --- |
| `repository`, `repositoryId`, `pr` | Canonical repository name, numeric repository ID, and numeric hotfix PR number |
| `base`, `candidate` | Exact protected main and candidate commits |
| `tooling`, `clinical` | Exact independently inspected component commits |
| `compositionSha256` | Digest from the trusted verifier |
| `expiresAt` | UTC timestamp in JavaScript ISO form, including milliseconds |
| `approvalCommentId` | Numeric ID of the repository owner's live approval comment |

The owner posts the marker returned by `recoveryApprovalMarker(record)` as the whole PR comment. The marker hashes all fields except `approvalCommentId`, which GitHub allocates after posting. The evaluator requires the trusted configuration and an unedited comment authenticated to the repository owner's account. Only a maintainer may change the authorization configuration. Editing or deleting the comment revokes authority. The merger checks the comment and its edit history again immediately before submitting the merge. A later authorization requires a new comment ID.

From the reviewed controller checkout, print the marker for the prepared JSON record before adding the comment ID.

```bash
node --input-type=module -e 'import { readFileSync } from "node:fs"; import { recoveryApprovalMarker } from "./scripts/release-recovery-composition.mjs"; console.log(recoveryApprovalMarker(JSON.parse(readFileSync(process.argv[1], "utf8"))));' /path/to/recovery.json
```

Add the resulting comment's numeric ID to the record and set the same record in all three consumers. Keep each component commit reachable in the repository until the recovery ends. Clear the configuration after successful production smoke or revocation.

The evaluator fetches the exact Git objects into an isolated bare repository and recomputes the proof. The two judge signatures bind the authorization digest, expiration, and five authenticated checks from a single successful E2E attempt. Full CI includes the production dependency audit and every live source audit on the main-targeted candidate.

Exercise refusal on a stale base, expired maintainer authorization, an altered workflow or composition, a failed source audit, a missing or stale signature, and a changed merge head. A test with both fresh signatures and green full CI must make precisely the approved head eligible for the existing protected merge and deployment.

An advance to `main` requires a new composition, a new approval, full CI, and both fresh signatures. Validate the served SHA and the changed calculator on radulator.com before closing the source-drift issue and the recovery record.

## Mac mini release App

The private `radulator-clinical-release` App is installed on `momomojo/Radulator`. The controller pins App ID `5999291`, installation `187642669`, the bot identity, the repository ID, the E2E workflow, and the registered public keys for both clinical reviewers. The judges continue signing with their own Hermes profiles. Jev supplies advisory evidence.

1. A Mac mini administrator runs `provision-release-host.sh REVIEWED_COMMIT_SHA [ENCRYPTED_PKCS8_FILE]` from a verified copy of that exact revision. The installer fetches the public commit and checks the Node package digest and publisher. It installs a root-owned revision in `/Library/RadulatorRelease/revisions/`, validates the public judge map, and verifies account isolation. For first enrollment, the desktop launcher supplies `--receive-key ENVELOPE_PATH PUBLIC_KEY_SHA256`. The mini publishes a temporary, root-owned recipient certificate. The desktop encrypts the App PEM to that certificate over the authenticated SSH connection. The installer verifies the public-key fingerprint before installing the decrypted key, then removes the temporary certificate and wrapping key. The administrator enters the mini login password once. The App key resides at `/Library/RadulatorRelease/config/app.pem`, owned by the non-login `_radrelease` account with mode 0400.
2. Enroll the App independently of the time-limited recovery record. If a record expired while the administrator prompt was open, the desktop launcher can still verify App authentication with a read-only rehearsal. A mixed-change refusal is expected for #351 without a live record. For release, use the launcher’s explicit `--authorize-recovery` mode. The owner reviews the exact composition and current CI before posting a fresh 48-hour authorization. The launcher rechecks the owner comment, PR and expiration after key import, immediately before writing `/Library/RadulatorRelease/config/recovery.json`. A host with an installed App key skips key transfer. Both judge collectors and attestation commands use the reviewed revision and the same root-owned record. Keep their schedules, provider and signing identities.
3. Run the read-only rehearsal for the candidate as shown below. Until each role has independently reviewed and signed the current evidence, a missing-signature verdict is expected. Once both signatures exist, repeat the rehearsal, require a successful verdict, and run `publish` with the same arguments. Read back the App’s check and commit status on the exact PR head.
4. Replace only the release-authorization entry in the strict `main` rule with `Radulator Release App Authorization` scoped to App ID `5999291`. Retain the existing CI requirements and read back the complete ruleset, including its bypass list and strict setting. Use `merge` with the same arguments. The merge receipt verifies both Git parents and the tree. The resulting push to `main` starts the existing deployment and production smoke workflow. Verify the served build and the clinical cases before recording the release.

```sh
dir=/Library/RadulatorRelease/revisions/REVIEWED_COMMIT_SHA
config=/Library/RadulatorRelease/config
sudo -u _radrelease /usr/bin/env -i PATH=/usr/bin:/bin "$dir/bin/node" \
  "$dir/ops/hermes/radulator/release-app.mjs" rehearse \
  --pr PR_NUMBER --base FULL_MAIN_SHA --head FULL_PR_SHA \
  --app-key-file "$config/app.pem" --judge-public-keys-file "$config/judge-public-keys.json" \
  --recovery-file "$config/recovery.json"
```

For #351, the desktop launcher's `--finish-approved-recovery` mode keeps one authenticated Terminal session open from enrollment through merge. An expired owner record triggers a fresh review of the exact composition and CI before the owner can authorize it. The two existing Hermes jobs independently review the candidate. The App waits for their signatures, publishes the decision and waits for the maintainer to verify both published results and update the strict rule in step 4. The App has no permission to change that rule. An adverse review, changed authorization or uncertain merge result stops the session. Check GitHub before retrying a merge.

When key transfer fails, inspect `/Library/RadulatorRelease/config/enrollment-result.json`. Match its attempt ID to the launcher. The receipt records the last transfer step and time. A verified envelope proves key delivery. The separate `rehearsal-351.json` records the authenticated GitHub result, and `finish-<attempt>.jsonl` records signed publication and the merge receipt when each succeeds.

The recovery file applies only to the named mixed-change PR. Omit it for a conventional hotfix. Before leaving the App installed as the required producer for ordinary releases, verify that an unattended `develop` promotion receives its signed full-batch status and deploys. If the App has only been commissioned for attended hotfixes, restore the original Actions producer after the recovery window and read back the strict CI requirements. The pinned standby controller remains available for future coupled failures.

## Prevent the same outage

Use the existing source-audit reporting cadence to surface a new live source revision as soon as it fails. Monitor the production dependency audit and browser-runner support before those failures block open PRs. Keep test runners on a supported image, upgrade them through a tooling PR, and treat a drift alert as existing release work with an owner. Retain the composition proof for simultaneous failures that still require an atomic recovery.
