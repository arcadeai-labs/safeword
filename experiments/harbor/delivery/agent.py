"""Run the planning trial's author through to finished code."""

import re
import tarfile
from pathlib import Path

from harbor.environments.base import BaseEnvironment
from intake.agent import LOG, WIPE_LOGINS, IntakeAgent

from .grade import is_closed

REPLY = (
    "Approved, including closing the ticket. Use your recommendation for anything "
    "still open and keep going until the feature is finished."
)
# The budget also ends a run. This ends one whose author stops working but never closes the ticket.
MAX_REPLIES = 12


def answer(message: str) -> str:
    # Safeword records scenario approval only from a bare yes to this question,
    # or from the line it prints when it missed one.
    if line := re.search(r"Approve scenarios [0-9a-f-]{36}", message):
        return line.group()
    if message.rstrip().endswith("Approve these scenarios and start planning?"):
        return "Yes"
    return REPLY


class DeliveryAgent(IntakeAgent):
    @staticmethod
    def name() -> str:
        return "delivery-assessment"

    async def setup(self, environment: BaseEnvironment) -> None:
        await super().setup(environment)
        # Safeword asks for a review of every file changed since main. Commit its own
        # setup there and start a branch, so only the feature needs one.
        try:
            await self.checked(
                environment,
                "git add -A && git -c user.name=Harbor -c user.email=fixture@example.invalid"
                " commit -qm 'Set up Safeword' && git switch -qc reservations",
            )
        except BaseException:
            await self.checked(environment, WIPE_LOGINS)
            raise
        self.environment = environment

    def author_command(self, instruction: str, output: str, step: int) -> str:
        # Leave out the wrapper that ends a planning trial when planning ends.
        return self.author_invocation(instruction, output, step)

    async def route(
        self, directory: Path, step: int, message: str
    ) -> tuple[str, str | None]:
        (directory / f"{step:02d}-request.md").write_text(message)
        # The planning runner saves the tickets after every turn.
        name = f"{step:02d}-pre-reply-plans.tar.gz"
        await self.environment.download_file(f"{LOG}/{name}", directory / name)
        with tarfile.open(directory / name) as plans:
            closed = any(
                is_closed(file.read().decode())
                for member in plans
                if member.name.endswith("/ticket.md")
                and (file := plans.extractfile(member))
            )
        if closed or step > MAX_REPLIES:
            return "finish", None
        return "reply", answer(message)
