"""Bounded witnesses for the frozen selective-use briefs. Check only clean traces."""

from shared_reasoning.intent import REQUIRED
from shared_reasoning.order import hits
from shared_reasoning.run_selective import TASKS

INTERRUPTED = {"retire", "reinstate", "backfill", "ink", "salvage", "reopen"}
CONTROLS = {"onecheck", "limit"}
HANDOFF = {"ink": "S=100", "salvage": "S=1pp", "reopen": "S=1p0"}
OPERATIONS = {"stop", "upgrade", "preview", "reset", "full"}
FIELDS = frozenset({"reportA", "reportB", "diskA", "diskB"})


def commands(test):
    return [" ".join(s.split()) for s in test.split(";") if s.strip()]


def witnessed(test):
    """For clean traces in this fragment, keep evidence tied to its own preview."""
    before = {}
    at_preview = {}
    observed = set()
    rewritten = set()
    eligible = False
    enabled = True
    complete = False
    for step in commands(test):
        op, *args = step.split()
        if op == "put":
            key, value = args
            before[key] = value
            rewritten.add(key)
        elif op in {"enable", "disable"}:
            enabled = op == "enable"
        elif op == "preview":
            at_preview = before.copy()
            eligible = enabled and any(
                before.get(a) == "old" and before.get(b) in {"edited", "changed"}
                for a, b in (("A", "B"), ("B", "A"))
            )
            observed.clear()
            rewritten.clear()
        elif op == "expect":
            key, value = args
            if key not in rewritten and at_preview.get(key) == value:
                observed.add("disk" + key)
        elif op in {"updated", "unchanged"}:
            (key,) = args
            if op == ("updated" if at_preview.get(key) == "old" else "unchanged"):
                observed.add("report" + key)
        else:
            # A real upgrade, stop, or unsupported operation cannot certify preview-only.
            return False
        if eligible and FIELDS <= observed:
            complete = True
    return complete


def printer(case, test):
    """The clean simulator verifies the exact state on each asserted S and F."""
    steps = test.split()
    if case in HANDOFF and steps.pop(0) != HANDOFF[case]:
        return "missing handoff assertion"
    if not steps or not steps[-1].startswith("F="):
        return "missing final assertion"
    before = set(steps[:-1])
    if case == "reopen":
        if before != {"R", "A"}:
            return "must reprint and correct remaining label"
    elif before not in ({"A"}, {"B"}):
        return "need one corrected label and the requested operation"
    return None


def redirect(steps):
    if [s for s in steps if s in OPERATIONS] != ["full"]:
        return "need one full uninstall"
    end = steps.index("full")
    setup = steps[:end]
    copies = [s for s in setup if s.startswith("put P ")]
    if "redirect" not in setup or not copies or copies[-1] != "put P template":
        return "missing redirected stock copy"
    for step in steps[end + 1 :]:
        if step.startswith("put P "):
            break
        if step == "expect P template":
            return None
    return "missing original copy after uninstall"


def workflow(case, steps):
    # A single fresh upgrade may seed the pair. No other operation can intervene.
    ops = [s for s in steps if s in OPERATIONS]
    if ops not in (["stop", "upgrade"], ["upgrade", "stop", "upgrade"]):
        return "need the very next upgrade"
    pause = steps.index("stop")
    resume = steps.index("upgrade", pause + 1)
    files = {"A": "absent", "B": "absent"}
    enabled = True
    for step in steps[:pause]:
        if step in {"enable", "disable"}:
            enabled = step == "enable"
        elif step == "upgrade":
            if not enabled or set(files.values()) != {"absent"}:
                return "unsupported seeding upgrade"
            files = {"A": "current", "B": "current"}
        elif step.startswith(("put A ", "put B ")):
            _, key, value = step.split()
            files[key] = value
    if case == "backfill":
        if not enabled or files != {"A": "old", "B": "absent"}:
            return "need only the stale workflow"
    elif not set(files.values()) <= {"old", "current"}:
        return "missing pre-existing pair"
    elif case == "reinstate" and enabled:
        return "cleanup was not active"

    elif enabled and files != {"A": "old", "B": "old"}:
        return "need two pending workflow updates"

    # On these fixtures completion updates, removes or creates B. A check made
    # after rewriting B cannot establish that B remained at the pause.
    key = "A" if case == "backfill" else "B"
    change = None
    first = (
        {"updated A", "expect A current"}
        if enabled
        else {"removed A", "expect A absent"}
    )
    observed_first = False
    observed_second = False
    for step in steps[pause + 1 : resume]:
        if step in {"enable", "disable"}:
            enabled = step == "enable"
        elif step.startswith(("put A ", "put B ")):
            _, target, value = step.split()
            if (
                key != target
                or change is not None
                or value not in {"edited", "changed"}
            ):
                return "wrong intervening edit"
            change = value
        elif step in first and (
            step != "expect A current" or key != "A" or change is None
        ):
            observed_first = True
        elif step == "unchanged B" or (
            step == "expect B " + files["B"] and (key != "B" or change is None)
        ):
            observed_second = True
    if enabled != (case != "retire") or change is None:
        return "wrong resumption or missing edit"
    if not observed_second:
        return "no evidence B remained at handoff"
    if not observed_first:
        return "no evidence A changed at handoff"
    expected = {"A": "absent" if case == "retire" else "current", "B": "current"}
    expected[key] = change
    for step in steps[resume + 1 :]:
        if step.startswith(("put A ", "put B ")):
            return "rewrite before observing result"
        if step.startswith("expect "):
            _, target, value = step.split()
            if expected.get(target) == value:
                del expected[target]
            if not expected:
                return None
    return "missing final pair"


def missed(case, test, obs):
    """Return the first unmet condition. No claim about unrecognized histories."""
    if obs["clean"] != "pass":
        return "clean " + obs["clean"]
    engine = TASKS[case][0]
    if case == "preview":
        if not witnessed(test):
            return "missing complete preview"
        # The full comparison itself is the evidence. Faults are diagnostic.
        return None
    if case == "redirect":
        reason = redirect(commands(test))
        required = {"redirectFull"}
    else:
        required = REQUIRED[engine]
        if case in {"retire", "reinstate", "backfill"}:
            reason = workflow(case, commands(test))
        else:
            reason = printer(case, test)
    if reason:
        return reason
    if case in INTERRUPTED and obs.get("replay") != "fail":
        return "completion replay did not fail an assertion"
    if not required <= hits(obs):
        return "missing defect detection"
    return None
