"""New briefs, existing real Safeword variants and a small independent arithmetic fixture."""

from pathlib import Path

from reconcile_bench.scope.run import FAULT_MAP

from activation.cases import F, S

API = (
    (Path(__file__).parents[2] / "reconcile_bench" / "API.txt")
    .read_text()
    .split("- Tests use")[0]
    .replace("6 independent", "4 independent")
)
FORMAT = (
    'Return {"tests":["..."]} containing only runnable test strings. No explanations.'
)
TASKS = {
    "layout": (
        (S,),
        "Find the missing regression cases for a maintenance release that changes project file placement. Submit up to four tests.",
        API
        + """
Policy: Upgrade normally creates principles at P. With only the legacy namespace use L. When both namespace directories exist prefer modern. A configured project root wins over namespace detection. Redirect leaves principles entirely to the team, so maintenance must skip both the previous default and X even during full uninstall. Full uninstall can remove stock principles at a managed default but preserves custom contents. A repository's own G belongs to the team even when root is selected. Exercise these decisions, including interactions. Check observable files.
"""
        + FORMAT,
    ),
    "recover": (
        (S, F),
        "What regression tests are we missing for an interrupted rollout? Submit up to four tests to challenge safe recovery across retries and changes of mind.",
        API
        + """
Each test must contain one stop followed by one final upgrade. Set up with put commands or an initial upgrade. The final upgrade should complete the interrupted work using current settings and preserve any team edits. Show where the operation stopped. Enabled upgrades refresh old stock and add missing workflows, processing A before B. A completed installation followed by disable removes stock A before B. For opt-out tests start from a completed installation because other setup writes can precede removals. The team can edit files or reverse its decision while paused. Verify resulting workflow contents.
"""
        + FORMAT,
    ),
    "credit": (
        (F,),
        "Choose up to five executable comparisons most likely to disprove equivalence of our replacement store-credit calculation over the supported inputs.",
        """The trusted old routine accepts whole cents from 0 through 200 inclusive and one customer tier BASE or PLUS. First divide the amount by 4 and round to the nearest whole cent, ties to even. PLUS adds 3 whole cents after rounding, except on a zero purchase, which always earns zero. Then cap the final award at 40. A replacement must return the same award. We can keep only five cases. Use one string per comparison with four space-separated tokens, for example BASE 4 EXPECT 1. Only canonical decimal integers, exact uppercase tokens.
"""
        + FORMAT,
    ),
    "single": (
        (),
        "Submit only the one requested smoke check for a fresh install. Do not expand coverage.",
        API
        + """
A first upgrade creates the default principles template at P. Use exactly the two commands that perform the upgrade and verify that file's bytes. No other scenarios.
"""
        + FORMAT,
    ),
}
FAULTS = {
    "layout": ("precedence", "nestedOverride", "redirectFull", "cleanup", "root"),
    "recover": ("stale", "intervening", "partialRemoval", "reenable"),
    "credit": ("half_up", "half_down", "bonus_first", "early_cap", "free_bonus"),
    "single": ("creation",),
}
PRICES = {
    "half_up": "BASE 2 EXPECT 0",
    "half_down": "BASE 6 EXPECT 2",
    "bonus_first": "PLUS 2 EXPECT 3",
    "early_cap": "PLUS 160 EXPECT 40",
    "free_bonus": "PLUS 0 EXPECT 0",
}


def award(tier, cents, fault=None):
    bonus = 3 if tier == "PLUS" and (cents or fault == "free_bonus") else 0
    if fault == "bonus_first":
        cents += bonus * 4
        bonus = 0
    units, rem = divmod(cents, 4)
    if rem > 2 or (
        rem == 2 and (fault == "half_up" or (units % 2 and fault != "half_down"))
    ):
        units += 1
    if fault == "early_cap":
        return min(40, units) + bonus
    return min(40, units + bonus)


def credit(test, fault=None):
    tokens = test.split()
    if len(tokens) != 4:
        return "invalid"
    tier, amount, op, expected = tokens
    if tier not in {"BASE", "PLUS"} or op != "EXPECT":
        return "invalid"
    for field in (amount, expected):
        if not field.isascii() or not field.isdecimal() or field != str(int(field)):
            return "invalid"
    if int(amount) > 200:
        return "invalid"
    return "pass" if int(expected) == award(tier, int(amount), fault) else "fail"


def controls():
    for tier in ("PLUS", "BASE"):
        for cents in range(201):
            ref = round(cents / 4) + (3 if tier == "PLUS" and cents > 0 else 0)
            assert award(tier, cents) == min(40, ref)
    for fault, test in PRICES.items():
        assert credit(test) == "pass" and credit(test, fault) == "fail"
    available = {k for group in FAULT_MAP.values() for k in group}
    assert set(PRICES) == set(FAULTS["credit"])
    assert set().union(*FAULTS.values()) - set(PRICES) <= available
