import os
import pty
import sys
import termios
from collections.abc import Callable


def native_terminal_reader() -> Callable[[int], bytes]:
    sized = False

    def read(fd: int) -> bytes:
        nonlocal sized
        if not sized:
            termios.tcsetwinsize(fd, (48, 160))
            sized = True
        return os.read(fd, 4096)

    return read


sys.exit(
    os.waitstatus_to_exitcode(
        pty.spawn(sys.argv[1:], master_read=native_terminal_reader())
    )
)
