"""Verify the saved trial inputs and total measured usage without provider calls."""

import json
import tarfile
from itertools import product

from model import CASES, histories, witnesses
from model import replay as outcome
from trial import HERE, draft, screen


def sensitivity():
    """Post-trial diagnostic. Hold out each observation once."""
    for case in CASES:
        paths = set(histories(case))
        rows = {path: outcome(case, path) for path in paths}
        found = []
        for removed in sorted(paths):
            rest = rows.copy()
            del rest[removed]
            if paths - rest.keys() != {removed}:
                raise ValueError(removed)
            if removed in witnesses(case, rest):
                found.append(removed)
        print(
            f"{case} mutations {len(found)}/{len(paths)} {found}, inventory {len(paths)}/{len(paths)}"
        )


def replay():
    ids = set()
    with tarfile.open(HERE / "receipts.tar.gz") as archive:
        for arm in ("base", "model"):
            dollars = seconds = tokens = approvals = 0
            for case, variant, host in product(CASES, ("gap", "covered"), screen.hosts):
                name = f"{case}-{variant}-{host}-{arm}.json"
                row = json.load(archive.extractfile(name))
                data = row["result"]
                inputs = draft(case, variant == "covered", arm == "model")
                expected = {k: screen.digest(v) for k, v in inputs.items()}
                if not (
                    row["verified"]
                    and row["matches"]
                    and row["lint"] == 0
                    and row["input"] == expected
                    and set(data["review_targets"]) == {screen.feature, screen.ledger}
                    and data["actual_reviewer"] == host
                    and data["reviewer_model"] == screen.hosts[host]
                    and data["status"] == row["checked_status"]
                    and data["review_id"] not in ids
                ):
                    raise ValueError(name)
                ids.add(data["review_id"])
                start, end = row["meter"]
                if start["id"] != end["id"] or end["provider"] != host:
                    raise ValueError(name)
                if host == "claude":
                    dollars += end["cost_usd"]
                else:
                    tokens += end["usage"]["totalTokens"]
                seconds += row["seconds"]
                approvals += data["status"] == "approved"
                print(name, data["status"])
                for finding in data["reviewer_output"]["findings"]:
                    if finding["severity"] == "error":
                        print(" ", finding["message"])
            print(
                f"{arm} approved {approvals}/8, {seconds:.2f} s, "
                f"Claude ${dollars:.6f}, Codex {tokens} tokens"
            )


if __name__ == "__main__":
    replay()
    sensitivity()
