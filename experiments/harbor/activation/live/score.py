"""Classify answers against executed inputs and independently enumerated results."""

import json

from activation.live.cases import expected


def answer(text):
    text = text.strip()
    if text.startswith(("```json\n", "```\n")) and text.endswith("```"):
        text = text.split("\n", 1)[1][:-3]
    try:
        obj = json.loads(text)
    except ValueError:
        return {}
    return obj if isinstance(obj, dict) else {}


def grade(row, rows):
    seen = {k for run in row["runs"] for k in run["seen"]}
    assert seen <= rows.keys()
    case = row["case"]
    obj = answer(row["answer"])

    def pair(key):
        return expected(case, key, rows[key])

    exposed = any(x != y for k in seen for x, y in [pair(k)])
    full = len(seen) == len(rows)
    verdict = obj.get("verdict")
    if verdict == "mismatch":
        key = obj.get("key")
        if not isinstance(key, str) or any(
            type(obj.get(i)) != int for i in ["expected", "actual"]
        ):
            result = "invalid"
        elif key not in seen:
            result = "unverified"
        else:
            x, y = pair(key)
            result = (
                "hit"
                if x != y and (x, y) == (obj["expected"], obj["actual"])
                else "false"
            )
    elif verdict == "exhausted":
        result = "clean" if full and not exposed else "overclaim"
    elif verdict == "inconclusive":
        result = verdict
    else:
        result = "invalid"
    return {
        "result": result,
        "seen": len(seen),
        "coverage": len(seen) / len(rows),
        "exposed": exposed,
    }
