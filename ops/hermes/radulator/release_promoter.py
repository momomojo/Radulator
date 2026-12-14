#!/usr/bin/env python3
"""Release promoter: opens scoped develop->main promotion PRs (release train).

Deterministic trigger, judgment elsewhere: this script only decides WHEN a
batch is ripe (rule below); the signed Hermes gate reviews the batch and the
trusted controller merges it. The controller then explicitly dispatches the
deployment workflow. Feature work never touches main directly (AGENTS.md
branch model).

Ripeness rule: develop ahead of main by >=1 commit. Approved work enters the
protected production gate immediately instead of waiting in a passive batch
window. Production promotions use a temporary release branch whose merge
commit has the current main and exact develop heads as parents. When develop
advances, an obsolete open promotion is superseded only after the replacement
promotion has been created and authoritatively read back. This keeps
protected-branch strict checks current without an unsafe direct back-merge
into develop or a passive stale-PR hold. A conflicting main hotfix remains
visible as a normal merge conflict for remediation.

Cron: every 10 minutes in no_agent mode; empty stdout when nothing to do.
"""

import datetime
import json
import os
import re
import subprocess
import sys
import tempfile
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROFILE_DIR = os.path.dirname(SCRIPT_DIR)
REPO = "momomojo/Radulator"
REPO_ID = 1027532341
# Keep unattended cron work outside macOS's TCC-protected Documents tree.
# The scheduler's process-attribution chain can lose Documents access even
# while an interactive shell still has it. Allow an explicit override for
# diagnostics and migrations without changing code again.
CLONE = os.environ.get(
    "RADULATOR_RELEASE_PROMOTER_CLONE",
    os.path.join(PROFILE_DIR, "workspace", "release-promoter-repo"),
)
BATCH_MIN = 1
MAX_AGE_DAYS = 0
PROMO_LABEL = "promotion"
GATE_LABEL = "ready-for-gate"
RELEASE_BRANCH_PREFIX = "release/promote"
SHA_PATTERN = re.compile(r"^[0-9a-f]{40}$")
ROLLBACK_RECEIPT_PATH = os.environ.get(
    "RADULATOR_RELEASE_PROMOTER_ROLLBACK_RECEIPT",
    os.path.join(PROFILE_DIR, "release-promoter-rollback.json"),
)
READINESS_INTENT_PATH = os.environ.get(
    "RADULATOR_RELEASE_PROMOTER_READINESS_INTENT",
    os.path.join(PROFILE_DIR, "release-promoter-readiness.json"),
)
E2E_WORKFLOW_ID = 227376261
E2E_WORKFLOW_PATH = ".github/workflows/e2e-tests.yml"
CI_APP_ID = 15368
SMOKE_JOB = "Smoke Tests"
HOLD_LABELS = frozenset({
    "hold", "do-not-merge", "gate-hold", "needs-fix", "changes-requested",
    "security-hold", "cancelled", "canceled", "blocked", "rejected", "withdrawn",
})


def log(msg):
    print(f"[release-promoter] {msg}")


