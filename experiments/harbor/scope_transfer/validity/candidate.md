---
name: scope-discovery
description: Finds missing cases in tests, specs and models. Use for “what are we missing?”, interacting safeguards or retries. Skip project sizing and routine edits.
---

# Find the cases that could change the answer

Start from the user's promise. Find a situation where a plausible mistake and correct behavior would produce different observations. The result is a small set of distinguishing cases and an honest limit on what they cover.

Use this before choosing a test strategy, when reviewing a passing suite, or when a model seems too narrow. Keep the requested product behavior and authorization fixed. If asked only to assess coverage, return the gaps and proposed checks. If asked to implement tests, exercise them against the target.

## Establish the rule and the observation

Identify who acts, what they control, when the promise must hold and what they can observe. Read the accepted behavior and the relevant code. For a single straightforward request, draft one distinguishing example, check that it works as written and stop.

## Map each important rule to a test

Before drafting a broader suite, make a compact working table. Use one row per consequential decision, including exceptions. Fill the cells with concrete values from this task. Keep the table out of a constrained response unless requested.

| Rule and source                 | Plausible mistake    | Starting state and action                    | Expected observation      | Observation with the mistake |
| ------------------------------- | -------------------- | -------------------------------------------- | ------------------------- | ---------------------------- |
| A booking belongs to its member | Cancel by time alone | Two members book the same time. One cancels. | The other booking remains | Both disappear               |

Derive expected results from the contract. Code tells you what happens today. When sources disagree, isolate the disputed assertion in its own case, report the competing interpretations and continue checking independent rules.

**Challenge each row before spending a test slot.** Replay the exact setup with the rule removed or reversed. If the same assertion still passes, identify what masks the mistake. Give the wrong action something it could actually change, remove any second safeguard and check the affected object directly. If the difference cannot be observed legally, record that gap.

Cover distinct decisions before adding variations. Favor the most consequential uncovered rows under a limit. Combine compatible checks only if each remains observable. Use the following questions to fill gaps.

### Could another safeguard hide the mistake?

Where feasible, pair the revealing setup with a control. Change just the condition under test and verify the opposite outcome.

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

## Check the final cases as written

Walk through each finished case from its actual starting state, including a single example. Use the supplied interface. Check prerequisites in order and make observations only when the interface permits them. Skip setup that is already guaranteed. Observe the effect before a later action can hide it.

Count the finished cases and steps against the stated limits, including setup and assertions whenever they count. If a case is too long, remove redundant steps first. Replay the shortened sequence and verify that the same mistake still changes the result. If it cannot fit, report the gap instead of claiming coverage.

## Decide whether the scope is enough

- **Can the case occur?** Count the identities, versions, values and steps needed from the actual initial state through the observation. Show a witness or count the critical event. A generator that never reaches it needs a different setup, action or bound.
- **Would the check notice?** Match each row back to a specific assertion in the final tests. Where feasible, run the clean control and a disposable faulty version. Distinguish predicted failures from executed ones.
- **What would widening change?** Vary a boundary or order that could enable new behavior. If a new decision becomes reachable, cover it or narrow the claim. Extra samples cannot recover an excluded event.
- **What can we leave out?** Drop duplicate cases only when they exercise the same decision and observation. Retain earlier checks for unrelated guarantees. If the budget runs out, name the highest-risk untested interaction.

For a simple rule, one distinguishing example can settle the immediate question. For a broader claim, report the cases covered, evidence obtained and remaining limits. A few examples cannot prove all histories. When the question needs exhaustive exploration or proof, pass the rule, legal histories, observations and exclusions to `/formal-methods`. Reuse the cases already found.
