#!/bin/bash
# usage: webbase.sh <base> <head> <out> <web test files...>
# Puts apps/web at <base> (all other files and node_modules as at head) in /tmp/basetree, builds it, runs head's tests on port 3001 against the head API.
set -u
BASE=$1; HEAD=$2; OUT=$3; shift 3
ROOT=/home/claude/the-net; T=/tmp/basetree
cd $T/apps/web && find . -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
cd $ROOT && git archive $BASE apps/web | tar -xf - -C $T
for f in "$@" apps/web/test/admin-login.mjs; do mkdir -p $T/$(dirname $f); git show "$HEAD:$f" > "$T/$f"; done
cd $T/apps/web
(set -a; . /home/claude/run/web.env; set +a; unset NODE_ENV; npx next build > /tmp/wb-$BASE.log 2>&1) || { echo "build failed" > $OUT; grep -i error /tmp/wb-$BASE.log | head -5 >> $OUT; exit 1; }
(set -a; . /home/claude/run/web.env; set +a; unset NODE_ENV; nohup npx next start -p 3001 > /tmp/ws-$BASE.log 2>&1 &)
sleep 8
rel=(); for f in "$@"; do rel+=("${f#apps/web/}"); done
echo "apps/web at $BASE, tests from $HEAD, API at head" > $OUT
WEB_URL=http://localhost:3001 ADMIN_CRED=/home/claude/run/preview/cred.json node --test --test-timeout=120000 "${rel[@]}" 2>&1 | grep -E "^not ok|^ok|^# (pass|fail)|error: '|did not match|expected:|actual:" | cut -c1-300 | head -40 >> $OUT
fuser -k 3001/tcp >/dev/null 2>&1; sleep 1
