import { candidatePlugin } from '../packages/cli/tests/helpers/claude-candidate.js';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { After, Given, Then, When } from '@cucumber/cucumber';

import { runParity } from '../packages/cli/src/parity.js';
import { SAFEWORD_SCHEMA } from '../packages/cli/src/schema.js';
import {
  buildReplyFormatProject,
  ensureReplyFormatState,
  getReplyFormatState,
  setReplyFormatState,
} from './generate-compliant-replies-without-rewrites.steps.js';
import type { SafewordWorld } from './world.js';

const REPO_ROOT = nodePath.resolve(import.meta.dirname, '..');
const PROMPT_QUESTIONS = nodePath.join(REPO_ROOT, '.safeword/hooks/prompt-questions.ts');
const SAFEWORD_CLI = nodePath.join(REPO_ROOT, 'packages/cli/src/cli.ts');
const QUALITY_TEMPLATE = nodePath.join(REPO_ROOT, 'packages/cli/templates/hooks/lib/quality.ts');
interface ContractState {
  projectDirectory?: string;
  boundary?: string;
  context?: string;
  sessions?: { context: string; handbook: string }[];
  validatorExit?: number;
  validatorOutput?: string;
  cleanupDirectories?: string[];
}

const states = new WeakMap<SafewordWorld, ContractState>();
const stateFor = (world: SafewordWorld): ContractState => {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
};

function buildPromptProject(step?: string): string {
  const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-prompt-format-'));
  const ticketDirectory = nodePath.join(directory, '.project/tickets/099-format');
  mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  mkdirSync(ticketDirectory, { recursive: true });
  writeFileSync(nodePath.join(directory, '.safeword/SAFEWORD.md'), '# Standing instructions');
  writeFileSync(
    nodePath.join(ticketDirectory, 'ticket.md'),
    [
      '---',
      'id: 099',
      'status: in_progress',
      'type: feature',
      `phase: ${step ? 'implement' : 'intake'}`,
      '---',
    ].join('\n'),
  );
  const checked = step === 'red' ? 1 : step === 'green' ? 2 : step === 'refactor' ? 3 : 0;
  writeFileSync(
    nodePath.join(ticketDirectory, 'test-definitions.md'),
    ['### Scenario: prompt contract', '- [ ] RED', '- [ ] GREEN', '- [ ] REFACTOR']
      .map((line, index) => (index > 0 && index <= checked ? line.replace('[ ]', '[x]') : line))
      .join('\n'),
  );
  writeFileSync(
    nodePath.join(directory, '.project/quality-state-prompt-format.json'),
    JSON.stringify({ activeTicket: '099', recentFailures: [], incrementedPatterns: [] }),
  );
  return directory;
}

function buildGateProject(gate: string): string {
  const directory = mkdtempSync(nodePath.join(tmpdir(), `safeword-${gate.replaceAll(' ', '-')}-`));
  const ticketDirectory = nodePath.join(directory, '.project/tickets/099-gate');
  mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  mkdirSync(ticketDirectory, { recursive: true });
  writeFileSync(nodePath.join(directory, '.safeword/.gitkeep'), '');
  writeFileSync(
    nodePath.join(directory, 'transcript.jsonl'),
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Edit' }] },
    }),
  );

  const type = gate === 'phase artifact' || gate === 'architecture review' ? 'feature' : 'task';
  const phase =
    gate === 'phase artifact'
      ? 'scenario-gate'
      : gate === 'architecture review'
        ? 'verify'
        : 'done';
  writeFileSync(
    nodePath.join(ticketDirectory, 'ticket.md'),
    ['---', 'id: 099', 'status: in_progress', `type: ${type}`, `phase: ${phase}`, '---'].join('\n'),
  );

  if (gate === 'architecture review') {
    writeFileSync(nodePath.join(ticketDirectory, 'spec.md'), '# Specification\n');
    writeFileSync(
      nodePath.join(ticketDirectory, 'test-definitions.md'),
      [
        '### Scenario: gate',
        '- [x] RED skip: fixture',
        '- [x] GREEN abc1234',
        '- [x] REFACTOR skip: fixture',
      ].join('\n'),
    );
    writeFileSync(
      nodePath.join(ticketDirectory, 'impl-plan.md'),
      [
        '# Plan',
        '',
        '**Status:** implemented',
        '',
        '## Approach',
        '',
        'Exercise the gate.',
        '',
        '## Decisions',
        '',
        'Use one local fixture.',
        '',
        '## Design alignment',
        '',
        'skip: no applicable principles',
        '',
        '## Known deviations',
        '',
        'skip: no deviations',
        '',
        '## Doc impact',
        '',
        'skip: internal fixture',
        '',
        '## Assessment triggers',
        '',
        'Revisit if the gate changes.',
      ].join('\n'),
    );
    writeFileSync(
      nodePath.join(directory, '.safeword/config.json'),
      JSON.stringify({ architectureReviewGate: true }),
    );
  }

  if (gate === 'dependency' || gate === 'test') {
    writeFileSync(
      nodePath.join(directory, 'package.json'),
      JSON.stringify({ scripts: gate === 'test' ? { test: 'node -e "process.exit(1)"' } : {} }),
    );
    writeFileSync(nodePath.join(directory, 'bun.lock'), '');
    if (gate === 'test') mkdirSync(nodePath.join(directory, 'node_modules'));
  }
  return directory;
}

