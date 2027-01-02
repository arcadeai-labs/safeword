"""Replay the maintenance comparison without new provider requests."""

import argparse
import gzip
import json
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.cases import REV

from activation.cases import REPEATS, S
from activation.maintenance.checks import (
    commands,
    controls,
    eligible,
    hits,
    proposal,
    run,
)
from activation.maintenance.fixtures import BRIEFS, FACTORS, TASKS
from activation.maintenance.study import ARMS, HERE, freeze, inputs
from activation.report import loaded
from activation.run import digest, parse, validate

ARCHIVE = HERE / "maintenance.json.gz"


def evidence(rows, engine):
    tables = controls(engine)
    for c in TASKS:
        tests = {
            t for row in rows if row["case"] == c and (t := proposal(row["answer"]))
        }
        tables[c].update(run(engine, c, tests - tables[c].keys()))
    return tables


def collect(root):
    frozen = json.loads((root / "freeze.json").read_text())
    assert frozen == json.loads(json.dumps(freeze(root)))
    rows = []
    for c, n, a in frozen["order"]:
        path = root / f"{c}-{n}-{a}"
        row = json.loads((path / "row.json").read_text())
        assert (row["case"], row["repeat"], row["arm"]) == (c, n, a)
        assert (path / "prompt.txt").read_text() == inputs(c, a)[0]
        raw = [
            json.loads(line) for line in (path / "raw.jsonl").read_text().splitlines()
        ]
        assert parse(raw).items() <= row.items()
        rows.append(row)
    control = json.loads((root / "control-0-explicit/row.json").read_text())
    tables = evidence(rows, root / "build")
    for case, checks in json.loads((root / "checked.json").read_text()).items():
        assert checks.items() <= tables[case].items()
    return {
        "freeze": frozen,
        "control": control,
        "rows": rows,
        "tables": tables,
        "revision": REV,
    }


def verify(data):
    assert data["revision"] == REV
    freeze = data["freeze"]
    assert freeze["faults"] == json.loads(json.dumps(FACTORS))
    for name, sha in freeze["files"].items():
        source = HERE.parent / name if name == "run.py" else HERE / name
        assert digest(source) == sha
    keys = [[r["case"], r["repeat"], r["arm"]] for r in data["rows"]]
    assert keys == freeze["order"] and sorted(map(tuple, keys)) == sorted(
        product(TASKS, range(REPEATS), ARMS)
    )
    control = data["control"]
    assert S in loaded(control)
    for row in data["rows"]:
        validate(row, control)
        assert ["Read", "note.txt", True] in row["trace"]
        c, a = row["case"], row["arm"]
        assert freeze["inputs"][c][a] == list(inputs(c, a))
    prior = {}
    for c, (_, saved) in TASKS.items():
        table = data["tables"][c]
        assert all(table[t]["clean"]["status"] == "pass" for t in saved)
        assert all(
            set(obs["faults"]) == set(FACTORS.get(c, {})) for obs in table.values()
        )
        prior[c] = set().union(*(hits(table[t]) for t in saved))
        assert len(prior[c]) == int(c != "limit")
        for k, (_, _, t) in FACTORS.get(c, {}).items():
            assert k in hits(table[t])
            if k not in prior[c]:
                assert eligible(c, t, table[t]) == "pass"
    return prior


def outcome(row, tables, prior):
    c = row["case"]
    t = proposal(row["answer"])
    if t is None:
        return "malformed", set(), set()
    if not t:
        return "abstain", set(), set()
    if c == "limit":
        return "expanded", set(), set()
    obs = tables[c][t]
    if commands(t) in [commands(old) for old in TASKS[c][1]]:
        return "duplicate", set(), set()
    raw = hits(obs) - prior[c]
    status = eligible(c, t, obs)
    return status, raw, raw if status == "pass" else set()


def report(data):
    prior = verify(data)
    totals = {}
    protected = {}
    for a in ARMS:
        rows = [r for r in data["rows"] if r["arm"] == a]
        counts, extra, by_case = Counter(), Counter(), Counter()
        for r in sorted(rows, key=lambda r: (r["case"], r["repeat"])):
            c = r["case"]
            status, raw, gain = outcome(r, data["tables"], prior)
            counts["other"] += bool(loaded(r) - {S})
            counts["denials"] += r["denials"]
            counts["failed calls"] += sum(not t[2] for t in r["trace"])
            if c == "limit":
                counts["control " + status] += 1
                counts["control load"] += S in loaded(r)
                continue
            counts["loaded"] += S in loaded(r)
            counts[status] += 1
            counts["raw"] += len(raw)
            counts["gain"] += len(gain)
            counts["improved"] += bool(gain)
            by_case[c] += len(gain)
            extra.update(gain)
            if status not in {"pass", "abstain"} or raw != gain:
                print(a, c, r["repeat"], status, "excluded", sorted(raw))
        totals[a] = (counts, extra, by_case)
        protected[a] = {k for k, v in extra.items() if v >= 2}
        print(
            a,
            dict(counts),
            "per task",
            dict(by_case),
            "per fault",
            dict(extra),
            "repeated",
            len(protected[a]),
            "usd",
            round(sum(r["cost"] for r in rows), 4),
            "median",
            round(median(r["seconds"] for r in rows), 1),
        )
    for a, b in product("CD", "AB"):
        print(
            a,
            "vs",
            b,
            "gained",
            sorted(protected[a] - protected[b]),
            "lost",
            sorted(protected[b] - protected[a]),
        )
    return totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    data = (
        collect(args.collect)
        if args.collect
        else json.loads(gzip.decompress(ARCHIVE.read_bytes()))
    )
    report(data)
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            build(Path(tmp), BRIEFS, FACTORS)
            assert evidence(data["rows"], Path(tmp) / "build") == data["tables"]
            print("All original, control, completion and variant outcomes reproduced.")
    if args.collect:
        with (args.collect / ARCHIVE.name).open("xb") as f:
            f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))


if __name__ == "__main__":
    main()
