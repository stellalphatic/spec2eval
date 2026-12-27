#!/usr/bin/env bash
set -euo pipefail
# Fail closed: Linux or WSL 1 is not WSL 2 verification evidence.
if [[ "$(uname -s)" != Linux || ! "$(uname -r)" =~ [Mm]icrosoft.*WSL2 ]]; then
  echo 'Actual WSL 2 with a Microsoft WSL2 kernel is required; no checks were run.' >&2
  exit 1
fi
printf 'WSL 2 kernel: %s\n' "$(uname -r)"
node --version
npm --version
npm ci
npm run check
npm run format:check
npm run test:package
