"""monoCut MCP bridge over stdio. Agent proposals require editor review."""
import json
import sys
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

SESSION = Path.home() / ".monocut" / "session.json"
TOOLS = [
    {"name": "inspect_edit", "description": "Read the shared monoCut timeline snapshot.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "propose_edit", "description": "Offer one timeline batch for human review. "
     "Use clipId on every command. trim has inMs/outMs, split has offsetMs/rightClipId, "
     "duplicate has newClipId, setMute has muted, move has index, remove has no other arguments.",
     "inputSchema": {"type": "object", "required": ["projectId", "baseRevision", "requestId", "commands"],
                     "properties": {"projectId": {"type": "string"}, "baseRevision": {"type": "integer"},
                                    "requestId": {"type": "string"}, "commands": {"type": "array",
                                    "items": {"type": "object", "required": ["op", "clipId"]}}}}},
]


def call(name, args):
    config = json.loads(SESSION.read_text())
    if name == "inspect_edit":
        action, data = "context", {}
    elif name == "propose_edit":
        action, data = "offer", dict(args, apiVersion=1)
    else:
        raise ValueError("Unknown tool")
    req = Request(config["origin"] + "/local/agent/" + action,
                  data=json.dumps(data).encode(), headers={"X-MonoCut": config["token"]})
    with urlopen(req, timeout=5) as response:
        return response.read().decode()


def handle(message):
    method = message["method"]
    if method == "initialize":
        return {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}},
                "serverInfo": {"name": "monoCut", "version": "1.0.0"}}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        params = message["params"]
        try:
            text = call(params["name"], params.get("arguments", {}))
            error = False
        except Exception as exc:
            text = exc.read().decode() if isinstance(exc, HTTPError) else str(exc)
            error = True
        return {"content": [{"type": "text", "text": text}], "isError": error}
    if method == "ping":
        return {}
    raise KeyError(method)


if __name__ == "__main__":
    for line in sys.stdin:
        response = {"jsonrpc": "2.0", "id": None}
        try:
            message = json.loads(line)
            if "id" not in message:
                continue
            response["id"] = message["id"]
            response["result"] = handle(message)
        except (ValueError, KeyError, TypeError) as error:
            response["error"] = {"code": -32601, "message": str(error)}
        print(json.dumps(response), flush=True)
