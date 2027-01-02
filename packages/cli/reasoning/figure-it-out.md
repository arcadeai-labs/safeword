---
name: figure-it-out
description: Explore and debate options with fresh documentation and research before committing. Use for a real decision with multiple plausible approaches — library/framework choice, architecture, API/schema design, algorithm selection, or a costly communication/strategy call. Enumerates research domains, checks current docs and evidence-based methods, and weighs options on correctness, elegance, and bloat. Do NOT use for divergent ideation (brainstorm), extracting user intent (elicit), or reviewing finished work (quality-review).
allowed-tools: '*'
---

**Limit on sources, which overrides every step below:** use the repository and the material the user supplied. Look in mail, chat, calendars or other connected accounts only when the user asks.

<!-- arcade-reasoning -->

## Engineering decisions in Safeword

- For an existing patch use `/quality-review`. Use `/brainstorm` to open up options and `/elicit` to clarify intent.
- Read the accepted ticket, project constraints, existing dependencies and architecture decisions first. For a library or API, check current docs and version support through Context7 when available. Include migration cost, backwards compatibility and operational failure modes.
- Suggest that the user run `/scope-discovery` for missing cases or `/formal-methods` for consequential interacting rules or histories. Both run only when the user asks.
- Follow the project's ADR process for accepted architectural choices.
- Before **Next:**, add one **Premortem:** sentence. Assume the choice has failed six months from now and name the most likely cause. If that cause is plausible, mitigate it now or reconsider.
- End with one concrete **Next:** action naming the file, command or question. Safeword uses that line for re-entry. Keep the recommendation self-contained when optional research or writing skills are absent.
