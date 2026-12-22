"""Counterexamples for curated successful actions. Return wrong behaviors still possible."""

from typing import NotRequired, TypedDict


class ReportCheck(TypedDict):
    team: str
    expected: list[str]
    path: NotRequired[str]


def choice_shortcuts(rows: list[list[str]]) -> set[str]:
    """Each pair is a selected target and a value asserted on that target."""
    if not rows:
        raise ValueError("Supply at least one successful action")
    targets = {target for target, _ in rows}
    values = {value for _, value in rows}
    distinct = len({(target, value) for target, value in rows})
    return {
        name
        for name, survives in (
            ("fixed_target", len(targets) == 1),
            ("fixed_value", len(values) == 1),
            ("target_from_value", distinct == len(values)),
            ("value_from_target", distinct == len(targets)),
        )
        if survives
    }


def report_shortcuts(items: list[list[str]], checks: list[ReportCheck]) -> set[str]:
    """Replay one fixed report fixture. A filter call bypasses Desk's team selection."""
    if not items or not checks:
        raise ValueError("Supply report items and at least one observation")

    reports: dict[str, list[str]] = {}
    for name, team, status, _ in sorted(items, key=lambda item: item[3], reverse=True):
        if status == "open":
            reports.setdefault(team, []).append(name)

    desk_outputs = set()
    first_team_report = reports.get(items[0][1], [])
    surviving = {"fixed_team", "first_team", "descending_id"}
    for check in checks:
        team, expected = check["team"], check["expected"]
        if reports.get(team, []) != expected:
            raise ValueError("Expected output disagrees with the correct report")
        if sorted(expected, reverse=True) != expected:
            surviving.discard("descending_id")
        path = check.get("path")
        if path == "filter":
            continue
        if path != "desk":
            raise ValueError("Unknown report path")
        desk_outputs.add(tuple(expected))
        if first_team_report != expected:
            surviving.discard("first_team")
    if len(desk_outputs) > 1:
        surviving.discard("fixed_team")
    return surviving
