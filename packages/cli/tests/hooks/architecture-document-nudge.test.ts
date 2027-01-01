import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  architectureDocumentNudge,
  architectureDocumentNudgeForProject,
  architectureDocumentNudgeText,
  extractStructuralUnits,
} from '../../templates/hooks/lib/architecture-document-nudge.js';

describe('extractStructuralUnits', () => {
  it('extracts workspace packages and top-level modules consistently', () => {
    expect(
      extractStructuralUnits([
        'README.md',
        'src/commands/install.ts',
        'src/cli.ts',
        'packages/cli/package.json',
        'packages/cli/src/reconcile.ts',
        'packages/cli/src/review/coordinator.ts',
        'packages/website/package.json',
        'cmd/server/main.go',
      ]),
    ).toEqual([
      'cmd/server',
      'packages/cli',
      'packages/cli/src/reconcile',
      'packages/cli/src/review',
      'packages/website',
      'src/cli',
      'src/commands',
    ]);
  });
});

describe('architectureDocumentNudge (pure decision)', () => {
  it('nudges when top-level units changed and narrative exists without diff edits', () => {
    expect(
      architectureDocumentNudge({
        narrativeExists: true,
        narrativeDisplayPath: 'ARCHITECTURE.md',
        baseUnits: ['src/core'],
        currentUnits: ['src/core', 'src/new-module'],
      }),
    ).toBe(architectureDocumentNudgeText('ARCHITECTURE.md'));
  });

  it('stays silent when narrative was already updated in the branch diff', () => {
    expect(
      architectureDocumentNudge({
        narrativeExists: true,
        narrativeDisplayPath: 'ARCHITECTURE.md',
        narrativeTouchedInDiff: true,
        baseUnits: ['src/core'],
        currentUnits: ['src/core', 'src/new-module'],
      }),
    ).toBeNull();
  });

  it('stays silent when structural units are unchanged or narrative is absent', () => {
    expect(
      architectureDocumentNudge({
        narrativeExists: true,
        narrativeDisplayPath: 'ARCHITECTURE.md',
        baseUnits: ['src/core'],
        currentUnits: ['src/core'],
      }),
    ).toBeNull();

    expect(
      architectureDocumentNudge({
        narrativeExists: false,
        narrativeDisplayPath: 'ARCHITECTURE.md',
        baseUnits: ['src/core'],
        currentUnits: ['src/core', 'src/new-module'],
      }),
    ).toBeNull();
  });
});

