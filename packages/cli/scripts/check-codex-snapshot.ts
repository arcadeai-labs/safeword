import { execFileSync } from 'node:child_process';
import path from 'node:path';

import marketplace from '../../../.agents/plugins/marketplace.json' with { type: 'json' };
import { assertCodexPluginCatalogue } from '../src/codex-plugin/catalogue.js';
import { VERSION } from '../src/version.js';
import { buildCodexCandidate, candidateDirectory } from './lib/plugin-candidate.js';
import { snapshotMode } from './lib/plugin-snapshot.js';

const cli = path.resolve(import.meta.dirname, '..');
const repo = path.resolve(cli, '../..');
const mode = snapshotMode(repo, process.env.SAFEWORD_SNAPSHOT_BASE || 'HEAD');
const listing = marketplace.plugins.find(plugin => plugin.name === 'safeword');
const shipped = path.join(cli, 'codex-plugin');
if (listing?.source.source !== 'local' || path.resolve(repo, listing.source.path) !== shipped)
  throw new Error('Codex marketplace must install the packaged Safeword plugin.');

if (mode === 'release') {
  execFileSync('bun', ['scripts/generate-codex-plugin.ts', '--check'], {
    cwd: cli,
    stdio: 'inherit',
  });
}
const plugin = mode === 'release' ? shipped : buildCodexCandidate(candidateDirectory());
assertCodexPluginCatalogue(path.join(cli, 'templates/skills'), plugin, VERSION);
const runtime = execFileSync('bun', ['--no-env-file', 'runtime/cli.js', '--version'], {
  cwd: plugin,
  encoding: 'utf8',
}).trim();
if (runtime !== VERSION) throw new Error(`Codex runtime reports ${runtime}, expected ${VERSION}`);
console.log(`Codex ${mode} current at ${VERSION}.`);
