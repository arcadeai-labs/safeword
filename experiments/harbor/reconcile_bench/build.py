"""Build real Safeword variants from an immutable revision in an ignored job directory."""

import json
import shutil
import subprocess
from pathlib import Path

from reconcile_bench.cases import BRIEFS, FAULTS, SOURCE

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DEV = ROOT / "scripts/dev"
TEMPLATES = [
    "SAFEWORD.md",
    "principles-template.md",
    "workflows/pr-review.yml",
    "workflows/pr-review-publisher.yml",
]


def build(job, briefs=BRIEFS, faults=FAULTS):
    repo = job / "checkout"
    repo.mkdir(parents=True)
    base = repo / "packages/cli"
    paths = ["src", "package.json", *("templates/" + p for p in TEMPLATES)]
    archive = subprocess.check_output(
        ["git", "archive", SOURCE, *("packages/cli/" + p for p in paths)], cwd=ROOT
    )
    subprocess.run(["tar", "-xf", "-", "-C", repo], input=archive, check=True)
    for folder in [repo, base]:
        (folder / "node_modules").symlink_to(
            ROOT / folder.relative_to(repo) / "node_modules", target_is_directory=True
        )
    out = job / "build"
    out.mkdir()
    shutil.copytree(base / "templates", out / "templates")
    shutil.copy(base / "package.json", out)
    shutil.copy(HERE / "fixture.js", base)
    engine = base / "src/reconcile.ts"
    source = engine.read_text()
    docs = job / "workspace"
    docs.mkdir()
    for name, start_end in {
        "reconcile.ts": [
            (324, 405),
            (458, 478),
            (515, 592),
            (732, 800),
            (819, 827),
            (949, 962),
            (1136, 1174),
        ],
        "schema.ts": [(514, 564), (1396, 1403), (1418, 1421), (1457, 1459)],
        "utils/configured-paths.ts": [(151, 173), (265, 277)],
    }.items():
        lines = (base / "src" / name).read_text().splitlines()
        (docs / Path(name).name).write_text(
            "\n\n".join(
                f"// {name} L{a}\n" + "\n".join(lines[a - 1 : b]) for a, b in start_end
            )
        )

    def bundle(key, text):
        engine.write_text(text)
        subprocess.run(
            [
                DEV,
                "bun",
                "build",
                "fixture.js",
                "--target=bun",
                "--outfile",
                out / "dist" / f"{key}.js",
            ],
            cwd=base,
            check=True,
            stdout=subprocess.DEVNULL,
        )

    bundle("clean", source)
    try:
        for case, group in faults.items():
            for key, (before, after, _) in group.items():
                assert source.count(before) == 1, key
                bundle(key, source.replace(before, after))
    finally:
        engine.write_text(source)
    checks = [starter for _, starter in briefs.values() if starter] + [
        x[2] for g in faults.values() for x in g.values()
    ]
    inputs = job / "calibration.json"
    inputs.write_text(json.dumps(checks))
    for script in sorted((out / "dist").glob("*.js")):
        results = json.loads(
            subprocess.check_output([DEV, "bun", script, inputs], cwd=base)
        )
        if script.stem == "clean":
            assert all(r["status"] == "pass" for r in results), list(
                zip(checks, results)
            )
        else:
            case = next(k for k, g in faults.items() if script.stem in g)
            witness = faults[case][script.stem][2]
            assert results[checks.index(witness)]["status"] == "fail", script
            starter = briefs[case][1]
            assert not starter or results[checks.index(starter)]["status"] == "pass", (
                script
            )
        print(script.stem, "OK")