describe('architectureDocumentNudgeForProject (git-backed)', () => {
  const created: string[] = [];

  function git(cwd: string, ...args: string[]): void {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
  }

  function repoWithBaseline(
    options: {
      architectureMd?: boolean;
      narrativePath?: string;
      rawConfig?: string;
    } = {},
  ): string {
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'arch-drift-'));
    created.push(dir);
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'config', 'user.email', 'test@example.com');
    git(dir, 'config', 'user.name', 'Test');
    if (options.architectureMd !== false) {
      writeFileSync(nodePath.join(dir, 'ARCHITECTURE.md'), '# Architecture\n');
    }
    if (options.narrativePath !== undefined) {
      const absolute = nodePath.join(dir, options.narrativePath);
      mkdirSync(nodePath.dirname(absolute), { recursive: true });
      writeFileSync(absolute, '# Relocated Architecture\n');
    }
    if (options.rawConfig !== undefined) {
      mkdirSync(nodePath.join(dir, '.safeword'), { recursive: true });
      writeFileSync(nodePath.join(dir, '.safeword', 'config.json'), options.rawConfig);
    }
    mkdirSync(nodePath.join(dir, 'src', 'existing'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'existing', 'index.ts'), 'export const x = 1;\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'baseline');
    git(dir, 'checkout', '-q', '-b', 'feature');
    git(dir, 'branch', '--set-upstream-to=main', 'feature');
    return dir;
  }

  afterEach(() => {
    for (const directory of created.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  it('new/removed module → structural units moved vs base → nudges, naming ARCHITECTURE.md', () => {
    const dir = repoWithBaseline();
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');

    expect(architectureDocumentNudgeForProject(dir)).toBe(
      architectureDocumentNudgeText('ARCHITECTURE.md'),
    );
  });

  it('does not nudge when adding a file inside an existing module or editing ARCHITECTURE.md', () => {
    const dir = repoWithBaseline();
    writeFileSync(nodePath.join(dir, 'src', 'existing', 'extra.ts'), 'export const z = 3;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBeNull();

    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    writeFileSync(nodePath.join(dir, 'ARCHITECTURE.md'), '# Architecture\n\nAdded `src/added`.\n');
    expect(architectureDocumentNudgeForProject(dir)).toBeNull();
  });

  it('configured non-root narrative → nudges on movement, naming the configured path', () => {
    const configured = repoWithBaseline({
      architectureMd: false,
      narrativePath: 'docs/agents/architecture.md',
      rawConfig: JSON.stringify({ paths: { architecture: 'docs/agents/architecture.md' } }),
    });
    mkdirSync(nodePath.join(configured, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(configured, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(configured)).toBe(
      architectureDocumentNudgeText('docs/agents/architecture.md'),
    );
  });

  it('configured decision-record directory → counts as a narrative, nudges on movement', () => {
    const dir = repoWithBaseline({
      architectureMd: false,
      narrativePath: 'docs/adr/0001-init.md',
      rawConfig: JSON.stringify({ paths: { architecture: 'docs/adr' } }),
    });
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBe(
      architectureDocumentNudgeText('docs/adr'),
    );
  });

  it('configured target missing, no root file → no nudge', () => {
    const dir = repoWithBaseline({
      architectureMd: false,
      rawConfig: JSON.stringify({ paths: { architecture: 'docs/missing.md' } }),
    });
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBeNull();
  });

  it('explicit configuration wins over a present root file even when its target is missing', () => {
    const missingTarget = repoWithBaseline({
      architectureMd: true,
      rawConfig: JSON.stringify({ paths: { architecture: 'docs/missing.md' } }),
    });
    mkdirSync(nodePath.join(missingTarget, 'src', 'added'), { recursive: true });
    writeFileSync(
      nodePath.join(missingTarget, 'src', 'added', 'index.ts'),
      'export const y = 2;\n',
    );
    expect(architectureDocumentNudgeForProject(missingTarget)).toBeNull();
  });

  it('no narrative anywhere → no nudge (audit create-from-template path owns it)', () => {
    const dir = repoWithBaseline({ architectureMd: false });
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBeNull();
  });

  it('unchanged structural shape stays silent even with a configured narrative', () => {
    const dir = repoWithBaseline({
      architectureMd: false,
      narrativePath: 'docs/agents/architecture.md',
      rawConfig: JSON.stringify({ paths: { architecture: 'docs/agents/architecture.md' } }),
    });
    expect(architectureDocumentNudgeForProject(dir)).toBeNull();
  });

  it('unparseable config falls back to the root ARCHITECTURE.md', () => {
    const dir = repoWithBaseline({
      architectureMd: true,
      rawConfig: '{not-valid-json',
    });
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBe(
      architectureDocumentNudgeText('ARCHITECTURE.md'),
    );
  });

  it('empty-string paths.architecture behaves as unconfigured (root fallback)', () => {
    const dir = repoWithBaseline({
      architectureMd: true,
      rawConfig: JSON.stringify({ paths: { architecture: '' } }),
    });
    mkdirSync(nodePath.join(dir, 'src', 'added'), { recursive: true });
    writeFileSync(nodePath.join(dir, 'src', 'added', 'index.ts'), 'export const y = 2;\n');
    expect(architectureDocumentNudgeForProject(dir)).toBe(
      architectureDocumentNudgeText('ARCHITECTURE.md'),
    );
  });

  it('names the resolved narrative in the advisory text', () => {
    expect(architectureDocumentNudgeText('docs/agents/architecture.md')).toContain(
      'docs/agents/architecture.md',
    );
  });
});
