import path from 'node:path';

import { antigravityCases, hostContractFeature } from './native-contract-cases.js';

export default {
  paths: antigravityCases().map(row => `${hostContractFeature}:${row.line}`),
  import: [
    path.resolve(import.meta.dirname, '../../../../../steps/consistent-host-antigravity.steps.ts'),
  ],
};
