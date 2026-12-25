import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { rememberProjectInstallAgents } from '../../src/packs/config.js';
import {
  SAFEWORD_ENROLLMENT_MARKER,
  SAFEWORD_ENROLLMENT_MARKER_CONTENT,
} from '../../src/utils/configured-paths.js';

/** Enroll an isolated fixture whose profile plugin is already staged. */
export function enrollProject(project: string, agent: 'claude' | 'codex') {
  mkdirSync(path.join(project, '.safeword'), { recursive: true });
  writeFileSync(path.join(project, SAFEWORD_ENROLLMENT_MARKER), SAFEWORD_ENROLLMENT_MARKER_CONTENT);
  rememberProjectInstallAgents(project, agent);
}
