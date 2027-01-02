import unittest

from reconcile_bench.agent import session_result


class AuthorResultTests(unittest.TestCase):
    def test_summary_after_success_does_not_replace_answer(self):
        answer = {"type": "result", "structured_output": {"tests": ["one"]}}
        summary = {"type": "system", "subtype": "task_summary"}
        self.assertIs(session_result([summary, answer, summary]), answer)
        self.assertIs(session_result([answer]), answer)

    def test_missing_or_ambiguous_answer_is_an_error(self):
        result = {"type": "result"}
        for events in ([], [{"type": "system"}], [result, result]):
            with self.assertRaises(RuntimeError):
                session_result(events)

    def test_error_result_cannot_be_hidden_by_summary(self):
        error = {"type": "result", "is_error": True}
        self.assertIs(session_result([error, {"type": "system"}]), error)
