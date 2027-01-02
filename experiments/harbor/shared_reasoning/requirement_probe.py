"""Independent finite check of the preview requirement and replay of frozen reviews."""

from collections import Counter
from itertools import batched, combinations, product
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.cases import REV, SOURCE
from reconcile_bench.grade import grade
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.requirements import FIELDS, witnessed
from shared_reasoning.run_selective import ARMS, REPEATS, TASKS
from shared_reasoning.selective import execute, read, validate, within_request

FILES = ("A", "B")
OLD = set(TASKS["preview"][-1])


def masks():
    for size in range(1, len(FIELDS) + 1):
        for subset in combinations(sorted(FIELDS), size):
            yield frozenset(subset)


def example(stale, edited_value, fields):
    edited = "B" if stale == "A" else "A"
    before = {stale: "old", edited: edited_value}
    steps = [f"put {k} {before[k]}" for k in FILES] + ["preview"]
    for k in FILES:
        if "report" + k in fields:
            steps.append(("updated " if k == stale else "unchanged ") + k)
        if "disk" + k in fields:
            steps.append(f"expect {k} {before[k]}")
    return "; ".join(steps)


def cases():
    for stale, edit, fields in product(FILES, ("edited", "changed"), masks()):
        yield example(stale, edit, fields), fields


def model():
    """Each set bit represents a wrong public observation at the same preview."""
    counts = Counter()
    for fields, wrong in product(masks(), masks()):
        # A conjunction of assertions rejects a trace iff an observed field differs.
        rejected = bool(fields & wrong)
        counts[len(fields), "trials"] += 1
        counts[len(fields), "accepted_bad"] += not rejected
    return counts


def paired_cases():
    """Swap the roles after resetting both files. Respect the 12-step ceiling."""
    for first, second in product(masks(), repeat=2):
        if 6 + len(first) + len(second) <= 12:
            yield (
                example("A", "edited", first) + "; " + example("B", "edited", second),
                (first, second),
            )


def mutations():
    # Only the two workflow fixtures are touched in disposable projects.
    paths = {
        "A": ".github/workflows/safeword-pr-review.yml",
        "B": ".github/workflows/safeword-pr-review-publisher.yml",
    }
    both = " && ".join(f"exists(nodePath.join(ctx.cwd, '{p}'))" for p in paths.values())
    witness = example("A", "edited", FIELDS)
    faults = {}
    for k, path in paths.items():
        anchor = "updated: plan.wouldUpdate,"
        changed = f"""updated: plan.wouldUpdate.includes('{path}')
        ? plan.wouldUpdate.filter(p => p !== '{path}')
        : [...plan.wouldUpdate, '{path}'],"""
        faults["report" + k] = (anchor, changed, witness)
        anchor = "if (isDryRun) {\n    return {"
        changed = f"""if (isDryRun) {{
    if ({both}) writeFile(nodePath.join(ctx.cwd, '{path}'), 'unexpected change');
    return {{"""
        faults["disk" + k] = (anchor, changed, witness)
    # A distinct history-sensitive check. Only execute a plan that refreshes A.
    anchor = "if (isDryRun) {\n    return {"
    changed = anchor.replace(
        "return {",
        f"if (plan.wouldUpdate.includes('{paths['A']}')) executePlan(plan, ctx);\n    return {{",
    )
    faults["applyOnA"] = (anchor, changed, witness)
    return faults


def probe(engine, tests):
    results = {}
    for group in batched(sorted(set(tests)), 6):
        data = grade(engine, sorted(FIELDS | OLD), list(group))
        for i, test in enumerate(group):
            assert data["clean"][i]["status"] == "pass", test
            observed = set()
            for key, evidence in data["faults"].items():
                row = evidence["rows"][i]
                assert row["status"] in {"pass", "fail"}
                if row["status"] == "fail":
                    observed.add(key)
                if key in FIELDS:
                    for command, _, passed in row["observations"]:
                        if not passed:
                            field = (
                                "disk" if command.startswith("expect ") else "report"
                            ) + command.split()[1]
                            assert field == key, (test, key, row)
            results[test] = observed
    return results


def main():
    print("Original revision", REV, "rebuilt from", SOURCE)
    print("Model", dict(model()))
    archive = read("selective.json.gz")
    index = validate(archive)
    frozen = {
        (arm, n): index["preview", n, arm]["answer"]["tests"][0]
        for arm in ARMS
        for n in range(REPEATS)
    }
    generated = dict(cases())
    paired = dict(paired_cases())
    report_only = example("A", "edited", {"reportA", "reportB"})
    masked = report_only + "; put A old; expect A old; expect B edited"
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        # A dry-run fault also affects the stop fixture. Only use these
        # extra builds for the preview probe. Frozen grading uses its original keys.
        build(
            root,
            ALL | {"probe": TASKS["preview"][1:3]},
            FAULT_MAP | {"probe": mutations()},
        )
        engine = root / "build"
        assert execute(archive, engine) == archive["observations"]
        print(
            "Original observations reproduced for",
            len(frozen),
            "preview and",
            len(index) - len(frozen) - len(TASKS) * REPEATS,
            "other review sessions",
        )
        evidence = probe(engine, [*generated, *paired, *frozen.values(), masked])
        split = report_only + "; " + example("B", "edited", {"diskA", "diskB"})
        control = example("A", "edited", FIELDS)
        history = grade(engine, ["applyOnA"], [split, control])
        assert all(row["status"] == "pass" for row in history["clean"])
        assert history["faults"]["applyOnA"]["caught"] == [1]
        assert FIELDS | OLD <= evidence[split] and not witnessed(split)
        print("Split witness survives conditional write:", split)

    scores = Counter()
    for test, fields in generated.items():
        assert evidence[test] & FIELDS == fields, (test, fields, evidence[test])
        assert witnessed(test) == (fields == FIELDS)
        complete = OLD <= evidence[test]
        scores[len(fields), "tests"] += 1
        scores[len(fields), "old_max"] += complete
        if complete and fields != FIELDS:
            scores[len(fields), "incomplete_max"] += 1
    print("Implementation", dict(scores))
    assert evidence[masked] & FIELDS == FIELDS - {"diskA"} and not witnessed(masked)
    print("Rewrite before observing", sorted(evidence[masked]))
    for steps in (8, 9, 10, 11, 12):
        counts = Counter()
        for test, (first, second) in paired.items():
            if len(test.split(";")) > steps:
                continue
            assert evidence[test] & FIELDS == first | second, test
            assert witnessed(test) == (FIELDS in (first, second)), test
            counts["histories"] += 1
            counts["aggregate"] += FIELDS <= evidence[test]
            counts["witness"] += witnessed(test)
        print("Two previews at bound", steps, dict(counts))
    for key, t in frozen.items():
        print(
            key,
            within_request("preview", t),
            witnessed(t),
            sorted(evidence[t] & FIELDS),
            t,
        )


if __name__ == "__main__":
    main()
