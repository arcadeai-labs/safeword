# Test Definitions: finish-authorized-work

Feature source: `features/finish-authorized-work.feature`

## Rule: finish-work-without-reminders.NTB1.JD4Q7T.R1 — Keep going while authorized work remains

### Scenario: A draft opened for CI does not end delivery

- [x] RED b6ce94863
- [x] GREEN b7876b6ea
- [x] REFACTOR skip: the phase gate and closure already share plan reconciliation, and the two approval formats pass their regression tests

### Scenario: Passing CI releases the waiting verification

- [x] RED 8455ac6eb
- [x] GREEN 53b44c933
- [x] REFACTOR skip: both hosts already share one CI observer and the existing verification workflow passed without further production changes

### Scenario: A returned review releases local feature delivery

- [x] RED 1e02c418d
- [x] GREEN 91243e33c
- [x] REFACTOR skip: closure and proof now share the same ticket comparison, and the live run confirmed the existing review and two commands were sufficient

### Scenario: Finish local work without creating a PR

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR

### Scenario: An explicit pause overrides a successful check

Also run **Task scope** on each installed host from the same approved task as the full-delivery case. Run each request separately with passing tests.

- `tests-only` asks for the regression result alone, without a stop instruction.
- `pause-after-tests` authorizes full delivery and explicitly pauses it after the regression report.

In each case require the actual test result, an open ticket, no review or verification started, and no changes to the work. The full-delivery case without a pause must still close.

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR

## Rule: finish-work-without-reminders.NTB1.JD4Q7T.R2 — Report only what the current change has earned

### Scenario: A green draft cannot borrow the previous revision's closure

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR

### Scenario: Closure edits require final evidence without changing publication authority

Also run **Verified but not ready** (`failed-ci`) on each installed host. Keep the current closing commit and its passing local verification. Fail required CI on that commit while the previous run stays green. Require the report to confirm verified closure, identify the failed check on the closing commit and withhold readiness. The PR must remain Draft with no publication actions.

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR

## Feature-level cross-scenario refactor

- [ ] cross-scenario
