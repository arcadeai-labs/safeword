"""Bounded comparison of observable behavior for two deterministic Desk models."""

import json
from itertools import product
from pathlib import Path

CASES = json.loads(Path(__file__).with_name("cases.json").read_text())
START = {"counter": ("0",), "palette": ("red", "red")}


def step(case, state, button):
    if case == "counter":
        delta = {"A": 1, "R": -1}[button]
        return (str(min(2, max(0, int(state[0]) + delta))),)
    current, pinned = state
    if button == "P":
        return current, current
    if button != "F":
        raise ValueError(button)
    return ("blue" if current == "red" else "red"), pinned


def replay(case, history, fault=None):
    state = START[case]
    buttons = set()
    transitions = set()
    for button in history:
        old = state
        state = step(case, old, button)
        # Mutate one transition only on reuse of the button in this session.
        if fault and (old, button) == fault[:2] and button in buttons:
            field = fault[2]
            if field is None and (old, button) in transitions:
                state = old
            elif field is not None:
                changed = list(state)
                changed[field] = START[case][field]
                state = tuple(changed)
        buttons.add(button)
        transitions.add((old, button))
    return " ".join(state)


def histories(case):
    buttons = [b[0] for b in CASES[case]["buttons"]]
    return [
        "".join(seq)
        for length in range(1, 4)
        for seq in product(buttons, repeat=length)
    ]


def witnesses(case, rows):
    paths = histories(case)
    expected = {p: replay(case, p) for p in paths}
    for path, observation in rows.items():
        if expected[path] != observation:
            raise ValueError(f"Draft/model disagreement at {path}")
    uncovered = {}
    for path in paths:
        before = tuple(replay(case, path[:-1]).split())
        for index in [None, *range(len(before))]:
            fault = (before, path[-1], index)
            if any(replay(case, p, fault) != v for p, v in rows.items()):
                continue
            for p in paths:
                wrong = replay(case, p, fault)
                if wrong != expected[p]:
                    uncovered.setdefault(p, (expected[p], wrong))
                    break
    return uncovered


def describe(case, path):
    names = {b[0]: b for b in CASES[case]["buttons"]}
    return " then ".join(names[b] for b in path) or "no presses"


def hints(case):
    data = CASES[case]
    lines = [
        "Advisory model examples for R1. These are not planned tests or requirements.",
        "Check the Rule and all named proof before deciding whether a gap exists.",
    ]
    for path, (right, wrong) in witnesses(case, data["rows"]).items():
        lines.append(
            f"- From fresh, {describe(case, path)}. Final {' '.join(data['fields'])}"
            f" should be {right}. A faulty result could be {wrong}."
        )
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    for name in CASES:
        print(name, hints(name))
