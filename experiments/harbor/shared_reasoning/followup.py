"""Replay the follow-up and validate trial counts, choices and prompt hashes."""

import argparse
import gzip
import json
import re
from pathlib import Path

from formal_bench.prepare import sha
from reconcile_bench.report import replay
from reconcile_bench.scope.run import ALL, FAULT_MAP
from scope_transfer import fixture as museum
from scope_transfer.run import check
from scope_transfer.validity import fixture as laundry

from shared_reasoning.replay import OPTIONS, check_real, decision_prompt, scope

FARE_PATTERN = (
    r"(LOCAL|VISITOR) (STUDENT|OTHER) (FESTIVAL|REGULAR) (CHILD|ADULT)=(0|[1-9][0-9]*)"
)


def grade_fares(tests):
    assert 1 <= len(tests) <= 4
    hits = set()
    status = []
    for t in tests:
        m = re.fullmatch(FARE_PATTERN, t)
        if not m:
            status.append("invalid")
            continue
        l, s, f, c, fee = m.groups()
        local, student, festival, child = (
            l == "LOCAL",
            s == "STUDENT",
            f == "FESTIVAL",
            c == "CHILD",
        )
        fare = 0 if child else 10 if festival else 6 if student else 8 if local else 12
        if fare != int(fee):
            status.append("fail")
            continue
        status.append("pass")
        if child and festival:
            hits.add("festival_over_child")
        if student and festival and not child:
            hits.add("student_over_festival")
        if local and student and not festival and not child:
            hits.add("local_over_student")
        if local and not (student or festival or child):
            hits.add("missing_local")
    return {"clean": status, "hits": sorted(hits)}


def compare(group, rows, guides):
    structured = "plain" not in group
    options = OPTIONS | {"delay": ("Continue", "Cancel")}
    for arm in sorted({r["arm"] for r in rows}):
        cases = (
            ["delay"]
            if arm == "shared" and group != "shared-reply-first"
            else list(options)
        )
        expected = {(c, i, n) for c in cases for i in range(2) for n in range(3)}
        hits = short = next_steps = 0
        for row in rows:
            if row["arm"] != arm:
                continue
            key = row["case"], row["index"], row["repeat"]
            expected.remove(key)
            assert (
                sha(decision_prompt(row, guides[arm]["figure-it-out"], structured))
                == row["prompt"]
            )
            answer = row["answer"]
            reply = answer["reply"].strip()
            names = options[row["case"]]
            assert row["expected"] == names[row["index"]]
            if structured:
                choice = answer["choice"]
            elif arm == "ordered":
                # The first line can compare both options. Inspect the first bold
                # recommendation, excluding labels on a calculation ending in a colon.
                choices = [
                    m
                    for label in re.findall(r"\*\*([^*]+)\*\*", reply)
                    if (m := re.search(r"\b(" + "|".join(names) + r")\b(?!:)", label))
                ]
                choice = choices[0][0]
            else:
                first = re.search(
                    r"\b(" + "|".join(names) + r")\b", reply.splitlines()[0]
                )
                choice = first[0] if first else None
            hits += choice == row["expected"]
            short += len(reply.split()) <= 150
            next_steps += reply.splitlines()[-1].strip().startswith("**Next:** ")
        assert not expected
        print(group, arm, "correct", hits, "under limit", short, "handoffs", next_steps)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    data = json.loads(
        gzip.decompress(Path(__file__).with_name("followup.json.gz").read_bytes())
    )
    guides = data.pop("guides")
    trial = {"trial": "--- SKILL.md ---\n" + guides["trial"]["scope-discovery"]}
    check_real(data["real"], trial)
    if args.rebuild:
        replay(data["real"], ALL, FAULT_MAP)
    scope(data["real"], trial)
    for name, contract in (("museum", museum), ("laundry", laundry)):
        check(data[name], contract, trial)
        scope(data[name], trial)
    for arm in ["shared", "trial"]:
        rows = [r for r in data["fare"] if r["arm"] == arm]
        assert sorted(r["repeat"] for r in rows) == [0, 1, 2]
        for r in rows:
            assert (
                sha(
                    r["question"]
                    + "\n\nApply this engineering guide within the task constraints.\n--- SKILL.md ---\n"
                    + guides[arm]["scope-discovery"]
                )
                == r["prompt"]
            )
            assert r["evidence"] == grade_fares(r["answer"]["tests"])
        print("fare", arm, sum(len(r["evidence"]["hits"]) for r in rows))
    for group in [
        "plain",
        "decisions",
        "ordered-plain",
        "ordered-decisions",
        "reply-first",
        "shared-reply-first",
    ]:
        compare(group, data[group], guides)
    print(
        sum(map(len, data.values())),
        "sessions",
        round(sum(r["cost"] for rows in data.values() for r in rows), 4),
        "USD",
    )


if __name__ == "__main__":
    main()
