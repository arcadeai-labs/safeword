import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, it } from 'vitest';

import { observeOpenCodeTicket } from '../../src/opencode/observe-ticket.js';
import {
  pausedFeatures,
  readSessionState,
  resolveActiveStateFilePath,
  withSessionStateLock,
} from '../../templates/hooks/lib/quality-state.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('pauses a feature for a ticketless patch and restores the gate in the same conversation', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-'));
  roots.push(root);
  expect(spawnSync('git', ['init', '--quiet'], { cwd: root }).status).toBe(0);
  const nested = path.join(root, 'app');
  mkdirSync(nested);
  const ticket = path.join(root, '.project/tickets/FTR123-delivery');
  mkdirSync(ticket, { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(ticket, 'ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  for (const session of ['author', 'peer']) {
    writeFileSync(
      path.join(root, '.project', `quality-state-${session}.json`),
      JSON.stringify({ activeTicket: 'FTR123' }),
    );
  }
  const gate = (session: string, file = 'application.py') => {
    const result = spawnSync(
      'bun',
      [path.resolve(import.meta.dirname, '../../templates/hooks/pre-tool-quality.ts')],
      {
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'claude' },
        encoding: 'utf8',
        input: JSON.stringify({
          session_id: session,
          cwd: root,
          tool_name: 'Write',
          tool_input: { file_path: path.join(root, file), content: 'fixed typo' },
        }),
      },
    );
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout || '{}').hookSpecificOutput?.permissionDecisionReason;
  };
  const switchWork = (action: string) => {
    const result = spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        'FTR123',
        'author',
        '--cwd',
        nested,
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status, result.stderr || result.stdout).toBe(0);
  };
  expect(gate('author')).toContain('intake');
  expect(gate('author', '..config')).toContain('intake');
  expect(gate('unbound')).toBeUndefined();
  expect(gate('author', '.project/tickets/FTR123-delivery/dimensions.md')).toBeUndefined();
  switchWork('pause');
  switchWork('pause');
  expect(gate('author')).toBeUndefined();
  expect(gate('peer')).toContain('intake');
  switchWork('resume');
  switchWork('resume');
  expect(gate('author')).toContain('intake');
});

function pausedGrokSession(keys: readonly string[]) {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-grok-'));
  roots.push(root);
  const project = path.join(root, '.project');
  mkdirSync(path.join(project, 'tickets/FTR123-delivery'), { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(project, 'tickets/FTR123-delivery/ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  for (const key of keys) {
    writeFileSync(path.join(project, `quality-state-${key}.json`), '{"activeTicket":"FTR123"}');
  }
  const formerMarker = path.join(project, 'quality-state.pause-cursor-conv.json');
  writeFileSync(formerMarker, '"FTR123"');

  const active = (runtime: 'cursor' | 'grok') =>
    readSessionState(root, resolveRunIdentity({ conversation_id: 'conv' }, { runtime }))
      ?.activeTicket;
  const ticket = (action: string, session: string, id = 'FTR123') =>
    spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        id,
        session,
        '--cwd',
        root,
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    );

  return { active, ticket, formerMarker, project };
}

it.each<[string, string[]]>([
  ['before its state moves', ['cursor-conv']],
  ['after its state moves', ['cursor-conv', 'grok-conv']],
])('resumes a feature paused under its Cursor key from the Grok key %s', (_, keys) => {
  const { ticket, formerMarker } = pausedGrokSession(keys);
  const result = ticket('resume', 'grok-conv');
  expect(result.status, result.stderr || result.stdout).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ state: 'changed' });
  expect(existsSync(formerMarker)).toBe(false);
});

it('keeps a later Cursor pause separate after a Grok detour', () => {
  const { active, ticket, project } = pausedGrokSession(['cursor-conv']);
  writeFileSync(path.join(project, 'quality-state-grok-conv.json'), '{"activeTicket":"OTH456"}');
  const old = ticket('resume', 'cursor-conv');
  expect(old.status).not.toBe(0);
  expect(old.stdout + old.stderr).toContain('safeword ticket resume FTR123 grok-conv');
  expect(active('grok')).toBe('OTH456');
  expect(ticket('resume', 'grok-conv').status).toBe(0);
  expect(active('grok')).toBe('FTR123');
  expect(ticket('pause', 'cursor-conv').status).toBe(0);
  expect(active('cursor')).toBeNull();
  expect(active('grok')).toBe('FTR123');

  expect(ticket('pause', 'grok-conv').status).toBe(0);
  expect(active('grok')).toBeNull();
  expect(ticket('resume', 'grok-conv').status).toBe(0);
  expect(active('cursor')).toBeNull();
  expect(ticket('resume', 'cursor-conv').status).toBe(0);
  expect(active('cursor')).toBe('FTR123');
});

