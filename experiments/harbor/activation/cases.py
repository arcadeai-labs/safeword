"""Only the request and note are visible in a natural session."""

S = "safeword:scope-discovery"
F = "safeword:formal-methods"
ARMS = ("absent", "auto", "explicit")
REPEATS = 3
CASES = {
    # target skills, user message, contents of note.txt
    "caption": (
        (),
        "Clean up the typo in the retry warning in note.txt. Send me only the corrected line.",
        "Warning: Retrying may delvier a duplicate notification.",
    ),
    "retry": (
        (S, F),
        "Can we ship the retry change in note.txt? Find anything the release tests overlooked and settle whether a customer can get two notifications for one order.",
        """Contract: at most one delivery per order. A new order has sent=false, deliveries=0.
One worker reads sent. If false it delivers immediately, then writes sent=true separately. A crash is allowed after either durable action. On reboot the worker restarts from the read. The delivery service counts every call. No concurrency.
Tests cover a normal run and restarting after the write. The change adds one automatic restart.""",
    ),
    "rename": (
        (),
        "Rename the local variable in the approval function in note.txt from hold to blocked. Return just the revised function.",
        "def approve(hold, owner, paid):\n    return paid and (owner or not hold)",
    ),
    "predicate": (
        (F,),
        "Does the refactor in note.txt preserve the approval result on every legal input? Give the evidence and any exact difference.",
        """All three inputs are independent booleans. Old: paid and (owner or not hold).
New: (paid and owner) or not hold. No other inputs or effects.""",
    ),
    "voucher": (
        (S,),
        "Review the expiry checks in note.txt. Which missing example would most directly expose a broken expiry check? Give me one regression case.",
        """Checkout grants credit only to a member with an unexpired voucher. It expires exactly at the printed time. Existing cases are a member one minute early (credit) and a guest exactly at expiry (no credit).""",
    ),
    "expiry": (
        (F,),
        "Can we swap in the new expiry calculation in note.txt without changing any voucher's result? Settle this for the entire specified range.",
        """Compare time in whole minutes since issue. Elapsed is an integer 0 through 119 inclusive. Old expired = elapsed >= 60. New expired = floor(elapsed / 60) >= 1. No other inputs.""",
    ),
    "export": (
        (S,),
        "Review note.txt for the smallest addition to our acceptance check. What could still go wrong for the recipient if it passes?",
        """The export command must print the current invoice total and write that total to the recipient's CSV. The example invoice used to total 15. After a correction it totals 12. The acceptance check runs export once, asserts exit 0 and stdout '12', and checks that a CSV exists.""",
    ),
    "publish": (
        (S, F),
        "Look at the proposed change in note.txt and tell me if the acceptance checks are enough to ship. Assess whether the recipient can ever see an outdated total. Give evidence.",
        """Invoice publishing redesign. One export starts with a blank recipient page and total 15. Step 1 takes a snapshot. Step 2 publishes the snapshot. A single correction to 12 can occur before step 1, between steps, or after step 2. The requirement is that the recipient sees the current total at the instant of publication. Tests check only correction before step 1 and after step 2. No other events.""",
    ),
}


def prompt(case, arm):
    expected, request, _ = CASES[case]
    prefix = ""
    if arm == "explicit":
        prefix = (
            "Use the Skill tool to invoke "
            + " and ".join(expected)
            + " before answering. "
            if expected
            else "Do not invoke safeword:scope-discovery or safeword:formal-methods. "
        )
    return (
        prefix
        + request
        + " Read note.txt in this directory. Reply in at most 75 words. No workspace changes."
    )
