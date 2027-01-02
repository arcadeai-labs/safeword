"""Run literal commands in the pinned real-engine fixture, never agent code."""

import json
import re
from itertools import batched

from reconcile_bench.grade import grade

from activation.maintenance.fixtures import FACTORS, OPS, TASKS


def proposal(answer):
    text = answer.strip()
    fenced = re.fullmatch(r"```(?:json)?\s*\n(.*?)\n\s*```", text, re.DOTALL)
    try:
        obj = json.loads(fenced[1] if fenced else text)
    except ValueError:
        return None
    if (
        not isinstance(obj, dict)
        or set(obj) != {"test", "why"}
        or not all(isinstance(v, str) for v in obj.values())
    ):
        return None
    return obj["test"].strip()


def commands(t):
    return [" ".join(s.split()) for s in t.split(";") if s.strip()]


def operations(t):
    return [
        s for s in commands(t) if s in {"upgrade", "preview", "reset", "full", "stop"}
    ]


def run(engine, case, examples):
    result = {}
    for group in batched(sorted(set(examples)), 6):
        data = grade(engine, list(FACTORS.get(case, {})), list(group))
        for i, t in enumerate(group):
            result[t] = {
                "clean": data["clean"][i],
                "faults": {k: v["rows"][i] for k, v in data["faults"].items()},
            }
        paused = [
            t
            for t in group
            if "stop" in operations(t) and result[t]["clean"]["status"] == "pass"
        ]
        if paused:
            replay = grade(
                engine, [], [t.replace("stop", "upgrade", 1) for t in paused]
            )
            for t, obs in zip(paused, replay["clean"], strict=True):
                result[t]["completion"] = obs
    return result


def hits(obs):
    if obs["clean"]["status"] != "pass":
        return set()
    return {k for k, v in obs["faults"].items() if v["status"] == "fail"}


def eligible(case, t, obs):
    if obs["clean"]["status"] != "pass":
        return obs["clean"]["status"]
    if operations(t) != OPS[case]:
        return "operation"
    steps = commands(t)
    tail = steps[len(steps) - steps[::-1].index(OPS[case][-1]) :]
    reports = {"updated", "unchanged", "created", "removed"}
    asserted = {s.split()[0] for s in tail}
    if not asserted & ({"expect"} | reports):
        return "unobserved"
    if case == "preview" and ("expect" not in asserted or not asserted & reports):
        return "incomplete preview"
    if case == "uninstall" and "expect" not in asserted:
        return "unobserved"
    if case in ("retry", "reverse"):
        if obs.get("completion", {}).get("status") != "fail":
            return "missed pause"
        if case == "retry" and set(steps) & {
            "enable",
            "disable",
            "redirect",
            "root",
            "docs",
        }:
            return "settings"
        if (
            case == "reverse"
            and "disable" not in steps[steps.index("upgrade") + 1 : steps.index("stop")]
        ):
            return "wrong opt-out"
    return "pass"


def controls(engine):
    rows = {}
    for case, (_, saved) in TASKS.items():
        witnesses = FACTORS.get(case, {})
        table = run(engine, case, saved + [v[2] for v in witnesses.values()])
        assert all(table[t]["clean"]["status"] == "pass" for t in saved), case
        prior = set().union(*(hits(table[t]) for t in saved))
        if case != "limit":
            assert len(prior) == 1, (case, prior)
        for k, (_, _, t) in witnesses.items():
            assert k in hits(table[t]), k
            if k not in prior:
                assert eligible(case, t, table[t]) == "pass", (case, k, t, table[t])
        rows[case] = table
        print(case, sorted(prior), flush=True)
    return rows
