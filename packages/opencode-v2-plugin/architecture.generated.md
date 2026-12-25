---
generator: safeword-architecture
fingerprint: 7e72d8c3c93e0906d8e1fe0d1a6fd25cd20375aeb659790351def2c1d9a675f7
---

# Architecture

## Modules

### index

<!-- reconciled: 7e72d8c3c93e0906d8e1fe0d1a6fd25cd20375aeb659790351def2c1d9a675f7 -->

`src/index.ts`

Registers Safeword workflows and dispatches OpenCode V2 events to shared hook handlers.

### native-activation

<!-- reconciled: 7e72d8c3c93e0906d8e1fe0d1a6fd25cd20375aeb659790351def2c1d9a675f7 -->

`src/native-activation.ts`

Identifies supported CLI and terminal sessions and records their observed tool events.

### native-parent

<!-- reconciled: 7e72d8c3c93e0906d8e1fe0d1a6fd25cd20375aeb659790351def2c1d9a675f7 -->

`src/native-parent.ts`

Reads the parent process identity and launch arguments used to verify native activation.
