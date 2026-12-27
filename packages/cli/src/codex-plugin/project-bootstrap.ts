import { readFileSync, unlinkSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'smol-toml';

import { writeDurableFile } from './durable-write.js';
import { CODEX_MIGRATION_SCHEMA } from './inventory.js';
import { regularCodexConfigMetadata } from './legacy-config.js';

const BEGIN_MARKER = '# --- safeword codex bootstrap: begin ---';
const END_MARKER = '# --- safeword codex bootstrap: end ---';
const BOOTSTRAP_COMMAND = 'bunx --bun safeword@latest codex bootstrap';

function managedBlockRange(content: string): { begin: number; afterEnd: number } | undefined {
  const begin = content.indexOf(BEGIN_MARKER);
  const end = content.indexOf(END_MARKER);
  if (begin === -1 && end === -1) {
    if (content.includes(BOOTSTRAP_COMMAND) || content.includes('dependency-bootstrap.ts')) {
      throw new Error(
        'Codex configuration contains an unrecognized Safeword bootstrap command; no changes were made.',
      );
    }
    return undefined;
  }
  if (begin === -1 || end === -1 || end < begin || content.includes(BEGIN_MARKER, begin + 1)) {
    throw new Error(
      'Codex configuration contains malformed Safeword bootstrap markers; no changes were made.',
    );
  }
  const afterEnd = end + END_MARKER.length;
  if (content.includes(END_MARKER, afterEnd)) {
    throw new Error(
      'Codex configuration contains duplicate Safeword bootstrap markers; no changes were made.',
    );
  }
  return { begin, afterEnd };
}

// The markers own everything between them, so blocks from any release go, edited or not.
export function withoutCodexProjectBootstrap(content: string): string {
  const range = managedBlockRange(content);
  if (!range) return content;
  const cleaned =
    content.slice(0, range.begin) + content.slice(range.afterEnd).replace(/^\r?\n/u, '');
  parse(content);
  parse(cleaned);
  return cleaned;
}

export function projectBootstrapCleanup(
  cwd: string,
): { kind: 'delete' | 'update'; apply(): void } | undefined {
  const path = nodePath.join(cwd, CODEX_MIGRATION_SCHEMA.paths.config);
  const metadata = regularCodexConfigMetadata(path);
  if (metadata.kind === 'missing') return undefined;
  const original = readFileSync(path, 'utf8');
  const content = withoutCodexProjectBootstrap(original);
  if (content === original) return undefined;
  return {
    kind: content === '' ? 'delete' : 'update',
    apply() {
      if (content === '') unlinkSync(path);
      else writeDurableFile(path, content, { mode: metadata.metadata.mode });
    },
  };
}
