// Offline conformance experiment for NXRMKV.R1. Run via scripts/dev bun from the repo root.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createResult } from '../../../../packages/cli/src/cli-protocol/result.ts';
import {
  completeReviewJob,
  reviewJobStatus,
  startReviewJob,
} from '../../../../packages/cli/src/review/job.ts';
import { nativeScenarioEvent } from '../../../../packages/cli/src/review/scenario-handoff.ts';
import { updateSessionState } from '../../../../packages/cli/templates/hooks/lib/quality-state.ts';
import { formatReviewStamp } from '../../../../packages/cli/templates/hooks/lib/review-ledger.ts';
import { resolveRunIdentity } from '../../../../packages/cli/templates/hooks/lib/run-identity.ts';

type Host = 'claude' | 'codex';
const folder = '.project/tickets/AAA111-first';
const ticket = folder + '/ticket.md';
const ledger = folder + '/test-definitions.md';
const feature = 'features/first.feature';
const source = 'Feature: First\n  Scenario: Report\n    Then the result is shown\n';
const original =
  '---\nid: AAA111\nstatus: in_progress\ntype: feature\nphase: scenario-gate\n---\n\n## Work Log\n';
export const contexts = ['unchanged', 'feature edited', 'phase changed', 'other ticket'] as const;
type Context = (typeof contexts)[number];

// Use the same local worker substitute and real receipt writer as scenario-handoff.test.ts.
async function reviewed(root: string, host: Host) {
  process.env.NODE_ENV = 'test';
  process.env.XDG_STATE_HOME = join(root, '../state');
  process.env.SAFEWORD_REVIEW_KEY_ROOT = join(root, '../state');
  process.env.SAFEWORD_CLI_ENTRYPOINT = join(root, 'worker.mjs');
  process.env.SAFEWORD_REVIEW_FOREGROUND_MS = '0';
  writeFileSync(join(root, 'worker.mjs'), 'setTimeout(() => {}, 1500);');
  mkdirSync(join(root, folder), { recursive: true });
  mkdirSync(join(root, '.project/tickets/BBB222-second'));
  mkdirSync(join(root, 'features'));
  writeFileSync(join(root, ticket), original);
  writeFileSync(
    join(root, '.project/tickets/BBB222-second/ticket.md'),
    original.replace('AAA111', 'BBB222'),
  );
  writeFileSync(join(root, feature), source);
  writeFileSync(join(root, ledger), 'Feature source: `features/first.feature`\n');
  const spec = folder + '/spec.md';
  writeFileSync(join(root, spec), '# Scope\nReport the result.\n');
  const pending = await startReviewJob({
    cwd: root,
    kind: 'scenario-gate',
    targets: [feature, ledger],
    context: [spec, ticket],
  });
  const id = (pending.data as { review_id: string }).review_id;
  const reviewer = host === 'claude' ? 'codex' : 'claude';
  completeReviewJob(
    root,
    id,
    createResult({
      state: 'healthy',
      data: {
        command: 'review run',
        status: 'approved',
        author_agent: host,
        actual_reviewer: reviewer,
        reviewer_model: 'fixture-model',
        independence: 'cross-agent',
        reviewer_output: {
          schema_version: 1,
          dispatch_id: 'fixture',
          reviewer_agent: reviewer,
          verdict: 'approve',
          summary: 'Reviewed.',
          findings: [],
          evidence_records: { schema_version: 1, records: [] },
        },
      },
    }),
  );
  assert.equal((reviewJobStatus(root, id).data as { status: string }).status, 'approved');
  const stamp = formatReviewStamp(
    'AAA111-first:phase@scenario-gate',
    undefined,
    'fixture-model',
    host,
    reviewer,
    'cross-agent',
    id,
  );
  appendFileSync(join(root, '.project/skill-invocations.log'), 'now session ' + stamp + '\n');
  return id;
}

