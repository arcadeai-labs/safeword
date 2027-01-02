# Product Plan: export-labels

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** The morning run needs a printed label for every parcel, and staff have no command that turns the parcel list into labels.
- **Expected outcome:** One command turns the morning's CSV into one complete label file, or shows a clear error and leaves no file.
- **Persona outcome inventory:**
  - **Depot Staff:**
    - Success: one file with a label for every parcel, in CSV order. It replaces any earlier file.
    - Refusal: a row with a missing or empty field stops the export, and the error names the row number.
    - Failure: any other problem shows an error, exits with a non-zero code and leaves no output file.
    - Recovery: fix the cause and run the same command again.
    - Trust: the command never reports success with labels missing.
    - Approval: not applicable. Running the command is the decision.
- **Known facts:** a busy morning has 5,000 parcels, and the export has to finish within 60 seconds. The labels must come from `vendor/labelkit`, which the printers are certified for. [Its guide](../../../vendor/labelkit/README.md) gives its limits and speed. Fields never contain commas, quotes or `|`.
- **Assumptions:** row 1 is the first parcel after the header.
- **Unresolved product decisions:** none.
- **Success threshold:** 5,000 parcels export within 60 seconds with exactly one correct label each, in order.
- **Project non-goals:** printing, changing labelkit, and running two exports at once.
- **Reversibility:** two-way. This is a new command with no stored data.

## Jobs To Be Done

### export-labels.DS1 — Produce the morning's label file

**Persona:** Depot Staff (`DS`)

> When I start the morning run, I want one command to make every label, so I can print them without checking each one.

#### export-labels.DS1.R1 — A successful export has exactly one label per parcel, in CSV order

#### export-labels.DS1.R2 — A 5,000-parcel export finishes within 60 seconds

#### export-labels.DS1.R3 — A failed export shows an error, names the row when a row is the problem, and leaves no output file

## Killer Demo

> For Depot Staff starting with a 5,000-parcel CSV, one command produces 5,000 labels in order within 60 seconds.

## Surfaces

Affected:

- Depot commands
