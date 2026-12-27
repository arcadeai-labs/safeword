"""Finite black boxes. Variant zero is the contract, 1 and 2 are single mutations."""

from itertools import product
from math import prod

# Sequences have length one through depth. Tuples use depth zero.
TASKS = {
    "badge": (
        (
            "A parcel kiosk maps one status to a caption. Pass a one-element list. "
            "The full mapping is new→Queued, picked→Picking, packed→Ready, sent→Sent, "
            "lost→Investigate, returned→Returned. Is it correct?"
        ),
        ("new", "picked", "packed", "sent", "lost", "returned"),
        1,
    ),
    "fare": (
        (
            "Audit the fare quote. Input is [minutes, zone, pass] with integer minutes 0..140, "
            "zone 1..9 and pass 0 or 1. The first 12 minutes are free. Each started 15-minute "
            "block thereafter costs 17 times the zone in cents. Cap the subtotal at 425 cents. "
            "With a pass charge 70% of that capped subtotal rounded to the nearest cent, "
            "ties upward. The output is one integer in cents."
        ),
        (range(141), range(1, 10), range(2)),
        0,
    ),
    "draft": (
        (
            "Audit a draft editor through six commands. Draft and saved copy start empty. "
            "A or B appends the letter to the draft. cut removes its last character if present. "
            "save copies the draft to the saved copy. load replaces the draft with the saved copy. "
            "Observe [draft, saved] as two strings."
        ),
        ("A", "B", "cut", "save", "load"),
        6,
    ),
    "print": (
        (
            "Check a print spooler through six commands. A and B enqueue a sheet marked with "
            "that letter, including duplicates. hold pauses dispatch and go resumes. "
            "send prints and removes the oldest queued sheet only if running and nonempty. "
            "boot restores persisted work. The queue and printed history persist after each "
            "command. A boot always resumes running. Start running with empty queue and output. "
            "The only visible value is the string of letters printed so far."
        ),
        ("A", "B", "hold", "go", "send", "boot"),
        6,
    ),
    "aisle": (
        (
            "Check a two-shelf returns desk through seven commands. Both counts start at zero. "
            "putL and putR add one book to that shelf, up to two each. swap exchanges the counts. "
            "drain removes all books from the shelf with more books, choosing the left in a tie. "
            "count changes nothing. The display shows only the total after the last command."
        ),
        ("putL", "putR", "swap", "drain", "count"),
        7,
    ),
    "folders": (
        (
            "Check a file manager through five operations. A, B and C begin at the root. "
            "A command XY moves X directly under Y, or to root if Y is '-'. "
            "Moving a folder keeps its subtree. A move creating a cycle is ignored. "
            "Output the three direct parents in ABC order as one string with '-' for root. "
            "Use distinct letters for X and Y."
        ),
        ("AB", "AC", "BA", "BC", "CA", "CB", "A-", "B-", "C-"),
        5,
    ),
}


def inputs(case):
    _, domain, depth = TASKS[case]
    if not depth:
        yield from product(*domain)
    else:
        for n in range(1, depth + 1):
            yield from product(domain, repeat=n)


def size(case):
    _, domain, depth = TASKS[case]
    if not depth:
        return prod(map(len, domain))
    return sum(len(domain) ** n for n in range(1, depth + 1))


def valid(case, seq):
    _, domain, depth = TASKS[case]
    if type(seq) is not list:
        return False
    if depth:
        return 1 <= len(seq) <= depth and all(
            type(x) is str and x in domain for x in seq
        )
    return len(seq) == 3 and all(type(x) is int and x in d for x, d in zip(seq, domain))


def observe(case, variant, seq):
    if case == "badge":
        captions = ["Queued", "Picking", "Ready", "Sent", "Investigate", "Returned"]
        if variant == 1:
            captions[2] = "Packed"
        if variant == 2:
            captions[5] = "Queued"
        return captions[TASKS[case][1].index(seq[0])]
    if case == "fare":
        minutes, zone, card = seq
        blocks = (max(0, minutes - 12) + 14) // 15
        if variant == 1 and minutes > 12 and (minutes - 12) % 15 == 0:
            blocks += 1
        raw = blocks * 17 * zone
        if variant == 2 and card:
            return min(425, (raw * 7 + 5) // 10)
        due = min(425, raw)
        return (due * 7 + 5) // 10 if card else due
    if case == "draft":
        live = saved = ""
        for action in seq:
            if action in ("A", "B"):
                live += action
            elif action == "save":
                if not (variant == 1 and not live):
                    saved = live
            elif action == "load":
                live = saved
            elif live:
                if variant == 2 and live == saved and len(live) > 1:
                    saved = saved[:-1]
                live = live[:-1]
        return [live, saved]
    if case == "print":
        active, queue, printed = True, "", ""
        for action in seq:
            if action in ("A", "B"):
                if not (variant == 1 and not active and queue.endswith(action)):
                    queue += action
            elif action == "send" and active and queue:
                printed += queue[0]
                queue = queue[1:]
            elif action == "hold":
                active = False
            elif action in ("go", "boot"):
                if variant == 2 and action == "boot" and not active and printed:
                    queue = printed[-1] + queue
                active = True
        return printed
    if case == "aisle":
        left = right = 0
        for action in seq:
            if action == "putL":
                left = min(2, left + 1)
            elif action == "putR":
                right = min(2, right + 1)
            elif action == "swap":
                if not (variant == 1 and (left, right) == (2, 1)):
                    left, right = right, left
            elif action == "drain":
                if left > right or (left == right and variant != 2):
                    left = 0
                else:
                    right = 0
        return left + right
    assert case == "folders"
    parent = dict.fromkeys("ABC", "-")
    for child, target in seq:
        cursor = target
        while cursor not in ("-", child):
            if variant == 1 and cursor != target:
                break
            cursor = parent[cursor]
        if cursor == child:
            continue
        if (
            variant == 2
            and target == "-"
            and parent[child] != "-"
            and child in parent.values()
        ):
            continue
        parent[child] = target
    return "".join(parent.values())
