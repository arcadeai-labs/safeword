import nodePath from 'node:path';

// Shared by source commands, the compiled CLI and installed plugin runtimes.
const directory = nodePath.basename(import.meta.dirname);

export function packageRoot(): string {
  return directory === 'dist' || directory === 'runtime'
    ? nodePath.dirname(import.meta.dirname)
    : nodePath.resolve(import.meta.dirname, '../..');
}

export function packagedCliPath(): string {
  return nodePath.join(packageRoot(), directory === 'runtime' ? 'runtime' : 'dist', 'cli.js');
}
