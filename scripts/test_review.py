import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock
import agent
import review

BAD = set(json.loads((agent.DATA / "reviews" / review.EXAM).read_text())["removed"])


def settings(**kw):
    c = json.loads(agent.CONTROL.read_text())
    return lambda: json.loads(json.dumps(c)) | {"enabled": True} | kw


class Gemini:
    """Rejects the questions it is told to reject."""
    def __init__(self, reject, silent=(), codes=()):
        self.reject, self.silent, self.codes, self.prompts, self.calls = reject, silent, list(codes), [], []

    def __call__(self, url, **kw):
        self.calls.append((url, kw["headers"]))
        if self.codes and (code := self.codes.pop(0)) != 200:
            return mock.Mock(status_code=code)
        prompt = kw["json"]["contents"][0]["parts"][0]["text"]
        self.prompts.append(prompt)
        out = [{"id": i["id"], "wrong": "", "vague": "no board named" if i["question"] in self.reject else "", "rival": ""}
               for i in json.loads(prompt.splitlines()[-1]) if i["question"] not in self.silent]
        body = {"candidates": [{"content": {"parts": [{"text": json.dumps({"reviews": out})}]}}],
                "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 100, "thoughtsTokenCount": 100}}
        return mock.Mock(status_code=200, json=lambda: body)


@mock.patch.dict(os.environ, {"GEMINI_API_KEY": "test"})
@mock.patch.object(agent.time, "sleep", lambda s: None)
class Review(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)
        for d in ("runs", "reviews"):
            (self.dir / d).mkdir()
            shutil.copy(agent.DATA / d / review.EXAM, self.dir / d)
        self.questions = {q["input"]: q["question"] for q in json.loads((self.dir / "runs" / review.EXAM).read_text())["questions"] if q["accepted"] and not q["made_up"]}
        self.good = [q for q in self.questions if q not in BAD]

    def exam(self, found, wrong, **kw):
        names = sorted(BAD)[:found] + self.good[:wrong]
        return review.exam(settings(), self.dir, Gemini({self.questions[n] for n in names}, **kw))

    def new_list(self):
        run = json.loads((self.dir / "runs" / review.EXAM).read_text())
        (self.dir / "runs/2027-01-03T000000-groundrules.json").write_text(json.dumps(run))

    def test_pass_mark(self):
        self.assertEqual((len(BAD), len(self.good)), (8, 22))
        for found, wrong, passed in ((8, 0, True), (6, 4, True), (5, 0, False), (8, 5, False)):
            e = self.exam(found, wrong)
            self.assertEqual((e["found"], e["wrongly_rejected"], e["passed"]), (found, wrong, passed))
        p = settings()()["reviewer"]["price_per_million_usd"]
        self.assertAlmostEqual(e["usd"], 5 * (1000 * p["input"] + 200 * p["output"]) / 1e6)
        self.assertEqual((e["attempt"], [x["found"] for x in e["earlier"]]), (4, [8, 6, 5]))

    def test_reviewer_does_not_see_the_earlier_verdict(self):
        post = Gemini(set())
        review.exam(settings(), self.dir, post)
        for p in post.prompts:
            for item in json.loads(p.splitlines()[-1]):
                self.assertEqual(set(item), {"id", "question", "right", "others"})

    def test_no_verdict_means_out(self):
        e = self.exam(8, 0, silent={self.questions[self.good[0]]})
        self.assertEqual(e["removed"][self.good[0]], "No verdict")

    def test_only_after_the_exam(self):
        self.new_list()
        e = self.exam(8, 0)
        for spoiled in ({}, e | {"passed": False}, e | {"model": "other"}, e | {"version": "old"}):
            (self.dir / "exam.json").write_text(json.dumps(spoiled))
            post = Gemini(set())
            self.assertIsNone(review.review(settings(), self.dir, post))
            self.assertEqual(post.prompts, [])

    def test_review_is_usable_for_the_search_test(self):
        import search_test
        self.exam(8, 0)
        self.new_list()
        removed = review.review(settings(), self.dir, Gemini({self.questions[q] for q in BAD}))
        self.assertEqual(set(removed), BAD)
        path = self.dir / "runs/2027-01-03T000000-groundrules.json"
        self.assertEqual(len(search_test.reviewed(path, self.dir)), 26)
        self.assertIsNone(review.review(settings(), self.dir, self.fail))

    def test_switch_and_limit_cover_the_reviewer(self):
        for kw, why in (({"enabled": False}, "uitgezet"), ({"monthly_limit_usd": 0.001}, "maandlimiet")):
            post = Gemini(set())
            with self.assertRaisesRegex(agent.Stopped, why):
                review.exam(settings(**kw), self.dir, post)
            self.assertEqual(post.calls, [])

    def test_busy_free_tier(self):
        post = Gemini(set(), codes=[429, 503, 200])
        review.exam(settings(), self.dir, post)
        self.assertEqual(len(agent.costs(self.dir)), 5)
        with self.assertRaisesRegex(agent.Stopped, "429"):
            review.exam(settings(), self.dir, Gemini(set(), codes=[429] * 5))

    def test_key_is_not_in_the_address(self):
        post = Gemini(set())
        review.exam(settings(), self.dir, post)
        self.assertNotIn("test", post.calls[0][0])

    def test_finds_known_rivals(self):
        for section, other in (("1507", "1204"), ("5110", "5112"), ("8466", "8345"), ("3375", "5724")):
            self.assertIn(other, review.rivals("usc05", section, self.questions["5 U.S.C. " + section]))