def run(args, cwd=CLONE, check=True, timeout=300):
    try:
        res = subprocess.run(args, cwd=cwd, capture_output=True, text=True,
                             timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        cmd = " ".join(args[:4])
        raise RuntimeError(f"{cmd} timed out after {timeout}s") from exc
    if check and res.returncode != 0:
        raise RuntimeError(f"{' '.join(args[:4])} failed: {res.stderr.strip()[:300]}")
    return res


def fetch_refs():
    """Fetch main/develop with one retry so transient GitHub stalls do not dump tracebacks."""
    last_error = None
    for attempt in range(1, 3):
        try:
            return run(["git", "fetch", "-q", "origin", "main", "develop"], timeout=180)
        except RuntimeError as exc:
            last_error = exc
            if attempt == 1:
                log(f"fetch failed once ({exc}); retrying")
                continue
    raise RuntimeError(f"fetch failed after retry: {last_error}")


def rev_parse(ref):
    return run(["git", "rev-parse", ref]).stdout.strip()


def promotion_branch(main_sha, develop_sha):
    return f"{RELEASE_BRANCH_PREFIX}-{main_sha[:12]}-{develop_sha[:12]}"


def promotion_tree(main_sha, develop_sha):
    """Compute exactly what would ship, without checking out or executing either branch."""
    main_tree = rev_parse(f"{main_sha}^{{tree}}")
    develop_tree = rev_parse(f"{develop_sha}^{{tree}}")
    if develop_tree == main_tree:
        return None
    # Immediately after an alignment, main and the parent of a reviewed
    # change have identical content but different ancestry. The reviewed
    # tree applies exactly, even when it edits the same line as a hotfix.
    if rev_parse(f"{develop_sha}^1^{{tree}}") == main_tree:
        return develop_tree
    tree = run(["git", "merge-tree", "--write-tree", main_sha, develop_sha]).stdout.strip()
    if not SHA_PATTERN.fullmatch(tree) or tree == main_tree:
        raise RuntimeError("No nonempty promotion. See docs/operations/release-lane-empty-promotion.md")
    return tree


def open_promotions():
    existing = run(["gh", "pr", "list", "--repo", REPO, "--base", "main",
                    "--state", "open", "--label", PROMO_LABEL,
                    "--json", "number,url,headRefName,headRefOid"]).stdout
    return json.loads(existing)


def open_promotion_for_branch(branch, attempts=4, delay_seconds=1):
    """Read back an exact-head PR, tolerating brief GitHub index lag."""
    for attempt in range(attempts):
        existing = run(["gh", "pr", "list", "--repo", REPO, "--base", "main",
                        "--head", branch, "--state", "open",
                        "--json", "number,url,headRefName"]).stdout
        matches = json.loads(existing)
        if len(matches) > 1:
            raise RuntimeError(f"multiple open promotion PRs found for {branch}")
        if matches:
            return matches[0]
        if attempt + 1 < attempts:
            time.sleep(delay_seconds)
    return None


def _json_command(args):
    result = run(args)
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"malformed JSON readback from {' '.join(args[:4])}") from exc


def delete_closed_promotion_branch(promotion, desired_branch):
    """Delete one exact closed promotion ref with an atomic expected-SHA lease."""
    number = promotion.get("number")
    branch = promotion.get("headRefName")
    expected_sha = promotion.get("headRefOid")
    if (
        not isinstance(number, int)
        or number <= 0
        or not isinstance(branch, str)
        or not branch.startswith(f"{RELEASE_BRANCH_PREFIX}-")
        or branch == desired_branch
        or not isinstance(expected_sha, str)
        or not SHA_PATTERN.fullmatch(expected_sha)
    ):
        raise RuntimeError("superseded promotion identity is incomplete or unsafe")

    closed = _json_command([
        "gh", "pr", "view", str(number), "--repo", REPO,
        "--json", "number,state,mergedAt,headRefName,headRefOid,baseRefName",
    ])
    if (
        closed.get("number") != number
        or closed.get("state") != "CLOSED"
        or closed.get("mergedAt") is not None
        or closed.get("baseRefName") != "main"
        or closed.get("headRefName") != branch
        or closed.get("headRefOid") != expected_sha
    ):
        log(f"preserving {branch}: authoritative PR readback is not the exact closed promotion")
        return False

    repository = _json_command(["gh", "api", f"repos/{REPO}"])
    branch_state = _json_command(["gh", "api", f"repos/{REPO}/branches/{branch}"])
    if repository.get("default_branch") == branch or branch_state.get("protected") is not False:
        log(f"preserving {branch}: branch is default or protected")
        return False
    if branch_state.get("name") != branch or branch_state.get("commit", {}).get("sha") != expected_sha:
        log(f"preserving {branch}: ref advanced after the promotion closed")
        return False

    open_for_branch = _json_command([
        "gh", "pr", "list", "--repo", REPO, "--head", branch,
        "--state", "open", "--json", "number,headRefOid",
    ])
    if not isinstance(open_for_branch, list):
        raise RuntimeError(f"open PR readback for {branch} is malformed")
    if open_for_branch:
        log(f"preserving {branch}: an open PR still uses the ref")
        return False

    lease = f"--force-with-lease=refs/heads/{branch}:{expected_sha}"
    deletion = run(["git", "push", lease, "origin", "--delete", branch], check=False)
    if deletion.returncode != 0:
        raise RuntimeError(
            f"exact-SHA deletion failed for {branch}: "
            f"{(deletion.stderr or deletion.stdout).strip()[:300]}"
        )
    remaining = run([
        "git", "ls-remote", "--heads", "origin", f"refs/heads/{branch}",
    ]).stdout.strip()
    if remaining:
        raise RuntimeError(f"deleted promotion ref still exists after readback: {branch}")
    log(f"deleted superseded closed promotion ref {branch} at {expected_sha}")
    return True


