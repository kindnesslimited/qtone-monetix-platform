#!/usr/bin/env bash
set -euo pipefail

if [[ '{{GATEWAY_TOKEN_BASE64}}' == *'{'* || '{{GATEWAY_SOURCE_BASE64}}' == *'{'* ]]; then
  echo "Airtel gateway deployment values were not provided" >&2
  exit 1
fi

site=/etc/nginx/sites-available/airtel-name-gateway
enabled_site=/etc/nginx/sites-enabled/airtel-name-gateway
unit=/etc/systemd/system/airtel-name-gateway.service
env_file=/etc/airtel-name-gateway.env
code=/opt/airtel-name-gateway/gateway.py

if [[ -e "$site" || -e "$enabled_site" || -e "$unit" || -e "$env_file" ]]; then
  echo "An Airtel gateway installation already exists; refusing to overwrite it" >&2
  exit 1
fi
if [[ ! -f /etc/nginx/snippets/radio-tls.conf ]]; then
  echo "Existing radio TLS certificate configuration was not found" >&2
  exit 1
fi
if ss -ltnH | awk '{print $4}' | grep -Eq '(:|\])8443$'; then
  echo "Port 8443 is already in use" >&2
  exit 1
fi

install -d -o root -g root -m 0755 /opt/airtel-name-gateway
printf '%s' '{{GATEWAY_SOURCE_BASE64}}' | base64 -d > "$code"
chown root:root "$code"
chmod 0644 "$code"
printf 'AIRTEL_EGRESS_GATEWAY_TOKEN_B64=%s\n' '{{GATEWAY_TOKEN_BASE64}}' > "$env_file"
chown root:root "$env_file"
chmod 0600 "$env_file"

cat > "$unit" <<'EOF'
[Unit]
Description=Authenticated Airtel name-enquiry egress gateway
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
DynamicUser=yes
EnvironmentFile=/etc/airtel-name-gateway.env
ExecStart=/usr/bin/python3 /opt/airtel-name-gateway/gateway.py
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=100M
CPUQuota=20%

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 "$unit"

cat > "$site" <<'EOF'
server {
    listen 8443 ssl;
    server_name 185.198.244.241;
    include /etc/nginx/snippets/radio-tls.conf;
    server_tokens off;
    access_log off;
    error_log /dev/null;
    client_max_body_size 2k;

    location = /verify {
        limit_except POST { deny all; }
        proxy_pass http://127.0.0.1:8121/verify;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_connect_timeout 3s;
        proxy_read_timeout 15s;
        proxy_send_timeout 15s;
        proxy_buffering off;
        add_header Cache-Control "no-store" always;
        add_header X-Content-Type-Options "nosniff" always;
    }

    location / {
        return 404;
    }
}
EOF
chmod 0644 "$site"
ln -s "$site" "$enabled_site"

cleanup_failed_install() {
  rm -f "$enabled_site" "$site" "$unit" "$env_file"
  rm -f "$code"
  rmdir /opt/airtel-name-gateway 2>/dev/null || true
  systemctl disable --now airtel-name-gateway >/dev/null 2>&1 || true
  systemctl daemon-reload
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx || true; fi
}

deployment_ok=0
rollback_on_exit() {
  result=$?
  if [[ "$result" -ne 0 && "$deployment_ok" -eq 0 ]]; then
    cleanup_failed_install
  fi
}
trap rollback_on_exit EXIT

systemctl daemon-reload
systemctl enable --now airtel-name-gateway
for _ in $(seq 1 20); do
  if curl --silent --fail --max-time 2 http://127.0.0.1:8121/health >/dev/null; then break; fi
  sleep 0.5
done
if ! curl --silent --fail --max-time 2 http://127.0.0.1:8121/health >/dev/null; then
  echo "Airtel gateway service health check failed" >&2
  cleanup_failed_install
  exit 1
fi

auth_result="$(curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code} %{content_type}' \
  -X POST http://127.0.0.1:8121/verify -H 'Content-Type: application/json' -d '{}')"
if [[ "$auth_result" != "401 application/json"* ]]; then
  echo "Airtel gateway auth smoke failed: $auth_result" >&2
  cleanup_failed_install
  exit 1
fi

if ! nginx -t; then
  cleanup_failed_install
  exit 1
fi
systemctl reload nginx

route_result="$(curl --silent --show-error --insecure --max-time 10 --output /dev/null --write-out '%{http_code} %{content_type}' \
  --noproxy '*' --connect-to 185.198.244.241:8443:127.0.0.1:8443 \
  -X POST https://185.198.244.241:8443/verify -H 'Content-Type: application/json' -d '{}')"
if [[ "$route_result" != "401 application/json"* ]]; then
  echo "Airtel HTTPS route smoke failed: $route_result" >&2
  cleanup_failed_install
  exit 1
fi

deployment_ok=1
trap - EXIT
echo "Airtel name-only gateway installed on HTTPS port 8443"
echo "Airtel route authentication smoke passed"
systemctl is-active nginx icecast2 radio-gateway@8100 airtel-name-gateway
