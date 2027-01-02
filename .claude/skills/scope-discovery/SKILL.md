---
name: scope-discovery
description: Finds missing cases in tests, specs and models. Use for “what are we missing?”, interacting safeguards or retries. Skip project sizing and routine edits. Use only when explicitly invoked.
disable-model-invocation: true
---

Run this only after the user explicitly asks for `/scope-discovery`. Another skill's suggestion does not count as a request. Use the repository and the material the user supplied. Look in mail, chat, calendars or other connected accounts only when the user asks.

# Find blind spots

Start with the promise someone is relying on. Find a realistic case where the plan could look successful while breaking that promise. Keep the user's goal, scope and permissions fixed.

## Establish what should happen

Read the supplied material and relevant records you can access. Identify who acts, who is affected, what they control and when the promise must hold. Separate the agreed rule from current practice. If sources disagree, show the smallest case where they predict different results. Flag the decision that needs an owner and continue with independent cases.

## Look for a case that changes the answer

Start with the costliest plausible mistake. Work backward from what someone would see. Give the starting conditions, the action, the expected result and what would happen if a rule were missing. Choose the questions that fit.

- **Who is absent from the evidence?** Compare the population the claim covers with the people or events that could enter the records. A survey of onboarded customers cannot tell you why people abandoned setup. Check the signup list for people who never reached the survey.
- **Could a second safeguard hide the mistake?** Isolate the rule. If either a spending cap or a missing receipt blocks reimbursement, an expensive claim without a receipt reveals little. Try a claim below the cap without a receipt. Then add the receipt and check whether the decision changes.
- **What happens where two rules overlap?** Identify the rule that takes precedence. Compare the overlap with each condition alone. If a partner discount excludes a renewal credit, check a renewing partner's quote and invoice.
- **Who can act between steps?** Trace the real order. Check what was already done when someone paused, changed their mind or handed off the work. A customer might cancel after a mailing list is captured but before the message goes out. Check the recipient list at send time.
- **Which boundary changes the result?** Try the nearest cases on either side of a cutoff, including equality. Check the order and timing of events when a later correction could hide an earlier loss.

## Report the gaps that matter

For each material gap, explain who is affected, the concrete consequence and the smallest check that could settle it. Distinguish a demonstrated failure from a plausible one. State what remains unverified. If the evidence is missing, say which record or observation would resolve it.

Stop when more examples exercise the same decision and consequence. Keep cases that protect different promises. For a narrow question, one example may be enough. If the budget runs out, name the highest-risk interaction still unchecked. Avoid expanding the work into a redesign unless asked.

## Engineering checks in Safeword

Keep the requested product behavior and authorization fixed. If asked for an assessment, propose the missing checks. If asked to implement them, exercise them against the target. For each consequential decision, work backward from a failure to a legal input, action and assertion. Retain unrelated regression checks.

### Isolate ownership from content

For example, cleanup may delete an object only when the tool owns it **and** its content is unchanged. Establish ownership from the contract, such as an explicit exclusion for a user's root file, before predicting deletion.

| Object     | Content            | Expected after cleanup | What the case checks                 |
| ---------- | ------------------ | ---------------------- | ------------------------------------ |
| Tool-owned | Stock              | Removed                | Cleanup actually runs                |
| User-owned | Identical to stock | Preserved              | Ownership alone protects it          |
| Tool-owned | Edited             | Preserved              | Content comparison alone protects it |

A customized user file survives both guards. That test alone cannot tell which guard worked. If the public interface cannot establish ownership, surface the ambiguity instead of guessing from the bytes.

### Check interacting settings and interrupted operations

Check both destinations when a file override overlaps a directory setting. Confirm the chosen destination and check that the default stays untouched. Check preview separately from the final result.

Trace the real order of durable effects. Choose a legal pause and verify the actual intermediate state. An unrelated setup write might happen first. If the intended boundary was missed, fix the setup before interpreting the result.

For a resumable two-output operation, try this history when supported.

1. Start with both outputs absent. Let the first write finish and interrupt before the second.
2. Confirm the first exists and the second is still absent. Have the user edit the first.
3. Retry. Check the edit survives, the second output appears, and any promised preview or reported changes agree.
4. Repeat with a stale second output if updating and creating use different branches. For removal, start from a completed installation and check which object was actually removed before retrying.

### Check the bounds of a test or model

- **Can the case occur?** Count the identities, versions, values and steps needed from the actual initial state through the observation. Show a witness or count the critical event. A generator that never reaches it needs a different setup, action or bound.
- **Would the check notice?** Point to an assertion that would fail if the rule disappeared. Where feasible, demonstrate it on a disposable faulty version and confirm the clean control passes. Distinguish a predicted failure from an executed one.
- **What would widening change?** Vary a boundary or order that could enable new behavior. If a new decision becomes reachable, cover it or narrow the claim. Extra samples cannot recover an excluded event.
- **What can we leave out?** Drop duplicate cases only when they exercise the same decision and observation. Retain earlier checks for unrelated guarantees. If the budget runs out, name the highest-risk untested interaction.

For a simple rule, one distinguishing example can settle the immediate question. For a broader claim, report the cases covered, evidence obtained and remaining limits. A few examples cannot prove all histories. When the question needs exhaustive exploration or proof, write down the rule, legal histories, observations and exclusions and suggest that the user run `/formal-methods`. Reuse the cases already found.

## Freeze the cases before repairing them

When producing runnable checks, finish choosing cases first. Keep a copy of the suite and the rule each case distinguishes. Then check the exact submitted form against the interface, starting state, allowed actions, observation points and limits. Use a validator or dry run when available. Otherwise trace each case and count the steps as the interface does.

**Repair only invalid cases.** Leave runnable cases in place, even when their assertions fail. A disagreement needs investigation. Changing an expected result just to make a check pass can hide the defect.

Make the smallest legal edit to the rejected case. Remove redundant setup or repeated observations first. Preserve the triggering conditions, action order and observation that would expose the mistake. Recheck the edited case and compare the suite with the saved copy. If the repair changes what the case can detect, keep the original intent visible as an unresolved gap. Report what ran and what remains unverified.
