#!/usr/bin/env bash
# One command to bring a server fully up to date: latest code, running app, and automatic updates from then on.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
docker compose up -d --build
./scripts/install-auto-update.sh
echo
echo "All set. This server now updates itself within 5 minutes of every new release."
