# Shared host contracts and proof gated delivery

**Status:** Proposed for consistent-host-contract (2ENRH5).

The [current-only decision](./20261107-current-host-only.md) governs target
eligibility. Use the [Codex native container](./20261020-codex-native-container.md),
[static project guidance](./20261020-cursor-static-guidance.md),
[essential rule composition](./essential-workflow-rules.md) and
[OpenCode V2 delivery](./opencode-v2-only.md) decisions for their respective
boundaries. Earlier version matrices, renewal proposals and wrapper designs
remain in this file's history at Git revision `39cfa2509`.

## Context

Safeword's native integrations must preserve different host guarantees while
sharing workflow content and policy. Generating equivalent files does not remove
independent policy ownership. Package discovery alone cannot prove protection,
and a local migration cannot authorize removing shared files for other clones.

## Decision

Extend the canonical schema and integration registry with separate delivery and
enforcement contracts. Shared content and policy each have one authoring owner;
host adapters own mechanics. Every shipped facet has a disposition for every
supported version/runtime lane. Required exact-target host proof remains distinct
from structural coverage, portable loading and runtime activation.

Customer status combines current trusted local activation with an integrity-bound
package conformance declaration matching payloads, exact host/runtime, guarantee
and tested configuration class. Host-binding proof composes with schema-bound
shared-policy proof of allowed-value partitions and every interaction declared
by schema constraints or a shared policy branch; do not
require a separate host run or customer setup for supported non-default values.
Adapters transport those values to the shared owner without interpreting policy.
New options need explicit policy-proof and routing coverage. Unsupported binding
changes cannot inherit this proof. The release conformance controller alone derives
that declaration from validated originating-run receipts. Existing package identity,
trusted distribution and commit-bound release checks establish its trust boundary;
self-hashes cannot authenticate an untrusted package. Never distribute profile
integrity keys. Old packages cannot inherit new contracted guarantees. Before
release, all maintained existing lanes and supported configuration classes require
applicable entries; users do not rerun release suites during ordinary installation.
XHMWSC covers fresh Grok Build IDE project hooks with their own binding
class, CLI-owned template identity and exact IDE evidence. Historical
Cursor installations and Cloud reports do not qualify any Grok Build lane.
An explicit local sealed conformance run may instead establish a custom class for
the same exact installed payload/target on that machine. It cannot waive release
checks or become portable proof. Unproved required classes yield action_required
with healthy activation separately disclosed; preserve user options and suppress
repeat notices for an unchanged limitation.

The selected-host lifecycle controller alone writes profile-local enrollment,
keyed by machine/profile, canonical checkout realpath and host lane. It binds the
delivery set, epoch and migration journal. Enrollment is never committed or
inferred from a Git remote. Installed hooks separately own activation observations
and the current session handshake; they cannot enroll a checkout. Missing or
foreign enrollment cannot disable legacy protection.

## Profile installation and project selection

Install each agent's plugin once per user profile. Claude Code, Codex, OpenCode,
Grok Build and Antigravity share this rule. A repository selects enforcement
through its enrollment and saved agents. Skills may be visible in other projects.
Removing an agent from one checkout cannot uninstall the shared plugin, even if
that checkout appears to be the last one. Do not count or scan sibling checkouts.

Only an explicitly targeted, separately confirmed `uninstall --profile --agents=...`
removes shared plugins. Keep project settings intact. Codex startup must respect
that choice until the user installs the plugin again. Preserve unrecognized or
edited files. Host-specific activation and proof requirements still apply.

## Grok Build local delivery

The December 20, 2026 decision supersedes the repository-local CLI package
proposal. A repo-local installation would isolate discovery but duplicate
updates per checkout and allow generated packages to travel through Git.
Profile installation matches Claude and Codex. Its skills can be visible
across projects, so keep enforcement project-scoped. Revisit if project selection cannot
isolate dispatch.
Install the generated portable core and hook extension once per
Grok Build user profile. Enable both in that profile. Keep project selection
in Safeword's existing project configuration. The profile hook checks the
current project before dispatch. Unselected projects get no enforcement or
activation. A selected project's guard does not depend on a successful
observation write. Require matching package identities, conformance and
current installed startup before reporting protection.

