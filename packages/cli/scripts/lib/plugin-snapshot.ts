import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const manifest = 'packages/cli/package.json';

function version(content: string): string {
  const parsed = JSON.parse(content) as { version?: unknown };
  if (typeof parsed.version !== 'string' || !parsed.version) throw new Error('Missing CLI version');
  return parsed.version;
}

/** Compare the tested merge tree with its base, even on a clean Actions checkout. */
export function snapshotMode(root: string, base: string): 'release' | 'candidate' {
  if (base !== 'HEAD' && !/^[a-f0-9]{40}$/u.test(base)) throw new Error('Invalid snapshot base');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  const current = version(readFileSync(path.join(root, manifest), 'utf8'));
  if (version(git('show', `${base}:${manifest}`)) !== current) return 'release';

  const paths = ['plugin', ':(exclude)plugin/README.md', 'packages/cli/codex-plugin'];
  const unchanged = (ref: string) => !git('diff', '--name-only', ref, '--', ...paths);
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...paths);
  if (!untracked && unchanged(base)) return 'candidate';

  // An older PR can land generated edits after the snapshot rule takes effect.
  // Permit only an exact restore from a release already in the base's history.
  const tag = `refs/tags/v${current}`;
  const requirement = `Generated marketplace plugin edits require a CLI version bump or an exact restore from ${tag}.`;
  if (untracked) throw new Error(`${requirement} Found untracked files in a marketplace plugin.`);
  try {
    git('check-ref-format', tag);
    git('merge-base', '--is-ancestor', tag, base);
    if (version(git('show', `${tag}:${manifest}`)) === current && unchanged(tag)) {
      return 'candidate';
    }
  } catch (error) {
    throw new Error(`${requirement} Could not verify the tag in the base history.`, {
      cause: error,
    });
  }
  throw new Error(requirement);
}
