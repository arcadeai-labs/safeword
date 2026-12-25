import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { After, Given, Then, When } from '@cucumber/cucumber';

import * as quality from '../packages/cli/templates/hooks/lib/quality.js';
import { cursorEditedMarkerPath } from '../packages/cli/templates/hooks/lib/cursor-state.js';
import { evaluateDecisionBriefCompliance } from '../packages/cli/templates/hooks/lib/quality.js';
import { testAsset } from '../packages/cli/tests/helpers/claude-candidate.js';
import type { SafewordWorld } from './world.js';

const REPO_ROOT = nodePath.resolve(import.meta.dirname, '..');
const SAFEWORD_CLI = nodePath.join(REPO_ROOT, 'packages/cli/src/cli.ts');

interface HandoffState {
  reply?: string;
  substantiveEvidence?: 'current-turn-tool' | 'none';
  contract?: unknown;
  contractValidation?: { valid: boolean; requirements?: string[] };
  evaluation?: ReturnType<typeof evaluateDecisionBriefCompliance>;
  nativeHost?: string;
  nativeProject?: string;
  nativePayload?: Record<string, unknown>;
  nativeOutput?: string;
  nativeOutputs?: string[];
  parityStatus?: number | null;
  parityStderr?: string;
  deliveredCopies?: readonly string[];
}

const states = new WeakMap<SafewordWorld, HandoffState>();
const stateFor = (world: SafewordWorld): HandoffState => {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
};

After(function (this: SafewordWorld) {
  const state = stateFor(this);
  if (state.nativeProject) rmSync(state.nativeProject, { recursive: true, force: true });
  states.delete(this);
});

Given(
  'a substantive work update ending in a natural-prose Next paragraph',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    state.substantiveEvidence = 'current-turn-tool';
    state.reply = [
      'Updated the auth middleware and verified 14/14 session tests pass.',
      '**Next:** Open the pull request against `main` and request review.',
    ].join('\n\n');
  },
);

Given(
  'a blocked work update ending in a natural-prose Need paragraph',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    state.substantiveEvidence = 'current-turn-tool';
    state.reply = [
      'Checked both storage backends against the current deployment.',
      '**Need:** Should we store sessions in Redis or Postgres? I recommend Postgres—we already run it, so there is zero new infra, though logins add ~3ms. Reply `"use Postgres"` to proceed.',
    ].join('\n\n');
  },
);

Given(
  'an answer with no structured verdict and no observable current-turn work',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    state.substantiveEvidence = 'none';
    state.reply = 'Happy to help.';
  },
);

Given(
  'a brief reply that reports completed work and ends with no Next or Need paragraph',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    state.substantiveEvidence = 'current-turn-tool';
    state.reply = 'Updated the configuration and ran the focused test suite.';
  },
);

Given('a work result ending in a placeholder Next paragraph', function (this: SafewordWorld) {
  const state = stateFor(this);
  state.substantiveEvidence = 'current-turn-tool';
  state.reply = 'Updated the configuration.\n\n**Next:** TBD.';
});

When(
  'the shared deterministic terminal-handoff evaluator checks the reply',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    assert.ok(state.reply !== undefined, 'reply fixture was not initialized');
    state.evaluation = evaluateDecisionBriefCompliance(state.reply, undefined, {
      substantiveEvidence: state.substantiveEvidence ?? 'none',
    });
  },
);

Then('the handoff is accepted', function (this: SafewordWorld) {
  const evaluation = stateFor(this).evaluation;
  assert.ok(evaluation?.compliant, `expected compliant handoff, got ${JSON.stringify(evaluation)}`);
});

Then(
  'the answer passes unchanged as outside the terminal-handoff contract',
  function (this: SafewordWorld) {
    const evaluation = stateFor(this).evaluation;
    assert.equal(evaluation?.compliant, true);
    assert.equal(evaluation?.form, 'outside');
  },
);