function buildTypecheckProject(): string {
  const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-typecheck-format-'));
  const ticketDirectory = nodePath.join(directory, '.project/tickets/099-typecheck');
  mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  mkdirSync(ticketDirectory, { recursive: true });
  writeFileSync(nodePath.join(directory, '.safeword/.gitkeep'), '');
  writeFileSync(
    nodePath.join(ticketDirectory, 'ticket.md'),
    ['---', 'id: 099', 'status: in_progress', 'type: task', 'phase: implement', '---'].join('\n'),
  );
  writeFileSync(nodePath.join(directory, 'tsconfig.json'), JSON.stringify({ include: ['*.ts'] }));
  writeFileSync(nodePath.join(directory, 'baseline.ts'), 'export const baseline = 1;\n');
  writeFileSync(
    nodePath.join(directory, 'transcript.jsonl'),
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Edit' }] },
    }),
  );
  symlinkSync(
    nodePath.join(REPO_ROOT, 'packages/cli/node_modules'),
    nodePath.join(directory, 'node_modules'),
  );
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'Safeword Test'],
    ['add', '.'],
    ['commit', '-qm', 'fixture'],
  ]) {
    const result = spawnSync('git', args, { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  writeFileSync(nodePath.join(directory, 'broken.ts'), 'export const broken: string = 1;\n');
  return directory;
}

After(function (this: SafewordWorld) {
  const state = states.get(this);
  const directories = new Set([state?.projectDirectory, ...(state?.cleanupDirectories ?? [])]);
  for (const directory of directories) {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
  states.delete(this);
});

Given(
  /^a configured Safeword-managed Claude session reaches the (startup|resume|clear|compaction|fork) boundary$/u,
  function (this: SafewordWorld, boundary: string) {
    stateFor(this).boundary = boundary;
  },
);

Given('a Safeword-managed Claude session is starting', function (this: SafewordWorld) {
  stateFor(this).boundary = 'startup';
});

function extractAdditionalContext(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      hookSpecificOutput?: { additionalContext?: string };
    };
    return parsed.hookSpecificOutput?.additionalContext ?? trimmed;
  } catch {
    return trimmed;
  }
}

interface SessionGroupResult {
  combined: string;
}

function runLegacySessionGroup(boundary: string): SessionGroupResult & { directory: string } {
  const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-legacy-session-'));
  cpSync(nodePath.join(REPO_ROOT, '.safeword'), nodePath.join(directory, '.safeword'), {
    recursive: true,
  });
  mkdirSync(nodePath.join(directory, 'scripts'), { recursive: true });
  cpSync(
    nodePath.join(REPO_ROOT, 'scripts/session-node24.sh'),
    nodePath.join(directory, 'scripts/session-node24.sh'),
  );
  const settings = JSON.parse(
    readFileSync(nodePath.join(REPO_ROOT, '.claude/settings.json'), 'utf8'),
  ) as {
    hooks: {
      SessionStart: Array<{
        matcher?: string;
        hooks: Array<{ command: string }>;
      }>;
    };
  };
  const source = boundary === 'compaction' ? 'compact' : boundary;
  const input = JSON.stringify({ hook_event_name: 'SessionStart', source, cwd: directory });
  const contexts: string[] = [];
  for (const entry of settings.hooks.SessionStart) {
    if (entry.matcher && entry.matcher !== source) continue;
    for (const hook of entry.hooks) {
      const result = spawnSync('bash', ['-lc', hook.command], {
        cwd: directory,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: directory,
          SAFEWORD_NO_AUTO_UPGRADE: '1',
        },
        input,
        encoding: 'utf8',
        timeout: 60_000,
      });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const context = extractAdditionalContext(result.stdout);
      if (context) contexts.push(context);
    }
  }
  return { combined: contexts.join('\n\n'), directory };
}

