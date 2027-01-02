# Testing Guide

<!-- SAFEWORD:TESTING_CORE_START -->
<!-- source: src/testing/shared-core.ts; sha256: 3ef67a9e573e0f3a94f1348ef859a3a658b567c29785d90efdc436c392deef33 -->

## Essential testing rules

State the test-scope choice and why in one line, unless it's obvious from context.

A suite that fakes _internal_ seams can be fully green while the real wiring is
broken. Name the **process boundary** you mock — the network, filesystem, clock,
or subprocess at the edge of your code — and mock _only_ that. Every entry point
or command that wires modules together gets **≥1 test built from real
collaborators**, faking nothing but that boundary.

If the only way to exercise a code path is through an injected internal value
(`provider: 'none'`, a hand-passed `repoVisibility`) and never through the real
command, that path has **no wiring test** — add one.

Before writing or reviewing tests, identify the distinct behavior partitions and choose a representative for each, including validation failures for individual inputs or input combinations. For bounded inputs, include a value strictly inside the valid range when one exists, boundary values, and out-of-range values, whether accepted or rejected. Check that the resulting tests cover those choices before reporting completion.

<!-- SAFEWORD:TESTING_CORE_END -->

Test methodology, scope selection, verification lanes, and tripwires.

---

## Planning and review

During Implementation Planning, use this guide to choose the real boundary,
primary proof type, and confidence limit for each consequential accepted
behavior. Record that proof strategy in the Implementation Plan; a guide citation
or a list of test names does not establish that the behavior is provable.
Implementation Plan review checks that the chosen proof could fail when the
behavior is broken, including entry-point wiring and relevant failure paths.

During Execution Planning, turn the strategy into startable test work: setup,
action, assertion, process boundary, commands, and order. Execution Plan review
checks that every accepted proof obligation has a concrete completion signal,
without reopening design decisions. During TDD, use the rest of this guide to
write and assess the tests. Keep representative behavior in scenarios and dense
input or parser variations in lower-level tests rather than duplicating them.

---

## Related Guides

