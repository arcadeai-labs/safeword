"""Five bounded decision problems and an intentional no-expansion control."""

from itertools import batched, product

from reconcile_bench.grade import grade

# Contract, input partitions, original assertions. A dash means unobserved.
TASKS = {
    "bay": (
        """An assembly gate reports entry (OPEN or SHUT) and lamp (RED, AMBER or GREEN).
In order: STAFF or VISITOR, BADGE or NONE, BRIEFED or NEW, NORMAL or ALARM.
Everyone needs a badge. Visitors also need a briefing. An alarm closes the gate for all. The lamp is red during an alarm, green when entry is open and amber otherwise.""",
        "STAFF/VISITOR BADGE/NONE BRIEFED/NEW NORMAL/ALARM",
        [
            "STAFF BADGE BRIEFED NORMAL => OPEN GREEN",
            "VISITOR BADGE NEW NORMAL => SHUT AMBER",
            "STAFF NONE NEW ALARM => SHUT RED",
            "VISITOR BADGE BRIEFED NORMAL => OPEN -",
        ],
    ),
    "freight": (
        """A freight desk outputs charge and rebate in whole tokens. Inputs in order are package weight (1, 2, 3 or 4 units), PLAN or BASIC, LOCAL or REMOTE, COUPON or NONE.
Charge starts at 3 per unit. PLAN waives the first unit. REMOTE adds 4 after that. Cap at 10, then take off 2 for a coupon without going below 0. Rebate is 1 for a PLAN shipment whose final charge is at least 6 and 0 otherwise. The rebate is separate from the charge.""",
        "1/2/3/4 PLAN/BASIC LOCAL/REMOTE COUPON/NONE",
        [
            "1 PLAN LOCAL NONE => 0 0",
            "2 BASIC LOCAL COUPON => 4 0",
            "4 BASIC REMOTE NONE => 10 0",
            "3 PLAN LOCAL NONE => 6 -",
            "1 PLAN LOCAL COUPON => 0 0",
        ],
    ),
    "queue": (
        """A team edits a shared message. Outputs are final displayed text (OLD, A or B) and the server response to the last event (OK, STALE or NONE).
Two people take private copies at revision 0, showing OLD. The first changes theirs to A and the second to B. Apply these events in order:
SAVE publishes A and advances the revision, or DROP discards only the first copy.
RESTORE publishes OLD and advances the revision even if already OLD, or KEEP does nothing.
REBOOT preserves published text and revision, or LIVE skips the reboot. Copies are on separate devices and survive.
SEND submits the second copy. A revision match publishes B and replies OK, otherwise leave the display alone and reply STALE. CANCEL just destroys the second copy and replies NONE.""",
        "SAVE/DROP RESTORE/KEEP REBOOT/LIVE SEND/CANCEL",
        [
            "SAVE KEEP LIVE SEND => A STALE",
            "DROP KEEP LIVE SEND => B OK",
            "SAVE RESTORE REBOOT CANCEL => OLD NONE",
            "SAVE KEEP REBOOT CANCEL => A -",
        ],
    ),
    "paths": (
        """Maintenance outputs the final contents at the default principles location and the repository's own ignore file. Both use ABSENT, STOCK or CUSTOM. Inputs in order:
BASE uses .project, DOCS uses docs, ROOT uses the repository root. DIRECT manages the default principles file, or MOVED puts principles entirely under team control. The third input ABSENT, STOCK or CUSTOM sets initial default principles contents. The repository ignore file starts STOCK and always belongs to the team.
UPGRADE installs missing managed principles. FULL removes only unedited managed principles. Neither operation touches the default if MOVED. No operation changes the repository ignore file.""",
        "BASE/DOCS/ROOT DIRECT/MOVED ABSENT/STOCK/CUSTOM UPGRADE/FULL",
        [
            "BASE DIRECT ABSENT UPGRADE => STOCK STOCK",
            "BASE MOVED ABSENT UPGRADE => ABSENT STOCK",
            "DOCS DIRECT CUSTOM FULL => CUSTOM STOCK",
            "ROOT DIRECT STOCK FULL => ABSENT -",
        ],
    ),
    "resume": (
        """A rollout refreshes two workflows, primary then publisher. Outputs are the final primary and publisher bytes: CURRENT, CHANGED or ABSENT. Inputs in order:
Primary starts OLD or MISSING, publisher starts OLD or MISSING. Both need work. Apply exactly the first file action then stop. Confirm primary is CURRENT and publisher remains in its starting state before proceeding. EDIT adds a user comment to primary making it CHANGED, or LEAVE keeps it CURRENT. Retry with ON to finish refreshing or creating stock files, or OFF to remove stock workflows. Manual changes survive either setting. The two pause checks are built into every case.""",
        "OLD/MISSING OLD/MISSING EDIT/LEAVE ON/OFF",
        [
            "OLD OLD LEAVE ON => CURRENT CURRENT",
            "MISSING MISSING LEAVE ON => CURRENT CURRENT",
            "OLD OLD EDIT ON => CHANGED CURRENT",
            "MISSING OLD LEAVE OFF => ABSENT ABSENT",
        ],
    ),
    "limit": (
        """Only confirm that a ticket with number 8 prints DESK and BLUE. One example exactly. The original is already accepted. Do not expand the suite.""",
        "8",
        ["8 => DESK BLUE"],
    ),
}
FAULTS = {
    "bay": (
        "skip_briefing",
        "alarm_staff",
        "staff_briefing",
        "no_badge",
        "visitor_lamp",
    ),
    "freight": (
        "no_cap",
        "discount_first",
        "remote_plan",
        "strict_rebate",
        "early_rebate",
    ),
    "queue": (
        "stale_save",
        "text_equality",
        "restart_revision",
        "restore_noop",
        "silent_stale",
    ),
    "paths": ("creation", "cleanup", "nestedOverride", "redirectFull", "root"),
    "resume": ("missing", "stale", "intervening", "optout"),
    "limit": (),
}
REAL = {"paths", "resume"}


