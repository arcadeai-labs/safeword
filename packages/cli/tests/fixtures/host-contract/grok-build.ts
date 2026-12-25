import releases from '../../../src/lifecycle/host-releases.json' with { type: 'json' };

// Keep the public version distinct so a fixture cannot pass by reading the wrong number.
export const grokBuildBanner = `grok ${releases.cursorCli.version} (abc123, public 1.0.0) [unified]`;
