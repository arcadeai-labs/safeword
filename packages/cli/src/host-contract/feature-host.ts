/** Public feature labels map to the existing installation and evidence keys. */
export const featureHosts = {
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Grok Build',
  opencode: 'OpenCode V2',
} as const;

export type FeatureHost = (typeof featureHosts)[keyof typeof featureHosts];

export function featureAgent(host: string) {
  return Object.keys(featureHosts).find(
    key => featureHosts[key as keyof typeof featureHosts] === host,
  );
}