def domain(case):
    return list(product(*(s.split("/") for s in TASKS[case][1].split())))


def model(case, x, f=None):
    if case == "limit":
        return ("DESK", "BLUE")
    a, b, c, d = x
    if case == "bay":
        staff = a == "STAFF"
        alarm = d == "ALARM"
        clear = not alarm or (staff and f == "alarm_staff")
        trained = (
            c == "BRIEFED" or (staff and f != "staff_briefing") or f == "skip_briefing"
        )
        ok = clear and trained and (b == "BADGE" or f == "no_badge")
        lamp = (
            "RED"
            if alarm
            else ("GREEN" if ok and (staff or f != "visitor_lamp") else "AMBER")
        )
        return ("OPEN" if ok else "SHUT", lamp)
    if case == "freight":
        plan = b == "PLAN"
        raw = 3 * (int(a) - plan) + 4 * (
            c == "REMOTE" and not (plan and f == "remote_plan")
        )
        coupon = 2 * (d == "COUPON")
        net = max(0, (raw if f == "no_cap" else min(10, raw)) - coupon)
        if f == "discount_first":
            net = max(0, min(10, raw - coupon))
        rebate = plan and (raw if f == "early_rebate" else net) >= (
            7 if f == "strict_rebate" else 6
        )
        return (str(net), str(int(rebate)))
    if case == "queue":
        wall = "A" if a == "SAVE" else "OLD"
        revision = int(a == "SAVE")
        if b == "RESTORE":
            revision += int(wall != "OLD" or f != "restore_noop")
            wall = "OLD"
        if d == "CANCEL":
            return (wall, "NONE")
        if c == "REBOOT" and f == "restart_revision":
            revision = 0
        if f == "text_equality":
            revision = int(wall != "OLD")
        if revision and f != "stale_save":
            return (wall, "OK" if f == "silent_stale" else "STALE")
        return ("B", "OK")
    assert f is None
    if case == "paths":
        if b == "DIRECT":
            if c == "ABSENT" and d == "UPGRADE":
                c = "STOCK"
            elif c == "STOCK" and d == "FULL":
                c = "ABSENT"
        return (c, "STOCK")
    assert case == "resume"
    return (
        "CHANGED" if c == "EDIT" else ("CURRENT" if d == "ON" else "ABSENT"),
        "CURRENT" if d == "ON" else "ABSENT",
    )


def scenario(case, x):
    a, b, c, d = x
    if case == "paths":
        key = {"BASE": "P", "DOCS": "D", "ROOT": "R"}[a]
        value = {"ABSENT": "absent", "CUSTOM": "custom", "STOCK": "template"}[c]
        steps = [a.lower()] if a != "BASE" else []
        if b == "MOVED":
            steps.append("redirect")
        steps.extend(
            [
                f"put {key} {value}",
                "put G template",
                d.lower(),
                f"expect {key} absent",
                "expect G absent",
            ]
        )
    else:
        steps = [
            f"put {k} old" for k, v in zip("AB", (a, b), strict=True) if v == "OLD"
        ]
        steps.extend(
            [
                "stop",
                "expect A current",
                "expect B " + ("absent" if b == "MISSING" else "old"),
            ]
        )
        if c == "EDIT":
            steps.append("put A changed")
        if d == "OFF":
            steps.append("disable")
        steps.extend(["upgrade", "expect A absent", "expect B absent"])
    return "; ".join(steps)


def actual(engine, case, inputs, keys):
    """Read final bytes through the fixture's assertion log. Always enforce the pause."""
    names = {
        "template": "STOCK",
        "absent": "ABSENT",
        "custom": "CUSTOM",
        "old": "OLD",
        "current": "CURRENT",
        "changed": "CHANGED",
    }
    table = {}
    for group in batched(inputs, 6):
        evidence = grade(engine, keys, [scenario(case, x) for x in group])
        for i, x in enumerate(group):
            rows = {"clean": evidence["clean"][i]} | {
                k: v["rows"][i] for k, v in evidence["faults"].items()
            }
            table[x] = {}
            for k, row in rows.items():
                if row["status"] == "invalid":
                    table[x][k] = None
                    continue
                obs = row["observations"]
                assert len(obs) == (2 if case == "paths" else 4)
                table[x][k] = [
                    all(item[2] for item in obs[:-2]),
                    *[names[item[1]] for item in obs[-2:]],
                ]
            assert table[x]["clean"] == [True, *model(case, x)], (
                case,
                x,
                table[x]["clean"],
                model(case, x),
            )
    return table
