/** Assemble the two host-neutral templates offline, before catalogue and plugin generation. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import {
  isDirectGeneratorInvocation,
  reconcileGeneratedFile,
} from './lib/reconcile-generated-file.js';

const skills = [
  { source: 'figure-it-out', target: 'figure-it-out' },
  { source: 'find-blind-spots', target: 'scope-discovery' },
] as const;
const slot = '<!-- arcade-reasoning -->';

export function reasoningTemplates(cliRoot: string) {
  const snapshots = nodePath.resolve(cliRoot, '../../vendor/arcade-reasoning');
  const manifest = JSON.parse(readFileSync(nodePath.join(snapshots, 'manifest.json'), 'utf8')) as {
    version: string;
    sha256: Record<string, string>;
  };
  if (
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    Object.keys(manifest.sha256).length !== skills.length
  ) {
    throw new Error('Expected a pinned Arcade Reasoning release with exactly two skills');
  }
  return skills.map(({ source, target }) => {
    const shared = readFileSync(nodePath.join(snapshots, `${source}.md`), 'utf8');
    if (createHash('sha256').update(shared).digest('hex') !== manifest.sha256[source]) {
      throw new Error(`Unexpected content for ${source} in Arcade Reasoning ${manifest.version}`);
    }
    const separator = '\n---\n\n';
    const boundary = shared.indexOf(separator);
    if (
      !shared.startsWith(`---\nname: ${source}\n`) ||
      boundary === -1 ||
      !shared.slice(boundary + separator.length).startsWith('# ')
    ) {
      throw new Error(`Invalid shared skill: ${source}`);
    }
    const extension = readFileSync(nodePath.join(cliRoot, 'reasoning', `${target}.md`), 'utf8');
    if (!extension.startsWith(`---\nname: ${target}\n`) || extension.split(slot).length !== 2) {
      throw new Error(`Expected one shared body in ${target}`);
    }
    const body = shared.slice(boundary + separator.length).trimEnd();
    return {
      outputPath: nodePath.join(cliRoot, 'templates/skills', target, 'SKILL.md'),
      content: extension.replace(slot, () => body),
    };
  });
}

if (isDirectGeneratorInvocation(import.meta.filename)) {
  const arguments_ = process.argv.slice(2);
  const check = arguments_.length === 1 && arguments_[0] === '--check';
  if (arguments_.length > 0 && !check) {
    throw new Error(`Unknown arguments: ${arguments_.join(' ')}. Use --check or no arguments.`);
  }
  const templates = reasoningTemplates(nodePath.resolve(import.meta.dirname, '..'));
  for (const template of templates) {
    if (reconcileGeneratedFile({ ...template, check }) === 'stale') {
      throw new Error(`${template.outputPath} is stale; run bun run generate:reasoning`);
    }
  }
}
