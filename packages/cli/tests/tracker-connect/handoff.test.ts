import { describe, expect, it } from 'vitest';

import { handoffSteps } from '../../src/tracker-connect/handoff.js';

/** Per-provider human-handoff steps (2TK5AD AC2) — pure text, no I/O. */
describe('tracker-connect handoff steps', () => {
  it('github names the App install, the PAT fallback, and the target repo', () => {
    const text = handoffSteps('github', { repo: 'acme/demo' }).join('\n');
    expect(text).toMatch(/App/);
    expect(text).toMatch(/PAT|personal access token/i);
    expect(text).toContain('acme/demo');
  });

  it('linear says it cannot connect yet and names a route that works', () => {
    const text = handoffSteps('linear', { team: 'ENG' }).join('\n');
    expect(text).toContain('cannot connect Linear yet');
    expect(text).toContain('--issue <key>');
    expect(text).not.toContain('https://');
  });
});
