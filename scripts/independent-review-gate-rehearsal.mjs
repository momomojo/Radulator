import assert from "node:assert/strict";
import { githubRequest, paged, readPublications } from "./independent-review-gate.mjs";
import { probeMainDeployment, productionLaneApi } from "./auto-merge-production-lane.mjs";

const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, PR_NUMBER, PR_HEAD_SHA } = process.env;
assert.equal(process.env.GITHUB_JOB, "probe");
assert.match(process.env.GITHUB_WORKFLOW_SHA, /^[a-f0-9]{40}$/);
console.log("Reusable job identity", process.env.GITHUB_JOB, process.env.GITHUB_WORKFLOW_REF, process.env.GITHUB_WORKFLOW_SHA);
const [owner, repo] = repository.split("/");
const get = path => githubRequest(token, path);
const pr = await get(`/repos/${repository}/pulls/${Number(PR_NUMBER)}`);
assert.equal(pr.number, Number(PR_NUMBER));
assert.equal(pr.base.repo.full_name, repository);
assert.equal(pr.head.sha, PR_HEAD_SHA);
assert.equal(pr.state, "open");
assert.deepEqual(readPublications(process.env), [{ pr: pr.number, check: 1, status: 2 }]);
console.log("Synthetic receipt verified", process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT);
console.log("Read-only handoff confirmed", pr.number, pr.head.sha);

// Check live evidence with the same reader used before a protected merge.
// No PR is evaluated for approval, no credentials are passed to a child,
// and the API surface below has no write method.
const api = productionLaneApi(owner, repo, get, (path, key) => paged(token, path, key));
const receipt = await probeMainDeployment(api, repository);
assert.ok(receipt.ok, receipt.reasonCode);
console.log("Active Pages receipt", receipt.mainSha, receipt.deploymentId, "attempt", receipt.attempt, receipt.logUrl);
