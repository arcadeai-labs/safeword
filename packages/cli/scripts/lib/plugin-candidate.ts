import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const cli = path.resolve(import.meta.dirname, '../..');

export function candidateDirectory(): string {
  const prefix = path.join(tmpdir(), 'safeword-candidate-');
  const directory = realpathSync(mkdtempSync(prefix));
  process.once('exit', () => {
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}

/** Publish only complete builds. Parallel Vitest forks may race to build the same candidate. */
function publishCandidate(
  directory: string,
  name: string,
  build: (staging: string) => string,
): string {
  const root = path.join(directory, name);
  if (existsSync(root)) return root;
  const staging = mkdtempSync(path.join(directory, 'building-'));
  const generated = build(staging);
  try {
    renameSync(generated, root);
  } catch (error) {
    if (!existsSync(root)) throw error;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return root;
}

export function candidateEnvironment(plugin: string) {
  return { SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT: plugin, SAFEWORD_CLAUDE_PLUGIN_ROOT: plugin };
}

export function buildCandidate(directory: string): string {
  return publishCandidate(directory, 'plugin', staging => {
    copyFileSync(path.join(cli, '../../plugin/README.md'), path.join(staging, 'README.md'));
    execFileSync('bun', ['scripts/generate-claude-plugin.ts', '--candidate'], {
      cwd: cli,
      env: { ...process.env, SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT: staging },
    });
    return staging;
  });
}

export function buildCodexCandidate(directory: string, packageRoot = cli): string {
  return publishCandidate(directory, 'codex-plugin', staging => {
    const output = path.join(staging, 'codex-plugin');
    execFileSync('bun', ['scripts/generate-codex-plugin.ts', '--candidate', output], {
      cwd: packageRoot,
    });
    return output;
  });
}
