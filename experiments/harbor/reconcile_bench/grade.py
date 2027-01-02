"""Score only concrete assertions over the production engine. No author code runs."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def grade(base, keys, tests):
    assert 1 <= len(tests) <= 6
    with TemporaryDirectory() as tmp:
        input_file = Path(tmp) / "input.json"
        input_file.write_text(json.dumps(tests))

        def run(key):
            return json.loads(
                subprocess.check_output(
                    ["bun", base / "dist" / (key + ".js"), input_file], timeout=10
                )
            )

        clean = run("clean")
        assert len(clean) == len(tests)
        evidence = {"clean": clean, "faults": {}}
        for key in keys:
            results = run(key)
            assert len(results) == len(clean)
            catches = [
                i
                for i, (c, r) in enumerate(zip(clean, results))
                if c["status"] == "pass" and r["status"] == "fail"
            ]
            evidence["faults"][key] = {"rows": results, "caught": catches}
        return evidence


if __name__ == "__main__":
    base = Path(sys.argv[1])
    keys = json.loads((base / "keys.json").read_text())
    tests = json.loads(Path("/app/answer.json").read_text())["tests"]
    evidence = grade(base, keys, tests)
    out = Path("/logs/verifier")
    (out / "observations.json").write_text(json.dumps(evidence))
    (out / "reward.txt").write_text(
        str(sum(bool(x["caught"]) for x in evidence["faults"].values()) / len(keys))
    )
