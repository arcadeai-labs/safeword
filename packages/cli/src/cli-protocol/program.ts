import nodePath from 'node:path';
import process from 'node:process';

import type { OutputConfiguration } from 'commander';
import { Command, CommanderError } from 'commander';

import { installCliCrashCapture, recordCliCrash, recordCliGap } from '../self-report-capture.js';
import { error } from '../utils/output.js';
import { VERSION } from '../version.js';
import { commandFamilies, findCommandDefinition } from './catalog.js';
import { addGlobalOptions } from './execute.js';
import { machineOutputRequested } from './machine-output.js';
import {
  addDefinitionOptions,
  type RegisterCatalogOptions,
  registerPublicCommandCatalog,
} from './register.js';
import { createResult, renderJsonResult } from './result.js';

function isCommanderError(value: unknown): value is CommanderError {
  if (value instanceof CommanderError) return true;
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { code?: unknown; exitCode?: unknown; message?: unknown };
  return (
    typeof candidate.code === 'string' &&
    candidate.code.startsWith('commander.') &&
    typeof candidate.exitCode === 'number' &&
    typeof candidate.message === 'string'
  );
}

function registerInternalCommands(program: Command): void {
  const hookDefinition = findCommandDefinition('hook codex');
  const hookFamily = commandFamilies.find(family => family.route === 'hook');
  if (hookFamily === undefined) throw new Error('Missing hook command family contract');
  const hook = program
    .command(hookFamily.route, { hidden: hookFamily.visibility === 'hidden' })
    .description(hookFamily.description);
  const scenarioHandoffDefinition = findCommandDefinition('hook scenario-handoff');
  hook.command(scenarioHandoffDefinition.registration.syntax, { hidden: true }).action(async () => {
    const { readFileSync } = await import('node:fs');
    const { nativeScenarioEvent } = await import('../review/scenario-handoff.js');
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return;
    const event = JSON.parse(raw);
    console.log(JSON.stringify(nativeScenarioEvent(event.cwd, event, 'claude')));
  });
  const goLintDefinition = findCommandDefinition('hook go-lint');
  const goLintHook = hook.command(goLintDefinition.registration.syntax, { hidden: true });
  addDefinitionOptions(goLintHook, goLintDefinition);
  goLintHook.action(
    async (options: {
      file?: string;
      projectRoot?: string;
      originalCwd?: string;
      fix?: boolean;
    }) => {
      const { goLint } = await import('../commands/go-lint.js');
      console.log(JSON.stringify(await goLint(options)));
    },
  );

  hook
    .command(findCommandDefinition('hook portable').registration.syntax, { hidden: true })
    .action(async (behavior: string) => {
      process.env.SAFEWORD_AGENT_RUNTIME ||= 'antigravity';
      const { readFileSync } = await import('node:fs');
      const { dispatchPortableHook } = await import('../antigravity/hooks.js');
      const raw = readFileSync(0, 'utf8').trim();
      if (!raw) return;
      const root = nodePath.resolve(nodePath.dirname(process.argv[1] ?? ''), '..');
      const response = dispatchPortableHook(behavior, JSON.parse(raw), root);
      if (response) process.stdout.write(JSON.stringify(response));
    });

  const hookCodex = hook
    .command(hookDefinition.registration.syntax, { hidden: true })
    .description(hookDefinition.description);
  addDefinitionOptions(hookCodex, hookDefinition);
  hookCodex.action(async (event: string, options: { pluginHook?: boolean }) => {
    const { codexHook } = await import('../commands/codex-hook.js');
    await codexHook(event, { pluginHook: options.pluginHook === true });
  });

  const codexHookDefinition = findCommandDefinition('codex-hook');
  program
    .command(codexHookDefinition.registration.syntax, { hidden: true })
    .description(codexHookDefinition.description)
    .action(async (event: string) => {
      const { codexHook } = await import('../commands/codex-hook.js');
      await codexHook(event);
    });

  const featureDirectoriesDefinition = findCommandDefinition('feature-directories');
  program
    .command(featureDirectoriesDefinition.registration.syntax, { hidden: true })
    .description(featureDirectoriesDefinition.description)
    .action(async () => {
      const { featureDirectories } = await import('../commands/feature-directories.js');
      featureDirectories(process.cwd());
    });
}

