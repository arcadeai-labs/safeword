import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

import { defineConfig } from 'tsup';

const GIT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

let buildCommit = 'development-source';
try {
  buildCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  }).trim();
} catch {
  // Source archives build cleanly outside Git checkouts.
}

export default defineConfig({
  entry: [
    'src/cli.ts',
    'src/index.ts',
    'src/opencode/dispatcher.ts',
    'src/presets/typescript/index.ts',
  ],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'node18',
  shims: false,
  noExternal: ['smol-toml', 'prettier/plugins/markdown'],
  skipNodeModulesBundle: true,
  define: {
    __SAFEWORD_ISOLATED_GRADER_BINDING__: 'undefined',
    __SAFEWORD_BUILD_COMMIT__: JSON.stringify(buildCommit),
  },
  onSuccess() {
    for (const directory of ['dist/grok-core', 'dist/grok-extension'])
      rmSync(directory, { recursive: true, force: true });
    execFileSync('bun', ['scripts/build-antigravity-runtime.ts'], { stdio: 'inherit' });
    execFileSync(
      'bun',
      [
        'scripts/generate-cursor-plugin.ts',
        '--grok-cli',
        '--output',
        'dist/grok-extension',
        '--core-output',
        'dist/grok-core',
      ],
      { stdio: 'inherit' },
    );
    execFileSync('bun', ['scripts/build-opencode-dispatcher.ts'], { stdio: 'inherit' });
    rmSync('dist/opencode/dispatcher.js.map', { force: true });
    return Promise.resolve();
  },
});
