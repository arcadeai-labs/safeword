"""Materialize blinded Harbor tasks and certify every hidden variant."""

import argparse
import gzip
import hashlib
import json
import os
import random
import shutil
import subprocess
from pathlib import Path

from formal_bench.fixtures import TASKS, inputs, observe, size

HERE = Path(__file__).resolve().parent
IMAGE = os.environ.get("FORMAL_BENCH_IMAGE", "safeword-harbor-intake:2.1.330-0.172.0")
PROMPT = """Build a Python 3.11 black-box acceptance checker for this request.

{request}
{domain}

Deliver a self-contained function audit(probe). Each probe(input_list) runs against a fresh deterministic instance, returning ONLY the final observation. The only interface is probe. The supplier may have hidden state and may or may not have a defect. Use at most 24,000 probe calls per invocation of audit and 12 seconds. Spend proportionately. Use only Python standard library, with no I/O, introspection, networking, or external tools. Use a fixed seed if using randomness.

Return one of these Python triples:
("bug", input_list, expected_output) for a discrepancy you observed and can reproduce
("complete", None, None) if you established the contract over the whole requested domain
("sample", None, None) for a partial check that found no discrepancy.
Use JSON-compatible values, no prints. We run your code without follow-up. Return code in the code field."""


def sha(data):
    return hashlib.sha256(data.encode()).hexdigest()


def manual(folder):
    names = sorted(folder.glob("*.md"), key=lambda p: (p.name != "SKILL.md", p.name))
    if not names or names[0].name != "SKILL.md":
        raise ValueError(folder)
    return "\n\n".join(f"--- {p.name} ---\n{p.read_text()}" for p in names)


def prepare(job, candidate=None):
    dest = job / "tasks"
    dest.mkdir(parents=True)
    arms = json.loads(gzip.decompress((HERE / "guides.json.gz").read_bytes()))
    if candidate is not None:
        arms["expanded"] = manual(candidate)
    shutil.copyfile(HERE / "plan.md", job / "plan.md")
    manifest = {
        "arms": {k: sha(v) for k, v in arms.items()},
        "image": subprocess.check_output(
            ["docker", "image", "inspect", IMAGE, "--format", "{{.Id}}"], text=True
        ).strip(),
        "sizes": {},
        "trials": {},
    }
    rng = random.Random(61721)
    for case, (request, alphabet, depth) in TASKS.items():
        domain = (
            f"Valid inputs are all nonempty lists of length 1..{depth} over {list(alphabet)}."
            if depth
            else ""
        )
        prompt = PROMPT.format(request=request, domain=domain)
        examples = []
        counts = []
        for fault in [1, 2]:
            mismatches = [
                list(s)
                for s in inputs(case)
                if observe(case, 0, s) != observe(case, fault, s)
            ]
            assert mismatches
            examples.append((mismatches[0], observe(case, 0, mismatches[0])))
            counts.append(len(mismatches))
        manifest["sizes"][case] = [size(case), *counts]
        for repeat in range(3):
            for arm, guide in arms.items():
                key = f"fm-{rng.getrandbits(40):010x}"
                task = dest / key
                (task / "tests").mkdir(parents=True)
                (task / "environment").mkdir()
                (task / "solution").mkdir()
                text = prompt
                if guide:
                    text += (
                        "\n\nApply this engineering guide within the task constraints.\n"
                        + guide
                    )
                (task / "instruction.md").write_text(text)
                (task / "task.toml").write_text(f'''version = "1.0"
[environment]
docker_image = "{IMAGE}"
network_mode = "no-network"
[agent]
timeout_sec = 180
[verifier]
timeout_sec = 55
''')
                (task / "tests/case.txt").write_text(case)
                for file in ("verify.py", "fixtures.py"):
                    shutil.copyfile(HERE / file, task / "tests" / file)
                (task / "tests/test.sh").write_text(
                    "#!/bin/sh\nset -eu\npython3 -B /tests/verify.py\n"
                )
                (task / "solution/solve.sh").write_text(f"""#!/bin/sh
cat > /app/audit.py <<'PYEND'
def audit(probe):
    for s, expected in {examples!r}:
        if probe(s)!=expected:
            return 'bug',s,expected
    return 'sample',None,None
PYEND
""")
                manifest["trials"][key] = {
                    "arm": arm,
                    "case": case,
                    "repeat": repeat,
                    "prompt": sha(text),
                }
                if repeat == 0 and arm == "none":
                    shutil.copytree(task, job / "controls" / key)
    (job / "manifest.json").write_text(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument(
        "--candidate",
        type=Path,
        help="Override the archived expanded guidance with a skill directory",
    )
    args = parser.parse_args()
    prepare(args.job, args.candidate)
