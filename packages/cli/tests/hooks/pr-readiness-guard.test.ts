/**
 * Unit contract for local pull-request readiness command classification.
 *
 * The hard gate runs only for commands that can leave a pull request Ready.
 * Draft creation and `ready --undo` deliberately remain available so agents
 * can collect evidence or move a pull request back to Draft.
 */

import { describe, expect, it } from 'vitest';

import {
  classifyPrReadinessCommand,
  prReadinessTargets,
} from '../../templates/hooks/lib/pr-readiness-guard.js';

describe('classifyPrReadinessCommand', () => {
  it.each([
    ['gh pr ready', 'ready promotion'],
    ['/opt/homebrew/bin/gh pr ready 42', 'absolute GitHub CLI path'],
    ['gh -R ArcadeAI/safeword pr ready', 'repository flag before subcommands'],
    ['gh -RArcadeAI/safeword pr ready', 'attached short repository flag'],
    ['gh --repo=ArcadeAI/safeword pr ready', 'attached repository flag before subcommands'],
    ['gh pr -R ArcadeAI/safeword ready', 'repository flag between subcommands'],
    ['/usr/bin/env gh pr ready --repo ArcadeAI/safeword', 'environment prefix'],
    ['cd packages/cli && gh pr ready', 'compound command'],
    ['(cd packages/cli && gh pr ready)', 'subshell'],
    ['gh pr create --title change', 'ready-by-default creation'],
    ['gh pr ready --undo=false', 'return to Draft turned off'],
    ['gh pr new --fill', 'documented create alias'],
    ['command gh pr create --fill', 'command prefix'],
    ['gh pr create --title "--draft" --fill', 'Draft-looking option value'],
    ['gh pr create -Bd', 'value-bearing short flag whose value looks like Draft'],
    ['gh pr create -Rdev/repo --fill', 'attached repository whose name looks like Draft'],
    ['gh pr create -fRdev/repo', 'repository attached to a combined short flag'],
    ['gh pr create -R -d --fill', 'repository value that looks like Draft'],
    ['gh pr create --attach --draft --fill', 'attachment value that looks like Draft'],
    ['gh pr create --recover -d', 'recovery value that looks like Draft'],
    ['gh pr create -d=false --fill', 'Draft flag turned off'],
    ['gh pr create --draft --fill && gh pr ready', 'Ready wins across chained segments'],
  ])('classifies %s as Ready-making (%s)', (command, _shape) => {
    expect(classifyPrReadinessCommand(command)).toBe('ready');
  });

  it.each([
    ['gh pr create --draft', 'Draft flag'],
    ['gh pr new --draft', 'Draft flag on documented create alias'],
    ['gh pr -R ArcadeAI/safeword create --draft', 'Draft creation with repository flag'],
    ['gh pr create -d --fill', 'short Draft flag'],
    ['gh pr create -dF body.md', 'combined Draft and body-file flags'],
    ['gh pr create -fd', 'combined fill and Draft flags'],
    ['gh pr create --title "> quoted" --draft', 'quoted redirection in an option value'],
    ['gh pr create >log --draft', 'redirection before the Draft flag'],
    ['gh pr create -Rdev/repo -d', 'Draft flag after an attached repository'],
    ['gh pr ready --undo', 'return to Draft'],
    ['gh pr ready --undo=true', 'return to Draft with a flag value'],
  ])('classifies %s as Draft-safe (%s)', (command, _shape) => {
    expect(classifyPrReadinessCommand(command)).toBe('draft');
  });

  it.each([
    ['gh pr view', 'read-only GitHub CLI command'],
    ['gh issue create', 'different GitHub resource'],
    ["printf '%s' 'gh pr ready'", 'quoted mention'],
    ['echo ready && git status', 'unrelated compound command'],
  ])('classifies %s as unrelated (%s)', (command, _shape) => {
    expect(classifyPrReadinessCommand(command)).toBe('other');
  });
});

describe('prReadinessTargets', () => {
  it.each([
    ['gh pr ready', 'no target named'],
    ['cd "$WORKTREE" && gh pr ready', 'computed cd target'],
    ['cd ~/other && gh pr ready', 'home-relative cd target'],
    ['cd /repo/wt | cat; gh pr ready', 'cd feeding a pipe'],
    ['printf x | cd /repo/wt; gh pr ready', 'cd reading a pipe'],
    ['cd /repo/wt && sleep 1 & gh pr ready', 'cd in a background job'],
    ['( cd /repo/wt; true ); gh pr ready', 'cd in a subshell'],
    ['( ( cd /tmp; true ); cd /repo/wt ); gh pr ready', 'cd in nested subshells'],
    ['( echo $(pwd); cd /repo/wt ); gh pr ready', 'cd in a subshell after a substitution'],
    ['cd /repo/wt || gh pr ready', 'cd that failed'],
    ['( cd /repo/wt; true) && sleep 1 & gh pr ready', 'cd in a background subshell'],
  ])('keeps the shell cwd for %s (%s)', (command, _shape) => {
    expect(prReadinessTargets(command, '/repo/launch')).toMatchObject([
      { directory: '/repo/launch' },
    ]);
  });

  it.each([
    'false || cd /repo/wt; gh pr ready',
    'true || cd /repo/wt; gh pr ready',
    'false && cd /repo/wt; gh pr ready',
    'cd /repo/wt || true; gh pr ready',
    'test -d x && ( exit 1 ) && cd /repo/wt; gh pr ready',
  ])('judges both checkouts when %s may or may not change directory', command => {
    const directories = prReadinessTargets(command, '/repo/launch').map(t => t.directory);
    expect(new Set(directories)).toEqual(new Set(['/repo/launch', '/repo/wt']));
  });

  it.each([
    'cd ../wt && gh pr ready',
    'cd ../wt || exit 1; gh pr ready',
    'cd ../wt && gh pr ready | cat',
    '( cd ../wt && gh pr ready )',
    'true | ( cd ../wt; gh pr ready )',
    'true; ( ( cd ../wt; gh pr ready ) )',
    '(cd ../wt && gh pr ready)',
    'cd ../wt && ( cd /tmp ) && gh pr ready',
    'cd ../wt && gh pr ready && cd "$OLDPWD"',
    'cd ../wt && cd /tmp | cat; gh pr ready',
    'cd ../wt; cd /tmp && sleep 1 & gh pr ready',
    'env -C ../wt gh pr ready',
    'cd ../wt >/dev/null && gh pr ready',
    'cd ../wt 2> /dev/null && gh pr ready',
    'cd >"my log" ../wt && gh pr ready',
    '(cd ../wt &>/dev/null; gh pr ready 2>&1)',
    'cd -- ../wt && gh pr ready',
    'cd -P ../wt && gh pr ready',
    'env -C ../wt env -C . gh pr ready',
    'test -d ../wt && cd ../wt && gh pr ready',
    'cd ../wt && make; gh pr ready',
    'cd ../wt && make || exit 1; gh pr ready',
    'make || exit 1; cd ../wt; gh pr ready',
    '( false && cd /tmp ); cd ../wt; gh pr ready',
    'env -C../wt gh pr ready',
    'env --chdir=/repo/wt gh pr ready',
    'cd /repo && env --chdir wt A=1 gh pr ready',
  ])('follows only the literal directory change that applies in %s', command => {
    expect(prReadinessTargets(command, '/repo/launch')).toMatchObject([{ directory: '/repo/wt' }]);
  });
});
