# Replay the scope discovery comparison

From `experiments/harbor`, use the [locked Harbor setup](../README.md). Replaying the archived tests uses no model calls or Docker.

```sh
uv sync --locked
export PYTHONPATH=$PWD
.venv/bin/python -m unittest scope_transfer.test_fixture
.venv/bin/python -m scope_transfer.run
```

The replay checks the fixture digest, all 24 prompt hashes, unique assignments, clean results and every individual fault result. The [evidence](evidence.json.gz) includes only structured responses, measurements, assignment metadata and observations. Each `caught` list names zero-based test indices. The scripts share the reconciliation pilot's author and collector. This author gets no tools, source snapshots or access to the verifier. Both prompts contain a public brief and the corresponding guide. The tests-only response format precludes grading claims of exhaustive coverage.

## Run fresh sessions

Use the [image and author setup](../reconcile_bench/RUN.md). Create a new job in the ignored jobs directory. Calibration also runs locally during preparation.

```sh
mkdir -p jobs
job=$(mktemp -d "$PWD/jobs/scope-transfer.XXXXXXXX")
.venv/bin/python -m scope_transfer.run --prepare "$job"
.venv/bin/harbor run -p "$job/controls" -a oracle -n 4 \
  --max-retries 0 --jobs-dir "$job" --job-name certification -q
```

Check the four rewards in the certification results. Each must equal 1. The next command launches 24 paid sessions with a $0.45 per-session CLI budget setting. Keep incomplete trials and inspect failures locally.

```sh
.venv/bin/harbor run -p "$job/tasks" -a scope_transfer.run:ContractAuthor \
  -n 5 --max-retries 0 --jobs-dir "$job" --job-name measured -q
.venv/bin/python -m scope_transfer.run --collect "$job" --out "$job/evidence.json.gz"
```

The collector refuses to overwrite an existing archive. Keep raw session logs in the ignored job directory.

## Check retention on Safeword

The [reconciliation rerun](reconciliation/results.csv) uses the original six briefs, archived [standalone comparison](../reconcile_bench/scope/standalone/README.md), a separate candidate job and the same pinned production engine. Its harness calls the candidate arm `concrete`. From `experiments/harbor` with the [reconciliation prerequisites](../reconcile_bench/RUN.md), replay its suites without new author sessions.

```sh
../../scripts/dev .venv/bin/python -m reconcile_bench.scope.report \
  --followup --out scope_transfer/reconciliation --replay
```

For a fresh measurement, follow the [18-session procedure](../reconcile_bench/scope/RUN.md#reproduce-the-worked-examples-follow-up) and add `--candidate "$job/candidate"` to preparation after copying `scope_transfer/candidate.md` to `"$job/candidate/SKILL.md"` in an otherwise empty candidate directory. The console report compares against the early pilot archives. Compare the new CSV with [the standalone CSV](../reconcile_bench/scope/standalone/results.csv) to assess retention.

## Replay the validity check

The [validity experiment](validity/README.md) reuses the original harness. From `experiments/harbor` with the setup above, run the following offline checks.

```sh
.venv/bin/python -m unittest scope_transfer.test_fixture scope_transfer.validity.test_fixture
.venv/bin/python -m scope_transfer.run
.venv/bin/python -m scope_transfer.run --study museum
.venv/bin/python -m scope_transfer.run --study blind
../../scripts/dev .venv/bin/python -m reconcile_bench.scope.report \
  --followup --out scope_transfer/validity/reconciliation --replay
.venv/bin/python -m scope_transfer.validity.compare
```

The last command reads all three sets of archived scores, prints per-fault counts in guide order and applies the [criteria](validity/plan.md). Safeword results include the simple control in their headline count as in the earlier comparison. Museum and laundry scores separate that control.

For fresh sessions, run the preparation, certification, measurement and collection procedure above in a new directory for each study. Add `--study museum` to the preparation and collection commands for 12 candidate sessions, or `--study blind` for 24 interleaved sessions. Run four concurrent trials for these two studies. The latter tasks are now public. They can serve as regression checks in later experiments. For the 18 Safeword sessions, use the retention procedure with `scope_transfer/validity/candidate.md`.
