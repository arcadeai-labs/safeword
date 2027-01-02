# Product Plan: Finish verified work for builders without repeated reminders

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** A draft can pass CI with review, verification or closure still outstanding. Builders have had to prompt the agent to continue or explain what remains.
- **Expected outcome:** A builder hands over a change once in ordinary language. The builder can follow the result without learning Safeword commands or maintaining its records. The agent finishes authorized work, including routine paperwork, and gives a truthful account of anything that still requires a decision or external event.
- **Persona outcome inventory:**
  - **Non-Technical Builder (NTB):** Get the requested change checked without knowing the workflow. Understand a real blocker, its consequence and who can resolve it. Retain authority over scope and publication.
  - **Technical Builder (TBU):** Resume the correct change with valid progress intact, inspect what the current revision actually passed, and distinguish recoverable omissions from proof that never existed.
- **Known facts:** Both hosts reported progress that exceeded the recorded state. Some sessions recovered after prompting. Others encountered missing test records, unrelated ticket bindings or an incompatible verifier. Some correctly waited for human review.
- **Assumptions:** Preventing omissions as work happens will reduce later recovery. The investigation does not establish that every host can wake an idle session on CI success.
- **Unresolved product decisions:** None. The builder accepted the seven Rules, milestones, demonstration, engineering scope, surfaces and release criteria.
- **Success threshold:** In real installed Codex and Claude Code sessions replaying representative failures without corrective user messages, a green draft with unfinished checks and an interrupted delivery with a later fix both reach verified closure without a routine prompt when prerequisites are available. An eligible historical gap closes through independently demonstrated current coverage, with the missing history disclosed. If one check misses its intended defect, that obligation stays open while other valid results survive. An incompatible verifier and pending human review each produce an accurate stop after independent work finishes. Exercise restart, lost conversation context, interrupted review, a checkout change, merging main, paraphrased replies, harmless formatting changes and repeat execution. The same facts lead to the same outcome with zero copied identifiers, manual bookkeeping, duplicate reviews or repeated decisions. A material change still triggers the affected checks. No replay has an unexplained dead end, falsely claims completion or readiness, invents evidence or crosses an authority boundary.
  - **Usability:** A person unfamiliar with Safeword can explain what happened, whether they need to act and what happens next from each representative blocked message alone. Record their actual observations. Missing user evidence leaves the experience unproven.
  - **Simplicity:** Every added mechanism must address an observed failure and survive review of whether the existing workflow can already solve it more simply.
- **Project non-goals:** No new authority to publish, promote, approve, merge or delete. No blanket exemptions or changes to the investigated projects.
- **Reversibility:** Two-way for continuation. One-way for the evidence model because completed decisions must remain distinguishable after recovery is turned off.

## Jobs To Be Done

### finish-work-without-reminders.NTB1 — Finish what I asked for without supervision

**Persona:** Non-Technical Builder (`NTB`)

> When the code works or a draft opens, I want the agent to finish the remaining checks and routine records on its own, so I never have to ask which steps it forgot.

#### finish-work-without-reminders.NTB1.R1 — Keep going while authorized work remains

With or without a PR, complete applicable refactoring, whole-change review, plan reconciliation, verification, audit and ticket closure in the required order. Keep records current as work happens. Opening a draft, passing CI or receiving a review starts the next available step. Respect a narrower request or explicit pause.

#### finish-work-without-reminders.NTB1.R2 — Report only what the current change has earned

Distinguish working code, passing CI, verified ticket closure and PR readiness. Check the final revision including closure edits. A green draft alone establishes none of the other outcomes. Existing permissions for publication, Ready, merge and cleanup still apply separately.

### finish-work-without-reminders.TBU1 — Resume the right work with trustworthy evidence

**Persona:** Technical Builder (`TBU`)

> When a session stops, a review changes the code or a different checkout takes over, I want to keep valid work and repair what is missing or stale, so I can trust the result for the revision I am shipping.

#### finish-work-without-reminders.TBU1.R1 — Pick up the right change and preserve valid progress

After interruption, handoff or edits, reconcile the ticket, checkout and revision before acting. Fix routine omissions from trustworthy evidence and refresh invalidated checks. Resume pending work without duplicating reviews or charges. If the target is ambiguous, leave it untouched until resolved.

Harmless variations in wording, layout or location cannot change a decision when identity, authority and evidence remain provable. If a commit changes, refresh required commit-specific proof automatically. Preserve the user’s edits and never transfer another checkout’s authority by guesswork.

#### finish-work-without-reminders.TBU1.R2 — Recover missing test history without granting a shortcut for new work

