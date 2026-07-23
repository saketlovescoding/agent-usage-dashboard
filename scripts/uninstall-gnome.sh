#!/usr/bin/env bash
set -euo pipefail
UUID="agent-usage@saketlovescoding.github.com"
gnome-extensions disable "$UUID" 2>/dev/null || true
python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]; schema = 'org.gnome.shell'; key = 'enabled-extensions'
value = subprocess.check_output(['gsettings', 'get', schema, key], text=True).strip().replace('@as ', '')
enabled = ast.literal_eval(value)
if uuid in enabled:
    enabled.remove(uuid); subprocess.check_call(['gsettings', 'set', schema, key, str(enabled)])
PY
rm -rf "$HOME/.local/share/gnome-shell/extensions/$UUID"
systemctl --user disable --now agent-usage-dashboard.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/agent-usage-dashboard.service"
systemctl --user daemon-reload
echo "Agent Usage GNOME integration removed."
