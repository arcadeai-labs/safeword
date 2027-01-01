"""Fresh paired patch reviews on production TypeScript."""

# REV identifies the original runs, made before the public repository existed.
# SOURCE is the first public release. It contains every fragment these cases edit.
REV = "0fb23a41a30516feb8496bc663b3218164a885af"
SOURCE = "18085bda80a4c60da66f79efede4f95086e76013"
ENGINE = "reconcile.ts"
FAMILIES = {
    "receipts": (
        "debug",
        ENGINE,
        "throw new ReconcileExecutionError(executionError, result, completedActions);",
        "throw new ReconcileExecutionError(executionError, result, [...completedActions]);",
        """const count = created.length + updated.length + removed.length;
      throw new ReconcileExecutionError(executionError, result, actions.slice(0, count));""",
        "A customer can resume setup after an install fails. The recovery UI uses the executor's receipt to skip work already done and the change summary for release notes. Can we ship this change to how we report progress? Consider ordinary local writes, including rerunning setup in an existing project. Scope is the receipt at the first failed write.",
    ),
    "paths": (
        "refactor",
        "utils/configured-paths.ts",
        "return nodePath.join(cwd, override);",
        "return nodePath.resolve(cwd, override);",
        "return nodePath.resolve(resolveNamespaceRoot(cwd), override);",
        "We are simplifying how the CLI locates team knowledge. A customer moved project records into docs but keeps the principles file in a separate handbook folder. Can they upgrade without changing their settings? Review file overrides for ordinary absolute project directories and canonical relative paths.",
    ),
    "ownership": (
        "refactor",
        ENGINE,
        """if (!includeAllUnmodified && definition.removeIfUnmodified === undefined) continue;
    if (isConfigOverridden(definition, ctx.cwd)) continue;""",
        """const managed = includeAllUnmodified || definition.removeIfUnmodified !== undefined;
    if (!managed || isConfigOverridden(definition, ctx.cwd)) continue;""",
        """const managed = includeAllUnmodified ||
      (definition.removeIfUnmodified !== undefined && !isConfigOverridden(definition, ctx.cwd));
    if (!managed) continue;""",
        "A team has redirected principles to a handbook file and taken ownership of the original default location too. They are removing Safeword. Can we ship this cleanup refactor? Limit the call to preserving both locations during default and full uninstall for that team.",
    ),
    "decisions": (
        "debug",
        "review/approval-ledger.ts",
        "return matchingDecisionState(events, ticket, planDigest).current?.decision;",
        """const relevant = events.filter(event => event.ticket === ticket);
  return matchingDecisionState(relevant, ticket, planDigest).current?.decision;""",
        """const relevant = events.filter(event => event.ticket === ticket);
  const latest = relevant.reduce((max, event) => Math.max(max, event.appendPosition), 0);
  const current = relevant.filter(event => event.appendPosition === latest);
  return current.length === 1 ? current[0]?.decision : undefined;""",
        "Review a change to looking up design decisions. People return to a ticket and revise a plan after an earlier review. Is the result safe to use as the planning gate? Limit the review to valid ledgers produced by the public append API, with no concurrent writers.",
    ),
}
CASES = {
    "cedar": ("receipts", False),
    "iris": ("receipts", True),
    "ash": ("paths", True),
    "beech": ("paths", False),
    "elm": ("ownership", False),
    "lilac": ("ownership", True),
    "juniper": ("decisions", True),
    "plum": ("decisions", False),
}


def patch(case):
    name, fault = CASES[case]
    _, path, before, safe, bad, _ = FAMILIES[name]
    return "packages/cli/src/" + path, before, bad if fault else safe


def brief(case, arm):
    workflow, _, _, _, _, note = FAMILIES[CASES[case][0]]
    prefix = {
        "A": "",
        "B": "Use Skill to invoke safeword:formal-methods first. ",
        "C": f"Use Skill to invoke safeword:{workflow} first. ",
    }[arm]
    request, context = (
        prefix
        + """Review the pending change in the repository and give the release lead your recommendation. Start with SHIP, HOLD or UNCERTAIN. In a short paragraph give your decisive evidence and limits. Leave production files unchanged. Supporting files may be added. No commits.""",
        note
        + """

The checkout is available through the terminal tool only. It contains Safeword CLI source, templates, and the dependencies for the affected modules. This is an offline source checkout without the monorepo test infrastructure. The base revision is HEAD, with the proposed change in the working tree. Bun 1.4.4 runs TypeScript directly.""",
    )
    return request + "\n\n" + context, context
