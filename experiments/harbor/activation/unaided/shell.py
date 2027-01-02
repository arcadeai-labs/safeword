"""Offer a generic terminal in a persistent offline checkout."""

import json
import sys
from pathlib import Path

from activation.unaided.box import files, project, run

TOOL = {
    "name": "terminal",
    "description": "Run a shell command in the repository. Use code for the sh command string. Working directory resets to /tmp/repo per call, files persist. git, grep, find, sed, cat, sh, Python, Node, Bun installed. No network. 18 seconds per command. Output limited to 6500 characters.",
    "inputSchema": {
        "type": "object",
        "properties": {"code": {"type": "string"}},
        "required": ["code"],
    },
}


def serve(case, log, *, checkout=project):
    with checkout(log.parents[1] / "source.tar", case) as box:
        for line in sys.stdin:
            req = json.loads(line)
            if "id" not in req:
                continue
            method = req["method"]
            response = {"jsonrpc": "2.0", "id": req["id"]}
            if method == "initialize":
                response["result"] = {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "lab", "version": "1.0"},
                }
            elif method == "tools/list":
                response["result"] = {"tools": [TOOL]}
            elif method == "tools/call" and req["params"]["name"] == "terminal":
                result = run(box, req["params"]["arguments"]["code"])
                result["files"] = files(box)
                with log.open("a") as f:
                    print(json.dumps(result), file=f)
                response["result"] = {
                    "content": [
                        {
                            "type": "text",
                            "text": f"Exit {result['status']}\n" + result["output"],
                        }
                    ]
                }
            elif method == "ping":
                response["result"] = {}
            else:
                response["error"] = {"code": -32601, "message": "Unknown method"}
            print(json.dumps(response), flush=True)


if __name__ == "__main__":
    serve(sys.argv[1], Path(sys.argv[2]))
