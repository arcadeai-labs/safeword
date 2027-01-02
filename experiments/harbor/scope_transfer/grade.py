"""Grade literal test strings. Only the trusted fixture runs in the verifier."""

import json
from pathlib import Path

if __package__:
    from . import fixture
else:
    import fixture


def grade(case, tests, *, contract=fixture):
    assert 1 <= len(tests) <= 4

    def run(fault=None):
        if case == "d" and len(tests) != 1:
            return ["invalid"] * len(tests)
        return [contract.evaluate(case, test, fault) for test in tests]

    clean = run()
    faults = {}
    for key in contract.WITNESSES[case]:
        rows = run(key)
        caught = [
            i
            for i, pair in enumerate(zip(clean, rows, strict=True))
            if pair == ("pass", "fail")
        ]
        faults[key] = {"rows": rows, "caught": caught}
    return {"clean": clean, "faults": faults}


if __name__ == "__main__":
    case = Path("/tests/case.txt").read_text()
    tests = json.loads(Path("/app/answer.json").read_text())["tests"]
    outcome = grade(case, tests)
    faults = outcome["faults"]
    output = Path("/logs/verifier")
    (output / "observations.json").write_text(json.dumps(outcome))
    reward = sum(bool(v["caught"]) for v in faults.values()) / len(faults)
    (output / "reward.txt").write_text(str(reward))
