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
        self.main_sha = "a" * 40
        self.develop_sha = "b" * 40
        self.desired_branch = (
            "release/promote-" + self.main_sha[:12] + "-" + self.develop_sha[:12]
        )
        self.stale = {
            "number": 146, "isCrossRepository": False, "labels": [{"name": "promotion"}],
            "baseRefName": "main", "state": "OPEN", "isDraft": False, "mergedAt": None,
            "url": "https://github.com/momomojo/Radulator/pull/146",
            "headRefName": "release/promote-aaaaaaaaaaaa-cccccccccccc",
            "headRefOid": "c" * 40,
        }
        self.replacement = {
            "number": 150, "isCrossRepository": False, "headRefOid": "d" * 40,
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
        )

    def configure(self, patched, open_prs):
        patched["fetch_refs"].return_value = None
        patched["promotion_tree"].return_value = "e" * 40
        patched["rev_parse"].side_effect = [self.main_sha, self.develop_sha]
        patched["open_promotions"].return_value = open_prs
        patched["ensure_promotion_branch"].return_value = "d" * 40
        patched["exact_promotion_attempt_exists"].return_value = False
        patched["open_promotion_for_branch"].return_value = self.replacement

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
                branch = promoter.promotion_branch(main, feature)
                tip = promoter.ensure_promotion_branch(main, feature, tree)
                self.assertEqual(git("show", "-s", "--format=%P", tip).split(), [main, feature])
                self.assertEqual(git("diff", "--name-only", main, tip), "calculator")
                self.assertEqual(git("merge-base", tip, feature), feature)
                self.assertEqual(git("rev-parse", "HEAD"), feature)
                self.assertEqual(promoter.ensure_promotion_branch(main, feature, tree, existing=True), tip)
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
                viewed = closed if any(c[:3] == ["gh", "pr", "close"] for c in calls) else self.stale
                return completed(args, stdout=json.dumps(viewed) + "\n")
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
            if args[:3] == ["gh", "pr", "view"]:
                return completed(args, stdout=json.dumps(self.stale))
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
            self.main_sha, self.develop_sha, "e" * 40, existing=False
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

    def test_peer_can_change_during_replacement_creation(self):
        for change in ({"labels": [{"name": "promotion"}, {"name": "hold"}]}, {"labels": []},
                       {"headRefOid": "f" * 40}, {"baseRefName": "develop"}, {"state": "CLOSED"},
                       {"isCrossRepository": True}, {"isDraft": True}):
            with self.subTest(change=change), self.common_patches([]) as patched, mock.patch.object(
                    promoter, "run", side_effect=[
                        completed([], stdout=f"{int(time.time())} abc123 change\n"),
                        completed([], stdout=self.replacement["url"]),
                        completed([], stdout=json.dumps({**self.stale, **change})),
                    ]) as run:
                self.configure(patched, [self.stale])
                promoter.main()
                self.assertEqual([call.args[0][:3] for call in run.call_args_list[1:]],
                                 [["gh", "pr", "create"], ["gh", "pr", "view"]])

    def test_unverified_replacement_never_closes_peers(self):
        for change in ({"isCrossRepository": True}, {"headRefOid": "a" * 40}):
            with self.common_patches([]) as patched, mock.patch.object(promoter, "run",
                    return_value=completed(["git"], stdout=f"{int(time.time())} abc123 change\n")) as run:
                self.configure(patched, [{**self.replacement, **change}, self.stale])
                with self.assertRaisesRegex(RuntimeError, "verified promotion commit"):
                    promoter.main()
                run.assert_called_once()

    def test_preserve_held_fork_and_unrelated_peers(self):
        peers = [{**self.stale, **change} for change in (
            {"isCrossRepository": True}, {"labels": [{"name": "hold"}]}, {"headRefName": "feature"})]
        with mock.patch.object(promoter, "run") as run:
            promoter.close_superseded_promotions(peers, self.desired_branch, self.replacement)
            run.assert_not_called()

    def test_existing_exact_promotion_is_kept_and_stale_peer_is_closed(self):
        calls = []

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["git", "rev-list", "--format=%ct %h %s"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "view"]:
                return completed(args, stdout=json.dumps(self.stale))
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

        patched["ensure_promotion_branch"].assert_called_once_with(self.main_sha, self.develop_sha, "e" * 40, existing=True)
        patched["open_promotion_for_branch"].assert_not_called()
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

    def test_create_then_reconcile_never_arms_or_withdraws_a_promotion(self):
        # Simulate successive ticks with no operator, an operator approval,
        # withdrawal and a hold. Any GitHub write after creation is a failure.
        labels = []

        def fake_run(args, **kwargs):
            if args[:2] == ["git", "rev-list"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "create"]:
                self.assertEqual(args.count("--label"), 1)
                labels.extend(args[args.index("--label") + 1].split(","))
                return completed(args, stdout=self.replacement["url"] + "\n")
            self.fail(f"unexpected command during promotion: {args[:3]}")

        with self.common_patches([]) as patched, mock.patch.object(promoter, "run", side_effect=fake_run):
            self.configure(patched, [])
            promoter.main()
            self.assertEqual(labels, ["promotion"])
            for extra in ([], ["ready-for-gate"], [], ["hold"]):
                current = {**self.replacement, "labels": labels + extra}
                self.configure(patched, [current])
                promoter.main()
                self.assertEqual(current["labels"], ["promotion"] + extra)
            patched["ensure_promotion_branch"].assert_called_once()

    def test_exact_closed_stale_ref_is_deleted_only_after_all_readbacks(self):
        calls, fake_run = self.cleanup_runner()
        branch = self.stale["headRefName"]
        sha = self.stale["headRefOid"]

        with mock.patch.object(promoter, "run", side_effect=fake_run):
            promoter.close_superseded_promotions(
                [self.stale], self.desired_branch, self.replacement
            )

        close_index = next(i for i, call in enumerate(calls) if call[:3] == ["gh", "pr", "close"])
        before, closed_readback_index = [i for i, call in enumerate(calls) if call[:3] == ["gh", "pr", "view"]]
        self.assertEqual(before + 1, close_index)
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
