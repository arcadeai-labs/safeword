---
name: scope-discovery
description: Finds missing cases in tests, specs and models. Use for “what are we missing?”, interacting safeguards or retries. Skip project sizing and routine edits.
---

# Find the cases that could change the answer

Start from the user's promise. Find a situation where a plausible mistake and correct behavior would produce different observations. The result is a small set of distinguishing cases and an honest limit on what they cover.

Use this before choosing a test strategy, when reviewing a passing suite, or when a model seems too narrow. Keep the requested product behavior and authorization fixed. If asked only to assess coverage, return the gaps and proposed checks. If asked to implement tests, exercise them against the target.

## Establish the rule and the observation

Read the accepted behavior, examples and relevant code. Identify who acts, what they control, when the promise must hold and what they can observe. Find one allowed outcome and one forbidden outcome. Keep existing regression cases that check different promises.

Separate **what should happen** from **what happens today**. An implementation can reveal hidden branches but cannot settle a disputed requirement by itself. If sources disagree, show the smallest case on which the interpretations differ. Record current behavior separately, ask only for a decision that changes the expected outcome, and continue with independent cases.

## Find a test that needs the rule

Imagine one decision missing or reversed. Walk backward from the unwanted observation. Pick the applicable questions below, starting with the highest consequence or least reversible outcome. Write the input, action and expected observation before spending the remaining budget on variations.

### Could another safeguard hide the mistake?

Identify every condition that can independently produce the expected result. Choose valid inputs that make the other safeguards permit the unwanted action. Change the one condition under test and check the opposite outcome too.

For example, cleanup may delete an object only when the tool owns it **and** its content is unchanged. Establish ownership from the contract, such as an explicit exclusion for a user's root file, before predicting deletion.

| Object     | Content            | Expected after cleanup | What the case checks                 |
| ---------- | ------------------ | ---------------------- | ------------------------------------ |
| Tool-owned | Stock              | Removed                | Cleanup actually runs                |
| User-owned | Identical to stock | Preserved              | Ownership alone protects it          |
| Tool-owned | Edited             | Preserved              | Content comparison alone protects it |

A customized user file survives both guards. That test alone cannot tell which guard worked. If the public interface cannot establish ownership, surface the ambiguity instead of guessing from the bytes.

### What if two conditions hold together?

Choose conditions that feed the same decision or change each other's meaning. Construct the overlap and the closest cases on either side. Derive the expected result from the precedence rule. For example, when a team overrides both a directory and a single file, check the chosen destination **and** that the default destination stays untouched. Include both old and new locations when their coexistence changes selection.

Check whether a single difference can be observed at more than one boundary. A correct final file can conceal an incorrect preview, duplicated notification or temporary loss. Preserve separate assertions for each promised observation.

### Who can act between steps?

Trace the real order of durable effects. Choose a legal pause and verify the actual intermediate state. An unrelated setup write might happen first. If the intended boundary was missed, fix the setup before interpreting the result.

For a resumable two-output operation, try this history when supported.

1. Start with both outputs absent. Let the first write finish and interrupt before the second.
2. Confirm the first exists and the second is still absent. Have the user edit the first.
3. Retry. Check the edit survives, the second output appears, and any promised preview or reported changes agree.
4. Repeat with a stale second output if updating and creating use different branches. For removal, start from a completed installation and check which object was actually removed before retrying.

Adapt the actor and event to the rule. A revocation, cancellation or newer request may invalidate a decision made earlier. Include the next read, delivery or restart if that is when the failure becomes observable.

## Decide whether the scope is enough

- **Can the case occur?** Count the identities, versions, values and steps needed from the actual initial state through the observation. Show a witness or count the critical event. A generator that never reaches it needs a different setup, action or bound.
- **Would the check notice?** Point to an assertion that would fail if the rule disappeared. Where feasible, demonstrate it on a disposable faulty version and confirm the clean control passes. Distinguish a predicted failure from an executed one.
- **What would widening change?** Vary a boundary or order that could enable new behavior. If a new decision becomes reachable, cover it or narrow the claim. Extra samples cannot recover an excluded event.
- **What can we leave out?** Drop duplicate cases only when they exercise the same decision and observation. Retain earlier checks for unrelated guarantees. If the budget runs out, name the highest-risk untested interaction.

For a simple rule, one distinguishing example can settle the immediate question. For a broader claim, report the cases covered, evidence obtained and remaining limits. A few examples cannot prove all histories. When the question needs exhaustive exploration or proof, pass the rule, legal histories, observations and exclusions to `/formal-methods`. Reuse the cases already found.

## Freeze the cases before repairing them

When producing runnable checks, finish choosing cases first. Keep a copy of the suite and the rule each case distinguishes. Then check the exact submitted form against the interface, starting state, allowed actions, observation points and limits. Use a validator or dry run when available. Otherwise trace each case and count the steps as the interface does.

**Repair only invalid cases.** Leave runnable cases in place, even when their assertions fail. A disagreement needs investigation. Changing an expected result just to make a check pass can hide the defect.

Make the smallest legal edit to the rejected case. Remove redundant setup or repeated observations first. Preserve the triggering conditions, action order and observation that would expose the mistake. Recheck the edited case and compare the suite with the saved copy. If the repair changes what the case can detect, keep the original intent visible as an unresolved gap. Report what ran and what remains unverified.
