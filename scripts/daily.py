"""Validate the completed pilot before updating either data file."""
import json
from datetime import datetime, timezone
from pathlib import Path
from jsonschema import validate
from pilot import SERVERS, UNREACHABLE_CANDIDATES

number = {"type": "integer", "minimum": 0}
string = {"type": "string", "minLength": 1}
boolean = {"type": "boolean"}


def record(**fields):
    return {"type": "object", "required": list(fields), "properties": fields}


def array(item):
    return {"type": "array", "items": item}


call = record(id=string, tool=string, args={"type": "object"}, expected=string,
              http_status={"type": "integer", "minimum": 200, "maximum": 299},
              latency_ms=number, transport_error={"type": "null"}, rpc_error=boolean,
              tool_is_error=boolean, response_chars=number, response_tokens_est=number,
              response_text={"type": "string"}, auto_label=string)
server = record(key=string, name=string, category=string, url=string,
                initialize=record(ok={"const": True}, latency_ms=number, protocol=string),
                tools_list=record(tool_count=number, tool_names=array(string),
                                  schema_chars=number, schema_tokens_est=number, latency_ms=number),
                calls=array(call))
limited = record(url=string, initialize_ok=boolean, latency_ms=number,
                 http_status={"type": ["integer", "null"]},
                 transport_error={"type": ["string", "null"]},
                 www_authenticate={"type": ["string", "null"]})
schema = record(started_at=string, finished_at=string, ground_truth={"type": "object"},
                servers=array(server), unreachable_or_limited=array(limited),
                followup_checks={"const": []})


def publish(data, root):
    validate(data, schema)
    start, end = [datetime.fromisoformat(data[k]) for k in ("started_at", "finished_at")]
    if not start.tzinfo or not end.tzinfo or end < start or not data["servers"]:
        raise ValueError("Invalid run window or no completed audits")
    expected = {s["url"]: s for s in SERVERS}
    rows = data["servers"] + data["unreachable_or_limited"]
    if sorted(r["url"] for r in rows) != sorted([*expected, *UNREACHABLE_CANDIDATES]):
        raise ValueError("Incomplete endpoint coverage")
    for row in rows:
        spec = expected.get(row["url"])
        if spec and row.get("key") != spec["key"]:
            raise ValueError("Endpoint identity mismatch")
        if "calls" in row:
            if [c["id"] for c in row["calls"]] != [c["id"] for c in spec["calls"]]:
                raise ValueError("Incomplete calls")
    date = start.astimezone(timezone.utc).date().isoformat()
    path = root / "history" / f"{date}.json"
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=1) + "\n"
    path.parent.mkdir(exist_ok=True)
    path.write_text(payload)
    (root / "latest.json").write_text(json.dumps({"snapshot": f"history/{date}.json"}) + "\n")


if __name__ == "__main__":
    publish(json.loads(Path("results.json").read_text()), Path("data"))
