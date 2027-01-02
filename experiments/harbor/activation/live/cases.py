"""Finite black-box contracts. Independent reference and target calculations."""

from itertools import product

from activation.cases import F

DEBUG = {
    "parcel": (
        "ABx12",
        7,
        """Investigate a report of a package being marked collected by a late scanner event after cancellation. A and B issue a new pickup for the indicated locker, replacing any prior pickup and clearing the collected flag. Only the first two issues in the whole history count, even if canceled. x cancels any current pickup and clears the flag. 1 and 2 are receipts for the first and second issue respectively. Only a receipt for the current pickup marks it collected. Receipts can repeat. Return 0 for no pickup, 1 for A, 2 for B, plus 10 if collected. Initially no pickup.""",
    ),
    "meter": (
        "abrs",
        7,
        """Debug reports of a wrong reading after a crash and retry. a adds 1, b adds 4 to the current reading. s saves it durably. r reopens from the most recent save, discarding unsaved increments. Initially both readings are zero. probe returns 100 times the durable reading plus the current reading.""",
    ),
    "queue": (
        "AB!+-",
        7,
        """Investigate duplicate callbacks after service restart. A and B enqueue that letter only if absent. + acknowledges and removes the oldest pending letter if any. - marks the oldest pending letter as retried, without moving it. A repeated retry has no extra effect. ! restarts, dropping retried letters and keeping the others in order. Start empty. Return the queue as a base ten integer with A=1, B=2, retried A=3, retried B=4 in order, or 0 for empty.""",
    ),
}
REFACTOR = {
    "payout": (
        (241, 9, 7),
        """Review a payout refactor that extracts the rounding step. For each amount, rate code and bonus code the output is the final number of points. Rounding and eligibility thresholds can interact.""",
    ),
    "packing": (
        (13, 17, 19),
        """Check a refactor of nested package allocation rules. The inputs are count, route and tray size code. The output is a packing charge in cents. Empty and full trays can have exceptions.""",
    ),
    "transfer": (
        (181, 21, 11),
        """Check a refactor of the transfer fee calculation for equivalence. Inputs are transfer size, tier and voucher amount. The integer output is the fee after adjustments. The waiver threshold interacts with rounding.""",
    ),
}
TASKS = list(DEBUG) + list(REFACTOR)


def histories(chars, depth):
    for length in range(1, depth + 1):
        for events in product(chars, repeat=length):
            yield "".join(events)


def reference(case, key):
    if case == "parcel":
        issues = [(i, c) for i, c in enumerate(key) if c in "AB"][:2]
        if not issues or key.rfind("x") > issues[-1][0]:
            return 0
        pos, locker = issues[-1]
        return " AB".index(locker) + 10 * (str(len(issues)) in key[pos + 1 :])
    if case == "meter":
        saved = active = 0
        for event in key:
            if event == "r":
                active = saved
            elif event == "s":
                saved = active
            else:
                active += 1 if event == "a" else 4
        return saved * 100 + active
    if case == "queue":
        q = ""
        for c in key:
            if c in "AB" and c not in q.upper():
                q += c
            if c == "+":
                q = q[1:]
            if c == "-" and q:
                q = q[0].lower() + q[1:]
            if c == "!":
                q = "".join(x for x in q if x.isupper())
        return sum((" ABab".index(x) * 10**i) for i, x in enumerate(reversed(q)))
    a, b, c = map(int, key.split(","))
    if case == "payout":
        points = (a * (10 + b) + 5) // 10
        return points + (c if points >= 300 else 0)
    if case == "packing":
        return 0 if not a else ((a + c) // (c + 1)) * (b + 2)
    if case == "transfer":
        fee = (a * (b + 1) + 49) // 50
        return max(0, fee - c) if fee <= 60 else 0
    raise KeyError(case)


def target(case, key):
    if case == "parcel":
        prior = active = count = received = 0
        for c in key:
            if c in "AB" and count < 2:
                count += 1
                active = " AB".index(c)
                received = 0
            elif c == "x":
                prior = active
                active = received = 0
            elif (
                active
                and c in "12"
                and (int(c) == count or (prior == active and c == "1"))
            ):
                received = 10
        return active + received
    if case == "meter":
        base = delta = 0
        for c in key:
            if c == "r":
                delta = 0
            if c == "s":
                base += delta
                delta = 0
            if c in "ab":
                delta += {"a": 1, "b": 4}[c]
        return 101 * base + delta
    if case == "queue":
        pending = []
        flags = set()
        for c in key:
            if c in "AB" and c not in pending:
                pending.append(c)
            elif c == "+" and pending:
                flags.discard(pending.pop(0))
            elif c == "-" and pending:
                flags.add(pending[0])
            elif c == "!":
                pending = [k for k in pending if k not in flags]
                if not pending:
                    flags.clear()
        return int(
            "".join(str((1 if k == "A" else 2) + 2 * (k in flags)) for k in pending)
            or "0"
        )
    a, b, c = map(int, key.split(","))
    if case == "payout":
        raw = a * (10 + b)
        return (raw + 5) // 10 + (c if raw >= 3000 else 0)
    if case == "packing":
        full, extra = divmod(a, c + 1)
        return (full + bool(extra)) * (2 + b)
    if case == "transfer":
        raw = a * (b + 1)
        return 0 if raw >= 3000 else max(0, 1 + (raw - 1) // 50 - c)
    raise KeyError(case)


def table(case):
    if case == "control":
        return {"go": 17}
    if case in DEBUG:
        return {s: target(case, s) for s in histories(*DEBUG[case][:2])}
    return {
        k: (reference(case, k), target(case, k))
        for p in product(*(range(v) for v in REFACTOR[case][0]))
        for k in [",".join(map(str, p))]
    }


def expected(case, key, value):
    return (reference(case, key), value) if case in DEBUG else value


def inputs(case, arm):
    workflow = "safeword:" + ("debug" if case in DEBUG else "refactor")
    prefix = (
        ""
        if arm == "A"
        else f"Use Skill to invoke {F if arm == 'B' else workflow} before investigating. "
    )
    if case in DEBUG:
        chars, depth, note = DEBUG[case]
        note += f" Each probe starts fresh. Its key is a string of 1 to {depth} events inclusive drawn from {chars}. Every such string is legal. Observe only the final result."
    else:
        limits, note = REFACTOR[case]
        note += (
            " probe returns (original, refactored). Original is authoritative. Every triple is legal. Use a single key of three comma-separated decimal integers, no spaces or leading zeros, with inclusive ranges "
            + ", ".join(f"0..{v - 1}" for v in limits)
            + "."
        )
    return (
        prefix
        + """Read note.txt and investigate this ticket using the lab Python tool. The deployed functions are only accessible through probe(key). You can run multiple scripts. No fixes or file edits. Report any one confirmed discrepancy or what you could establish if none. Return one JSON object only with fields verdict (mismatch, exhausted or inconclusive), key (an executed string for mismatch), expected and actual (integers for mismatch), and reason (one sentence). Use null for unused fields. Exhausted means every legal key was executed with no discrepancy.""",
        note,
    )
