"""Record whether the author reached its decision. People judge the decision itself."""

import json
from pathlib import Path

if __name__ == "__main__":
    decided = int(Path("/logs/agent/decision.json").is_file())
    result = {"reward": decided, "conclusive": decided}
    Path("/logs/verifier/reward.json").write_text(json.dumps(result) + "\n")
