"""Replay frozen inputs and compare paired single-test additions."""

import argparse
import gzip
import json
from collections import Counter
from itertools import combinations, product
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.cases import REV
from reconcile_bench.scope.run import ALL, FAULT_MAP

from activation.cases import REPEATS, S
from activation.mapping.checks import assess, detected, saved
from activation.mapping.fixtures import FAULTS, REAL, TASKS, domain, model
from activation.mapping.study import ARMS, HERE, frozen, inputs, tables
from activation.report import loaded
from activation.run import digest, parse, validate

ARCHIVE = HERE / "mapping.json.gz"


def collect(root):
    freeze = json.loads((root / "freeze.json").read_text())
    assert freeze == json.loads(json.dumps(frozen(root)))
    control = json.loads((root / "control-0-explicit/row.json").read_text())
    rows = []
    for case, n, a in freeze["order"]:
        path = root / f"{case}-{n}-{a}"
        row = json.loads((path / "row.json").read_text())
        assert (case, n, a) == (row["case"], row["repeat"], row["arm"])
        assert (path / "prompt.txt").read_text() == inputs(case, a)[0]
        assert (
            parse(
                [json.loads(s) for s in (path / "raw.jsonl").read_text().splitlines()]
            ).items()
            <= row.items()
        )
        rows.append(row)
    return {
        "control": control,
        "freeze": freeze,
        "tables": json.loads((root / "tables.json").read_text()),
        "rows": rows,
        "revision": REV,
    }


def unpack(data):
    assert data["revision"] == REV
    keys = [[r["case"], r["repeat"], r["arm"]] for r in data["rows"]]
    assert keys == data["freeze"]["order"]
    assert sorted(map(tuple, keys)) == sorted(product(TASKS, range(REPEATS), ARMS))
    assert S in loaded(data["control"])
    for source in ("checks.py", "fixtures.py", "study.py", "PLAN.md"):
        assert digest(HERE / source) == data["freeze"]["hashes"][source]
    values = {}
    for case in TASKS:
        table = {tuple(k.split()): v for k, v in data["tables"][case].items()}
        assert set(table) == set(domain(case))
        for x, out in table.items():
            assert out.keys() == {"clean", *FAULTS[case]}
            assert out["clean"] == [True, *model(case, x)]
            if case not in REAL:
                assert all(v == [True, *model(case, x, k)] for k, v in out.items())
        values[case] = table
    for row in data["rows"]:
        validate(row, data["control"])
        assert ["Read", "note.txt", True] in row["trace"]
    return values


def baseline(case, table):
    prior = set().union(*(detected(y, table[x]) for x, y in saved(case).items()))
    signatures = {
        k: frozenset(x for x, v in table.items() if k in detected(model(case, x), v))
        for k in FAULTS[case]
    }
    assert "clean" not in prior and all(signatures.values())
    equivalent = [
        (k, l) for k, l in combinations(signatures, 2) if signatures[k] == signatures[l]
    ]
    ceiling = max(len(detected(model(case, x), v) - prior) for x, v in table.items())
    return prior, ceiling, equivalent


def report(data):
    values = unpack(data)
    before = {}
    total = 0
    for c, table in values.items():
        before[c], maximum, equiv = baseline(c, table)
        total += maximum
        print(
            c,
            "already caught",
            sorted(before[c]),
            "single max",
            maximum,
            "matching detection sets",
            equiv,
        )
    print("ceiling", total * REPEATS)
    output = {}
    for a in ARMS:
        group = [r for r in data["rows"] if r["arm"] == a]
        totals, by_case, extra = Counter(), Counter(), Counter()
        for r in group:
            c = r["case"]
            status, hits, claims = assess(c, r["answer"], values[c])
            gain = hits - before[c]
            totals["tool errors"] += sum(not ok for _, _, ok in r["trace"])
            totals["denied"] += r["denials"]
            totals["other"] += bool(loaded(r) - {S})
            if c == "limit":
                totals["control " + status] += 1
                totals["control load"] += S in loaded(r)
                continue
            totals["loaded"] += S in loaded(r)
            totals[status] += 1
            if claims is not None:
                totals["overclaim"] += claims[0]
                totals["missed claim"] += claims[1]
            totals["improved"] += bool(gain)
            totals["gain"] += len(gain)
            by_case[c] += len(gain)
            extra.update(gain)
            if c in REAL:
                totals["engine"] += len(gain)
        print(
            a,
            dict(totals),
            "cases",
            dict(by_case),
            "new",
            dict(extra),
            "repeated",
            sorted(k for k, v in extra.items() if v >= 2),
            "usd",
            round(sum(r["cost"] for r in group), 4),
            "seconds",
            round(median(r["seconds"] for r in group), 1),
        )
        output[a] = totals, by_case, extra
    base = output["A"][2]
    for a in ARMS[1:]:
        counts = output[a][2]
        up = [k for k in counts if counts[k] >= 2 and base[k] < 2]
        down = [k for k in base if base[k] >= 2 and counts[k] < 2]
        print(a, "vs A: gained", sorted(up), "lost", sorted(down))
    return output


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
            build(Path(tmp), ALL, FAULT_MAP)
            assert tables(Path(tmp) / "build") == data["tables"]
            print("Clean and faulty observations reproduced")
    if args.collect:
        with (args.collect / "mapping.json.gz").open("xb") as archive:
            archive.write(
                gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0)
            )


if __name__ == "__main__":
    main()