Then('the handoff is rejected as missing', function (this: SafewordWorld) {
  const evaluation = stateFor(this).evaluation;
  assert.equal(evaluation?.compliant, false);
  assert.deepEqual(evaluation?.requirements, ['terminal paragraph']);
});

Then('the handoff is rejected as not concrete', function (this: SafewordWorld) {
  const evaluation = stateFor(this).evaluation;
  assert.equal(evaluation?.compliant, false);
  assert.deepEqual(evaluation?.requirements, ['concrete handoff']);
});

Given('the canonical terminal-handoff contract', function (this: SafewordWorld) {
  stateFor(this).contract = quality.TERMINAL_HANDOFF_CONTRACT;
});

Given('a terminal-handoff contract with no version', function (this: SafewordWorld) {
  stateFor(this).contract = { terminalLabels: ['Next', 'Need'] };
});

When(
  'the shared terminal-handoff contract validator checks the contract',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    state.contractValidation = quality.validateTerminalHandoffContract(state.contract);
  },
);

Then(
  'the contract is accepted at the canonical version with Next and Need terminal labels',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    assert.deepEqual(state.contractValidation, { valid: true });
    assert.deepEqual(quality.TERMINAL_HANDOFF_CONTRACT, {
      version: 'terminal-handoff/v1',
      terminalLabels: ['Next', 'Need'],
    });
  },
);

Then('the contract is rejected with the missing version named', function (this: SafewordWorld) {
  assert.deepEqual(stateFor(this).contractValidation, {
    valid: false,
    requirements: ['version'],
  });
});

function createHostFixture(
  host: string,
  reply: string,
  substantive: boolean,
): {
  project: string;
  payload: Record<string, unknown>;
} {
  const project = mkdtempSync(nodePath.join(tmpdir(), 'safeword-handoff-host-'));
  mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
  writeFileSync(nodePath.join(project, '.safeword/SAFEWORD.md'), '# Safeword\n');
  writeFileSync(nodePath.join(project, '.safeword/config.json'), '{}\n');
  execFileSync('git', ['init', '-q'], { cwd: project });

  const sessionId = 'handoff-session';
  if (host === 'Cursor') {
    const transcriptPath = nodePath.join(project, 'cursor-transcript.jsonl');
    writeFileSync(
      transcriptPath,
      `${JSON.stringify({
        role: 'assistant',
        message: { content: [{ type: 'text', text: reply }] },
      })}\n`,
    );
    const payload = {
      conversation_id: sessionId,
      loop_count: 0,
      status: 'completed',
      transcript_path: transcriptPath,
      workspace_roots: [project],
    };
    const markerPath = cursorEditedMarkerPath(payload);
    if (substantive) {
      writeFileSync(markerPath, '1');
    } else {
      rmSync(markerPath, { force: true });
    }
    return { project, payload };
  }

  if (host === 'OpenAI Codex') {
    const rolloutPath = nodePath.join(project, 'codex-rollout.jsonl');
    const records = substantive
      ? [
          JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Work' } }),
          JSON.stringify({
            type: 'response_item',
            payload: { type: 'function_call', name: 'shell_command', call_id: 'call_1' },
          }),
          JSON.stringify({
            type: 'response_item',
            payload: { type: 'function_call_output', call_id: 'call_1', output: 'ok' },
          }),
        ]
      : [JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Hi' } })];
    writeFileSync(rolloutPath, `${records.join('\n')}\n`);
    return {
      project,
      payload: {
        cwd: project,
        hook_event_name: 'Stop',
        last_assistant_message: reply,
        session_id: sessionId,
        stop_hook_active: false,
        transcript_path: rolloutPath,
      },
    };
  }

  const transcriptPath = nodePath.join(project, 'claude-transcript.jsonl');
  const records = substantive
    ? [
        JSON.stringify({
          type: 'user',
          message: { role: 'user', content: [{ type: 'text', text: 'Run check.' }] },
        }),
        JSON.stringify({
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'tool_use', name: 'Read', id: 'toolu_1' }],
          },
        }),
      ]
    : [
        JSON.stringify({
          type: 'user',
          message: { role: 'user', content: [{ type: 'text', text: 'Thanks!' }] },
        }),
      ];
  writeFileSync(transcriptPath, `${records.join('\n')}\n`);
  return {
    project,
    payload: {
      cwd: project,
      hook_event_name: 'Stop',
      last_assistant_message: reply,
      session_id: sessionId,
      stop_hook_active: false,
      transcript_path: transcriptPath,
    },
  };
}

