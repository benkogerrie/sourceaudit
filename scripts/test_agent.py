import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock
import requests
import agent

C = agent.validate(json.loads(agent.CONTROL.read_text()))
S = C["servers"]["groundrules"]


def settings(**kw):
    return lambda: json.loads(json.dumps(C)) | {"enabled": True} | kw


def headings(code):
    return {str(n): f"Heading {n}" for n in range(3000, 3200)}


class Reply:
    status_code = 200

    def __init__(self, facts, made_up):
        self.d = {"facts": [{"input": f"17 U.S.C. {n}", "answer": a} for n, a in facts], "made_up": [f"17 U.S.C. {n}" for n in made_up]}

    def json(self):
        return {"usage": {"prompt_tokens": 1000, "completion_tokens": 2000}, "choices": [{"message": {"content": json.dumps(self.d)}}]}


@mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "test"})
class Agent(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)

    def run_with(self, *replies, **kw):
        post = mock.Mock(side_effect=replies)
        return agent.run("groundrules", settings(**kw), self.dir, post, headings), post

    def test_checks_and_refills(self):
        first = Reply([(n, f"Heading {n}") for n in range(3000, 3025)] + [(3050, "Wrong"), (9500, "Invented")], [9001, 9002, 3060])
        second = Reply([(n, f"Heading {n}") for n in range(3100, 3120)] + [(3000, "Heading 3000")], [9003, 9004, 9005])
        r, post = self.run_with(first, second)
        self.assertEqual((r["status"], r["facts"], r["made_up"]), ("klaar", 30, 4))
        bad = {q["input"]: q["reason"] for q in r["questions"] if not q["accepted"]}
        self.assertIn("wijkt af", bad["17 U.S.C. 3050"])
        self.assertIn("Niet gevonden", bad["17 U.S.C. 9500"])
        self.assertIn("bestaat echt", bad["17 U.S.C. 3060"])
        self.assertEqual(bad["17 U.S.C. 3000"], "Bestaat al")
        self.assertAlmostEqual(r["usd"], 2 * (1000 * .3 + 2000 * 1.2) / 1e6)
        index = json.loads((self.dir / "index.json").read_text())
        self.assertNotIn("questions", index["runs"][0])

    def test_no_call_when_off_or_over_limit(self):
        off = json.loads(json.dumps(C["servers"]))
        off["groundrules"]["enabled"] = False
        for kw in ({"enabled": False}, {"servers": off}, {"monthly_limit_usd": 0.001}):
            r, post = self.run_with(**kw)
            post.assert_not_called()
            self.assertEqual((r["status"], r["usd"]), ("gestopt", 0))

    def test_stop_during_run(self):
        state = [settings()(), settings()(), settings(enabled=False)()]
        post = mock.Mock(return_value=Reply([(3000, "Heading 3000")], []))
        r = agent.run("groundrules", lambda: state.pop(0), self.dir, post, headings)
        self.assertEqual((post.call_count, r["note"]), (1, "uitgezet"))

    def test_unknown_cost_is_booked_at_ceiling(self):
        r, _ = self.run_with(requests.Timeout())
        row = agent.costs(self.dir)[0]
        self.assertTrue(row["estimated"] and row["usd"] > 0.007)
        self.assertEqual(r["usd"], row["usd"])

    def test_against_real_official_text(self):
        for value, answer, want in (
                ("17 U.S.C. 107", "Limitations on exclusive rights: Fair use", True), ("5 U.S.C. 552a", "Records maintained on individuals", True),
                ("17 U.S.C. 107", "Fair use of music", False), ("17 U.S.C. 107", None, False), ("17 U.S.C. 601", None, False),
                ("17 U.S.C. 99999", None, True), ("17 U.S.C. 99999", "Fair use", False)):
            self.assertIs(agent.check(S, value, answer, set())[0], want, (value, answer))

    def test_model_cannot_pick_a_source(self):
        for value in ("https://evil.example", "17 U.S.C. 107&x=1", "17 U.S.C. 107\n", "18 U.S.C. 1"):
            self.assertIsNone(agent.check(S, value, "x", set())[2])

    def test_bad_output(self):
        for text in ("", "[]", '{"facts":3}', None):
            self.assertEqual(agent.parse(text), [])

    def test_control(self):
        c = settings()()
        self.assertFalse(agent.change(c, "alles uit")["enabled"])
        self.assertEqual(agent.change(c, "maandlimiet", limit="7,5")["monthly_limit_usd"], 7.5)
        for limit in ("-1", "nan", "inf", "101", ""):
            with self.assertRaises(ValueError):
                agent.change(settings()(), "maandlimiet", limit=limit)