export function createCliProgram(catalogOptions?: RegisterCatalogOptions): Command {
  const program = new Command()
    .name('safeword')
    .description('CLI for setting up and managing Safeword development environments')
    .version(VERSION);
  program.exitOverride();
  addGlobalOptions(program);
  registerPublicCommandCatalog(program, catalogOptions);
  registerInternalCommands(program);
  return program;
}

export function configureCliOutput(program: Command, config: OutputConfiguration): void {
  program.configureOutput(config);
  for (const command of program.commands) configureCliOutput(command, config);
}

// Scope these hints to the command that rejected the flag. Review routes and
// the legacy Claude installer still accept --scope.
function migrationHint(command: string, message: string): string | undefined {
  const option = /^error: unknown option '([^'=]+)(?=['=])/u.exec(message)?.[1];
  if (option === '--scope') {
    return command === 'uninstall'
      ? 'Uninstall affects this project by default. Omit --scope, or use --profile with explicit --agents for profile removal.'
      : 'Omit --scope for a normal install. Plugins install in your user profile. Use --agents=none for project files only.';
  }
  if (command === 'uninstall') return undefined;
  if (option === '--no-migrate-namespace') {
    return 'Omit --no-migrate-namespace. Safeword keeps the existing namespace.';
  }
  if (option === '--migrate-namespace') {
    return 'Automatic migration was removed. Omit --migrate-namespace to keep your files in place. To move them, relocate the directory and set paths.projectRoot in .safeword/config.json.';
  }
  return undefined;
}

function configureMigrationHints(program: Command): () => string {
  let hint: string | undefined;
  for (const command of program.commands) {
    if (!['install', 'upgrade', 'uninstall'].includes(command.name())) continue;
    command.configureOutput({
      outputError(message, write) {
        hint = migrationHint(command.name(), message);
        write(hint ? `${message}${hint}\n` : message);
      },
    });
  }
  return () => (hint ? `\n${hint}` : '');
}

export async function runCli(argv: readonly string[]): Promise<void> {
  installCliCrashCapture();
  const machineOutput = machineOutputRequested(argv.slice(2));
  const program = createCliProgram({
    onHandlerCrash: (handlerError, commandName, cwd) => {
      const topCommand = commandName.split(' ', 1)[0] ?? 'cli';
      recordCliCrash(handlerError, ['node', 'safeword', topCommand], cwd);
    },
  });
  configureCliOutput(program, {
    writeErr: output => {
      if (!machineOutput) process.stderr.write(output);
    },
  });

  const hintSuffix = configureMigrationHints(program);
  try {
    await program.parseAsync([...argv]);
  } catch (parseError: unknown) {
    if (isCommanderError(parseError) && parseError.exitCode === 0) {
      process.exitCode = 0;
    } else if (machineOutput && isCommanderError(parseError)) {
      recordCliGap(parseError, argv);
      const result = createResult({
        state: 'failed',
        errors: [
          {
            code: 'CLI_ARGUMENT_INVALID',
            message: parseError.message + hintSuffix(),
            retryable: false,
          },
        ],
      });
      process.stdout.write(`${renderJsonResult(result)}\n`);
      process.exitCode = 1;
    } else if (isCommanderError(parseError)) {
      recordCliGap(parseError, argv);
      process.exitCode = parseError.exitCode;
    } else {
      recordCliCrash(parseError, argv);
      error(parseError instanceof Error ? parseError.message : String(parseError));
      process.exitCode = 1;
    }
  }
}
