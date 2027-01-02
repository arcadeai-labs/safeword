// One chat, one reviewed revision. Initially the approval question is fresh.
// A context is visible when the ticket-specific handler observes the event.
module consent {
  var stage: str
  var pending: bool
  var fresh: bool
  var direct: bool
  var visible: bool

  action init = all {
    stage' = "asked", pending' = true, fresh' = true, direct' = false, visible' = true
  }

  action reply = all {
    or { stage == "asked", stage == "restored" },
    stage' = "answered",
    pending' = pending, fresh' = fresh, direct' = (stage == "asked"), visible' = visible
  }

  action intervene(source: str, target: str): bool = {
    nondet seen = Set(true, false).oneOf()
    all {
      stage == source, stage' = target, visible' = seen,
      pending' = (pending and not(seen)),
      fresh' = false, direct' = direct
    }
  }

  action restore = all {
    stage == "report", stage' = "restored", visible' = true,
    pending' = pending, fresh' = fresh, direct' = direct
  }

  action step = any {
    reply,
    intervene("asked", "prompt"),
    intervene("prompt", "report"),
    restore,
    all {
      stage == "answered", stage' = stage, pending' = pending,
      fresh' = fresh, direct' = direct, visible' = visible
    }
  }

  val ticketPolicy = stage != "answered" or (pending == direct)
  val chatPolicy = stage != "answered" or (fresh == direct)
  val noDirectSuccess = not(stage == "answered" and direct and fresh)
}
