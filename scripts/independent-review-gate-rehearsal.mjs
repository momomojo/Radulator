import assert from "node:assert/strict";
import { githubRequest, paged } from "./independent-review-gate.mjs";
import {
  evaluateProductionSingleFlight, loadProductionSingleFlightEvidence, productionLaneApi,
} from "./auto-merge-production-lane.mjs";

const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, PR_NUMBER, CATCH_UP_HEAD } = process.env;
assert.equal(process.env.GITHUB_JOB, "probe");
assert.match(process.env.GITHUB_WORKFLOW_SHA, /^[a-f0-9]{40}$/);
console.log("Reusable job identity", process.env.GITHUB_JOB, process.env.GITHUB_WORKFLOW_REF, process.env.GITHUB_WORKFLOW_SHA);
const [owner, repo] = repository.split("/");
const get = path => githubRequest(token, path);
const pr = await get(`/repos/${repository}/pulls/${Number(PR_NUMBER)}`);
assert.equal(pr.number, Number(PR_NUMBER));
assert.equal(pr.base.repo.full_name, repository);
assert.equal(pr.head.sha, CATCH_UP_HEAD);
assert.equal(pr.state, "open");
console.log("Read-only handoff confirmed", pr.number, pr.head.sha);

// Check live evidence with the same reader used before a protected merge.
// No PR is evaluated for approval, no credentials are passed to a child,
// and the API surface below has no write method.
const api = productionLaneApi(owner, repo, get, (path, key) => paged(token, path, key));
const [main, develop] = await Promise.all([api.getRef("main"), api.getRef("develop")]);
const evidence = await loadProductionSingleFlightEvidence(api, {
  repositoryFullName: repository, baseRef: "develop", baseSha: develop.object.sha,
  headRef: `release/align-develop-${main.object.sha}`,
});
const lane = evaluateProductionSingleFlight(evidence);
assert.ok(lane.ok, lane.reasonCode);
console.log("Active Pages receipt", lane.mainSha, evidence.pages.deployment.id,
  "attempt", evidence.deployRun.run_attempt, evidence.pages.status.log_url);