Removing one project leaves the profile installation available to others.
Explicit profile removal checks ownership under the profile lock.
Report retained resources accurately, including incomplete cleanup. Keep the
desktop decision separate under XHMWSC. Resolving collisions with repo-local
plugins is outside this decision.

Use `grok-build` for both public selection and the saved project preference.
The owner confirmed no existing Cursor or Grok Build customers. No legacy
migration or deprecated CLI alias is needed. Keep historical evidence
under its original identity. Never count it as Grok Build activation.

Desktop native and project hooks require separate installed evidence.
Keep project guards until one workspace-scoped native authority proves
activation in the current session. Preserve other clones and cloud behavior.


## OpenCode delivery

The OpenCode user profile declares the V2 plugin in the plural plugins
field. Activate it only in explicitly enrolled locations. Check CLI and TUI
separately. Uninstall respects remaining users of the shared package.

Trusted conformance and capture controllers exclusively write versioned sealed
conformance-run and owner-inventory records respectively. Native activation stores
remain the sole authority for live observations. Reuse profile-owned receipt
integrity and atomic publication; project JSON cannot manufacture a pass. Preserve
failed attempts and before/after ownership identities until explicit evidence
cleanup. Package declarations are derived immutable projections, not another
observation authority. Identity changes invalidate applicability; rollback creates
new evidence and cannot rewrite failed history.

## Consequences

Canonical changes require no equivalent host-policy edits. Necessary generated
copies and compatibility bridges remain, but they have no independent authorship.
Status can distinguish tested package behavior from current local activation.
Single-owner cutover, journaled recovery and ownership checks preserve user edits,
other checkouts and unselected integrations. Unknown proof remains incomplete.
New enrollment/evidence schemas become shared compatibility contracts.

## Alternatives

A universal runtime erases host semantics and adds infrastructure. Generation
alone retains parallel policy. Activation-only status overclaims guarantees;
running complete suites in every customer project adds redundant host setup.
Unconditional Grok Build enforcement would affect unselected projects. Deleting shared hooks
after one local cutover removes protection for teammates/cloud. Unsigned project
assertions and cross-machine receipt-key sharing cannot establish the chosen trust
boundary. Permanently active dual delivery makes ownership ambiguous.

## Reassess

Revisit if exact-target native registration or automated proof fails, the host
cannot provide a single-owner session handshake, configuration classes cannot
represent supported guarantees, package provenance/integrity loses its binding,
OpenCode loses project isolation, or recovery cannot preserve user ownership.
New host capability may replace a translation only after equivalent proof.

## Implementation

All behavior here remains proposed. Ticket 2ENRH5 owns implementation and its
feature-local design in `impl-plan.md`; this record owns the durable cross-feature
constraints. Mark the existing Registry-Driven Agent Integrations decision
partially superseded only when proved Grok Build cutover ships. Retain the complete
native-bundle resource contract and single installed-CLI resolver.

## Desktop qualification

The headless suite covers the CLI and terminal runs. The desktop follow-up
owns these four scenarios. A CLI result cannot establish desktop protection.

| Scenario | 2ENRH5 proof | XHMWSC proof |
| --- | --- | --- |
| Evidence from a different host version cannot satisfy the required target | Transferred to XHMWSC | Public Grok Build status check |
| Manual host observation cannot count as an automated check | Transferred to XHMWSC | Public Grok Build status check |
| Failed required target execution cannot be replaced silently | Transferred to XHMWSC | Public Grok Build status check |
| Applicable automated target evidence satisfies the plugin claim | Transferred to XHMWSC | Public Grok Build status check and installed native IDE evidence |
