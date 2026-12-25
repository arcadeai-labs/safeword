import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { setupReconcileTest } from './helpers.js';

function body(file: string): string {
  const content = readFileSync(file, 'utf8');
  const frontmatterEnd = content.indexOf('\n---\n', 4);
  expect(frontmatterEnd).toBeGreaterThan(0);
  return content.slice(frontmatterEnd + 5).trim();
}

describe('explain skill', () => {
  it('provides the requested concise explanation instructions', async () => {
    const project = mkdtempSync(path.join(tmpdir(), 'explain-compatibility-'));
    try {
      await setupReconcileTest(project);
      const skill = '.safeword/skills/explain/SKILL.md';
      expect(body(path.join(project, '.cursor/commands/explain.md'))).toBe(
        `Read and follow the instructions in ${skill}`,
      );
      const recap = body(path.join(project, skill));
      expect(recap).toContain('check the current state');
      expect(recap).toContain('under 200 words');
      expect(recap).toContain('“Talking to the user” in SAFEWORD.md');
      const handbook = readFileSync(path.join(project, '.safeword/SAFEWORD.md'), 'utf8');
      const guidance = handbook.split('## Talking to the user', 2)[1]?.split('###', 1)[0];
      expect(guidance).toContain('Lead with the answer.');
      expect(guidance).toContain('recommend one and say who will do it');
      expect(guidance).toContain('ask one concrete question');
      expect(guidance).toContain('When the work is complete, say so and stop.');
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
