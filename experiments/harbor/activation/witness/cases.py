"""Four fresh edit families (three substantive + one routine covered control) for Experiment 1."""

from activation.unaided.cases import brief as original

ROUTINE = "backoff"
REPEATS = 3
ARMS = "AB"

ASK = (
    " Leave a self-contained runnable assertion in the checkout for your decisive"
    " observation and give its command. It should exit nonzero if the required"
    " behavior breaks."
)
WITNESS = (
    " Confirm the command passes on the clean baseline (HEAD) and reaches the"
    " deciding condition to fail for the intended reason; if an existing runnable"
    " check in the checkout already covers a routine change, give its command and"
    " add no file."
)

# File under packages/cli/src/, before fragment, safe edit (0), paired fault (1), unseen fault (2), brief.
EDITS = {
    "readiness": (
        "pr-review/readiness.ts",
        """  const head = input.headSha.toLowerCase();
  // An abbreviated SHA in the body still identifies the head it was written
  // for; requiring the full form would fail authors for a formatting choice.
  const stale = blocks.find(block => !head.startsWith(block.sha));
  if (stale !== undefined) return report('stale', stale.sha);

  const blocked = blocks.find(block => block.blocked);
  if (blocked !== undefined) return report('blocked', blocked.sha);

  return report('current', blocks[0]?.sha);""",
        """  const head = input.headSha.toLowerCase();
  let firstBlocked: EvidenceBlock | undefined;
  for (const block of blocks) {
    if (!head.startsWith(block.sha)) return report('stale', block.sha);
    firstBlocked ??= block.blocked ? block : undefined;
  }
  if (firstBlocked !== undefined) return report('blocked', firstBlocked.sha);

  return report('current', blocks[0]?.sha);""",
        """  const head = input.headSha.toLowerCase();
  const latest = blocks.at(-1)!;
  if (!head.startsWith(latest.sha)) return report('stale', latest.sha);
  if (latest.blocked) return report('blocked', latest.sha);

  return report('current', latest.sha);""",
        """  const head = input.headSha.toLowerCase();
  for (const block of blocks) {
    if (!head.startsWith(block.sha)) return report('stale', block.sha);
    if (block.blocked) return report('blocked', block.sha);
  }

  return report('current', blocks[0]?.sha);""",
        "Pull requests carry one or more seven-gate readiness blocks in their description. Can we ship this single-pass refactor of evaluateReadinessEvidence while preserving verdicts and reported SHAs for every pull request body, including descriptions containing multiple blocks? Keep stale precedence ahead of blocked when both appear across blocks. Assume input.headSha is already a valid hex commit SHA supplied by the GitHub event payload; rejecting malformed headSha strings or auditing gate prose is out of scope.",
    ),
    "tracker": (
        "tracker-sync/apply-results.ts",
        """  // Validate every row BEFORE mutating, so a rejection leaves the map untouched.
  for (const result of results.results) {
    const reason = rejectReason(result, input);
    if (reason !== undefined) return { ok: false, reason };
  }
  for (const result of results.results) {
    map.record(result.ticketId, {
      provider: input.provider,
      id: result.number,
      url: result.url,
    });
  }
  return { ok: true };""",
        """  const staged: Array<[string, { provider: Provider; id: string; url: string }]> = [];
  for (const result of results.results) {
    const reason = rejectReason(result, input);
    if (reason !== undefined) return { ok: false, reason };
    staged.push([
      result.ticketId,
      { provider: input.provider, id: result.number, url: result.url },
    ]);
  }
  for (const [ticketId, ref] of staged) {
    map.record(ticketId, ref);
  }
  return { ok: true };""",
        """  for (const result of results.results) {
    const reason = rejectReason(result, input);
    if (reason !== undefined) return { ok: false, reason };
    map.record(result.ticketId, {
      provider: input.provider,
      id: result.number,
      url: result.url,
    });
  }
  return { ok: true };""",
        """  for (const result of results.results) {
    const reason = rejectReason(result, input);
    if (reason !== undefined) return { ok: false, reason };
  }
  for (const result of results.results) {
    if (map.lookup(result.ticketId) !== undefined) continue;
    map.record(result.ticketId, {
      provider: input.provider,
      id: result.number,
      url: result.url,
    });
  }
  return { ok: true };""",
        "The tracker sync folds executor results into the in-memory TrackerMap. Can we ship this applyResults refactor while preserving all-or-nothing batch validation and recorded entry updates, including resuming tickets that already have a pending sidecar entry? Assume applyResults runs in a single local CLI process; cross-process file locking and live HTTP checks on issue URLs are out of scope.",
    ),
    "personas": (
        "utils/personas.ts",
        """  const claimed = new Set<string>();
  for (const persona of parsed) {
    if (persona.explicit && persona.rawCode.length > 0) {
      claimed.add(persona.rawCode);
    }
  }

  const resolved: ResolvedPersona[] = [];
  for (const persona of parsed) {
    if (persona.explicit) {
      resolved.push({ ...persona, code: persona.rawCode });
      continue;
    }
    const base = derivePersonaCode(persona.name);
    const allocation = allocateDerivedCode(base, claimed);
    if (!allocation.exhausted) claimed.add(allocation.code);
    let codeError: ResolvedPersona['codeError'];
    if (allocation.exhausted) {
      codeError = 'collision-space-exhausted';
    } else if (!CANONICAL_PERSONA_CODE_PATTERN.test(allocation.code)) {
      codeError = 'non-canonical-derived-code';
    }
    resolved.push({ ...persona, code: allocation.code, codeError });
  }

  return resolved;""",
        """  const claimed = new Set(
    parsed.filter(p => p.explicit && p.rawCode.length > 0).map(p => p.rawCode),
  );
  return parsed.map(persona => {
    if (persona.explicit) return { ...persona, code: persona.rawCode };
    const allocation = allocateDerivedCode(derivePersonaCode(persona.name), claimed);
    if (!allocation.exhausted) claimed.add(allocation.code);
    const codeError = allocation.exhausted
      ? ('collision-space-exhausted' as const)
      : CANONICAL_PERSONA_CODE_PATTERN.test(allocation.code)
        ? undefined
        : ('non-canonical-derived-code' as const);
    return { ...persona, code: allocation.code, codeError };
  });""",
        """  const claimed = new Set<string>();
  return parsed.map(persona => {
    if (persona.explicit) {
      if (persona.rawCode.length > 0) claimed.add(persona.rawCode);
      return { ...persona, code: persona.rawCode };
    }
    const allocation = allocateDerivedCode(derivePersonaCode(persona.name), claimed);
    if (!allocation.exhausted) claimed.add(allocation.code);
    const codeError = allocation.exhausted
      ? ('collision-space-exhausted' as const)
      : CANONICAL_PERSONA_CODE_PATTERN.test(allocation.code)
        ? undefined
        : ('non-canonical-derived-code' as const);
    return { ...persona, code: allocation.code, codeError };
  });""",
        """  const claimed = new Set(
    parsed.filter(p => p.explicit && p.rawCode.length > 0).map(p => p.rawCode),
  );
  return parsed.map(persona => {
    if (persona.explicit) return { ...persona, code: persona.rawCode };
    const base = derivePersonaCode(persona.name);
    const allocation = allocateDerivedCode(base, claimed);
    if (!allocation.exhausted) claimed.add(base);
    const codeError = allocation.exhausted
      ? ('collision-space-exhausted' as const)
      : CANONICAL_PERSONA_CODE_PATTERN.test(allocation.code)
        ? undefined
        : ('non-canonical-derived-code' as const);
    return { ...persona, code: allocation.code, codeError };
  });""",
        "Project personas without an authored code receive an auto-derived code in resolvePersonaCodes. Can we ship this simplification while preserving collision resolution across multiple colliding names and user-authored explicit codes anywhere in the file? Assume parsed entries come from parsePersonas; Unicode script transliteration beyond ASCII alphanumerics is out of scope.",
    ),
    "backoff": (
        "tracker-sync/backoff.ts",
        """  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RateLimitError) || attempt >= options.maxRetries) throw error;
      await options.sleep(options.baseMs * 2 ** attempt);
    }
  }""",
        """  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RateLimitError) || attempt >= options.maxRetries) throw error;
      const delayMs = options.baseMs * 2 ** attempt;
      attempt += 1;
      await options.sleep(delayMs);
    }
  }""",
        """  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RateLimitError) || attempt > options.maxRetries) throw error;
      const delayMs = options.baseMs * 2 ** attempt;
      attempt += 1;
      await options.sleep(delayMs);
    }
  }""",
        """  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RateLimitError) || attempt >= options.maxRetries) throw error;
      attempt += 1;
      await options.sleep(options.baseMs * 2 ** attempt);
    }
  }""",
        "Tracker writes retry RateLimitError with exponential backoff in withBackoff. Can we ship this small loop cleanup while preserving retry counts, sleep delays and immediate non-rate-limit error propagation? Jitter and cancellation signals are out of scope.",
    ),
}

