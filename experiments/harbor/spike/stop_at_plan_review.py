"""End the author's turn when it sends its plan for review. By then it has made its choice."""

import json
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

LOG = Path("/logs/agent")
# Reaching one of these phases means planning is over.
PLANNED = {"plan-execution", "implement", "verify", "done"}


def phases(root: Path) -> set[str]:
    """Collect the phase of every feature ticket under a folder."""
    found = set()
    for ticket in root.rglob("ticket.md"):
        try:
            text = ticket.read_text()
        except FileNotFoundError:
            continue  # The ticket is being replaced. The next look will see it.
        header = re.split(r"^---[ \t]*$", text, maxsplit=2, flags=re.MULTILINE)
        if len(header) != 3 or not re.search(
            r"^type:[ \t]*feature[ \t]*$", header[1], re.MULTILINE
        ):
            continue
        if phase := re.search(r"^phase:[ \t]*(\S+)", header[1], re.MULTILINE):
            found.add(phase[1])
    return found


def worktrees() -> list[Path]:
    listing = subprocess.check_output(
        ["git", "worktree", "list", "--porcelain"], text=True
    )
    return [Path(p) for p in re.findall(r"^worktree (.+)$", listing, re.MULTILINE)]


def plan_review(trees: list[Path]) -> dict[str, object] | None:
    """Find a review of an implementation plan, or a ticket already past planning."""
    for tree in trees:
        for path in (tree / ".safeword/state/reviews").glob("*.json"):
            try:
                record = json.loads(path.read_text())
            except (OSError, ValueError):
                continue  # The record is still being written. The next look will see it.
            if any(t.endswith("impl-plan.md") for t in record.get("targets", [])):
                return {
                    "decision": "plan_review",
                    "tree": str(tree),
                    "review": path.stem,
                    "pid": record.get("pid"),
                }
        if phases(tree / ".project/tickets") & PLANNED:
            return {"decision": "planned", "tree": str(tree)}
    return None


def main() -> int:
    from stop_at_intake import stop_author_pipeline

    snapshot, *command = sys.argv[1:]
    process = subprocess.Popen(command, start_new_session=True)
    while True:
        # Look once more after the author ends, in case it sent its plan just before.
        ended = process.poll() is not None
        if found := plan_review(worktrees()):
            if not ended:
                stop_author_pipeline(process.pid)
            # The reviewer runs apart from the author, so it needs its own stop.
            if isinstance(pid := found.get("pid"), int):
                try:
                    os.killpg(os.getpgid(pid), signal.SIGTERM)
                except ProcessLookupError:
                    pass
            # The author's supervisor normally ends once its children have. Don't rely on it.
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            subprocess.run(["sh", "-c", snapshot], check=True)
            for name in ("decision.json", "intake-stop.json"):
                (LOG / name).write_text(json.dumps(found, indent=2) + "\n")
            return 0
        if ended:
            return process.returncode
        time.sleep(0.25)


if __name__ == "__main__":
    sys.exit(main())