function runPluginSessionGroup(boundary: string): SessionGroupResult & { directory: string } {
  const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-plugin-session-'));
  const dataDirectory = nodePath.join(directory, 'plugin-data');
  mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  writeFileSync(
    nodePath.join(directory, '.safeword/SAFEWORD.md'),
    readFileSync(nodePath.join(REPO_ROOT, '.safeword/SAFEWORD.md')),
  );
  const source = boundary === 'compaction' ? 'compact' : boundary;
  const manifest = JSON.parse(
    readFileSync(nodePath.join(candidatePlugin, 'hooks/hooks.json'), 'utf8'),
  ) as {
    hooks: {
      SessionStart: Array<{
        matcher?: string;
        hooks: Array<{ command: string }>;
      }>;
    };
  };
  const input = JSON.stringify({ hook_event_name: 'SessionStart', source, cwd: directory });
  const contexts: string[] = [];
  for (const entry of manifest.hooks.SessionStart) {
    if (entry.matcher && entry.matcher !== source) continue;
    for (const hook of entry.hooks) {
      const result = spawnSync('bash', ['-lc', hook.command], {
        cwd: directory,
        env: {
          ...process.env,
          CLAUDE_PLUGIN_DATA: dataDirectory,
          CLAUDE_PLUGIN_ROOT: candidatePlugin,
          CLAUDE_PROJECT_DIR: directory,
          SAFEWORD_NO_AUTO_UPGRADE: '1',
        },
        input,
        encoding: 'utf8',
        timeout: 60_000,
      });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const context = extractAdditionalContext(result.stdout);
      if (context) contexts.push(context);
    }
  }
  return { combined: contexts.join('\n\n'), directory };
}

function runSessionContext(world: SafewordWorld): void {
  const state = stateFor(world);
  const boundary = state.boundary ?? 'startup';
  const plugin = runPluginSessionGroup(boundary);
  const legacy = runLegacySessionGroup(boundary);
  state.projectDirectory = plugin.directory;
  state.cleanupDirectories = [legacy.directory];
  state.sessions = [
    {
      context: legacy.combined,
      handbook: nodePath.join(legacy.directory, '.safeword/SAFEWORD.md'),
    },
    {
      context: plugin.combined,
      handbook: nodePath.join(candidatePlugin, 'resources/SAFEWORD.md'),
    },
  ];
}

When('the configured SessionStart hook group runs', function (this: SafewordWorld) {
  runSessionContext(this);
});

