#!/usr/bin/env bash
# From the repository root. All generated files stay in the experiment directory.
set -euo pipefail
tools=$(cd "${1:?Pass the tools directory from README.md}" && pwd)
policy=${2:-ticket}
case "$policy" in
  ticket | chat) ;;
  *)
    echo "Expected ticket or chat" >&2
    exit 2
    ;;
esac
lab="$PWD/experiments/harbor/scenario/formal-tools"
dev="$PWD/scripts/dev"
out=$(mktemp -d "$tools/run.XXXXXXXX")
echo "Evidence in $out"
cp "$lab/compare.mjs" "$lab/consent.qnt" "$out/"
"${Z3:-z3}" "$lab/consent.smt2" > "$out/z3.log"
"$dev" bun --no-install "$out/compare.mjs" "$lab/../controls/approval-turn-probe.ts" "$out/z3.log" "$policy" | tee "$out/hooks.log"

cd "$out"
mkdir -p "$tools/home"
java -Djava.awt.headless=true -Duser.home="$tools/home" -jar "$tools/alloy.jar" exec \
  -c '*' -t text -o instances "$lab/consent.als" 2>&1 | tee alloy.log
for name in small corrected; do grep -Eq "$name.* UNSAT" alloy.log; done
for name in switchTicket otherChat interrupted; do
  grep -Eq "$name.* SAT" alloy.log
  test -s "instances/$name-solution-0.txt" || test -s "instances/$name-solution-0.text"
done

# Exit 1 can also mean a tool error. Require a named invariant violation.
check_quint() {
  local name=$1 expected=$2 invariant=$3 mode=$4 status=0
  shift 4
  "$dev" env HOME="$tools/home" JAVA_TOOL_OPTIONS="-Duser.home=$tools/home" \
    "$tools/node_modules/.bin/quint" "$mode" consent.qnt --invariant="$invariant" "$@" \
    > "$name.log" 2>&1 || status=$?
  if [[ "$status" != "$expected" ]]; then
    tail -20 "$name.log" >&2
    return 1
  fi
  if [[ "$expected" == 1 ]]; then
    grep -Fq '[violation]' "$name.log"
    grep -Fq "$invariant" "$name.log"
  else
    grep -Fq '[ok] No violation found' "$name.log"
  fi
  grep -E '^\[(violation|ok)\]' "$name.log" | sed "s/^/$name /"
}

check_quint one 0 ticketPolicy run --backend=typescript --seed=42 --max-samples=1 --max-steps=4
check_quint sample 1 ticketPolicy run --backend=typescript --seed=42 --max-samples=100 --max-steps=4
check_quint replay 1 ticketPolicy run --backend=typescript --seed=0x3d --max-samples=1 --max-steps=4
check_quint shallow 0 ticketPolicy verify --backend=apalache --max-steps=3
check_quint failure 1 ticketPolicy verify --backend=apalache --max-steps=4
check_quint corrected 0 chatPolicy verify --backend=apalache --max-steps=4
check_quint direct 1 noDirectSuccess verify --backend=apalache --max-steps=4
