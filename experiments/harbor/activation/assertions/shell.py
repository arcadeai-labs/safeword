"""Run the shared terminal with the fresh maintenance edits."""

import sys
from pathlib import Path

from activation.assertions.cases import checkout
from activation.unaided.shell import serve

if __name__ == "__main__":
    serve(sys.argv[1], Path(sys.argv[2]), checkout=checkout)
