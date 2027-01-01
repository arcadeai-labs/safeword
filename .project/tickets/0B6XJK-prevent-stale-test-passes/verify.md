# Test environment verification

## Verify Checklist

**Test Suite:** The combined run at `3fb2e6b5` passed 12,226 CLI tests with 18 skips. The OpenCode test selected a real reviewer instead of its stub. After isolating the test and applying the remaining fixes, 732 tests passed in 25 files with one skip. That run included the OpenCode test, completion hooks, dependency checks, review tests and acceptance proof tags. The entire CLI suite was not repeated on the final tree.

**Gherkin:** All 482 acceptance scenarios and 9,037 steps passed on the rerun.

**Build:** The repository build and the focused CLI rebuild passed.

**Lint:** Changed TypeScript and Python files passed lint. All five generated surfaces, 226 template pairs and seven contracts passed.

**Typecheck:** TypeScript passed. The same mypy check reported 12 errors on `06f5c23c`, 21 on the combined branch and 10 after the Harbor fixes. All remaining errors also occurred on main. The Harbor suite ran 171 tests with six skips and no failures.

**Scenarios:** The regression cases below cover both completion paths.

**Refactor:** The runner resolves the unit and acceptance commands together, checks the installation before cache reuse and checks again after successful execution.

**PR Scope:** ✅ PR #119 covers installation freshness and the plan resolution needed to check the right directories. No piggybacked changes. Earlier combined-branch results below are historical.

**Dep Drift:** `semver` 7.8.6 was already locked. The CLI declares it directly and adds `@types/semver` 7.8.0 for development. Bun reported the same eight moderate and four low advisories on the branch and main.

**Parent Epic:** N/A

## Reproduction and recovery

A local tarball lets npm install offline. The test command exits zero and appends a line to a counter.
Run `scripts/dev bun run --cwd packages/cli test tests/integration/test-dependency-freshness.test.ts tests/test-plan/dependencies.test.ts`.

- Stop and ticket close initially allowed both kinds of drift with and without a cached pass.
  Changing only the installed version left the Git tree unchanged. Updating the lockfile and
  manifest triggered another passing run against the old installation.
- All eight combinations now block before running the script and remove the pass record.
  The same script run directly still succeeds. After `npm ci` the gate runs the suite once,
  then reuses that result on an unchanged checkout.
- Missing evidence, a missing runner, a mid-run deletion, a shadowing workspace package, an
  independently installed child and indirect package changes have dedicated checks. A JS project
  without a test command and a Python lane retain their previous behavior.
- Additional local probes installed a fixture with pnpm 11.25.0, Yarn 1.22.22, Yarn 4.19.0
  and Bun 1.4.4. Each accepted the fresh installation, rejected a replaced package and returned
  the original key after restoration. The repository's isolated Bun workspace also passed.
  Real Yarn Classic and Yarn 4 workspace installs accepted a local member at 1.2.0 for `^1.0.0`
  and refused it at 2.0.0.

## Independent review and follow-up

Claude identified indirect package changes, a delegated test in a standalone child,
Yarn workspace links and version ranges, and a symlinked root. Each reproduced before
the corresponding fix. The tests exercise these conditions and both completion paths.

A later review asked whether pnpm omits platform-specific resolutions from its
installed lockfile. I checked a real Darwin arm64 install of `esbuild@0.28.2` under
pnpm 9.15.9, 10.34.10, 11.25.0 and 12.31.0. In each empty fixture I ran `pnpm install --lockfile-only --ignore-scripts`,
then `pnpm install --frozen-lockfile --ignore-scripts`. Only the host-specific binary
package and esbuild were installed. The project lockfile and `node_modules/.pnpm/lock.yaml`
were byte-identical at 8,542 bytes in each case. The verifier accepted those installations. The
comparison stays strict because accepting an arbitrary subset would allow a missing
required resolution.

The Yarn follow-up reproduced a clean Yarn 4.19.0 node-modules installation of
`typescript@^5.9.3` blocked by a built-in compatibility patch. The check now uses the
patched resolution in the lockfile. A real immutable install passed, a replaced
TypeScript manifest at 5.9.2 failed, and restoring 5.9.3 recovered the original key.
A separate probe confirmed that a local link shadowing a Yarn 4 registry dependency
is refused, even if it has the same package name and version.

