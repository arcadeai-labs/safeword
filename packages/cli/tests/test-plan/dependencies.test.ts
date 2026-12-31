import { execFileSync } from 'node:child_process';
import { rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { checkTestDependencies } from '../../src/test-plan/dependencies.js';
import { createTemporaryDirectory, removeTemporaryDirectory, writeTestFile } from '../helpers.js';

const fixture = { root: '' };
const dependencies = { widget: '^1.0.0' };
const manifest = 'node_modules/widget/package.json';

function write(file: string, value: unknown) {
  writeTestFile(fixture.root, file, typeof value === 'string' ? value : JSON.stringify(value));
}

function check(runner: string, language: 'javascript' | 'python' = 'javascript') {
  return checkTestDependencies(fixture.root, [
    { language, cwd: fixture.root, runner, command: 'test', available: true },
  ]);
}

beforeEach(() => {
  fixture.root = createTemporaryDirectory();
  write('package.json', { name: 'app', dependencies });
  write(manifest, { name: 'widget', version: '1.2.0' });
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTemporaryDirectory(fixture.root);
});

it('leaves a non-JavaScript lane alone even alongside an uninstalled JS project', () => {
  expect(check('pytest', 'python')).toBeUndefined();
});

const pnpm = {
  lockfileVersion: '9.0',
  importers: {
    '.': { dependencies: { widget: { specifier: '^1.0.0', version: '1.2.0(peer@1.0.0)' } } },
  },
  packages: { 'widget@1.2.0': { resolution: { integrity: 'fixture' } } },
};

it.each([
  {
    runner: 'pnpm',
    lock: 'pnpm-lock.yaml',
    content: pnpm,
    inventory: 'node_modules/.pnpm/lock.yaml',
    receipt: pnpm,
    command: 'pnpm install --frozen-lockfile',
  },
  {
    runner: 'yarn',
    lock: 'yarn.lock',
    content:
      '# yarn lockfile v1\n\n"widget@^1.0.0", widget@latest:\n  version "1.2.0"\n  resolved "fixture-url"\n',
    inventory: 'node_modules/.yarn-integrity',
    receipt: {
      lockfileEntries: { 'widget@^1.0.0': 'fixture-url', 'widget@latest': 'fixture-url' },
    },
    command: 'yarn install --frozen-lockfile',
  },
  {
    runner: 'yarn',
    lock: 'yarn.lock',
    content: {
      __metadata: { version: 8 },
      'widget@npm:^1.0.0': { version: '1.2.0', resolution: 'widget@npm:1.2.0' },
    },
    inventory: 'node_modules/.yarn-state.yml',
    receipt: { 'widget@npm:1.2.0': { locations: ['node_modules/widget'] } },
    command: 'yarn install --immutable',
  },
])(
  'checks $inventory, the selected version and the manifest against $lock',
  ({ runner, lock, content, inventory, receipt, command }) => {
    write(lock, content);
    write(inventory, receipt);
    expect(check(runner)).toHaveProperty('key');
    write('package.json', { dependencies: { widget: '^2.0.0' } });
    expect(check(runner)).toEqual({ error: expect.stringContaining(command) });
    write('package.json', { dependencies });
    write(manifest, { name: 'widget', version: '1.1.0' });
    expect(check(runner)).toEqual({ error: expect.stringContaining(command) });
    write(manifest, { name: 'widget', version: '1.2.0' });
    rmSync(path.join(fixture.root, inventory));
    expect(check(runner)).toEqual({ error: expect.stringContaining(command) });
  },
);

it('rejects unknown, malformed or binary Bun lock evidence', () => {
  write('bun.lockb', 'binary');
  expect(check('bun')).toHaveProperty('error');
  write('bun.lock', '{');
  expect(check('bun')).toHaveProperty('error');
});

it.each(['lockfile', 'installed'])('refuses indirect npm drift in the %s alone', change => {
  const widget = { version: '1.2.0', dependencies: { child: '^2.0.0' } };
  const child = { version: '2.1.0' };
  const packages = { 'node_modules/widget': widget, 'node_modules/child': child };
  write(manifest, { name: 'widget', ...widget });
  write('node_modules/child/package.json', { name: 'child', ...child });
  write('node_modules/.package-lock.json', { packages });
  write('package-lock.json', { packages: { '': { dependencies }, ...packages } });
  expect(check('npm')).toHaveProperty('key');
  child.version = '2.2.0';
  if (change === 'lockfile')
    write('package-lock.json', { packages: { '': { dependencies }, ...packages } });
  else write('node_modules/child/package.json', { name: 'child', ...child });
  expect(check('npm')).toEqual({ error: expect.stringContaining('npm ci') });
});

it('requires Node to resolve the recorded hoisted npm dependency or a recorded nested version', () => {
  const widget = { version: '1.2.0', dependencies: { child: '^2' } };
  const child = { version: '2.1.0' };
  const packages = { 'node_modules/widget': widget, 'node_modules/child': child };
  const provision = (inventory: object) => {
    write('node_modules/.package-lock.json', { packages: inventory });
    write('package-lock.json', { packages: { '': { dependencies }, ...inventory } });
  };
  write(manifest, { name: 'widget', ...widget });
  write('node_modules/child/package.json', { name: 'child', ...child });
  provision(packages);
  expect(check('npm')).toHaveProperty('key');
  write('package.json', { dependencies, overrides: { child: '2.0.0' } });
  expect(check('npm')).toHaveProperty('error');
  write('package.json', {
    dependencies,
    overrides: { child: '2.0.0', widget: { child: '2.1.0' } },
  });
  expect(check('npm')).toHaveProperty('key');
  write('package.json', { dependencies });
  const nested = 'node_modules/widget/node_modules/child';
  write(`${nested}/package.json`, { name: 'child', version: '2.0.0' });
  expect(check('npm')).toHaveProperty('error');
  provision({ ...packages, [nested]: { version: '2.0.0' } });
  expect(check('npm')).toHaveProperty('key');
});

it.each(['pnpm', 'bun'])('checks used %s catalog entries against the lock', runner => {
  const app = { name: 'app', dependencies: { widget: 'catalog:tools' } };
  const catalogs = { tools: { widget: '^1.0.0' } };
  const configure = (widget: string) => {
    const settings = { catalogs: { tools: { widget, unused: '2.0.0' } } };
    if (runner === 'pnpm') write('pnpm-workspace.yaml', settings);
    else write('package.json', { ...app, workspaces: { packages: [], ...settings } });
  };
  write('package.json', app);
  if (runner === 'pnpm') {
    const locked = { specifier: '^1.0.0', version: '1.2.0' };
    const lock = {
      ...pnpm,
      catalogs: { tools: { widget: locked } },
      importers: { '.': { dependencies: { widget: { ...locked, specifier: 'catalog:tools' } } } },
    };
    write('pnpm-lock.yaml', lock);
    write('node_modules/.pnpm/lock.yaml', lock);
  } else {
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', path.join(fixture.root, 'cache'));
    write('cache/widget@1.2.0/package.json', { name: 'widget', version: '1.2.0' });
    write('bun.lock', {
      catalogs,
      workspaces: { '': app },
      packages: { widget: ['widget@1.2.0', '', {}] },
    });
  }
  configure('^1.0.0');
  expect(check(runner)).toHaveProperty('key');
  configure('^2.0.0');
  expect(check(runner)).toHaveProperty('error');
});

it('checks the pnpm local directory version against its source manifest', () => {
  const specifier = 'file:./local';
  const version = 'file:local';
  const lock = {
    importers: { '.': { dependencies: { widget: { specifier, version } } } },
    packages: { 'widget@file:local': { resolution: { directory: 'local', type: 'directory' } } },
  };
  write('package.json', { dependencies: { widget: specifier } });
  write('local/package.json', { name: 'widget', version: '1.2.0' });
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  expect(check('pnpm')).toHaveProperty('key');
  write(manifest, { name: 'widget', version: '1.1.0' });
  expect(check('pnpm')).toHaveProperty('error');
});

it('checks pnpm transitive resolutions even when the importer stays unchanged', () => {
  write('node_modules/.pnpm/lock.yaml', pnpm);
  write('pnpm-lock.yaml', { ...pnpm, packages: { ...pnpm.packages, 'child@2.0.0': {} } });
  expect(check('pnpm')).toHaveProperty('error');
});

it('names the unsupported Yarn layout instead of recommending another PnP install', () => {
  write('yarn.lock', { __metadata: { version: 8 } });
  write('.pnp.cjs', 'throw new Error("must not be loaded");');
  expect(check('yarn')).toEqual({ error: expect.stringContaining("Plug'n'Play") });
});

it('recognizes Yarn Classic workspace links missing from the registry inventory', () => {
  write('package.json', { workspaces: ['packages/*'], dependencies: { widget: '1.2.0' } });
  write('packages/widget/package.json', { name: 'widget', version: '1.2.0' });
  rmSync(path.join(fixture.root, 'node_modules/widget'), { recursive: true });
  symlinkSync(
    path.join(fixture.root, 'packages/widget'),
    path.join(fixture.root, 'node_modules/widget'),
    'dir',
  );
  write('yarn.lock', '# yarn lockfile v1\n');
  write('node_modules/.yarn-integrity', { lockfileEntries: {} });
  expect(check('yarn')).toHaveProperty('key');
  for (const spec of ['^1.0.0', 'workspace:^1.0.0', '~1.2.0']) {
    write('package.json', { workspaces: ['packages/*'], dependencies: { widget: spec } });
    expect(check('yarn')).toHaveProperty('key');
  }
  write('packages/widget/package.json', { name: 'widget', version: '2.0.0' });
  expect(check('yarn')).toHaveProperty('error');
  write('package.json', { workspaces: ['packages/*'], dependencies: { widget: 'workspace:*' } });
  write('packages/widget/package.json', { name: 'widget', private: true });
  expect(check('yarn')).toHaveProperty('key');
});

it('recognizes an offline Bun workspace and refuses a replaced local package', () => {
  write('package.json', {
    name: 'app',
    private: true,
    workspaces: ['packages/*'],
    dependencies: { widget: 'workspace:*', local: 'file:./local' },
  });
  write('packages/widget/package.json', { name: 'widget', version: '1.0.0' });
  write('local/package.json', { name: 'local', version: '1.0.0' });
  rmSync(path.join(fixture.root, 'node_modules'), { recursive: true });
  execFileSync('bun', ['install', '--offline', '--ignore-scripts'], {
    cwd: fixture.root,
    stdio: 'pipe',
  });
  expect(check('bun')).toHaveProperty('key');
  rmSync(path.join(fixture.root, 'node_modules/local'), { recursive: true });
  write('node_modules/local/package.json', { name: 'local', version: '0.1.0' });
  expect(check('bun')).toHaveProperty('error');
});

it('follows the locked children of a local Bun directory', () => {
  const local = { name: 'widget', version: '1.2.0' };
  const app = { name: 'app', dependencies: { widget: 'file:./local' } };
  write('package.json', app);
  write('local/package.json', { ...local, dependencies: { child: 'file:../child' } });
  write('child/package.json', { name: 'child', version: '2.0.0' });
  write('bun.lock', {
    workspaces: { '': app },
    packages: {
      widget: ['widget@file:local', { dependencies: { child: 'file:../child' } }],
      child: ['child@file:child', {}],
    },
  });
  write('node_modules/child/package.json', { name: 'child', version: '2.0.0' });
  expect(check('bun')).toHaveProperty('key');
  write('package.json', { ...app, overrides: { child: '3.0.0' } });
  expect(check('bun')).toHaveProperty('error');
  write('package.json', app);
  write('node_modules/child/package.json', { name: 'child', version: '1.0.0' });
  expect(check('bun')).toHaveProperty('error');
});

it.each(['dependencies', 'peerDependencies'])(
  'checks indirect Bun %s in the isolated store',
  group => {
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', path.join(fixture.root, 'empty-cache'));
    const lock = {
      workspaces: { '': { name: 'app', dependencies } },
      packages: {
        widget: ['widget@1.2.0', '', { [group]: { child: '^2' } }],
        child: ['child@2.0.0', '', {}],
      },
    };
    write('bun.lock', lock);
    write('node_modules/child/package.json', { name: 'child', version: '2.0.0' });
    expect(check('bun')).toHaveProperty('error');
    for (const [name, version] of [
      ['widget', '1.2.0'],
      ['child', '2.0.0'],
    ] as const) {
      const directory = `node_modules/.bun/${name}@${version}/node_modules/${name}`;
      write(`${directory}/package.json`, { name, version });
      const entry = path.join(fixture.root, 'node_modules', name);
      rmSync(entry, { recursive: true });
      symlinkSync(path.join(fixture.root, directory), entry, 'dir');
    }
    expect(check('bun')).toHaveProperty('key');
    write('node_modules/child/package.json', { name: 'child', version: '2.1.0' });
    expect(check('bun')).toHaveProperty('error');
  },
);

it('accepts the peer version supplied by a Bun parent instead of the hoisted version', () => {
  const app = { name: 'app', dependencies: { widget: 'file:./local' } };
  write('package.json', app);
  write('local/package.json', { name: 'widget', version: '1.2.0' });
  for (const name of ['provider', 'child']) {
    const pkg = { name, version: '2.0.0' };
    write(`${name}/package.json`, pkg);
    write(`node_modules/${name}/package.json`, pkg);
  }
  write('bun.lock', {
    workspaces: { '': app },
    packages: {
      widget: ['widget@file:local', { dependencies: { provider: '^2', child: '^2' } }],
      provider: ['provider@file:provider', { peerDependencies: { child: '^2' } }],
      'widget/child': ['child@file:child', {}],
      child: ['child@3.0.0', '', {}],
    },
  });
  expect(check('bun')).toHaveProperty('key');
  write('node_modules/child/package.json', { name: 'child', version: '3.0.0' });
  expect(check('bun')).toHaveProperty('error');
});

it.each(['pnpm', 'npm'])(
  'checks %s installed peers even when no other dependency is declared',
  runner => {
    const app = {
      peerDependencies: { ...dependencies, missing: '^2' },
      peerDependenciesMeta: { missing: { optional: true } },
    };
    write('package.json', app);
    if (runner === 'pnpm') {
      write('pnpm-lock.yaml', pnpm);
      write('node_modules/.pnpm/lock.yaml', pnpm);
    } else {
      const packages = { 'node_modules/widget': { version: '1.2.0' } };
      write('package-lock.json', { packages: { '': app, ...packages } });
      write('node_modules/.package-lock.json', { packages });
    }
    expect(check(runner)).toHaveProperty('key');
    write(manifest, { name: 'widget', version: '1.0.0' });
    expect(check(runner)).toHaveProperty('error');
  },
);

it('checks a pnpm workspace outside the conventional package folders', () => {
  write('pnpm-workspace.yaml', 'packages:\n  - "components/*"\n');
  write('components/site/package.json', { name: 'site', dependencies: { missing: '1.0.0' } });
  write('pnpm-lock.yaml', pnpm);
  write('node_modules/.pnpm/lock.yaml', pnpm);
  expect(check('pnpm')).toHaveProperty('error');
});

it('recognizes Yarn 4 file dependencies bound to their owning workspace', () => {
  write('package.json', { name: 'app', dependencies: { widget: 'file:./widget.tgz' } });
  const resolution =
    'widget@file:./widget.tgz#./widget.tgz::hash=fc72ae&locator=app%40workspace%3A.';
  write('yarn.lock', {
    __metadata: { version: 10 },
    'app@workspace:.': { version: '0.0.0-use.local', resolution: 'app@workspace:.' },
    'widget@file:./widget.tgz::locator=app%40workspace%3A.': { version: '1.2.0', resolution },
  });
  write('node_modules/.yarn-state.yml', { [resolution]: { locations: ['node_modules/widget'] } });
  expect(check('yarn')).toHaveProperty('key');
  write('package.json', { dependencies: { widget: 'file:./widget.tgz' } });
  expect(check('yarn')).toHaveProperty('key');
  write('package.json', { name: 'other', dependencies: { widget: 'file:./widget.tgz' } });
  expect(check('yarn')).toHaveProperty('error');
});

it('invalidates a pass when an ignored lockfile and indirect npm package change together', () => {
  const widget = { version: '1.2.0', dependencies: { child: '^2' } };
  function install(version: string) {
    const child = { version };
    const packages = { 'node_modules/widget': widget, 'node_modules/child': child };
    write(manifest, { name: 'widget', ...widget });
    write('node_modules/child/package.json', { name: 'child', ...child });
    write('node_modules/.package-lock.json', { packages });
    write('package-lock.json', { packages: { '': { dependencies }, ...packages } });
    const result = check('npm');
    expect(result).toHaveProperty('key');
    return result;
  }
  expect(install('2.2.0')).not.toEqual(install('2.1.0'));
});

it('uses the same root for direct and indirect Yarn packages through a checkout symlink', () => {
  const app = path.join(fixture.root, 'app');
  const alias = path.join(fixture.root, 'alias');
  write('app/package.json', { name: 'app', dependencies });
  write('app/yarn.lock', {
    __metadata: { version: 10 },
    'widget@npm:^1.0.0': {
      resolution: 'widget@npm:1.2.0',
      version: '1.2.0',
      dependencies: { child: 'npm:^2' },
    },
    'child@npm:^2': { resolution: 'child@npm:2.0.0', version: '2.0.0' },
  });
  write('app/node_modules/.yarn-state.yml', {
    'widget@npm:1.2.0': { locations: ['node_modules/widget'] },
    'child@npm:2.0.0': { locations: ['node_modules/child'] },
  });
  write(`app/${manifest}`, { name: 'widget', version: '1.2.0' });
  write('app/node_modules/child/package.json', { name: 'child', version: '2.0.0' });
  symlinkSync(app, alias, 'dir');
  function probe(cwd: string) {
    return checkTestDependencies(cwd, [
      { language: 'javascript', runner: 'yarn', command: 'test', available: true, cwd },
    ]);
  }
  expect(probe(alias)).toHaveProperty('key');
  expect(probe(alias)).toEqual(probe(app));
  write('app/node_modules/child/package.json', { name: 'child', version: '1.0.0' });
  expect(probe(alias)).toHaveProperty('error');
});

it('preserves a hoisted Bun installation when its local cache proves the version', () => {
  const cache = path.join(fixture.root, 'cache');
  write('bun.lock', {
    workspaces: { '': { name: 'app', dependencies } },
    packages: { widget: ['widget@1.2.0', '', {}] },
  });
  write('cache/widget@1.2.0@@@1/package.json', { name: 'widget', version: '1.2.0' });
  vi.stubEnv('BUN_INSTALL_CACHE_DIR', cache);
  try {
    expect(check('bun')).toHaveProperty('key');
    rmSync(cache, { recursive: true });
    const failure = check('bun');
    expect(failure).toEqual({ error: expect.stringContaining('BUN_INSTALL_CACHE_DIR') });
    expect(failure).toEqual({
      error: expect.stringContaining('--linker isolated in a separate clean checkout'),
    });
    write('restored/widget@1.2.0@@@1/package.json', { name: 'widget', version: '1.2.0' });
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', path.join(fixture.root, 'restored'));
    expect(check('bun')).toHaveProperty('key');
    write(manifest, { name: 'widget', version: '0.2.0' });
    expect(check('bun')).toEqual({ error: expect.not.stringContaining('--linker isolated') });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('matches a Yarn 4 built-in compatibility patch to the installed TypeScript version', () => {
  const resolution =
    'typescript@patch:typescript@npm%3A5.9.3#optional!builtin<compat/typescript>::version=5.9.3&hash=5786d5';
  write('package.json', { name: 'sample', devDependencies: { typescript: '^5.9.3' } });
  write('yarn.lock', {
    __metadata: { version: 10 },
    'typescript@npm:^5.9.3': { version: '5.9.3', resolution: 'typescript@npm:5.9.3' },
    'typescript@patch:typescript@npm%3A^5.9.3#optional!builtin<compat/typescript>': {
      version: '5.9.3',
      resolution,
    },
  });
  write('node_modules/.yarn-state.yml', {
    [resolution]: { locations: ['node_modules/typescript'] },
  });
  write('node_modules/typescript/package.json', { name: 'typescript', version: '5.9.3' });
  expect(check('yarn')).toHaveProperty('key');
  write('node_modules/typescript/package.json', { name: 'typescript', version: '5.9.2' });
  expect(check('yarn')).toHaveProperty('error');
});

it('refuses a workspace symlink that shadows a registry resolution in Yarn 4', () => {
  write('package.json', { workspaces: ['packages/*'], dependencies });
  write('packages/widget/package.json', { name: 'widget', version: '1.2.0' });
  write('yarn.lock', {
    __metadata: { version: 10 },
    'widget@npm:^1.0.0': { version: '1.2.0', resolution: 'widget@npm:1.2.0' },
  });
  write('node_modules/.yarn-state.yml', {
    'widget@npm:1.2.0': { locations: ['node_modules/widget'] },
  });
  expect(check('yarn')).toHaveProperty('key');
  rmSync(path.join(fixture.root, 'node_modules/widget'), { recursive: true });
  symlinkSync(
    path.join(fixture.root, 'packages/widget'),
    path.join(fixture.root, 'node_modules/widget'),
    'dir',
  );
  expect(check('yarn')).toHaveProperty('error');
});

it('requires the explicit empty inventory entry Yarn Classic writes for a local directory', () => {
  write('package.json', { dependencies: { widget: 'file:./widget' } });
  write('yarn.lock', '# yarn lockfile v1\n\n"widget@file:./widget":\n  version "1.2.0"\n');
  write('node_modules/.yarn-integrity', { lockfileEntries: { 'widget@file:./widget': '' } });
  expect(check('yarn')).toHaveProperty('key');
  write('node_modules/.yarn-integrity', { lockfileEntries: {} });
  expect(check('yarn')).toHaveProperty('error');
});

it('skips only optional Yarn packages absent from both disk and the installation record', () => {
  const child = '@platform/binary';
  const key = `${child}@npm:2.0.0`;
  const lock = (optional: boolean) => {
    write('yarn.lock', {
      __metadata: { version: 10 },
      'widget@npm:^1.0.0': {
        resolution: 'widget@npm:1.2.0',
        version: '1.2.0',
        dependencies: { [child]: 'npm:2.0.0' },
        dependenciesMeta: { [child]: { optional } },
      },
      [key]: { resolution: key, version: '2.0.0' },
    });
  };
  const state = 'node_modules/.yarn-state.yml';
  const receipt = { 'widget@npm:1.2.0': { locations: ['node_modules/widget'] } };
  write(state, receipt);
  lock(false);
  expect(check('yarn')).toHaveProperty('error');
  lock(true);
  expect(check('yarn')).toHaveProperty('key');

  const location = `node_modules/widget/node_modules/${child}`;
  const file = `${location}/package.json`;
  write(file, { name: child, version: '2.0.0' });
  expect(check('yarn')).toHaveProperty('error');
  write(state, { ...receipt, [key]: { locations: [location] } });
  expect(check('yarn')).toHaveProperty('key');
  write(file, { name: child, version: '1.0.0' });
  expect(check('yarn')).toHaveProperty('error');
  rmSync(path.join(fixture.root, location), { recursive: true });
  expect(check('yarn')).toHaveProperty('error');
});

it.each(['pnpm', 'berry', 'classic'])(
  'checks direct and indirect npm aliases under %s',
  manager => {
    const spec = 'npm:@scope/real@1.2.0';
    const child = 'npm:actual@2.0.0';
    write('package.json', { dependencies: { widget: spec } });
    write(manifest, { name: '@scope/real', version: '1.2.0', dependencies: { alias: child } });
    write('node_modules/alias/package.json', { name: 'actual', version: '2.0.0' });
    if (manager === 'pnpm') {
      const lock = {
        importers: {
          '.': { dependencies: { widget: { specifier: spec, version: '@scope/real@1.2.0' } } },
        },
        packages: { '@scope/real@1.2.0': {}, 'actual@2.0.0': {} },
        snapshots: {
          '@scope/real@1.2.0': { dependencies: { alias: 'actual@2.0.0' } },
          'actual@2.0.0': {},
        },
      };
      write('pnpm-lock.yaml', lock);
      write('node_modules/.pnpm/lock.yaml', lock);
    } else if (manager === 'berry') {
      write('yarn.lock', {
        __metadata: { version: 10 },
        [`widget@${spec}`]: {
          version: '1.2.0',
          resolution: '@scope/real@npm:1.2.0',
          dependencies: { alias: child },
        },
        [`alias@${child}`]: { version: '2.0.0', resolution: 'actual@npm:2.0.0' },
      });
      write('node_modules/.yarn-state.yml', {
        '@scope/real@npm:1.2.0': { locations: ['node_modules/widget'] },
        'actual@npm:2.0.0': { locations: ['node_modules/alias'] },
      });
    } else {
      write(
        'yarn.lock',
        `# yarn lockfile v1\n"widget@${spec}":\n  version "1.2.0"\n  resolved "first"\n"alias@${child}":\n  version "2.0.0"\n  resolved "second"\n`,
      );
      write('node_modules/.yarn-integrity', {
        lockfileEntries: { [`widget@${spec}`]: 'first', [`alias@${child}`]: 'second' },
      });
    }
    const runner = manager === 'pnpm' ? 'pnpm' : 'yarn';
    expect(check(runner)).toHaveProperty('key');
    write('node_modules/alias/package.json', { name: 'alias', version: '2.0.0' });
    expect(check(runner)).toHaveProperty('error');
  },
);

it.each([
  ['github:example/widget#1234567', 'example-widget-1234567'],
  ['./widget.tgz', 'sha512-archive'],
])('verifies Bun installation tags for %s', (source, tag) => {
  write('package.json', { dependencies: { widget: source } });
  write('bun.lock', {
    workspaces: { '': { dependencies: { widget: source } } },
    packages: { widget: [`widget@${source}`, {}, tag] },
  });
  const marker = 'node_modules/widget/.bun-tag';
  expect(check('bun')).toHaveProperty('error');
  write(marker, tag);
  expect(check('bun')).toHaveProperty('key');
  write(marker, 'prior-release');
  expect(check('bun')).toHaveProperty('error');
});

it('checks present optional pnpm packages and omits absent platform variants', () => {
  const entry = { specifier: '1.2.0', version: '1.2.0' };
  const lock = {
    importers: { '.': { optionalDependencies: { widget: entry } } },
    packages: { 'widget@1.2.0': {}, 'platform@2.0.0': {} },
    snapshots: { 'widget@1.2.0': { optionalDependencies: { platform: '2.0.0', other: '2.0.0' } } },
  };
  write('package.json', { optionalDependencies: { widget: '1.2.0' } });
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  expect(check('pnpm')).toHaveProperty('key');
  write('node_modules/platform/package.json', { name: 'platform', version: '1.0.0' });
  expect(check('pnpm')).toHaveProperty('error');
  write('node_modules/platform/package.json', { name: 'platform', version: '2.0.0' });
  expect(check('pnpm')).toHaveProperty('key');
  write(manifest, { name: 'widget', version: '1.1.0' });
  expect(check('pnpm')).toHaveProperty('error');
});

it('does not reuse the empty dependency key for an optional-only npm project', () => {
  const optionalDependencies = { widget: '1.2.0' };
  const packages = { 'node_modules/widget': { version: '1.2.0', optional: true } };
  write('package.json', { optionalDependencies });
  write('package-lock.json', { packages: { '': { optionalDependencies }, ...packages } });
  write('node_modules/.package-lock.json', { packages });
  expect(check('npm')).toHaveProperty('key');
  write(manifest, { name: 'widget', version: '1.0.0' });
  expect(check('npm')).toHaveProperty('error');
});

it('matches the full manifest through Bun’s hashed prerelease cache entry', () => {
  const beta = { name: 'widget', version: '1.2.0-beta.1' };
  const cached = 'cache/widget/1.2.0-d79def1fa6a24e6d@@@1/package.json';
  vi.stubEnv('BUN_INSTALL_CACHE_DIR', path.join(fixture.root, 'cache'));
  write(manifest, beta);
  write('bun.lock', {
    workspaces: { '': { dependencies } },
    packages: { widget: ['widget@1.2.0-beta.1', '', {}] },
  });
  write(cached, { ...beta, version: '1.2.0-beta.2' });
  expect(check('bun')).toHaveProperty('error');
  write(cached, beta);
  expect(check('bun')).toHaveProperty('key');
});

it('requires a Yarn Classic child and its resolution to share the same lock entry', () => {
  write(manifest, { name: 'widget', version: '1.2.0', dependencies: { child: '^2' } });
  write('node_modules/child/package.json', { name: 'child', version: '3.0.0' });
  write(
    'yarn.lock',
    `# yarn lockfile v1
widget@^1.0.0:
  version "1.2.0"
  resolved "widget-url"
child@3.0.0, child@^2:
  version "3.0.0"
  resolved "child-url"
`,
  );
  write('node_modules/.yarn-integrity', {
    lockfileEntries: {
      'widget@^1.0.0': 'widget-url',
      'child@3.0.0': 'child-url',
      'child@^2': 'child-url',
    },
  });
  write('package.json', { dependencies, resolutions: { child: '3.0.0' } });
  expect(check('yarn')).toHaveProperty('key');
  write('package.json', { dependencies, resolutions: { child: '3.1.0' } });
  expect(check('yarn')).toHaveProperty('error');
});

it('matches Yarn peer installations by their underlying locator and recorded location', () => {
  write('yarn.lock', {
    __metadata: { version: 10 },
    'widget@npm:^1.0.0': { version: '1.2.0', resolution: 'widget@npm:1.2.0' },
  });
  const state = {
    'widget@virtual:abcdef#npm:1.2.0': { locations: ['nested/node_modules/widget'] },
  };
  write('node_modules/.yarn-state.yml', state);
  expect(check('yarn')).toHaveProperty('error');
  write('node_modules/.yarn-state.yml', {
    ...state,
    'widget@virtual:123456#npm:1.2.0': { locations: ['node_modules/widget'] },
  });
  expect(check('yarn')).toHaveProperty('key');
});

it.each(['child', 'child@npm:^2', 'child@^2'])(
  'respects the first matching Yarn resolution for %s',
  selector => {
    const pin = (version: string) => {
      write('package.json', {
        dependencies,
        resolutions: {
          'child@npm:^1': '1.0.0',
          [selector]: version,
          [selector === 'child' ? 'child@^2' : 'child']: '2.0.0',
        },
      });
    };
    pin('3.0.0');
    write('yarn.lock', {
      __metadata: { version: 10 },
      'widget@npm:^1.0.0': {
        version: '1.2.0',
        resolution: 'widget@npm:1.2.0',
        dependencies: { child: 'npm:^2' },
      },
      'child@npm:3.0.0': { version: '3.0.0', resolution: 'child@npm:3.0.0' },
    });
    write('node_modules/.yarn-state.yml', {
      'widget@npm:1.2.0': { locations: ['node_modules/widget'] },
      'child@npm:3.0.0': { locations: ['node_modules/child'] },
    });
    write('node_modules/child/package.json', { name: 'child', version: '3.0.0' });
    expect(check('yarn')).toHaveProperty('key');
    pin('3.1.0');
    expect(check('yarn')).toHaveProperty('error');
  },
);

it('validates pnpm’s effective direct specifier against the workspace override', () => {
  const config = 'pnpm-workspace.yaml';
  const lock = {
    ...pnpm,
    overrides: { widget: '1.2.0' },
    importers: { '.': { dependencies: { widget: { specifier: '1.2.0', version: '1.2.0' } } } },
  };
  write(config, { overrides: { widget: '1.2.0' } });
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  expect(check('pnpm')).toHaveProperty('key');
  write(config, { overrides: { widget: '1.3.0' } });
  expect(check('pnpm')).toHaveProperty('error');
  write(config, {});
  expect(check('pnpm')).toHaveProperty('error');
});

it.each([
  ['widget', '$widget', '^1.0.0'],
  ['widget@^1', '1.2.0', '1.2.0'],
  ['widget@^2', '2.0.0', '^1.0.0'],
])('checks the effective pnpm specifier for %s with %s', (selector, pin, specifier) => {
  const lock = {
    ...pnpm,
    overrides: { [selector]: pin === '$widget' ? specifier : pin },
    importers: { '.': { dependencies: { widget: { specifier, version: '1.2.0' } } } },
  };
  write('pnpm-workspace.yaml', { overrides: { [selector]: pin } });
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  expect(check('pnpm')).toHaveProperty('key');
});

it('rejects a changed pnpm override even when both locks still agree on the old child', () => {
  const lock = { ...pnpm, overrides: { child: '2.0.0' } };
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  write('pnpm-workspace.yaml', { overrides: { child: '2.0.0' } });
  expect(check('pnpm')).toHaveProperty('key');
  write('pnpm-workspace.yaml', { overrides: { child: '3.0.0' } });
  expect(check('pnpm')).toHaveProperty('error');
});

it.each([9, 10, 11])('uses the override source read by pnpm %i', major => {
  const pin = (widget: string) => {
    write('package.json', { dependencies, pnpm: { overrides: { widget } } });
  };
  const modules = 'node_modules/.modules.yaml';
  const manager = `pnpm@${major}.0.0`;
  write(modules, major === 9 ? `packageManager: ${manager}` : { packageManager: manager });
  const lock = {
    ...pnpm,
    overrides: { widget: '1.2.0' },
    importers: { '.': { dependencies: { widget: { specifier: '1.2.0', version: '1.2.0' } } } },
  };
  write('pnpm-lock.yaml', lock);
  write('node_modules/.pnpm/lock.yaml', lock);
  pin('1.2.0');
  expect(check('pnpm')).toHaveProperty(major === 11 ? 'error' : 'key');
  pin('1.3.0');
  expect(check('pnpm')).toHaveProperty('error');
  write('pnpm-workspace.yaml', { overrides: { widget: '1.2.0' } });
  expect(check('pnpm')).toHaveProperty(major === 11 ? 'key' : 'error');
});

it('explains how to upgrade a v1 npm lock before retrying npm ci', () => {
  write('package-lock.json', { lockfileVersion: 1, dependencies: {} });
  expect(check('npm')).toEqual({
    error: expect.stringContaining('--package-lock-only --lockfile-version=3'),
  });
});
