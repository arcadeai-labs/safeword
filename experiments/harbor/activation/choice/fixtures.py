"""Build each candidate with its actual source change, then record the fixture outputs."""

import subprocess
from itertools import batched

from reconcile_bench.build import DEV, build
from reconcile_bench.grade import grade

from activation.choice.cases import EDITS, WITNESSES, examples


def outputs(row):
    assert row["status"] in ("pass", "fail"), row
    return ["missing" if x == "absent" else x for _, x, _ in row["observations"]]


def prepare(root):
    build(root, {}, {})
    base = root / "checkout/packages/cli"
    engine = root / "build"
    path = base / "src/reconcile.ts"
    source = path.read_text()
    tables = {}
    for case, (family, before, after) in EDITS.items():
        assert source.count(before) == 1
        try:
            path.write_text(source.replace(before, after))
            subprocess.run(
                [
                    DEV,
                    "bun",
                    "build",
                    "fixture.js",
                    "--target=bun",
                    "--outfile",
                    engine / "dist" / f"{case}.js",
                ],
                cwd=base,
                check=True,
                stdout=subprocess.DEVNULL,
            )
        finally:
            path.write_text(source)
        rows = {}
        for batch in batched(examples(family), 6):
            texts = ["; ".join(t) for _, t, _ in batch]
            obs = grade(engine, [case], texts)
            for (key, _, expected), clean, actual in zip(
                batch, obs["clean"], obs["faults"][case]["rows"], strict=True
            ):
                assert outputs(clean) == expected, (case, key, clean, expected)
                rows[key] = outputs(actual)
            if family == "retry":
                completed = grade(
                    engine, [case], [s.replace("stop", "upgrade") for s in texts]
                )
                assert all(r["status"] == "fail" for r in completed["clean"])
        mismatches = {k: x for k, _, x in examples(family) if x != rows[k]}
        print(case, len(rows), mismatches, flush=True)
        assert bool(mismatches) == (case in WITNESSES)
        assert not mismatches or WITNESSES[case] in mismatches
        tables[case] = rows
    return tables