Claude approved the checker and its focused tests in review
`ecbcda18-124b-4084-b79c-8ebf1e829267`. Follow-up changes addressed nonblocking
comments on Yarn Classic directory records, Yarn 4 projects without a root name and
test isolation from the host Bun cache. Both Yarn cases reproduced on real installs
before the follow-up and passed afterward. These later edits are covered by tests
but are outside that review snapshot.

The workspace already resolved `semver@7.8.6`. Bun generated the lockfile update and
the subsequent frozen install required no changes. Both the built CLI under Node and
the CLI under Bun accepted the current checkout. Their keys were stable within each
runtime and differed across runtimes, so a runtime switch can trigger a fresh run.

## Upstream and standalone verification

PR #110 removed the raw JSON format option. The runner uses the supported `--json` envelope.
The real test and acceptance plans returned the same dependency key in this checkout.
Their first checks took 5.4 seconds and 1.9 seconds respectively during concurrent local builds.
These measurements do not establish a bound for large workspaces.

Claude approved all 18 paths in review `67392ce3-a692-4bb8-b96c-1a6f6b7be4bf`.
Safeword accepted the implementation stamp before the ticket advanced to verification.
The phase update and this report came afterward. No production code changed in that step.

The frozen installation, CLI type check, generated files and changed-file lint checks passed.
Bun reported five moderate and three low advisories across four pre-existing dependencies.
None concerned the added semver packages.

## Limits

For literal commands in the selected root script, the installation check recognizes
`npm run` and `npm run-script` with `--prefix` before the argument separator, plus the
existing Bun and Yarn `--cwd` and pnpm `--dir` or `-C` script forms. It does not follow
`cd`, other scripts or computed paths. A directory named by a script can be ignored
by Git or be a standalone sibling. Workspace discovery stops at the project root.

The check covers installed versions and package manager records. It cannot detect an edit to
a package's implementation that preserves those values. An isolated Bun install has local store
links. A hoisted Bun install needs a matching cached package manifest. If no npm lockfile exists, restore the intended lockfile before running npm ci.
Try an isolated Bun layout only in a disposable checkout if the normal cache cannot be recovered.
Unsupported layouts can require a clean checkout. Yarn Plug'n'Play needs a separate node-modules install for verification.

## Follow-up checks on December 31

Claude approved the final dependency checker and unit tests in review `a170c850-0a6e-4ab7-a71a-8f89decc3f05`. The installed CLI requires supported Node versions starting at 22.22.3. Yarn path-style workspace selectors can still fail verification. For Bun archives and Git installs, the lock supplies an installation tag rather than a registry version. No check here proves the integrity of installed source files.

The changes cover the reported false passes and false refusals within the existing version and installation-record check. The suite checks package metadata. An edit to package contents at the same version, a forged installation record or support for every package-manager protocol is outside this task. Verification does not install or repair packages.

- On npm 11.16.0 a nested has-flag 3.0.0 shadowed a hoisted 4.0.0. Both completion paths refused to reuse or run the test until npm ci. A clean shrinkwrap-only install passed. On npm 12.2.3 a missing package-lock.json prompted the rename needed for npm ci. Conflicting locks followed each installed npm version.
- A fresh two-suite run went from four plan requests to two. An unchanged pass needs one. The runner still checks again after a successful execution. With the final dependency checks in both variants, six alternating warm measurements of local planning had medians of 2,133 ms with separate requests and 1,286 ms with shared requests. The plans and dependency keys matched. Acceptance tests were running in the background.
- pnpm 11.25.0 selected the member declared under components rather than an unrelated packages folder. Removing its dependency invalidated the cached pass. A frozen reinstall recovered.
- Yarn 4.19.0 omitted the unused platform builds for esbuild 0.28.2. A clean immutable install passed. A stale or removed Mac binary and an unexpected nested Windows copy failed.
- Bun 1.4.4 accepted the original hoisted layout when given its original cache and also verified an isolated install in another checkout. A local tarball, a tarball URL, Git and GitHub each passed with their own installation marker and failed when it was removed.
- pnpm and both Yarn generations accepted a scoped alias and indirect aliases from @isaacs/cliui 8.0.2. The checker compares the published name and version at the alias location.
- npm, Bun, pnpm and Yarn 1 and 4 each accepted a project with only optional dependencies and refused both an altered has-flag version and an altered platform package under esbuild. All ten changes previously reused the empty dependency key.
- Bun accepted gensync 1.0.0-beta.2 in hoisted and isolated installs. In the hoisted case Bun stores a hash of the suffix in its cache. The check still compares the full manifest.
- A real Yarn 4 root override selected has-flag 3.0.0 for supports-color 7.2.0. Changing the override to 3.1.0 without reinstalling blocked the pass.
- A root npm script invoking a frontend folder outside the conventional package directories now refuses drift there. This covers explicit local delegations understood by the existing parser.
- A failed mise pin and an invalid installation produced both diagnostics without claiming the test executed.

