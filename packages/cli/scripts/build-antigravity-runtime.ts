import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import rootPackage from '../../../package.json' with { type: 'json' };
import { renderAntigravityAssets } from '../src/antigravity/profile.js';
import { PORTABLE_PLUGIN_LAYOUT } from '../src/schema.js';
import { buildPluginCliBundle } from './lib/build-plugin-cli-bundle.js';
import { planningAuthorCopies } from './lib/planning-author-copies.js';

// Bind the installed references at build time. Only the standalone runtime ships in dist.
const root = nodePath.resolve(import.meta.dirname, '..');
const assets = mkdtempSync(nodePath.join(tmpdir(), 'safeword-antigravity-'));
try {
  renderAntigravityAssets(assets);
  const planningCopies = planningAuthorCopies(assets, 'antigravity');
  const cli = await buildPluginCliBundle(
    root,
    rootPackage.packageManager,
    'Antigravity',
    undefined,
    { planningCopies },
  );
  const runtime = nodePath.join(root, 'dist', PORTABLE_PLUGIN_LAYOUT.runtime);
  mkdirSync(nodePath.dirname(runtime), { recursive: true });
  writeFileSync(runtime, cli);
} finally {
  rmSync(assets, { recursive: true, force: true });
}
