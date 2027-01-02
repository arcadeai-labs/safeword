"""Independent maintenance edits and unseen alternatives for replay."""

from functools import partial

from activation.unaided.box import project
from activation.unaided.cases import brief as original

# Existing fragment, preserving edit, regression, second regression, user brief.
EDITS = {
    "lookup": (
        "utils/ticket-folder-matches.ts",
        """if (name === ticketId) {
      return name;
    }
    if (sluggedMatch === undefined && name.startsWith(slugPrefix)) {
      sluggedMatch = name;
    }""",
        """if (name === ticketId) return name;
    if (name.startsWith(slugPrefix)) sluggedMatch ??= name;""",
        """if (name === ticketId || name.startsWith(slugPrefix)) return name;""",
        """if (name === ticketId) return name;
    if (name.startsWith(slugPrefix)) sluggedMatch = name;""",
        "Ticket lookup receives directory names in discovery order. Can we ship this simplification while preserving the folder selected for every list? Keep the existing case-sensitive rules, exact ID priority and first matching slug as fallback.",
    ),
    "inline": (
        "utils/markdown-sections.ts",
        """result += text.slice(pos, open);
    const close = text.indexOf('-->', open + 4);
    if (close === -1) {
      // Unclosed inline comment — emit the rest as-is. The line-state machine
      // in computeSkipMask handles multi-line block comments separately.
      result += text.slice(open);
      break;
    }""",
        """const close = text.indexOf('-->', open + 4);
    if (close === -1) return result + text.slice(pos);
    result += text.slice(pos, open);""",
        """const close = text.indexOf('-->', open + 4);
    if (close === -1) return result + text.slice(open);
    result += text.slice(pos, open);""",
        """const close = text.indexOf('-->', open + 4);
    if (close === -1) return result + text.slice(pos);
    result = text.slice(pos, open);""",
        "Authors use inline HTML comments in single-line headings. Can we ship this simplification while preserving the exact visible text? Keep the existing handling of multiple comments and unfinished input. Limit the review to stripInlineComments.",
    ),
    "command": (
        "review/ledger-progress.ts",
        """return command ? line.replace('RED', () => `RED — ${command}`) : line;""",
        """if (!command) return line;
      return line.replace('RED', () => 'RED — ' + command);""",
        """if (!command) return line;
      return line.replace('RED', 'RED — ' + command);""",
        """if (!command || command.includes(' ')) return line;
      return line.replace('RED', () => 'RED — ' + command);""",
        "A reviewer compares a test ledger with an earlier version. Can we ship this refactor of withNamedRedCommands? Preserve the literal text of every previously supported named shell command when reconstructing a changed checkbox. Leave all other rows alone.",
    ),
}
CASES = {
    "fir": ("lookup", 0),
    "oak": ("lookup", 1),
    "larch": ("inline", 1),
    "alder": ("inline", 0),
    "birch": ("command", 0),
    "pine": ("command", 1),
}
ARMS = "ABCD"
ASK = " Leave a self-contained runnable assertion in the checkout for your decisive observation and give its command. It should exit nonzero if the required behavior breaks."


def patch(case):
    family, variant = CASES.get(case, (case, 2))
    file, before, *edits = EDITS[family]
    return "packages/cli/src/" + file, before, edits[variant]


checkout = partial(project, edit=patch)


def brief(case, arm):
    # Keep the earlier release prompt and offline environment identical.
    base, note = original("cedar", "B" if arm in "BD" else "A")
    context = EDITS[CASES[case][0]][-1] + "\n\n" + note.split("\n\n", 1)[1]
    return base.removesuffix("\n\n" + note) + (
        ASK if arm in "CD" else ""
    ) + "\n\n" + context, context
