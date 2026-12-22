import { rmSync } from 'node:fs';
import nodePath from 'node:path';

import { expect, onTestFinished } from 'vitest';

import type {
  callbackSourceCoverage,
  codexOuterCallCoverage,
} from '../../src/host-contract/source-ownership.js';
import type { HostHandlerRegistration } from '../../src/lifecycle/integrations.js';
import {
  createContractRepoFixture,
  runContractRepoCheck,
} from '../helpers/contract-repo-fixture.js';

type Facet = {
  composition_id: string;
  behavior_id: string;
  owner: string;
  registration_index: number;
  complete: boolean;
  declared_guarantee: string;
};

export interface RegistrationReport {
  findings: { code: string; metadata?: Record<string, unknown> }[];
  data: {
    inventory_complete: boolean;
    admission_eligible: boolean;
    handler_inventory: HostHandlerRegistration[];
    behavior_bindings: unknown[];
    handler_facets: Facet[];
    callback_boundaries: ReturnType<typeof callbackSourceCoverage>['boundaries'];
    callback_resources: ReturnType<typeof callbackSourceCoverage>['resources'];
    outer_call_coverage: ReturnType<typeof codexOuterCallCoverage>['coverage'];
    behavior_adoptions: {
      behavior_id: string;
      host: string;
      owner: string;
      source_family?: string;
      guarantees: string[];
      trigger: string;
      registration_index: number;
    }[];
  };
}

// Source mutations exercise the registration graph. Clean checks also verify generated packages.
export function registrationFixture(scope: 'source' | 'all') {
  const root = createContractRepoFixture({ generated: scope === 'all' });
  onTestFinished(() => {
    rmSync(nodePath.dirname(root), { recursive: true, force: true });
  });
  return {
    root,
    report: (): RegistrationReport => {
      const result = runContractRepoCheck(root, scope);
      if (scope === 'all') expect(result.status).toBe(0);
      return JSON.parse(result.output);
    },
  };
}