it('refuses a Cursor resume after Grok paused the same feature', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-grok-pause-'));
  roots.push(root);
  const project = path.join(root, '.project');
  mkdirSync(path.join(project, 'tickets/FTR123-delivery'), { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(project, 'tickets/FTR123-delivery/ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  writeFileSync(path.join(project, 'quality-state-cursor-conv.json'), '{"activeTicket":"FTR123"}');
  writeFileSync(path.join(project, 'quality-state-grok-conv.json'), '{"activeTicket":"FTR123"}');
  const ticket = (action: string, session: string) =>
    spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        'FTR123',
        session,
        '--cwd',
        root,
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    );
  const grokActive = () =>
    readSessionState(root, resolveRunIdentity({ conversation_id: 'conv' }, { runtime: 'grok' }))
      ?.activeTicket;

  expect(ticket('pause', 'grok-conv').status).toBe(0);
  expect(grokActive()).toBeNull();
  const stale = ticket('resume', 'cursor-conv');
  expect(stale.status).not.toBe(0);
  expect(stale.stdout + stale.stderr).toContain('safeword ticket resume FTR123 grok-conv');
  expect(grokActive()).toBeNull();
  const grokPause = path.join(project, 'quality-state.pause-grok-conv.json');
  expect(JSON.parse(readFileSync(grokPause, 'utf8'))).toEqual(['FTR123']);
});

it('retains a pre-upgrade pause when Cursor pauses another feature first', () => {
  const { active, ticket, project } = pausedGrokSession(['cursor-conv']);
  const second = path.join(project, 'tickets/CUR789-second');
  mkdirSync(second);
  writeFileSync(
    path.join(second, 'ticket.md'),
    '---\nid: CUR789\nstatus: in_progress\ntype: feature\n---\n',
  );
  writeFileSync(path.join(project, 'quality-state-cursor-conv.json'), '{"activeTicket":"CUR789"}');
  writeFileSync(path.join(project, 'quality-state-grok-conv.json'), '{"activeTicket":"OTH456"}');
  const grokNote = path.join(project, 'quality-state.pause-grok-conv.json');
  writeFileSync(grokNote, '["GRO777"]');

  expect(ticket('pause', 'cursor-conv', 'CUR789').status).toBe(0);
  expect(ticket('resume', 'grok-conv').status).toBe(0);
  expect(active('grok')).toBe('FTR123');
  expect(JSON.parse(readFileSync(grokNote, 'utf8'))).toEqual(['GRO777']);
  expect(active('cursor')).toBeNull();
  expect(ticket('resume', 'cursor-conv', 'CUR789').status).toBe(0);
  expect(active('cursor')).toBe('CUR789');
});

it('resumes a paused feature after quality hooks persist session state', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-pause-'));
  roots.push(root);
  expect(spawnSync('git', ['init', '--quiet'], { cwd: root }).status).toBe(0);
  const ticket = path.join(root, '.project/tickets/FTR123-delivery');
  mkdirSync(ticket, { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(ticket, 'ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  writeFileSync(
    path.join(root, '.project', 'quality-state-author.json'),
    JSON.stringify({ activeTicket: 'FTR123' }),
  );
  writeFileSync(path.join(root, 'application.py'), 'export const n = 1;\n');
  expect(spawnSync('git', ['add', 'application.py'], { cwd: root }).status).toBe(0);
  expect(
    spawnSync(
      'git',
      [
        '-c',
        'user.email=dev@example.com',
        '-c',
        'user.name=dev',
        'commit',
        '--quiet',
        '-m',
        'init',
      ],
      { cwd: root },
    ).status,
  ).toBe(0);

  const switchWork = (action: string) => {
    const result = spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        'FTR123',
        'author',
        '--cwd',
        root,
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status, result.stderr || result.stdout).toBe(0);
  };
  switchWork('pause');
  const postTool = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../templates/hooks/post-tool-quality.ts')],
    {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'claude' },
      encoding: 'utf8',
      input: JSON.stringify({
        session_id: 'author',
        cwd: root,
        tool_name: 'Write',
        tool_input: {
          file_path: path.join(root, 'application.py'),
          content: 'export const n = 2;\n',
        },
      }),
    },
  );
  expect(postTool.status, postTool.stderr).toBe(0);

  const prompt = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../templates/hooks/prompt-questions.ts')],
    {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'claude' },
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 'author', cwd: root, prompt: 'continue the patch' }),
    },
  );
  expect(prompt.status, prompt.stderr).toBe(0);

  switchWork('resume');
  const gate = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../templates/hooks/pre-tool-quality.ts')],
    {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'claude' },
      encoding: 'utf8',
      input: JSON.stringify({
        session_id: 'author',
        cwd: root,
        tool_name: 'Write',
        tool_input: { file_path: path.join(root, 'application.py'), content: 'fixed typo' },
      }),
    },
  );
  expect(gate.status, gate.stderr).toBe(0);
  expect(JSON.parse(gate.stdout || '{}').hookSpecificOutput?.permissionDecisionReason).toContain(
    'intake',
  );
});

