#!/bin/bash
# usage: baseline.sh <base-commit> <head-commit> <test files...>
# Checks out base in a worktree, copies the named test files from head, runs them, prints the summary.
set -u
BASE=$1; HEAD=$2; shift 2
WT=${REPAIR_WT:-/tmp/repair-wt}-$BASE
ROOT=$(git rev-parse --show-toplevel); cd "$ROOT"
[ -d "$WT" ] || git worktree add -q --detach "$WT" "$BASE"
for d in node_modules apps/api/node_modules apps/web/node_modules packages/db/node_modules; do [ -e "$WT/$d" ] || ln -s "$ROOT/$d" "$WT/$d"; done
for f in "$@"; do git show "$HEAD:$f" > "$WT/$f"; done
cd "$WT/apps/api"
rel=(); for f in "$@"; do rel+=("${f#apps/api/}"); done
npx vitest run "${rel[@]}" 2>&1 | grep -E "✓|×|Tests |Test Files|Error:" | grep -v "^\s*$" | head -60
