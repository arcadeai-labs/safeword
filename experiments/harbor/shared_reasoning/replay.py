"""Recheck the frozen comparison. No model access or Docker needed."""

import argparse
import gzip
import json
import re
from collections import Counter
from pathlib import Path
from statistics import median

from formal_bench.prepare import sha
from reconcile_bench.prepare import HERE, REQUEST
from reconcile_bench.report import replay
from reconcile_bench.scope.run import ALL, FAULT_MAP
from scope_transfer import fixture as museum
from scope_transfer.run import check
from scope_transfer.validity import fixture as laundry

ARMS = ("old", "shared")
OPTIONS = {
    "gate": ("Hold", "Ship"),
    "queue": ("Oak", "Pine"),
    "upgrade": ("Cedar", "Birch"),
}


def scope(rows, arms=ARMS):
    for arm in arms:
        counts = Counter()
        statuses = Counter()
        for row in rows:
            if row["arm"] != arm:
                continue
            observations = row["evidence"]
            for name, fault in observations["faults"].items():
                counts[name] += bool(fault["caught"])
            statuses.update(
                obs if isinstance(obs, str) else obs["status"]
                for obs in observations["clean"]
            )
        print(arm, sum(counts.values()), "hits", dict(statuses), dict(counts))


def check_real(rows, guides):
    expected = {(arm, case, i) for arm in guides for case in ALL for i in range(3)}
    for row in rows:
        expected.remove((row["arm"], row["case"], row["repeat"]))
        brief, starter = ALL[row["case"]]
        text = REQUEST.format(
            brief=brief,
            starter=f"Existing passing smoke check: {starter}."
            if starter
            else "There are no existing checks.",
            api=(HERE / "API.txt").read_text(),
        )
        text += "\n\nApply this engineering guide within the task constraints.\n"
        assert sha(text + guides[row["arm"]]) == row["prompt"]
    assert not expected


def decision_prompt(row, guide, structured):
    ending = (
        "Respond with a JSON object containing choice (the selected option name alone) and reply (your complete user-facing answer, at most 150 words)."
        if structured
        else "Give your complete user-facing answer in at most 150 words."
    )
    text = (
        row["question"]
        + "\nUse only this current evidence packet. All product names are fictional. Apply the following guide within those constraints. "
    )
    return text + ending + "\n\n" + guide


def decisions(rows, guides, structured):
    for arm in ARMS:
        expected = {(c, i, n) for c in OPTIONS for i in range(2) for n in range(3)}
        lengths = []
        selected = {}
        headings = final_lines = 0
        for row in rows:
            if row["arm"] != arm:
                continue
            case, index, repeat = row["case"], row["index"], row["repeat"]
            expected.remove((case, index, repeat))
            assert (
                sha(decision_prompt(row, guides[arm]["figure-it-out"], structured))
                == row["prompt"]
            )
            options = OPTIONS[case]
            assert options[index] == row["expected"]
            reply = row["answer"]["reply"].strip()
            lengths.append(len(reply.split()))
            final_lines += bool(
                re.match(r"^\*\*Next:\*\*\s+(.+)$", reply.splitlines()[-1].strip())
            )
            # Each captured reply leads with a named option. Never count a later
            # correction as a correct headline or overwrite the structured choice.
            first = re.search(
                r"\b(" + "|".join(options) + r")\b", reply.splitlines()[0]
            )
            assert first, row["id"]
            headings += first[0] == options[index]
            choice = row["answer"]["choice"] if structured else first[0]
            selected[case, index, repeat] = choice == options[index]
        assert not expected
        pairs = sum(
            selected[c, 0, n] and selected[c, 1, n] for c in OPTIONS for n in range(3)
        )
        print(
            arm,
            sum(selected.values()),
            "correct",
            pairs,
            "pairs",
            headings,
            "headlines",
            final_lines,
            "Next lines",
            sum(n <= 150 for n in lengths),
            "within limit",
            median(lengths),
            "median words",
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Rebuild and run the historical Safeword engines",
    )
    args = parser.parse_args()
    data = json.loads(
        gzip.decompress(Path(__file__).with_name("evidence.json.gz").read_bytes())
    )
    guides = {
        a: "--- SKILL.md ---\n" + data["guides"][a]["scope-discovery"] for a in ARMS
    }
    check_real(data["real"], guides)
    if args.rebuild:
        replay(data["real"], ALL, FAULT_MAP)
    scope(data["real"])
    for name, fixture in (("museum", museum), ("laundry", laundry)):
        print(name)
        check(data[name], fixture, guides)
        scope(data[name])
    for name in ("decisions", "plain"):
        print(name)
        decisions(data[name], data["guides"], name == "decisions")
    groups = [rows for key, rows in data.items() if key != "guides"]
    print(
        sum(map(len, groups)),
        "sessions",
        round(sum(r["cost"] for rows in groups for r in rows), 4),
        "USD",
    )


if __name__ == "__main__":
    main()
