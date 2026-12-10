# Fleischner source verification in CI

The source audit in [PR #351](https://github.com/momomojo/Radulator/pull/351) checked three RSNA source artifacts. Its [GitHub Actions result](https://github.com/momomojo/Radulator/actions/runs/47174300518/job/144495853516) and the two signed clinical decisions bind that observation to commit `bc56ce895e5c387dbc66926a47818afbdd40aa1a`. The receipt stores public signatures and the compressed CI result. The articles and figure are excluded.

The verifier authenticates the historical signatures and job result, checks the current commit's source inputs, guideline registry record, fixtures, validators and PDF parser dependencies, then executes all 113 cases against the current calculator. A successful verifier result records the historical source job, artifact digest, candidate commit and current vector count. A changed or unrecognized input routes to the live audit. A failed current clinical assertion raises an error.

This change provides the clinical verifier and its tests. The existing release runner continues to use the live source audit. A separate release-control change must install the routing policy on the protected base before any PR can use historical evidence for CI. Scheduled source refreshes and the protected gate's requirements belong to that activation change.

Run the verifier's tests with `node --test scripts/fleischner-source-tests/*.test.mjs`. The input-contract test runs the original Fleischner manifest checks and all 113 calculator cases in a temporary Git checkout, and checks that a changed clinical input or parser cannot reuse the observation. On a shallow checkout with an already changed clinical corpus it verifies that fresh evidence is required.

Updating the receipt requires a fresh authenticated source result and independent review. A release still needs its own CI and signed clinical decisions on the candidate commit.
