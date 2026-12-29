#!/usr/bin/env python3
"""Minimal MCP Streamable HTTP client for probing public servers (read-only)."""
import json, time, sys
import requests

PROTO = "2025-06-18"
UA = "mcp-trust-pilot/0.1 (read-only probe)"

def parse_body(resp):
    ct = resp.headers.get("content-type", "")
    # Event streams and JSON are UTF-8. Without a charset header requests would guess Latin-1.
    text = resp.content.decode("utf-8", "replace")
    if "text/event-stream" in ct:
        msgs = []
        data_lines = []
        for line in text.splitlines() + [""]:
            if line.startswith("data:"):
                data_lines.append(line[5:].lstrip())
            elif line.strip() == "":
                if data_lines:
                    try:
                        msgs.append(json.loads("\n".join(data_lines)))
                    except Exception:
                        pass
                    data_lines = []
        return msgs
    if not text.strip():
        return []
    try:
        j = resp.json()
        return j if isinstance(j, list) else [j]
    except Exception:
        return [{"_unparsed": text[:500]}]

class MCP:
    def __init__(self, url, timeout=40):
        self.url = url
        self.timeout = timeout
        self.session_id = None
        self.proto = None
        self.s = requests.Session()

    def headers(self):
        h = {"Content-Type": "application/json",
             "Accept": "application/json, text/event-stream",
             "User-Agent": UA}
        if self.session_id:
            h["Mcp-Session-Id"] = self.session_id
        if self.proto:
            h["MCP-Protocol-Version"] = self.proto
        return h

    def rpc(self, method, params=None, id_=1, notify=False):
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notify:
            body["id"] = id_
        t0 = time.perf_counter()
        try:
            r = self.s.post(self.url, json=body, headers=self.headers(), timeout=self.timeout, allow_redirects=False)
        except Exception as e:
            return {"error": f"{type(e).__name__}: {e}", "ms": round((time.perf_counter()-t0)*1000)}
        ms = round((time.perf_counter()-t0)*1000)
        if r.headers.get("mcp-session-id"):
            self.session_id = r.headers.get("mcp-session-id")
        msgs = parse_body(r)
        match = None
        for m in msgs:
            if isinstance(m, dict) and m.get("id") == id_:
                match = m
        if isinstance(match, dict) and "result" in match:
            result = match["result"]
            if not isinstance(result, dict):
                match = None
            elif method == "initialize" and not isinstance(result.get("protocolVersion"), str):
                match = None
            elif method == "tools/list" and (
                not isinstance(result.get("tools"), list) or
                not all(isinstance(t, dict) and isinstance(t.get("name"), str) for t in result["tools"])
            ):
                match = None
        return {"status": r.status_code, "ms": ms, "msg": match, "final_url": r.url,
                "ctype": r.headers.get("content-type"), "www_auth": r.headers.get("www-authenticate")}

    def initialize(self):
        res = self.rpc("initialize", {"protocolVersion": PROTO, "capabilities": {},
                                      "clientInfo": {"name": "mcp-trust-pilot", "version": "0.1"}}, id_=1)
        m = res.get("msg") or {}
        if isinstance(m, dict) and isinstance(m.get("result"), dict):
            self.proto = m["result"].get("protocolVersion") or PROTO
            self.rpc("notifications/initialized", notify=True)
        return res

    def list_tools(self):
        tools = []
        cursor = None
        pages = []
        for i in range(20):
            params = {"cursor": cursor} if cursor else {}
            res = self.rpc("tools/list", params, id_=10+i)
            pages.append(res)
            m = res.get("msg") or {}
            if not isinstance(m, dict) or not isinstance(m.get("result"), dict):
                break
            tools += m["result"].get("tools", [])
            cursor = m["result"].get("nextCursor")
            if not cursor:
                break
        return tools, pages

    def call(self, name, args, id_=100):
        return self.rpc("tools/call", {"name": name, "arguments": args}, id_=id_)

def result_text(msg):
    if not isinstance(msg, dict):
        return ""
    if "error" in msg:
        return "RPC_ERROR: " + json.dumps(msg["error"], ensure_ascii=False)
    res = msg.get("result", {})
    if not isinstance(res, dict):
        return ""
    parts = []
    for c in res.get("content", []) or []:
        if isinstance(c, dict):
            if c.get("type") == "text":
                parts.append(c.get("text", ""))
            else:
                parts.append(json.dumps(c, ensure_ascii=False))
    if "structuredContent" in res:
        parts.append("[structuredContent] " + json.dumps(res["structuredContent"], ensure_ascii=False))
    txt = "\n".join(parts)
    if res.get("isError"):
        txt = "TOOL_ISERROR: " + txt
    return txt
