import json
import unittest
import inventory as inv


def entry(url, status="active", latest=True, kind="streamable-http", **remote):
    return {"server": {"name": "a/b", "title": "T\n\x1b[31m<b>", "remotes": [{"type": kind, "url": url, **remote}]},
            "_meta": {inv.OFFICIAL: {"status": status, "isLatest": latest}}}


class Inventory(unittest.TestCase):
    def test_candidates(self):
        got = inv.candidates([
            entry("https://a.example/mcp"), entry("https://a.example/mcp/"), entry("http://b.example/mcp"),
            entry("https://c.example/sse", kind="sse"), entry("https://d.example/mcp", status="deleted"),
            entry("https://e.example/mcp", latest=False), entry("https://f.example/{tenant}/mcp"),
            entry("https://g.example/mcp", headers=[{"name": "X", "isRequired": True}])])
        self.assertEqual([c["url"] for c in got], ["https://a.example/mcp", "https://f.example/{tenant}/mcp", "https://g.example/mcp"])
        self.assertEqual([c["needs_key"] for c in got], [False, True, True])
        self.assertNotIn("\n", got[0]["title"])
        self.assertNotIn("\x1b", got[0]["title"])

    def test_private_hosts_are_refused(self):
        for url in ("https://127.0.0.1/mcp", "https://169.254.169.254/", "https://10.0.0.1/", "https://[::1]/", "https://user@example.com/", "https://1.1.1.1:8443/"):
            self.assertFalse(inv.public_host(url), url)

    def test_reply(self):
        m = {"jsonrpc": "2.0", "id": 2, "result": {"tools": []}}
        self.assertEqual(inv.reply(json.dumps(m).encode(), False, 2), m)
        self.assertEqual(inv.reply(b"event: message\r\ndata: " + json.dumps(m).encode() + b"\r\n\r\n", True, 2), m)
        self.assertIsNone(inv.reply(b"<html>", False, 2))

    def test_host_limit(self):
        chosen, skipped = inv.select([{"url": f"https://x.example/{i}"} for i in range(9)] + [{"url": "https://y.example/"}])
        self.assertEqual(([len(g) for g in chosen], skipped), ([5, 1], 4))

    def test_never_calls_a_tool(self):
        self.assertNotIn("tools/" + "call", (inv.ROOT / "scripts/inventory.py").read_text())
