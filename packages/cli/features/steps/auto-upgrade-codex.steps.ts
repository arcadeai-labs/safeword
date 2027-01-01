import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import nodeOs from 'node:os';
import nodePath from 'node:path';
import process from 'node:process';

import { After, Given, Then, When } from '@cucumber/cucumber';

import type { SafewordWorld } from './world.js';

const PROJECT_ROOT = nodePath.resolve(import.meta.dirname, '../../../..');
const CLI_PATH = nodePath.resolve(import.meta.dirname, '../../dist/cli.js');
type SafewordCommand = 'install';

type AutoUpgradeOutcome = {
  kind: 'notify';
  message: string;
};

interface AutoUpgradeCodexWorld extends SafewordWorld {
  codexConfig?: string;
  codexSessionStartCommands?: string[];
  majorOutcome?: AutoUpgradeOutcome;
  projectDirectory?: string;
}

function createProjectDirectory(): string {
  return mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'safeword-auto-upgrade-codex-'));
}

function runSafeword(projectDirectory: string, command: SafewordCommand): void {
  execFileSync(process.execPath, [CLI_PATH, command, '--agents', 'none'], {
    cwd: projectDirectory,
    env: { ...process.env, SAFEWORD_NO_AUTO_UPGRADE: '1', SAFEWORD_SKIP_INSTALL: '1' },
    stdio: 'pipe',
  });
}

function runSafewordSetup(projectDirectory: string): void {
  runSafeword(projectDirectory, 'install');
}

function readProjectFile(projectDirectory: string, relativePath: string): string {
  return readFileSync(nodePath.join(projectDirectory, relativePath), 'utf8');
}

