import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { expect, it } from 'vitest';

import {
  dedicatedRuntime,
  observeNativeActivation,
} from '../../../opencode-v2-plugin/src/native-activation.js';
import type { NativeParent } from '../../../opencode-v2-plugin/src/native-parent.js';
import {
  createOpenCodeV2Enrollment,
  openCodeV2EnrollmentPath,
  openCodeV2NativeBinding,
  openCodeV2NativeStore,
} from '../../src/opencode/v2-enrollment.js';
import { OPENCODE_V2_PLUGIN_LAYOUT } from '../../src/schema.js';

const facts = (): NativeParent => ({
  serverPid: process.pid,
  parentPid: process.ppid,
  serverExecutable: realpathSync(process.execPath),
  parentExecutable: realpathSync(process.execPath),
  serverArguments: ['serve', '--stdio', '--port', '0'],
  parentArguments: [
    'run',
    '--standalone',
    '--auto',
    '--format',
    'json',
    '--model',
    'fixture/model',
    'private prompt',
  ],
});
it('requires positive dedicated CLI and TUI arguments, never prompt text or environment labels', () => {
  expect(dedicatedRuntime(facts())).toBe('CLI');
  expect(
    dedicatedRuntime({
      ...facts(),
      parentArguments: ['--standalone', '--auto', '--prompt', 'private prompt'],
    }),
  ).toBe('TUI');
  expect(
    dedicatedRuntime({
      ...facts(),
      parentArguments: ['run', '--standalone', 'private prompt --prompt --remote'],
    }),
  ).toBe('CLI');
});
it.each([{ parentArguments: ['--standalone'] }, { parentArguments: ['--standalone', '--auto'] }])(
  'recognizes interactive TUI input on the dedicated native server %#',
  parent => {
    expect(dedicatedRuntime({ ...facts(), ...parent })).toBe('TUI');
  },
);

it.each([
  undefined,
  { ...facts(), parentPid: 1 },
  { ...facts(), serverPid: process.pid + 1 },
  { ...facts(), parentPid: process.ppid + 1 },
  { ...facts(), parentExecutable: '/foreign/opencode' },
  { ...facts(), serverExecutable: '/foreign/opencode', parentExecutable: '/foreign/opencode' },
  { ...facts(), serverArguments: ['serve', '--stdio'] },
  { ...facts(), parentArguments: ['run', '--auto', 'prompt'] },
  { ...facts(), parentArguments: ['run', '--standalone'] },
  { ...facts(), parentArguments: ['--standalone', '--format', 'json'] },
  { ...facts(), parentArguments: ['--standalone', '--auto'], serverArguments: ['serve'] },
  { ...facts(), parentArguments: ['--standalone', '--prompt'] },
  { ...facts(), parentArguments: ['--standalone', '--prompt', 'prompt', '--remote'] },
  { ...facts(), parentArguments: ['run', '--standalone', '--standalone', 'prompt'] },
  { ...facts(), parentArguments: ['run', '--standalone', '--format', 'unknown', 'prompt'] },
  { ...facts(), parentArguments: ['run', '--standalone', 'first', 'second'] },
  { ...facts(), parentArguments: ['attach', '--standalone', '--prompt', 'prompt'] },
])('keeps missing, foreign, shared and ambiguous topology unknown %#', candidate => {
  expect(dedicatedRuntime(candidate)).toBe('unknown');
});

it('deduplicates observeNativeActivation per (identity, session) within one server lifecycle', () => {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-opencode-activation-dedup-'));
  try {
    const profile = nodePath.join(root, 'profile');
    const project = nodePath.join(root, 'project');
    const packageDirectory = nodePath.join(root, 'plugin');
    for (const dir of [profile, project, packageDirectory]) mkdirSync(dir, { recursive: true });
    const entryPath = nodePath.join(packageDirectory, OPENCODE_V2_PLUGIN_LAYOUT.entry);
    const runtimePath = nodePath.join(packageDirectory, OPENCODE_V2_PLUGIN_LAYOUT.runtime);
    mkdirSync(nodePath.dirname(entryPath), { recursive: true });
    mkdirSync(nodePath.dirname(runtimePath), { recursive: true });
    writeFileSync(entryPath, '// entry\n');
    writeFileSync(runtimePath, '// runtime\n');
    const canonicalProfile = realpathSync(profile);
    const canonicalProject = realpathSync(project);
    const canonicalPackage = realpathSync(packageDirectory);
    const enrollment = createOpenCodeV2Enrollment(
      canonicalProfile,
      { projectDirectory: canonicalProject, packageDirectory: canonicalPackage, epoch: 'epoch-1' },
      OPENCODE_V2_PLUGIN_LAYOUT,
    );
    const enrollmentPath = openCodeV2EnrollmentPath(
      canonicalProfile,
      canonicalProject,
      OPENCODE_V2_PLUGIN_LAYOUT,
    );
    mkdirSync(nodePath.dirname(enrollmentPath), { recursive: true });
    writeFileSync(enrollmentPath, `${JSON.stringify(enrollment)}\n`, { mode: 0o600 });
    const identity = openCodeV2NativeBinding(enrollment, '2.0.0');
    const store = openCodeV2NativeStore(identity, OPENCODE_V2_PLUGIN_LAYOUT.activation);
    const observed = new Set<string>();
    const target = {
      profile: canonicalProfile,
      project: canonicalProject,
      packageDirectory: canonicalPackage,
      version: '2.0.0',
      layout: OPENCODE_V2_PLUGIN_LAYOUT,
    };

    const records = () =>
      readdirSync(store.directory).filter(
        name => !name.endsWith('.lock') && name.endsWith('.json'),
      );

    observeNativeActivation(target, 'session-a', observed);
    const countAfterFirst = records().length;
    expect(countAfterFirst).toBe(1);
    observeNativeActivation(target, 'session-a', observed);
    observeNativeActivation(target, 'session-a', observed);
    expect(records()).toHaveLength(1);

    observeNativeActivation(target, 'session-b', observed);
    expect(records()).toHaveLength(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
