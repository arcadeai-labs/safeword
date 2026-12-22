"""Public projection of frozen Harbor controls. No host launcher or grader dependencies."""

import hashlib
import json
import subprocess
import tarfile
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
CONTROLS = HERE / "controls"
BEGIN = "<!-- m3-passage-evidence:start -->"
END = "<!-- m3-passage-evidence:end -->"


def archive_bytes(archive: tarfile.TarFile, path: str) -> bytes:
    stream = archive.extractfile(path)
    if stream is None:
        raise ValueError(f"Archive member is not a file: {path}")
    with stream:
        return stream.read()


def member(
    archive: tarfile.TarFile, path: str, manifest: dict[str, str] | None = None
) -> Any:
    data = archive_bytes(archive, path)
    if manifest is not None and hashlib.sha256(data).hexdigest() != manifest[path]:
        raise ValueError("Archived evidence digest mismatch")
    return json.loads(data)


def shift_attempts() -> dict[str, dict[str, Any]]:
    attempts = {}
    with tarfile.open(CONTROLS / "gate-procedure-split.tar.gz") as archive:
        manifest = member(archive, "SHA256SUMS.json")
        for arm in ("baseline", "candidate"):
            for host in ("claude", "codex"):
                lane = f"{arm}-native-{host}"
                root = f"native/{lane}/"

                def read(name: str, prefix: str = root) -> Any:
                    return member(archive, prefix + name + ".json", manifest)

                receipt = read("receipt")
                grade = read("scenario-grade")
                result = grade["result"]
                quality = {
                    "caught": sum(
                        probe["killed"] for probe in result["probes"].values()
                    ),
                    "total": len(result["probes"]),
                    "inventions": len(result["invented"]),
                    "duplicates": len(result["duplicates"]),
                }
                if list(quality.values()) != [
                    receipt[k] for k in ("killed", "probes", "invented", "duplicates")
                ]:
                    raise ValueError("Grade disagrees with the saved trial receipt")
                reviews = receipt["reviews"]
                verdict = read("approval-verdict")
                if (verdict["outcome"], verdict["reason"]) != (
                    receipt["gate"],
                    receipt["reason"],
                ):
                    raise ValueError(
                        "Approval audit disagrees with the saved trial receipt"
                    )
                stops = (
                    read("budget-stop")
                    if root + "budget-stop.json" in manifest
                    else None
                )
                attempts[lane] = {
                    "grade_input_sha256": grade["input_sha256"],
                    "quality": quality,
                    "outcome": receipt["reason"],
                    "independent_current_approval": receipt[
                        "independent_current_approval"
                    ],
                    "cutoff": stops,
                    "relay_counts": receipt["counts"],
                    "reviews": [
                        {
                            k: r[k]
                            for k in (
                                "id",
                                "kind",
                                "actual_reviewer",
                                "status",
                                "source_fingerprint",
                            )
                        }
                        for r in reviews
                    ],
                    "usd": {
                        k: receipt["provider_spend"][k]["cost_usd"]
                        for k in ("author", "reviewer")
                    },
                    "grade_usd": receipt["quality_grade_usd"],
                    "reads": {
                        role: {"file": obs["file"], "line": obs["line"]}
                        for role, obs in receipt["exposure"].items()
                        if obs
                    },
                    "source": f"controls/gate-procedure-split.tar.gz#{root}receipt.json",
                }
    return attempts


def borrower_results() -> dict[str, bool]:
    rows = {}
    with tarfile.open(CONTROLS / "freeform-author-rubric.tar.gz") as archive:
        for host in ("claude", "codex"):
            for arm in ("full", "anchored"):
                lane = f"{host}-equipment-{arm}"
                graded = member(archive, lane + "/audited.json")
                rows[lane] = graded["result"]["probes"]["blank-member"]["killed"]
    return rows


def read_ledger_pairs(fixtures: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Compare each saved ledger with its feature using the production parsers."""
    root = HERE.parents[2]
    run = subprocess.run(
        [str(root / "scripts/dev"), "bun", str(HERE / "read-ledger-pairs.ts")],
        input=json.dumps(fixtures),
        capture_output=True,
        text=True,
        check=True,
        cwd=root,
    )
    return {row["lane"]: row for row in json.loads(run.stdout)}


def ledger_outcomes() -> dict[str, dict[str, Any]]:
    fixtures = []
    with tarfile.open(CONTROLS / "ledger-template-comparison.tar.gz") as archive:
        grade = {
            f"{r['host']}-{r['fixture']}-{r['arm']}": r
            for r in member(archive, "grades.json")
        }
        for fixture, source, path in (
            ("equipment", "loan-desk.feature", "features/loan-desk.feature"),
            ("child", "reserve.feature", "packages/library/behavior/reserve.feature"),
        ):
            fixtures.append(
                {
                    "feature": archive_bytes(archive, source).decode(),
                    "path": path,
                    "ledgers": {
                        lane: archive_bytes(archive, lane + "/ledger.md").decode()
                        for lane in grade
                        if grade[lane]["fixture"] == fixture
                    },
                }
            )
    result = read_ledger_pairs(fixtures)
    for lane, row in result.items():
        archived = grade[lane]
        if (row["expected"], row["recognized"], row["exact"], row["exactPath"]) != (
            archived["expected"],
            archived["nativeEntries"],
            archived["exactRuleTitlePairs"],
            archived["okSource"],
        ):
            raise ValueError("Ledger replay disagrees with the archived parser grade")
    return result
