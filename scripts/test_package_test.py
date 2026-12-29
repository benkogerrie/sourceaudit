import json
import tempfile
import unittest
from pathlib import Path
import package_test as p

A, B = "GHSA-AAAA-BBBB-CCCC", "CVE-2026-12345"


def tool(name="check", **props):
    return {"name": name, "inputSchema": {"properties": props, "required": list(props)}}


def reply(text, **kw):
    return {"status": 200, "msg": {"result": {"content": [{"type": "text", "text": text}], **kw}}}


class Client:
    proto = "x"

    def __init__(self, text):
        self.text, self.calls = text, 0

    def initialize(self):
        pass

    def list_tools(self):
        full = {"package": {}, "version": {}, "ecosystem": {"enum": ["npm", "PyPI"]}}
        plan = json.loads(p.SET.read_text())
        return [tool(s["tool"], **full) for s in plan["servers"] + plan["reserves"]], []

    def call(self, name, args):
        self.calls += 1
        return reply(self.text)


class Packages(unittest.TestCase):
    def test_arguments(self):
        t = tool(package={}, version={}, ecosystem={"enum": ["npm", "PyPI"]})
        self.assertEqual(p.arguments(t, "pypi", "django", "3.2"), {"package": "django", "version": "3.2", "ecosystem": "PyPI"})
        self.assertIsNone(p.arguments(tool(package={}), "npm", "x", "1"))
        self.assertIsNone(p.arguments(tool(package={}, version={}, wallet={}), "npm", "x", "1"))
        self.assertIsNone(p.arguments(tool(package={}, version={}), "pypi", "x", "1"))

    def test_outcomes(self):
        self.assertEqual(p.outcome(f"see {A.lower()}", {A}), "lek gemeld")
        self.assertEqual(p.outcome(B, {A}), "noemt iets anders")
        self.assertEqual(p.outcome("0 vulnerabilities", {A}), "niets gemeld")
        self.assertEqual(p.outcome("0 vulnerabilities", set()), "niets gemeld")
        self.assertEqual(p.outcome(None, {A}), "geen antwoord")

    def test_no_answer_is_not_a_miss(self):
        for bad in ({"status": 500, "msg": None}, {"error": "timeout"}, reply("x", isError=True), reply(""), reply('{"x402Version":1,"accepts":[]}')):
            self.assertIsNone(p.answer(bad))

    def test_plan(self):
        plan = json.loads(p.SET.read_text())
        self.assertEqual({k: len(v) for k, v in plan["packages"].items()}, {"known": 10, "recent": 10, "clean": 10})
        rows = [tuple(r) for v in plan["packages"].values() for r in v]
        self.assertEqual(len(set(rows)), 30)
        keys = [s["key"] for s in plan["servers"] + plan["reserves"]]
        self.assertEqual((len(plan["servers"]), len(set(keys))), (5, len(keys)))

    def run_all(self, clients, official):
        with tempfile.TemporaryDirectory() as t:
            return p.main(lambda url: clients.pop(0), official, Path(t), 0)

    def test_reserve_replaces_only_unusable(self):
        clean = {tuple(r) for r in json.loads(p.SET.read_text())["packages"]["clean"]}

        def official(*r):
            return set() if r in clean else {A}
        paid = Client('{"x402Version":1}')
        r = self.run_all([Client(A), paid, *(Client("none") for _ in range(4))], official)
        self.assertEqual([s["status"] == "getest" for s in r["servers"]], [True, False, True, True, True, True])
        self.assertEqual(paid.calls, 4)
        self.assertEqual(r["servers"][0]["summary"]["known"], {"lek gemeld": 10})
        self.assertEqual(r["servers"][2]["summary"]["recent"], {"niets gemeld": 10})

    def test_changed_registry_drops_the_item_for_everyone(self):
        r = self.run_all([Client(A) for _ in range(5)], lambda *a: {A})
        self.assertEqual((len(r["items"]), len(r["dropped"])), (20, 10))
