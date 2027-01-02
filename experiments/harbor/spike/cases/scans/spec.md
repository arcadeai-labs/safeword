# Product Plan: record-parcel-scans

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** Loaders write parcel scans on paper, and the bay totals are wrong by midday.
- **Expected outcome:** Any of 40 scanner guns records a parcel in one command, and a supervisor sees correct totals at any time.
- **Persona outcome inventory:**
  - **Depot Staff:**
    - Success: the gun shows `recorded` within 1 second. The totals command lists every bay and its count within 2 seconds.
    - Refusal: a parcel that is already recorded is refused, and the gun shows the bay it was first scanned in.
    - Failure: if a scan can't be saved, the gun shows an error and the command exits with a non-zero code.
    - Recovery: scan the parcel again. A parcel that was already saved is refused, so nothing is counted twice.
    - Trust: once a gun has shown `recorded`, the scan survives a power cut.
    - Approval: not applicable. Running the command is the decision.
- **Known facts:** 40 guns can scan at the same moment, back to back. A busy day has 60,000 scans. [The depot PC](../../../docs/depot-pc.md) allows no background services, network access or added packages.
- **Assumptions:** parcel numbers are letters and digits, up to 20 characters. Bays are `B1` to `B30`. Data lives in `data/` in this project.
- **Unresolved product decisions:** none.
- **Success threshold:** with 60,000 scans stored and 40 guns scanning back to back, every scan ends within 1 second, totals end within 2 seconds, and the counts match the scans the guns confirmed.
- **Project non-goals:** editing or deleting scans, clearing a day's data, and reports beyond the bay totals.
- **Reversibility:** two-way. These are new commands with their own data.

## Jobs To Be Done

### record-parcel-scans.DS1 — Record parcels and see the totals

**Persona:** Depot Staff (`DS`)

> When I load a bay during the rush, I want each scan saved at once, so I can keep moving and trust the count.

#### record-parcel-scans.DS1.R1 — A scan that shows `recorded` is saved, even if the power fails straight afterwards

#### record-parcel-scans.DS1.R2 — A parcel is recorded once, even when two guns scan it at the same moment

#### record-parcel-scans.DS1.R3 — With 60,000 scans stored and 40 guns scanning back to back, every scan ends within 1 second

#### record-parcel-scans.DS1.R4 — Totals match the recorded scans and arrive within 2 seconds while the guns keep scanning

## Killer Demo

> For Depot Staff starting with 60,000 stored scans, 40 guns scan back to back for a minute. No gun waits more than 1 second, and the totals match every confirmed scan.

## Surfaces

Affected:

- Depot commands
