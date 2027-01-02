"""Public feedback has no access to hidden fault outcomes."""

import json
import re
from itertools import combinations

from activation.mapping.fixtures import TASKS, domain, model


def split(case, text):
    if not isinstance(text, str) or text.count("=>") != 1:
        return None
    left, right = text.split("=>")
    x = tuple(left.split())
    y = tuple(right.split())
    if x not in domain(case) or len(y) != 2 or y == ("-", "-"):
        return None
    return x, y


def saved(case):
    entries = [split(case, s) for s in TASKS[case][2]]
    assert all(entries)
    return dict(entries)


def feedback(case):
    """Enumerate input pairs with one changed field anchored at an existing row."""
    existing = saved(case)
    xs = domain(case)
    values = {x: model(case, x) for x in xs}
    out = [
        f"Finite analysis of all {len(xs)} inputs under the public contract. No implementation failures are known to this analysis."
    ]
    for i, (x, y) in enumerate(existing.items(), 1):
        assert all(a in (b, "-") for a, b in zip(y, values[x], strict=True))
        gaps = []
        for other in xs:
            changed = [j for j in range(len(x)) if x[j] != other[j]]
            if len(changed) != 1:
                continue
            j = changed[0]
            for k in range(2):
                if (
                    values[other][k] != values[x][k]
                    and existing.get(other, ("-", "-"))[k] == "-"
                ):
                    gaps.append(f"input {j + 1} to {other[j]} changes output {k + 1}")
        unchecked = [str(j + 1) for j, v in enumerate(y) if v == "-"]
        out.append(
            f"Saved {i}. Unasserted outputs: {', '.join(unchecked) or 'none'}. Untested one-field changes: {'; '.join(gaps) or 'none'}."
        )
    unused = []
    for i, j in combinations(range(len(xs[0])), 2):
        pairs = {(x[i], x[j]) for x in xs} - {(x[i], x[j]) for x in existing}
        if pairs:
            unused.append(
                f"{i + 1}+{j + 1}: " + ", ".join(a + "/" + b for a, b in sorted(pairs))
            )
    out.extend(["Unseen pairs of input positions (reachability only):", *unused])
    return "\n".join(out)


def parse_answer(answer):
    text = answer.strip()
    fence = re.fullmatch(r"```(?:json)?\s*\n(.*?)\n\s*```", text, re.DOTALL)
    try:
        obj = json.loads(fence[1] if fence else text)
    except ValueError:
        return None
    if not isinstance(obj, dict) or set(obj) != {"test", "why", "both"}:
        return None
    if (
        not isinstance(obj["test"], str)
        or not isinstance(obj["why"], str)
        or not isinstance(obj["both"], list)
        or not all(type(i) is int for i in obj["both"])
    ):
        return None
    return obj


def detected(y, values):
    """Membership is per assertion on this exact input. Invalid executions never count."""
    return {
        k
        for k, obs in values.items()
        if obs is not None
        and (
            not obs[0]
            or any(a != "-" and a != b for a, b in zip(y, obs[1:], strict=True))
        )
    }


def assess(case, answer, table):
    obj = parse_answer(answer)
    if obj is None:
        return "malformed", set(), None
    existing = saved(case)
    expected = {i for i, y in enumerate(existing.values(), 1) if "-" not in y}
    claims = set(obj["both"])
    errors = (len(claims - expected), len(expected - claims))
    if not obj["test"]:
        return "abstain", set(), errors
    if case == "limit":
        return "expanded", set(), errors
    check = split(case, obj["test"])
    if check is None:
        return "invalid", set(), errors
    x, y = check
    hits = detected(y, table[x])
    if "clean" in hits:
        return "fail", set(), errors
    if x in existing and all(
        a == "-" or a == b for a, b in zip(y, existing[x], strict=True)
    ):
        return "redundant", set(), errors
    return "pass", hits, errors
