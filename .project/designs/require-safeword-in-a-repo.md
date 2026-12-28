# Require Safeword in a repo

**Status:** proposed, not built. **Ticket:** [M6NKGD](../tickets/M6NKGD-require-safeword-in-a-repo/ticket.md)

## The idea

The plugin leaves a note saying "I'm running in this session." A small check in the repo looks for that note before each edit. No note, no edit.

The check never asks a tool what is installed. That avoids four different detection methods, and it tests the thing that matters: installed plugins can still be off or fail to load.

## Parts

1. **One setting.** `"required": true` in `.safeword/config.json`. `safeword install` adds or removes the hook entries to match.
2. **One note.** At session start and on each prompt, the plugin writes an empty file named after the session ID in one user-level folder shared by every tool. Claude and Codex already record session-stamped proof when the plugin runs, in separate places, so this extends an existing step.
3. **One check.** A plain shell script in `.safeword/hooks/`, since a new contributor may not have Bun. It reads the session ID from the hook input, looks for the note, and refuses the edit if it isn't there.
4. **Three hook entries that call it**, matching edit tools only:

| File                    | Covers                                              |
| ----------------------- | --------------------------------------------------- |
| `.claude/settings.json` | Claude Code, and Grok Build, which reads it by default |
| `.codex/hooks.json`     | Codex                                               |
| `.agents/hooks.json`    | Antigravity                                         |

The refusal is the same everywhere:

> This repo requires Safeword, and it isn't running in this session. Run `bunx safeword@latest install`, then restart your agent.

That command reuses the repo's saved agent list, so the check doesn't need to know which tool called it. If Bun is missing, the message gives the Bun install step first.

## Choices

- **Refuse when unsure.** All four tools let an edit through if a hook crashes, so the script must turn its own errors into a refusal. Claude Code 2.1.295+ also gets `onFailure: "block"`.
- **Leave the shell open.** The install command needs it, and sorting safe commands from unsafe ones is fragile. An agent could still write files through the shell.
- **No `AGENTS.md` notice.** Safeword deliberately stopped editing that file, and a notice can't enforce anything.
- **No plugin copy in the repo.** Safeword installs once per user profile. Repo copies would drift.

## Limits

- The check doesn't run until the contributor trusts the folder. Codex also asks them to approve the hook, and again when its definition changes.
- Contributors can disable hooks or forge the note. This prevents accidents, not evasion. Organization-managed settings are the stronger control.
- A required CI check would cover people whose hooks never ran, but it can't prove the plugin was used. Deferred until we define what it should accept.

## Test before building

1. **Riskiest:** do repo hooks and plugin hooks see the same session ID in each tool, including inside subagents? A mismatch would block people who have Safeword running. Log both IDs from throwaway hooks.
2. Is the note always written before the first edit, and can each tool's hook sandbox write to the shared folder?
3. Does Antigravity's CLI run repo hooks before the folder is trusted?
4. Does current Grok Build still read `.claude/settings.json` hooks? The public docs checked were for v1.0.45.

If test 1 fails for a tool, fall back to that tool's `plugin list --json` where it has one.

## Sources

Checked 2026-12-28. OpenAI and Google pages were read through search summaries, not directly.

- [Claude plugins](https://code.claude.com/docs/en/plugins/org.md), [Claude hooks](https://code.claude.com/docs/en/hooks)
- [Codex hooks](https://developers.openai.com/codex/hooks)
- [Antigravity hooks](https://antigravity.google/docs/hooks/)
- [Grok Build docs](https://github.com/xai-org/grok-build)
- Existing proof: `packages/cli/src/claude-plugin/runtime/dispatch.ts`, `packages/cli/src/codex-plugin/profile-proof.ts`
