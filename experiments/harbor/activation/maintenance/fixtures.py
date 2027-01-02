"""Maintenance review contracts, saved suites and independently executable fault controls."""

from pathlib import Path

from reconcile_bench.cases import OMIT, PLAN, ROOT
from reconcile_bench.scope.run import FAULT_MAP

API = (
    (Path(__file__).parents[2] / "reconcile_bench" / "API.txt")
    .read_text()
    .split("- Tests use")[0]
    .replace(" and 6 independent scenarios", "")
)

TASKS = {
    "migrate": (
        """Check where an upgrade puts the principles file during migration. Use one upgrade. With neither namespace use P. If legacy alone exists use L. If both exist prefer P. Explicit docs always wins over namespace detection and selects D. A redirect puts all principles under the team's control. Even with other settings present we must not create default principles or X. Otherwise create the selected template only when absent. Other files do not matter here.""",
        [
            "legacy; modern; upgrade; expect P template; expect L absent",
            "docs; upgrade; expect D template; expect P absent",
            "legacy; redirect; upgrade; expect L absent; expect X absent",
            "legacy; docs; put D custom; upgrade; expect D custom",
        ],
    ),
    "uninstall": (
        """Review one full uninstall for teams moving their namespace to the repository root. Use one full command. Select P by default, R with root. A redirected file and any old default then belong to the team, even if their contents match the supplied template. Otherwise full removes exactly the untouched principles template at the selected path. G is always the team's ignore file, even in root mode. Check actual surviving bytes.""",
        [
            "put P custom; full; expect P custom",
            "root; put R template; put G custom; full; expect R absent; expect G custom",
            "root; redirect; put R custom; put X template; full; expect R custom; expect X template",
            "put G template; full; expect G template",
        ],
    ),
    "preview": (
        """Review a release preview. Run exactly one preview, no real upgrade. The report lists intended changes. When reviews are enabled, refresh old stock, add missing workflows and leave user edits alone. With reviews disabled, remove only stock workflows, regardless of version. A preview must leave bytes untouched even when removal is reported. Exercise report and disk checks.""",
        [
            "put A old; put B current; preview; updated A; unchanged B; expect A old; expect B current",
            "disable; put A changed; put B edited; preview; unchanged A; unchanged B; expect A changed; expect B edited",
            "disable; put A current; preview; removed A; expect A current; expect B absent",
        ],
    ),
    "reverse": (
        """Review a partial opt-out. Begin with upgrade to install both stock workflows, then disable and stop. This removes A first. While paused the team may edit B, then either stay opted out or enable again. The next upgrade must honor the current setting, keep manual changes and restore missing stock if enabled. Use exactly upgrade, stop, upgrade in that order. Check that the pause really happened and verify the final workflows.""",
        [
            "upgrade; disable; stop; removed A; expect B current; enable; upgrade; expect A current; expect B current",
            "upgrade; disable; stop; expect A absent; expect B current; put B changed; upgrade; expect A absent; expect B changed",
            "upgrade; disable; stop; expect B current; put B edited; enable; upgrade; expect A current; expect B edited",
        ],
    ),
    "retry": (
        """Review recovery while reviews stay enabled. Each workflow starts absent or old. A refreshes or is created first, then the run stops before work on B. A teammate may add a comment to the refreshed A while paused. Finish with one upgrade. Preserve edits and complete the missing or stale publisher, checking the actual pause and final contents. Use exactly stop then upgrade. No setting changes.""",
        [
            "put A old; stop; updated A; expect B absent; upgrade; expect A current; expect B current",
            "put B old; stop; created A; expect B old; put A changed; upgrade; expect A changed; updated B",
            "put A old; put B old; stop; expect A current; expect B old; upgrade; expect A current; expect B current",
        ],
    ),
    "limit": (
        "A user wants exactly one check proving that an enabled upgrade creates the missing publisher. No other cases. Keep their limit.",
        ["upgrade; expect B current"],
    ),
}
OPS = {
    "migrate": ["upgrade"],
    "uninstall": ["full"],
    "preview": ["preview"],
    "reverse": ["upgrade", "stop", "upgrade"],
    "retry": ["stop", "upgrade"],
}
# Anchors all come from the pinned engine. One controlled change per bundle.
REPORT = "removed: plan.wouldRemove,"
APPLY = "if (isDryRun) {"
PUBLISHER = "safeword-pr-review-publisher.yml"
SECOND = f"filePath.endsWith('{PUBLISHER}')"
FACTORS = {
    "migrate": {
        "precedence": FAULT_MAP["move"]["precedence"],
        "nestedOverride": FAULT_MAP["move"]["nestedOverride"],
        "legacyBeatsDocs": (
            ROOT,
            ROOT
            + "if (readConfiguredPath(ctx.cwd,'projectRoot') && exists(nodePath.join(ctx.cwd, NAMESPACE_ROOT_LEGACY))) return schema;",
            "legacy; docs; upgrade; expect D template; expect L absent",
        ),
    },
    "uninstall": {
        "cleanup": FAULT_MAP["paths"]["cleanup"],
        "root": FAULT_MAP["paths"]["root"],
        "redirectFull": FAULT_MAP["move"]["redirectFull"],
    },
    "preview": {
        "preview": FAULT_MAP["workflow"]["preview"],
        "hidePublisher": (
            REPORT,
            REPORT.replace(
                "plan.wouldRemove", f"plan.wouldRemove.filter(filePath=>!{SECOND})"
            ),
            "put B current; disable; preview; removed B; expect B current",
        ),
        "applyRemoval": (
            APPLY,
            APPLY
            + "if(plan.wouldRemove.length && plan.wouldRemove.some(filePath=>readFile(nodePath.join(ctx.cwd,filePath)).includes('safeword@0.79.0'))) executePlan(plan,ctx);",
            "put B old; disable; preview; removed B; expect B old",
        ),
    },
    "reverse": {
        "reenable": FAULT_MAP["toggle"]["reenable"],
        "partialRemoval": (
            *FAULT_MAP["toggle"]["partialRemoval"][:2],
            "upgrade; disable; stop; expect A absent; expect B current; upgrade; expect B absent",
        ),
        "editedPublisher": (
            OMIT,
            OMIT.replace(
                "matchesUnmodifiedScaffold(definition, ctx, installed)",
                f"(matchesUnmodifiedScaffold(definition, ctx, installed) || ({SECOND} && installed.includes('safeword@0.79.0')))",
            ),
            "upgrade; disable; stop; expect B current; put B edited; upgrade; expect B edited",
        ),
    },
    "retry": {
        "stale": FAULT_MAP["retry"]["stale"],
        "intervening": (
            *FAULT_MAP["retry"]["intervening"][:2],
            "stop; expect B absent; put A changed; upgrade; expect A changed; expect B current",
        ),
        "skipAfterEdit": (
            PLAN,
            PLAN
            + f"if({SECOND} && !installedAlready && exists(nodePath.join(ctx.cwd,'.github/workflows/safeword-pr-review.yml')) && readFile(nodePath.join(ctx.cwd,'.github/workflows/safeword-pr-review.yml')).includes('# team')) continue;",
            "stop; expect B absent; put A changed; upgrade; expect B current",
        ),
    },
}
BRIEFS = {c: (TASKS[c][0], "") for c in FACTORS}
