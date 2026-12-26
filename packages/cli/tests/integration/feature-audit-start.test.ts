import { expect, it } from 'vitest';

import { ticketPath, withTask } from '../fixtures/delivery-task.js';
import { runCliSync } from '../helpers.js';

it('shares an open feature audit with the fallback without hiding a fresh attempt', () => {
  withTask((work, cwd) => {
    work.git('switch', '-qc', 'feature');
    const ticket = `${ticketPath}/ticket.md`;
    work.write(
      ticket,
      work
        .read(ticket)
        .replace('type: task', 'type: feature')
        .replace('phase: done', 'phase: verify')
        .replace('status: done', 'status: in_progress'),
    );
    work.commit('verify feature');
    const log = () => work.read('.project/skill-invocations.log');
    const record = (name: string, session = 'first') => {
      work.write(
        `.project/quality-state-${session}.json`,
        JSON.stringify({ activeTicket: 'ABC123' }),
      );
      const result = runCliSync(['project', 'record-skill-invocation', name, session, '--json'], {
        cwd,
        env: { SAFEWORD_AGENT_RUNTIME: 'claude' },
      });
      expect(result.exitCode, result.stderr || result.stdout).toBe(0);
      return JSON.parse(result.stdout) as { changed: boolean };
    };

    expect(record('audit').changed).toBe(true);
    const start = log();
    const fallback = record('audit');
    expect(log()).toBe(start);
    expect(fallback.changed).toBe(false);

    work.write(`${ticketPath}/verify.md`, 'Updated verification passed.\n');
    expect(record('audit').changed).toBe(true);
    expect(record('audit', 'second').changed).toBe(true);
    expect(record('audit-passed', 'second').changed).toBe(true);
    expect(record('audit', 'second').changed).toBe(true);
    expect(log().match(/ audit /gu)).toHaveLength(4);
  });
});
