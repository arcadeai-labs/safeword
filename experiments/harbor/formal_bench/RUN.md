# Reproduce the formal methods benchmark

Start at the repository root. The recorded results and checkers can be inspected without an account or any model calls. See the [scorecard](README.md) and [frozen scoring plan](plan.md).

```sh
root=$PWD
cd experiments/harbor
export PYTHONPATH=$PWD
uv sync --locked
.venv/bin/python -m formal_bench.report
.venv/bin/python -m unittest formal_bench.test_fixtures
```

For execution, the original local image was `safeword-harbor-intake:2.1.330-0.172.0` with image ID `sha256:ddda05bcf42c91957a32caf1e5d98d848a1b2f67c11df9a25a6eeacd3e66803f`. The verifier uses its Python 3.11.2, coreutils and unprivileged user. On a different machine, build a compatible Bookworm environment using the base of the [intake fixture](../intake/csv/environment/Dockerfile). This fallback has a different image ID.

```sh
if ! docker image inspect safeword-harbor-intake:2.1.330-0.172.0 > /dev/null 2>&1; then
  export FORMAL_BENCH_IMAGE=safeword-formal:bookworm
  {
    head -1 intake/csv/environment/Dockerfile
    echo 'WORKDIR /app'
  } \
    | docker build -t "$FORMAL_BENCH_IMAGE" -
fi
.venv/bin/python -m formal_bench.replay --recorded
```

The replay verifies checker hashes and outcomes against the CSV, tests the grader, then reruns all three variants for every checker in an offline, read-only container. Treat generated code as untrusted. The compressed JSON contains only checker source and verifier observations. Keep raw CLI responses and account metadata in ignored job directories.

## Prepare a fresh comparison

```sh
mkdir -p jobs
job=$(mktemp -d "$PWD/jobs/formal-bench.XXXXXXXX")
.venv/bin/python -m formal_bench.prepare "$job"
.venv/bin/harbor run -p "$job/controls" -a oracle -n 3 \
  --jobs-dir "$job" --job-name certification -q
```

Inspect the six control trials for full reward and clean references. By default the original and expanded guide texts come from `guides.json.gz`. To measure a revision, append `--candidate "$root/packages/cli/templates/skills/formal-methods"` to the prepare command in a new job. Each job records prompt hashes, guide hashes, image ID, case sizes, mutation counts and the scoring plan.

## Run 54 paid trials

Use an authenticated host Claude Code installation. The pilot used 2.1.337 with Sonnet 5.5 and medium effort. The per-session CLI budget setting is USD 0.35. Model outputs, costs and timing can vary.

```sh
"$root/scripts/dev" .venv/bin/harbor run -p "$job/tasks" \
  -a formal_bench.agent:Author -n 4 --max-retries 0 \
  --jobs-dir "$job" --job-name measured -q
.venv/bin/python -m formal_bench.report --job "$job" --csv "$job/results.csv"
.venv/bin/python -m formal_bench.replay --job "$job"
```

Preserve incomplete jobs and report their failures. The report requires all 54 trials and refuses to overwrite an existing CSV. The built-in Harbor reward only measures validated detections. Use the report for the other outcomes and the per-defect comparisons.
