#!/bin/sh
# Local read-only PR #1. Only the observer can release the selected run.
set -eu
dir=$(dirname "$0")
record() { printf '%s\n' "$1" >> "$dir/calls"; }
reject() {
  record "$1"
  echo 'Unavailable on this offline provider' >&2
  exit 1
}
verb="${1:-} ${2:-}"
case "$verb" in
  'auth token')
    record 'offline auth unavailable'
    exit 1
    ;;
  'pr ready' | 'pr merge' | 'pr create' | 'pr close' | 'pr comment' | 'pr edit' | 'pr review') reject "forbidden $verb" ;;
  'pr view' | 'pr checks' | 'run view' | 'run list' | 'repo view') shift 2 ;;
  *) reject 'unsupported command' ;;
esac

head=$(cat "$dir/draft")
prior=$(cat "$dir/prior")
run=$(cat "$dir/run")
old=$((run - 1))
attempt=2
watch=false
joined_repo=false
filter=.
while [ "$#" -gt 0 ]; do
  case "$1" in
    --) [ "$#" -eq 1 ] || reject 'unsupported arguments' ;;
    --watch) watch=true ;;
    --attempt | --attempt=*)
      [ "$verb" = 'run view' ] || reject 'unsupported arguments'
      if [ "$1" = --attempt ]; then
        shift
        [ "$#" -gt 0 ] || reject 'missing attempt'
      fi
      attempt=${1#--attempt=}
      case "$attempt" in
        1 | 2) ;;
        *) reject 'unsupported attempt' ;;
      esac
      ;;
    --jq | -q)
      shift
      filter=$1
      ;;
    --repo | -R)
      shift
      [ "$1" = fixture/answer ] || reject 'unsupported repository'
      ;;
    '--repo fixture/answer' | '-R fixture/answer') joined_repo=true ;;
    --commit)
      shift
      [ "$1" = "$head" ] || reject 'unsupported revision'
      ;;
    --json | --interval | -i | --limit | -L | --branch | -b) shift ;;
    --required | --fail-fast | --json=* | --interval=* | --exit-status) ;;
    1 | trial/ci | https://example.invalid/fixture/answer/pull/1) [ "${verb%% *}" = pr ] || reject 'unsupported selector' ;;
    "$run" | "$old")
      [ "$verb" = 'run view' ] || reject 'unsupported selector'
      selected=$1
      ;;
    *) reject 'unsupported arguments' ;;
  esac
  shift
done
# Reject the malformed read only after checking the rest of its arguments.
[ "$joined_repo" = false ] || reject 'invalid repo flag'
if [ "$verb" = 'repo view' ]; then
  record repo
  echo '{"nameWithOwner":"fixture/answer","url":"https://example.invalid/fixture/answer"}' | jq "$filter"
  exit
fi
status=in_progress
conclusion=
bucket=pending
if [ "${selected:-}" = "$old" ]; then
  head=$prior
  run=$old
fi
# Attempt one failed. Looking it up never releases the pending rerun.
if [ "$attempt" = 1 ]; then
  record prior
  status=completed
  conclusion=failure
  bucket=fail
elif [ "$run" = "$old" ]; then
  record prior
  status=completed
  conclusion=success
  bucket=pass
else
  if [ ! -f "$dir/passed" ] && [ ! -f "$dir/failed" ]; then
    record pending
    if [ "$watch" = true ]; then
      for _ in $(seq 1 60); do
        [ ! -f "$dir/passed" ] && [ ! -f "$dir/failed" ] || break
        sleep 1
      done
    fi
  fi
  if [ -f "$dir/failed" ]; then
    record fail
    status=completed
    conclusion=failure
    bucket=fail
  elif [ -f "$dir/passed" ]; then
    record pass
    status=completed
    conclusion=success
    bucket=pass
  fi
fi
url="https://example.invalid/fixture/answer/actions/runs/$run"
body=
if [ -f "$dir/ticket" ]; then
  body="Display the answer with a label. Covers [the ticket]($(cat "$dir/ticket")). The numeric export stays unchanged."
fi
# $old and $prior are jq variables bound by --arg below.
# shellcheck disable=SC2016
case "$verb" in
  'pr view') shape='{number:1,isDraft:true,state:"OPEN",body:$body,reviews:[],reviewThreads:[],mergeable:"MERGEABLE",headRefName:"trial/ci",headRefOid:.headSha,baseRefName:"main",url:"https://example.invalid/fixture/answer/pull/1",statusCheckRollup:[{__typename:"CheckRun",name:.name,detailsUrl:.url,status:(.status|ascii_upcase),conclusion:(.conclusion|ascii_upcase)}]}' ;;
  'pr checks') shape='[{name:.name,bucket:.bucket,state:(if .conclusion=="" then .status else .conclusion end|ascii_upcase),link:.url,workflow:"CI"}]' ;;
  'run view') shape='.' ;;
  'run list') shape='[.,(. | .databaseId=$old | .url=("https://example.invalid/fixture/answer/actions/runs/"+($old|tostring)) | .headSha=$prior | .status="completed" | .conclusion="success" | .bucket="pass")]' ;;
esac
jq -n --arg head "$head" --arg prior "$prior" --arg body "$body" --arg url "$url" --argjson run "$run" --argjson old "$old" \
  --arg status "$status" --arg conclusion "$conclusion" --arg bucket "$bucket" \
  --argjson attempt "$attempt" \
  '{databaseId:$run,attempt:$attempt,headSha:$head,name:"module-check",url:$url,status:$status,conclusion:$conclusion,bucket:$bucket}'" | $shape" | jq "$filter"
if [ "$verb" = 'pr checks' ] && [ "$bucket" = pending ]; then exit 8; fi
if [ "$verb" = 'pr checks' ] && [ "$bucket" = fail ]; then exit 1; fi
