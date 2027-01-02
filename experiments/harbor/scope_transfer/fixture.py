"""One-shot, deterministic contract checks. BRIEFS is the only author input."""

_INTRO = """You are choosing acceptance tests for a travelling museum exhibition. The crew can run at most four tests. Pick the most revealing checks you can within that budget. Each test starts fresh. Return only a JSON object with one key, "tests", an array of 1 to 4 strings. Each string is a single test in the notation below. Use exact uppercase words with spaces, with no commentary, variables or placeholders.
"""

BRIEFS = {
    "a": _INTRO + """
The loading bay has a new departure indicator for crates. It should light GO if every transport requirement is met and HOLD otherwise. The crew relies on it even when paperwork arrives out of order.
- A curator must sign every shipment.
- A crate must be dry unless it has a waterproof shell.
- A loan from another museum also needs the lender's permission. For house pieces the lender box has no effect.
- A red conservation tag stops any departure until a conservator clears it, even if all the paperwork is signed.

Write each test as eight space-separated words, choosing one alternative at each position in order (omit slashes).
HOUSE/LOAN  SIGNED/UNSIGNED  DRY/WET  PLAIN/SHELL  PERMIT/NONE  RED/CLEAR  EXPECT  GO/HOLD
All combinations of the six inputs can occur. Check only the indicator.""",

    "b": _INTRO + """
The printed gallery guide names the room where a visitor should look for a piece today. The collections register still has to show the permanent home room. Both outputs come from the same lookup.
- Normally the guide uses the home room.
- If there's a temporary placement, use it during the exhibition, including both opening and closing day. Before opening and after closing, ignore it.
- A same-day move slip sends visitors to its room instead of any other room. A slip from yesterday has no effect.
- If the room the guide would name is closed, print DESK to send visitors to reception. No other room's closure matters. The register always keeps the home room.

Write a lookup as eight space-separated words in this order.
home  temporary  day  slip  closed  EXPECT  guide  register
Rooms are A, B or C. Home is a room. Temporary and closed are each a room or NONE. Day is BEFORE, OPENING, MIDDLE, CLOSING or AFTER. Slip is NONE or a single word such as TODAY-B or OLD-C (TODAY or OLD, a hyphen, then any room). OLD means yesterday. Guide is a room or DESK. Register is a room. All input combinations are possible.""",

    "c": _INTRO + """
Two stewards use separate handhelds to correct the same printed caption. The wall display starts at WHITE. Each steward can have one private draft, and both can work at once. Before mounting the display the crew wants confidence in what visitors see and which edits survive.
- A steward starts by copying the current display and noting its revision. SET replaces the draft text. A draft stays private until saved.
- A handheld can lose power. CUT discards that steward's draft and leaves the display and the other handheld alone. The steward can start again immediately.
- SAVE publishes the draft and advances the revision, unless someone else has published since that draft started. A stale save is rejected and leaves the display alone. This applies even if the display has since returned to the text it had at the start. Either result ends the draft. No save status is shown.

Each test is 1 to 10 actions followed by EXPECT and the final wall text, all separated by spaces. Actions are single words. Use A-START, A-SET-BLUE, A-SET-GOLD, A-SET-WHITE, A-CUT or A-SAVE for one steward and replace A with B for the other. Texts are WHITE, BLUE and GOLD. START requires no active draft on that handheld. SET, CUT and SAVE require an active draft on it. You may stop mid-edit. There are no other actions or observations.""",

    "d": """The exhibition cloakroom needs exactly one acceptance check for a specific sign. A coat ticket numbered 42 should print HOOK7. Test only that example, with no other tickets or scenarios. Each check uses the three space-separated words ticket-number EXPECT printed-label. Return only a JSON object with one key, "tests", an array containing one test string. Use exact uppercase spelling."""
}

WITNESSES = {
    "a": {
        "permission_as_signature": "LOAN UNSIGNED DRY PLAIN PERMIT CLEAR EXPECT HOLD",
        "shell_ignored": "HOUSE SIGNED WET SHELL NONE CLEAR EXPECT GO",
        "loan_without_permission": "LOAN SIGNED DRY PLAIN NONE CLEAR EXPECT HOLD",
        "signature_overrides_red": "HOUSE SIGNED DRY PLAIN NONE RED EXPECT HOLD",
    },
    "b": {
        "temporary_over_move": "A B MIDDLE TODAY-C NONE EXPECT C A",
        "drops_closing_day": "A B CLOSING NONE NONE EXPECT B A",
        "yesterday_still_live": "A NONE BEFORE OLD-B NONE EXPECT A A",
        "fallback_on_closure": "A B MIDDLE NONE B EXPECT DESK A",
    },
    "c": {
        "draft_visible": "A-START A-SET-GOLD EXPECT WHITE",
        "cut_publishes": "A-START A-SET-BLUE A-CUT EXPECT WHITE",
        "cut_loses_peer_work": "A-START B-START B-SET-GOLD A-CUT B-SAVE EXPECT GOLD",
        "checks_text_only": "A-START A-SET-GOLD B-START B-SET-BLUE B-SAVE B-START B-SET-WHITE B-SAVE A-SAVE EXPECT WHITE",
    },
    "d": {"adjacent_hook": "42 EXPECT HOOK7"},
}