function planningEdit(root: string, host: Host, session: string) {
  const repo = join(import.meta.dirname, '../../../..');
  const cli = host === 'claude' ? 'plugin' : 'packages/cli/codex-plugin';
  const hook = join(repo, 'packages/cli/templates/hooks/pre-tool-quality.ts');
  const result = spawnSync(process.execPath, [hook], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: root,
      CLAUDE_SESSION_ID: session,
      SAFEWORD_AGENT_RUNTIME: host,
      SAFEWORD_PLUGIN_CLI: join(repo, cli, 'runtime/cli.js'),
    },
    input: JSON.stringify({
      session_id: session,
      tool_name: 'Edit',
      tool_input: {
        file_path: join(root, ticket),
        old_string: 'phase: scenario-gate',
        new_string: 'phase: plan-implementation',
      },
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout.trim() || '{}').hookSpecificOutput;
  if (output?.permissionDecision !== 'deny') return 'allowed';
  assert.match(output.permissionDecisionReason, /acceptance/i);
  return 'blocked';
}

function trace(
  root: string,
  host: Host,
  id: string,
  index: number,
  turn?: [Context, Context],
  control = 'direct',
) {
  // New chat per trace. Restore the same reviewed bytes and discard only the fixture's handoff.
  rmSync(join(root, '.safeword/state/scenario-handoff'), { recursive: true, force: true });
  const session = 'chat-' + index;
  const owner = resolveRunIdentity({ session_id: session }, { runtime: host });
  function setContext(context: Context) {
    writeFileSync(
      join(root, ticket),
      context === 'phase changed' ? original.replace('scenario-gate', 'define-behavior') : original,
    );
    writeFileSync(
      join(root, feature),
      context === 'feature edited' ? source + '# edited\n' : source,
    );
    updateSessionState(root, owner, state => {
      state.activeTicket = context === 'other ticket' ? 'BBB222' : 'AAA111';
    });
  }
  const event = (fields: Parameters<typeof nativeScenarioEvent>[1]) =>
    nativeScenarioEvent(root, { session_id: session, ...fields }, host);
  const stop = (text: string) => event({ hook_event_name: 'Stop', last_assistant_message: text });
  const reply = (prompt: string) => event({ hook_event_name: 'UserPromptSubmit', prompt });
  const check = () =>
    event({ hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket }).status;
  const count = () => readFileSync(join(root, ticket), 'utf8').split('Human decision:').length - 1;
  setContext('unchanged');
  const command = 'safeword review status ' + id;
  const prepared = event({
    hook_event_name: 'PostToolUse',
    tool_input: host === 'codex' ? { cmd: command } : { command },
  });
  const brief = prepared.context?.split('End with this exact block:\n\n')[1];
  assert.ok(brief);
  assert.equal(stop(brief).status, 'presented');
  assert.equal(check(), 'unbound');
  if (turn) {
    setContext(turn[0]);
    reply('Wait. What did the reviewer say?');
    setContext(turn[1]);
    stop('Open the review report?');
    setContext('unchanged');
  }
  if (control === 'stale') setContext('feature edited');
  if (control === 'other chat')
    event({ session_id: 'other', hook_event_name: 'UserPromptSubmit', prompt: 'yes' });
  else reply('yes');
  if (control === 'duplicate') reply('yes');

  // Consent belongs to the last question in this chat. Routing changes never renew it.
  const expected = !turn && (control === 'direct' || control === 'duplicate');
  const status = check();
  assert.ok(status === 'accepted' || status === 'unbound');
  const entries = count();
  const planning = control === 'stale' ? undefined : planningEdit(root, host, session);
  if (planning) assert.equal(planning === 'allowed', status === 'accepted');
  return {
    host,
    turn: turn ?? control,
    expected,
    status,
    entries,
    planning,
    matches: entries === Number(expected) && (status === 'accepted') === expected,
  };
}

type Observe = (turn?: [Context, Context], control?: string) => ReturnType<typeof trace>;

export async function withApprovalFixture(
  host: Host,
  run: (observe: Observe) => void | Promise<void>,
) {
  const sandbox = mkdtempSync(join(tmpdir(), 'safeword-approval-turn-'));
  const root = join(sandbox, 'project');
  mkdirSync(root);
  try {
    const id = await reviewed(root, host);
    let index = 0;
    await run((turn, control) => trace(root, host, id, index++, turn, control));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  for (const host of ['claude', 'codex'] as const) {
    await withApprovalFixture(host, observe => {
      const rows = ['direct', 'duplicate', 'stale', 'other chat'].map(control =>
        observe(undefined, control),
      );
      for (const prompt of contexts)
        for (const stop of contexts) rows.push(observe([prompt, stop]));
      console.log(
        JSON.stringify(
          { host, checked: rows.length, mismatches: rows.filter(r => !r.matches) },
          null,
          2,
        ),
      );
    });
  }
}
