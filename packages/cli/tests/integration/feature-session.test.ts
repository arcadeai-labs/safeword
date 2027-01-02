import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, expect, it } from 'vitest';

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

it.each([
  ['before its state moves', ['cursor-conv']],
  ['after its state moves', ['cursor-conv', 'grok-conv']],
])('resumes a feature paused under its Cursor key from the Grok key %s', (_, keys) => {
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

  const result = spawnSync(
    'bun',
    [
      path.resolve(import.meta.dirname, '../../dist/cli.js'),
      'ticket',
      'resume',
      'FTR123',
      'grok-conv',
      '--cwd',
      root,
      '--json',
    ],
    { cwd: root, encoding: 'utf8' },
  );

  expect(result.status, result.stderr || result.stdout).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ state: 'changed' });
  expect(existsSync(formerMarker)).toBe(false);
});

it('ignores a leftover Cursor binding after the Grok state moves to another ticket', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-stale-cursor-'));
  roots.push(root);
  const project = path.join(root, '.project');
  mkdirSync(path.join(project, 'tickets/FTR123-delivery'), { recursive: true });
  mkdirSync(path.join(project, 'tickets/TSK456-detour'), { recursive: true });
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  writeFileSync(
    path.join(project, 'tickets/FTR123-delivery/ticket.md'),
    '---\nid: FTR123\nstatus: in_progress\ntype: feature\nphase: intake\n---\n',
  );
  writeFileSync(
    path.join(project, 'tickets/TSK456-detour/ticket.md'),
    '---\nid: TSK456\nstatus: in_progress\ntype: task\nphase: intake\n---\n',
  );
  writeFileSync(path.join(project, 'quality-state-cursor-conv.json'), '{"activeTicket":"FTR123"}');
  writeFileSync(path.join(project, 'quality-state-grok-conv.json'), '{"activeTicket":"TSK456"}');

  const result = spawnSync(
    'bun',
    [
      path.resolve(import.meta.dirname, '../../dist/cli.js'),
      'ticket',
      'resume',
      'FTR123',
      'grok-conv',
      '--cwd',
      root,
      '--json',
    ],
    { cwd: root, encoding: 'utf8' },
  );

  expect(result.status).not.toBe(0);
  const payload = JSON.parse(result.stdout || result.stderr) as {
    errors: { message: string }[];
  };
  expect(payload.errors[0]?.message).toContain('not bound');
  const stored = JSON.parse(
    readFileSync(path.join(project, 'quality-state-grok-conv.json'), 'utf8'),
  ) as { activeTicket: string };
  expect(stored.activeTicket).toBe('TSK456');
});

it('keeps the paused feature binding after quality hooks persist session state', () => {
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
  const state = () =>
    JSON.parse(readFileSync(path.join(root, '.project', 'quality-state-author.json'), 'utf8')) as {
      activeTicket: string | null;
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
  expect(state().activeTicket).toBe('FTR123');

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
  expect(state().activeTicket).toBe('FTR123');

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

it('resumes a Grok session that was paused under the historical Cursor marker', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-grok-resume-'));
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
    path.join(root, '.project', 'quality-state-cursor-same-session.json'),
    JSON.stringify({ activeTicket: 'FTR123' }),
  );
  writeFileSync(
    path.join(root, '.project', 'quality-state.pause-cursor-same-session.json'),
    JSON.stringify('FTR123'),
  );
  writeFileSync(
    path.join(root, '.project', 'quality-state-grok-same-session.json'),
    JSON.stringify({ activeTicket: 'FTR123' }),
  );

  const resume = spawnSync(
    'bun',
    [
      path.resolve(import.meta.dirname, '../../dist/cli.js'),
      'ticket',
      'resume',
      'FTR123',
      'grok-same-session',
      '--cwd',
      root,
      '--json',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(resume.status, resume.stderr || resume.stdout).toBe(0);

  const gate = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../templates/hooks/pre-tool-quality.ts')],
    {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAFEWORD_AGENT_RUNTIME: 'grok' },
      encoding: 'utf8',
      input: JSON.stringify({
        session_id: 'same-session',
        conversation_id: 'same-session',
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

it('migrates historical Cursor state when a Grok session resumes', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-grok-migrate-'));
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
    path.join(root, '.project', 'quality-state-cursor-same-session.json'),
    JSON.stringify({
      activeTicket: 'FTR123',
      lastReviewedPhase: 'intake',
      doneGateOwedTickets: ['TSK456'],
    }),
  );
  writeFileSync(
    path.join(root, '.project', 'quality-state.pause-cursor-same-session.json'),
    JSON.stringify('FTR123'),
  );

  const resume = spawnSync(
    'bun',
    [
      path.resolve(import.meta.dirname, '../../dist/cli.js'),
      'ticket',
      'resume',
      'FTR123',
      'grok-same-session',
      '--cwd',
      root,
      '--json',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(resume.status, resume.stderr || resume.stdout).toBe(0);

  const migrated = JSON.parse(
    readFileSync(path.join(root, '.project', 'quality-state-grok-same-session.json'), 'utf8'),
  ) as {
    activeTicket: string;
    lastReviewedPhase: string;
    doneGateOwedTickets: string[];
  };
  expect(migrated.activeTicket).toBe('FTR123');
  expect(migrated.lastReviewedPhase).toBe('intake');
  expect(migrated.doneGateOwedTickets).toEqual(['TSK456']);
});

it('resumes a paused feature after unrelated work binds a different ticket', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'feature-session-rebind-'));
  roots.push(root);
  expect(spawnSync('git', ['init', '--quiet'], { cwd: root }).status).toBe(0);
  mkdirSync(path.join(root, '.safeword'));
  writeFileSync(path.join(root, '.safeword/enrolled'), '');
  for (const [id, folder] of [
    ['FTR123', 'FTR123-delivery'],
    ['TSK456', 'TSK456-detour'],
  ] as const) {
    const ticket = path.join(root, '.project/tickets', folder);
    mkdirSync(ticket, { recursive: true });
    writeFileSync(
      path.join(ticket, 'ticket.md'),
      `---\nid: ${id}\nstatus: in_progress\ntype: ${id === 'FTR123' ? 'feature' : 'task'}\nphase: intake\n---\n`,
    );
  }
  writeFileSync(
    path.join(root, '.project', 'quality-state-author.json'),
    JSON.stringify({ activeTicket: 'FTR123' }),
  );
  writeFileSync(path.join(root, 'application.py'), 'print(1)\n');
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

  const cli = (action: string, ticket: string) => {
    const result = spawnSync(
      'bun',
      [
        path.resolve(import.meta.dirname, '../../dist/cli.js'),
        'ticket',
        action,
        ticket,
        'author',
        '--cwd',
        root,
        '--json',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status, result.stderr || result.stdout).toBe(0);
  };
  cli('pause', 'FTR123');

  const detourTicket = path.join(root, '.project/tickets/TSK456-detour/ticket.md');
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
          file_path: detourTicket,
          content: readFileSync(detourTicket, 'utf8'),
        },
      }),
    },
  );
  expect(postTool.status, postTool.stderr).toBe(0);
  const pausedState = JSON.parse(
    readFileSync(path.join(root, '.project', 'quality-state-author.json'), 'utf8'),
  ) as { activeTicket: string };
  expect(pausedState.activeTicket).toBe('TSK456');

  cli('resume', 'FTR123');
  const resumedState = JSON.parse(
    readFileSync(path.join(root, '.project', 'quality-state-author.json'), 'utf8'),
  ) as { activeTicket: string };
  expect(resumedState.activeTicket).toBe('FTR123');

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
