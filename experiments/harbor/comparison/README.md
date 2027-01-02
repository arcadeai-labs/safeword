# Safeword on/off comparison

Run the same Harbor task twice on one host: Safeword inactive (`baseline`) and
the current checkout installed (`checkout`). Both arms use the same model,
effort, dollar budget, host auth, and CLI pins. Baseline setup evidence records
that Safeword is inactive. Compare the finished patch, cost, and traces.

`./compare.sh` remains the cheap Claude-only check. Use this runner for Claude,
Codex, Antigravity (`agy`), and Grok Build (`grok` or `grok-build`).

From `experiments/harbor`, resolve models from the locally installed CLIs, then
run one host. Set `SAFEWORD_EVAL_CODEX_REVIEW_AUTH` and
`CLAUDE_CODE_OAUTH_TOKEN` as in the [intake runner](../intake/README.md). Include
`--antigravity` or `--grok` when that host is the author.

Claude on this runner still uses the cheap author default (Haiku unless
`--author opus`). Codex uses the newest Sol in the local catalog. Antigravity
uses Carbon medium. Grok Build uses the default model marked by the local Grok
CLI.

```sh
mkdir -p jobs
# Claude
uv run --locked python resolve_comparison.py jobs/claude-on-off.json
uv run --locked python -m comparison.run jobs/claude-simple-fix claude \
  --comparison jobs/claude-on-off.json --task simple-fix --budget 0.50

# Codex
SAFEWORD_EVAL_CODEX_REVIEW_AUTH="$HOME/.codex/auth.json" \
  uv run --locked python resolve_comparison.py jobs/codex-on-off.json
uv run --locked python -m comparison.run jobs/codex-simple-fix codex \
  --comparison jobs/codex-on-off.json --task simple-fix --budget 0.50

# Antigravity
uv run --locked python -m intake.agy_auth login
uv run --locked python resolve_comparison.py jobs/agy-on-off.json --antigravity
uv run --locked python -m comparison.run jobs/agy-simple-fix agy \
  --comparison jobs/agy-on-off.json --task simple-fix --budget 0.50

# Grok Build
uv run --locked python -m intake.grok_auth login
uv run --locked python resolve_comparison.py jobs/grok-on-off.json --grok
uv run --locked python -m comparison.run jobs/grok-simple-fix grok \
  --comparison jobs/grok-on-off.json --task simple-fix --budget 0.50
```

Pass `--arm baseline` or `--arm checkout` to run one arm. The default task is
`simple-fix`. Other `compare.sh` fixtures work when their Dockerfiles can take
the pinned host CLIs, including `edit-preservation` and `reservation`.

These runs use real accounts. CI covers the offline wiring only.