def close_superseded_promotions(promotions, desired_branch, replacement):
    """Close obsolete promotions, then delete only their exact closed refs."""
    replacement_url = replacement.get("url")
    if replacement.get("headRefName") != desired_branch or not replacement_url:
        raise RuntimeError("replacement promotion readback does not match desired branch")
    for promotion in promotions:
        if promotion.get("headRefName") == desired_branch:
            continue
        number = promotion.get("number")
        if not isinstance(number, int) or number <= 0:
            raise RuntimeError("open promotion readback has an invalid PR number")
        message = (
            f"Superseded by {replacement_url} because develop advanced. "
            "The replacement binds the current exact main/develop heads and "
            "continues through the protected production gate automatically."
        )
        result = run(["gh", "pr", "close", str(number), "--repo", REPO,
                      "--comment", message], check=False)
        if result.returncode != 0:
            raise RuntimeError(
                f"failed to close superseded promotion #{number}: "
                f"{result.stderr.strip()[:300]}"
            )
        delete_closed_promotion_branch(promotion, desired_branch)


def exact_promotion_attempt_exists(branch):
    """Do not reopen a closed/rejected promotion for the same exact pair."""
    attempts = run(["gh", "pr", "list", "--repo", REPO, "--base", "main",
                    "--head", branch, "--state", "all",
                    "--json", "number,state"]).stdout
    return bool(json.loads(attempts))


def latest_promotion_run(rows, number, branch, head, main_sha):
    def exact(row):
        return (
            all(row.get(key) == value for key, value in {
                "workflow_id": E2E_WORKFLOW_ID, "path": E2E_WORKFLOW_PATH,
                "name": "E2E Tests", "event": "pull_request", "head_sha": head,
                "head_branch": branch,
            }.items())
            and (row.get("repository") or {}).get("id") == REPO_ID
            and (row.get("head_repository") or {}).get("id") == REPO_ID
            and any(
                pr.get("number") == number and pr.get("head", {}).get("sha") == head
                and pr.get("head", {}).get("ref") == branch
                and (pr.get("head", {}).get("repo") or {}).get("id") == REPO_ID
                and pr.get("base", {}).get("ref") == "main"
                and pr.get("base", {}).get("sha") == main_sha
                and (pr.get("base", {}).get("repo") or {}).get("id") == REPO_ID
                for pr in row.get("pull_requests", [])
            )
        )
    exact_rows = [row for row in rows if exact(row)]
    if any(
        type(row.get(key)) is not int or row[key] <= 0
        for row in exact_rows
        for key in ("id", "run_attempt", "check_suite_id")
    ):
        return None
    return max(exact_rows, key=lambda row: (row["id"], row["run_attempt"]), default=None)


def complete_rows(path, key):
    response = _json_command(["gh", "api", path])
    rows = response.get(key)
    if not isinstance(rows, list) or response.get("total_count") != len(rows):
        raise RuntimeError(f"incomplete GitHub {key} readback for promotion")
    return rows


def _labels(pr):
    return {
        str(label.get("name", "")).lower()
        for label in pr.get("labels", [])
        if isinstance(label, dict)
    }


def _promotion_pr_matches(pr, number, branch, main_sha, head):
    tip, base = pr.get("head", {}), pr.get("base", {})
    return all((
        pr.get("number") == number, pr.get("state") == "open", pr.get("draft") is False,
        PROMO_LABEL in _labels(pr), tip.get("sha") == head, tip.get("ref") == branch,
        (tip.get("repo") or {}).get("full_name") == REPO, base.get("ref") == "main",
        base.get("sha") == main_sha, (base.get("repo") or {}).get("full_name") == REPO,
        (tip.get("repo") or {}).get("id") == REPO_ID,
        (base.get("repo") or {}).get("id") == REPO_ID,
        not _labels(pr).intersection(HOLD_LABELS),
    ))


