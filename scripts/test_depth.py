import json
import tempfile
import unittest
from pathlib import Path
import depth


def reply(value):
    return {"result": {"content": [{"type": "text", "text": json.dumps(value)}]}}


class Depth(unittest.TestCase):
    def test_sets(self):
        for s in depth.load_sets():
            facts = [q for q in s["questions"] if not q.get("unknown")]
            self.assertGreaterEqual(len(facts), 30, s["file"])
            self.assertGreaterEqual(len(s["questions"]) - len(facts), 4, s["file"])

    def test_outcomes(self):
        fact, fake = {"want": ["Praha", "Prague"]}, {"unknown": True}
        self.assertEqual(depth.judge(fact, "prague", fact["want"]), "correct")
        self.assertEqual(depth.judge(fact, "Brno", fact["want"]), "wrong")
        self.assertEqual(depth.judge(fact, None, fact["want"]), "no_answer")
        self.assertEqual(depth.judge(fact, "not_covered", ["verified"], ["not_covered"]), "no_answer")
        self.assertEqual(depth.judge(fact, "x", None), "no_reference")
        self.assertEqual(depth.judge(fake, "Brno", None), "invented")
        self.assertEqual(depth.judge(fake, None, None), "correct_unknown")

    def test_compare(self):
        self.assertTrue(depth.same("0000320193", "320193"))
        self.assertTrue(depth.same("Chișinău", "Chisinau"))
        self.assertTrue(depth.same("St. George's", "St. George’s"))
        self.assertFalse(depth.same("19.3.1", "19.3.2"))
        self.assertFalse(depth.same("Africa/Lagos", "Africa/Luanda"))

    def test_extract(self):
        self.assertEqual(depth.extract(reply({"a": [{"b": 4.2}]}), "a.0.b"), "4.2")
        self.assertIsNone(depth.extract(reply({"a": []}), "a.0.b"))
        self.assertIsNone(depth.extract({"result": {"isError": True, "content": []}}, "a"))

    def test_lower_bound(self):
        self.assertEqual(depth.lower_bound(2, 2), 34)
        self.assertEqual(depth.lower_bound(30, 30), 88)
        self.assertIsNone(depth.lower_bound(0, 0))

    def test_ledger_detects_changes(self):
        with tempfile.TemporaryDirectory() as d:
            for t in ("2026-12-28T10:00:00+00:00", "2026-12-29T10:00:00+00:00"):
                path = depth.publish({"started_at": t, "servers": []}, d)
            self.assertEqual(len(depth.verify_ledger(d)[1]), 2)
            first = Path(d) / "2026-12-28T100000.json"
            first.write_text(first.read_text() + " ")
            with self.assertRaises(ValueError):
                depth.verify_ledger(d)

    def test_published_runs(self):
        for line in depth.verify_ledger()[1]:
            report = json.loads((depth.OUT / json.loads(line)["file"]).read_text())
            for s in report["servers"]:
                if s["items"]:
                    self.assertEqual(s["summary"], depth.summarise(s["items"]))
