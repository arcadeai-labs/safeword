const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { delimiter, join } = require('node:path');
const { test } = require('node:test');

test('npm installs the pinned CLI without replacing the existing package in place', t => {
  const root = mkdtempSync(join(tmpdir(), 'harbor-pin-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'project');
  const installed = join(project, 'node_modules/safeword');
  const bundle = join(root, 'bundle');
  const commands = join(root, 'bin');
  const runtime = join(bundle, 'plugin/runtime/cli.js');
  const ledger = join(root, 'ledger.json');
  for (const dir of [installed, join(bundle, 'plugin/runtime'), commands]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(project, 'package-lock.json'), '{}');
  writeFileSync(join(installed, 'package.json'), '{"name":"safeword","version":"1.0.0"}');
  writeFileSync(join(installed, 'library.js'), 'module.exports = 1;\n');
  writeFileSync(runtime, "console.log('9.9.9');\n");
  writeFileSync(
    join(bundle, 'plugin/identity.json'),
    '{"plugin_version":"9.9.9","inventory_sha256":"inventory"}',
  );

  const command = (name, body) =>
    writeFileSync(join(commands, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  command('bun', `exec ${JSON.stringify(process.execPath)} "$@"`);
  // npm 10 fails with ENOTEMPTY when it has to move the installed package aside.
  command(
    'npm',
    `set -e
if [ -e node_modules/safeword ]; then echo ENOTEMPTY >&2; exit 1; fi
for archive; do :; done
mkdir -p node_modules/safeword node_modules/.bin
tar -xzf "$archive" -C node_modules/safeword --strip-components=1
ln -s ../safeword/harbor-cli.cjs node_modules/.bin/safeword`,
  );

  const result = spawnSync(
    process.execPath,
    [join(__dirname, 'pin-safeword-cli.cjs'), bundle, ledger],
    {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PATH: commands + delimiter + process.env.PATH },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(installed, 'library.js')));
  const pinned = JSON.parse(readFileSync(ledger, 'utf8'));
  assert.equal(pinned.version, '9.9.9');
  assert.equal(pinned.runtime, runtime);
});
