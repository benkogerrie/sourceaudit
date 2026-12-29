import hashlib
import json
import tempfile
import unittest
from pathlib import Path
import search_test as st

S = {"test": {"url": "https://x.example/mcp", "search_tool": "law_search", "get_tool": "law_get_section", "get_argument": "citation", "get_path": "result.heading"}}
QUESTIONS = [{"input": "17 U.S.C. 107", "question": "May I quote?", "made_up": False, "accepted": True},
             {"input": "5 U.S.C. 552a", "question": "Who keeps my file?", "made_up": False, "accepted": True},
             {"input": "17 U.S.C. 9999", "question": None, "made_up": True, "accepted": True}]


def reply(data):
    return {"status": 200, "msg": {"result": {"structuredContent": data}}}


class Client:
    proto = "x"

    def __init__(self, search, schema=None):
        self.search, self.calls = search, []
        self.schema = schema or {"properties": {"query": {"type": "string"}, "limit": {}}, "required": ["query"]}

    def initialize(self):
        pass

    def list_tools(self):
        return [{"name": "law_search", "inputSchema": self.schema}], []

    def call(self, name, args):
        self.calls.append((name, args))
        return self.search if name == "law_search" else {"status": 200, "msg": {"result": {"isError": True, "content": []}}}


def hits(*c):
    return reply({"notice": "x", "results": [{"citation": x} for x in c]})


class Search(unittest.TestCase):
    def outcomes(self, search, **kw):
        status, _, items, _ = st.test(S, QUESTIONS, Client(search, **kw), 0)
        return status, [i["outcome"] for i in items]

    def test_ranks(self):
        found = hits("Cal. Civ. Code § 1", "17 U.S.C. § 107(1)", "17 U.S.C. § 107", "5 U.S.C. § 552a")
        self.assertEqual(self.outcomes(found), ("getest", ["bovenaan", "lager", "terecht niets"]))
        self.assertEqual(self.outcomes(hits("5 U.S.C. § 552")), ("getest", ["gemist", "gemist", "terecht niets"]))
        self.assertEqual(self.outcomes(reply({"results": []})), ("getest", ["gemist", "gemist", "terecht niets"]))

    def test_letters_belong_to_the_section(self):
        found = st.citations(hits("17 U.S.C. § 121A", "17 U.S.C. § 121", "5 U.S.C. § 552a(b)", "42 U.S.C. § 300aa-1")["msg"])
        self.assertEqual(found, ["17 U.S.C. 121A", "17 U.S.C. 121", "5 U.S.C. 552a", "42 U.S.C. 300aa-1"])

    def test_scope_is_sent_only_if_the_server_knows_it(self):
        scoped = {"test": S["test"] | {"search_extra": {"sources": "us"}}}
        client = Client(hits())
        self.assertEqual((st.test(scoped, QUESTIONS, client, 0)[0], client.calls), ("onleesbaar", []))
        client = Client(hits(), {"properties": {"q": {}, "sources": {}}, "required": ["q"]})
        st.test(scoped, QUESTIONS, client, 0)
        self.assertEqual(client.calls[0], ("law_search", {"q": "May I quote?", "sources": "us"}))

    def test_our_problem_is_not_their_score(self):
        for bad in (reply({"results": [{"name": "x"}]}), reply({"text": "x"}), {"status": 500, "msg": None}, {"error": "timeout"}):
            self.assertEqual(self.outcomes(bad)[0], "onleesbaar")
        client = Client(hits(), {"properties": {"query": {}, "place": {}}, "required": ["query", "place"]})
        self.assertEqual((st.test(S, QUESTIONS, client, 0)[0], client.calls), ("onleesbaar", []))

    def test_only_reviewed_lists(self):
        with tempfile.TemporaryDirectory() as t:
            folder = Path(t)
            for d in ("runs", "reviews"):
                (folder / d).mkdir()
            run = folder / "runs/a-groundrules.json"
            run.write_text(json.dumps({"server": "groundrules", "questions": QUESTIONS}))
            self.assertIsNone(st.reviewed(run, folder))
            with self.assertRaises(SystemExit):
                st.main(folder, lambda url: self.fail("must not connect"))
            good = {"reviewed_by": "Claude", "run_sha256": hashlib.sha256(run.read_bytes()).hexdigest(), "removed": {"5 U.S.C. 552a": "vague"}}

            def review(**kw):
                (folder / "reviews" / run.name).write_text(json.dumps(good | kw))
                return st.reviewed(run, folder)
            self.assertEqual([q["input"] for q in review()], ["17 U.S.C. 107", "17 U.S.C. 9999"])
            for kw in ({"reviewed_by": "DeepSeek"}, {"run_sha256": "0"}, {"removed": {"1 U.S.C. 1": "x"}}):
                with self.assertRaises(ValueError):
                    review(**kw)
