"""Score a finished build: working code, a closed ticket and an independent review."""

import json
import re
import sys
from pathlib import Path
from typing import Any


def is_closed(ticket: str) -> bool:
    header = re.split(r"^---[ \t]*$", ticket, maxsplit=2, flags=re.MULTILINE)
    return len(header) == 3 and bool(
        re.search(r"^type:[ \t]*feature[ \t]*$", header[1], re.MULTILINE)
        and re.search(r"^phase:[ \t]*done[ \t]*$", header[1], re.MULTILINE)
        # Phase turns done first, while Safeword can still refuse to close the ticket.
        and re.search(r"^status:[ \t]*done[ \t]*$", header[1], re.MULTILINE)
    )


CROSS_AGENT_REVIEWERS = {"claude", "codex"}
INVALID_STOPS = {
    "author_model_mismatch",
    "author_usage_unpriced",
    "unpriced_reviewer_usage",
}


def is_independent(record: dict[str, Any], author: str, reviewer: str) -> bool:
    data = (record.get("result") or {}).get("data") or {}
    if author in {"antigravity", "grok"}:
        allowed = CROSS_AGENT_REVIEWERS
        authors = {author, "cursor"} if author == "grok" else {author}
    else:
        allowed = {reviewer} - {author}
        authors = {author}
    return (
        record.get("state") == "completed"
        and data.get("status") == "approved"
        and data.get("independence") == "cross-agent"
        and data.get("author_agent") in authors
        and data.get("actual_reviewer") in allowed
    )


def grade(app: Path, logs: Path, feature: bool) -> dict[str, int]:
    setup = json.loads((logs / "agent/setup-evidence.json").read_text())
    records = [
        json.loads(path.read_text())
        for path in (app / ".safeword/state/reviews").glob("*.json")
    ]
    result = {
        "feature_works": int(feature),
        "ticket_done": int(
            any(
                is_closed(path.read_text())
                for path in (app / ".project/tickets").rglob("ticket.md")
            )
        ),
        "independent_reviews": sum(
            is_independent(record, setup["host"], setup["reviewer"])
            for record in records
        ),
    }
    stop = logs / "agent/budget-stop.json"
    stopped = stop.is_file()
    # The wrong model or unknown spend breaks the comparison, even for working code.
    invalid = stopped and json.loads(stop.read_text()).get("reason") in INVALID_STOPS
    passed = all(result.values()) and not invalid
    # A trial cut off by its budget shows nothing about Safeword either way.
    conclusive = passed or not stopped
    return {"reward": int(passed), "conclusive": int(conclusive), **result}


if __name__ == "__main__":
    app, logs = Path(sys.argv[1]), Path(sys.argv[2])
    result = grade(app, logs, sys.argv[3] == "1")
    (logs / "verifier/reward.json").write_text(json.dumps(result) + "\n")
