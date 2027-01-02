#!/usr/bin/env bash
# Local checks for /verify in this repository (#35), in place of `safeword project verify`. That
# command also runs the full test suite and the acceptance tests, which pull request CI repeats, and
# the Python type and dependency checks for experiments/, which fail for reasons outside most
# changes. Continues after a failure and reports every failure at the end.
set -u
cd "$(dirname "$0")/.." || exit 1

failed=""
check() {
  local name=$1
  shift
  echo "== $name"
  "$@" || failed="$failed $name"
}

# Safeword's own list of commands for this kind of check, across every package.
run_plan() {
  local plan
  plan=$(bun packages/cli/src/cli.ts project test-plan --kind "$1" --format sh) && [ -n "$plan" ] && bash -c "$plan"
}

check quick-tests run_plan test
check build run_plan build
check typecheck bun run typecheck
# Pull request CI does not type-check these two.
check website-typecheck bun run --cwd packages/website typecheck
check opencode-typecheck bun run --cwd packages/opencode-v2-plugin typecheck

if [ -n "$failed" ]; then
  echo "Failed:$failed" >&2
  exit 1
fi
echo "Local checks passed. Not run here: the full test suite and the acceptance tests. CI runs both. If you changed experiments/, run its Python type and dependency checks: nothing else does. Also run the tests that cover your change."
