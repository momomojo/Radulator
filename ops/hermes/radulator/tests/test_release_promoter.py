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

    def common_patches(self):
        return mock.patch.multiple(
            promoter,
            fetch_refs=mock.DEFAULT,
            promotion_tree=mock.DEFAULT,
            rev_parse=mock.DEFAULT,
            ensure_promotion_branch=mock.DEFAULT,
            exact_promotion_attempt_exists=mock.DEFAULT,
            open_promotion_for_branch=mock.DEFAULT,
        )

    def configure(self, patched, open_prs):
        patched["fetch_refs"].return_value = None
        patched["promotion_tree"].return_value = "e" * 40
        patched["rev_parse"].side_effect = [self.main_sha, self.develop_sha]
        patched["ensure_promotion_branch"].return_value = "d" * 40
        patched["exact_promotion_attempt_exists"].return_value = any(
            pr["headRefName"] == self.desired_branch for pr in open_prs)
        patched["open_promotion_for_branch"].return_value = self.replacement

    def test_history_only_alignment_opens_no_promotion(self):
        with self.common_patches() as patched, mock.patch.object(promoter, "run",
                return_value=completed(["git"], stdout=f"{int(time.time())} abc123 alignment\n")):
            self.configure(patched, [])
            patched["promotion_tree"].return_value = None
            promoter.main()
        patched["promotion_tree"].assert_called_once_with(self.main_sha, self.develop_sha)
        patched["exact_promotion_attempt_exists"].assert_not_called()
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
                self.assertEqual(promoter.ensure_promotion_branch(main, feature, tree), tip)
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

    def test_only_create_the_new_promotion_and_preserve_every_peer(self):
        # The only allowed mutations are publishing the verified new branch
        # and opening its PR. A stale branch may already contain operator work.
        for changes in ({}, {"headRefOid": "f" * 40}, {"isCrossRepository": True},
                        {"labels": [{"name": "promotion"}, {"name": "hold"}]},
                        {"isDraft": True}, {"baseRefName": "develop"}):
            stale = {**self.stale, **changes}
            with self.subTest(changes=changes), self.common_patches() as patched, mock.patch.object(
                    promoter, "run", side_effect=[
                        completed([], stdout=f"{int(time.time())} abc123 change\n"),
                        completed([], stdout=self.replacement["url"]),
                        completed([], stdout=f"{int(time.time())} abc123 change\n"),
                    ]) as run:
                self.configure(patched, [stale])
                promoter.main()
                self.configure(patched, [stale, self.replacement])
                promoter.main()
                self.assertEqual([call.args[0][:2] for call in run.call_args_list],
                                 [["git", "rev-list"], ["gh", "pr"], ["git", "rev-list"]])
                create = run.call_args_list[1].args[0]
                self.assertEqual(create[2], "create")
                self.assertEqual(create[create.index("--head") + 1], self.desired_branch)
                patched["ensure_promotion_branch"].assert_called_once()

    def test_mismatched_created_promotion_is_rejected(self):
        for change in ({"isCrossRepository": True}, {"headRefOid": "a" * 40}, {"headRefName": "feature"}):
            with self.common_patches() as patched, mock.patch.object(promoter, "run",
                    return_value=completed([], stdout=f"{int(time.time())} abc123 change\n")):
                self.configure(patched, [])
                patched["open_promotion_for_branch"].return_value = {**self.replacement, **change}
                with self.assertRaisesRegex(RuntimeError, "verified promotion commit"):
                    promoter.main()

    def test_creation_without_authoritative_readback_never_closes_stale_pr(self):
        calls = []

        def fake_run(args, **kwargs):
            calls.append(args)
            if args[:3] == ["git", "rev-list", "--format=%ct %h %s"]:
                return completed(args, stdout=f"{int(time.time())} abc123 change\n")
            if args[:3] == ["gh", "pr", "create"]:
                return completed(args, stdout="https://github.com/momomojo/Radulator/pull/150\n")
            raise AssertionError(f"unexpected command: {args}")

        with self.common_patches() as patched, mock.patch.object(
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
            completed(["gh"], stdout=json.dumps([self.replacement]) + "\n"),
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

        with self.common_patches() as patched, mock.patch.object(promoter, "run", side_effect=fake_run):
            self.configure(patched, [])
            promoter.main()
            self.assertEqual(labels, ["promotion"])
            for extra in ([], ["ready-for-gate"], [], ["hold"]):
                current = {**self.replacement, "labels": labels + extra}
                self.configure(patched, [current])
                promoter.main()
                self.assertEqual(current["labels"], ["promotion"] + extra)
            patched["ensure_promotion_branch"].assert_called_once()


if __name__ == "__main__":
    unittest.main()
