import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import { parseArgs } from 'node:util';

import rootPackage from '../../../package.json' with { type: 'json' };
import { cursorPluginHookManifest, grokCliHookManifest } from '../src/cursor-plugin/bindings.js';
import { writePortableCoreCatalogue } from '../src/host-contract/portable-core.js';
import { generateOwnedPathsModule } from '../src/owned-paths.js';
import { CURSOR_PLUGIN_LAYOUT, PORTABLE_PLUGIN_LAYOUT, SAFEWORD_SCHEMA } from '../src/schema.js';
import { VERSION } from '../src/version.js';
import { generateTestingCore } from './generate-testing-core.js';
import { buildPluginCliBundle, normalizePluginCliBundle } from './lib/build-plugin-cli-bundle.js';
import { publishFreshDirectory } from './lib/publish-fresh-directory.js';

const packageRoot = nodePath.resolve(import.meta.dirname, '..');
const { values } = parseArgs({
  options: {
    'core-output': { type: 'string' },
    output: { type: 'string' },
    'grok-cli': { type: 'boolean', default: false },
  },
  strict: true,
});
if (!values.output) throw new Error('Use --output <fresh plugin directory>');
generateTestingCore();
await publishFreshDirectory(nodePath.resolve(values.output), async output => {
  for (const relative of ['.cursor-plugin', 'hooks', 'runtime'])
    mkdirSync(nodePath.join(output, relative), { recursive: true });
  const writeJson = (relative: string, value: unknown): void => {
    writeFileSync(nodePath.join(output, relative), `${JSON.stringify(value, undefined, 2)}\n`);
  };
  writeJson(CURSOR_PLUGIN_LAYOUT.manifest, {
    name: 'safeword-cursor',
    version: VERSION,
    hooks: `./${CURSOR_PLUGIN_LAYOUT.hooks}`,
  });
  const manifest = values['grok-cli'] ? grokCliHookManifest() : cursorPluginHookManifest();
  writeFileSync(nodePath.join(output, CURSOR_PLUGIN_LAYOUT.hooks), manifest);
  writeJson('package.json', {
    name: 'safeword-cursor-plugin',
    version: VERSION,
    type: 'module',
  });
  cpSync(
    nodePath.join(packageRoot, 'templates'),
    nodePath.join(output, CURSOR_PLUGIN_LAYOUT.templates),
    { recursive: true },
  );
  writeFileSync(
    nodePath.join(output, CURSOR_PLUGIN_LAYOUT.templates, 'hooks/lib/owned-paths.ts'),
    generateOwnedPathsModule(SAFEWORD_SCHEMA),
  );
  const cli = await buildPluginCliBundle(packageRoot, rootPackage.packageManager, 'Cursor');
  writeFileSync(nodePath.join(output, CURSOR_PLUGIN_LAYOUT.runtime), cli);
  if (values['core-output']) {
    await publishFreshDirectory(nodePath.resolve(values['core-output']), core => {
      writePortableCoreCatalogue(nodePath.join(packageRoot, 'templates'), core, VERSION);
      const runtime = nodePath.join(core, PORTABLE_PLUGIN_LAYOUT.runtime);
      mkdirSync(nodePath.dirname(runtime), { recursive: true });
      writeFileSync(runtime, cli);
      return Promise.resolve();
    });
  }
  // @ts-expect-error -- this generator executes under pinned Bun.
  const dispatcher = await Bun.build({
    entrypoints: [nodePath.join(packageRoot, 'src/cursor-plugin/dispatch.ts')],
    target: 'bun',
    format: 'esm',
    splitting: false,
    write: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify('development'),
      GROK_CLI: JSON.stringify(values['grok-cli']),
    },
  });
  if (!dispatcher.success || dispatcher.outputs.length !== 1)
    throw new Error('Cursor dispatcher bundle failed');
  writeFileSync(
    nodePath.join(output, CURSOR_PLUGIN_LAYOUT.dispatcher),
    normalizePluginCliBundle(await dispatcher.outputs[0].text()),
  );
});
