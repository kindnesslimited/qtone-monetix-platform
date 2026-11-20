#!/usr/bin/env bash
# New connections switch to port 8100; existing port-8099 streams are left running.
set -euo pipefail
if systemctl is-active --quiet radio-gateway@8100; then
  echo "Port 8100 already active; refuse to interrupt listeners."
  exit 1
fi
printf '%s' '{{GATEWAY_BASE64}}' | base64 -d > /opt/radio-gateway/gateway.py
python3 -m py_compile /opt/radio-gateway/gateway.py
cat > /etc/systemd/system/radio-gateway@.service <<'EOF'
[Unit]
Description=Authorized radio gateway on port %i
After=network-online.target icecast2.service
[Service]
User=nobody
Group=nogroup
Environment=RADIO_GATEWAY_PORT=%i
ExecStart=/usr/bin/python3 /opt/radio-gateway/gateway.py
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
MemoryMax=192M
TasksMax=256
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now radio-gateway@8100
for i in $(seq 1 10); do
  if curl --fail --silent http://127.0.0.1:8100/health; then break; fi
  sleep 1
done
curl --fail --silent http://127.0.0.1:8100/health
cp -p /etc/nginx/sites-available/radio-https /etc/nginx/sites-available/radio-https.before-8100
python3 - <<'PY'
from pathlib import Path
p=Path('/etc/nginx/sites-available/radio-https')
s=p.read_text()
assert s.count('127.0.0.1:8099') == 1
p.write_text(s.replace('127.0.0.1:8099','127.0.0.1:8100'))
PY
if ! nginx -t; then
  cp -p /etc/nginx/sites-available/radio-https.before-8100 /etc/nginx/sites-available/radio-https
  exit 1
fi
systemctl reload nginx
# Disable old autostart, but do NOT stop existing streams.
systemctl disable radio-gateway
systemctl is-active radio-gateway@8100 icecast2 nginx
