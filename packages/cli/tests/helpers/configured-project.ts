import { cpSync } from 'node:fs';

import { afterAll, beforeAll } from 'vitest';

import {
  createConfiguredProject,
  createTemporaryDirectory,
  removeTemporaryDirectory,
} from '../helpers.js';

/** Run setup once per suite. Each command gets its own files, including Git state. */
export function useConfiguredProject(): (directory: string) => void {
  let template: string;

  beforeAll(async () => {
    template = createTemporaryDirectory();
    await createConfiguredProject(template);
  });

  afterAll(() => {
    if (template) removeTemporaryDirectory(template);
  });

  return directory => {
    cpSync(template, directory, { recursive: true, verbatimSymlinks: true });
  };
}
