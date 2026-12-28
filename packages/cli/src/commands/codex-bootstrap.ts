import { existsSync } from 'node:fs';

import { type CliResult, createResult } from '../cli-protocol/result.js';
import {
  CODEX_REVIEW_THEN_RESTART_ACTION,
  codexPluginVersionMatchesPackage,
} from '../codex-plugin/migration.js';
import { observeCodexMigrationResult } from '../codex-plugin/operations.js';
import {
  codexActivationIsPending,
  type CodexActivationMarkerIssue,
  codexActivationMarkerIssue,
  codexOptOutPath,
  type CodexSessionProofObservation,
  observeCodexSessionProof,
} from '../codex-plugin/profile-proof.js';
import { resolveCodexProjectDirectory } from '../codex-plugin/project-directory.js';
import { projectSelects } from '../lifecycle/project-selection.js';

interface SessionStartInput {
  session_id?: string;
  source?: string;
}

interface ParsedSessionStartInput {
  sessionId: string | undefined;
  shouldRecheckProof: boolean;
}

const SESSION_START_SOURCES = new Set(['startup', 'resume', 'clear', 'compact']);
const PROOF_RECHECK_ATTEMPTS = 5;
const PROOF_RECHECK_INTERVAL_MS = 100;
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

const RETRY_COMMAND = 'bunx --bun safeword@latest codex install';
const INSTALL_COMMAND = 'bunx --bun safeword@latest install';
const UNVERIFIED_PROTECTION =
  'SAFEWORD PROTECTION IS UNVERIFIED IN THIS TASK. You can continue working, but current protection is unknown.';
const PROFILE_RESTART_REQUIRED = `Safeword is installed for your Codex profile, but this task has not verified the installed update. An older Safeword runtime may still be loaded. ${CODEX_REVIEW_THEN_RESTART_ACTION} before relying on the installed update.`;
const OBSERVED_PROFILE_RESTART_REQUIRED = `Safeword is installed for your Codex profile, but this task has not verified the installed update. ${CODEX_REVIEW_THEN_RESTART_ACTION} before relying on the installed update.`;
const PROFILE_MARKER_REPAIR_REQUIRED = `Safeword is installed for your Codex profile, but its activation marker could not be verified. Repair the profile once with: ${RETRY_COMMAND}`;
const PROFILE_MARKER_VERSION_REPAIR_REQUIRED = `Safeword is installed for your Codex profile, but its activation marker belongs to a different Safeword version. Repair the profile once with: ${RETRY_COMMAND}`;
const PROFILE_IDENTITY_UNAVAILABLE =
  "Safeword is installed for your Codex profile, but this packaged runtime's identity could not be verified. Reinstall Safeword before relying on this task's protection.";
const OBSERVED_RUNTIME =
  "Safeword protection from this task's previously loaded runtime was observed.";
const PROFILE_PROOF_UNVERIFIED =
  'Safeword is installed for your Codex profile, but exact SessionStart proof for this task is not yet available. This evidence alone does not establish that a restart is required.';
const INSTALL_REQUIRED_ADVISORY = `Safeword's legacy Codex startup hook no longer installs plugins automatically. Run \`${INSTALL_COMMAND}\` in this repository to remove the legacy startup hook and update your Codex profile plugin, then ${CODEX_REVIEW_THEN_RESTART_ACTION}.`;

type ProfileCurrency = 'current' | 'needs-install' | 'unverified';

interface ProfileObservation {
  currency: ProfileCurrency;
  /** Current profile state only; it cannot prove what an already-open task loaded. */
  installed: boolean | undefined;
}

type UnverifiedReason =
  | 'install-required'
  | 'marker-repair-required'
  | 'not-selected'
  | 'profile-unverified'
  | 'proof-untrusted'
  | 'proof-unverified'
  | 'restart-required';

type HookResultOptions = {
  installed?: boolean;
  observedPluginVersion?: string;
} & (
  | { verification: 'current'; reason: 'current' }
  | { verification: 'older-observed'; reason: UnverifiedReason }
  | { verification: 'unverified'; reason: UnverifiedReason }
);

