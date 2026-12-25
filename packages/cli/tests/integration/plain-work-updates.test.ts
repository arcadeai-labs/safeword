import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { expect, it, onTestFinished } from 'vitest';

import { SAFEWORD_SCHEMA } from '../../src/schema.js';
import { detectProjectType } from '../../src/utils/project-detector.js';

const hooks = nodePath.resolve(import.meta.dirname, '../../templates/hooks');
const reply = 'The tests passed.\n\nNext: check the staging deployment.';

function run(script: string) {
  const cwd = mkdtempSync(nodePath.join(tmpdir(), 'plain-reply-'));
  onTestFinished(() => {
    rmSync(cwd, { recursive: true, force: true });
  });
  mkdirSync(nodePath.join(cwd, '.safeword'));
  mkdirSync(nodePath.join(cwd, '.git'));
  const transcript = nodePath.join(cwd, 'session.jsonl');
  const events = [
    { type: 'user', message: { role: 'user', content: 'Run the tests' } },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash' }] },
    },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } },
  ];
  writeFileSync(transcript, events.map(event => JSON.stringify(event)).join('\n'));
  const result = spawnSync('bun', [nodePath.join(hooks, script)], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input: JSON.stringify({
      cwd,
      session_id: 'demo',
      conversation_id: 'demo',
      workspace_roots: [cwd],
      status: 'completed',
      transcript_path: transcript,
      last_assistant_message: reply,
    }),
  });
  expect(result.status, result.stderr).toBe(0);
  return { cwd, output: result.stdout.trim() };
}

it.each([
  ['stop-quality.ts', ''],
  ['codex/stop.ts', '{}'],
  ['cursor/stop.ts', '{}'],
])(
  '%s accepts a plain update after tool use without requesting a formatting turn',
  (script, silent) => {
    expect(run(script).output).toBe(silent);
  },
);

it('saves a plain next step for resume without requiring a verdict or Markdown', () => {
  const { cwd } = run('stop-reentry.ts');
  expect(readFileSync(nodePath.join(cwd, '.project/re-entry.md'), 'utf8')).toContain(
    'Next: check the staging deployment.',
  );
});

it.each(['merge', 'unmerge'] as const)('%s removes only the old Safeword session hook', action => {
  const command =
    'bun "$CLAUDE_PROJECT_DIR"/.safeword/hooks/session-reply-format.ts --agent=claude';
  const old = { hooks: [{ type: 'command', command }] };
  const custom = { hooks: [{ type: 'command', command: `${command} --custom` }] };
  const settings = SAFEWORD_SCHEMA.jsonMerges['.claude/settings.json'];
  if (!settings) throw new Error('Missing Claude settings registration');
  const result = settings[action](
    { hooks: { SessionStart: [old, custom] } },
    {
      cwd: process.cwd(),
      projectType: detectProjectType({}),
      developmentDeps: {},
      productionDeps: {},
      isGitRepo: true,
    },
  );
  const events = result.hooks as { SessionStart: unknown[] };
  expect(events.SessionStart).toContainEqual(custom);
  expect(events.SessionStart).not.toContainEqual(old);
});
