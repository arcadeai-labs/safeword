---
name: explain
description: Use when you need safeword's dense artifacts or current state
  translated into plain English — what this is, why it matters, what to do next,
  with the internal jargon stripped. Targets a safeword ticket, a blocked gate, or
  a verdict; with no target it recaps where you are in the current safeword work.
  Read-only. Do NOT use to explain code diffs or PRs (base Claude handles those),
  for general status questions unrelated to safeword artifacts, or to make any
  change.
allowed-tools: Read, Grep, Glob, Bash
disallowed-tools: Edit, Write
disable-model-invocation: true
---

# Explain

Read the relevant ticket, decision or failure and check the current state. With no target, recap the active work. Follow “Talking to the user” in SAFEWORD.md. Keep the recap under 200 words.