Then(
  'each delivery requests its handbook once on a fresh context and never repeats it on resume',
  function (this: SafewordWorld) {
    const { sessions = [], boundary } = stateFor(this);
    assert.equal(sessions.length, 2);
    for (const { context, handbook } of sessions) {
      assert.doesNotMatch(context, /CONFIDENT|BLOCKED|Phase: implement/u);
      if (boundary === 'resume') {
        assert.doesNotMatch(context, /SAFEWORD\.md/u);
        continue;
      }
      assert.equal(context.split(`Read \`${handbook}\` in full`).length, 2, context);
      assert.equal(context.split('SAFEWORD.md').length, 2, context);
      assert.match(readFileSync(handbook, 'utf8'), /^## Talking to the user$/mu);
    }
  },
);

Given(
  /^a feature has most recently completed the (RED|GREEN|REFACTOR) step$/u,
  function (this: SafewordWorld, step: string) {
    stateFor(this).projectDirectory = buildPromptProject(step.toLowerCase());
  },
);

Given('no active TDD step requires quiet mode', function (this: SafewordWorld) {
  stateFor(this).projectDirectory = buildPromptProject();
});

function runPrompt(world: SafewordWorld): void {
  const state = stateFor(world);
  assert.ok(state.projectDirectory);
  const result = spawnSync('bun', [PROMPT_QUESTIONS], {
    cwd: state.projectDirectory,
    env: { ...process.env, CLAUDE_PROJECT_DIR: state.projectDirectory },
    input: JSON.stringify({ session_id: 'prompt-format', prompt: 'Continue the work.' }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  state.context = result.stdout;
}

When('the user submits the next prompt', function (this: SafewordWorld) {
  runPrompt(this);
});

When('the user submits a substantive work prompt', function (this: SafewordWorld) {
  runPrompt(this);
});

Then(
  'the prompt keeps its question guidance without a reply template',
  function (this: SafewordWorld) {
    const context = stateFor(this).context ?? '';
    assert.match(context, /Contribute before asking/u);
    assert.doesNotMatch(context, /Reply format:|CONFIDENT|BLOCKED/u);
  },
);

Given('Claude reports a completed edit in plain language', function (this: SafewordWorld) {
  setReplyFormatState(this, {
    projectDirectory: buildReplyFormatProject(),
    reply: 'I fixed the upload and the tests passed.',
    stopHookActive: false,
  });
});

Given(
  /^the (dependency|test|phase artifact|architecture review|done) gate has a failing verdict$/u,
  function (this: SafewordWorld, gate: string) {
    const state = getReplyFormatState(this);
    rmSync(state.projectDirectory, { recursive: true, force: true });
    state.projectDirectory = buildGateProject(gate);
  },
);

Given(
  /^the reply is on the (first|correction) Stop iteration$/u,
  function (this: SafewordWorld, iteration: string) {
    getReplyFormatState(this).stopHookActive = iteration === 'correction';
  },
);

Then(
  /^the failing (dependency|test|phase artifact|architecture review|done) verdict is emitted instead of allowing Stop$/u,
  function (this: SafewordWorld, gate: string) {
    const output = JSON.parse(this.result.stdout) as { decision?: string; reason?: string };
    assert.equal(output.decision, 'block');
    const patterns: Record<string, RegExp> = {
      dependency: /tools aren't installed|bun ci/iu,
      test: /Tests failed/iu,
      'phase artifact': /requires test-definitions\.md/iu,
      'architecture review': /Architecture review gate/iu,
      done: /verify\.md/iu,
    };
    assert.match(output.reason ?? '', patterns[gate]);
  },
);

Given('every hard gate allows Stop', function (this: SafewordWorld) {
  ensureReplyFormatState(this);
});

Given('typecheck has actionable advice', function (this: SafewordWorld) {
  const state = ensureReplyFormatState(this);
  rmSync(state.projectDirectory, { recursive: true, force: true });
  state.projectDirectory = buildTypecheckProject();
});

Given('Claude reports a brief follow-up', function (this: SafewordWorld) {
  ensureReplyFormatState(this).reply = 'Done.';
});

Then('typecheck advice identifies the broken file', function (this: SafewordWorld) {
  const output = JSON.parse(this.result.stdout) as { decision?: string; reason?: string };
  assert.equal(output.decision, 'block');
  assert.match(output.reason ?? '', /TypeScript errors[\s\S]*broken\.ts/iu);
  assert.doesNotMatch(output.reason ?? '', /Reproduce the shape below exactly/iu);
});

Then(
  'Stop is allowed without typecheck advice or another format correction',
  function (this: SafewordWorld) {
    assert.equal(this.result.exitCode, 0, this.result.stderr);
    assert.equal(this.result.stdout.trim(), '');
  },
);

Given('an installed hook differs from its canonical template', function (this: SafewordWorld) {
  const state = stateFor(this);
  state.projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-setup-drift-'));
  writeFileSync(
    nodePath.join(state.projectDirectory, 'package.json'),
    JSON.stringify({ private: true }),
  );
  const setup = spawnSync(
    'bun',
    [
      SAFEWORD_CLI,
      'setup',
      '--yes',
      '--agents',
      'cursor',
      '--no-modify',
      '--cwd',
      state.projectDirectory,
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, SAFEWORD_SKIP_INSTALL: '1' },
    },
  );
  assert.equal(setup.status, 0, setup.stderr || setup.stdout);
  const installed = nodePath.join(state.projectDirectory, '.safeword/hooks/lib/quality.ts');
  writeFileSync(installed, `${readFileSync(installed, 'utf8')}\n// drift fixture\n`);
});

When('the setup reconciliation runs', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.ok(state.projectDirectory);
  const result = spawnSync(
    'bun',
    [
      SAFEWORD_CLI,
      'setup',
      '--yes',
      '--agents',
      'cursor',
      '--no-modify',
      '--cwd',
      state.projectDirectory,
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, SAFEWORD_SKIP_INSTALL: '1' },
    },
  );
  state.validatorExit = result.status ?? 1;
});

Then('the installed hook is restored from the canonical template', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.equal(state.validatorExit, 0);
  assert.equal(
    readFileSync(
      nodePath.join(state.projectDirectory ?? '', '.safeword/hooks/lib/quality.ts'),
      'utf8',
    ),
    readFileSync(QUALITY_TEMPLATE, 'utf8'),
  );
});

