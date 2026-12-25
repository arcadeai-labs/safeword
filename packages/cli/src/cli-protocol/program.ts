import nodePath from 'node:path';
import process from 'node:process';

import type { OutputConfiguration } from 'commander';
import { Command, CommanderError } from 'commander';

import { installCliCrashCapture } from '../self-report-capture.js';
import { error } from '../utils/output.js';
import { VERSION } from '../version.js';
import { commandFamilies, findCommandDefinition } from './catalog.js';
import { addGlobalOptions } from './execute.js';
import { machineOutputRequested } from './machine-output.js';
import { addDefinitionOptions, registerPublicCommandCatalog } from './register.js';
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
  const boundaryDefinition = findCommandDefinition('boundary');
  const boundary = program
    .command(boundaryDefinition.registration.syntax, { hidden: true })
    .description(boundaryDefinition.description);
  addDefinitionOptions(boundary, boundaryDefinition);
  boundary.action(async options => {
    const { boundary: runBoundary } = await import('../commands/boundary.js');
    await runBoundary(options);
  });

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

export function createCliProgram(): Command {
  const program = new Command()
    .name('safeword')
    .description('CLI for setting up and managing Safeword development environments')
    .version(VERSION);
  program.exitOverride();
  addGlobalOptions(program);
  registerPublicCommandCatalog(program);
  registerInternalCommands(program);
  return program;
}

export function configureCliOutput(program: Command, config: OutputConfiguration): void {
  program.configureOutput(config);
  for (const command of program.commands) configureCliOutput(command, config);
}

export async function runCli(argv: readonly string[]): Promise<void> {
  installCliCrashCapture();
  const machineOutput = machineOutputRequested(argv.slice(2));
  const program = createCliProgram();
  configureCliOutput(program, {
    writeErr: output => {
      if (!machineOutput) process.stderr.write(output);
    },
  });

  try {
    await program.parseAsync([...argv]);
  } catch (parseError: unknown) {
    if (isCommanderError(parseError) && parseError.exitCode === 0) {
      process.exitCode = 0;
    } else if (machineOutput && isCommanderError(parseError)) {
      const result = createResult({
        state: 'failed',
        errors: [
          {
            code: 'CLI_ARGUMENT_INVALID',
            message: parseError.message,
            retryable: false,
          },
        ],
      });
      process.stdout.write(`${renderJsonResult(result)}\n`);
      process.exitCode = 1;
    } else if (isCommanderError(parseError)) {
      process.exitCode = parseError.exitCode;
    } else {
      error(parseError instanceof Error ? parseError.message : String(parseError));
      process.exitCode = 1;
    }
  }
}