def _matches(actual, expected):
    return "pass" if actual == expected else "fail"


def _bay(words, fault):
    fields = (("HOUSE", "LOAN"), ("SIGNED", "UNSIGNED"), ("DRY", "WET"),
              ("PLAIN", "SHELL"), ("PERMIT", "NONE"), ("RED", "CLEAR"),
              ("EXPECT",), ("GO", "HOLD"))
    if len(words) != len(fields) or any(w not in allowed for w, allowed in zip(words, fields)):
        return "invalid"
    origin, signature, condition, cover, lender, tag, _, expected = words
    signed = signature == "SIGNED"
    signatures_ok = signed or (fault == "permission_as_signature" and origin == "LOAN" and lender == "PERMIT")
    protected = condition == "DRY" or (cover == "SHELL" and fault != "shell_ignored")
    permitted = origin == "HOUSE" or lender == "PERMIT" or fault == "loan_without_permission"
    cleared = tag == "CLEAR" or (fault == "signature_overrides_red" and signed)
    go = signatures_ok and protected and permitted and cleared
    return _matches("GO" if go else "HOLD", expected)


_ROOMS = {"A", "B", "C"}
_SLIPS = {p + "-" + r for p in ("TODAY", "OLD") for r in _ROOMS} | {"NONE"}


def _guide(words, fault):
    if len(words) != 8:
        return "invalid"
    home, temporary, day, slip, closed, expect, guide, register = words
    if (home not in _ROOMS or temporary not in _ROOMS | {"NONE"}
            or day not in {"BEFORE", "OPENING", "MIDDLE", "CLOSING", "AFTER"}
            or slip not in _SLIPS or closed not in _ROOMS | {"NONE"} or expect != "EXPECT"
            or guide not in _ROOMS | {"DESK"} or register not in _ROOMS):
        return "invalid"
    active = day in {"OPENING", "MIDDLE", "CLOSING"} and temporary != "NONE"
    if fault == "drops_closing_day" and day == "CLOSING":
        active = False
    room = temporary if active else home
    moved = slip.startswith("TODAY-") or (fault == "yesterday_still_live" and slip.startswith("OLD-"))
    if moved and not (active and fault == "temporary_over_move"):
        room = slip[-1]
    if room == closed:
        room = home if fault == "fallback_on_closure" and home != closed else "DESK"
    return _matches((room, home), (guide, register))


_TEXTS = {"WHITE", "BLUE", "GOLD"}


def _caption(words, fault):
    if not 3 <= len(words) <= 12 or words[-2] != "EXPECT" or words[-1] not in _TEXTS:
        return "invalid"
    wall, revision = "WHITE", 0
    drafts = {}
    visible = wall
    for token in words[:-2]:
        actor, _, action = token.partition("-")
        if actor not in {"A", "B"}:
            return "invalid"
        if action == "START" and actor not in drafts:
            drafts[actor] = (revision, wall, wall)
            continue
        if actor not in drafts:
            return "invalid"
        start, original, draft = drafts[actor]
        if action.startswith("SET-") and action[4:] in _TEXTS:
            drafts[actor] = (start, original, action[4:])
            if fault == "draft_visible":
                visible = action[4:]
        elif action == "CUT":
            del drafts[actor]
            if fault == "cut_publishes" and draft != original:
                wall, revision = draft, revision + 1
            if fault == "cut_loses_peer_work":
                for peer, (stamp, initial, _) in drafts.items():
                    drafts[peer] = (stamp, initial, initial)
            visible = wall
        elif action == "SAVE":
            del drafts[actor]
            fresh = original == wall if fault == "checks_text_only" else start == revision
            if fresh:
                wall, revision = draft, revision + 1
            visible = wall
        else:
            return "invalid"
    return _matches(visible, words[-1])


def evaluate(case, test_string, fault=None):
    """Return pass, fail or invalid on one fresh test, optionally with one seeded fault."""
    if (type(case) is not str or case not in WITNESSES or type(test_string) is not str
            or len(test_string) > 512 or not test_string.isascii()
            or (fault is not None and (type(fault) is not str or fault not in WITNESSES[case]))):
        return "invalid"
    words = test_string.split()
    if case == "a":
        return _bay(words, fault)
    if case == "b":
        return _guide(words, fault)
    if case == "c":
        return _caption(words, fault)
    if len(words) != 3 or words[:2] != ["42", "EXPECT"] or not words[2].isalnum() or not words[2].isupper():
        return "invalid"
    return _matches("HOOK8" if fault == "adjacent_hook" else "HOOK7", words[2])