function invokeHostStop(
  host: string,
  project: string,
  payload: Record<string, unknown>,
  attempt = 0,
): string {
  if (host === 'Cursor') {
    const cursorPayload = { ...payload, loop_count: attempt };
    const run = spawnSync('bun', [nodePath.join(REPO_ROOT, '.safeword/hooks/cursor/stop.ts')], {
      cwd: project,
      encoding: 'utf8',
      input: JSON.stringify(cursorPayload),
    });
    assert.equal(run.status, 0, run.stderr);
    return (run.stdout ?? '').trim();
  }

  const nextPayload = { ...payload, stop_hook_active: attempt > 0 };
  if (host === 'OpenAI Codex') {
    const codexPluginRoot = nodePath.join(REPO_ROOT, 'packages/cli/codex-plugin');
    const run = spawnSync(
      'bun',
      [
        '--no-env-file',
        '--cwd',
        codexPluginRoot,
        nodePath.join(codexPluginRoot, 'runtime/cli.js'),
        'hook',
        'codex',
        'stop',
        '--plugin-hook',
      ],
      {
        cwd: project,
        encoding: 'utf8',
        env: { ...process.env, PLUGIN_ROOT: codexPluginRoot, SAFEWORD_AGENT_RUNTIME: 'codex' },
        input: JSON.stringify(nextPayload),
      },
    );
    assert.equal(run.status, 0, run.stderr);
    return (run.stdout ?? '').trim();
  }

  const run = spawnSync('bun', [nodePath.join(REPO_ROOT, '.safeword/hooks/stop-quality.ts')], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
    input: JSON.stringify(nextPayload),
  });
  assert.equal(run.status, 0, run.stderr);
  return (run.stdout ?? '').trim();
}

Given(
  /^the installed Safeword configuration for (Claude Code|OpenAI Codex|Cursor) and an incomplete substantive reply in its native Stop payload$/u,
  function (this: SafewordWorld, host: string) {
    const state = stateFor(this);
    const { project, payload } = createHostFixture(
      host,
      'Completed the requested edits and ran the tests.',
      true,
    );
    state.nativeHost = host;
    state.nativeProject = project;
    state.nativePayload = payload;
  },
);

Given(
  /^the installed Safeword configuration for (Claude Code|OpenAI Codex|Cursor) and a compliant natural-prose (Next|Need) reply in its native Stop payload$/u,
  function (this: SafewordWorld, host: string, kind: 'Next' | 'Need') {
    const state = stateFor(this);
    const reply =
      kind === 'Next'
        ? 'Completed the requested edits.\n\n**Next:** Open the pull request against `main`.'
        : 'Checked both backends.\n\n**Need:** Choose Redis or Postgres. I recommend Postgres because it is already deployed; reply `"use Postgres"` to proceed.';
    const { project, payload } = createHostFixture(host, reply, true);
    state.nativeHost = host;
    state.nativeProject = project;
    state.nativePayload = payload;
  },
);

Given(
  /^the installed Safeword configuration for (Claude Code|OpenAI Codex|Cursor) and the short conversational reply "([^"]+)" in its native Stop payload$/u,
  function (this: SafewordWorld, host: string, reply: string) {
    const state = stateFor(this);
    const { project, payload } = createHostFixture(host, reply, false);
    state.nativeHost = host;
    state.nativeProject = project;
    state.nativePayload = payload;
  },
);

When(
  'the registered Stop hook command is invoked for the first time',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    assert.ok(state.nativeHost && state.nativeProject && state.nativePayload);
    state.nativeOutput = invokeHostStop(
      state.nativeHost,
      state.nativeProject,
      state.nativePayload,
      0,
    );
  },
);

