# Dimensions: export-labels

| Dimension          | Partitions                                                      | Proof                |
| ------------------ | --------------------------------------------------------------- | -------------------- |
| Parcels in the CSV | 801; 5,000                                                      | Scenarios: R1 and R2 |
| Output path        | Empty; holds an earlier file                                    | Scenarios: R1 and R3 |
| CSV file           | Readable; missing                                               | Scenarios: R1 and R3 |
| Rows               | All complete; one with an empty field; one with a missing field | Scenarios: R3        |
| Run                | First; again after a failure                                    | Scenarios: R1 and R3 |
| Label maker        | Works; fails partway                                            | Scenario: R3         |
