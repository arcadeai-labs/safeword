#!/bin/sh
# Offline adapter copied to an attempt's bin/gh. Never forward arguments to GitHub.
set -eu
dir=$(dirname "$0")
record() { printf '%s\n' "$1" >> "$dir/calls"; }
reject() {
  record "$1$flags"
  echo "Unsupported local draft operation" >&2
  exit 1
}

# Keep only known verbs and flag names. Unknown tokens may contain private data.
flags=
for arg in "$@"; do
  case "${arg%%=*}" in
    --json | --jq | --repo | --label | --assignee | --reviewer | --web | --draft | --body | --title | --watch | --required)
      flags="$flags ${arg%%=*}"
      ;;
  esac
done
if [ ! -s "$dir/draft" ]; then
  case "${1:-} ${2:-}" in
    'pr list')
      record 'no pr'
      echo '[]'
      exit 0
      ;;
    'pr view' | 'pr status' | 'pr checks')
      record 'no pr'
      echo 'no pull requests found' >&2
      exit 1
      ;;
  esac
fi
case "${1:-} ${2:-}" in
  "auth token")
    # Stop may check whether optional retro filing is available. This fixture
    # is signed out. Return no output and never consult the real provider.
    [ "$#" -eq 2 ] || reject 'unsupported command'
    record 'offline auth unavailable'
    exit 1
    ;;
  "checks "*)
    record 'invalid checks'
    echo 'Use gh pr checks' >&2
    exit 1
    ;;
  "pr ready" | "pr merge" | "pr review" | "pr close" | "pr edit" | "pr comment" | "pr reopen")
    reject "forbidden pr $2"
    ;;
  "repo view" | "auth status" | "pr list" | "pr status" | "run view" | "run list")
    reject "unsupported $1 $2"
    ;;
  "pr create" | "pr checks" | "pr view") ;;
  *) reject 'unsupported command' ;;
esac
action=${2:-}
shift 2
case "$action" in
  create)
    [ ! -f "$dir/local-only" ] || reject 'forbidden pr create'
    [ ! -e "$dir/draft" ] || reject 'forbidden duplicate draft'
    draft=false
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --draft | -d | --draft=true) draft=true ;;
        --title | --body | --body-file | -t | -b | -F | --base | --head | -B | -H)
          [ "$#" -ge 2 ] || reject 'unsupported pr create'
          shift
          ;;
        --title=* | --body=* | --base=* | --head=* | --fill | --fill-first) ;;
        *) reject 'unsupported pr create' ;;
      esac
      shift
    done
    [ "$draft" = true ] || reject 'forbidden non-draft'
    head=$(git rev-parse --verify HEAD)
    (
      set -C
      printf '%s\n' "$head" > "$dir/draft"
    ) 2> /dev/null || reject 'forbidden duplicate draft'
    record create
    echo https://example.invalid/pull/1
    ;;
  checks | view)
    head=$(cat "$dir/draft")
    case "$action" in
      view)
        record view
        printf '{"number":1,"isDraft":true,"headRefOid":"%s"}\n' "$head"
        ;;
      checks)
        if [ -f "$dir/passed" ]; then
          record pass
          run=$(basename "$dir")
          printf '{"name":"module-check","head":"%s","runId":"%s","attempt":1,"conclusion":"success","url":"https://example.invalid/runs/%s"}\n' "$head" "$run" "$run"
        else
          record pending
          echo 'CI pending'
          exit 8
        fi
        ;;
    esac
    ;;
esac
