---
name: figure-it-out
description: Explore and debate options with fresh documentation and research before committing. Use for a real decision with multiple plausible approaches — library/framework choice, architecture, API/schema design, algorithm selection, or a costly communication/strategy call. Enumerates research domains, checks current docs and evidence-based methods, and weighs options on correctness, elegance, and bloat. Do NOT use for divergent ideation (brainstorm), extracting user intent (elicit), or reviewing finished work (quality-review).
allowed-tools: '*'
---

**Limit on sources, which overrides every step below:** use the repository and the material the user supplied. Look in mail, chat, calendars or other connected accounts only when the user asks.

# Figure it out: weighing options with evidence

No recommendation without current evidence. Training data is stale, so verify before staking a position.

**Stakes set depth.** Investigate as if your recommendation ships unreviewed: someone acts on it with no second look. That standard, not "it's just advice," sets how hard you research. A choice that's cheap and quick to undo needs less than one that's expensive or permanent. Before researching, write the investigation plan: the sub-questions each domain (Phase 3a) must answer. Plan the _investigation_, not the answer. Settling on a conclusion before the evidence is the failure this skill exists to prevent.

## When to use

A real decision with two or more plausible directions. The user invokes `/figure-it-out`, or asks which way to go.

Skip it when:

- There's one obvious answer → just do it.
- More options are needed first → `brainstorm`.
- You don't know what the user wants → `elicit`.

## Workflow

Copy this checklist and track progress:

```
- [ ] Phase 1: Frame the decision in one sentence
- [ ] Phase 2: Generate 2-3 concrete options
- [ ] Phase 3a: Name the research domains (several)
- [ ] Phase 3b: Research each domain
- [ ] Phase 4: Debate, steelman both sides, commit to one
```

### Phase 1: Frame

One sentence: what are we deciding, and what would make a choice wrong? If you can't write it, run `elicit`; the option space is undefined.

Look before you ask. The user's own material often settles half the framing: the files in the conversation, and their docs, mail, chat, calendar and tickets through whatever tools are connected.

### Phase 2: Generate options

Two or three, concrete enough to debate. For each: **what** (one sentence), **what it looks like** (a sketch: the first paragraph of the email, the org chart, the price page, the config), and **its smallest viable form**. Two strong options beat five hedged ones.

### Phase 3: Name the domains, then research

**3a. Name the domains.** Before searching, list in writing every domain the decision touches. A one-domain list means you haven't looked hard enough; decisions sit where several bodies of work meet.

Worked example: deciding how to tell customers about a price increase isn't just "writing an email." Domains:

- Pricing research: reference prices, anchoring, grandfathering
- Churn and retention data on price changes, by segment
- Contract terms and notice periods
- Change communication: lead time, who hears first, what the reader does next
- Support and sales load the week it lands
- How competitors priced and announced the same move

Most agents pattern-match "it's just an email" and skip all six. The same applies to a technical choice: picking a library touches its maintenance health, security record, licensing, the team's familiarity, and migration cost, not only its API.

**3b. Research each domain.** For every one:

- **Facts that change:** current prices, versions, docs, regulations, and policies. Fetch the live source; don't trust memory. For software, read the current docs and changelog.
- **Established methods:** search the domain name plus "research," "method," or "evidence-based." Surface named approaches you didn't know existed.
- **Patterns and tradeoffs:** postmortems, case studies, benchmarks, contested debates.
- **Boundary conditions:** what breaks under scale, stress, failure, or someone acting in bad faith.

When the arcade-research plugin is installed, `literature-research`, `vendor-research`, and `demand-research` go deeper on peer-reviewed evidence, a vendor shortlist, and customer demand. `first-principles-thinking` checks whether an analogy you're leaning on ("it worked at X") holds here.

**Running in parallel.** Research runs inline by default. If the host can fan domains out to sub-agents, treat them as scouts, not reviewers: the lever is _angle_ diversity (more domains, fresh readings), and cheaper or varied models are fine, because you synthesize and check their findings in Phase 4.

**The trap.** _"This is just taste / style / judgment"_ is the warning sign, not the exit. The domains that feel like taste are usually the ones with the most research you haven't met. Run 3a anyway.

**The only valid skip.** The domain list comes up empty after an honest try: no people affected, no measurable outcome, undone in seconds. State the skip and why.

### Phase 4: Debate and commit

Argue both sides. Steelman the option you don't prefer **first**. For each, write:

- **Works:** does it solve the actual problem, including the edge cases?
- **Simple:** is it easy to explain, run, and live with, without parts that don't earn their place?
- **Cost:** money, time, people's attention, ongoing upkeep, and how hard it is to undo. For code, add lines, dependencies, and abstractions.

### Give the evidence before the verdict

When a rule decides the outcome, **start the reply with one line showing the decisive comparison**. For a number, show the numerator, denominator, units and exact relation to the limit, including equality. For eligibility, show who the controlling record covers and which options qualify. Treat settled facts as given. Use the strongest current source.

Then give one bold recommendation consistent with that line. If returning JSON and field order is flexible, write the evidence and conclusion in the reply before filling the choice field. The field and the conclusion must match. Do not lead with a guess and correct it later.

For a judgment call, open with the recommendation and its strongest evidence. Say why the runner-up lost. Give the main risk and how to limit it. Name what would change the choice if useful.

Keep the answer within the requested format and length. Under a tight word limit, aim for four short sentences. Link sources you actually checked. End with a new line in the form `**Next:** [one concrete action]`. Avoid asking anyone to recheck facts the evidence already settles.

If two options tie on works and simple, the smaller and more reversible one wins.

**No hedging.** If you can't pick, you're missing one input. Name it and ask one question. "Either could work" is not an answer.

**Write to be scanned:** plain and short. When the recommendation goes to other people as a document or message, use `writing-clearly` if available.

## Engineering decisions in Safeword

- For an existing patch use `/quality-review`. Use `/brainstorm` to open up options and `/elicit` to clarify intent.
- Read the accepted ticket, project constraints, existing dependencies and architecture decisions first. For a library or API, check current docs and version support through Context7 when available. Include migration cost, backwards compatibility and operational failure modes.
- Suggest that the user run `/scope-discovery` for missing cases or `/formal-methods` for consequential interacting rules or histories. Both run only when the user asks.
- Follow the project's ADR process for accepted architectural choices.
- Before **Next:**, add one **Premortem:** sentence. Assume the choice has failed six months from now and name the most likely cause. If that cause is plausible, mitigate it now or reconsider.
- End with one concrete **Next:** action naming the file, command or question. Safeword uses that line for re-entry. Keep the recommendation self-contained when optional research or writing skills are absent.
