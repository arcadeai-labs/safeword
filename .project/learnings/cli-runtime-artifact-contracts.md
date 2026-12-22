# CLI runtime artifact contracts

Covers: npm distribution, native plugin bundles, Node, Bun, `__require` errors.

When diagnosing a CLI startup failure, identify the exact artifact before
changing the build. The npm package ships two different CLI entry points.

- `dist/cli.js` is the npm binary built with tsup for the Node versions in
  `packages/cli/package.json`'s `engines` field.
- `codex-plugin/runtime/cli.js` and the corresponding Claude `plugin/runtime/cli.js`
  are self-contained bundles built with `target: 'bun'`. Native plugin hooks and
  skills invoke these with Bun.

In issue #9797, the published `safeword@2.1.1` tarball's `dist/cli.js` ran
`doctor --agents=none --offline --json --no-input` on Node 22, 24 and 26. The
native Codex bundle from the same tarball threw `TypeError: __require is not a
function` on all three because Bun's generated loader uses `import.meta.require`.

For similar reports, install the reported npm tarball in a disposable directory,
invoke `dist/cli.js` with Node, then exercise the native runtime separately with
Bun. Inspect each executable's shebang and the actual hook command as part of
diagnosis. Treat the two build contracts independently when changing generators.
