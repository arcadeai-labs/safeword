"""Serve one isolated Python checker tool. Only the selected black box enters Docker."""

import json
import subprocess
import sys
from pathlib import Path

from activation.live.cases import table

IMAGE = "safeword-harbor-intake:2.1.330-0.172.0"
SCRIPT = r"""
import contextlib, io, json, random, sys, traceback
random.seed(1)
rows, code = json.load(sys.stdin)
seen = []
def probe(key):
    if len(seen) >= 20000:
        raise ValueError('20000 probe calls per run')
    if key not in rows:
        raise ValueError('outside domain: ' + repr(key))
    seen.append(key)
    value = rows[key]
    return tuple(value) if isinstance(value, list) else value
out = io.StringIO()
ok = True
with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
    try:
        exec(code,dict(probe=probe))
    except BaseException:
        ok = False
        traceback.print_exc(limit=3)
print(json.dumps(dict(ok=ok,output=out.getvalue()[:2400],seen=seen)))
"""


def execute(rows, code):
    cmd = [
        "docker",
        "run",
        "-i",
        "--rm",
        "--init",
        "--network",
        "none",
        "--read-only",
        "--pids-limit",
        "32",
        "--memory",
        "256m",
        "--user",
        "65534:65534",
        "--entrypoint",
        "timeout",
        IMAGE,
        "6",
        "python3",
        "-I",
        "-B",
        "-c",
        SCRIPT,
    ]
    result = subprocess.run(
        cmd,
        input=json.dumps([rows, code]),
        capture_output=True,
        text=True,
        timeout=25,
        check=False,
    )
    if result.returncode:
        return {"ok": False, "output": "Container failed or timed out", "seen": []}
    return json.loads(result.stdout)


TOOL = {
    "name": "python",
    "description": "Run a Python 3.11 script in an isolated offline process. probe(key) is predefined. Use print to see results. Up to 20000 probes per run, 2400 output characters. Each run starts fresh.",
    "inputSchema": {
        "type": "object",
        "properties": {"code": {"type": "string"}},
        "required": ["code"],
    },
}


def serve(rows, log, tool):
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
            response["result"] = {"tools": [tool]}
        elif method == "tools/call" and req["params"]["name"] == "python":
            code = req["params"]["arguments"]["code"]
            run = execute(rows, code)
            with log.open("a") as f:
                print(json.dumps(dict(code=code, **run)), file=f)
            message = (
                f"{len(run['seen'])} probes, {len(set(run['seen']))} distinct.\n"
                + run["output"]
            )
            response["result"] = {
                "content": [{"type": "text", "text": message}],
                "isError": not run["ok"],
            }
        elif method == "ping":
            response["result"] = {}
        else:
            response["error"] = {"code": -32601, "message": "Unknown method"}
        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    serve(table(sys.argv[1]), Path(sys.argv[2]), TOOL)
