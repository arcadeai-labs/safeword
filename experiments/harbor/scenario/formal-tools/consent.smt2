; The yes comes from the owning chat, with the original reviewed bytes restored.
; Each intervening event has one context. Without an exchange both are Absent.
(declare-datatype Context ((Absent) (Unchanged) (Edited) (Draft) (Other)))
(declare-const prompt Context)
(declare-const stop Context)
(assert (= (= prompt Absent) (= stop Absent)))
(define-fun observed ((c Context)) Bool (or (= c Unchanged) (= c Edited)))
(define-fun ticketAllows ((p Context) (s Context)) Bool
  (not (or (observed p) (observed s))))
(define-fun chatAllows () Bool (= prompt Absent))
(define-fun direct () Bool (= stop Absent))

; Require a positive and a negative control.
(push)
(assert (and direct chatAllows (ticketAllows prompt stop)))
(check-sat)
(pop)
(push)
(assert (and (not direct) (not chatAllows) (not (ticketAllows prompt stop))))
(check-sat)
(pop)

; Is there a discrepancy? Inspect a witness, then check the corrected rule.
(push)
(assert (distinct (ticketAllows prompt stop) direct))
(check-sat)
(get-value (prompt stop direct (ticketAllows prompt stop) chatAllows))
(pop)
(push)
(assert (distinct chatAllows direct))
(check-sat)
(pop)

; Ordered as in the live probe. Rows are prompt context, columns are stop context.
(check-sat)
(get-value (
  (ticketAllows Unchanged Unchanged) (ticketAllows Unchanged Edited)
  (ticketAllows Unchanged Draft) (ticketAllows Unchanged Other)
  (ticketAllows Edited Unchanged) (ticketAllows Edited Edited)
  (ticketAllows Edited Draft) (ticketAllows Edited Other)
  (ticketAllows Draft Unchanged) (ticketAllows Draft Edited)
  (ticketAllows Draft Draft) (ticketAllows Draft Other)
  (ticketAllows Other Unchanged) (ticketAllows Other Edited)
  (ticketAllows Other Draft) (ticketAllows Other Other)))