function runBunJson(source: string): unknown {
  const stdout = execFileSync('bun', ['--eval', source], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(stdout) as unknown;
}

function extractSessionStartCommands(codexConfig: string): string[] {
  const sessionStartSectionPattern =
    /\[\[hooks\.SessionStart\]\][\s\S]*?(?=\n\[\[hooks\.(?!SessionStart)|\n\[mcp_servers\.|$)/;
  const sessionStartMatch = sessionStartSectionPattern.exec(codexConfig);
  const sessionStartSection = sessionStartMatch?.[0] ?? '';
  return sessionStartSection
    .matchAll(/command = '(?<command>[^']+)'/g)
    .map(match => match.groups?.command ?? '')
    .toArray();
}

After(function (this: AutoUpgradeCodexWorld) {
  if (this.projectDirectory === undefined) return;
  rmSync(this.projectDirectory, { recursive: true, force: true });
});

Given('a fresh project runs safeword setup', function (this: AutoUpgradeCodexWorld) {
  this.projectDirectory = createProjectDirectory();
  runSafewordSetup(this.projectDirectory);
});

Given(
  'a safeword-managed project has SAFEWORD.md standing instructions',
  function (this: AutoUpgradeCodexWorld) {
    this.projectDirectory = createProjectDirectory();
    runSafewordSetup(this.projectDirectory);
    assert.ok(existsSync(nodePath.join(this.projectDirectory, '.safeword/SAFEWORD.md')));
  },
);

Given('a major safeword version is available', function (this: AutoUpgradeCodexWorld) {
  this.majorOutcome = {
    kind: 'notify',
    message: 'v2.0.0 available (major) - run `bunx safeword@2.0.0 install` to update',
  };
});

When('the generated Codex config is inspected', function (this: AutoUpgradeCodexWorld) {
  assert.ok(this.projectDirectory, 'project directory was not created');
  this.codexConfig = readProjectFile(this.projectDirectory, '.codex/config.toml');
  this.codexSessionStartCommands = extractSessionStartCommands(this.codexConfig);
});

When(
  'the Codex SessionStart dispatcher runs with no upgrade to apply',
  function (this: AutoUpgradeCodexWorld) {
    assert.ok(this.projectDirectory, 'project directory was not created');
    const dispatcherPath = ['.safeword/hooks', 'session-codex-start.ts'].join('/');
    const result = spawnSync('bun', [dispatcherPath], {
      cwd: this.projectDirectory,
      env: { ...process.env, SAFEWORD_NO_AUTO_UPGRADE: '1' },
      input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: this.projectDirectory }),
      encoding: 'utf8',
    });
    this.result = {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.status ?? 1,
    };
  },
);

When(
  'the Claude auto-upgrade wrapper handles the shared core outcome',
  function (this: AutoUpgradeCodexWorld) {
    assert.ok(this.majorOutcome, 'major-version outcome was not prepared');
    const response = runBunJson(`
      import { toClaudeAutoUpgradeResponse } from "./packages/cli/templates/hooks/lib/auto-upgrade.ts";
      const outcome = ${JSON.stringify(this.majorOutcome)};
      console.log(JSON.stringify(toClaudeAutoUpgradeResponse(outcome)));
    `) as { exitCode: number; stdout?: string; stderr?: string };
    this.result = {
      stdout: response.stdout ?? '',
      stderr: response.stderr ?? '',
      exitCode: response.exitCode,
    };
  },
);

When(
  'the Codex SessionStart dispatcher handles the shared core outcome',
  function (this: AutoUpgradeCodexWorld) {
    assert.ok(this.majorOutcome, 'major-version outcome was not prepared');
    const response = runBunJson(`
      import { toCodexSessionStartResponse } from "./packages/cli/templates/hooks/lib/auto-upgrade.ts";
      const outcome = ${JSON.stringify(this.majorOutcome)};
      console.log(JSON.stringify(toCodexSessionStartResponse({
        outcome,
        additionalContext: "SAFEWORD.md standing instructions",
      })));
    `) as { exitCode: number; stdout?: string; stderr?: string };
    this.result = {
      stdout: response.stdout ?? '',
      stderr: response.stderr ?? '',
      exitCode: response.exitCode,
    };
  },
);

Then('exactly one safeword SessionStart command is wired', function (this: AutoUpgradeCodexWorld) {
  assert.equal(this.codexSessionStartCommands?.length, 1);
});

Then(
  'the command runs `safeword hook codex session-start`',
  function (this: AutoUpgradeCodexWorld) {
    assert.match(this.codexSessionStartCommands?.[0] ?? '', /safeword hook codex session-start/);
  },
);

Then(
  'the command does not run `session-safeword-context.ts` directly',
  function (this: AutoUpgradeCodexWorld) {
    assert.doesNotMatch(this.codexSessionStartCommands?.[0] ?? '', /session-safeword-context\.ts/);
  },
);

Then('it exits successfully', function (this: AutoUpgradeCodexWorld) {
  assert.equal(this.result.exitCode, 0, this.result.stderr || this.result.stdout);
});

Then(
  'it emits Codex SessionStart additionalContext containing a concise SAFEWORD.md authority pointer',
  function (this: AutoUpgradeCodexWorld) {
    const output = JSON.parse(this.result.stdout) as {
      hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
    };
    assert.equal(output.hookSpecificOutput?.hookEventName, 'SessionStart');
    assert.match(
      output.hookSpecificOutput?.additionalContext ?? '',
      /Read `\.safeword\/SAFEWORD\.md` before non-trivial work/u,
    );
  },
);

Then('it writes the manual-upgrade notice to stderr', function (this: AutoUpgradeCodexWorld) {
  assert.match(this.result.stderr, /v2\.0\.0 available/);
  assert.equal(this.result.stdout, '');
});

Then('it exits with code {int}', function (this: AutoUpgradeCodexWorld, expected: number) {
  assert.equal(this.result.exitCode, expected, this.result.stderr || this.result.stdout);
});

Then('the notice is included in Codex SessionStart output', function (this: AutoUpgradeCodexWorld) {
  const output = JSON.parse(this.result.stdout) as { systemMessage?: string };
  assert.match(output.systemMessage ?? '', /v2\.0\.0 available/);
  assert.equal(this.result.stderr, '');
});