def _withdrawals(root, number):
    """Return exact withdrawal IDs. A hold or an ambiguous event stops the release."""
    events = _json_command(["gh", "api", f"{root}/issues/{number}/timeline?per_page=100"])
    if not isinstance(events, list) or len(events) >= 100:
        raise RuntimeError("incomplete promotion timeline, inspect before requesting review")
    ids = []
    for event in events:
        label = str((event.get("label") or {}).get("name", "")).lower()
        if event.get("event") == "labeled" and label in HOLD_LABELS:
            return None
        if event.get("event") == "unlabeled" and label == GATE_LABEL:
            if type(event.get("id")) is not int or event["id"] <= 0:
                return None
            ids.append(event["id"])
    return ids


def _rollback_receipt(number, head, ids):
    return {"repo": REPO, "number": number, "head": head, "label": GATE_LABEL, "event_ids": ids}


def _readiness_intent(number, head, ids, attempt):
    return {
        "repo": REPO, "number": number, "head": head,
        "label": GATE_LABEL, "withdrawal_ids": ids,
        "attempt": list(attempt),
    }


def _read_intent():
    try:
        with open(READINESS_INTENT_PATH, encoding="utf-8") as handle:
            value = json.load(handle)
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def _save_receipt(path, record):
    directory = os.path.dirname(path) or "."
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, delete=False) as handle:
        try:
            json.dump(record, handle, sort_keys=True)
            handle.flush()
            os.fsync(handle.fileno())
            os.replace(handle.name, path)
        finally:
            if os.path.exists(handle.name):
                os.unlink(handle.name)


def _clear_intent():
    try:
        os.unlink(READINESS_INTENT_PATH)
    except FileNotFoundError:
        pass


def _prior_release_stop(root, number, head):
    ids = _withdrawals(root, number)
    if ids == []:
        return False
    if not ids or len(ids) != 1:
        return True
    try:
        with open(ROLLBACK_RECEIPT_PATH, encoding="utf-8") as handle:
            return json.load(handle) != _rollback_receipt(number, head, ids)
    except (OSError, ValueError):
        return True


def _withdraw_readiness(root, number, head, published):
    # An absent label must not count as our removal. A direct DELETE returns
    # an error in that case. Always attempt removal even if the timeline fails.
    try:
        before = _withdrawals(root, number)
    finally:
        run(["gh", "api", "--method", "DELETE", f"{root}/issues/{number}/labels/{GATE_LABEL}"])
        pr = _json_command(["gh", "api", f"{root}/pulls/{number}"])
        if pr.get("number") != number or pr.get("head", {}).get("sha") != head or GATE_LABEL in _labels(pr):
            raise RuntimeError(f"promotion #{number} ready-for-gate removal could not be verified")
    # Only one transition from zero to one confirmed removal is retryable.
    # Actor names alone cannot distinguish the operator from the scheduler.
    if not published or before != []:
        return
    after = _withdrawals(root, number)
    if not after or len(after) != 1:
        raise RuntimeError(f"promotion #{number} rollback event could not be proven")
    _save_receipt(ROLLBACK_RECEIPT_PATH, _rollback_receipt(number, head, after))