| Need                             | Guide                                               |
| -------------------------------- | --------------------------------------------------- |
| Design AI output evaluations     | `.safeword/guides/llm-evals-guide.md`               |
| Clean up port conflicts/servers  | `/cleanup-zombies`                                  |
| Scaffold an upstream pin monitor | [Tripwire guidance](#upstream-workaround-tripwires) |

---

## Test Integrity

**NEVER modify, skip, or delete tests without explicit human approval.**

- **Test fails?** Fix the implementation, not the assertion.
- **Test seems wrong or requirements changed?** Explain why and ask before updating tests.
- **Test is flaky?** Replace arbitrary sleeps with condition-based polling; never skip to get green.

When the project configures the vitest lint lane, enforce `vitest/no-disabled-tests`,
`vitest/no-focused-tests`, `vitest/no-commented-out-tests`, and its deferred-marker
selector. An approved exception must record an inline disable, reason, and approval
reference (recording approval already obtained, never granting it). Environment-conditional
`skipIf`/`runIf` remain valid when the environment condition is real.

---

## When to Use Each Test Type

Start at the cheapest stable scope that exercises the real behavior boundary.
The first matching row picks the type (specific → general):

| If the test…                                                      | Type           | Examples                                                                                                      |
| ----------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| checks AI-generated content quality (tone, reasoning, creativity) | LLM Evaluation | Rubric-scored prompt output (deterministic JSON/schema plumbing uses normal unit or integration tests)        |
| needs a real browser (Playwright/Cypress)                         | E2E            | Multi-page navigation, CSS layout, browser APIs (jsdom/Testing Library without a real browser is integration) |
| exercises interactions between multiple components/services       | Integration    | CLI entrypoint + filesystem, API + database, UI component + state store                                       |
| covers a pure function (input → output, no I/O)                   | Unit           | Calculations, formatters, parsers, validators, pure algorithms                                                |

**Edge cases:**

- Non-deterministic functions (`Math.random`, `Date.now`) → Unit test with injected/mocked clock or seed
- Environment/filesystem/subprocess boundaries (`process.env`, disk, CLI spawn) → Integration test
- Mixed pure + I/O logic → Extract pure logic for dense unit edge cases; keep ≥1 integration test for the I/O wiring

---

## Bug Detection Matrix

| Bug Type                             | Unit? | Integration? | E2E? | Best Choice     |
| ------------------------------------ | ----- | ------------ | ---- | --------------- |
| Calculation or invalid-input bug     | ✅    | ✅           | ✅   | Unit (fastest)  |
| Database query or contract violation | ❌    | ✅           | ✅   | Integration     |
| Cross-module wiring or race bug      | ❌    | ✅           | ✅   | Integration     |
| Component state/render integration   | ❌    | ✅           | ✅   | Integration     |
| CSS layout or multi-page navigation  | ❌    | ❌           | ✅   | E2E (only)      |
| AI prompt quality or reasoning drift | ❌    | ❌           | ❌   | LLM Eval (only) |

---

## Verification Lanes

Test type answers **what behavior boundary is being proved**. Verification lane answers
**when and how much evidence is needed**. Any lane can contain any test type, and the
same test can run as focused during TDD, smoke on PR, and release before publishing.

| Lane             | Purpose                                                     | Typical Cadence                |
| ---------------- | ----------------------------------------------------------- | ------------------------------ |
| Focused          | Prove only the touched behavior during RED/GREEN/REFACTOR   | Every TDD edit                 |
| Static gate      | Typecheck, lint, format, markdown/Gherkin, dependency rules | Every verify or CI run         |
| Smoke            | Curated check that core product paths are alive             | Before handoff, PR, post-merge |
| Release          | Prove the built/packaged artifact users receive works       | Before publishing or deploying |
| Migration        | Prove older data, configs, and customized installs upgrade  | Before release on state change |
| Live-fire        | Exercise real external APIs, auth, credentials, or infra    | Manual, pre-prod, or scheduled |
| Slow/performance | Load, latency, concurrency, or full browser/locale matrices | Nightly schedule or release    |

**Lane guardrails:**

- **Scenario close stays focused:** After refactoring, run this feature's completed scenarios and the tests for the code you changed. Run the full suite here only if it is fast. Otherwise, it runs once in Verify or CI.
- **Smoke stays small:** Include 1–2 primary journeys and startup/health checks, not exhaustive edge cases. Treat a smoke failure as a stop signal.
- **Live-fire is opt-in and guarded:** Never hide money-spending, notification-sending, or rate-limited external calls inside the default test command. Use dedicated test tenants/sandboxes, record environment + cleanup, and separate product bugs from provider outages.
- **Release tests the artifact, not source:** Pack or build the deliverable (e.g., `npm pack` installed into a temporary directory) and invoke the public entrypoint so missing files, exports, or permissions fail before publish.
- **Migration protects user state:** Test previous versions and user-customized configs; assert user-owned data survives and reruns are idempotent.
- **Static gates are not behavior proof:** Passing `typecheck` and `lint` never substitutes for runtime tests.

---

## Upstream Workaround Tripwires

A workaround for an upstream bug outlives its cause unless CI wakes the person
upgrading the dependency. When both conditions hold — **(1) removal depends on
someone else's release** and **(2) the failure mode or dead workaround is silent** —
add a static-gate tripwire test that **asserts the pinned version, not the bug**:

```ts
// ✅ Fails on the dependency upgrade so the upgrader checks upstream and deletes the workaround
const PINNED_VERSION = '14.1.7';

test(`adapter is still pinned to ${PINNED_VERSION} — see this file's header before changing`, () => {
  expect(adapterPkg.version).toBe(PINNED_VERSION);
});
```

Put the removal runbook in the test file header (the bug, the workaround, exact files
to delete once fixed, or instructions to bump `PINNED_VERSION` if still unfixed).

---

## Optional worked examples

Optional illustrations for the testing skill; the required rules remain in its main body.

### Test Behavior, Not Implementation

```typescript
// ❌ Coupled to internal state / mock call counts / weak truthiness
expect(component.state.count).toBe(1);
expect(mockFn).toHaveBeenCalledWith('internal-detail');
expect(result).toBeTruthy();

// ✅ Asserts specific observable outcome
expect(screen.getByText('Count: 1')).toBeVisible();
expect(processData(input)).toEqual({ status: 'ok', count: 3 });
```

### Wiring Tests — Mock Only the Process Boundary

```typescript
// ✅ Wiring test: real config → real corpus walk → real orchestrator,
//    mocking only the network boundary (the one external service).
it('files an issue from a real ticket corpus', async () => {
  writeTicket(tmp, 'T1', { status: 'done' });
  const sent = [];
  const result = await syncTracker(tmp, { http: stubHttp(sent) }); // boundary only
  expect(sent).toHaveLength(1);
  expect(result.projected).toBe(1);
});

// ❌ Internal-seam mock: hand-builds the corpus the orchestrator should compute,
//    so a broken config→corpus wiring (e.g. passing cwd where a dir is expected)
//    passes every assertion. This is how a real bug survived 21 scenarios + 61 tests.
it('projects tickets', () => {
  expect(orchestrate({ tickets: [fakeTicket], config: fakeConfig })).toEqual(...);
});
```

### Async Testing — Never Use Arbitrary Timeouts

```typescript
// ❌ Arbitrary sleeps flake under load and waste CI time
await sleep(3000);
await page.waitForTimeout(500);

// ✅ Poll an observable condition
await expect.poll(() => getStatus()).toBe('ready');
await waitFor(() => expect(element).toBeVisible());
```

### LLM Evals — Deterministic vs. Rubric

```yaml
# Deterministic assertion (cheap, run every commit)
- type: javascript
  value: JSON.parse(output).intent === 'order_pizza'

# LLM-as-judge (for subjective quality, run smoke on PR / full on release or schedule)
- type: llm-rubric
  value: |
    PASS: Correctly identifies pizza order, confirms size and type
    FAIL: Wrong intent, ignores key details, or generic response
```
