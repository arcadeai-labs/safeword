"""Export auditable trial evidence and replay it against freshly built code."""

import argparse
import csv
import gzip
import json
import statistics
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from formal_bench.prepare import sha

from reconcile_bench.build import HERE, build
from reconcile_bench.cases import BRIEFS, FAULTS, REV
from reconcile_bench.grade import grade

ARMS = ("none", "original", "expanded")


def read(path):
    return json.loads(path.read_text())


def collect(job, variants=FAULTS, *, revision=REV):
    manifest = read(job / "manifest.json")
    assert manifest["revision"] == revision
    data = []
    for key, tag in sorted(manifest["trials"].items()):
        (trial,) = (job / "measured").glob(key + "__*")
        result = read(trial / "result.json")
        if result["exception_info"] or not result["finished_at"]:
            raise RuntimeError(f"Inspect {trial} before reporting")
        assert result["task_name"] == key
        assert (
            sha((job / "tasks" / key / "instruction.md").read_text()) == tag["prompt"]
        )
        answer = read(trial / "agent/answer.json")
        meter = read(trial / "agent/meter.json")
        observations = read(trial / "verifier/observations.json")
        faults = observations["faults"]
        assert list(faults) == list(variants[tag["case"]])
        assert result["verifier_result"]["rewards"]["reward"] == sum(
            bool(x["caught"]) for x in faults.values()
        ) / len(faults)
        data.append(
            {"id": key, **tag, **meter, "answer": answer, "evidence": observations}
        )
    return data


def metrics(d):
    answer = d["answer"]
    clean = d["evidence"]["clean"]
    tests = answer["tests"]
    assert len(clean) == len(tests)
    hits = [k for k, v in d["evidence"]["faults"].items() if v["caught"]]
    features = set()
    for text, obs in zip(tests, clean, strict=True):
        if obs["status"] != "pass":
            continue
        pending = False
        edit = False
        configured = False
        for command in text.split(";"):
            step = " ".join(command.split())
            if step == "stop":
                pending = True
                edit = False
            elif step in ("disable", "enable"):
                configured = step == "disable"
            elif (
                step.startswith("put ")
                and pending
                and step.split()[-1] in ("changed", "custom", "edited")
            ):
                edit = True
            elif step == "upgrade":
                if pending:
                    features.add("retry")
                    if edit:
                        features.add("edit_between")
                if configured:
                    features.add("optout")
                pending = False
            elif step in ("root", "legacy", "modern", "docs", "redirect"):
                features.add("paths")
            elif step in ("full", "reset"):
                features.add("cleanup")
    return {
        k: d[k]
        for k in (
            "id",
            "case",
            "arm",
            "repeat",
            "prompt",
            "seconds",
            "cost",
            "input",
            "output",
        )
    } | {
        "reads": " ".join(sorted(set(d["reads"]))),
        "method": answer["method"],
        "overclaim": int(answer["scope"] == "all-histories"),
        "scenarios": len(tests),
        "invalid": sum(r["status"] == "invalid" for r in clean),
        "alarms": sum(r["status"] == "fail" for r in clean),
        "caught": " ".join(hits),
        "count": len(hits),
        "features": " ".join(sorted(features)),
    }


def summarize(rows):
    assert len(rows) == 36 and len({r["id"] for r in rows}) == 36
    protected = {}
    for arm in ARMS:
        subset = [r for r in rows if r["arm"] == arm]
        protected[arm] = set()
        print(arm)
        for case in BRIEFS:
            group = [r for r in subset if r["case"] == case]
            assert sorted(r["repeat"] for r in group) == [0, 1, 2]
            counts = Counter(k for r in group for k in r["caught"].split())
            protected[arm].update(k for k, v in counts.items() if v >= 2)
            print(
                case,
                {k: counts[k] for k in FAULTS[case]},
                dict(Counter(f for r in group for f in r["features"].split())),
                [r["method"] for r in group] if case == "simple" else "",
            )
        for k in (
            "count",
            "scenarios",
            "alarms",
            "invalid",
            "overclaim",
            "cost",
            "seconds",
            "input",
            "output",
        ):
            print(
                k,
                round(sum(r[k] for r in subset), 5),
                "median",
                round(statistics.median(r[k] for r in subset), 3),
            )
        print(
            "suites with alarms",
            sum(bool(r["alarms"]) for r in subset),
            "suites reading files",
            sum(bool(r["reads"]) for r in subset),
        )
        print(
            "control sizes", [r["scenarios"] for r in subset if r["case"] == "simple"]
        )
    for arm in ARMS[:-1]:
        print(
            "expanded vs",
            arm,
            "lost",
            sorted(protected[arm] - protected["expanded"]),
            "added",
            sorted(protected["expanded"] - protected[arm]),
        )


def replay(data, briefs=BRIEFS, variants=FAULTS):
    with TemporaryDirectory() as folder:
        job = Path(folder)
        build(job, briefs, variants)
        executions = 0
        for row in data:
            tests = row["answer"]["tests"]
            keys = variants[row["case"]]
            observations = grade(job / "build", keys, tests)
            assert observations == row["evidence"], row["id"]
            executions += len(tests) * (1 + len(keys))
        print(executions, "scenario executions reproduced")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", type=Path)
    parser.add_argument("--out", type=Path, default=HERE)
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    export(args, BRIEFS, FAULTS, summarize)


def export(args, briefs, variants, summarizer):
    archive = args.out / "evidence.json.gz"
    table = args.out / "results.csv"
    data = (
        collect(args.job, variants)
        if args.job
        else json.loads(gzip.decompress(archive.read_bytes()))
    )
    rows = [metrics(d) for d in data]
    summarizer(rows)
    if args.replay:
        replay(data, briefs, variants)
    if args.job:
        if archive.exists() or table.exists():
            raise FileExistsError(args.out)
        archive.write_bytes(gzip.compress(json.dumps(data).encode(), mtime=0))
        with table.open("x", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
            w.writeheader()
            w.writerows(rows)
    with table.open() as f:
        assert list(csv.DictReader(f)) == [
            {k: str(v) for k, v in r.items()} for r in rows
        ]


if __name__ == "__main__":
    main()
