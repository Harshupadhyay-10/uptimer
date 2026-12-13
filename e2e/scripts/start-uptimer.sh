#!/usr/bin/env bash
# Builds uptimer and runs it from a scratch directory, so every test run
# starts with an empty uptimer.db and never touches the repo's own database.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
workdir="$here/.run"

rm -rf "$workdir"
mkdir -p "$workdir"
(cd "$here/.." && go build -o "$workdir/uptimer" .)

cd "$workdir"
exec ./uptimer
