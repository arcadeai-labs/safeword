# Product Plan: Make sure everyone's agent uses Safeword in repos that need it

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** A repo can declare Safeword, but the declaration doesn't install it. Claude Code leaves a declared plugin unloaded until each contributor installs it, and the only documented sign is a line in the `/plugin` Errors tab. A contributor can work unguarded without knowing.
- **Expected outcome:** In a repo that requires Safeword, an agent can't use its edit tools until Safeword is running in that session, and the contributor learns the one step that fixes it.
- **Persona outcome inventory:**
  - **Technical Builder (TBU):** Turns the requirement on or off for a repo in one step. Contributors with Safeword running notice nothing. An agent without it is refused before its first edit. If the check itself breaks, the edit is refused with the reason.
  - **Non-Technical Builder (NTB):** Sees in plain language that the repo needs Safeword and what to run. After installing and reloading, the same request works.
- **Known facts:** Claude Code, Codex, Antigravity and Grok Build can each run a repo-supplied hook that refuses an edit. Each may first need the contributor to trust the folder; Codex also needs the hook approved. Running `safeword install` without options reuses the repo's saved agent list.
- **Assumptions:** Each tool reports the same session ID to repo hooks and plugin hooks. Contributors generally accept folder trust. Neither has been tested live.
- **Unresolved product decisions:** Whether refusing edit tools alone is enough while shell commands stay available (proposed: yes, because the install command needs the shell).
- **Success threshold:** On a clean profile in each of the four tools, once trust is granted, the first edit is refused. After the shown command and a reload, the same edit succeeds with no other step.
- **Project non-goals:** Stopping someone who deliberately bypasses the check. Replacing organization-managed settings.
- **Reversibility:** two-way

## Jobs To Be Done

### require-safeword-in-a-repo.TBU1 — Require Safeword for a repo

**Persona:** Technical Builder (`TBU`)

> When my repo depends on Safeword's checks, I want every contributor's agent to have them running, so I can trust that work wasn't done unguarded by accident.

#### require-safeword-in-a-repo.TBU1.R1 — In a repo that requires Safeword, an agent's edit tools are refused until Safeword is running in that session

#### require-safeword-in-a-repo.TBU1.R2 — If the check can't tell whether Safeword is running, the edit is refused with the reason

#### require-safeword-in-a-repo.TBU1.R3 — Repos that haven't turned the requirement on behave exactly as before

### require-safeword-in-a-repo.NTB1 — Get unblocked without help

**Persona:** Non-Technical Builder (`NTB`)

> When my agent is stopped because Safeword is missing, I want one clear step, so I can get back to work without understanding plugins.

#### require-safeword-in-a-repo.NTB1.R1 — The refusal says why and gives one install command that works for every agent the repo supports

#### require-safeword-in-a-repo.NTB1.R2 — Reading, asking questions and running the install command still work while edits are refused

## Shape

### M1 — Claude Code and Codex

- **Outcome:** A repo can require Safeword for contributors using either tool.
- **Non-goals:** Antigravity, Grok Build and cloud sessions.

### M2 — Antigravity and Grok Build

- **Outcome:** The same requirement covers all four tools with no new setting.
- **Non-goals:** Cloud sessions. A required CI check, which needs its own definition of what evidence proves.

## Killer Demo

> For a contributor starting with a fresh clone and no Safeword, asking their agent for a change produces one clear install step instead of unguarded work, visibly proven by the first edit being refused and the same edit succeeding after install and reload, within a trusted local checkout.

## Surfaces

Affected:

- Claude Code
- OpenAI Codex
- Antigravity
- Grok Build

Unaffected:

- Claude Code Cloud — deferred; it doesn't add marketplaces declared in a repo, so installation needs a separate answer
- OpenAI Codex Cloud — deferred; local plugins and hooks don't carry over
- OpenCode, Cursor Cloud Agents — not part of this request
