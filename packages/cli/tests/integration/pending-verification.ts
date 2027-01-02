import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { beforeEach, describe, expect, it } from 'vitest';

import { featurePausePath } from '../../templates/hooks/lib/quality-state.js';
import { blockChildren } from '../helpers/io-failure.js';

interface Host {
  prepare(directory: string, id: string): string;
  close(directory: string, session: string, file: string, phaseOnly?: boolean): string;
  stop(directory: string, session: string): { decision?: string; reason?: string };
  setTestExitCode(directory: string, code: number): void;
}

export function checkPendingVerification(
  runtime: 'claude' | 'codex',
  project: () => string,
  host: Host,
): void {
  describe('pending verification', () => {
    let session: string;
    let file: string;
    let state: string;
    let report: string;
    const read = (path: string) => readFileSync(path, 'utf8');
    const pending = () => JSON.parse(read(state)).doneGateOwedTickets;
    const close = () => host.close(project(), session, file);
    const stop = () => host.stop(project(), session);
    const blocked = (pattern: RegExp) => {
      const result = stop();
      expect(result.decision, result.reason).toBe('block');
      expect(result.reason).toMatch(pattern);
    };
    const cleared = () => {
      const result = stop();
      expect(result.decision, result.reason).toBeUndefined();
      expect(pending()).toEqual([]);
    };
    beforeEach(() => {
      session = `pending-${crypto.randomUUID()}`;
      state = nodePath.join(
        project(),
        '.project',
        `quality-state-${runtime === 'codex' ? 'codex-' : ''}${session}.json`,
      );
      file = host.prepare(project(), '8484');
      report = nodePath.join(nodePath.dirname(file), 'verify.md');
      host.setTestExitCode(project(), 0);
    });

    it('allows a session with no state', () => {
      expect(stop().decision).toBeUndefined();
    });

    if (runtime === 'claude') {
      it('waits for the writer before treating two Claude files as settled', () => {
        writeFileSync(state, '{}');
        writeFileSync(
          nodePath.join(project(), '.project', `quality-state-claude-${session}.json`),
          '{}',
        );
        const lock = blockChildren(`${state}.lock`);
        try {
          blocked(/busy|sav|permission/i);
        } finally {
          rmSync(lock);
        }
        expect(stop().decision).toBeUndefined();
      });

      it('does not repeat a passed check when a pause note cannot move', () => {
        const scoped = nodePath.join(project(), '.project', `quality-state-claude-${session}.json`);
        close();
        writeFileSync(scoped, read(state));
        utimesSync(scoped, 1, 1);
        const note = featurePausePath(scoped);
        writeFileSync(note, JSON.stringify(['1717']));
        mkdirSync(featurePausePath(state));
        cleared();
        expect(JSON.parse(read(note))).toEqual(['1717']);
        rmSync(report);
        cleared();
      });

      it('keeps a damaged sibling and checks its pending ticket after repair', () => {
        const scoped = nodePath.join(project(), '.project', `quality-state-claude-${session}.json`);
        close();
        const saved = read(state);
        const truncated = saved.slice(0, -1);
        writeFileSync(scoped, '{}');
        writeFileSync(state, truncated);
        const valid = read(report);
        rmSync(report);
        blocked(/repair|restore/i);
        expect(read(state)).toBe(truncated);
        writeFileSync(state, saved);
        blocked(/verify\.md/);
        writeFileSync(report, valid);
        expect(stop().decision).toBeUndefined();
        expect(pending()).toEqual([]);
      });
    }

    it('recovers a phase-only finish after the observer could not save the binding', () => {
      writeFileSync(state, '{}');
      const lock = blockChildren(`${state}.lock`);
      try {
        const warning = host.close(project(), session, file, true);
        expect(warning).toContain(nodePath.basename(state));
        blocked(/writ|sav|permission/i);
      } finally {
        rmSync(lock);
      }
      const valid = read(report);
      rmSync(report);
      blocked(/verify\.md/);
      expect(read(file)).toContain('status: in_progress');
      writeFileSync(report, valid);
      cleared();
      expect(read(file)).toContain('status: done');
    });

    it('rejects an unsafe ticket ID without corrupting the session', () => {
      writeFileSync(state, '{}');
      writeFileSync(file, read(file).replace('id: 8484', 'id: bad/id'));
      expect(close()).toMatch(/correct.*ticket id/i);
      expect(read(state)).toBe('{}');
    });

    it('verifies a quoted ticket ID without poisoning later updates', () => {
      writeFileSync(file, read(file).replace('id: 8484', 'id: "8484"'));
      close();
      expect(pending()).toEqual(['8484']);
      cleared();
    });

    it.each([
      '{',
      '[]',
      '{"doneGateOwedTickets":123}',
      '{"doneGateOwedTickets":null}',
      '{"doneGateOwedTickets":[42]}',
    ])('preserves damaged state %s and recovers a close made before repair', raw => {
      writeFileSync(state, raw);
      blocked(/repair|restore/i);
      expect(read(state)).toBe(raw);
      const warning = close();
      expect(warning).toContain('8484');
      expect(warning.split(nodePath.basename(state))).toHaveLength(2);
      blocked(/repair|restore/i);
      expect(read(state)).toBe(raw);
      writeFileSync(state, '{}');
      const valid = read(report);
      rmSync(report);
      blocked(/verify\.md/);
      expect(pending()).toEqual(['8484']);
      writeFileSync(report, valid);
      cleared();
    });

    it.each(['record', 'clear'])('retries a failed %s without dropping verification', stage => {
      writeFileSync(state, '{}');
      if (stage === 'clear') close();
      const lock = blockChildren(`${state}.lock`);
      try {
        if (stage === 'record') expect(close()).toContain('8484');
        blocked(/writ|sav|permission/i);
        expect(pending() ?? []).toEqual(stage === 'record' ? [] : ['8484']);
      } finally {
        rmSync(lock);
      }
      const valid = read(report);
      rmSync(report);
      blocked(/verify\.md/);
      expect(pending()).toEqual(['8484']);
      writeFileSync(report, valid);
      cleared();
    });

    // The note must be readable JSON but reject an in-place rewrite. Root bypasses its mode.
    it.skipIf(process.getuid?.() === 0)(
      'still records a paused feature when its pause note cannot be updated',
      () => {
        writeFileSync(file, read(file).replace('type: task', 'type: feature'));
        writeFileSync(state, JSON.stringify({ activeTicket: '8484' }));
        const note = featurePausePath(state);
        writeFileSync(note, JSON.stringify(['8484', '1717']), { mode: 0o444 });
        try {
          const warning = close();
          expect(pending()).toEqual(['8484']);
          expect(warning).toMatch(/pause/i);
          blocked(/feature|scenario|test-definitions|plan/i);
          expect(pending()).toEqual(['8484']);
        } finally {
          rmSync(note);
        }
      },
    );

    it('defers a paused finish until resume without hiding the other close', () => {
      const other = host.prepare(project(), '3737');
      writeFileSync(file, read(file).replace('type: task', 'type: feature'));
      host.close(project(), session, file, true);
      const note = featurePausePath(state);
      writeFileSync(note, JSON.stringify(['8484']));
      expect(stop().decision).toBeUndefined();
      expect(pending()).toEqual(['8484']);
      host.close(project(), session, other);
      expect(stop().decision).toBeUndefined();
      expect(pending()).toEqual(['8484']);
      expect(read(file)).toContain('status: in_progress');
      rmSync(note);
      blocked(/feature|scenario|test-definitions|plan/i);
      expect(pending()).toEqual(['8484']);
    });

    it('settles a verified ticket before reporting a damaged paused ticket', () => {
      const other = host.prepare(project(), '7291');
      close();
      host.close(project(), session, other, true);
      const note = featurePausePath(state);
      writeFileSync(note, JSON.stringify(['7291']));
      const saved = read(other);
      rmSync(other);
      mkdirSync(other);
      blocked(/7291/);
      expect(pending()).toEqual(['7291']);
      blocked(/7291.*ticket/i);
      rmSync(other, { recursive: true });
      writeFileSync(other, saved);
      rmSync(note);
      cleared();
    });

    it('warns to repeat the edit when no state can be saved', () => {
      const lock = blockChildren(`${state}.lock`);
      const markers = blockChildren(`${state}.pending`);
      try {
        expect(close()).toMatch(/repeat|redo|reopen/i);
      } finally {
        rmSync(lock);
        rmSync(markers);
      }
    });

    describe.each(['status', 'phase'])('finishing by %s', field => {
      it('keeps an unreadable report pending until repaired', () => {
        host.close(project(), session, file, field === 'phase');
        const valid = read(report);
        rmSync(report);
        mkdirSync(report);
        blocked(/verify\.md/);
        expect(pending()).toEqual(['8484']);
        rmSync(report, { recursive: true });
        writeFileSync(report, valid);
        cleared();
      });

      it.each(['ticket.md', 'verify.md', 'test-definitions.md'])(
        'rejects a pass when %s changes during tests',
        name => {
          host.close(project(), session, file, field === 'phase');
          const path = nodePath.join(nodePath.dirname(file), name);
          const original = name === 'test-definitions.md' ? '' : read(path);
          const changed =
            name === 'ticket.md'
              ? original.replace('type: task', 'type: feature')
              : `${original}\nNew evidence\n`;
          const script = nodePath.join(project(), 'count-test-run.sh');
          writeFileSync(script, `cat > "${path}" <<'EOF'\n${changed}\nEOF\n`);
          blocked(/chang|stale|again/i);
          expect(read(path)).toContain(changed);
          if (field === 'phase') expect(read(file)).toContain('status: in_progress');
          expect(pending()).toEqual(['8484']);
          if (name === 'ticket.md') blocked(/feature|scenario|test-definitions|audit|plan/i);
          writeFileSync(script, 'exit 0\n');
          if (original) writeFileSync(path, original);
          else rmSync(path);
          cleared();
          expect(read(file)).toContain('status: done');
        },
      );
    });

    it('saves a second close inside the test command and leaves it pending', () => {
      const second = host.prepare(project(), '9393');
      close();
      const input = {
        session_id: session,
        cwd: project(),
        tool_name: 'Edit',
        tool_input: {
          file_path: second,
          old_string: 'status: in_progress',
          new_string: 'status: done',
        },
      };
      const hook = nodePath.resolve(
        import.meta.dirname,
        '../../templates/hooks/post-tool-quality.ts',
      );
      const script = nodePath.join(project(), 'count-test-run.sh');
      writeFileSync(
        script,
        `set -e
sed 's/status: in_progress/status: done/' "${second}" > second.tmp
mv second.tmp "${second}"
SAFEWORD_AGENT_RUNTIME=${runtime} CLAUDE_PROJECT_DIR="$PWD" bun "${hook}" <<'EOF'
${JSON.stringify(input)}
EOF
cp "${state}" during.json
`,
      );
      const result = stop();
      const during = read(nodePath.join(project(), 'during.json'));
      expect(JSON.parse(during).doneGateOwedTickets).toEqual(['8484', '9393']);
      expect(result.decision).toBe('block');
      expect(result.reason).toContain('9393');
      expect(pending()).toEqual(['9393']);
    });
  });
}
