#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

commit=3d6ff6697785b52ae34db8078e0ad5188a710b1f
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "https://github.com/flatpak/flatpak-builder-tools/archive/$commit.tar.gz" | tar -xz -C "$tmp" --strip-components=1
python3 -m pip install --quiet --disable-pip-version-check --root-user-action=ignore --target "$tmp/deps" "$tmp/node"
PYTHONPATH="$tmp/deps${PYTHONPATH:+:$PYTHONPATH}" \
  python3 -m flatpak_node_generator npm --no-playwright-browsers package-lock.json -o flatpak/node-sources.json
