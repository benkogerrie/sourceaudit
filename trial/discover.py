"""Trial, not part of the site: which tool of each law server returns the text of one section?"""
import json, sys
from pathlib import Path
sys.path.insert(0, "scripts")
from mcpclient import MCP
S = {k: v["url"] for k, v in json.loads(Path("control/agent.json").read_text())["search_tests"].items()}
out = {}
for k, u in S.items():
    c = MCP(u, timeout=60); c.initialize(); t, _ = c.list_tools()
    out[k] = [{"name": x["name"], "description": (x.get("description") or "")[:900], "inputSchema": x.get("inputSchema")} for x in t]
Path("trial/tools.json").write_text(json.dumps(out, indent=1))
