import { readFileSync } from 'node:fs';
import process from 'node:process';

import type { CodexHookInput } from '../../templates/hooks/codex/pre-tool-quality-helpers.js';
import { resolveProjectDirectory } from '../../templates/hooks/lib/project-directory.js';
import { installCrashCapture } from '../../templates/hooks/lib/self-report.js';
import { codexHook } from '../commands/codex-hook.js';
import { observeOpenCodeTicket } from './observe-ticket.js';

process.env.SAFEWORD_AGENT_RUNTIME = 'opencode';
process.env.SAFEWORD_CODEX_DENY_MODE = 'exit-code';
const crashCapture = installCrashCapture(
  'opencode-dispatcher',
  process.cwd(),
  'opencode',
  process.argv[2] === '--observe-ticket' ? 0 : 2,
);

if (process.argv[2] === '--observe-ticket') {
  const input = JSON.parse(readFileSync(0, 'utf8')) as CodexHookInput;
  crashCapture.setProject(
    resolveProjectDirectory({ launchDirectory: process.cwd(), cwd: input?.cwd }),
  );
  process.stdout.write(observeOpenCodeTicket(input, process.cwd()));
} else {
  await codexHook('pre-tool-use');
}
