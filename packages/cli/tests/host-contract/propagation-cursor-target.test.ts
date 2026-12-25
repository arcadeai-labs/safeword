import { expect, it } from 'vitest';

import { requiredCursorIdeTarget } from '../helpers/cursor-native-window.js';

// Exact lookup used by real window preparation; no OS/UI/model calls or skipped platforms.
it('selects current project hooks separately on the same current IDE release', () => {
  expect(
    requiredCursorIdeTarget('3.35.11', 'project-hooks'),
    'PROJECT_PROPAGATION_TARGET_REPLACED',
  ).toMatchObject({
    agent: 'cursor',
    version: '3.35.11',
    runtimes: ['IDE'],
    delivery_variants: ['native', 'project-hooks'],
  });
});
it('does not substitute an unlisted version for the current native target', () => {
  expect(() => requiredCursorIdeTarget('unlisted', 'native')).toThrow(
    'CURSOR_SETUP_UNAVAILABLE: unsupported exact delivery',
  );
});
it('preserves the existing default native selection for the current exact version', () => {
  expect(requiredCursorIdeTarget('3.35.11')).toMatchObject({
    version: '3.35.11',
    delivery_variants: ['native', 'project-hooks'],
    macos_arm64: {
      build: '5f33098fd15d430a926ed47b4670d4ee2d1ee800',
      sha256: 'ccada4a94f50fa0f9b5e223ab04303ab8c928d89bfe6292ed9e4c1e6f8171ead',
      cdhash: '84871c02bcbd237038bc5b7f2af64551bd39932b',
      signing_team: 'VDXQ22DGB9',
    },
  });
});
