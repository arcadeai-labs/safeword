---
id: TB99CW
slug: allow-repair-when-dependencies-stale
type: task
phase: done
status: done
created: 2026-12-28T04:01:01.074Z
last_modified: 2026-12-28T04:01:01.074Z
scope:
  - When installed packages are out of date, the Bash guard lets the project's own Safeword run doctor, install, plan, retro and status in its four usual spellings - `safeword`, `node_modules/.bin/safeword`, `bunx safeword`, and `npm|pnpm|yarn exec safeword`.
  - The same command is still allowed when followed by a separate redirect, such as `2>&1` or `> file`, or piped into a normal shell tool.
  - Only that command is excused. Every other part of the line is judged exactly as the guard judges it on its own.
out_of_scope:
  - What the guard misses today on its own, such as `bash -c 'bun run test'` or `echo "$(bun run test)"`. It never looked inside those, and this does not change that.
  - Any other spelling, such as `pnpm --dir . exec safeword status` or `status>file`. It stays blocked, as today, and the message prints the repair. Recognizing every spelling is not worth the code.
  - Missing packages. There is no installed Safeword to run, so the guard still asks for an install.
  - This repo's own `bun run safeword` script. A package script can run anything, and the printed one-line repair already covers it.
  - When the guard decides that packages are out of date.
done_when: With out-of-date packages, those five commands run, and any command the guard blocks on its own is still blocked when chained or piped after one of them or placed in its arguments.
---

# Let Safeword check and repair itself when packages are out of date

**Goal:** Safeword's own status, doctor and install commands run in a project whose installed packages are out of date.

**Why:** Those are the commands people reach for when an install looks wrong, and today the dependency guard blocks them until packages are reinstalled.

## Tests

- [x] Ten forms of the five commands run when packages are out of date.
- [x] Ten other commands stay blocked: another Safeword command, a similarly named package, and tests chained or piped after an allowed command or placed in its arguments.
- [x] An allowed command leaves the packages marked out of date.
- [x] `bunx safeword doctor` stays blocked when packages are missing.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-28T04:01:01.074Z Started: Created ticket TB99CW
- 2026-12-28T04:02:00.000Z The ten tests for allowed commands failed before the change because the hook denied them.
- 2026-12-28T04:11:00.000Z Codex asked for more nested forms and spellings to be recognized. The guard never looked inside a nested shell on its own, and an unlisted spelling fails safely, so the ticket now names the four spellings and leaves the rest alone.
- 2026-12-28T04:13:00.000Z Codex quality review `bcfdb605-14e6-43fe-be9f-20b871a79641` approved the code with no findings. Committed as `890b4f82b0`.
- 2026-12-28T04:33:00.000Z The user asked to port this fix and land it.
- 2026-12-28T04:33:17.702Z Phase: intake → done
