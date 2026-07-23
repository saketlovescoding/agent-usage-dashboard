#!/usr/bin/env bash
set -euo pipefail
UUID="agent-usage@saketlovescoding.github.com"
gnome-extensions disable "$UUID" 2>/dev/null || true
rm -rf "$HOME/.local/share/gnome-shell/extensions/$UUID"
systemctl --user disable --now agent-usage-dashboard.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/agent-usage-dashboard.service"
systemctl --user daemon-reload
echo "Agent Usage GNOME integration removed."
