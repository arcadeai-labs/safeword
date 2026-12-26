// Exhaustive check that two checkout spellings share a lock iff they are the same directory
// (device + inode). Usage: node lock-key-enumeration.mjs <test-lock-config.mjs> <scratch-dir> [faulty]
// `faulty` uses the raw spelling as the key, as a control that the oracle detects splits.
import { mkdirSync, symlinkSync, statSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , configPath, root, mode] = process.argv;
const { defaultLockDirectory } = await import(pathToFileURL(path.resolve(configPath)));
const base = mkdtempSync(path.join(root, 'Case-'));
const dirs = ['wt-a', 'wt b', 'wt-ü', 'nested/wt-c'];
for (const d of dirs) mkdirSync(path.join(base, d), { recursive: true });
symlinkSync(path.join(base, 'wt-a'), path.join(base, 'link-a'));
symlinkSync(base, path.join(base, 'link-base'));
symlinkSync(path.join(base, 'link-a'), path.join(base, 'link-link-a'));
// every runner-reachable spelling: path.resolve output (as the runner computes it), symlinks, case variants
const spellings = [];
for (const d of dirs) {
  const p = path.join(base, d);
  spellings.push(p, path.resolve(p, 'packages', 'cli', '..', '..'), path.join(base, 'link-base', d));
  const upper = path.join(path.dirname(p), path.basename(p).toUpperCase());
  spellings.push(upper);
  spellings.push(path.resolve(p + '/'));
}
spellings.push(path.join(base, 'link-a'), path.join(base, 'link-link-a'), path.join(base, 'link-base', 'link-a'));
const valid = spellings.filter(s => { try { statSync(s); return true; } catch { return false; } });
// identity oracle independent of realpath strings: device+inode
const id = s => { const st = statSync(s); return `${st.dev}:${st.ino}`; };
const lock = s => mode === 'faulty' ? s : defaultLockDirectory('/tmp', path.resolve(s));
let pairs = 0, falseSplit = [], falseShare = [];
for (const a of valid) for (const b of valid) {
  pairs++;
  const same = id(a) === id(b), shared = lock(a) === lock(b);
  if (same && !shared) falseSplit.push([a.slice(base.length), b.slice(base.length)]);
  if (!same && shared) falseShare.push([a.slice(base.length), b.slice(base.length)]);
}
console.log(JSON.stringify({ mode: mode ?? 'real', spellings: valid.length, pairs, falseSplit: falseSplit.length, falseShare: falseShare.length, exampleSplit: falseSplit.slice(0, 3) }));
