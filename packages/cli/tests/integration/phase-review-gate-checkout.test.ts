/**
 * A session launched in one enrolled checkout advances a ticket in another
 * (arcadeai-labs/safeword issue 16). The gate decides from the stamps of the
 * checkout that owns the ticket, waits for a slow receipt lookup without letting
 * a stuck one use up the time, and names the stamp log it read when it refuses.
 * The Codex adapter, which checks every ticket in a patch, stops at a refusal.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { expectHookAllow, expectHookDeny, type HookResult } from '../helpers';

const GATE_PATH = nodePath.resolve(__dirname, '../../templates/hooks/pre-tool-quality.ts');
const CODEX_GATE_PATH = nodePath.resolve(
  __dirname,
  '../../templates/hooks/codex/pre-tool-quality.ts',
);
const STAMP_PATH = nodePath.resolve(__dirname, '../../templates/hooks/write-review-stamp.ts');
const TICKET = 'T1AAAA-cross-checkout';
const REVIEW_ID = 'b3f1c2d4-0000-4000-8000-000000000016';
const NEWER_REVIEW_ID = 'b3f1c2d4-0000-4000-8000-000000000017';

const TICKET_BODY = `---
id: T1AAAA
type: task
phase: intake
status: in_progress
scope:
  - does a thing
out_of_scope:
  - unrelated things
done_when:
  - thing is done
---

# Ticket
`;

describe('phase gate for a ticket in another checkout (issue 16)', () => {
  let root: string;
  let launch: string;
  let owner: string;
  let pluginRoot: string;

  function enrol(directory: string): void {
    const ticketDirectory = nodePath.join(directory, '.project', 'tickets', TICKET);
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(nodePath.join(ticketDirectory, 'ticket.md'), TICKET_BODY);
    mkdirSync(nodePath.join(directory, '.safeword'));
    writeFileSync(nodePath.join(directory, '.safeword', 'SAFEWORD.md'), '# Safeword\n');
    writeFileSync(nodePath.join(directory, '.safeword', 'config.json'), '{"reviewGate":true}');
    expect(spawnSync('git', ['init', '-q', '-b', 'main', directory]).status).toBe(0);
  }

  /** The one Safeword CLI both sides ask about a review, slowed for the reviews in `delaysMs`. */
  function installCli(delaysMs: Record<string, number> = {}): void {
    const answer = {
      status: 'approved',
      review_kind: 'quality-review',
      review_targets: [`.project/tickets/${TICKET}/ticket.md`],
      independence: 'cross-agent',
      author_agent: 'claude',
      actual_reviewer: 'codex',
    };
    mkdirSync(nodePath.join(pluginRoot, 'runtime'), { recursive: true });
    writeFileSync(
      nodePath.join(pluginRoot, 'runtime', 'cli.js'),
      `const id = process.argv[process.argv.indexOf('status') + 1];
await Bun.sleep(${JSON.stringify(delaysMs)}[id] ?? 0);
process.stdout.write(JSON.stringify({ data: { review_id: id, ...${JSON.stringify(answer)} } }));
`,
    );
  }

  // The host keeps CLAUDE_PROJECT_DIR at the launch checkout for both.
  const environment = (): NodeJS.ProcessEnv => ({
    ...process.env,
    CLAUDE_PROJECT_DIR: launch,
    CLAUDE_PLUGIN_ROOT: pluginRoot,
    CLAUDE_SESSION_ID: 'sess-1',
    SAFEWORD_PLUGIN_CLI: '',
  });

  function stampIntakeIn(directory: string, reviewId = REVIEW_ID): void {
    const result = spawnSync(
      'bun',
      [
        STAMP_PATH,
        '--ticket',
        TICKET,
        '--phase',
        'intake',
        '--review-id',
        reviewId,
        '--author-agent',
        'claude',
        '--reviewer-agent',
        'codex',
        '--independence',
        'cross-agent',
      ],
      { cwd: directory, encoding: 'utf8', env: environment() },
    );
    expect(result.status, result.stdout).toBe(0);
  }

  function advanceOwnerTicket(): HookResult {
    const result = spawnSync('bun', [GATE_PATH], {
      cwd: launch,
      input: JSON.stringify({
        session_id: 'sess-1',
        cwd: launch,
        tool_name: 'Edit',
        tool_input: {
          file_path: nodePath.join(owner, '.project', 'tickets', TICKET, 'ticket.md'),
          old_string: 'phase: intake',
          new_string: 'phase: implement',
        },
      }),
      encoding: 'utf8',
      env: environment(),
    });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  }

  beforeEach(() => {
    // Real path, so the log the hook names matches the one asserted here.
    const temporary = realpathSync(tmpdir());
    root = mkdtempSync(nodePath.join(temporary, 'phase-gate-checkout-'));
    launch = nodePath.join(root, 'launch');
    owner = nodePath.join(root, 'owner');
    pluginRoot = nodePath.join(root, 'plugin');
    enrol(launch);
    enrol(owner);
    installCli();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("stops at a Codex patch's first refused ticket instead of looking up the rest", () => {
    stampIntakeIn(owner);
    const asked = nodePath.join(root, 'asked');
    writeFileSync(
      nodePath.join(pluginRoot, 'runtime', 'cli.js'),
      `require('node:fs').writeFileSync(${JSON.stringify(asked)}, '');`,
    );
    const update = (directory: string): string =>
      `*** Update File: ${nodePath.join(directory, '.project', 'tickets', TICKET, 'ticket.md')}
@@
-phase: intake
+phase: implement
`;
    const result = spawnSync('bun', [CODEX_GATE_PATH], {
      cwd: launch,
      input: JSON.stringify({
        session_id: 'sess-1',
        cwd: launch,
        tool_name: 'apply_patch',
        tool_input: {
          command: `*** Begin Patch\n${update(launch)}${update(owner)}*** End Patch\n`,
        },
      }),
      encoding: 'utf8',
      env: environment(),
    });

    expectHookDeny(
      { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' },
      nodePath.join(launch, '.project', 'skill-invocations.log'),
    );
    expect(existsSync(asked)).toBe(false);
  });

  it("allows the edit on the owning checkout's stamp", () => {
    stampIntakeIn(owner);

    expectHookAllow(advanceOwnerTicket());
  });

  it("refuses a stamp only the launch checkout has, naming the owning checkout's log", () => {
    stampIntakeIn(launch);

    expectHookDeny(advanceOwnerTicket(), nodePath.join(owner, '.project', 'skill-invocations.log'));
  });

  it('waits for the only CLI that can confirm the stamp instead of reporting it missing', () => {
    stampIntakeIn(owner);
    installCli({ [REVIEW_ID]: 5500 });

    expectHookAllow(advanceOwnerTicket());
  }, 30_000);

  it('leaves time to confirm an older stamp when the lookup of the newest one hangs', () => {
    stampIntakeIn(owner);
    stampIntakeIn(owner, NEWER_REVIEW_ID);
    installCli({ [NEWER_REVIEW_ID]: 60_000 });

    expectHookAllow(advanceOwnerTicket());
  }, 30_000);
});
