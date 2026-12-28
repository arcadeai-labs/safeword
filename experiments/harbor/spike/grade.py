"""Record whether the author reached its decision. People judge the decision itself."""

import json
from pathlib import Path


def grade(logs: Path) -> dict[str, int]:
    decided = int((logs / "decision.json").is_file())
    return {"reward": decided, "conclusive": decided}


if __name__ == "__main__":
    result = grade(Path("/logs/agent"))
    Path("/logs/verifier/reward.json").write_text(json.dumps(result) + "\n")