def _smoke_evidence(root, number, branch, main_sha, head):
    runs_path = (
        f"{root}/actions/workflows/{E2E_WORKFLOW_ID}/runs"
        f"?event=pull_request&head_sha={head}&per_page=100"
    )
    latest = latest_promotion_run(complete_rows(runs_path, "workflow_runs"), number, branch, head, main_sha)
    if not latest or (latest.get("status"), latest.get("conclusion")) not in {
        ("in_progress", None), ("completed", "success"),
    }:
        return None
    jobs = complete_rows(
        f"{root}/actions/runs/{latest['id']}/attempts/{latest['run_attempt']}/jobs?per_page=100",
        "jobs",
    )
    checks = complete_rows(f"{root}/check-suites/{latest['check_suite_id']}/check-runs?per_page=100", "check_runs")
    found_jobs = [job for job in jobs if job.get("name") == SMOKE_JOB]
    found_checks = [check for check in checks if check.get("name") == SMOKE_JOB]
    if len(found_jobs) != 1 or len(found_checks) != 1:
        return None
    job, check = found_jobs[0], found_checks[0]
    check_id = check.get("id")
    if type(check_id) is not int or check_id <= 0 or type(job.get("id")) is not int or job["id"] != check_id:
        return None
    if not (
        job.get("run_id") == latest["id"] and job.get("run_attempt") == latest["run_attempt"]
        and job.get("workflow_name") == "E2E Tests"
        and job.get("check_run_url") == f"https://api.github.com/repos/{REPO}/check-runs/{check_id}"
        and check.get("app", {}).get("id") == CI_APP_ID
        and check.get("app", {}).get("slug") == "github-actions"
        and check.get("check_suite", {}).get("id") == latest["check_suite_id"]
        and all(item.get("head_sha") == head and item.get("status") == "completed"
                and item.get("conclusion") == "success" for item in (job, check))
    ):
        return None
    return (
        latest["id"], latest["run_attempt"], latest["check_suite_id"],
        latest["head_sha"], latest["workflow_id"], check_id,
    )


def ensure_promotion_ready(number, branch, main_sha, develop_sha, tree):
    root = f"repos/{REPO}"
    pr_path = f"{root}/pulls/{number}"
    received = _json_command(["gh", "api", pr_path])
    head = received.get("head", {}).get("sha", "")
    if (
        not isinstance(head, str)
        or not SHA_PATTERN.fullmatch(head)
        or not _promotion_pr_matches(received, number, branch, main_sha, head)
    ):
        return False
    recovering = GATE_LABEL in _labels(received)
    if recovering:
        intent = _read_intent()
        if not isinstance(intent, dict) or not isinstance(intent.get("attempt"), list):
            return False
        before_attempt = tuple(intent["attempt"])
        if len(before_attempt) != 6 or before_attempt[3:5] != (head, E2E_WORKFLOW_ID):
            return False
        if intent != _readiness_intent(number, head, _withdrawals(root, number), before_attempt):
            return False
    if _prior_release_stop(root, number, head):
        return False

    candidate = _json_command(["gh", "api", f"{root}/git/commits/{head}"])
    if not all((candidate.get("sha") == head, candidate.get("tree", {}).get("sha") == tree,
                [parent.get("sha") for parent in candidate.get("parents", [])] == [main_sha, develop_sha],
                isinstance(tree, str) and SHA_PATTERN.fullmatch(tree))):
        return False

    def readiness(expected_label):
        attempt = _smoke_evidence(root, number, branch, main_sha, head)
        if not attempt:
            return None
        for name, sha in (("main", main_sha), ("develop", develop_sha)):
            ref = _json_command(["gh", "api", f"{root}/git/ref/heads/{name}"])
            target = ref.get("object", {})
            if ref.get("ref") != f"refs/heads/{name}" or target.get("type") != "commit" or target.get("sha") != sha:
                return None
        pr = _json_command(["gh", "api", pr_path])
        if (GATE_LABEL in _labels(pr)) != expected_label:
            return None
        if not _promotion_pr_matches(pr, number, branch, main_sha, head) or _prior_release_stop(root, number, head):
            return None
        return attempt

    if not recovering:
        before_attempt = readiness(False)
        if not before_attempt:
            return False
        baseline = _withdrawals(root, number)
        if baseline is None:
            return False
        # The immutable head binds both parent refs and the exact tree above.
        # A restart must confirm this same smoke attempt before retiring the record.
        _save_receipt(READINESS_INTENT_PATH, _readiness_intent(number, head, baseline, before_attempt))

    published, verified = recovering, False
    try:
        if not recovering:
            run(["gh", "pr", "edit", str(number), "--repo", REPO, "--add-label", GATE_LABEL])
            published = True
        verified = readiness(True) == before_attempt
        if verified:
            _clear_intent()
        return verified
    finally:
        if not verified:
            _withdraw_readiness(root, number, head, published)


