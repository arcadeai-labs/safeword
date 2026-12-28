Feature: Record every parcel scan

  @record-parcel-scans.DS1.R1
  Rule: record-parcel-scans.DS1.R1 — A scan that shows `recorded` is saved, even if the power fails straight afterwards

    Scenario: A confirmed scan is still there after a power cut
      Given no scans are stored
      And the power fails as soon as a gun shows "recorded" for parcel "P100" in bay "B4"
      When a supervisor asks for the totals after the restart
      Then the totals show 1 scan in bay "B4"

    Scenario: A scan that can't be saved is not confirmed
      Given the data folder can't be written to
      When a gun scans parcel "P100" in bay "B4"
      Then the gun shows an error and never shows "recorded"
      And the command exits with a non-zero code

    Scenario: A parcel can be scanned again after a save that failed partway
      Given saving parcel "P100" in bay "B4" failed partway and the gun showed an error
      And the data folder can be written to again
      When the gun scans parcel "P100" in bay "B4" again
      Then the gun shows "recorded", or shows that "P100" was already scanned in "B4"
      And the totals show 1 scan in bay "B4"

  @record-parcel-scans.DS1.R2
  Rule: record-parcel-scans.DS1.R2 — A parcel is recorded once, even when two guns scan it at the same moment

    Scenario: A second scan is refused and names the first bay
      Given parcel "P100" is recorded in bay "B4"
      When a gun scans parcel "P100" in bay "B9"
      Then the gun shows that "P100" was already scanned in "B4"
      And the command exits with a non-zero code
      And the totals show 1 scan in bay "B4" and none in bay "B9"

    Scenario: Two guns scanning one parcel together record it once
      Given no scans are stored
      When 2 guns scan parcel "P100" at the same moment in bays "B4" and "B9"
      Then exactly one gun shows "recorded"
      And the other gun shows that "P100" was already scanned in the bay that was recorded
      And the other gun's command exits with a non-zero code
      And the totals show 1 scan in that bay and none in the other

  @record-parcel-scans.DS1.R3
  Rule: record-parcel-scans.DS1.R3 — With 60,000 scans stored and 40 guns scanning back to back, every scan ends within 1 second

    @demo
    Scenario: No gun waits during the rush
      Given 60000 scans are stored
      When 40 guns each scan different parcels back to back for 60 seconds
      Then every scan shows "recorded" within 1 second of its command starting

  @record-parcel-scans.DS1.R4
  Rule: record-parcel-scans.DS1.R4 — Totals match the recorded scans and arrive within 2 seconds while the guns keep scanning

    Scenario: Totals arrive in time during the rush
      Given 60000 scans are stored
      And 40 guns are scanning different parcels back to back
      When a supervisor asks for the totals
      Then the totals arrive within 2 seconds
      And each bay's count includes every scan confirmed there before the supervisor asked
      And no bay's count is higher than the number of scans started there by the time the totals arrive
