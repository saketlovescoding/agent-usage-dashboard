#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="agent-usage@saketlovescoding.github.com"
EXTENSION_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"
SERVICE_DIR="${HOME}/.config/systemd/user"
NODE="$(command -v node)"

if [[ "${XDG_CURRENT_DESKTOP:-}" != *GNOME* ]]; then
  echo "Warning: this integration requires GNOME Shell."
fi

mkdir -p "$EXTENSION_DIR" "$SERVICE_DIR"
cp "$ROOT/integrations/gnome/$UUID/extension.js" "$EXTENSION_DIR/"
cp "$ROOT/integrations/gnome/$UUID/metadata.json" "$EXTENSION_DIR/"
cp "$ROOT/integrations/gnome/$UUID/stylesheet.css" "$EXTENSION_DIR/"

cat > "$SERVICE_DIR/agent-usage-dashboard.service" <<EOF
[Unit]
Description=Local Claude and Codex usage dashboard
After=default.target

[Service]
Type=simple
ExecStart=$NODE $ROOT/src/cli.js serve --host 127.0.0.1 --port 4141
WorkingDirectory=$ROOT
Restart=on-failure
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=default.target
EOF

# Replace an ad-hoc server with a login-persistent user service.
if [[ -f /tmp/agent-usage-dashboard.pid ]]; then
  kill "$(cat /tmp/agent-usage-dashboard.pid)" 2>/dev/null || true
fi
fuser -k 4141/tcp 2>/dev/null || true
systemctl --user daemon-reload
systemctl --user enable --now agent-usage-dashboard.service

# Enable immediately when discoverable, and pre-enable it in GNOME settings for
# Wayland sessions that only discover newly installed extensions at next login.
gnome-extensions enable "$UUID" 2>/dev/null || true
python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
schema = 'org.gnome.shell'
def get(key):
    value = subprocess.check_output(['gsettings', 'get', schema, key], text=True).strip().replace('@as ', '')
    return ast.literal_eval(value)
def put(key, values):
    subprocess.check_call(['gsettings', 'set', schema, key, str(values)])
enabled = get('enabled-extensions')
if uuid not in enabled:
    enabled.append(uuid); put('enabled-extensions', enabled)
disabled = get('disabled-extensions')
if uuid in disabled:
    disabled.remove(uuid); put('disabled-extensions', disabled)
PY

echo "Installed Agent Usage panel extension."
echo "Service: systemctl --user status agent-usage-dashboard"
if ! gnome-extensions list | grep -qx "$UUID"; then
  echo "GNOME will discover the extension after you log out and back in once."
elif ! gnome-extensions info "$UUID" 2>/dev/null | grep -q 'State: ENABLED'; then
  echo "Enable 'Agent Usage' in the Extensions app, or log out and back in once."
else
  echo "Click the usage indicator in the top panel to expand it."
fi
