"""Check raw report multiplicity and real upgrade effects after the trial."""

import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import DEV, build

from activation.choice.cases import EDITS, examples


def audit(root):
    build(root, {}, {})
    base = root / "checkout/packages/cli"
    fixture = base / "fixture.js"
    anchor = ", observations };"
    assert fixture.read_text().count(anchor) == 1
    fixture.write_text(
        fixture.read_text().replace(
            anchor,
            ", observations, raw: [result.created, result.updated, result.removed] };",
        )
    )
    source = base / "src/reconcile.ts"
    original = source.read_text()
    samples = list(examples("preview"))
    scenarios = []
    for _, steps, outputs in samples:
        scenarios.append("; ".join(steps))
        # Recreate the same checkout and apply for real. Expect updates on stock only.
        upgrade = steps[:2] + ["upgrade"] + steps[3:5]
        for k, state in zip(("A", "B"), outputs[2:], strict=True):
            end = "edited" if state == "edited" else "current"
            upgrade.append(f"expect {k} {end}")
        scenarios.append("; ".join(upgrade))
    path = root / "scenarios.json"
    path.write_text(json.dumps(scenarios))
    for case in ["clean", "orchard", "harbor"]:
        if case != "clean":
            _, before, after = EDITS[case]
            source.write_text(original.replace(before, after))
        output = root / "build/dist" / f"{case}.js"
        subprocess.run(
            [DEV, "bun", "build", "fixture.js", "--target=bun", "--outfile", output],
            cwd=base,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        rows = json.loads(subprocess.check_output([DEV, "bun", output, path], cwd=base))
        missed = []
        for (key, _, _), preview, apply in zip(
            samples, rows[::2], rows[1::2], strict=True
        ):
            assert apply["status"] == "pass", (case, key, apply)
            assert all(observation[2] for observation in preview["observations"][2:])
            for actions in preview["raw"] + apply["raw"]:
                assert len(set(actions)) == len(actions)
            if list(map(sorted, preview["raw"])) != list(map(sorted, apply["raw"])):
                missed.append(key)
        assert missed == (["old old"] if case == "harbor" else [])
        print(case, len(samples), "comparisons, differences", missed, flush=True)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        audit(Path(tmp))
