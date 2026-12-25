import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import nodePath from 'node:path';

import { writeDurableFile } from '../codex-plugin/durable-write.js';
import { openCodeV2PayloadDigest as digest } from '../opencode/v2-enrollment.js';

/** Only edit a copy we published, while holding the host's profile lock. */
export function profileAsset(profile: string, relative: string) {
  const target = nodePath.join(profile, relative);
  const receipt = nodePath.join(profile, 'safeword', `${nodePath.basename(relative)}.sha256`);
  function inspect() {
    const owned = existsSync(receipt) ? readFileSync(receipt, 'utf8').trim() : undefined;
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || !owned || digest(target) !== owned))
      throw new Error(`Safeword preserved an unrecognized or modified plugin at ${target}`);
    return stat ? owned : undefined;
  }
  function install(source: string, expected?: string) {
    const current = inspect();
    const next = digest(source);
    if (expected !== undefined && expected !== next)
      throw new Error('The bundled plugin does not match its release digest.');
    if (current === next) return false;
    const parent = nodePath.dirname(target);
    mkdirSync(parent, { recursive: true });
    const stage = mkdtempSync(nodePath.join(profile, 'safeword-'));
    const copy = nodePath.join(stage, 'next'),
      previous = nodePath.join(stage, 'previous');
    try {
      cpSync(source, copy, { recursive: true });
      if (digest(copy) !== next)
        throw new Error('The staged plugin differs from the bundled plugin.');
      if (current) renameSync(target, previous);
      try {
        renameSync(copy, target);
        writeDurableFile(receipt, next, { mode: 0o600 });
      } catch (error) {
        if (!existsSync(copy)) renameSync(target, copy);
        if (current) renameSync(previous, target);
        throw error;
      }
      rmSync(previous, { recursive: true, force: true });
      return true;
    } finally {
      if (!existsSync(previous)) rmSync(stage, { recursive: true, force: true });
    }
  }
  function remove() {
    if (inspect()) rmSync(target, { recursive: true });
    rmSync(receipt, { force: true });
  }
  return { target, inspect, install, remove };
}