type NonCurrentVerification =
  | { observedPluginVersion: string | undefined; verification: 'older-observed' }
  | { observedPluginVersion?: never; verification: 'unverified' };

function sessionStartFromInput(rawInput: string): ParsedSessionStartInput {
  try {
    const input = JSON.parse(rawInput) as SessionStartInput;
    const sessionId = input.session_id?.trim();
    return {
      sessionId: sessionId === '' ? undefined : sessionId,
      shouldRecheckProof:
        typeof input.source === 'string' && SESSION_START_SOURCES.has(input.source),
    };
  } catch {
    return { sessionId: undefined, shouldRecheckProof: false };
  }
}

function sleep(durationMs: number): void {
  Atomics.wait(SLEEP_BUFFER, 0, 0, durationMs);
}

function observeSessionProofWithRecheck(
  projectDirectory: string,
  sessionId: string,
  options: {
    environment: NodeJS.ProcessEnv;
    observe: typeof observeCodexSessionProof;
    shouldRecheck: boolean;
    wait: (durationMs: number) => void;
  },
): CodexSessionProofObservation {
  let proof = options.observe(projectDirectory, sessionId, options.environment);
  if (!options.shouldRecheck || proof.status === 'current' || proof.status === 'untrusted') {
    return proof;
  }

  for (let attempt = 0; attempt < PROOF_RECHECK_ATTEMPTS; attempt += 1) {
    options.wait(PROOF_RECHECK_INTERVAL_MS);
    proof = options.observe(projectDirectory, sessionId, options.environment);
    if (proof.status === 'current' || proof.status === 'untrusted') return proof;
  }
  return proof;
}

function additionalContext(message: string): string {
  return `${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: message,
    },
  })}\n`;
}

function hookResult(body: string, options: HookResultOptions): CliResult {
  const protectionIsCurrent = options.verification === 'current';
  return createResult({
    state: 'healthy',
    changed: false,
    presentation: { kind: 'raw', body },
    data: {
      command: 'codex bootstrap',
      protected_in_current_task: protectionIsCurrent ? true : undefined,
      protection_verification: options.verification,
      profile_plugin_installed: options.installed,
      observed_plugin_version: options.observedPluginVersion,
      reason: options.reason,
    },
  });
}

function observeProfilePlugin(
  cwd: string,
  environment: NodeJS.ProcessEnv,
  observe: typeof observeCodexMigrationResult,
): ProfileObservation {
  try {
    const plugin = observe(cwd, environment).plugin;
    if (plugin.observation !== 'observed' || plugin.enabled === null) {
      return { currency: 'unverified', installed: undefined };
    }
    return {
      currency:
        plugin.enabled && codexPluginVersionMatchesPackage(plugin) ? 'current' : 'needs-install',
      installed: plugin.installed,
    };
  } catch {
    return { currency: 'unverified', installed: undefined };
  }
}

function unverifiedContext(detail: string): string {
  return additionalContext(`${UNVERIFIED_PROTECTION} ${detail}`);
}

function protectionContext(
  detail: string,
  proof: CodexSessionProofObservation | undefined,
): string {
  return proof?.status === 'prior-observed'
    ? additionalContext(`${OBSERVED_RUNTIME} ${detail}`)
    : unverifiedContext(detail);
}

function verificationOptions(
  proof: CodexSessionProofObservation | undefined,
): NonCurrentVerification {
  return proof?.status === 'prior-observed'
    ? {
        observedPluginVersion: proof.plugin_version ?? undefined,
        verification: 'older-observed',
      }
    : { verification: 'unverified' };
}

function profileRestartDetail(
  markerIssue: CodexActivationMarkerIssue | undefined,
  priorProtectionObserved: boolean,
): string {
  if (markerIssue === 'malformed') return PROFILE_MARKER_REPAIR_REQUIRED;
  if (markerIssue === 'identity-mismatch') return PROFILE_MARKER_VERSION_REPAIR_REQUIRED;
  if (markerIssue === 'package-unavailable') return PROFILE_IDENTITY_UNAVAILABLE;
  return priorProtectionObserved ? OBSERVED_PROFILE_RESTART_REQUIRED : PROFILE_RESTART_REQUIRED;
}

