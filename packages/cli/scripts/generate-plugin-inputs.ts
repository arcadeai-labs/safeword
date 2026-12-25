import { generateDeliveryCompatibilityRubric } from './generate-delivery-compatibility-rubric.js';
import { generateExecutionPlanRubric } from './generate-execution-plan-rubric.js';
import { generatePlanRubric } from './generate-plan-rubric.js';
import { generateQualityRubric } from './generate-quality-rubric.js';
import { generateRedRubric } from './generate-red-rubric.js';
import { generateScenarioRubric } from './generate-scenario-rubric.js';
import { generateTestingCore } from './generate-testing-core.js';

/** --fix refreshes shared inputs even when the marketplace snapshots stay frozen. */
export function generatePluginInputs(check: boolean): void {
  generateTestingCore(check);
  const rubricResults = [
    generateScenarioRubric(check),
    generatePlanRubric(check),
    generateExecutionPlanRubric(check),
    generateDeliveryCompatibilityRubric(check),
    generateQualityRubric(check),
    generateRedRubric(check),
  ];
  if (check && rubricResults.includes('stale')) {
    throw new Error(
      'Cannot build a marketplace candidate while a generated runtime rubric is stale.',
    );
  }
}
