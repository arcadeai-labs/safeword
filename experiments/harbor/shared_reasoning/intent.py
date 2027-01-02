"""Check the requested behavior and the interruption on the same example."""

from collections import Counter

from shared_reasoning.order_cases import PRINT, REAL
from shared_reasoning.run_order import ARMS, REPEATS
from shared_reasoning.short import pairs

REQUIRED = {
    "withdraw": {"optout"},
    "reverse": {"reenable", "edit"},
    "patch": {"intervening"},
    "proof": {"overwrite"},
    "priority": {"overwrite"},
    "recall": {"erase"},
    "restart": {"overwrite"},
}


def preserves(case, test, detected):
    """Require a tested edit between the pause and the requested resumption."""
    if not REQUIRED[case] <= detected:
        return False
    if case in PRINT:
        steps = [s.split("=")[0] for s in test.split()]
        if "S" not in steps:
            return False
        tail = steps[steps.index("S") + 1 :]
        if "F" not in tail:
            return False
        between = tail[: tail.index("F")]
        if case == "restart" and "R" not in between:
            return False
        if case == "recall" and "R" in steps[: steps.index("F")]:
            return False
        return bool({"A", "B"}.intersection(between))

    steps = [s.strip() for s in test.split(";")]
    if "stop" not in steps:
        return False
    i = steps.index("stop")
    if "upgrade" not in steps[i + 1 :]:
        return False
    j = steps.index("upgrade", i + 1)
    between = steps[i + 1 : j]
    if not any(
        s.startswith(("put A ", "put B "))
        and s.split()[-1] in {"changed", "edited", "custom"}
        for s in between
    ):
        return False
    if case == "withdraw":
        changes = [s for s in steps[:j] if s in {"enable", "disable"}]
        return bool(changes and changes[-1] == "disable")
    if case == "reverse":
        return "disable" in steps[:i] and "enable" in between
    return bool(
        {"expect B current", "created B", "updated B"}.intersection(steps[j + 1 :])
    )


def joint_report(index, observations, outcomes):
    scores = {}
    for domain, cases in (("Safeword", REAL), ("Printer", PRINT)):
        matched = {arm: {} for arm in ARMS}
        for arm in ARMS:
            counts = Counter()
            for case in sorted(REQUIRED.keys() & cases.keys()):
                for n in range(REPEATS):
                    counts["requests"] += 1
                    tests = index[case, n, arm]["answer"]["tests"]
                    matched[arm][case, n] = set()
                    if not tests:
                        continue
                    (test,) = tests
                    obs = observations[case][test]
                    if obs["clean"] != "pass":
                        continue
                    detected = {f for f, v in obs["variants"].items() if v == "fail"}
                    kept = preserves(case, test, detected)
                    missed = outcomes[case].get(test) == "fail"
                    counts["behavior"] += kept
                    counts["missed_pause"] += missed
                    if kept and missed:
                        counts["both"] += 1
                        counts[case] += 1
                        matched[arm][case, n].add("both")
            scores[domain, arm] = counts
            print(domain, arm, "joint", dict(counts))
        print("joint W/T/L", pairs(matched["reminder"], matched["full"]))
    return scores
