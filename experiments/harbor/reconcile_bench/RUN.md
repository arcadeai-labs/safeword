# Reproducing the reconciliation benchmark

Start at the Safeword root with the pinned toolchain, installed repository dependencies and full Git history. The original runs used `0fdcb4d7f39c1f81e34e28b4ebc20330c89d42d3`, which is not public. Replays build from the first public release, `18085bda`, instead. The [trial table](results.csv) and [compressed JSON](evidence.json.gz) contain all 36 suites, charges, methods, scope limits, file read requests and graded observations. They exclude raw CLI transcripts and credentials.

## Verify without model calls

```sh
root=$PWD
cd experiments/harbor
export PYTHONPATH=$PWD
uv sync --locked
.venv/bin/python -m reconcile_bench.report
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.report --replay
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.diagnostics
```

The replay builds the pinned code and all single-fault variants in a temporary checkout, calibrates each one and compares every observation to the archive. The grader only accepts commands from the [fixture language](API.txt). Model output is always treated as data. The separate diagnostics check the full schema, the grader controls and the effect of dropping redundant initial absence assertions. These checks never overwrite results.

## Prepare another Harbor job

The original Docker image was `safeword-harbor-intake:2.1.330-0.172.0` with ID `sha256:ddda05bcf42c91957a32caf1e5d98d848a1b2f67c11df9a25a6eeacd3e66803f`. Only Bun 1.4.4, Python 3 and the shell are used inside the container. A compatible replacement can be built with the repository's pinned Bookworm base. Its image ID will differ.

```sh
if ! docker image inspect safeword-harbor-intake:2.1.330-0.172.0 > /dev/null 2>&1; then
  export FORMAL_BENCH_IMAGE=safeword-reconciliation:1.4.4
  {
    head -1 intake/csv/environment/Dockerfile
    echo 'RUN npm install --global --no-audit --no-fund bun@1.4.4'
    echo 'WORKDIR /app'
  } | docker build -t "$FORMAL_BENCH_IMAGE" -
fi
mkdir -p jobs
job=$(mktemp -d "$PWD/jobs/reconcile-bench.XXXXXXXX")
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.prepare "$job"
"$root/scripts/dev" .venv/bin/harbor run -p "$job/controls" -a oracle -n 3 \
  --max-retries 0 --jobs-dir "$job" --job-name certification -q
```

Expect four full-reward controls and a passing clean reference for each calibration test. The source snapshot uses the selected revision, the installed workspace dependencies and the original [guide archive](../formal_bench/guides.json.gz). Review the [plan](plan.md) and keep failed jobs.

## Collect 36 new model responses

The measured run uses authenticated host Claude Code with only Read available in the temporary source directory. Each session has a USD 0.45 budget setting. Model outputs, costs and timing can vary. The local binary was 2.1.337 with Sonnet 5.5 at medium effort. The grader exercises four managed file definitions. The author can inspect three source excerpts.

```sh
export SCOPE_WORKSPACE="$job/workspace"
"$root/scripts/dev" .venv/bin/harbor run -p "$job/tasks" \
  -a reconcile_bench.agent:Author -n 5 --max-retries 0 \
  --jobs-dir "$job" --job-name measured -q
"$root/scripts/dev" .venv/bin/python -m reconcile_bench.report \
  --job "$job" --out "$job" --replay
```

The report checks task IDs, prompt hashes, model trial completion, reward consistency and the clean verdict for each detecting scenario. It refuses to overwrite an existing archive. Keep account-specific session logs under the ignored jobs directory.
