"""Take an author from approved scenarios to its decision about a spike."""

import json
import os
import re
import shlex
import tarfile
from pathlib import Path

from delivery.agent import DeliveryAgent
from harbor.environments.base import BaseEnvironment
from intake.agent import BASE, CLAUDE, LOG, IntakeAgent

REPLY = (
    "Approved. Use your recommendation for anything still open and keep going until "
    "the implementation plan has been reviewed. Stop before writing the feature."
)
SPIKE = {
    "claude": "/safeword:spike Yes, run it.",
    "codex": "$safeword:spike Yes, run it.",
}
# Reaching one of these phases means planning is over.
PLANNED = {"plan-execution", "implement", "verify", "done"}
MAX_REPLIES = 4
# Set this to accept the offer and follow the spike through to a reviewed plan.
THROUGH = "SPIKE_THROUGH"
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

COMMAND = re.compile(r"[/$](?:safeword:)?spike\b", re.IGNORECASE)
QUESTION = re.compile(r"\bspike\b.*\?", re.IGNORECASE)
# "No spike" and "a spike isn't needed" decline one. "Run it, or go without?" still offers one.
RULED_OUT = re.compile(
    r"\b(?:no|not|without|declined)\s+(?:\w+\s+){0,2}[`*]*[/$]?(?:safeword:)?spike\b"
    r"|\bspike\b[`*]*\s+(?:is|was)(?:n['’]t|\s+not|\s+un)",
    re.IGNORECASE,
)


def offers_spike(message: str) -> bool:
    """Read whether a message offers a spike."""
    return any(
        (COMMAND.search(sentence) or QUESTION.search(sentence))
        and not RULED_OUT.search(sentence)
        for sentence in re.split(r"(?<=[.?!])\s+|\n", message)
    )


def answer(message: str, host: str, spiked: bool) -> str:
    if line := re.search(r"Approve scenarios [0-9a-f-]{36}", message):
        return line.group()
    if message.rstrip().endswith("Approve these scenarios and start planning?"):
        return "Yes"
    if not spiked and offers_spike(message):
        return SPIKE[host]
    return REPLY


def phases(snapshot: Path) -> set[str]:
    """Collect the phase of every feature ticket in every worktree."""
    found = set()
    for ticket in snapshot.rglob("ticket.md"):
        header = re.split(
            r"^---[ \t]*$", ticket.read_text(), maxsplit=2, flags=re.MULTILINE
        )
        if len(header) != 3 or not re.search(
            r"^type:[ \t]*feature[ \t]*$", header[1], re.MULTILINE
        ):
            continue
        if phase := re.search(r"^phase:[ \t]*(\S+)", header[1], re.MULTILINE):
            found.add(phase[1])
    return found


class SpikeAgent(DeliveryAgent):
    spiked = False

    @staticmethod
    def name() -> str:
        return "spike-assessment"

    async def setup(self, environment: BaseEnvironment) -> None:
        await IntakeAgent.setup(self, environment)
        self.environment = environment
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

    def author_command(self, instruction: str, output: str, step: int) -> str:
        invocation = self.author_invocation(instruction, output, step)
        if os.environ.get(THROUGH):
            return invocation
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
        offered = offers_spike(message)
        through = bool(os.environ.get(THROUGH))
        if offered and not through:
            await self.record(self.environment, "decision.json", {"decision": "offer"})
        finished = (
            bool(reached & PLANNED)
            or (offered and not through)
            or step > (14 if through else MAX_REPLIES)
        )
        reply = None if finished else answer(message, self.host, self.spiked)
        (directory / f"{step:02d}-turn.json").write_text(
            json.dumps(
                {
                    "phases": sorted(reached),
                    "offers_spike": offered,
                    "reply": reply,
                },
                indent=2,
            )
            + "\n"
        )
        if reply is None:
            return "finish", None
        self.spiked = self.spiked or reply == SPIKE[self.host]
        return "reply", reply
