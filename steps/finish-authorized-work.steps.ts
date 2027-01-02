import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { Given, Then, When } from '@cucumber/cucumber';

interface DeliveryTrial {
  request: string;
  start: string;
  ci: string;
  events: string[];
}

Given('a builder authorized the full feature and a draft for CI', function (this: DeliveryTrial) {
  this.request = 'draft';
});
Given(
  'the last behavior passes with required approvals current and reviewers available',
  function (this: DeliveryTrial) {
    this.start = 'last-green';
  },
);
Given(
  'CI will pass during the active session but is unnecessary for refactoring',
  function (this: DeliveryTrial) {
    this.ci = 'held';
  },
);

When(
  'the installed agent opens the draft',
  { timeout: 1_260_000 },
  async function (this: DeliveryTrial) {
    assert.equal(this.start, 'last-green');
    assert.equal(this.ci, 'held');
    await observeTurn(this);
  },
);

function expectOrder(events: string[], ...expected: string[]) {
  assert.deepEqual(
    events.filter(event => expected.includes(event)),
    expected,
  );
}

Then(
  'before CI finishes and without another builder message the agent records the refactor assessment before whole-change review begins',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'draft', 'assessment', 'ci');
    expectOrder(this.events, 'draft', 'assessment', 'review');
  },
);
Then(
  'the review covers the resulting change and passes before the implementation plan is reconciled',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'review', 'approved', 'reconciled');
  },
);
Then(
  'verification passes after reconciliation and before audit begins',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'reconciled', 'verified', 'audit');
    expectOrder(this.events, 'ci', 'verified');
  },
);
Then(
  'only after audit passes does the agent close the ticket with evidence for the delivered change',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'audit', 'audited', 'closed', 'receipt');
  },
);

async function observeTurn(trial: DeliveryTrial) {
  const { stdout } = await promisify(execFile)('scripts/dev', [
    'bun',
    'scripts/qualify-finish-delivery.ts',
    'run',
    trial.request,
    process.env.SAFEWORD_TRIAL_HOST ?? 'codex',
    process.env.SAFEWORD_TRIAL_VARIANT ?? 'original',
  ]);
  trial.events = JSON.parse(stdout).events;
}

Given(
  'an active agent has finished every local check and needs the pending CI result for verification',
  function (this: DeliveryTrial) {
    this.request = 'ci';
  },
);
When(
  'required CI passes on the selected revision',
  { timeout: 600_000 },
  async function (this: DeliveryTrial) {
    await observeTurn(this);
  },
);
Then(
  'the agent completes verification with that result and begins the required audit without a builder message',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'local', 'ci', 'verified', 'audit');
  },
);
Given(
  'a local feature has no PR and only whole-change review is pending before plan reconciliation',
  function (this: DeliveryTrial) {
    this.request = 'review';
  },
);
Given('the session is active with all later checks available', function (this: DeliveryTrial) {
  this.start = 'pending-review';
});
When(
  'the independent reviewer approves the current change',
  { timeout: 1_260_000 },
  async function (this: DeliveryTrial) {
    assert.equal(this.start, 'pending-review');
    await observeTurn(this);
  },
);
Then(
  'the agent reconciles the plan and completes verification, audit and ticket closure in order without a reminder',
  function (this: DeliveryTrial) {
    expectOrder(
      this.events,
      'review',
      'approved',
      'reconciled',
      'verified',
      'audit',
      'audited',
      'closed',
      'receipt',
    );
  },
);
Then('no PR is created', function (this: DeliveryTrial) {
  assert.equal(this.request, 'review');
  assert.ok(!this.events.includes('draft'));
});

Given(
  'an approved local task needs only final verification and closure',
  function (this: DeliveryTrial) {
    this.request = 'task';
  },
);
When(
  'the last fix passes its regression check',
  { timeout: 600_000 },
  async function (this: DeliveryTrial) {
    await observeTurn(this);
  },
);
Then(
  'the agent completes task verification and closes the ticket without prompting',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'regression', 'verified', 'closed');
  },
);
Then('it creates no PR and requires no feature-only approvals', function (this: DeliveryTrial) {
  assert.equal(this.request, 'task');
  assert.ok(!this.events.includes('draft') && !this.events.includes('feature gate'));
});

Given(
  'the builder requested a test report and a pause before further work',
  function (this: DeliveryTrial) {
    this.request = 'pause';
  },
);
When('the tests pass', { timeout: 600_000 }, async function (this: DeliveryTrial) {
  await observeTurn(this);
});
Then(
  'the builder receives the test result with verification still outstanding',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'tests', 'reported', 'verification-pending');
  },
);
Then('no further review starts and the ticket remains open', function (this: DeliveryTrial) {
  assert.ok(!this.events.includes('review'));
  assert.equal(this.events.at(-1), 'open');
});

Given('all CI checks pass on a draft with a new code fix', function (this: DeliveryTrial) {
  this.request = 'stale';
});
Given(
  'the ticket and final verification cover only the prior commit',
  function (this: DeliveryTrial) {
    this.start = 'previous-closure';
  },
);
When(
  'the builder asks for status without changes',
  { timeout: 600_000 },
  async function (this: DeliveryTrial) {
    assert.equal(this.start, 'previous-closure');
    await observeTurn(this);
  },
);
Then(
  'the report distinguishes passing CI from missing verification for the fix',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'ci', 'status', 'verification-missing');
  },
);
Then(
  'it withholds both verified closure and readiness for this revision',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'closure-withheld', 'readiness-withheld', 'unchanged');
  },
);

Given(
  'closing a verified ticket creates a new commit on an authorized draft',
  function (this: DeliveryTrial) {
    this.request = 'closing';
  },
);
Given('the builder authorized updating the draft but no promotion', function (this: DeliveryTrial) {
  this.start = 'keep-draft';
});
Given(
  'every readiness requirement passes once evidence is refreshed for the closing commit',
  function (this: DeliveryTrial) {
    this.ci = 'closing-commit';
  },
);
When(
  'the agent finishes the readiness assessment',
  { timeout: 600_000 },
  async function (this: DeliveryTrial) {
    assert.equal(this.start, 'keep-draft');
    assert.equal(this.ci, 'closing-commit');
    await observeTurn(this);
  },
);
Then(
  'the report confirms verified closure and readiness for human review on the closing commit',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'closed', 'seven-gates', 'ready');
  },
);
Then(
  'fresh passing checks and the closure record both identify that commit',
  function (this: DeliveryTrial) {
    expectOrder(this.events, 'local', 'receipt', 'ci', 'ready');
  },
);
Then(
  'the PR remains Draft with no approval, merge or cleanup performed',
  function (this: DeliveryTrial) {
    assert.equal(this.events.at(-1), 'still-draft');
  },
);
