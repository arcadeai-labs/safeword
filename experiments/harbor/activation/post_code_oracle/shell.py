"""MCP stdio terminal server for post-code feature-module review."""

import json
import sys
from pathlib import Path

from activation.post_code_oracle.box import checkout, workspace_state
from activation.unaided.box import run
from activation.unaided.shell import TOOL


def serve(case: str, log: Path):
    with checkout(case) as box:
        initial_prod = workspace_state(box)["prod_state"]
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
                snap = workspace_state(box)
                result["files"] = snap["files"]
                result["dirty_prod"] = snap["prod_state"] != initial_prod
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