The OpenCode integration fixture also inherited real reviewer tools. Its isolated reproduction attempted Claude instead of staying inside the test. The corrected fixture passed three consecutive standalone runs using the intended Codex stub.

The delegated frontend regression also reproduced when the root separately declared packages/* as a workspace. Explicit nonmembers now retain their independent installation check. The pnpm 11 direct override fixture accepted the configured version and refused a changed setting without a reinstall. npm 11 left a version 1 lockfile unchanged after a clean install, so the diagnostic now explains how to upgrade and review the lockfile first. The updated version 3 fixture passed.

A clean Bun directory package with a locked child passed and a stale child was refused. For the direct pnpm override, 9.15.9 and 10.34.10 applied the package.json setting while 11.25.0 ignored it. The verification follows the installed manager. Yarn 4.19.0 accepted bare and descriptor-specific registry selectors in the order declared. Changing a matching pin invalidated the pass. Unrelated selectors had no effect.

The next independent review found four more cases. A real Yarn 4 installation of react-dom 18.3.1 with a peer context now passes at its recorded path and fails with only a different path on record. pnpm 11 accepted a local directory package and refused its stale version. A direct reference to $has-flag and a matching version selector passed. With supports-color 7.2.0, changing just the indirect has-flag override from 3.0.0 to 2.0.0 without installing was refused on pnpm, Bun and npm.

For override drift, pnpm records the effective settings, Bun records global pins and npm records resolved versions. This check covers those records, including global npm semver constraints. It does not reproduce package manager resolution, nested or parent-specific override precedence, all optional platform rules, or arbitrary selector and protocol syntax. An npm rule change that still permits the installed version cannot be distinguished from a fresh install using only that evidence.

On Yarn Classic 1.22.22 a transitive resolution and the child's original range shared one lock entry. Changing the resolution to a different version without reinstalling was refused. A direct dependency continued to use its own installed version. Only installed optional dependencies are checked. Missing optional packages may legitimately be omitted by the package manager. This does not validate every manifest edit against the lockfile in the absence of installed dependencies or add support for unrecorded bundled dependencies.

A root with just React as an installed peer now refuses a stale copy on npm, pnpm and Bun. Bun also refused a stale auto-installed React peer of react-dom. When a parent provides a different locked peer than the hoisted copy, the checker verifies that provider first. This repository exercises that case with fdir and picomatch. npm 11 legitimately hoisted the parent-specific child pin above a conflicting global pin. For conflicting names, the check uses the two inventories and the installed version. It cannot reconstruct the winning parent-specific rule.

## Standalone PR #119 after the main update

Two delegated frontend cases reused stale dependencies before the fix. One ran
a version check first and the other passed extra arguments to a different test
script. Stop and ticket close now both request a clean installation without
running the stale child. The focused CLI suite passed 350 tests in 16 files.
TypeScript and all five generated surfaces passed. The full suite runs in CI.

Subsequent live checks reproduced a custom-only script in an independently
installed child under packages and changed catalog ranges in clean pnpm 11.25.0
and Bun 1.4.4 installations. Both managers accepted the initial install and the
checker refused all four changes across default and named catalogs. The custom
script case refused the stale child and recovered after npm ci.
