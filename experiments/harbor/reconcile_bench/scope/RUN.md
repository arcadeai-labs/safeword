# Verify the scope selection follow-up

Use the [same setup](../RUN.md) as the first reconciliation pilot. From the checkout root, the recorded results can be inspected without model calls. Replay requires the pinned Safeword revision and installed project dependencies.

```sh
root=$PWD
cd experiments/harbor
export PYTHONPATH=$PWD
uv sync --locked
.venv/bin/python -m reconcile_bench.scope.report
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.scope.report --replay
```

**`reconcile_bench.scope.report --replay` no longer matches the archive, with or without `--followup`.** It needs the original revision, which is not public. See [which replays still work](../../README.md#replaying-archived-results).

The replay compiles the clean engine and 18 single-fault builds. It checks every calibration witness and starter and compares observations for each of the 36 new suites against the archive. To verify the three historical conditions separately, use `reconcile_bench.report --replay` as in the first pilot. Each report checks the CSV against the compressed evidence.

## Prepare a new job

Use the Docker image specified in the [original setup](../RUN.md). The frozen guide is in [guide.txt.gz](guide.txt.gz). For a candidate run, append `--candidate "$root/packages/cli/templates/skills/formal-methods"` to the preparation command. Save the new job separately from the published evidence.

```sh
mkdir -p jobs
job=$(mktemp -d "$PWD/jobs/scope-revision.XXXXXXXX")
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.scope.run "$job"
"$root/scripts/dev" .venv/bin/harbor run -p "$job/controls" -a oracle -n 4 \
  --max-retries 0 --jobs-dir "$job" --job-name certification -q
```

Check for six full-reward controls. Each candidate gets 12 attempts across the four familiar briefs. The other 24 attempts cover two new briefs with four conditions and three repeats each. The historical three conditions for the familiar briefs are read from the [prior archive](../evidence.json.gz).

## Run 36 paid trials

Use authenticated Claude Code with Sonnet 5.5 at medium effort. The pilot used host CLI 2.1.337 and Harbor 0.25.0. Each session has a USD 0.45 budget setting. Model responses, latency and cache costs vary.

```sh
export SCOPE_WORKSPACE="$job/workspace"
"$root/scripts/dev" .venv/bin/harbor run -p "$job/tasks" \
  -a reconcile_bench.agent:Author -n 5 --max-retries 0 \
  --jobs-dir "$job" --job-name measured -q
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.scope.report \
  --job "$job" --out "$job" --replay
```

Retain incomplete jobs and investigate failures before interpreting results. Keep raw CLI messages and account details in the ignored jobs directory.

## Reproduce the worked examples follow-up

Use `.venv/bin/python -m reconcile_bench.scope.report --followup` to inspect the separate follow-up. Add `--replay` and run through `"$root/scripts/dev"` to rebuild and verify the recorded observations.

For 18 new paid trials, follow the commands above with a new job directory. Add `--followup` to both the preparation and report commands. The follow-up uses [its own guide](followup/guide.txt.gz) and reuses the same briefs. Its report reads both previous archives. Compare the two groups separately. Every brief is now familiar.