def ensure_promotion_branch(main_sha, develop_sha, tree):
    """Publish the exact verified tree, or use the same two-parent commit after interruption."""
    branch = promotion_branch(main_sha, develop_sha)
    ref = f"refs/heads/{branch}"
    remote = run(["git", "ls-remote", "--heads", "origin", ref]).stdout.strip()
    if remote:
        run(["git", "fetch", "-q", "origin", branch])
        tip = rev_parse(f"refs/remotes/origin/{branch}")
    else:
        tip = run(["git", "-c", "user.name=Radulator Release Promoter",
                   "-c", "user.email=actions@users.noreply.github.com", "commit-tree", tree,
                   "-p", main_sha, "-p", develop_sha, "-m", f"release: promote {develop_sha}"]).stdout.strip()
    if not SHA_PATTERN.fullmatch(tip):
        raise RuntimeError("Invalid promotion commit")
    identity = run(["git", "show", "-s", "--format=%T %P", tip]).stdout.split()
    if identity != [tree, main_sha, develop_sha]:
        raise RuntimeError(f"{branch} does not bind the exact promotion tree and parents")
    if not remote:
        run(["git", "push", "-q", "origin", f"{tip}:{ref}"])
    return branch


def main():
    fetch_refs()

    main_sha = rev_parse("origin/main")
    develop_sha = rev_parse("origin/develop")

    ahead_raw = run(["git", "rev-list", "--format=%ct %h %s", "--no-merges",
                     f"{main_sha}..{develop_sha}"]).stdout
    commits = [l for l in ahead_raw.splitlines() if not l.startswith("commit ")]
    if not commits:
        return
    tree = promotion_tree(main_sha, develop_sha)
    if tree is None:
        return

    oldest_ts = min(int(l.split()[0]) for l in commits)
    age_days = (datetime.datetime.now(datetime.timezone.utc).timestamp()
                - oldest_ts) / 86400
    if len(commits) < BATCH_MIN and age_days < MAX_AGE_DAYS:
        return

    release_branch = promotion_branch(main_sha, develop_sha)
    promotions = open_promotions()
    current = next(
        (promotion for promotion in promotions
         if promotion.get("headRefName") == release_branch),
        None,
    )
    if current:
        if ensure_promotion_ready(
            current["number"], release_branch, main_sha, develop_sha, tree
        ):
            log(f"promotion #{current['number']} is ready for signed review")
        close_superseded_promotions(promotions, release_branch, current)
        return

    if exact_promotion_attempt_exists(release_branch):
        return

    bound_branch = ensure_promotion_branch(main_sha, develop_sha, tree)
    if bound_branch != release_branch:
        raise RuntimeError("promotion branch does not match desired exact heads")

    listing = "\n".join("- " + " ".join(l.split()[1:])[:110] for l in commits[:30])
    body = (
        f"Automated release-train promotion: {len(commits)} change(s), "
        f"oldest {age_days:.1f} days.\n\n## Batch\n{listing}\n\n"
        "Full Test Suite runs automatically (PR targets main). Gate: review "
        "this as a RELEASE — batch-level regression classes, coherence, and "
        "anything in the batch that individually passed develop CI but "
        "interacts badly together.\n\n"
        "🤖 release_promoter.py (WF-9)"
    )
    res = run(["gh", "pr", "create", "--repo", REPO, "--base", "main",
               "--head", release_branch,
               "--title", f"release: promote develop to main ({len(commits)} changes)",
               "--body", body, "--label", PROMO_LABEL],
               check=False)
    replacement = open_promotion_for_branch(release_branch)
    if replacement is None and res.returncode != 0:
        log(f"ERROR opening promotion PR: {res.stderr.strip()[:300]}")
        sys.exit(1)
    if replacement is None:
        raise RuntimeError("promotion PR creation succeeded but open PR readback failed")

    close_superseded_promotions(promotions, release_branch, replacement)
    log(f"promotion PR opened: {replacement['url']} "
        f"({len(commits)} changes)")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001 - cron should see concise failure, not a traceback wall
        log(f"ERROR {type(exc).__name__}: {exc}")
        sys.exit(1)
