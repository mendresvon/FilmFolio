#!/usr/bin/env bash
# Runs every condition x profile x seed, two at a time (A and B of the same cell in parallel).
set -euo pipefail
cd "$(dirname "$0")"
OUT=../raw
for seed in 1 2 3; do
  for profile in fast medium slow; do
    node run.mjs A "$profile" "$seed" "$OUT" &
    node run.mjs B "$profile" "$seed" "$OUT" &
    wait
  done
done
echo ALL_DONE