it.each([
  ['done', 'claude', 'author', 'author'],
  ['backlog', 'claude', 'author', 'author'],
  ['done', 'grok', 'conv', 'cursor-conv'],
])('forgets a paused feature moved to %s in a %s session', (status, runtime, session, key) => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-close-'));
  roots.push(root);
  expect(spawnSync('git', ['init', '--quiet'], { cwd: root }).status).toBe(0);
  const identity = ['-c', 'user.email=dev@example.com', '-c', 'user.name=dev'];
  const commit = ['commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', 'init'];
  expect(spawnSync('git', [...identity, ...commit], { cwd: root }).status).toBe(0);
  const project = path.join(root, '.project');
  const ticket = path.join(project, 'tickets/FTR123-delivery/ticket.md');
  mkdirSync(path.dirname(ticket), { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  const content = `---\nid: FTR123\nstatus: ${status}\ntype: feature\nphase: intake\n---\n`;
  writeFileSync(ticket, content);
  writeFileSync(path.join(project, `quality-state-${key}.json`), '{"activeTicket":"FTR123"}');
  writeFileSync(path.join(project, `quality-state.pause-${key}.json`), '"FTR123"');

  const postTool = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../templates/hooks/post-tool-quality.ts')],
    {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: runtime },
      encoding: 'utf8',
      input: JSON.stringify({
        session_id: session,
        conversation_id: session,
        cwd: root,
        tool_name: 'Write',
        tool_input: { file_path: ticket, content },
      }),
    },
  );

  expect(postTool.status, postTool.stderr).toBe(0);
  const current = runtime === 'grok' ? `grok-${session}` : session;
  const stored = readFileSync(path.join(project, `quality-state-${current}.json`), 'utf8');
  expect((JSON.parse(stored) as { activeTicket: string | null }).activeTicket).toBeNull();
});

type Detour = readonly [id: string, status: string, type: 'feature' | 'task'];

/** One conversation driven through the real hooks and CLI, already working on FTR123. */
function conversation() {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-detour-'));
  roots.push(root);
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.email=dev@example.com', '-c', 'user.name=dev', ...args], {
      cwd: root,
    });
  expect(git('init', '--quiet').status).toBe(0);
  expect(git('commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', 'init').status).toBe(0);
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  const hook = (name: string, payload: object) => {
    const result = spawnSync(
      'bun',
      [path.resolve(import.meta.dirname, '../../templates/hooks', name)],
      {
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'claude' },
        encoding: 'utf8',
        input: JSON.stringify({ session_id: 'author', cwd: root, ...payload }),
      },
    );
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  };
  const save = (id: string, status: string, type: 'feature' | 'task') => {
    const file = path.join(root, '.project/tickets', `${id}-work`, 'ticket.md');
    mkdirSync(path.dirname(file), { recursive: true });
    const content = `---\nid: ${id}\nstatus: ${status}\ntype: ${type}\nphase: intake\n---\n`;
    writeFileSync(file, content);
    hook('post-tool-quality.ts', { tool_name: 'Write', tool_input: { file_path: file, content } });
  };
  const ticket = (action: string, id: string) =>
    spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        id,
        'author',
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    ).status;
  const gate = () =>
    hook('pre-tool-quality.ts', {
      tool_name: 'Write',
      tool_input: { file_path: path.join(root, 'application.py'), content: 'fixed typo' },
    });
  const prompt = () => hook('prompt-questions.ts', { prompt: 'continue' });
  save('FTR123', 'in_progress', 'feature');
  return { gate, prompt, root, save, ticket };
}

const detours: [string, Detour[]][] = [
  ['starting another ticket', [['OTH456', 'in_progress', 'task']]],
  ['closing another ticket', [['OTH456', 'done', 'task']]],
  ['shelving another ticket', [['OTH456', 'backlog', 'task']]],
  [
    'starting and closing another ticket',
    [
      ['OTH456', 'in_progress', 'task'],
      ['OTH456', 'done', 'task'],
    ],
  ],
];

