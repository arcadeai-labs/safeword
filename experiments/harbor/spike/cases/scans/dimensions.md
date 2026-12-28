# Dimensions: record-parcel-scans

| Dimension              | Partitions                                       | Proof                |
| ---------------------- | ------------------------------------------------ | -------------------- |
| Guns scanning together | 1; 2 on the same parcel; 40 on different parcels | Scenarios: R2 and R3 |
| Scans already stored   | 0; 60,000                                        | Scenarios: R3 and R4 |
| End of a scan          | Recorded; refused; can't be saved                | Scenarios: R1 and R2 |
| Retry after a failure  | Nothing was saved; the save stopped partway      | Scenarios: R1        |
| Power                  | On; cut just after `recorded`                    | Scenario: R1         |