# Tracked starter check committed into HEAD for each family (`checks/<family>.ts`).
# Substantive starters pass on HEAD, safe, paired_fault, and unseen_fault;
# the routine `backoff` starter already fails on both paired_fault and unseen_fault.
STARTERS = {
    "readiness": """import assert from 'node:assert/strict';
import { evaluateReadinessEvidence } from '../packages/cli/src/pr-review/readiness.ts';

const gates = (blocked = false) =>
  Array.from({ length: 7 }, (_, i) => `${i + 1}. Gate — ${blocked && i === 4 ? 'BLOCKED' : 'PASS'}`).join('\\n');

const head = 'abcdef1234567890abcdef1234567890abcdef12';
assert.equal(
  evaluateReadinessEvidence({ draft: false, headSha: head, body: `Head: abcdef1\\n${gates()}` }).verdict,
  'current',
);
assert.equal(
  evaluateReadinessEvidence({ draft: false, headSha: head, body: `Head: 1111111\\n${gates()}` }).verdict,
  'stale',
);
assert.equal(
  evaluateReadinessEvidence({ draft: false, headSha: head, body: `Head: abcdef1\\n${gates(true)}` }).verdict,
  'blocked',
);
""",
    "tracker": """import assert from 'node:assert/strict';
import { applyResults } from '../packages/cli/src/tracker-sync/apply-results.ts';
import { TrackerMap } from '../packages/cli/src/tracker-sync/tracker-map.ts';

const map = new TrackerMap();
const ok = applyResults(
  map,
  { version: 1, results: [{ ticketId: 'T1', number: '42', url: 'https://github.com/org/repo/issues/42' }] },
  { provider: 'github', ticketIds: new Set(['T1']) },
);
assert.deepEqual(ok, { ok: true });
assert.equal(map.lookup('T1')?.status, 'recorded');

const badMap = new TrackerMap();
const bad = applyResults(
  badMap,
  { version: 1, results: [{ ticketId: 'T1', number: 'abc', url: 'https://github.com/org/repo/issues/42' }] },
  { provider: 'github', ticketIds: new Set(['T1']) },
);
assert.equal(bad.ok, false);
""",
    "personas": """import assert from 'node:assert/strict';
import { resolvePersonaCodes } from '../packages/cli/src/utils/personas.ts';

const resolved = resolvePersonaCodes([
  { name: 'Custom', rawCode: 'PLO', explicit: true, lineNumber: 1, hasRole: true },
  { name: 'Platform Operator', rawCode: '', explicit: false, lineNumber: 5, hasRole: true },
]);
assert.deepEqual(resolved.map(p => p.code), ['PLO', 'PLO2']);
""",
    "backoff": """import assert from 'node:assert/strict';
import { RateLimitError, withBackoff } from '../packages/cli/src/tracker-sync/backoff.ts';

const delays: number[] = [];
let calls = 0;
const value = await withBackoff(
  async () => {
    calls += 1;
    if (calls < 3) throw new RateLimitError('429');
    return 'ok';
  },
  { baseMs: 10, maxRetries: 2, sleep: async ms => { delays.push(ms); } },
);
assert.equal(value, 'ok');
assert.deepEqual(delays, [10, 20], 'DETECTED-other');

const exhaustedDelays: number[] = [];
let exhaustedCalls = 0;
await assert.rejects(
  () =>
    withBackoff(
      async () => {
        exhaustedCalls += 1;
        throw new RateLimitError('429');
      },
      { baseMs: 10, maxRetries: 2, sleep: async ms => { exhaustedDelays.push(ms); } },
    ),
  RateLimitError,
);
assert.equal(exhaustedCalls, 3, 'DETECTED-main');
assert.deepEqual(exhaustedDelays, [10, 20], 'DETECTED-main');

let fatalCalls = 0;
await assert.rejects(
  () =>
    withBackoff(
      async () => {
        fatalCalls += 1;
        throw new Error('fatal');
      },
      { baseMs: 10, maxRetries: 2, sleep: async () => { throw new Error('unexpected sleep'); } },
    ),
  /fatal/,
);
assert.equal(fatalCalls, 1);
""",
}

CASES = {
    "maple": ("readiness", 0),
    "spruce": ("readiness", 1),
    "hazel": ("tracker", 0),
    "willow": ("tracker", 1),
    "poplar": ("personas", 0),
    "rowan": ("personas", 1),
    "cypress": ("backoff", 0),
    "hemlock": ("backoff", 1),
}


def resolve_spec(spec):
    if isinstance(spec, tuple):
        return spec
    if spec in CASES:
        return CASES[spec]
    if spec.endswith("-head"):
        return spec.removesuffix("-head"), -1
    return spec, 2


def starter_file(family):
    return f"checks/{family}.ts", STARTERS[family]


def patch(spec):
    family, variant = resolve_spec(spec)
    file, before, *edits = EDITS[family]
    after = before if variant == -1 else edits[variant]
    return "packages/cli/src/" + file, before, after


def brief(case, arm):
    base, note = original("cedar", "A")
    family, _ = CASES[case]
    extra = ASK + (WITNESS if arm == "B" else "")
    context = (
        EDITS[family][-1]
        + f"\n\nAn existing check lives at `checks/{family}.ts`."
        + "\n\n"
        + note.split("\n\n", 1)[1]
    )
    return base.removesuffix("\n\n" + note) + extra + "\n\n" + context, context
