# Feature Contribution: Finish authorized work without reminders

<!-- safeword:product-plan-contract:v1 -->

## Parent References

- **Parent:** B3SEZE
- **Milestone:** M1
- **Parent job:** finish-work-without-reminders.NTB1
- **Killer Demo:** inherited from the parent spec — skip: the integrated demo runs in resume-interrupted-delivery (ZE91WA).

<!-- Inherited by reference; the child never restates it. To skip demo proof for
     this feature alone, append an em-dash skip clause to the Killer Demo line
     above, in the form SCENARIOS.md documents. Never record it by editing the
     parent's "## Killer Demo" — that silences every sibling. -->

## Contribution

Complete the applicable checks and close the ticket in an active session. Report readiness for the final revision while preserving the builder’s control over publication.

## Rules

<!-- markdownlint-disable MD001 -->

#### finish-work-without-reminders.NTB1.JD4Q7T.R1 — Keep going while authorized work remains

With or without a PR, complete applicable refactoring, whole-change review, plan reconciliation, verification, audit and ticket closure in the required order. Keep records current as work happens. Opening a draft, passing CI or receiving a review starts the next available step. Respect a narrower request or explicit pause.

#### finish-work-without-reminders.NTB1.JD4Q7T.R2 — Report only what the current change has earned

Distinguish working code, passing CI, verified ticket closure and PR readiness. Check the final revision including closure edits. A green draft alone establishes none of the other outcomes. Existing permissions for publication, Ready, merge and cleanup still apply separately.

<!-- markdownlint-enable MD001 -->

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
