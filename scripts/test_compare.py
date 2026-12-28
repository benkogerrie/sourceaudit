import json
import unittest
from unittest.mock import Mock
import requests
from compare import ROOT, SERVERS, links, measure, static_check
from pairs import plans


class Comparisons(unittest.TestCase):
    def test_coverage(self):
        rows = list(plans())
        ids = {p[0] for p in rows}
        self.assertEqual(len(ids), len(rows))
        docs = {k for k in SERVERS if k.startswith("docs_")}
        self.assertEqual(
            ids | docs, {p.stem for p in (ROOT / "data/comparisons").glob("*.json")}
        )
        for task, keys, expected, routes in rows:
            self.assertEqual(len(keys), 2)
            self.assertGreaterEqual(len(routes), 3)
            report = json.loads(
                (ROOT / "data/comparisons" / (task + ".json")).read_text()
            )
            self.assertEqual([x["query"] for x in report["cases"]], keys)
            self.assertEqual(len(report["sources"]), len(routes))
            if isinstance(expected, list):
                self.assertEqual([x["target"] for x in report["cases"]], expected)
            for name, operator, urls in routes:
                if operator:
                    self.assertEqual(len(urls), 2)
                    self.assertTrue(all(u.startswith("https://") for u in urls))
                else:
                    self.assertIn(name, SERVERS)

    def test_same_host_and_cutoff(self):
        host = "docs.agno.com"
        raw = "https://docs.agno.com.example.org/fake " + " ".join(
            f"https://{host}/{i}.md#title" for i in range(7)
        )
        self.assertEqual(links(raw, host, "", "service"), [f"/{i}" for i in range(5)])
        self.assertEqual(links(raw, host, "6", "sitemap"), ["/6"])

    def test_timeout_is_not_a_miss(self):
        failed = measure(
            Mock(side_effect=requests.Timeout()),
            lambda text: static_check(text, ["React"]),
        )
        self.assertEqual(failed["status"], "unavailable")
        self.assertNotIn("sha256", failed)
        self.assertFalse(static_check("React", ["react", "license"])[0])
