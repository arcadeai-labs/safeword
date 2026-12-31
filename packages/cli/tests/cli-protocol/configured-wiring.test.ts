import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { executeRetroCommand } from '../../src/commands/retro.js';
import { readReports } from '../../templates/hooks/lib/self-report.js';
import { createTemporaryDirectory, runCli, writeSelfReportConfig } from '../helpers.js';

function installFakeGitHubCli(directory: string): { bin: string; log: string } {
  const bin = nodePath.join(directory, 'bin');
  const log = nodePath.join(directory, 'gh.log');
  mkdirSync(bin, { recursive: true });
  const executable = nodePath.join(bin, 'gh');
  writeFileSync(
    executable,
    String.raw`#!/bin/sh
set -eu
printf '%s\n' "$*" >> "$SAFEWORD_GH_LOG"
case "$*" in
  "auth token")
    if [ "$SAFEWORD_GH_TOKEN_FAIL" = "1" ]; then
      exit 1
    fi
    printf 'keychain-token\n'
    ;;
  "api user --jq .login")
    if [ "$SAFEWORD_GH_AUTH_FAIL" = "1" ]; then
      exit 1
    fi
    printf 'alex\n'
    ;;
  "issue create "*)
    printf 'https://github.com/acme/demo/issues/321\n'
    ;;
  "issue view "*)
    exit 0
    ;;
  "issue edit "*)
    exit 0
    ;;
  "repo view "*)
    printf 'private\n'
    ;;
  *)
    printf 'unexpected gh invocation: %s\n' "$*" >&2
    exit 97
    ;;
esac
`,
    { mode: 0o755 },
  );
  chmodSync(executable, 0o755);
  return { bin, log };
}

function githubEnvironment(
  fixture: ReturnType<typeof installFakeGitHubCli>,
): Record<string, string> {
  return {
    PATH: `${fixture.bin}:${process.env.PATH ?? ''}`,
    GITHUB_TOKEN: `ghp_${'a'.repeat(24)}`,
    SAFEWORD_GH_LOG: fixture.log,
    SAFEWORD_GH_AUTH_FAIL: '0',
    SAFEWORD_GH_TOKEN_FAIL: '0',
    SAFEWORD_NO_UPDATE_CHECK: '1',
  };
}

function retroFixture() {
  const directory = createTemporaryDirectory();
  writeSelfReportConfig(directory, { file: true });
  const transcript = nodePath.join(directory, 'transcript.jsonl');
  const findings = nodePath.join(directory, 'findings.json');
  writeFileSync(transcript, '{"type":"user","message":"the gate omitted its source"}\n');
  writeFileSync(
    findings,
    JSON.stringify([
      {
        category: 'rough-edge',
        title: 'Coverage gate message omits file and number',
        safeword_surface: 'hooks/stop-quality.ts',
        what_happened: 'The coverage gate blocked with no file and no number.',
        why_friction: 'I could not tell the user how to unblock.',
        repro: 'safeword check after an edit that drops coverage',
      },
    ]),
  );

  return { directory, transcript, findings };
}

describe('configured public-command wiring', () => {
  it('drives retro run through extraction, egress, triage, and recoverable spooling', async () => {
    const command = ['retro', 'run'] as const;
    {
      const { directory, transcript, findings } = retroFixture();
      const github = installFakeGitHubCli(directory);
      const result = await runCli(
        [
          ...command,
          '--transcript',
          transcript,
          '--findings',
          findings,
          '--session-id',
          'configured-wiring',
          '--json',
          '--no-input',
          '--cwd',
          directory,
        ],
        {
          cwd: directory,
          env: {
            ...githubEnvironment(github),
            GITHUB_TOKEN: '',
            SAFEWORD_GH_TOKEN_FAIL: '1',
          },
        },
      );

      expect(result.exitCode, result.stdout).toBe(0);
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toMatchObject({
        state: 'changed',
        changed: true,
        effects: {
          files: [
            {
              kind: 'create',
              target: `.safeword/retro-drafts/configured-wiring.jsonl`,
            },
          ],
        },
        data: {
          command: 'retro run',
          agent_filing_needed: true,
          result: {
            created: [],
            failed: ['Coverage gate message omits file and number'],
          },
        },
      });
      expect(
        existsSync(nodePath.join(directory, '.safeword/retro-drafts/configured-wiring.jsonl')),
      ).toBe(true);
      expect(readReports(directory)).toEqual([]);
    }
  });

  it('records an authenticated filing fault through the real retro command', async () => {
    const { directory, transcript, findings } = retroFixture();
    const send = vi.fn<typeof fetch>((_input, init) =>
      Promise.resolve(
        init?.method === 'POST' ? new Response(undefined, { status: 500 }) : Response.json([]),
      ),
    );
    vi.stubEnv('GITHUB_TOKEN', 'local-fixture');
    vi.stubGlobal('fetch', send);
    try {
      await executeRetroCommand({ transcript, findings, sessionId: 'failed-filing' }, directory);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
    expect(send).toHaveBeenCalledWith(
      expect.stringMatching(/\/issues$/u),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(readReports(directory)).toEqual([
      expect.objectContaining({
        errorClass: 'RetroFilingFault',
        sessionId: 'failed-filing',
        source: 'retro-run',
      }),
    ]);
  });

  it('saves retro findings and makes no GitHub call until the project opts in', async () => {
    const directory = createTemporaryDirectory();
    const github = installFakeGitHubCli(directory);
    const transcript = nodePath.join(directory, 'transcript.jsonl');
    const findings = nodePath.join(directory, 'findings.json');
    writeFileSync(transcript, '{"type":"user","message":"the gate omitted its source"}\n');
    writeFileSync(
      findings,
      JSON.stringify([
        {
          category: 'rough-edge',
          title: 'Coverage gate message omits file and number',
          safeword_surface: 'hooks/stop-quality.ts',
          what_happened: 'The coverage gate blocked with no file and no number.',
          why_friction: 'I could not tell the user how to unblock.',
          repro: 'safeword check after an edit that drops coverage',
        },
      ]),
    );

    const result = await runCli(
      [
        'retro',
        'run',
        '--transcript',
        transcript,
        '--findings',
        findings,
        '--session-id',
        'kept-local',
        '--json',
        '--no-input',
        '--cwd',
        directory,
      ],
      {
        cwd: directory,
        env: { ...githubEnvironment(github), GITHUB_TOKEN: '', SAFEWORD_GH_TOKEN_FAIL: '1' },
      },
    );

    expect(result.exitCode, result.stdout).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      effects: { network: [] },
      findings: [{ code: 'RETRO_FINDINGS_NOT_POSTED' }],
      data: { agent_filing_needed: false },
    });
    expect(
      readFileSync(nodePath.join(directory, '.safeword/retro-drafts/kept-local.jsonl'), 'utf8'),
    ).toContain('Coverage gate message omits file and number');
  });

  it('drives retro reconcile into the real credential/network composition root', async () => {
    const directory = createTemporaryDirectory();
    const github = installFakeGitHubCli(directory);

    const result = await runCli(
      ['retro', 'reconcile', '--json', '--no-input', '--cwd', directory],
      {
        cwd: directory,
        env: {
          ...githubEnvironment(github),
          GITHUB_TOKEN: '',
          SAFEWORD_GH_TOKEN_FAIL: '1',
        },
      },
    );

    expect(result).toMatchObject({ exitCode: 1, stderr: '' });
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'failed',
      changed: false,
      errors: [
        {
          code: 'RETRO_COMMAND_FAILED',
        },
      ],
    });
  });
});