function profileVerificationReason(
  markerIssue: CodexActivationMarkerIssue | undefined,
  restartRequired: boolean,
  proof: CodexSessionProofObservation | undefined,
): UnverifiedReason {
  if (markerIssue === 'package-unavailable') return 'profile-unverified';
  if (markerIssue !== undefined) return 'marker-repair-required';
  if (restartRequired) return 'restart-required';
  return proof?.status === 'untrusted' ? 'proof-untrusted' : 'proof-unverified';
}

function currentProfileBootstrapResult(
  environment: NodeJS.ProcessEnv,
  installed: boolean | undefined,
  sessionProof: CodexSessionProofObservation | undefined,
): CliResult {
  const priorProtectionObserved = sessionProof?.status === 'prior-observed';
  const restartRequired = priorProtectionObserved || codexActivationIsPending(environment);
  const markerIssue = codexActivationMarkerIssue(environment);
  const restartDetail = profileRestartDetail(markerIssue, priorProtectionObserved);
  return hookResult(
    protectionContext(restartRequired ? restartDetail : PROFILE_PROOF_UNVERIFIED, sessionProof),
    {
      installed,
      reason: profileVerificationReason(markerIssue, restartRequired, sessionProof),
      ...verificationOptions(sessionProof),
    },
  );
}

function unprovenSessionBootstrapResult(
  projectDirectory: string,
  environment: NodeJS.ProcessEnv,
  observe: typeof observeCodexMigrationResult,
  sessionProof: CodexSessionProofObservation | undefined,
): CliResult {
  const taskVerification = verificationOptions(sessionProof);
  const before = observeProfilePlugin(projectDirectory, environment, observe);
  if (before.currency === 'unverified') {
    return hookResult(
      protectionContext(
        `Safeword's Codex profile state could not be verified. Run \`${INSTALL_COMMAND}\` in this repository or check \`safeword codex status\`.`,
        sessionProof,
      ),
      { reason: 'profile-unverified', ...taskVerification },
    );
  }
  if (before.currency === 'current') {
    return currentProfileBootstrapResult(environment, before.installed, sessionProof);
  }
  return hookResult(protectionContext(INSTALL_REQUIRED_ADVISORY, sessionProof), {
    installed: before.installed,
    reason: 'install-required',
    ...taskVerification,
  });
}

function resolveBootstrapSessionProof(
  projectDirectory: string,
  rawInput: string,
  environment: NodeJS.ProcessEnv,
  options: {
    observeSessionProof?: typeof observeCodexSessionProof;
    sleep?: (durationMs: number) => void;
  },
): CodexSessionProofObservation | undefined {
  const { sessionId, shouldRecheckProof } = sessionStartFromInput(rawInput);
  if (sessionId === undefined) return undefined;
  return observeSessionProofWithRecheck(projectDirectory, sessionId, {
    environment,
    observe: options.observeSessionProof ?? observeCodexSessionProof,
    shouldRecheck: shouldRecheckProof,
    wait: options.sleep ?? sleep,
  });
}

export function bootstrapCodexPlugin(
  cwd: string,
  rawInput: string,
  options: {
    environment?: NodeJS.ProcessEnv;
    observe?: typeof observeCodexMigrationResult;
    observeSessionProof?: typeof observeCodexSessionProof;
    sleep?: (durationMs: number) => void;
  } = {},
): CliResult {
  const environment = options.environment ?? process.env;
  const projectDirectory = resolveCodexProjectDirectory(cwd, environment);
  if (!projectSelects(projectDirectory, 'codex') || existsSync(codexOptOutPath(environment)))
    return hookResult('', { reason: 'not-selected', verification: 'unverified' });
  const sessionProof = resolveBootstrapSessionProof(
    projectDirectory,
    rawInput,
    environment,
    options,
  );
  if (sessionProof?.status === 'current') {
    return hookResult('', { reason: 'current', verification: 'current' });
  }
  return unprovenSessionBootstrapResult(
    projectDirectory,
    environment,
    options.observe ?? observeCodexMigrationResult,
    sessionProof,
  );
}
