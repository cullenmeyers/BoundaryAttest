#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [[ ! -d _guac ]]; then
  echo "missing $ROOT/_guac" >&2
  echo "check out guacsec/guac commit a898815dd9bdf715e313b9b6cf82a46af60fe787 there before running" >&2
  exit 2
fi

ACTUAL_GUAC_COMMIT="$(git -C _guac rev-parse HEAD)"
EXPECTED_GUAC_COMMIT="a898815dd9bdf715e313b9b6cf82a46af60fe787"
if [[ "$ACTUAL_GUAC_COMMIT" != "$EXPECTED_GUAC_COMMIT" ]]; then
  echo "GUAC pin mismatch: expected $EXPECTED_GUAC_COMMIT, got $ACTUAL_GUAC_COMMIT" >&2
  exit 3
fi

UOR_LINE="$(cargo run --quiet --manifest-path uor-runner/Cargo.toml -- inputs/record.json)"
UOR_ADDRESS="${UOR_LINE#*$'\t'}"

if [[ "$UOR_ADDRESS" != sha256:* ]]; then
  echo "unexpected UOR runner output: $UOR_LINE" >&2
  exit 4
fi

go run -mod=mod . "$UOR_ADDRESS"
