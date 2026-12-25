import { type AgentIntegration, parseAgentSelection } from '../cli-protocol/agent-selection.js';
import { projectInstallAgents } from '../packs/config.js';
import { hasSafewordProjectMarker } from '../utils/configured-paths.js';

/** A profile makes skills discoverable. Only an enrolled project selects enforcement. */
export function projectSelects(cwd: string, agent: AgentIntegration): boolean {
  if (!hasSafewordProjectMarker(cwd)) return false;
  const selection = parseAgentSelection(projectInstallAgents(cwd));
  if (!selection.ok) throw new Error('Repair Safeword project selection.');
  return selection.selection.agents.includes(agent);
}
