---
name: elicit
description: "Extract tacit knowledge through non-obvious microquestions — things only the user knows that can't be found in code, docs, or research. Use when you're about to guess at intent, context, or constraints during SAFEWORD's understanding flow. Also use when user says 'ask me', 'what do you need to know', or when another skill (bdd, brainstorm, debug) needs user context before proceeding. Do NOT use for questions answerable by reading the codebase or searching the web."
allowed-tools: '*'
---

# Elicit: Tacit Knowledge Extraction

Draw out what the user knows and you can't research. Then check the latest evidence. Then explore options together.

Don't ask a question you could answer yourself. Read the code, search the docs, and check git history first; only ask what's left.

## When to Run

1. **Explicitly** — user invokes `/elicit`
2. **From other skills** — any skill can call "run /elicit" before a decision point (e.g. `bdd` before scenarios, `brainstorm` when narrowing, `debug` when symptoms are ambiguous)
3. **Proactively** — when you're about to make an assumption only the user can confirm

## Relationship to other skills

- **brainstorm** widens the option space (divergent). **elicit** narrows your uncertainty about user intent (convergent). Use brainstorm when you don't know the options; use elicit when you don't know the user's priorities among options.
- **SAFEWORD understanding flow** already does contribute-before-asking. `elicit` is the structured form for decision points where guessing would be costly.

## Phase 1: Microquestions

Ask one question at a time. Multiple choice (3-5 options). Force yourself to pre-think the option space so the user reacts rather than generates.

**Ask the most _discriminating_ question first** — the one whose answer most narrows what you'd do next (highest information gain). Don't walk the categories in order; pick the probe that eliminates the most uncertainty. LLMs default to low-information questions — counter that deliberately. (This is the convergent mirror of `debug`'s disconfirm-first.)

### What to ask about

- **Intent:** Why this way and not another? What was tried and rejected?
- **Constraints:** What's off-limits? What's coming soon that would change the answer?
- **Priorities:** When two good options conflict, which value wins?
- **Audience:** Who reads/uses this? What do they already know?
- **Omissions:** Is something missing because it's not ready, not wanted, or not thought of yet?

### Question format

Good:

> This could live in (a) the onboarding flow, (b) the decision-making page, or (c) as a standalone guide. Where would someone look for it?

Bad:

> Where do you think this should go?

The good version does the thinking. The bad version makes the user do it.

**Guard against anchoring.** Pre-supplied options cut effort but also _lead_ — the user may pick from your frame and skip the answer you didn't list. Keep options non-leading and roughly mutually exclusive, and always offer a real escape ("none of these / something else") so the frame itself is rejectable.

### How many

Keep asking until one of:

- Answers start repeating or converging
- You have enough to distinguish between options in Phase 3
- User says "enough" or "go"

Usually a handful — fewer for small scope, more for ambiguous scope. Let the stop conditions above end it, not a target count.

## Then Hand Off

`elicit` gathers tacit user-only context; it does not research external evidence or recommend options on its own. Once the stop conditions above are met:

- **Called from another skill:** feed the settled answers directly into the calling skill's next phase. No separate artifact — the conversation is the record.
- **Called directly, with a real decision or multiple plausible approaches:** hand off to `/figure-it-out` with the settled constraints as input (it owns research and option tradeoffs).
- **Called directly, with the option space still wide open:** hand off to `/brainstorm`.
- **Otherwise:** execute the request directly using the settled answers, and state which assumptions they resolved.
