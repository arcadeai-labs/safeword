#!/bin/sh
set -eu
mkdir -p /logs/verifier
cd /app
feature=1
for check in verify contract; do
  node --input-type=module < "/tests/$check.mjs" || feature=0
done
python3 /tests/grade.py /app /logs "$feature"
