import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import release_promoter as promoter


def completed(args, returncode=0, stdout="", stderr=""):
    return subprocess.CompletedProcess(args, returncode, stdout, stderr)


class ReleasePromoterReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.receipt_tmp = tempfile.TemporaryDirectory()
        self.receipt_path = str(Path(self.receipt_tmp.name, "rollback.json"))
        self.receipt_patch = mock.patch.object(
            promoter, "ROLLBACK_RECEIPT_PATH", self.receipt_path
        )
        self.receipt_patch.start()
        self.intent_path = str(Path(self.receipt_tmp.name, "intent.json"))
        self.intent_patch = mock.patch.object(
            promoter, "READINESS_INTENT_PATH", self.intent_path
        )
        self.intent_patch.start()
        self.addCleanup(self.receipt_patch.stop)
        self.addCleanup(self.intent_patch.stop)
        self.addCleanup(self.receipt_tmp.cleanup)
        self.main_sha = "a" * 40
        self.develop_sha = "b" * 40
        self.desired_branch = (
            "release/promote-" + self.main_sha[:12] + "-" + self.develop_sha[:12]
        )
        self.stale = {
            "number": 146,
            "url": "https://github.com/momomojo/Radulator/pull/146",
            "headRefName": "release/promote-aaaaaaaaaaaa-cccccccccccc",
            "headRefOid": "c" * 40,
        }
        self.replacement = {
            "number": 150,
            "url": "https://github.com/momomojo/Radulator/pull/150",
            "headRefName": self.desired_branch,
        }

    def common_patches(self, open_prs):
        return mock.patch.multiple(
            promoter,
            fetch_refs=mock.DEFAULT,
            promotion_tree=mock.DEFAULT,
            rev_parse=mock.DEFAULT,
            open_promotions=mock.DEFAULT,
            ensure_promotion_branch=mock.DEFAULT,
            exact_promotion_attempt_exists=mock.DEFAULT,
            open_promotion_for_branch=mock.DEFAULT,
            ensure_promotion_ready=mock.DEFAULT,
        )

    def configure(self, patched, open_prs):
        patched["fetch_refs"].return_value = None
        patched["promotion_tree"].return_value = "e" * 40
        patched["rev_parse"].side_effect = [self.main_sha, self.develop_sha]
        patched["open_promotions"].return_value = open_prs
        patched["ensure_promotion_branch"].return_value = self.desired_branch
        patched["exact_promotion_attempt_exists"].return_value = False
        patched["open_promotion_for_branch"].return_value = self.replacement
        patched["ensure_promotion_ready"].return_value = False

    def test_history_only_alignment_opens_no_promotion(self):
        with self.common_patches([]) as patched, mock.patch.object(promoter, "run",
                return_value=completed(["git"], stdout=f"{int(time.time())} abc123 alignment\n")):
            self.configure(patched, [])
            patched["promotion_tree"].return_value = None
            promoter.main()
        patched["promotion_tree"].assert_called_once_with(self.main_sha, self.develop_sha)
        patched["open_promotions"].assert_not_called()
        patched["ensure_promotion_branch"].assert_not_called()

    def test_strict_base_rejects_drift_and_next_change_promotes_after_alignment(self):
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args):
                return subprocess.check_output(["git", *args], cwd=tmp, text=True).strip()
            git("init", "-q")
            git("config", "user.name", "Release fixture")
            git("config", "user.email", "release@example.invalid")
            git("config", "commit.gpgsign", "false")
            git("commit", "--allow-empty", "-qm", "base")
            base = git("rev-parse", "HEAD")
            Path(tmp, "calculator").write_text("deployed result\n")
            git("add", "calculator")
            git("commit", "-qm", "already deployed fix")
            main = git("rev-parse", "HEAD")
            topic = git("commit-tree", main + "^{tree}", "-p", base, "-m", "alignment topic")
            # Only the reviewed base can fast-forward to the single-child
            # topic. Strict up-to-date checks reject even an intervening
            # production commit whose entire tree already matches the topic.
            self.assertEqual(git("merge-base", main, topic), base)
            self.assertEqual(git("rev-list", base + ".." + topic), topic)
            git("switch", "--detach", "-q", base)
            git("merge", "--no-ff", "-qm", "approved alignment", topic)
            aligned = git("rev-parse", "HEAD")
            self.assertEqual(git("show", "-s", "--format=%P", aligned).split(), [base, topic])
            self.assertEqual(git("rev-parse", aligned + "^{tree}"), git("rev-parse", main + "^{tree}"))
            self.assertEqual(git("merge-base", main, aligned), base)
            git("init", "-q", "--bare", "remote.git")
            git("remote", "add", "origin", str(Path(tmp, "remote.git")))

            def run_in_fixture(args, **kwargs):
                return subprocess.run(args, cwd=tmp, capture_output=True, text=True, check=True, **kwargs)
            with mock.patch.object(promoter, "run", side_effect=run_in_fixture):
                self.assertIsNone(promoter.promotion_tree(main, aligned))
                Path(tmp, "calculator").write_text("next reviewed change\n")
                git("add", "calculator")
                git("commit", "-qm", "next reviewed change to the same line")
                feature = git("rev-parse", "HEAD")
                tree = promoter.promotion_tree(main, feature)
                self.assertEqual(tree, git("rev-parse", feature + "^{tree}"))
                branch = promoter.ensure_promotion_branch(main, feature, tree)
                tip = git("rev-parse", "origin/" + branch)
                self.assertEqual(git("show", "-s", "--format=%P", tip).split(), [main, feature])
                self.assertEqual(git("diff", "--name-only", main, tip), "calculator")
                self.assertEqual(git("merge-base", tip, feature), feature)
                self.assertEqual(git("rev-parse", "HEAD"), feature)
                self.assertEqual(promoter.ensure_promotion_branch(main, feature, tree), branch)
                self.assertEqual(git("rev-parse", "origin/" + branch), tip)
                with self.assertRaisesRegex(RuntimeError, "exact promotion tree"):
                    promoter.ensure_promotion_branch(main, feature, git("rev-parse", main + "^{tree}"))
                # A later hotfix already includes the change, plus additional production content.
                git("switch", "--detach", "-q", tip)
                Path(tmp, "hotfix").write_text("production only\n")
                git("add", "hotfix")
                git("commit", "-qm", "another fix")
                with self.assertRaisesRegex(RuntimeError, "No nonempty promotion"):
                    promoter.promotion_tree(git("rev-parse", "HEAD"), feature)

    def cleanup_runner(
        self,
        *,
        closed=None,
        repository=None,
        branch_state=None,
        open_prs=None,
        push_returncode=0,
        post_delete_ref="",
    ):
        calls = []
        stale_branch = self.stale["headRefName"]
        stale_sha = self.stale["headRefOid"]
        closed = closed or {
            **self.stale,
            "state": "CLOSED",
            "mergedAt": None,
            "baseRefName": "main",
        }
        repository = repository or {"default_branch": "main"}
        branch_state = branch_state or {
            "name": stale_branch,
            "protected": False,
            "commit": {"sha": stale_sha},
        }
        open_prs = [] if open_prs is None else open_prs

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["gh", "pr", "close"]:
                return completed(args)
            if args[:3] == ["gh", "pr", "view"]:
                return completed(args, stdout=json.dumps(closed) + "\n")
            if args == ["gh", "api", "repos/momomojo/Radulator"]:
                return completed(args, stdout=json.dumps(repository) + "\n")
            if args == [
                "gh", "api", f"repos/momomojo/Radulator/branches/{stale_branch}"
            ]:
                return completed(args, stdout=json.dumps(branch_state) + "\n")
            if args[:3] == ["gh", "pr", "list"]:
                return completed(args, stdout=json.dumps(open_prs) + "\n")
            if args[:2] == ["git", "push"]:
                return completed(
                    args,
                    returncode=push_returncode,
                    stderr="lease rejected" if push_returncode else "",
                )
            if args[:3] == ["git", "ls-remote", "--heads"]:
                return completed(args, stdout=post_delete_ref)
            raise AssertionError(f"unexpected command: {args}")

        return calls, fake_run

    def test_stale_open_promotion_is_replaced_then_closed(self):
        calls = []

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["git", "rev-list", "--format=%ct %h %s"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "create"]:
                return completed(args, stdout=self.replacement["url"] + "\n")
            if args[:3] == ["gh", "pr", "close"]:
                return completed(args)
            raise AssertionError(f"unexpected command: {args}")

        with self.common_patches([self.stale]) as patched, mock.patch.object(
            promoter, "run", side_effect=fake_run
        ), mock.patch.object(
            promoter, "delete_closed_promotion_branch"
        ) as delete_mock:
            self.configure(patched, [self.stale])
            promoter.main()

        patched["ensure_promotion_branch"].assert_called_once_with(
            self.main_sha, self.develop_sha, "e" * 40
        )
        create_index = next(i for i, c in enumerate(calls) if c[:3] == ["gh", "pr", "create"])
        close_index = next(i for i, c in enumerate(calls) if c[:3] == ["gh", "pr", "close"])
        self.assertLess(create_index, close_index)
        create_call = calls[create_index]
        self.assertEqual(create_call[create_call.index("--label") + 1], "promotion")
        close_call = calls[close_index]
        self.assertIn("146", close_call)
        self.assertTrue(any(self.replacement["url"] in arg for arg in close_call))
        patched["open_promotion_for_branch"].assert_called_once_with(self.desired_branch)
        delete_mock.assert_called_once_with(self.stale, self.desired_branch)

    def test_existing_exact_promotion_is_kept_and_stale_peer_is_closed(self):
        calls = []

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["git", "rev-list", "--format=%ct %h %s"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "close"]:
                return completed(args)
            raise AssertionError(f"unexpected command: {args}")

        with self.common_patches([self.replacement, self.stale]) as patched, mock.patch.object(
            promoter, "run", side_effect=fake_run
        ), mock.patch.object(
            promoter, "delete_closed_promotion_branch"
        ) as delete_mock:
            self.configure(patched, [self.replacement, self.stale])
            promoter.main()

        patched["ensure_promotion_branch"].assert_not_called()
        patched["open_promotion_for_branch"].assert_not_called()
        patched["ensure_promotion_ready"].assert_called_once_with(
            self.replacement["number"], self.desired_branch, self.main_sha, self.develop_sha, "e" * 40
        )
        self.assertFalse(any(c[:3] == ["gh", "pr", "create"] for c in calls))
        close_calls = [c for c in calls if c[:3] == ["gh", "pr", "close"]]
        self.assertEqual(len(close_calls), 1)
        self.assertIn("146", close_calls[0])
        delete_mock.assert_called_once_with(self.stale, self.desired_branch)

    def test_creation_without_authoritative_readback_never_closes_stale_pr(self):
        calls = []

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["git", "rev-list", "--format=%ct %h %s"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "create"]:
                return completed(args, stdout="https://github.com/momomojo/Radulator/pull/150\n")
            raise AssertionError(f"unexpected command: {args}")

        with self.common_patches([self.stale]) as patched, mock.patch.object(
            promoter, "run", side_effect=fake_run
        ):
            self.configure(patched, [self.stale])
            patched["open_promotion_for_branch"].return_value = None
            with self.assertRaises(RuntimeError):
                promoter.main()

        self.assertFalse(any(c[:3] == ["gh", "pr", "close"] for c in calls))

    def test_exact_head_readback_retries_github_indexing_delay(self):
        responses = [
            completed(["gh"], stdout="[]\n"),
            completed(["gh"], stdout=__import__("json").dumps([self.replacement]) + "\n"),
        ]
        with mock.patch.object(promoter, "run", side_effect=responses) as run_mock, \
             mock.patch.object(promoter.time, "sleep") as sleep_mock:
            result = promoter.open_promotion_for_branch(self.desired_branch)

        self.assertEqual(result, self.replacement)
        self.assertEqual(run_mock.call_count, 2)
        sleep_mock.assert_called_once()

    def readiness_fixture(self, labels=None):
        head = "c" * 40
        repo = {"full_name": promoter.REPO, "id": promoter.REPO_ID}
        pr = {
            "number": self.replacement["number"], "state": "open", "draft": False,
            "labels": [{"name": name} for name in (labels or ["promotion"])],
            "head": {"sha": head, "ref": self.desired_branch, "repo": repo},
            "base": {"sha": self.main_sha, "ref": "main", "repo": repo},
        }
        candidate = {
            "sha": head, "tree": {"sha": "e" * 40},
            "parents": [{"sha": self.main_sha}, {"sha": self.develop_sha}],
        }
        run = {
            "id": 10, "workflow_id": promoter.E2E_WORKFLOW_ID,
            "path": promoter.E2E_WORKFLOW_PATH, "name": "E2E Tests",
            "event": "pull_request", "head_sha": head,
            "head_branch": self.desired_branch, "run_attempt": 2,
            "check_suite_id": 20, "status": "completed", "conclusion": "success",
            "repository": repo, "head_repository": repo,
            "pull_requests": [{
                "number": self.replacement["number"],
                "head": {"sha": head, "ref": self.desired_branch, "repo": repo},
                "base": {"sha": self.main_sha, "ref": "main", "repo": repo},
            }],
        }
        jobs = [{
            "id": 101, "name": promoter.SMOKE_JOB, "run_id": 10, "run_attempt": 2,
            "head_sha": head, "workflow_name": "E2E Tests", "status": "completed",
            "conclusion": "success",
            "check_run_url": f"https://api.github.com/repos/{promoter.REPO}/check-runs/101",
        }]
        checks = [{
            **job, "id": 101, "app": {"id": promoter.CI_APP_ID, "slug": "github-actions"},
            "check_suite": {"id": 20}
        } for job in jobs]
        refs = {
            "main": {"ref": "refs/heads/main", "object": {"type": "commit", "sha": self.main_sha}},
            "develop": {"ref": "refs/heads/develop", "object": {"type": "commit", "sha": self.develop_sha}},
        }
        return head, pr, candidate, run, jobs, checks, refs

    def exercise_readiness(self, *, drift):
        head, pr, candidate, workflow, jobs, checks, refs = self.readiness_fixture()
        ready = {**pr, "labels": [{"name": "promotion"}, {"name": "ready-for-gate"}]}
        newer = {**workflow, "run_attempt": 3} if drift else workflow
        runs = iter([[workflow], [newer]])
        calls = []
        timeline_reads = 0
        rollback_event = {
            "id": 9001, "event": "unlabeled",
            "label": {"name": promoter.GATE_LABEL},
        }

        def api(args):
            nonlocal timeline_reads
            path = args[-1]
            if path == f"repos/{promoter.REPO}/pulls/{self.replacement['number']}":
                return ready if calls and calls[-1][-2] == "--add-label" else pr
            if path.endswith(f"/git/commits/{head}"):
                return candidate
            if path.endswith("/git/ref/heads/main"):
                return refs["main"]
            if path.endswith("/git/ref/heads/develop"):
                return refs["develop"]
            if "/timeline?per_page=100" in path:
                timeline_reads += 1
                return [rollback_event] if drift and timeline_reads >= 4 else []
            if "/actions/workflows/" in path:
                rows = next(runs)
                return {"workflow_runs": rows, "total_count": len(rows)}
            if "/actions/runs/" in path:
                return {"jobs": jobs, "total_count": len(jobs)}
            if "/check-suites/" in path:
                return {"check_runs": checks, "total_count": len(checks)}
            raise AssertionError(path)

        with mock.patch.object(promoter, "_json_command", side_effect=api), \
                mock.patch.object(promoter, "run", side_effect=lambda args, **kwargs: calls.append(args) or completed(args)):
            result = promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch, self.main_sha, self.develop_sha, "e" * 40
            )
        return result, [args[-2:] for args in calls]

    def test_readiness_is_added_once_after_exact_successful_ci_and_readback(self):
        self.assertEqual(self.exercise_readiness(drift=False), (True, [["--add-label", promoter.GATE_LABEL]]))
        self.assertFalse(Path(self.intent_path).exists())

    def test_revoke_if_smoke_attempt_changes_after_labeling(self):
        self.assertEqual(self.exercise_readiness(drift=True), (
            False, [["--add-label", promoter.GATE_LABEL], ["DELETE", "repos/momomojo/Radulator/issues/150/labels/ready-for-gate"]],
        ))

    def test_promoter_rollback_rearms_once_on_a_later_tick(self):
        head, pr, candidate, workflow, jobs, checks, refs = self.readiness_fixture()
        labels = {"promotion"}
        timeline_events = []
        smoke_attempt = 2
        job_attempt = 2
        smoke_calls = 0
        rollback_event = {
            "id": 9002, "event": "unlabeled",
            "label": {"name": promoter.GATE_LABEL},
        }

        def api(args):
            nonlocal smoke_calls
            path = args[-1]
            if path == f"repos/{promoter.REPO}/pulls/{self.replacement['number']}":
                return {**pr, "labels": [{"name": name} for name in sorted(labels)]}
            if path.endswith(f"/git/commits/{head}"):
                return candidate
            if path.endswith("/git/ref/heads/main"):
                return refs["main"]
            if path.endswith("/git/ref/heads/develop"):
                return refs["develop"]
            if "/timeline?per_page=100" in path:
                return timeline_events
            if "/actions/workflows/" in path:
                smoke_calls += 1
                return {"workflow_runs": [{**workflow, "run_attempt": smoke_attempt}], "total_count": 1}
            if "/actions/runs/" in path:
                return {"jobs": [{**jobs[0], "run_attempt": job_attempt}], "total_count": 1}
            if "/check-suites/" in path:
                return {"check_runs": checks, "total_count": len(checks)}
            raise AssertionError(path)

        def mutate_run(args, **_kwargs):
            nonlocal smoke_attempt, job_attempt
            if args[-2:] == ["--add-label", promoter.GATE_LABEL]:
                labels.add(promoter.GATE_LABEL)
                if len(timeline_events) == 0:
                    smoke_attempt = 3
            elif args[-2:] == ["DELETE", f"repos/{promoter.REPO}/issues/150/labels/{promoter.GATE_LABEL}"]:
                labels.discard(promoter.GATE_LABEL)
                timeline_events.append(rollback_event)
                job_attempt = 3
            return completed(args)

        with mock.patch.object(promoter, "_json_command", side_effect=api), \
                mock.patch.object(promoter, "run", side_effect=mutate_run):
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
            self.assertTrue(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        self.assertEqual(smoke_calls, 4)

    def test_same_actor_human_withdrawal_is_not_receipt_owned(self):
        _head, pr, *_ = self.readiness_fixture()
        rollback = {"id": 9101, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}, "actor": {"login": "owner"}}
        human = {"id": 9102, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}, "actor": {"login": "owner"}}
        receipt = {
            "repo": promoter.REPO, "number": self.replacement["number"],
            "head": _head, "label": promoter.GATE_LABEL, "event_ids": [rollback["id"]],
        }
        Path(self.receipt_path).write_text(json.dumps(receipt))
        with mock.patch.object(promoter, "_json_command", side_effect=[pr, [rollback, human]]), \
                mock.patch.object(promoter, "run") as commands:
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        commands.assert_not_called()

    def test_past_hold_still_stops_receipt_rearm(self):
        head, pr, *_ = self.readiness_fixture()
        rollback = {"id": 9201, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}}
        hold = {"id": 9202, "event": "labeled", "label": {"name": "changes-requested"}}
        receipt = {
            "repo": promoter.REPO, "number": self.replacement["number"],
            "head": head, "label": promoter.GATE_LABEL, "event_ids": [rollback["id"]],
        }
        Path(self.receipt_path).write_text(json.dumps(receipt))
        with mock.patch.object(promoter, "_json_command", side_effect=[pr, [rollback, hold]]), \
                mock.patch.object(promoter, "run") as commands:
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        commands.assert_not_called()

    def exercise_interruption(self, drift):
        head, pr, candidate, workflow, jobs, checks, refs = self.readiness_fixture(
            ["promotion", promoter.GATE_LABEL]
        )
        labels = {"promotion", promoter.GATE_LABEL}
        timeline_events = []
        if drift == "ref":
            refs["develop"]["object"]["sha"] = "9" * 40
        elif drift == "ci":
            workflow["conclusion"] = "failure"
        rollback = {"id": 9401, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}}
        Path(self.intent_path).write_text(json.dumps(
            promoter._readiness_intent(
                self.replacement["number"], head, [],
                (10, 2, 20, head, promoter.E2E_WORKFLOW_ID, 101),
            )
        ))

        def api(args):
            path = args[-1]
            if path == f"repos/{promoter.REPO}/pulls/{self.replacement['number']}":
                return {**pr, "labels": [{"name": name} for name in sorted(labels)]}
            if path.endswith(f"/git/commits/{head}"):
                return candidate
            if path.endswith("/git/ref/heads/main"):
                return refs["main"]
            if path.endswith("/git/ref/heads/develop"):
                return refs["develop"]
            if "/timeline?per_page=100" in path:
                return timeline_events
            if "/actions/workflows/" in path:
                return {"workflow_runs": [workflow], "total_count": 1}
            if "/actions/runs/" in path:
                return {"jobs": jobs, "total_count": len(jobs)}
            if "/check-suites/" in path:
                return {"check_runs": checks, "total_count": len(checks)}
            raise AssertionError(path)

        def mutate_run(args, **_kwargs):
            if args[:4] == ["gh", "api", "--method", "DELETE"]:
                labels.discard(promoter.GATE_LABEL)
                timeline_events.append(rollback)
            return completed(args)

        with mock.patch.object(promoter, "_json_command", side_effect=api), \
                mock.patch.object(promoter, "run", side_effect=mutate_run) as commands:
            verified = promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            )
        self.assertEqual(verified, drift is None)
        self.assertEqual([item.args[0][:4] for item in commands.call_args_list],
                         [["gh", "api", "--method", "DELETE"]] if drift else [])
        self.assertEqual(Path(self.intent_path).exists(), bool(drift))
        self.assertEqual(Path(self.receipt_path).exists(), bool(drift))

    def test_interrupted_publication_is_withdrawn_after_ci_drift(self):
        self.exercise_interruption("ci")

    def test_interrupted_publication_is_withdrawn_after_ref_drift(self):
        self.exercise_interruption("ref")

    def test_interrupted_publication_is_confirmed_without_relabeling(self):
        self.exercise_interruption(None)

    def test_human_withdrawal_and_readdition_does_not_reconcile_intent(self):
        head, pr, *_ = self.readiness_fixture(["promotion", promoter.GATE_LABEL])
        withdrawal = {"id": 9501, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}}
        Path(self.intent_path).write_text(json.dumps(
            promoter._readiness_intent(
                self.replacement["number"], head, [],
                (10, 2, 20, head, promoter.E2E_WORKFLOW_ID, 101),
            )
        ))
        readded = {**pr, "labels": [{"name": "promotion"}, {"name": promoter.GATE_LABEL}]}
        with mock.patch.object(promoter, "_json_command", side_effect=[readded, [withdrawal]]), \
                mock.patch.object(promoter, "run") as commands:
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        commands.assert_not_called()

    def test_intent_does_not_override_active_human_hold(self):
        head, pr, *_ = self.readiness_fixture(
            ["promotion", promoter.GATE_LABEL, "changes-requested"]
        )
        Path(self.intent_path).write_text(json.dumps(
            promoter._readiness_intent(
                self.replacement["number"], head, [],
                (10, 2, 20, head, promoter.E2E_WORKFLOW_ID, 101),
            )
        ))
        with mock.patch.object(promoter, "_json_command", return_value=pr), \
                mock.patch.object(promoter, "run") as commands:
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        commands.assert_not_called()

    def test_only_the_first_confirmed_cleanup_can_rearm(self):
        head, pr, *_ = self.readiness_fixture()
        root = "repos/" + promoter.REPO
        event = {"id": 9302, "event": "unlabeled", "label": {"name": promoter.GATE_LABEL}}
        previous = promoter._rollback_receipt(149, "d" * 40, [9301])
        Path(self.receipt_path).write_text(json.dumps(previous))
        with mock.patch.object(promoter, "_json_command", side_effect=[
            [], pr, [event], [event], [event], pr, [event, {**event, "id": 9303}],
        ]), mock.patch.object(promoter, "run", return_value=completed(["gh"])):
            promoter._withdraw_readiness(root, 150, head, True)
            self.assertFalse(promoter._prior_release_stop(root, 150, head))
            promoter._withdraw_readiness(root, 150, head, True)
            self.assertTrue(promoter._prior_release_stop(root, 150, head))

    def test_no_rearm_on_lost_or_unconfirmed_removal(self):
        head, pr, *_ = self.readiness_fixture()
        root = "repos/" + promoter.REPO
        for failure in [RuntimeError("DELETE was not confirmed"), None]:
            with mock.patch.object(promoter, "_json_command", side_effect=[[], pr, []]), \
                    mock.patch.object(promoter, "run", side_effect=failure):
                with self.assertRaises(RuntimeError):
                    promoter._withdraw_readiness(root, 150, head, True)
                self.assertFalse(Path(self.receipt_path).exists())

    def test_readiness_does_not_retry_existing_or_human_held_promotion(self):
        for labels in (["promotion", "ready-for-gate"], ["promotion", "hold"], ["promotion", "needs-fix"]):
            with self.subTest(labels=labels):
                _head, pr, *_ = self.readiness_fixture(labels)
                with mock.patch.object(promoter, "_json_command", return_value=pr), \
                        mock.patch.object(promoter, "run") as commands:
                    self.assertFalse(promoter.ensure_promotion_ready(
                        self.replacement["number"], self.desired_branch, self.main_sha, self.develop_sha, "e" * 40
                    ))
                commands.assert_not_called()

    def test_smoke_job_id_must_equal_the_linked_check_id(self):
        head, _pr, _candidate, workflow, jobs, checks, _refs = self.readiness_fixture()
        jobs[0]["id"] = 102
        with mock.patch.object(promoter, "_json_command", side_effect=[
            {"workflow_runs": [workflow], "total_count": 1},
            {"jobs": jobs, "total_count": len(jobs)},
            {"check_runs": checks, "total_count": len(checks)},
        ]):
            self.assertIsNone(promoter._smoke_evidence(
                "repos/" + promoter.REPO, self.replacement["number"], self.desired_branch, self.main_sha, head))

    def test_smoke_success_is_sufficient_while_other_jobs_are_in_progress(self):
        head, _pr, _candidate, workflow, jobs, checks, _refs = self.readiness_fixture()
        workflow = {**workflow, "status": "in_progress", "conclusion": None}
        with mock.patch.object(promoter, "_json_command", side_effect=[
            {"workflow_runs": [workflow], "total_count": 1},
            {"jobs": jobs, "total_count": len(jobs)},
            {"check_runs": checks, "total_count": len(checks)},
        ]):
            self.assertEqual(
                promoter._smoke_evidence("repos/" + promoter.REPO, self.replacement["number"],
                                         self.desired_branch, self.main_sha, head),
                (10, 2, 20, head, promoter.E2E_WORKFLOW_ID, 101),
            )

    def test_failed_completed_run_never_grants_readiness(self):
        head, _pr, _candidate, workflow, _jobs, _checks, _refs = self.readiness_fixture()
        workflow = {**workflow, "conclusion": "failure"}
        with mock.patch.object(promoter, "_json_command", return_value={
            "workflow_runs": [workflow], "total_count": 1,
        }):
            self.assertIsNone(promoter._smoke_evidence(
                "repos/" + promoter.REPO, self.replacement["number"],
                self.desired_branch, self.main_sha, head,
            ))

    def test_prior_withdrawal_or_hold_event_blocks_republication(self):
        _head, pr, _candidate, _workflow, _jobs, _checks, _refs = self.readiness_fixture()
        for event in (
            {"event": "unlabeled", "label": {"name": "ready-for-gate"}},
            {"event": "labeled", "label": {"name": "changes-requested"}},
        ):
            with self.subTest(event=event), mock.patch.object(
                promoter, "_json_command", side_effect=[pr, [event]]
            ), mock.patch.object(promoter, "run") as commands:
                self.assertFalse(promoter.ensure_promotion_ready(
                    self.replacement["number"], self.desired_branch,
                    self.main_sha, self.develop_sha, "e" * 40,
                ))
            commands.assert_not_called()

    def test_incomplete_history_cannot_restore_readiness(self):
        _, pr, *_ = self.readiness_fixture()
        with mock.patch.object(promoter, "_json_command", side_effect=[pr, [{}] * 100]), \
                mock.patch.object(promoter, "run") as commands:
            with self.assertRaisesRegex(RuntimeError, "incomplete promotion timeline"):
                promoter.ensure_promotion_ready(self.replacement["number"], self.desired_branch,
                                                self.main_sha, self.develop_sha, "e" * 40)
        commands.assert_not_called()

    def test_candidate_tree_must_match_main_computed_promotion_tree(self):
        _head, pr, candidate, _workflow, _jobs, _checks, _refs = self.readiness_fixture()
        candidate = {**candidate, "tree": {"sha": "f" * 40}}
        with mock.patch.object(promoter, "_json_command", side_effect=[pr, [], candidate]), \
                mock.patch.object(promoter, "run") as commands:
            self.assertFalse(promoter.ensure_promotion_ready(
                self.replacement["number"], self.desired_branch,
                self.main_sha, self.develop_sha, "e" * 40,
            ))
        commands.assert_not_called()

    def test_exact_closed_stale_ref_is_deleted_only_after_all_readbacks(self):
        calls, fake_run = self.cleanup_runner()
        branch = self.stale["headRefName"]
        sha = self.stale["headRefOid"]

        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )

        close_index = next(i for i, call in enumerate(calls) if call[:3] == ["gh", "pr", "close"])
        closed_readback_index = next(i for i, call in enumerate(calls) if call[:3] == ["gh", "pr", "view"])
        branch_readback_index = calls.index([
            "gh", "api", f"repos/momomojo/Radulator/branches/{branch}"
        ])
        open_pr_readback_index = next(i for i, call in enumerate(calls) if call[:3] == ["gh", "pr", "list"])
        delete_call = [
            "git", "push", f"--force-with-lease=refs/heads/{branch}:{sha}",
            "origin", "--delete", branch,
        ]
        delete_index = calls.index(delete_call)
        self.assertLess(close_index, closed_readback_index)
        self.assertLess(closed_readback_index, branch_readback_index)
        self.assertLess(branch_readback_index, open_pr_readback_index)
        self.assertLess(open_pr_readback_index, delete_index)
        self.assertEqual(calls[-1], [
            "git", "ls-remote", "--heads", "origin", f"refs/heads/{branch}",
        ])

    def test_nonclosed_pr_readback_preserves_stale_ref(self):
        calls, fake_run = self.cleanup_runner(closed={
            **self.stale,
            "state": "MERGED",
            "mergedAt": "2026-08-25T00:00:00Z",
            "baseRefName": "main",
        })
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )
        self.assertTrue(any(call[:3] == ["gh", "pr", "view"] for call in calls))
        self.assertFalse(any(call[:2] == ["git", "push"] for call in calls))

    def test_advanced_ref_is_preserved(self):
        calls, fake_run = self.cleanup_runner(branch_state={
            "name": self.stale["headRefName"],
            "protected": False,
            "commit": {"sha": "d" * 40},
        })
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )
        self.assertIn([
            "gh", "api",
            f"repos/momomojo/Radulator/branches/{self.stale['headRefName']}",
        ], calls)
        self.assertFalse(any(call[:2] == ["git", "push"] for call in calls))

    def test_protected_ref_is_preserved(self):
        calls, fake_run = self.cleanup_runner(branch_state={
            "name": self.stale["headRefName"],
            "protected": True,
            "commit": {"sha": self.stale["headRefOid"]},
        })
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )
        self.assertIn([
            "gh", "api",
            f"repos/momomojo/Radulator/branches/{self.stale['headRefName']}",
        ], calls)
        self.assertFalse(any(call[:2] == ["git", "push"] for call in calls))

    def test_default_ref_is_preserved(self):
        calls, fake_run = self.cleanup_runner(repository={
            "default_branch": self.stale["headRefName"],
        })
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )
        self.assertIn(["gh", "api", "repos/momomojo/Radulator"], calls)
        self.assertFalse(any(call[:2] == ["git", "push"] for call in calls))

    def test_open_pr_using_stale_ref_preserves_it(self):
        calls, fake_run = self.cleanup_runner(open_prs=[{
            "number": 171,
            "headRefOid": self.stale["headRefOid"],
        }])
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )
        self.assertTrue(any(call[:3] == ["gh", "pr", "list"] for call in calls))
        self.assertFalse(any(call[:2] == ["git", "push"] for call in calls))

    def test_sha_lease_race_fails_without_post_delete_claim(self):
        calls, fake_run = self.cleanup_runner(push_returncode=1)
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            with self.assertRaisesRegex(RuntimeError, "exact-SHA deletion failed"):
                promoter.close_superseded_promotions(
                    [self.stale], self.desired_branch, self.replacement
                )
        self.assertTrue(any(call[:2] == ["git", "push"] for call in calls))
        self.assertFalse(any(call[:3] == ["git", "ls-remote", "--heads"] for call in calls))

    def test_delete_requires_absent_ref_readback(self):
        branch = self.stale["headRefName"]
        sha = self.stale["headRefOid"]
        calls, fake_run = self.cleanup_runner(
            post_delete_ref=f"{sha}\trefs/heads/{branch}\n"
        )
        with mock.patch.object(promoter, "run", side_effect=fake_run):
            with self.assertRaisesRegex(RuntimeError, "still exists"):
                promoter.close_superseded_promotions(
                    [self.stale], self.desired_branch, self.replacement
                )
        self.assertTrue(any(call[:3] == ["git", "ls-remote", "--heads"] for call in calls))


if __name__ == "__main__":
    unittest.main()
