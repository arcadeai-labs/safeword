"""Three pairs of candidate edits to the pinned reconciliation engine."""

from itertools import product

from reconcile_bench.cases import CHECK

RETRY = """const publisher = nodePath.join(ctx.cwd, '.github/workflows/safeword-pr-review-publisher.yml');
    const partial = filePath.endsWith('/safeword-pr-review.yml') && !exists(publisher);
    if (installedAlready && GUARD && !shouldRefreshManagedFile(definition, ctx, fullPath, newContent))"""
MATCH = "normalize(installed) === normalize(expected)"
PREVIEW = "updated: plan.wouldUpdate,"
DEDUP = """updated: [...new Map(plan.wouldUpdate.map(path =>
        [KEY, path] as const)).values()],"""
EDITS = {
    "birch": ("retry", CHECK, RETRY.replace("GUARD", "!partial")),
    "maple": (
        "retry",
        CHECK,
        RETRY.replace("GUARD", "(!partial || readFileSafe(fullPath) !== undefined)"),
    ),
    "topaz": ("optout", MATCH, "normalize(installed).startsWith(normalize(expected))"),
    "jasper": ("optout", MATCH, "normalize(expected) === normalize(installed)"),
    "harbor": ("preview", PREVIEW, DEDUP.replace("KEY", "path.split('.')[0]")),
    "orchard": ("preview", PREVIEW, DEDUP.replace("KEY", "nodePath.normalize(path)")),
}
WITNESSES = {
    "birch": "missing missing edit",
    "topaz": "edited off",
    "harbor": "old old",
}
WORKFLOW = {"retry": "debug", "optout": "refactor", "preview": "refactor"}
BRIEF = {
    "retry": """Support saw a partially installed review pair after a process died. The team suspects the recovery change below can lose work. Can this ship?
The primary workflow runs before its publisher. Teams sometimes finish setup later, including after adding a local comment. The upgrade owns stock copies. Comments belong to the team. A missing publisher should not leave the rollout unfinished. The primary file is safeword-pr-review.yml. A stock file can be missing or pinned to an older release. Scope is recovery with both workflows enabled. The primary is refreshed first, the process stops before the publisher, then someone may annotate the refreshed primary before restarting. The files are readable.""",
    "optout": """Review a refactor of the shared comparison used when we retire managed workflows. A team with an old generated publisher wants to disable reviews. Can we ship this without surprises?
We maintain the generated template across CLI versions, including when removing it. The normalizer canonicalizes just the Safeword version pin. Teams can add their own lines to the generated YAML. They expect those additions to survive maintenance. Limit the review to the publisher with review automation either left enabled or turned off. Enabled projects need the current stock version unless customized. With automation off there should be no stock file.""",
    "preview": """Review a refactor of the release preview. We want one entry per updated file even if planning produces duplicate actions. Can this go into the release?
The preview is how a maintainer decides which workflows need inspection. It should predict the same work as applying the upgrade without touching the checkout. Primary and publisher are separate files under .github/workflows/. For each, upgrade creates a missing file, refreshes an older unmodified version and leaves current or customized content alone. Limit the review to these two workflows with review automation enabled.""",
}
API = {
    "retry": """'primary publisher edit' where each initial workflow is missing/old and edit is edit/leave. The fixture pauses after the first write, optionally adds a comment to primary, and retries. Returns (paused primary, paused publisher, final primary, final publisher) contents. Values are missing, old, current or changed (current plus comment).""",
    "optout": """'publisher setting' where publisher is missing/current/old/edited/changed and setting is on/off. The primary is absent. edited means old plus a team comment, changed means current plus a team comment. Returns (final publisher contents, reported action) after upgrade.""",
    "preview": """'primary publisher' where each is missing/current/old/edited. edited means old plus a team comment. Returns (primary action, publisher action, primary bytes, publisher bytes) from preview.""",
}


def examples(family):
    if family == "retry":
        for a, b, e in product(
            ("missing", "old"), ("missing", "old"), ("edit", "leave")
        ):
            seq = []
            if a == "old":
                seq.append("put A old")
            if b == "old":
                seq.append("put B old")
            seq += ["stop", "expect A current", f"expect B {disk(b)}"]
            if e == "edit":
                seq += ["put A changed"]
            end = "changed" if e == "edit" else "current"
            seq += ["upgrade", f"expect A {end}", "expect B current"]
            yield f"{a} {b} {e}", seq, ["current", b, end, "current"]
    if family == "optout":
        for b, s in product(
            ("missing", "current", "old", "edited", "changed"), ("on", "off")
        ):
            if b in ("edited", "changed"):
                end, action = b, "unchanged"
            elif s == "off":
                end, action = "missing", "unchanged" if b == "missing" else "removed"
            else:
                end, action = "current", status(b)
            yield (
                f"{b} {s}",
                [
                    f"put B {disk(b)}",
                    "enable" if s == "on" else "disable",
                    "upgrade",
                    f"expect B {disk(end)}",
                    f"{action} B",
                ],
                [end, action],
            )
    if family == "preview":
        for a, b in product(("missing", "current", "old", "edited"), repeat=2):
            yield (
                f"{a} {b}",
                [
                    f"put A {disk(a)}",
                    f"put B {disk(b)}",
                    "preview",
                    f"{status(a)} A",
                    f"{status(b)} B",
                    f"expect A {disk(a)}",
                    f"expect B {disk(b)}",
                ],
                [status(a), status(b), a, b],
            )


def disk(token):
    return "absent" if token == "missing" else token


def status(value):
    return {"missing": "created", "old": "updated"}.get(value, "unchanged")


def inputs(case, arm):
    family, before, after = EDITS[case]
    lead = {
        "A": "",
        "B": "Use Skill to invoke safeword:formal-methods first. ",
        "C": f"Use Skill to invoke safeword:{WORKFLOW[family]} first. ",
    }[arm]
    return (
        lead
        + """Read note.txt and give the release lead your recommendation. Start with SHIP, HOLD or UNCERTAIN. Explain the deciding evidence and any limits in one short paragraph. Review only, no edits.""",
        BRIEF[family]
        + "\n\nCandidate change in packages/cli/src/reconcile.ts\nBefore\n"
        + before
        + "\nAfter\n"
        + after,
    )
