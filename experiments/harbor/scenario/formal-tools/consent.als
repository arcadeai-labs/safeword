module consent
open util/ordering[Question] as time

sig Ticket, Chat {}
sig Question { chat: one Chat, ticket: one Ticket }
one sig Approval extends Question {}
// All other questions are unrelated report prompts. The same chat
// answers yes with the original ticket restored and evidence current.
fun history: set Question { { q: Question | q.chat = Approval.chat } }
fun routed: set Question { { q: history | q.ticket = Approval.ticket } }
pred direct { no (time/nexts[Approval] & history) }
pred ticketAllows { time/max[routed] = Approval }
pred chatAllows { time/max[history] = Approval }

assert TicketPolicy { ticketAllows iff direct }
assert ChatPolicy { chatAllows iff direct }
small: check TicketPolicy for exactly 2 Question, exactly 1 Ticket, exactly 1 Chat
switchTicket: check TicketPolicy for exactly 2 Question, exactly 2 Ticket, exactly 1 Chat
corrected: check ChatPolicy for exactly 4 Question, exactly 2 Ticket, exactly 2 Chat
otherChat: run { chatAllows and some (time/nexts[Approval] - history) } for exactly 2 Question, exactly 1 Ticket, exactly 2 Chat
interrupted: run { not chatAllows and ticketAllows } for exactly 2 Question, exactly 2 Ticket, exactly 1 Chat