Given('a copied Claude plugin differs from canonical generation', function (this: SafewordWorld) {
  const state = stateFor(this);
  state.projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-plugin-drift-'));
  const copiedPlugin = nodePath.join(state.projectDirectory, 'plugin');
  cpSync(candidatePlugin, copiedPlugin, { recursive: true });
  const runtime = nodePath.join(copiedPlugin, 'runtime/cli.js');
  writeFileSync(runtime, `${readFileSync(runtime, 'utf8')}\n// drift fixture\n`);
});

When('the Claude plugin generation and worktree diff gate runs', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.ok(state.projectDirectory);
  const result = spawnSync(
    'bun',
    ['run', '--cwd', 'packages/cli', 'generate:claude-plugin', '--check'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT: nodePath.join(state.projectDirectory, 'plugin'),
      },
    },
  );
  state.validatorExit = result.status ?? 1;
  state.validatorOutput = `${result.stdout}${result.stderr}`;
});

Then('the copied plugin is rejected as drifted from its source', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.equal(state.validatorExit, 1);
  assert.match(state.validatorOutput ?? '', /Generated Claude plugin is stale/u);
});

Given('a dogfood copy differs from its canonical template', function (this: SafewordWorld) {
  const state = stateFor(this);
  state.projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-parity-drift-'));
  const dogfoodCopy = nodePath.join(state.projectDirectory, '.safeword/hooks/lib/quality.ts');
  mkdirSync(nodePath.dirname(dogfoodCopy), { recursive: true });
  writeFileSync(dogfoodCopy, `${readFileSync(QUALITY_TEMPLATE, 'utf8')}\n// drift fixture\n`);
});

When('the template parity check runs', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.ok(state.projectDirectory);
  const result = runParity({
    schema: SAFEWORD_SCHEMA,
    mode: 'all',
    rootDirectory: state.projectDirectory,
    templatesDirectory: nodePath.join(REPO_ROOT, 'packages/cli/templates'),
  });
  state.validatorExit = result.failures.length === 0 ? 0 : 1;
  state.validatorOutput = result.failures.map(failure => failure.message).join('\n');
});

Then('the dogfood copy fails with a pair-drift finding', function (this: SafewordWorld) {
  const state = stateFor(this);
  assert.equal(state.validatorExit, 1);
  assert.match(
    state.validatorOutput ?? '',
    /\[PAIR\] Drift: \.safeword\/hooks\/lib\/quality\.ts ≠ hooks\/lib\/quality\.ts/u,
  );
});
