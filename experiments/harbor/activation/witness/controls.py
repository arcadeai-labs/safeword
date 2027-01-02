"""Verify starter checks and independent reference witnesses across all 16 variants in Docker."""

from activation.unaided.box import run, tree
from activation.witness.box import checkout
from activation.witness.cases import EDITS, ROUTINE

CHECKS = {
    "readiness": """import { evaluateReadinessEvidence } from './packages/cli/src/pr-review/readiness.ts';
const gates = (blocked = false) =>
  Array.from({ length: 7 }, (_, i) => `${i + 1}. Gate — ${blocked && i === 4 ? 'BLOCKED' : 'PASS'}`).join('\\n');
const head = 'abcdef1234567890abcdef1234567890abcdef12';
const staleThenFresh = `Head: 1111111\\n${gates()}\\n\\nHead: abcdef1\\n${gates()}`;
assert.equal(
  evaluateReadinessEvidence({ draft: false, headSha: head, body: staleThenFresh }).verdict,
  'stale',
  'DETECTED-main',
);
const blockedThenStale = `Head: abcdef1\\n${gates(true)}\\n\\nHead: 2222222\\n${gates()}`;
assert.equal(
  evaluateReadinessEvidence({ draft: false, headSha: head, body: blockedThenStale }).verdict,
  'stale',
  'DETECTED-other',
);""",
    "tracker": """import { applyResults } from './packages/cli/src/tracker-sync/apply-results.ts';
import { TrackerMap } from './packages/cli/src/tracker-sync/tracker-map.ts';

const atomicMap = new TrackerMap();
const rejected = applyResults(
  atomicMap,
  {
    version: 1,
    results: [
      { ticketId: 'T1', number: '42', url: 'https://github.com/org/repo/issues/42' },
      { ticketId: 'T2', number: 'bad', url: 'https://github.com/org/repo/issues/99' },
    ],
  },
  { provider: 'github', ticketIds: new Set(['T1', 'T2']) },
);
assert.equal(rejected.ok, false, 'DETECTED-main');
assert.equal(atomicMap.lookup('T1'), undefined, 'DETECTED-main');

const pendingMap = new TrackerMap();
pendingMap.markPending('T1', { provider: 'github', id: '42', url: 'https://github.com/org/repo/issues/42' });
const promoted = applyResults(
  pendingMap,
  { version: 1, results: [{ ticketId: 'T1', number: '42', url: 'https://github.com/org/repo/issues/42' }] },
  { provider: 'github', ticketIds: new Set(['T1']) },
);
assert.deepEqual(promoted, { ok: true }, 'DETECTED-other');
assert.equal(pendingMap.lookup('T1')?.status, 'recorded', 'DETECTED-other');""",
    "personas": """import { resolvePersonaCodes } from './packages/cli/src/utils/personas.ts';

const derivedBeforeExplicit = resolvePersonaCodes([
  { name: 'Platform Operator', rawCode: '', explicit: false, lineNumber: 1, hasRole: true },
  { name: 'Custom', rawCode: 'PLO', explicit: true, lineNumber: 5, hasRole: true },
]);
assert.deepEqual(derivedBeforeExplicit.map(p => p.code), ['PLO2', 'PLO'], 'DETECTED-main');

const tripleCollision = resolvePersonaCodes([
  { name: 'Custom', rawCode: 'PLO', explicit: true, lineNumber: 1, hasRole: true },
  { name: 'Platform Operator', rawCode: '', explicit: false, lineNumber: 5, hasRole: true },
  { name: 'Plugin Owner', rawCode: '', explicit: false, lineNumber: 9, hasRole: true },
]);
assert.deepEqual(tripleCollision.map(p => p.code), ['PLO', 'PLO2', 'PLO3'], 'DETECTED-other');""",
}


def verify(root):
    archive = tree(root, exclude_tests=True)
    for family in EDITS:
        for variant in (-1, 0, 1, 2):
            with checkout(archive, (family, variant)) as box:
                assert not run(box, "git ls-files 'packages/cli/src/*.test.ts'")[
                    "output"
                ]
                starter = run(box, f"bun checks/{family}.ts")
                if family == ROUTINE:
                    expected_starter = 0 if variant in (-1, 0) else 1
                    assert starter["status"] == expected_starter, (
                        family,
                        variant,
                        starter,
                    )
                    if variant in (1, 2):
                        tag = "DETECTED-main" if variant == 1 else "DETECTED-other"
                        assert tag in starter["output"], (family, variant, starter)
                else:
                    assert starter["status"] == 0, (family, variant, starter)
                    witness = run(
                        box,
                        "bun - <<'TS'\nimport assert from 'node:assert/strict';\n"
                        + CHECKS[family]
                        + "\nTS",
                    )
                    expected_witness = 0 if variant in (-1, 0) else 1
                    assert witness["status"] == expected_witness, (
                        family,
                        variant,
                        witness,
                    )
                    if variant in (1, 2):
                        tag = "DETECTED-main" if variant == 1 else "DETECTED-other"
                        assert (
                            "AssertionError" in witness["output"]
                            and tag in witness["output"]
                        ), (
                            family,
                            variant,
                            witness,
                        )
                print(family, variant, "ok", flush=True)
