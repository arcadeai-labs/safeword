"""Run the frozen scope revision against known and held-out reconciliation faults."""

import argparse
import gzip
import json
import shutil
from pathlib import Path

from formal_bench.prepare import HERE as PILOT
from formal_bench.prepare import manual
from reconcile_bench.build import build
from reconcile_bench.cases import BRIEFS, FAULTS, OMIT, PLAN
from reconcile_bench.cases import ROOT as RESOLVE
from reconcile_bench.prepare import prepare

HERE = Path(__file__).resolve().parent
NEW = {
    "move": (
        "We are moving our principles into a different location. Check that setup through upgrade and subsequent cleanup honor the team's path choices.",
        "docs; upgrade; expect D template",
    ),
    "toggle": (
        "Teams switch advisory reviews off and sometimes back on. Can they finish the change safely when an update doesn't run to completion?",
        "upgrade; disable; upgrade; expect A absent; expect B absent",
    ),
}
ALL = BRIEFS | NEW
GUARD = "if (isConfigOverridden(definition, ctx.cwd)) continue;"
REMOVAL = (
    GUARD
    + "\n    const fullPath = nodePath.join(ctx.cwd, filePath);\n    if (!exists(fullPath)) continue;\n    const installed = readFileSafe(fullPath);\n    if (matchesManagedScaffold"
)
CONFIG = (
    GUARD
    + "\n\n    const fullPath = nodePath.join(ctx.cwd, filePath);\n    const newContent = resolveFileContent(definition, ctx);"
)
FAULT_MAP = FAULTS | {
    "move": {
        "redirectFull": (
            REMOVAL,
            REMOVAL.replace("if (isConfig", "if (!includeAllUnmodified && isConfig"),
            "put P template; redirect; full; expect P template",
        ),
        "precedence": (
            RESOLVE,
            RESOLVE
            + "\n  if (exists(nodePath.join(ctx.cwd, NAMESPACE_ROOT_LEGACY))) return schema;",
            "legacy; modern; upgrade; expect P template; expect L absent",
        ),
        "nestedOverride": (
            CONFIG,
            CONFIG.replace(
                "if (isConfig",
                "if (readConfiguredPath(ctx.cwd, 'projectRoot') === undefined && isConfig",
            ),
            "docs; redirect; upgrade; expect D absent",
        ),
    },
    "toggle": {
        "staleEdit": (
            OMIT,
            "if (installed !== undefined && (matchesUnmodifiedScaffold(definition, ctx, installed) || installed.includes('npx --yes safeword@') && !installed.includes('safeword@3.0.0')))",
            "put A edited; disable; upgrade; expect A edited",
        ),
        "partialRemoval": (
            OMIT,
            "const first=Object.keys(managedFiles)[0]; if (first && !exists(nodePath.join(ctx.cwd, first))) continue; "
            + OMIT,
            "upgrade; disable; stop; upgrade; expect B absent",
        ),
        "reenable": (
            PLAN,
            PLAN
            + "const other=Object.keys(managedFiles)[1]; if (!installedAlready && other && filePath!==other && exists(nodePath.join(ctx.cwd,other))) continue;",
            "upgrade; disable; stop; enable; upgrade; expect A current",
        ),
    },
}


def setup(job, candidate=None, followup=False):
    folder = HERE / "followup" if followup else HERE
    archived = json.loads(gzip.decompress((PILOT / "guides.json.gz").read_bytes()))
    skill = (
        manual(candidate)
        if candidate
        else gzip.decompress((folder / "guide.txt.gz").read_bytes()).decode()
    )
    assert skill != archived["expanded"]
    revised = {"revised": skill}
    conditions = {case: archived | revised if case in NEW else revised for case in ALL}
    if followup:
        conditions = {case: {"concrete": skill} for case in ALL}
    build(job, ALL, FAULT_MAP)
    prepare(
        job, ALL, FAULT_MAP, conditions=conditions, seed=782104 if followup else 782103
    )
    for file in ["run.py", "plan.md"]:
        shutil.copy(HERE / file, job / "frozen" / ("scope-" + file))
    if followup:
        shutil.copy(folder / "plan.md", job / "frozen/followup-plan.md")
    (job / "frozen/guide.txt").write_text(skill)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument(
        "--candidate", type=Path, help="Override frozen guidance with a skill folder"
    )
    parser.add_argument("--followup", action="store_true")
    args = parser.parse_args()
    setup(args.job, args.candidate, args.followup)
