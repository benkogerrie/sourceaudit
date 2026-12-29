import json
import os
import random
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


def sections(code):
    names = "apple pear plum fig lime kiwi mango melon grape peach".split()
    return {str(100 * i + j): (f"Sale of {x} and {y}", f"Text about {x} {y}. " * 30) for i, x in enumerate(names, 1) for j, y in enumerate(names) if x != y}


class Model:
    """Answers like DeepSeek. bad: ids with a useless question, lost: ids that the blind check gets wrong."""
    def __init__(self, bad=(), lost=(), false=()):
        self.bad, self.lost, self.false, self.prompts = bad, lost, false, []

    def __call__(self, url, **kw):
        prompt = kw["json"]["messages"][0]["content"]
        self.prompts.append(prompt)
        items = json.loads(prompt.splitlines()[-1])
        if "heading" in items[0]:
            d = {"questions": [{"id": i["id"], "question": "no" if i["id"] in self.bad else "May I trade this in my shop? " + i["heading"].split()[-1] + "?"} for i in items]}
        elif "text" in items[0]:
            d = {"checks": [{"id": i["id"], "clear": True, "details": [{"detail": "goods", "quote": "Never in the law" if i["id"] in self.false else " ".join(i["text"].split()[:4])}]} for i in items]}
        else:
            d = {"answers": []}
            for i in items:
                d["answers"].append({"id": i["id"], "choice": "none" if i["id"] in self.lost else RIGHT(i)})
        return mock.Mock(status_code=200, json=lambda: {"usage": {"prompt_tokens": 1000, "completion_tokens": 2000}, "choices": [{"message": {"content": json.dumps(d)}}]})


RIGHT = None


@mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "test"})
class Agent(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)

    def run_with(self, post=None, **kw):
        post = post or Model()
        right, original = {}, agent.blind_prompt

        def spy(rows):
            right.update({r["question"] + json.dumps(r["options"]): r["right"] for r in rows})
            return original(rows)
        with mock.patch.object(agent, "blind_prompt", spy), mock.patch(__name__ + ".RIGHT", lambda i: right[i["question"] + json.dumps(i["options"])]):
            return agent.run("groundrules", settings(**kw), self.dir, post, sections, random.Random(1)), post

    def test_full_round(self):
        r, post = self.run_with(Model(bad=[1], lost=[2], false=[3]))
        self.assertEqual((r["status"], r["facts"], r["made_up"]), ("klaar", 30, 4))
        reasons = {q["reason"] for q in r["questions"] if not q["accepted"]}
        self.assertEqual(reasons, {"Geen bruikbare vraag", "Past niet duidelijk op één artikel", "Staat niet zo in de wet: goods"})
        self.assertAlmostEqual(r["usd"], len(post.prompts) * (1000 * .3 + 2000 * 1.2) / 1e6)
        for q in r["questions"]:
            title, number = q["input"].split(" U.S.C. ")
            self.assertEqual(sections(title).get(number, (None,))[0], q["answer"])
        self.assertNotIn("questions", json.loads((self.dir / "index.json").read_text())["runs"][0])

    def test_blind_check_does_not_reveal_the_answer(self):
        _, post = self.run_with()
        blind = [p for p in post.prompts if '"options"' in p]
        self.assertTrue(blind)
        for p in blind:
            self.assertNotIn("right", p.splitlines()[-1])
            self.assertNotIn("U.S.C.", p)

    def test_no_repeats_between_rounds(self):
        first, _ = self.run_with()
        with mock.patch.object(agent, "now", return_value=agent.now() + agent.dt.timedelta(hours=1)):
            second, _ = self.run_with()
        a, b = ({q["input"] for q in r["questions"] if q["accepted"]} for r in (first, second))
        self.assertFalse(a & b)

    def test_no_call_when_off_or_over_limit(self):
        off = json.loads(json.dumps(C["servers"]))
        off["groundrules"]["enabled"] = False
        for kw in ({"enabled": False}, {"servers": off}, {"monthly_limit_usd": 0.001}):
            r, post = self.run_with(**kw)
            self.assertEqual((post.prompts, r["status"], r["usd"], r["questions"]), ([], "gestopt", 0, []))

    def test_stop_during_run(self):
        state = [settings()(), settings()(), settings(enabled=False)()]
        post = Model()
        r = agent.run("groundrules", lambda: state.pop(0), self.dir, post, sections, random.Random(1))
        self.assertEqual((len(post.prompts), r["note"], r["facts"]), (1, "uitgezet", 0))

    def test_unknown_cost_is_booked_at_ceiling(self):
        r, _ = self.run_with(mock.Mock(side_effect=requests.Timeout()))
        row = agent.costs(self.dir)[0]
        self.assertTrue(row["estimated"] and row["usd"] > agent.MAX_TOKENS * 1.2 / 1e6)
        self.assertEqual(r["usd"], row["usd"])

    def test_script_rejects_giveaways(self):
        row = {"section": "107", "answer": "Limitations on exclusive rights: Fair use"}
        for q in ("", "Tell me about quoting a book.", "What does section 107 allow me to do?", "What does 17 USC say about quoting?", "Can I copy page 107 of a book?",
                  "What are the limitations on exclusive rights for fair use?"):
            self.assertTrue(agent.flaw(q, row), q)
        self.assertIsNone(agent.flaw("Can I quote a few lines from a novel in my review?", row))

    def test_real_official_text(self):
        law = agent.official_sections("usc17")
        self.assertEqual(law["107"][0], "Limitations on exclusive rights: Fair use")
        self.assertTrue(law["107"][1].startswith("Notwithstanding"))
        rows = agent.pick(S, {"17 U.S.C. 107"}, random.Random(1))
        self.assertGreater(len(rows), 100)
        self.assertNotIn(("17", "107"), rows)
        self.assertNotIn("definitions", {agent.official_sections(S["law"][t])[k][0].lower() for t, k in rows})
        for value in agent.made_up(S, set(), random.Random(1)):
            title, number = value.split(" U.S.C. ")
            self.assertGreater(int(number), max(int("".join(filter(str.isdigit, k))) if k.isdigit() else 0 for k in agent.official_sections(S["law"][title])))

    def test_details_must_be_in_the_law(self):
        law = agent.official_sections("usc17")["1005"]
        row = {"answer": law[0], "text": law[1], "question": "x"}

        def judge(*details, clear=True):
            return agent.unsupported(json.dumps({"checks": [{"id": 1, "clear": clear, "details": [{"detail": d, "quote": q} for d, q in details]}]}), [row])
        real = ("who receives", "The Register of Copyrights shall receive all royalty payments")
        self.assertEqual(judge(real, ("rest", "in the Register’s discretion, 4 years")), {})
        self.assertIn("radio", judge(real, ("radio stations", ""))[1])
        self.assertIn("radio", judge(real, ("radio stations", "royalties paid by radio stations"))[1])
        self.assertIn("short", judge(("short", "the"))[1])
        self.assertEqual(judge(real, clear=False), {1: "Te vaag"})
        for text in ("", "[]", '{"checks":[]}', '{"checks":[{"id":1}]}', '{"checks":[{"id":1,"clear":true,"details":[]}]}', None):
            self.assertIn(1, agent.unsupported(text, [row]))

    def test_bad_output(self):
        for text in ("", "[]", '{"questions":3}', '{"questions":[{"id":"x"}]}', None):
            self.assertEqual(agent.parse(text, "questions", "question"), {})

    def test_control(self):
        c = settings()()
        self.assertFalse(agent.change(c, "alles uit")["enabled"])
        self.assertEqual(agent.change(c, "maandlimiet", limit="7,5")["monthly_limit_usd"], 7.5)
        for limit in ("-1", "nan", "inf", "101", ""):
            with self.assertRaises(ValueError):
                agent.change(settings()(), "maandlimiet", limit=limit)