First look for applicable original evidence. For work independently shown to predate the current delivery by retained project history, a missing original failing-test record may qualify for independent assessment. A new session, lost file or retry alone cannot turn a skipped required step in the current delivery into eligible history. Never reconstruct consent, override a rejection or weaken test-first requirements for new work.

#### finish-work-without-reminders.TBU1.R3 — Credit only the behavior independently demonstrated today

For each eligible gap, a qualified independent reviewer must confirm that the check passes on the candidate and catches a deliberate break of the same behavior for the intended reason. Approval satisfies only that test obligation for the reviewed change. Preserve the original record and disclose post-implementation verification wherever closure relies on it. Missing, inconclusive, stale or self-approved results earn no credit. Keep other valid results and all unrelated requirements intact. If a test misses the intended defect, strengthen it within the authorized scope and reassess the affected case. Preserve the builder’s work when demonstrating a failure.

### finish-work-without-reminders.NTB2 — Know when my involvement really matters

**Persona:** Non-Technical Builder (`NTB`)

> When progress depends on a decision, an outside event or proof the agent cannot obtain, I want to know what is finished, what is blocked and what can change that, so I can act without learning Safeword or bypassing its protections.

#### finish-work-without-reminders.NTB2.R1 — Finish independent work before handing back a real blocker

Continue authorized work while a dependency is pending. When progress requires an outside event, user decision or unavailable capability, explain what passed, what remains, who can unblock it and what resumes next. Recheck on a supported wakeup or resumption. Never promise an unavailable wakeup, retry an unchanged refusal indefinitely or recommend bypassing a protection.

#### finish-work-without-reminders.NTB2.R2 — Make the ordinary path effortless and exceptions easy to resolve

Use the same plain-language flow for a single missing check or a batch. Recognize eligible recovery during ordinary delivery without a special command. Handle routine record repairs silently. Group known blockers by the decision that resolves them. Ask once for each genuine choice, accept an unambiguous reply in context and retain it while it applies. No copying IDs, reformatting evidence, selecting internal steps or approving cases one by one. Summarize outcomes first and keep case-level evidence available on request.

## Shape

### M1 — Finish authorized work without a reminder

- **Outcome:** The agent carries a change through applicable checks and ticket closure with or without a draft PR. The builder sees the result for the final revision or one clear account of what genuinely remains after all independent work finishes.
- **Non-goals:** Changing publication or merge authority, promising background execution on an inactive host, or accepting substitute historical proof.

### M2 — Resume without starting over

- **Outcome:** A returning builder can say “finish this” after an interruption or a review fix. The agent identifies the right change, preserves valid work, refreshes affected checks and continues without duplicate charges, paperwork or repeated decisions.
- **Non-goals:** Guessing between ambiguous changes, copying approvals between unrelated checkouts or replacing missing consent.

### M3 — Resolve old test gaps in the same workflow

- **Outcome:** For inherited work with unavailable original failing-test records, the builder gets one summary of what independent testing establishes today. Each demonstrated case can count toward closure. Unproven cases stay open, and a retry preserves all still-valid results.
- **Non-goals:** Claiming the original test ran first, excusing skipped steps in new work, or waiving other closure requirements.

## Killer Demo

> For a builder returning to a green draft after a review fix, “finish this” gets the ticket verified and closed without another prompt, visibly proven by a final-revision report that distinguishes retained checks, refreshed checks and independently verified historical gaps while the PR remains Draft.

## Surfaces

Affected:

- Claude Code — demonstrate uninterrupted and resumed delivery through the installed local workflow.
- OpenAI Codex — demonstrate the same outcomes, including a delivery checkout different from the chat’s starting directory.
- Cursor — preserve the same delivery decisions and recovery behavior through the local agent workflow.
- OpenCode — preserve the same behavior on supported CLI and TUI versions. Desktop remains advisory.
- Safeword CLI — enforce consistent evidence decisions and explain outstanding work across supported local hosts.

For each host, automatic progress applies while active or on supported resumption. Keep the existing level of enforcement everywhere else. No promise of waking a dormant client. A chat transcript on its own cannot establish that delivery finished. The recorded result must agree with the actual change, its reviews and the final ticket.

Unaffected:

- Claude Code Cloud, Claude Code on the Web, OpenAI Codex Cloud and Cursor Cloud Agents — retain existing protections without new cloud lifecycle guarantees.
- GitHub Pull Request Conversation and GitHub Pull Request Review — no new publishing, approval or promotion permissions.
- Closeout Cleanup Guard — no change to post-merge deletion authority.
