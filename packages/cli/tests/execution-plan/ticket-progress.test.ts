import { expect, it } from 'vitest';

import { ticketProgress } from '../../src/execution-plan/ticket-progress.js';

const tree = { root: '.', folder: '.project/tickets/ABC123-display', head: 'HEAD' };
const reviewed = `---
phase: implement
last_modified: 2026-12-15T19:03:38.457Z
---
# Display the answer
`;

function progress(timestamp: string, content = reviewed) {
  const current = content
    .replace('phase: implement', 'phase: verify')
    .replace('2026-12-15T19:03:38.457Z', () => timestamp);
  return ticketProgress('ticket.md', reviewed, current, tree);
}

it('keeps approval when a ticket advances with a UTC timestamp in seconds or milliseconds', () => {
  expect(progress('2026-12-27T01:48:45Z')).toBe(true);
  expect(progress('2026-12-27T01:48:45.000Z')).toBe(true);
  expect(progress('2026-12-27T01:48:45.123Z')).toBe(true);
});

it('still rejects an older or invalid timestamp and changes to the requested work', () => {
  expect(progress('2026-12-14T01:48:45Z')).toBe(false);
  expect(progress('2027-02-30T01:48:45Z')).toBe(false);
  expect(progress('2026-12-27T01:48:45Z', reviewed.replace('Display', 'Delete'))).toBe(false);
});
