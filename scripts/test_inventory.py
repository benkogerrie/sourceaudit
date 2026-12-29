import http.server
import json
import socket
import threading
import time
import unittest
from unittest import mock
import requests
import urllib3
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

    def test_private_addresses_are_refused_at_connect_time(self):
        for host in ("127.0.0.1", "169.254.169.254", "10.0.0.1", "::1"):
            with self.assertRaises(socket.gaierror):
                inv.public_only(host, 443)
        answers = iter([[(2, 1, 6, "", ("93.184.216.34", 443))], [(2, 1, 6, "", ("127.0.0.1", 443))]])
        with mock.patch.object(inv, "_resolve", lambda *a, **k: next(answers)):
            self.assertTrue(inv.public_only("rebind.example", 443))
            with self.assertRaises(socket.gaierror):
                inv.public_only("rebind.example", 443)
        self.assertFalse(inv.public_host("https://user@example.com/"))
        self.assertFalse(inv.public_host("https://example.com:8443/"))

    def test_guard_is_used_by_the_http_client(self):
        with mock.patch.object(socket, "getaddrinfo", inv.public_only):
            with self.assertRaises(requests.RequestException):
                requests.get("http://127.0.0.1:9/", timeout=2)

    def test_hostile_servers(self):
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                try:
                    if self.path == "/headers":
                        self.wfile.write(b"HTTP/1.1 200 OK\r\nX-Slow: ")
                        while True:
                            self.wfile.write(b"a")
                            time.sleep(0.1)
                    self.send_response(200)
                    self.end_headers()
                    while self.path == "/body":
                        self.wfile.write(b" ")
                        time.sleep(0.1)
                    self.wfile.write(b"[" * 200_001)
                except OSError:
                    pass

            def log_message(self, *a):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with mock.patch.object(urllib3.util.connection, "create_connection", inv.tracked_connection):
            for path in ("/headers", "/body", "/nested"):
                started = time.monotonic()
                try:
                    got = inv.post(requests.Session(), f"http://127.0.0.1:{server.server_port}{path}", {"id": 1}, {}, seconds=1)[2]
                except (requests.RequestException, urllib3.exceptions.HTTPError, OSError):
                    got = None
                self.assertIsNone(got, path)
                self.assertLess(time.monotonic() - started, 3, path)
        server.shutdown()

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
