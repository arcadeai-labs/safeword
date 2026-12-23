import { describe, expect, it } from 'vitest';

import { createVerifyClient } from '../../src/tracker-connect/verify.js';

describe('tracker-connect live verification', () => {
  it('explains that Linear cannot connect yet and what works instead', async () => {
    const result = await createVerifyClient().whoami('linear');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected Linear verification to be unavailable');
    expect(result.missing).toMatch(
      /cannot connect Linear yet.*--issue <key>.*tracker sync --plan/i,
    );
  });
});
