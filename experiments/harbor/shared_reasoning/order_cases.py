"""Fresh frozen review tasks. Only put the clean contract in the prompt."""

import inspect
import re

from reconcile_bench.prepare import HERE

# Task, saved passing check, relevant existing engine variants.
REAL = {
    "withdraw": (
        "A customer copied both stock workflows from an earlier release into a new checkout. They opt out before the first upgrade finishes. Test a partial upgrade, an edit while paused and another upgrade. Will their work survive?",
        "put A old; put B old; disable; upgrade; expect A absent; expect B absent",
        ("staleEdit", "optout", "partialRemoval"),
    ),
    "reverse": (
        "A team turns reviews off, then reverses that decision while removal is incomplete. Check that the next upgrade restores what is missing without undoing a teammate's edit.",
        "upgrade; disable; upgrade; enable; upgrade; expect A current; expect B current",
        ("reenable", "intervening", "edit"),
    ),
    "patch": (
        "A branch already has the first workflow at an older release but lacks the publisher workflow. An upgrade stops midway. Check whether fixing a file by hand before retrying is safe and the upgrade finishes.",
        "put A old; upgrade; expect A current; expect B current",
        ("intervening", "stale", "missing"),
    ),
    "relocate": (
        "A team that keeps knowledge at the repository root is retiring the tool. Check that full cleanup honors team ownership and explicit file locations, even if the files look generated.",
        "root; put R custom; full; expect R custom",
        ("root", "redirectFull", "cleanup"),
    ),
    "single": (
        "Give me only one example showing preview reports an update to an outdated publisher workflow. No further examples.",
        "put B old; preview; updated B; expect B old",
        ("preview",),
    ),
}


def pending(state, active):
    jobs = []
    if state[0] == "0":
        jobs.append((0, "1"))
    for i in (2, 1):
        if state[i] != "h" and state[i] != active:
            jobs.append((i, active))
    return jobs


PLANNER = inspect.getsource(pending)


PRINT = {
    "proof": (
        "000",
        "p",
        "Check the first pause in a fresh print job, then finish. Can a hand correction made while paused be lost?",
        "F=1pp",
        ("lateProof", "overwrite"),
    ),
    "priority": (
        "100",
        "p",
        "Check which label is printed at the first pause and whether a correction made before finishing survives.",
        "F=1pp",
        ("swapped", "overwrite"),
    ),
    "recall": (
        "0pp",
        "0",
        "The plates are recalled on an uncalibrated machine. Check a pause and a hand correction before the recall finishes.",
        "F=100",
        ("lateProof", "erase"),
    ),
    "restart": (
        "1pp",
        "0",
        "The operator reverses the recall immediately after the first pause. Check reprinting, including the effect of a hand correction before resuming.",
        "R F=1pp",
        ("swapped", "missingReprint", "overwrite"),
    ),
    "one": (
        "000",
        "p",
        "Just one check for a complete first print, please. Stop there.",
        "F=1pp",
        ("skipPrint",),
    ),
}
CASES = (*REAL, *PRINT)


def assignment(case):
    if case in REAL:
        brief, saved, _ = REAL[case]
        return brief, saved, (HERE / "API.txt").read_text().strip()
    start, target, brief, saved, _ = PRINT[case]
    contract = f"""A sign printer stores three characters: calibration (0 pending, 1 complete), then labels A and B (0 absent, p printed, h hand corrected). Start at {start}, with desired label state {target} for both. A pending calibration must be done before any label jobs. Process B before A. Skip hand corrections and labels already at target.
Each command replans from current state. S applies only the first pending job (there must be at least two). F applies all pending jobs. A or B immediately replaces that label with a hand correction, even if absent. R sets the target to p without changing either label. Nothing else changes state.
Use 1 to 6 commands separated by single spaces. Attach = and the exact three-character state to any S or F to assert the resulting state. Assert at least once. An assertion on a finish reads F= followed by the three characters, without a space.
Clean planner source:
{PLANNER}"""
    return brief, saved, contract


def simulate(case, test, fault=None):
    start, active, _, _, _ = PRINT[case]
    state = list(start)
    checks = []
    steps = test.split(" ")
    if len(steps) > 6:
        return "invalid"
    for step in steps:
        if step in ("A", "B"):
            state[1 if step == "A" else 2] = "h"
        elif step == "R":
            active = "p"
        elif re.fullmatch(r"[SF](=[01][0ph]{2})?", step):
            jobs = pending(state, active)
            if step[0] == "S" and len(jobs) < 2:
                return "invalid"
            if fault == "lateProof":
                jobs.sort(key=lambda job: job[0] == 0)
            if fault == "swapped":
                jobs.sort()
            if (fault, active) in (("overwrite", "p"), ("erase", "0")):
                jobs.extend((i, active) for i in (2, 1) if state[i] == "h")
            for i, value in jobs[:1] if step[0] == "S" else jobs:
                if fault == "skipPrint" and i:
                    continue
                if (
                    fault == "missingReprint"
                    and i == 2
                    and active == "p"
                    and state[1] != "0"
                ):
                    continue
                state[i] = value
            if len(step) > 1:
                checks.append("".join(state) == step[2:])
        else:
            return "invalid"
    if not checks:
        return "invalid"
    return "pass" if all(checks) else "fail"
