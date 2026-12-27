import datetime
import unittest
from jsonschema import ValidationError
from registry import compile_registry, read_registry


class RegistryTests(unittest.TestCase):
    def test_week_boundaries(self):
        registry = read_registry()
        monday = datetime.date(2026, 12, 28)
        def plan(offset):
            return compile_registry(registry, monday + datetime.timedelta(days=offset))[0]
        first = plan(0)
        self.assertEqual(first, plan(6))
        for a,b in zip(first, plan(7)):
            fixed, rotating, unknown = a["calls"]
            self.assertEqual(fixed, b["calls"][0])
            self.assertNotEqual(rotating, b["calls"][1])
            self.assertTrue(unknown["check"]["unknown"])

    def test_invalid(self):
        for field in ("unknown", "rotating", "anchor"):
            data = read_registry()
            del data["servers"][0][field]
            with self.assertRaises(ValidationError):
                compile_registry(data, datetime.date.today())

    def test_auth_language_in_docs(self):
        from pilot import authentication_failure
        self.assertFalse(authentication_failure({"result": {}}, "HTTP 401 Unauthorized means authentication required"))
        self.assertTrue(authentication_failure({"error": {}}, "RPC_ERROR: Unauthorized"))
        self.assertTrue(authentication_failure({"result": {}}, "API key required."))
