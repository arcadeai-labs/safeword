# Verify: check-reasoning-experiments (GQ96DF)

**Test Suite:** ✓ 315/315 tests pass in `experiments/harbor`, with 6 more skipped, plus 11/11 of its Node tests. Harbor's Docker controls passed on the previous commit, which has the same experiment code. CI runs Harbor's complete check and the full Safeword suite on the pull request
**Gherkin:** ⏭️ Not run locally: no feature file or step changed. CI runs the acceptance lane
**Build:** ⏭️ Skipped: no shipped code changed
**Typecheck:** ✅ The root `mypy` reports the same 12 errors as `main`, in `intake`, `resolve_comparison.py` and `scenario/test_score.py`. It reported 2,167 before the archived experiments were left out
**Lint:** ✅ Ruff reports nothing in the files this change adds. Its one error, in `preservation-pilot/prepare.py`, is already on `main`. Prettier and markdownlint pass on this ticket
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Archived results:** ✅ Of 22 offline replays, 9 match their archive and 13 do not. The mismatches are differing results, not crashes. `experiments/harbor/README.md` lists each one and explains why
**Quality review:** ✅ An independent Claude review recomputed the headline results from the archives, and they hold. It found false replay claims, two overstated conclusions, undisclosed timeouts and dead links, which are fixed. An independent Codex review approved this ticket, the type-check setting and the README
**Secrets:** ✅ Scans of the files and the unpacked archives found none
**PR Scope:** ✅ Experiment code, records and archives, the full-history checkout Harbor's tests need, the type-check setting, design and ticket records, and this ticket. No shipped code changed
**Dep Drift:** ✅ Clean: `pip-audit` finds no known vulnerabilities in the root environment
**Evidence limits:** No paid model trials were rerun. The trials are small and mostly use one Claude model. The raw logs behind the TKSQXT report were never published, so its figures cannot be rechecked here. The archived scripts are not checked against the strict type standard
