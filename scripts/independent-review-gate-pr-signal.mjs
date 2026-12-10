import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { githubRequest, paged } from "./independent-review-gate.mjs";

const SIGNAL_FILE = "pr-lifecycle-signal.yml";
const SIGNAL_PATH = `.github/workflows/${SIGNAL_FILE}`;

function id(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// A signal identifies work to revisit. Only the gate and merge controller's live
// reads can establish eligibility. Never use a PR-supplied run title or artifact.
export async function resolveSignalPull({ repository, repositoryId, runId, get, list }) {
  if (!id(repositoryId) || !id(runId)) throw new Error("Missing GitHub repository or run identity.");
  const root = `/repos/${repository}`;
  const [run, workflow] = await Promise.all([
    get(`${root}/actions/runs/${runId}`),
    get(`${root}/actions/workflows/${SIGNAL_FILE}`),
  ]);
  if (run.id !== runId || run.event !== "pull_request" || run.status !== "completed" ||
      run.repository?.id !== repositoryId || run.repository.full_name !== repository ||
      !id(workflow.id) || run.workflow_id !== workflow.id ||
      run.path !== SIGNAL_PATH || workflow.path !== SIGNAL_PATH || workflow.state !== "active") {
    throw new Error("The upstream run does not match the registered PR lifecycle workflow.");
  }

  if (!Array.isArray(run.pull_requests)) throw new Error("Missing GitHub PR association list.");
  let matches = run.pull_requests;
  if (!matches.length) {
    // GitHub can omit fork and closed PRs in a workflow run. The all-state
    // endpoint also works after branch deletion. Bind repo, branch AND head.
    const headOwner = run.head_repository?.owner?.login;
    if (!id(run.head_repository?.id) || !headOwner || !run.head_branch ||
        !/^[a-f0-9]{40}$/.test(run.head_sha || "")) {
      throw new Error("GitHub supplied neither a PR association nor an exact source head.");
    }
    const head = encodeURIComponent(`${headOwner}:${run.head_branch}`);
    const pulls = await list(`${root}/pulls?state=all&head=${head}`);
    matches = pulls.filter((pr) => pr.base?.repo?.id === repositoryId &&
      pr.head?.repo?.id === run.head_repository.id && pr.head.ref === run.head_branch &&
      pr.head.sha === run.head_sha);
  }
  if (matches.length !== 1 || !id(matches[0]?.number) || matches[0].base?.repo?.id !== repositoryId || !matches[0].base.ref) {
    throw new Error("GitHub did not identify one PR for this lifecycle signal.");
  }
  const pr = matches[0];
  if (["main", "develop"].includes(pr.base.ref)) return pr.number;
  // The signal listens across branches to catch retargets away from the release
  // train. A PR that has never changed base outside the train needs no gate.
  const timeline = await list(`${root}/issues/${pr.number}/timeline`);
  return timeline.some((event) => event.event === "base_ref_changed") ? pr.number : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_ID, SIGNAL_RUN_ID, GITHUB_OUTPUT } = process.env;
  const number = await resolveSignalPull({
    repository: GITHUB_REPOSITORY, repositoryId: Number(GITHUB_REPOSITORY_ID), runId: Number(SIGNAL_RUN_ID),
    get: (path) => githubRequest(GITHUB_TOKEN, path),
    list: (path) => paged(GITHUB_TOKEN, path),
  });
  await appendFile(GITHUB_OUTPUT, `pr_number=${number}\n`);
}