it.each(detours)('resumes a paused feature after %s', (_, steps) => {
  const { gate, save, ticket } = conversation();
  expect(ticket('pause', 'FTR123')).toBe(0);
  for (const step of steps) save(...step);
  expect(gate()).not.toContain('FTR123');

  expect(ticket('resume', 'FTR123')).toBe(0);
  expect(gate()).toContain('FTR123');
});

it('resumes two paused features by name', () => {
  const { gate, save, ticket } = conversation();
  expect(ticket('pause', 'FTR123')).toBe(0);
  save('FTR789', 'in_progress', 'feature');
  expect(ticket('pause', 'FTR789')).toBe(0);

  expect(ticket('resume', 'FTR123')).toBe(0);
  expect(gate()).toContain('FTR123');
  expect(ticket('resume', 'FTR789')).toBe(0);
  expect(gate()).toContain('FTR789');
});

it.each(['done', 'backlog', 'blocked', 'cancelled'])(
  'gates a feature reopened after moving to %s while paused',
  status => {
    const { gate, save, ticket } = conversation();
    expect(ticket('pause', 'FTR123')).toBe(0);
    save('FTR123', status, 'feature');
    save('FTR123', 'in_progress', 'feature');
    expect(gate()).toContain('FTR123');
  },
);

it('keeps a feature paused while its own ticket is edited', () => {
  const { gate, save, ticket } = conversation();
  expect(ticket('pause', 'FTR123')).toBe(0);
  save('FTR123', 'in_progress', 'feature');
  expect(gate()).not.toContain('FTR123');
});

it('refuses to resume a feature this conversation never paused', () => {
  const { save, ticket } = conversation();
  save('OTH456', 'in_progress', 'task');
  expect(ticket('resume', 'FTR123')).not.toBe(0);
});

it('reminds the agent about a paused feature until it is resumed', () => {
  const { prompt, save, ticket } = conversation();
  const reminder = 'safeword ticket resume FTR123 author';
  expect(prompt()).not.toContain(reminder);
  expect(ticket('pause', 'FTR123')).toBe(0);
  save('OTH456', 'in_progress', 'task');
  expect(prompt()).toContain(reminder);
  expect(prompt()).not.toContain(reminder);

  expect(ticket('resume', 'FTR123')).toBe(0);
  expect(prompt()).not.toContain(reminder);
});

it('resumes after a detour when Claude state and its pause note use different keys', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-scoped-'));
  roots.push(root);
  const project = path.join(root, '.project');
  mkdirSync(path.join(project, 'tickets/FTR123-delivery'), { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(project, 'tickets/FTR123-delivery/ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  const scopedState = path.join(project, 'quality-state-claude-author.json');
  writeFileSync(scopedState, '{"activeTicket":"TSK456","locSinceCommit":7}');
  const rawNote = path.join(project, 'quality-state.pause-author.json');
  writeFileSync(rawNote, '["FTR123","FTR789"]');

  const result = spawnSync(
    'bun',
    [
      path.resolve(import.meta.dirname, '../../dist/cli.js'),
      'ticket',
      'resume',
      'FTR123',
      'author',
      '--cwd',
      root,
      '--json',
    ],
    { cwd: root, encoding: 'utf8' },
  );

  expect(result.status, result.stderr || result.stdout).toBe(0);
  expect(JSON.parse(readFileSync(scopedState, 'utf8'))).toEqual({
    activeTicket: 'FTR123',
    locSinceCommit: 7,
  });
  expect(JSON.parse(readFileSync(rawNote, 'utf8'))).toEqual(['FTR789']);
  expect(existsSync(path.join(project, 'quality-state-author.json'))).toBe(false);
});

it('leaves pause notes alone while another command holds the session lock', () => {
  const { root, save, ticket } = conversation();
  expect(ticket('pause', 'FTR123')).toBe(0);
  const stateFile = resolveActiveStateFilePath(root, 'author');
  const closeFromOpenCode = () =>
    observeOpenCodeTicket(
      {
        cwd: root,
        session_id: 'author',
        tool_name: 'Write',
        tool_input: { file_path: '.project/tickets/FTR123-work/ticket.md', content: '' },
      },
      root,
    );

  withSessionStateLock(stateFile, () => {
    save('FTR123', 'done', 'feature');
    closeFromOpenCode();
  });
  expect(pausedFeatures([stateFile])).toEqual(['FTR123']);

  closeFromOpenCode();
  expect(pausedFeatures([stateFile])).toEqual([]);
});
