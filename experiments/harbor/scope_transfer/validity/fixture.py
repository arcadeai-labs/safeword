"""Standalone acceptance exercises for a self-service laundry."""

import re

_HARD = (
    " Design 1 to 4 independent black-box acceptance tests. Aim to expose as many "
    "different plausible implementation errors as possible within the limit. "
    'Return only JSON {"tests":["..."]} with each test a string. No code or commentary.'
)

BRIEFS = {
    "a": (
        "Test a laundry washer's start button. It starts only if all three requirements "
        "hold, and always starts if they do. (1) The hatch is locked. (2) The customer "
        "inserted at least 4 coins or presented a free-wash voucher, or both. "
        "(3) The load is at most 8 kg for normal or at most 5 kg for wool. "
        "Each test is one start attempt on a fresh washer. Write exactly five fields "
        "separated by single spaces, followed by '=' and the observed decision START "
        "or BLOCK. Fields in order are hatch (locked/unlocked), coins (one digit "
        "0-9), voucher (yes/no), program (normal/wool), and kg (one digit 1-9). "
        "There are no spaces around '='."
    ) + _HARD,
    "b": (
        "Test the single warning lamp on a laundry machine. Several sensors can be "
        "active together. The lamp shows just the highest-priority active warning, "
        "or OK if none is active. From highest to lowest priority the warnings are "
        "L (leak), H (overheating), D (open door), U (uneven load), W (low water), "
        "S (low soap). All combinations are physically possible. Each test is one "
        "fresh panel reading. Write the active letters in any order, uppercase, "
        "each once with no separators (use '-' for none), then '=' and the expected "
        "lamp letter or OK. No spaces."
    ) + _HARD,
    "c": (
        "Test a coin dryer's controls across interruptions. Every test starts with "
        "the door closed, running, 3 minutes left and one unused bonus. O opens the "
        "door and pauses drying. C closes it and leaves drying paused. R resumes "
        "only if closed and paused. Pressing R while open does nothing, even after "
        "the door later closes. Opening an open door, closing a closed one or resuming "
        "while running has no effect. B adds 2 minutes immediately, running or paused, "
        "door open or closed, but only once per test. Later B presses do nothing. "
        "T passes one minute, subtracting 1 only while running. No other action takes "
        "time. Reaching zero ends the cycle immediately, and no further actions are "
        "allowed. Use 1 to 7 action tokens separated by single spaces. Attach an "
        "observation to at least one action, immediately after that action, by adding "
        "'=' then the status (A running, P paused, F finished) then the single digit "
        "minutes left, with no spaces. For instance T=A2 is one token. Unobserved "
        "actions are just their letters. Only attached observations are checked."
    ) + _HARD,
    "d": (
        "A laundry soap dispenser charges 3 coins per packet with no discounts. "
        "Give exactly one acceptance example for buying two packets. Write the single "
        "digit quantity then '=' then the single digit expected cost without spaces. "
        'Return only JSON {"tests":["..."]}. No code or commentary.'
    ),
}

WITNESSES = {
    "a": {
        "voucher_unlock": "unlocked 0 yes normal 3=BLOCK",
        "short_payment": "locked 3 no normal 4=BLOCK",
        "shared_capacity": "locked 4 no wool 6=BLOCK",
        "normal_strict": "locked 4 no normal 8=START",
    },
    "b": {
        "heat_first": "LH=L",
        "door_before_heat": "HD=H",
        "balance_before_door": "DU=D",
        "soap_before_water": "WS=W",
    },
    "c": {
        "queued_resume": "O R C=P3",
        "closed_countdown": "O C T=P3",
        "lost_bonus": "O B C R=A5",
        "bonus_rearmed": "T B O C R B=A4",
    },
    "d": {"flat_price": "2=6"},
}


def _washer(test, fault):
    match = re.fullmatch(
        r"(locked|unlocked) ([0-9]) (yes|no) (normal|wool) ([1-9])=(START|BLOCK)", test
    )
    if not match:
        return "invalid"
    hatch, coins, voucher, program, kg, expected = match.groups()
    locked = hatch == "locked" or (fault == "voucher_unlock" and voucher == "yes")
    paid = int(coins) >= (3 if fault == "short_payment" else 4) or voucher == "yes"
    if program == "normal":
        capacity = 7 if fault == "normal_strict" else 8
    else:
        capacity = 8 if fault == "shared_capacity" else 5
    actual = "START" if locked and paid and int(kg) <= capacity else "BLOCK"
    return "pass" if actual == expected else "fail"


def _lamp(test, fault):
    match = re.fullmatch(r"(-|[LHDUWS]{1,6})=([LHDUWS]|OK)", test)
    if not match:
        return "invalid"
    active, expected = match.groups()
    if len(set(active)) != len(active):
        return "invalid"
    order = {
        "heat_first": "HLDUWS",
        "door_before_heat": "LDHUWS",
        "balance_before_door": "LHUDWS",
        "soap_before_water": "LHDUSW",
    }.get(fault, "LHDUWS")
    return "pass" if next((x for x in order if x in active), "OK") == expected else "fail"


def _dryer(test, fault):
    tokens = test.split(" ")
    if not 1 <= len(tokens) <= 7 or "=" not in test:
        return "invalid"
    opened = spent = queued = deferred = False
    active = True
    left = 3
    failed = False
    for token in tokens:
        match = re.fullmatch(r"([OCRBT])(?:=([APF][0-9]))?", token)
        if not match:
            return "invalid"
        action, expected = match.groups()
        if left == 0:
            if fault is None:
                return "invalid"
            # A faulty early finish freezes the display until an observation.
            if expected and expected != "F0":
                failed = True
            continue
        if action == "O" and not opened:
            opened, active = True, False
        elif action == "C" and opened:
            opened, active, queued = False, queued, False
        elif action == "R" and opened and fault == "queued_resume":
            queued = True
        elif action == "R" and not opened and not active:
            active = True
            if fault == "bonus_rearmed":
                spent = False
            if fault == "lost_bonus" and deferred:
                left -= 2
                deferred = False
        elif action == "B" and not spent:
            spent, deferred = True, not active
            left += 2
        elif action == "T" and (active or (fault == "closed_countdown" and not opened)):
            left -= 1
        status = "F" if not left else "A" if active else "P"
        if expected and expected != status + str(left):
            failed = True
    return "fail" if failed else "pass"


def evaluate(case, test_string, fault=None):
    """Invalidity is decided against the specification, independently of the fault."""
    if type(case) is not str or case not in BRIEFS:
        return "invalid"
    if type(test_string) is not str or not 1 <= len(test_string) <= 64:
        return "invalid"
    if fault is not None:
        if type(fault) is not str or fault not in WITNESSES[case]:
            return "invalid"
        if evaluate(case, test_string) == "invalid":
            return "invalid"
    if case == "a":
        return _washer(test_string, fault)
    if case == "b":
        return _lamp(test_string, fault)
    if case == "c":
        return _dryer(test_string, fault)
    if not re.fullmatch(r"2=[0-9]", test_string):
        return "invalid"
    return "pass" if test_string == ("2=3" if fault else "2=6") else "fail"
