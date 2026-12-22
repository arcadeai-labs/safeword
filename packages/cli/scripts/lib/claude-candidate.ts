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
export function buildCandidate(directory: string): string {
  const root = path.join(directory, 'plugin');
  if (existsSync(root)) return root;
  const staging = mkdtempSync(path.join(directory, 'building-'));
  copyFileSync(path.join(cli, '../../plugin/README.md'), path.join(staging, 'README.md'));
  execFileSync('bun', ['scripts/generate-claude-plugin.ts', '--candidate'], {
    cwd: cli,
    env: { ...process.env, SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT: staging },
  });
  try {
    renameSync(staging, root);
  } catch (error) {
    if (!existsSync(root)) throw error;
    rmSync(staging, { recursive: true, force: true });
  }
  return root;
}

export function candidateEnvironment(plugin: string) {
  return { SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT: plugin, SAFEWORD_CLAUDE_PLUGIN_ROOT: plugin };
}
