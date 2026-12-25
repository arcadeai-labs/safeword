import { runAuditSection } from '../../src/commands/project-checks.js';

export function auditFixture(
  cwd: string,
  section: Parameters<typeof runAuditSection>[1],
  env: NodeJS.ProcessEnv,
) {
  const { check, findings } = runAuditSection(cwd, section, {
    ...process.env,
    CLAUDE_PROJECT_DIR: cwd,
    AUDIT_SCOPE_REQUEST: 'diff',
    SAFEWORD_AUDIT_BASE_REF: '',
    ...env,
  });
  const messages = findings.map(finding => `[${finding.code}] ${finding.message}`);
  return {
    status: check.exitCode,
    stdout: section === 'domains' ? messages.join('\n') : check.stdout,
    stderr: check.stderr,
  };
}
