---
name: cleanup-zombies
description: Kill zombie dev servers and test processes. Use when ports are
  blocked, processes are hanging, or test runners won't start.
allowed-tools: '*'
effort: low
---

# Cleanup Zombies

Kill zombie processes (dev servers, Playwright browsers, test runners) for the current project only. Safe to use in multi-project environments.

## Instructions

Preview the requested targets. Before killing anything, confirm the preview with the user and repeat the **same arguments** with `--yes`. The script rechecks project ownership before signaling.

- With no targets, the script detects the framework port and pattern and checks Playwright, Chromium and Electron.
- With a port, a command-line pattern, or both, it searches only those targets. A port and a pattern are separate searches. Supply any test port explicitly.

```bash
# Default preview
./.safeword/scripts/cleanup-zombies.sh

# Only Playwright
./.safeword/scripts/cleanup-zombies.sh playwright

# Only the test port
./.safeword/scripts/cleanup-zombies.sh 6173

# Port plus pattern, before and after confirmation
./.safeword/scripts/cleanup-zombies.sh 5173 electron
./.safeword/scripts/cleanup-zombies.sh --yes 5173 electron
```

## When to Use

- Port already in use when starting dev server
- Tests hanging or failing due to zombie processes
- Switching between projects
- Before running E2E tests
- After interrupted test runs
