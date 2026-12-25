#!/usr/bin/env bash
set -euo pipefail
# Install only on an ephemeral GitHub-hosted Linux runner, never a developer host.
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && "$(uname -m)" == x86_64 ]]
staging_dir=$(mktemp -d)
trap 'rm -rf "$staging_dir"' EXIT
curl --fail --location --retry 3 --max-time 180 \
  https://storage.googleapis.com/gvisor/releases/release/20261225.0/x86_64/gvisor.tar.zstd \
  --output "$staging_dir/gvisor.tar.zstd"
(cd "$staging_dir" && echo 'd210c3ad2b3f05310d884e153e9a6fedd96b4a243e7756d8f5ae40137f380633a7b0c5189e62ec09fe0f9ac7f4453abd043e727abb185903e2837459851f3c59  gvisor.tar.zstd' | sha512sum --check)
sudo tar --zstd -xf "$staging_dir/gvisor.tar.zstd" -C /usr/local/bin
sudo /usr/local/bin/runsc install
sudo systemctl reload docker
runsc --version
# Fail closed if runtime registration or real execution is unavailable.
docker run --rm --runtime=runsc --network=none \
  python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 \
  python3 -c 'print("gVisor worker ready")'
