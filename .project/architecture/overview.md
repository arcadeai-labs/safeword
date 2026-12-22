# Overview

## Tech Stack

The npm CLI supports Node and ships the ESLint presets. The native plugin CLI bundles and hooks run under Bun. The separately deployed relay uses Node’s built-in SQLite driver so deploying it requires no native npm addon. See the [CLI manifest](../../packages/cli/package.json) and [relay manifest](../../packages/retro-relay/package.json) for supported Node versions and the [pack registry](../../packages/cli/src/packs/registry.ts) for supported languages.
