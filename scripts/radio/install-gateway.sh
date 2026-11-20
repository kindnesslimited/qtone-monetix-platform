#!/usr/bin/env bash
set -euo pipefail
install -d -m 755 /opt/radio-gateway
printf '%s' '{{GATEWAY_BASE64}}' | base64 -d > /opt/radio-gateway/gateway.py
python3 -m py_compile /opt/radio-gateway/gateway.py
cat > /etc/systemd/system/radio-gateway.service <<'EOF'
[Unit]
Description=Authorized direct radio delivery
After=network-online.target icecast2.service
[Service]
User=nobody
Group=nogroup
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
# Preserve the existing XML (including studio credentials) without printing it.
if [ ! -e /etc/icecast2/icecast.xml.before-direct ]; then
  cp -p /etc/icecast2/icecast.xml /etc/icecast2/icecast.xml.before-direct
  chmod 600 /etc/icecast2/icecast.xml.before-direct
fi
python3 - <<'PY'
import xml.etree.ElementTree as E
p='/etc/icecast2/icecast.xml'
t=E.parse(p); r=t.getroot()
m=next((m for m in r.findall('mount') if m.findtext('mount-name')=='/live.mp3'),None)
if m is None:
 m=E.SubElement(r,'mount',type='normal')
 E.SubElement(m,'mount-name').text='/live.mp3'
if m.find('authentication') is None:
 a=E.SubElement(m,'authentication',type='url')
 for name,value in [('listener_add','https://monetix.it/api/radio/icecast/auth'),
                    ('auth_header','icecast-auth-user: 1'),
                    ('timelimit_header','icecast-auth-timelimit:'),
                    ('allow_duplicate_users','1')]:
  E.SubElement(a,'option',name=name,value=value)
 t.write(p,encoding='utf-8',xml_declaration=True)
PY
# This host uses a SysV wrapper whose systemd MainPID is zero.
pkill -HUP -x icecast2
systemctl daemon-reload
systemctl enable --now radio-gateway
cat > /etc/nginx/sites-available/radio-https <<'EOF'
server {
 listen 80;
 server_name 185.198.244.241;
 server_tokens off;
 access_log off;
 location ^~ /.well-known/acme-challenge/ { root /var/www/radio-acme; }
 location / { return 404; }
}
server {
 listen 443 ssl;
 server_name 185.198.244.241;
 include snippets/radio-tls.conf;
 server_tokens off;
 access_log off;
 error_log /dev/null;
 add_header Cache-Control "no-store" always;
 add_header Referrer-Policy "no-referrer" always;
 location ~ ^/(health|stream/(bb-kigali-fm|efm-tanzania))$ {
  proxy_pass http://127.0.0.1:8099;
  proxy_buffering off;
  proxy_request_buffering off;
  proxy_read_timeout 30s;
  proxy_send_timeout 30s;
 }
 location / { return 404; }
}
EOF
nginx -t
systemctl reload nginx
systemctl is-active icecast2 radio-gateway nginx
