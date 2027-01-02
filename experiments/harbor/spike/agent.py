"""Take an author from approved scenarios to its decision about a spike."""

import json
import re
import shlex
import tarfile
from pathlib import Path

from delivery.agent import DeliveryAgent
from harbor.environments.base import BaseEnvironment
from intake.agent import BASE, CLAUDE, LOG, WIPE_LOGINS, IntakeAgent

from .stop_at_plan_review import PLANNED, phases

REPLY = (
    "Approved. Use your recommendation for anything still open and keep going until "
    "the implementation plan has been reviewed. Stop before writing the feature."
)
MAX_REPLIES = 4
# A spike and the plan after it can each live in their own worktree, outside /app.
SNAPSHOT = r"""
set -eu
out=%s
mkdir -p "$out"
git worktree list --porcelain > "$out/worktrees.txt"
git log --all --graph --format='%%h %%ct %%d %%s' > "$out/history.txt"
sed -n 's/^worktree //p' "$out/worktrees.txt" | while read -r tree; do
  [ -d "$tree/.project/tickets" ] || continue
  copy="$out/trees$tree"
  mkdir -p "$copy"
  cp -R "$tree/.project/tickets" "$copy/"
  git -C "$tree" status --porcelain > "$copy/status.txt"
done
tar -czf "$out.tar.gz" -C "$out" .
"""

# The scenarios were reviewed before the run, so only the later phases still need a review.
KEEP_APPROVAL = """
const fs = require("fs"), file = ".safeword/config.json";
const config = JSON.parse(fs.readFileSync(file, "utf8"));
config.reviewGate = ["plan-implementation", "plan-execution", "implement", "verify"];
fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\\n");
"""

# A mention in the message that ends a turn ends the run. An offer waits for an answer, so it
# always ends the turn. A person reads whether it was an offer or a reason not to.
SPIKE = re.compile(r"\bspikes?\b", re.IGNORECASE)


def approval(message: str) -> str | None:
    """Answer Safeword's request to approve the scenarios, which only accepts these replies."""
    if line := re.search(r"Approve scenarios [0-9a-f-]{36}", message):
        return line.group()
    if message.rstrip().endswith("Approve these scenarios and start planning?"):
        return "Yes"
    return None


class SpikeAgent(DeliveryAgent):
    @staticmethod
    def name() -> str:
        return "spike-assessment"

    async def setup(self, environment: BaseEnvironment) -> None:
        await IntakeAgent.setup(self, environment)
        self.environment = environment
        try:
            # The project starts with its scenarios approved, just before the old checkpoint.
            await environment.upload_file(self.bundle / "seed.tar", f"{BASE}/seed.tar")
            await environment.upload_file(
                Path(__file__).with_name("stop_at_plan_review.py"),
                f"{BASE}/stop_at_plan_review.py",
            )
            await self.checked(
                environment,
                f"tar --no-same-owner -xf {BASE}/seed.tar -C /app && node -e {shlex.quote(KEEP_APPROVAL)}"
                " && git add -A && git commit -qm 'Approve the scenarios'"
                " && git switch -qc feature",
            )
        except BaseException:
            await self.checked(environment, WIPE_LOGINS)
            raise

    def author_command(self, instruction: str, output: str, step: int) -> str:
        invocation = self.author_invocation(instruction, output, step)
        snapshot = shlex.quote(SNAPSHOT % f"{LOG}/turns/stop")
        return f"python3 {BASE}/stop_at_plan_review.py {snapshot} {invocation}"

    def author_invocation(self, instruction: str, output: str, step: int) -> str:
        command = super().author_invocation(instruction, output, step)
        # Claude refuses file edits outside /app in a headless run. A spike needs its own
        # worktree next to /app. Safeword's own edit rules still apply there.
        return command.replace(
            f"Read(/{CLAUDE}/**)", "Read(//**),Edit(//**),Write(//**)", 1
        )

    async def route(
        self, directory: Path, step: int, message: str
    ) -> tuple[str, str | None]:
        (directory / f"{step:02d}-request.md").write_text(message)
        remote = f"{LOG}/turns/{step:02d}"
        await self.checked(self.environment, SNAPSHOT % remote)
        local = directory / f"{step:02d}-snapshot"
        await self.environment.download_file(f"{remote}.tar.gz", f"{local}.tar.gz")
        with tarfile.open(f"{local}.tar.gz") as snapshot:
            snapshot.extractall(local, filter="data")
        reached = phases(local)
        approved = approval(message)
        decision = None
        if reached & PLANNED:
            decision = "planned"
        elif not approved and SPIKE.search(message):
            decision = "spike_mentioned"
        if decision:
            await self.record(self.environment, "decision.json", {"decision": decision})
        finished = decision or step > MAX_REPLIES
        reply = None if finished else approved or REPLY
        (directory / f"{step:02d}-turn.json").write_text(
            json.dumps(
                {
                    "phases": sorted(reached),
                    "decision": decision,
                    "reply": reply,
                },
                indent=2,
            )
            + "\n"
        )
        if reply is None:
            return "finish", None
        return "reply", reply
