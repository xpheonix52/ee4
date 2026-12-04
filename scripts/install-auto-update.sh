#!/usr/bin/env bash
# One-time setup on the server: check GitHub for new code every 5 minutes.
set -euo pipefail
dir="$(cd "$(dirname "$0")/.." && pwd)"
chmod +x "$dir/scripts/"*.sh

# Minimal server images sometimes ship without cron.
if ! command -v crontab >/dev/null; then
  echo "Installing cron…"
  apt-get update -qq && apt-get install -y -qq cron >/dev/null
fi
systemctl enable --now cron >/dev/null 2>&1 || service cron start >/dev/null 2>&1 || true

line="*/5 * * * * $dir/scripts/auto-update.sh >> /var/log/switchboard-update.log 2>&1"
# "crontab -l" fails when there is no crontab yet, and grep fails when nothing is left: neither is an error here.
{ crontab -l 2>/dev/null | grep -v 'scripts/auto-update.sh' || true; echo "$line"; } | crontab -

crontab -l | grep -q 'scripts/auto-update.sh' || { echo "Could not install the auto-update schedule." >&2; exit 1; }
echo "Auto-update installed. New code on GitHub goes live within about 5 minutes."
echo "Watch it with: tail -f /var/log/switchboard-update.log"
