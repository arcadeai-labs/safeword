# Maintain Safeword’s reasoning skills

Safeword assembles two skills from versioned Arcade Reasoning guides and local engineering instructions. Contributors and installed plugins need no Arcade credentials or separate reasoning plugin.

| Pinned guide in `vendor/arcade-reasoning/` | Editable file here   | Safeword command   |
| ------------------------------------------ | -------------------- | ------------------ |
| `figure-it-out.md`                         | `figure-it-out.md`   | `/figure-it-out`   |
| `find-blind-spots.md`                      | `scope-discovery.md` | `/scope-discovery` |

The pinned guides come from Arcade’s own Arcade Reasoning plugin, version 0.5.1, and are included here with the maintainer’s permission.

Edit the local file for Safeword’s description, tools, project rules and examples. Keep one `<!-- arcade-reasoning -->` marker. The generator inserts the shared body there and keeps Safeword’s frontmatter. Direct edits to either generated `templates/skills/.../SKILL.md` fail the build.

Change general reasoning guidance upstream. For an update, review both complete guides and the release pin in `vendor/arcade-reasoning/manifest.json`. The hashes detect drift. Review the content for unexpected instructions, dependencies or references to unavailable files.

From the Safeword root, regenerate the templates before dependency installation if the inputs changed. The install step runs the build check.

```sh
scripts/dev bun packages/cli/scripts/generate-reasoning.ts
scripts/dev bun scripts/parity-check.ts --fix
scripts/dev bun packages/cli/scripts/check-generated-surfaces.ts --fix
scripts/dev bun scripts/parity-check.ts
scripts/dev bun run test tests/scripts/generate-reasoning.test.ts
```

Use a checkout with release tags for the historical catalogue. Inspect the generated changes alongside the inputs. To check just the assembled templates offline, run `scripts/dev bun packages/cli/scripts/generate-reasoning.ts --check`.
