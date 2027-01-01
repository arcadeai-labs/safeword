# Project Context Files (AGENTS.md, CLAUDE.md, .cursor/rules/)

## Choosing Context Surfaces

Create only the surfaces your team uses. Keep universal rules in `AGENTS.md` and import it from `CLAUDE.md` (`@./AGENTS.md`) when sharing one source of truth.

| Surface                  | Audience / Loader                          | What Belongs Here                                                |
| ------------------------ | ------------------------------------------ | ---------------------------------------------------------------- |
| `AGENTS.md`              | Codex, Cursor, OpenCode, cross-agent tools | Architecture "why", design philosophy, repo-wide gotchas, links  |
| `CLAUDE.md`              | Claude Code / Claude Desktop               | `@./AGENTS.md` or Claude-specific hooks, skills, and conventions |
| `.cursor/rules/*.mdc`    | Cursor                                     | Scoped `globs` / `alwaysApply` rules pointing to shared docs     |
| `tests/AGENTS.md` (etc.) | Agents working inside that subdirectory    | Specialized rules (>3 unique rules) that do not apply repo-wide  |

**Local project preferences:** Claude Code supports `CLAUDE.local.md` for private, per-worktree instructions. Add it to `.gitignore`. Because it does not follow you across linked worktrees, import a file from your home directory when the same personal context should apply everywhere.

**Safeword handbook boundary:** Safeword loads `SAFEWORD.md` automatically through owned session hooks / native plugins. Never require customer `AGENTS.md` or `CLAUDE.md` files to import `.safeword/SAFEWORD.md`, and never write project-specific rules into `.safeword/SAFEWORD.md` (it is overwritten on upgrade).

---

## Routing Project Knowledge (Where Lessons Live)

When you discover a non-obvious rule or trade-off, put it where agents and reviews actually load it instead of creating unlinked scratch files:

| Discovery                                             | Destination                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| Repo gotcha every session must know (1–3 lines)       | Root or subdirectory `AGENTS.md` / `CLAUDE.md` → `Common Gotchas` |
| Deep domain or subsystem convention (>30 lines)       | Focused doc imported from `AGENTS.md` (e.g. `@docs/topic.md`)     |
| Structural or shared-contract trade-off ("why X > Y") | `ARCHITECTURE.md` or a dated ADR (`architecture-guide.md`)        |
| Safeword workflow or hook friction                    | `/retro` (`safeword retro run`)                                   |

Never write `✅ Verified by ...` state stamps into standing context files — code drifts; pin point-in-time verification to a ticket's `verify.md` instead.

---

## Structure, Size, and `@path` Imports

Brevity is the primary reliability lever: bloated context files bury their own rules.

- **Root file:** 100–200 lines (architecture decisions, philosophy, top gotchas, subdirectory pointers).
- **Subdirectory file:** 60–100 lines; assume root context is already loaded and never repeat root workflows.
- **Total standing budget:** <500 lines across auto-loaded files (<50 KB). Extract deeper topics into `@docs/...` modules once a file exceeds ~200 lines.

**Claude Code `@path` import rules:**

- **Relative / absolute paths:** `@docs/architecture.md`, `@/abs/path/file.md`
- **Home directory:** `@~/.claude/my-project-instructions.md` (personal conventions across all projects and worktrees)
- **Recursive imports:** Imported files can import others (max depth: 4 hops)
- **Code spans ignored:** `@path` inside backticks or fenced code blocks is not expanded

### What to Include vs. Exclude

- **Include:** Architectural trade-offs ("why", not just "what"), codebase-specific gotchas, non-obvious domain invariants (e.g. `<16ms` keystroke budget, game rulebook constraints), and compact Bad vs. Good examples.
- **Exclude:** Generic advice ("write tests", "follow best practices"), setup commands and feature lists (belong in `README.md`), brittle `file.ts:127` line numbers, and changelog/meta-commentary ("reduced from 600 → 150 lines").

---

## Skills vs. Standing Context

| Put in `AGENTS.md` / `CLAUDE.md`           | Put in a Skill (`SKILL.md`)                  |
| ------------------------------------------ | -------------------------------------------- |
| Always-on conventions and invariants       | Multi-step workflows and reference playbooks |
| Rules that must survive context compaction | Guidance needed only for specific task types |

Write skill `description` frontmatter for **semantic situation matching** plus negative boundaries (`"Use when refactoring... NOT for formatting, features, or bug fixes"`), front-loading the primary trigger within the 1,536-character metadata cap.

---

## Writing for LLM Comprehension

Optimize instruction files for literal parsing over prose polish:

- **MECE declarative tables over prose step-scans:** For 3+ mutually exclusive cases, use a `"first matching row applies"` table (`| If… | Action |`) with an explicit tie-breaker.
- **Explicit terms and boundary examples:** Define ambiguous terms (`"Browser" → real Playwright browser, not jsdom`), pair rules with compact Bad/Good examples, and state boundary exceptions right below the rule.
- **Convert prescription into principle (de-prescription):** Frontier models follow instructions literally; shouted `CRITICAL` / `YOU MUST` decoration and step-by-step micromanagement degrade judgment. State the **intent, observable done-condition, and allowed side effects** as plain declarative facts, reserve emphasis for under-used capability triggers (_"when X, reach for Y"_), and enforce hard invariants in hooks or linters rather than prose.
- **Portable Markdown:** Default to clean Markdown headings, tables, and lists rather than vendor-specific XML wrappers.
