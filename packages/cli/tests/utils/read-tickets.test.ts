import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readTickets, type TicketEntry } from '../../src/utils/read-tickets.js';

describe('readTickets', () => {
  let temporaryDirectory: string;
  let ticketsDirectory: string;

  beforeEach(() => {
    temporaryDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-read-tickets-'));
    ticketsDirectory = nodePath.join(temporaryDirectory, '.project', 'tickets');
    mkdirSync(ticketsDirectory, { recursive: true });
  });

  afterEach(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  function writeTicket(
    folder: string,
    frontmatter: Record<string, string>,
    body = '',
    options: { completed?: boolean } = {},
  ) {
    const base = options.completed
      ? nodePath.join(ticketsDirectory, 'completed', folder)
      : nodePath.join(ticketsDirectory, folder);
    mkdirSync(base, { recursive: true });
    const fm = Object.entries(frontmatter)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n');
    writeFileSync(nodePath.join(base, 'ticket.md'), `---\n${fm}\n---\n\n${body}`);
  }

  function entryFor(id: string, scope: 'active' | 'completed' = 'active'): TicketEntry | undefined {
    return readTickets(ticketsDirectory)[scope].find(entry => entry.id === id);
  }

  it('parses depends_on, blocked_on, and blocked_on_override fields', () => {
    writeTicket(
      'OVR111-x',
      {
        id: 'OVR111',
        status: 'open',
        depends_on: '[BBB222]',
        blocked_on: '[BLK1]',
        blocked_on_override: 'BLK1 cancelled; schema still needed',
      },
      '# X\n',
    );
    const entry = entryFor('OVR111');
    expect(entry?.dependsOn).toEqual(['BBB222']);
    expect(entry?.blockedOn).toEqual(['BLK1']);
    expect(entry?.blockedOnOverride).toBe('BLK1 cancelled; schema still needed');
  });

  it('resolves title from frontmatter title, then H1, then slug, then folder', () => {
    writeTicket('QUOTED-q', { id: 'QUOTED', title: "'Do the thing'", status: 'in_progress' });
    writeTicket('H1ONLY-x', { id: 'H1ONLY', status: 'backlog' }, '# H1 Title Here\n\nbody\n');
    writeTicket('NOH1-y', { id: 'NOH1', status: 'backlog' }, 'no heading, no title\n');
    expect(entryFor('QUOTED')?.title).toBe('Do the thing');
    expect(entryFor('H1ONLY')?.title).toBe('H1 Title Here');
    expect(entryFor('NOH1')?.title).toBe('NOH1-y');
  });

  it('reads active and completed tickets while preserving leading-zero and quoted ids', () => {
    writeTicket('crock', { id: '1GGD28', status: 'backlog' });
    writeTicket('num', { id: '001', status: 'backlog' });
    writeTicket('quoted', { id: "'002'", status: 'done' }, '', { completed: true });
    const { active, completed } = readTickets(ticketsDirectory);
    expect(active.map(entry => entry.id)).toEqual(['001', '1GGD28']);
    expect(completed.map(entry => entry.id)).toEqual(['002']);
  });

  it('skips tickets without id: in frontmatter and ignores non-ticket folders', () => {
    writeTicket('noid', { status: 'backlog', title: 'No id' }, '# No id\n');
    mkdirSync(nodePath.join(ticketsDirectory, 'scratch-dir'), { recursive: true });
    writeFileSync(nodePath.join(ticketsDirectory, 'INDEX.md'), '# leftover file\n');
    const { active, skipped } = readTickets(ticketsDirectory);
    expect(active).toHaveLength(0);
    expect(skipped).toEqual([{ folder: 'noid', reason: 'missing id: in frontmatter' }]);
  });
});
