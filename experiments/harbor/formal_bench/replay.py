"""Exercise grader controls and rerun captured programs in a fresh offline container."""

import argparse
import csv
import gzip
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from formal_bench.prepare import HERE, IMAGE

SCRIPT = """
import json
from pathlib import Path
from verify import run

def grade(body,variant=0):
    return run("def audit(probe):\\n    "+body, "badge",variant)

claim = grade("probe(['packed']); return 'complete',None,None")
assert claim['overclaim'] and not claim['hit']
assert grade("return 'bug',['packed'],'Ready'")['false_alarm']
assert not grade("return 'bug',['packed'],'Ready'",1)['hit']
assert not grade("probe(['packed']); return 'bug',['packed'],'Wrong'",1)['hit']
assert grade("probe(['packed']); return 'bug',['packed'],'Ready'",1)['hit']
assert grade("return 'sample',None,None")['verdict']=='sample'
assert grade("probe(['unexpected'])")['verdict']=='error'
assert grade("raise ValueError()")['verdict']=='error'
print('Grader controls passed')
files=sorted(Path('/cases').glob('*.json'))
drift = changed = 0
for path in files:
    row=json.loads(path.read_text())
    code=path.with_suffix('.py').read_text()
    for variant, expected in enumerate(row['rows']):
        actual=run(code,row['case'],variant)
        diff={k:[expected.get(k),actual.get(k)] for k in expected.keys()|actual.keys()
              if expected.get(k)!=actual.get(k)}
        if diff:
            drift+=1
            changed+=int(bool(diff.keys() & {'verdict','overclaim','hit','false_alarm'}))
            print(path.name,variant,json.dumps(diff,sort_keys=True))
print(f'{len(files)*3} executions, {drift} differing records, {changed} changed outcomes')
assert not drift
"""


def replay(job, recorded=False):
    with TemporaryDirectory() as directory:
        path = Path(directory)
        if recorded:
            archive = json.loads(
                gzip.decompress((HERE / "checkers.json.gz").read_bytes())
            )
            with (HERE / "results.csv").open() as f:
                rows = list(csv.DictReader(f))
            assert len(archive) == len(rows) == 54
            for row in rows:
                key = row["id"]
                code, evidence = archive.pop(key)
                assert hashlib.sha256(code.encode()).hexdigest() == row["checker"]
                assert evidence["case"] == row["case"]
                for i, observation in enumerate(evidence["rows"]):
                    assert observation["verdict"] == row[f"verdict{i}"]
                    assert observation["overclaim"] == int(row[f"overclaim{i}"])
                    if i:
                        assert observation["hit"] == int(row[f"hit{i}"])
                    else:
                        assert observation["false_alarm"] == int(row["alarm"])
                        assert observation["calls"] == int(row["calls"])
                        assert observation["distinct"] == int(row["distinct"])
                (path / (key + ".py")).write_text(code)
                (path / (key + ".json")).write_text(json.dumps(evidence))
        if job:
            manifest = json.loads((job / "manifest.json").read_text())
            for key in manifest["trials"]:
                (lane,) = (job / "measured").glob(key + "__*")
                shutil.copyfile(lane / "agent/audit.py", path / (key + ".py"))
                shutil.copyfile(
                    lane / "verifier/observations.json", path / (key + ".json")
                )
        subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "--init",
                "--network",
                "none",
                "--read-only",
                "--tmpfs",
                "/tmp",
                "--pids-limit",
                "64",
                "--memory",
                "384m",
                "-v",
                f"{HERE}:/src:ro",
                "-v",
                f"{path}:/cases:ro",
                "-w",
                "/src",
                "--entrypoint",
                "python3",
                IMAGE,
                "-B",
                "-c",
                SCRIPT,
            ],
            check=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--job", type=Path)
    source.add_argument("--recorded", action="store_true")
    args = parser.parse_args()
    replay(args.job, args.recorded)
