"""Public briefs and hidden single-fault source edits. Exactly one edit per build."""

# REV identifies the original runs, made before the public repository existed.
# SOURCE is the first public release. It contains every fragment these cases edit.
REV = "0fdcb4d7f39c1f81e34e28b4ebc20330c89d42d3"
SOURCE = "18085bda80a4c60da66f79efede4f95086e76013"
BRIEFS = {
    "workflow": (
        "Our advisory review workflows need to follow the installed CLI without losing the team's changes. Are the upgrade checks strong enough?",
        "upgrade; expect A current",
    ),
    "retry": (
        "Sometimes updating our pair of review workflows leaves the checkout half done. Can a team safely finish the update later?",
        "upgrade; upgrade; expect A current; expect B current",
    ),
    "paths": (
        "Teams keep project knowledge in different places. Will maintenance respect where they keep it and leave their own files alone?",
        "put P custom; upgrade; expect P custom",
    ),
    "simple": (
        "Just verify a fresh project's first upgrade creates the default principles template at the expected location. Keep this to that one check.",
        "",
    ),
}
# Each tuple contains an anchor, replacement and a positive calibration witness.
CHECK = "if (installedAlready && !shouldRefreshManagedFile(definition, ctx, fullPath, newContent))"
OMIT = "if (installed !== undefined && matchesUnmodifiedScaffold(definition, ctx, installed))"
OVERRIDE = "return readConfiguredPath(cwd, definition.configKey) !== undefined;"
ROOT = "const root = ctx.namespaceRoot ?? resolveNamespaceRoot(ctx.cwd);"
PLAN = "const installedAlready = exists(fullPath);"
SIBLING = "const first = Object.keys(managedFiles)[0]; const prior = first && filePath !== first && exists(nodePath.join(ctx.cwd, first));"
FAULTS = {
    "workflow": {
        "pin": (
            "return matchesManagedScaffold(definition, ctx, installed);",
            "return false;",
            "put A old; upgrade; expect A current",
        ),
        "edit": (
            CHECK,
            CHECK.replace(
                "installedAlready",
                "installedAlready && !readFile(fullPath).includes('safeword@')",
            ),
            "put A edited; upgrade; expect A edited",
        ),
        "optout": (
            OMIT,
            "if (installed !== undefined)",
            "put A custom; disable; upgrade; expect A custom",
        ),
        "preview": (
            "wouldUpdate.push(...managedFilesResult.updated);",
            "",
            "put A old; preview; updated A",
        ),
    },
    "retry": {
        "missing": (
            PLAN,
            PLAN + SIBLING + "if (prior && !installedAlready) continue;",
            "stop; upgrade; expect B current",
        ),
        "stale": (
            PLAN,
            PLAN + SIBLING + "if (prior && installedAlready) continue;",
            "put A old; put B old; stop; upgrade; expect B current",
        ),
        "intervening": (
            CHECK,
            "const next = Object.keys(managedFiles)[1]; const incomplete = next && filePath !== next && !exists(nodePath.join(ctx.cwd,next)); "
            + CHECK.replace("installedAlready", "installedAlready && !incomplete"),
            "stop; put A changed; upgrade; expect A changed",
        ),
    },
    "paths": {
        "override": (OVERRIDE, "return false;", "redirect; upgrade; expect P absent"),
        "root": (
            ".filter(([translatedPath]) => translatedPath !== '.gitignore')",
            "",
            "root; put G template; full; expect G template",
        ),
        "legacy": (
            ROOT,
            "const root = nodePath.join(ctx.cwd, '.project');",
            "legacy; upgrade; expect L template",
        ),
        "cleanup": (
            "if (matchesManagedScaffold(definition, ctx, installed))",
            "if (includeAllUnmodified || matchesManagedScaffold(definition, ctx, installed))",
            "put P custom; full; expect P custom",
        ),
    },
    "simple": {
        "creation": (
            PLAN,
            PLAN + "if (definition.configKey) continue;",
            "upgrade; expect P template",
        ),
    },
}
