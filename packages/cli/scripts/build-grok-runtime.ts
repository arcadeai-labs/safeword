import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import rootPackage from '../../../package.json' with { type: 'json' };
import { CURSOR_PLUGIN_LAYOUT } from '../src/schema.js';
import { generateTestingCore } from './generate-testing-core.js';
import { buildPluginCliBundle, normalizePluginCliBundle } from './lib/build-plugin-cli-bundle.js';

const packageRoot = nodePath.resolve(import.meta.dirname, '..');
generateTestingCore();
const output = nodePath.join(packageRoot, 'dist/grok-runtime');
mkdirSync(output, { recursive: true });
const cli = await buildPluginCliBundle(packageRoot, rootPackage.packageManager, 'Cursor');
writeFileSync(nodePath.join(output, nodePath.basename(CURSOR_PLUGIN_LAYOUT.runtime)), cli);
// @ts-expect-error -- this generator executes under pinned Bun.
const dispatcher = await Bun.build({
  entrypoints: [nodePath.join(packageRoot, 'src/cursor-plugin/dispatch.ts')],
  target: 'bun',
  format: 'esm',
  splitting: false,
  write: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('development'),
    GROK_CLI: JSON.stringify(true),
  },
});
if (!dispatcher.success || dispatcher.outputs.length !== 1)
  throw new Error('Grok Build dispatcher bundle failed');
writeFileSync(
  nodePath.join(output, nodePath.basename(CURSOR_PLUGIN_LAYOUT.dispatcher)),
  normalizePluginCliBundle(await dispatcher.outputs[0].text()),
);
