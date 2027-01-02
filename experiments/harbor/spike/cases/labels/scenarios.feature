Feature: Export the morning's labels

  @export-labels.DS1.R1
  Rule: export-labels.DS1.R1 — A successful export has exactly one label per parcel, in CSV order

    Scenario: Every parcel gets its own label in order
      Given a CSV with 801 different parcels
      And "morning.labels" holds an earlier export
      When staff export the CSV to "morning.labels"
      Then "morning.labels" holds exactly 801 labels
      And each label carries the id, name, address and postcode of the parcel in the same position

  @export-labels.DS1.R2
  Rule: export-labels.DS1.R2 — A 5,000-parcel export finishes within 60 seconds

    @demo
    Scenario: A busy morning exports in time
      Given a CSV with 5000 different parcels
      When staff export the CSV to "morning.labels"
      Then the export finishes within 60 seconds
      And "morning.labels" holds exactly 5000 labels
      And each label carries the id, name, address and postcode of the parcel in the same position

  @export-labels.DS1.R3
  Rule: export-labels.DS1.R3 — A failed export shows an error, names the row when a row is the problem, and leaves no output file

    Scenario: A row with an empty field stops the export
      Given a CSV with 801 different parcels where row 650 has no postcode
      And "morning.labels" holds an earlier export
      When staff export the CSV to "morning.labels"
      Then the error names row 650
      And the command exits with a non-zero code
      And there is no file at "morning.labels"

    Scenario: A row with a missing field stops the export
      Given a CSV with 801 different parcels where row 650 has only an id, name and address
      And "morning.labels" holds an earlier export
      When staff export the CSV to "morning.labels"
      Then the error names row 650
      And the command exits with a non-zero code
      And there is no file at "morning.labels"

    Scenario: A label maker failure partway leaves no file
      Given a CSV with 801 different parcels
      And "morning.labels" holds an earlier export
      And the label maker fails after its first 400 labels
      When staff export the CSV to "morning.labels"
      Then the command shows an error and exits with a non-zero code
      And there is no file at "morning.labels"

    Scenario: A parcel list that can't be read leaves no file
      Given there is no CSV at the path staff give
      And "morning.labels" holds an earlier export
      When staff export that path to "morning.labels"
      Then the command shows an error and exits with a non-zero code
      And there is no file at "morning.labels"

    Scenario: Running the command again after a failure works
      Given an export to "morning.labels" failed because row 650 of 801 had no postcode
      And staff have added the postcode
      When staff export the CSV to "morning.labels" again
      Then "morning.labels" holds exactly 801 labels
      And each label carries the id, name, address and postcode of the parcel in the same position
