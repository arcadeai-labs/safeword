import { describe, expect, it } from 'vitest';

import * as quality from '../../templates/hooks/lib/quality.js';

describe('terminal handoff contract (natural Next / Need prose)', () => {
  it('validates the canonical contract version and terminal labels', () => {
    expect(quality.validateTerminalHandoffContract(quality.TERMINAL_HANDOFF_CONTRACT)).toEqual({
      valid: true,
    });
    expect(quality.validateTerminalHandoffContract({})).toEqual({
      valid: false,
      requirements: ['version', 'terminal labels'],
    });
    expect(
      quality.validateTerminalHandoffContract({
        version: 'terminal-handoff/v1',
        terminalLabels: ['Next'],
      }),
    ).toEqual({
      valid: false,
      requirements: ['terminal labels'],
    });
  });

  it('accepts natural teammate prose ending with a standalone **Next:** paragraph', () => {
    const reply = [
      'Updated the auth middleware and verified 14/14 session tests pass.',
      '**Next:** Open the pull request against `main` and request review.',
    ].join('\n\n');

    const evaluation = quality.evaluateDecisionBriefCompliance(reply, undefined, {
      substantiveEvidence: 'current-turn-edit',
    });

    expect(evaluation).toEqual({
      compliant: true,
      contractVersion: 'terminal-handoff/v1',
      form: 'action',
      examinedCharacters: expect.any(Number),
    });
    expect(evaluation.examinedCharacters).toBeLessThanOrEqual(
      reply.length * quality.DECISION_BRIEF_MAX_WORK_FACTOR,
    );
  });

  it('accepts natural teammate prose ending with a standalone **Need:** decision paragraph', () => {
    const reply = [
      'Checked both storage backends against the current deployment.',
      '**Need:** Should we store sessions in Redis or Postgres? I recommend Postgres—we already run it, so there is zero new infra, though logins add ~3ms. Reply `"use Postgres"` to proceed.',
    ].join('\n\n');

    const evaluation = quality.evaluateDecisionBriefCompliance(reply, undefined, {
      substantiveEvidence: 'current-turn-tool',
    });

    expect(evaluation).toMatchObject({
      compliant: true,
      contractVersion: 'terminal-handoff/v1',
      form: 'decision',
    });
  });

  it('accepts full CONFIDENT and BLOCKED briefs written in natural prose without form-field labels', () => {
    const confidentReply = [
      'The implementation and focused tests are complete.',
      '**CONFIDENT** — The implementation is ready, and only the release channel remains.',
      '**Decided:** Keep the release scoped to one channel.',
      '**Open:** Choose whether to ship to beta or stable first.',
      '**Next:** Ship to beta or stable? I recommend beta so we can check production telemetry for 24 hours before full rollout. Reply `beta` or `stable`.',
    ].join('\n\n');
    const blockedReply = [
      '**BLOCKED** — Which release channel should receive this build?',
      '**Tried:** Verified both beta and stable pipelines are green.',
      '**Need:** Choose beta or stable. I recommend beta to limit rollback risk while we verify telemetry. Reply `beta` or `stable`.',
    ].join('\n\n');

    expect(quality.evaluateDecisionBriefCompliance(confidentReply)).toMatchObject({
      compliant: true,
      contractVersion: 'terminal-handoff/v1',
      form: 'decision',
    });
    expect(quality.evaluateDecisionBriefCompliance(blockedReply)).toMatchObject({
      compliant: true,
      contractVersion: 'terminal-handoff/v1',
      form: 'decision',
    });
  });

  it('leaves short conversational replies with no tool or edit evidence untouched', () => {
    expect(
      quality.evaluateDecisionBriefCompliance('Happy to help.', undefined, {
        substantiveEvidence: 'none',
      }),
    ).toMatchObject({
      compliant: true,
      form: 'outside',
    });
  });

  it('rejects substantive work updates that omit a **Next:** or **Need:** closing paragraph', () => {
    const evaluation = quality.evaluateDecisionBriefCompliance(
      'Updated the configuration and ran the tests.',
      undefined,
      { substantiveEvidence: 'current-turn-edit' },
    );

    expect(evaluation).toMatchObject({
      compliant: false,
      contractVersion: 'terminal-handoff/v1',
      requirements: ['terminal paragraph'],
    });

    const correction = quality.renderDecisionBriefCorrection(evaluation, 'Evidence stays intact.');
    expect(correction).toContain('terminal-handoff/v1 correction.');
    expect(correction).toContain('**Next:**');
    expect(correction).toContain('**Need:**');
    expect(correction).toContain('Evidence stays intact.');
    expect(correction).not.toContain('Action: <imperative>');
    expect(correction).not.toContain('Choice: <concrete choice>');
  });

  it.each([
    ['empty Next body', 'Finished the patch.\n\n**Next:**   '],
    ['placeholder TBD', 'Finished the patch.\n\n**Next:** TBD.'],
    ['back-reference see above', 'Finished the patch.\n\n**Need:** see above.'],
  ])('rejects %s as lacking a concrete handoff', (_label, reply) => {
    const evaluation = quality.evaluateDecisionBriefCompliance(reply, undefined, {
      substantiveEvidence: 'current-turn-edit',
    });

    expect(evaluation).toMatchObject({
      compliant: false,
      requirements: ['concrete handoff'],
    });
  });

  it.each([
    [
      'trailing prose after Next',
      'Finished the patch.\n\n**Next:** Open the PR.\n\nAlso note one extra detail.',
    ],
    [
      'duplicate Next paragraphs',
      'Finished the patch.\n\n**Next:** Open the PR.\n\n**Next:** Merge the PR.',
    ],
    [
      'both Next and Need paragraphs',
      'Finished the patch.\n\n**Next:** Open the PR.\n\n**Need:** Pick a reviewer.',
    ],
  ])('rejects %s because the handoff is not a single terminal paragraph', (_label, reply) => {
    const evaluation = quality.evaluateDecisionBriefCompliance(reply, undefined, {
      substantiveEvidence: 'current-turn-edit',
    });

    expect(evaluation).toMatchObject({
      compliant: false,
      requirements: ['terminal paragraph'],
    });
  });
});
