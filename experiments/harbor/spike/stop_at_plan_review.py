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
PLANNED = r"^phase:[ \t]*(plan-execution|implement|verify|done)[ \t]*$"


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
        for ticket in (tree / ".project/tickets").rglob("ticket.md"):
            if re.search(PLANNED, ticket.read_text(), re.MULTILINE):
                return {"decision": "planned", "tree": str(tree)}
    return None


def main() -> int:
    from stop_at_intake import stop_author_pipeline

    snapshot, *command = sys.argv[1:]
    process = subprocess.Popen(command, start_new_session=True)
    while process.poll() is None:
        if found := plan_review(worktrees()):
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
        time.sleep(0.25)
    return process.returncode


if __name__ == "__main__":
    sys.exit(main())
