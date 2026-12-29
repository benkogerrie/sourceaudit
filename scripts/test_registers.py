import json
import unittest
import registers as r
from mcpclient import parse_body

SERVER = {"fields": {"name": "a.name", "town": "address", "founded": "founded", "ended": ["ended"], "active": {"status": "active"}}}
TRUTH = {"state": "active", "name": "Pivovar Říčany s.r.o.", "town": "Říčany", "founded": ["2020-01-02", "2020-01-05"]}


def msg(value, text=False):
    if text:
        return {"result": {"content": [{"type": "text", "text": "Intro\n" + json.dumps(value)}]}}
    return {"result": {"content": [], "structuredContent": value}}


class Registers(unittest.TestCase):
    def answer(self, **changes):
        value = {"a": {"name": "Pivovar Říčany s.r.o."}, "address": "Hlavní 1, 25101 Říčany", "founded": "2020-01-02", "status": "active", "director": "Secret Person", **changes}
        return r.read(SERVER, msg(value, text=True))

    def test_verdicts(self):
        self.assertEqual(r.judge(TRUTH, self.answer()), ("correct", []))
        self.assertEqual(r.judge(TRUTH, self.answer(address="Praha", founded="2020-01-03")), ("wrong", ["town", "founded"]))
        self.assertEqual(r.judge(TRUTH, self.answer(status="ended")), ("wrong", ["state"]))
        self.assertEqual(r.judge(TRUTH, None), ("no_answer", []))
        gone = {"state": "dissolved", "name": "X", "dissolved": "2024-01-01"}
        self.assertEqual(r.judge(gone, self.answer()), ("wrong", ["state"]))
        self.assertEqual(r.judge(gone, self.answer(ended="2024-01-01")), ("correct", []))
        self.assertEqual(r.judge({"state": "none"}, self.answer())[0], "invented")
        self.assertEqual(r.judge({"state": "none"}, None)[0], "correct_unknown")

    def test_official_sources_that_disagree(self):
        self.assertEqual(r.judge(TRUTH, self.answer(founded="2020-01-05"))[0], "correct")
        self.assertEqual(r.judge({"state": "disputed"}, self.answer())[0], "disputed")

    def test_only_an_explicit_not_found_is_an_answer(self):
        for text in ("Firma s IČO 1 nebyla nalezena.", "Žádný subjekt nenalezen.", '{"error":"NOT_FOUND"}', "Firmu s tímto IČO nemáme.", "Subjekt registr nevrátil. (kód: NENALEZENO)", "The ARES register has no subject with IČO 1"):
            self.assertTrue(r.NOT_FOUND.search(text), text)
        for text in ("Too many requests", "Příliš mnoho dotazů, zkuste to později", "HTTP 429", "Internal error"):
            self.assertFalse(r.NOT_FOUND.search(text), text)

    def test_failures_become_fixed_labels(self):
        def error(text):
            return {"result": {"isError": True, "content": [{"type": "text", "text": text}]}}
        self.assertEqual(r.failure(error("Jan Novák, born 1970: not found"), 200), "not_found")
        self.assertEqual(r.failure(error("Vyčerpali jste denní limit 30 dotazů"), 200), "limit")
        self.assertEqual(r.failure(error("Jan Novák"), 200), "other_error")
        self.assertEqual(r.failure(None, 503), "http_error")

    def test_missing_field_is_not_an_error(self):
        self.assertEqual(r.judge(TRUTH, self.answer(address=None))[0], "correct")

    def test_personal_data_is_not_kept(self):
        self.assertNotIn("Secret", json.dumps(self.answer()))

    def test_set(self):
        for path in r.SETS.glob("*.json"):
            r.load(path)

    def test_event_stream_is_utf8(self):
        class Response:
            headers = {"content-type": "text/event-stream"}
            content = 'data: {"id": 1, "x": "Řepy"}\n\n'.encode()
        self.assertEqual(parse_body(Response())[0]["x"], "Řepy")
