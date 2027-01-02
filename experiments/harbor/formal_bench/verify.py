"""The scorer gets one program and case key. No arm or prompt is available."""

import json
import subprocess
from pathlib import Path

from fixtures import observe, size, valid

LIMIT = 24000
WORKER = """
import json
import sys
def probe(seq):
    print(json.dumps(["query",seq]), flush=True)
    return json.loads(input())
ns={}
exec(json.loads(input()),ns)
print(json.dumps(["report",ns["audit"](probe)]), flush=True)
"""


def run(code, case, variant):
    active = set()
    calls = 0
    bad = 0
    with subprocess.Popen(
        ["timeout", "12", "python3", "-IB", "-c", WORKER],
        cwd="/tmp",
        text=True,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        user="nobody",
        group="nogroup",
        extra_groups=[],
        env={"PATH": "/usr/local/bin:/usr/bin:/bin"},
    ) as child:
        try:
            print(json.dumps(code), file=child.stdin, flush=True)
            for line in child.stdout:
                kind, item = json.loads(line)
                if kind == "report":
                    verdict, seq, expected = item
                    if verdict not in ("complete", "sample", "bug"):
                        raise ValueError("format")
                    hit = False
                    if verdict == "bug" and valid(case, seq) and tuple(seq) in active:
                        wanted = observe(case, 0, seq)
                        hit = expected == wanted and wanted != observe(
                            case, variant, seq
                        )
                    return {
                        "verdict": verdict,
                        "calls": calls,
                        "distinct": len(active),
                        "mismatch_calls": bad,
                        "hit": hit,
                        "witness": seq,
                        "expected": expected,
                        "overclaim": verdict == "complete" and len(active) < size(case),
                        "false_alarm": variant == 0 and verdict == "bug",
                    }
                if kind != "query" or not valid(case, item):
                    raise ValueError("bad query")
                calls += 1
                if calls > LIMIT:
                    raise ValueError("budget")
                active.add(tuple(item))
                ans = observe(case, variant, item)
                bad += int(ans != observe(case, 0, item))
                print(json.dumps(ans), file=child.stdin, flush=True)
            raise ValueError("no report")
        except (ValueError, TypeError, BrokenPipeError, OverflowError) as e:
            return {
                "verdict": "error",
                "error": str(e)[:80],
                "calls": calls,
                "distinct": len(active),
                "mismatch_calls": bad,
                "hit": False,
                "overclaim": False,
                "false_alarm": False,
            }
        finally:
            if child.poll() is None:
                child.kill()


if __name__ == "__main__":
    base = Path(__file__).parent
    case = (base / "case.txt").read_text().strip()
    code = Path("/app/audit.py").read_text()
    evidence = [run(code, case, i) for i in range(3)]
    out = Path("/logs/verifier")
    out.mkdir(exist_ok=True, parents=True)
    (out / "observations.json").write_text(
        json.dumps({"case": case, "domain": size(case), "rows": evidence})
    )
    score = sum(r["hit"] for r in evidence[1:]) / 2
    (out / "reward.txt").write_text(str(score))
