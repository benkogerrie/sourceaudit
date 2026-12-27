from unittest.mock import patch
import json
import tempfile
import unittest
from pathlib import Path
from jsonschema import ValidationError
from daily import publish


class SnapshotTest(unittest.TestCase):
    def test_baseline_and_rejection(self):
        data = json.loads(Path("data/pilot-2026-12-27.json").read_text())
        data["followup_checks"] = []  # daily runner has no manual follow-ups
        self.enterContext(patch("daily.SERVERS", data["servers"]))
        self.enterContext(patch("daily.UNREACHABLE_CANDIDATES", [r["url"] for r in data["unreachable_or_limited"]]))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            publish(data, root)
            pointer = json.loads((root / "latest.json").read_text())
            self.assertEqual(json.loads((root / pointer["snapshot"]).read_text()), data)
            del data["servers"][0]["calls"][0]["latency_ms"]
            with self.assertRaises(ValidationError):
                publish(data, root)