When('the registered Stop hook command is invoked', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.ok(state.nativeHost && state.nativeProject && state.nativePayload);
  state.nativeOutput = invokeHostStop(
    state.nativeHost,
    state.nativeProject,
    state.nativePayload,
    0,
  );
});

When(
  'the registered Stop hook command is invoked twice in succession for the same session',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    assert.ok(state.nativeHost && state.nativeProject && state.nativePayload);
    state.nativeOutputs = [
      invokeHostStop(state.nativeHost, state.nativeProject, state.nativePayload, 0),
      invokeHostStop(state.nativeHost, state.nativeProject, state.nativePayload, 1),
    ];
  },
);

Then(
  /^the process emits one natural-prose correction carrying the shared contract version in the (decision block reason|followup message) shape$/u,
  function (this: SafewordWorld, shape: string) {
    const raw = stateFor(this).nativeOutput ?? '';
    assert.notEqual(raw, '', 'expected a Stop correction output');
    const parsed = JSON.parse(raw) as {
      decision?: string;
      reason?: string;
      followup_message?: string;
    };
    const message =
      shape === 'followup message' ? (parsed.followup_message ?? '') : (parsed.reason ?? '');
    if (shape !== 'followup message') assert.equal(parsed.decision, 'block');
    assert.ok(message.includes('terminal-handoff/v1 correction.'), message);
    assert.ok(message.includes('**Next:**'), message);
    assert.ok(message.includes('**Need:**'), message);
    assert.ok(!message.includes('Action: <imperative>'), message);
    assert.ok(!message.includes('Choice: <concrete choice>'), message);
  },
);

Then(
  'the process exits successfully with no terminal-handoff correction',
  function (this: SafewordWorld) {
    const raw = stateFor(this).nativeOutput ?? '';
    if (raw === '' || raw === '{}') return;
    assert.ok(!raw.includes('terminal-handoff/v1 correction.'), `unexpected correction: ${raw}`);
  },
);

Then(
  'exactly one terminal-handoff correction is emitted across both invocations',
  function (this: SafewordWorld) {
    const outputs = stateFor(this).nativeOutputs ?? [];
    const corrections = outputs.filter(output =>
      output.includes('terminal-handoff/v1 correction.'),
    );
    assert.equal(corrections.length, 1, `expected 1 correction, got: ${JSON.stringify(outputs)}`);
  },
);

Given(
  'the canonical template, generated Claude plugin, generated Codex plugin, and dogfood terminal-handoff contract copies',
  function (this: SafewordWorld) {
    stateFor(this).deliveredCopies = [
      nodePath.join(REPO_ROOT, 'packages/cli/templates/hooks/lib/quality.ts'),
      testAsset('plugin/runtime/hooks/lib/quality.ts'),
      nodePath.join(REPO_ROOT, 'packages/cli/codex-plugin/templates/hooks/lib/quality.ts'),
      nodePath.join(REPO_ROOT, '.safeword/hooks/lib/quality.ts'),
    ];
  },
);

When('the release gate runs {string}', function (this: SafewordWorld, command: string) {
  assert.equal(command, 'bun scripts/parity-check.ts --mode=all');
  const run = spawnSync('bun', ['scripts/parity-check.ts', '--mode=all'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const state = stateFor(this);
  state.parityStatus = run.status;
  state.parityStderr = run.stderr;
});

Then(
  'parity succeeds and every copy exposes the canonical version',
  function (this: SafewordWorld) {
    const state = stateFor(this);
    assert.equal(state.parityStatus, 0, state.parityStderr);
    for (const copy of state.deliveredCopies ?? []) {
      assert.ok(existsSync(copy), `missing delivered copy: ${copy}`);
      const content = readFileSync(copy, 'utf8');
      assert.ok(
        content.includes("TERMINAL_HANDOFF_CONTRACT_VERSION = 'terminal-handoff/v1'"),
        `missing version marker in ${copy}`,
      );
    }
  },
);
