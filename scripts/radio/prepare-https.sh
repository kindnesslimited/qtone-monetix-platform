#!/usr/bin/env bash
# Add a separate TLS endpoint. Do not restart or modify Icecast.
set -euo pipefail
if systemctl is-active --quiet radio-gateway || systemctl is-active --quiet radio-gateway@8100; then
  echo "Gateway already installed; use the renewal service, not bootstrap."
  exit 0
fi
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends nginx python3-pip
install -d -m 755 /opt/radio-certbot /var/www/radio-acme/.well-known/acme-challenge
python3 -m pip install --quiet --target /opt/radio-certbot 'certbot==5.4.0'
cat > /usr/local/bin/radio-certbot <<'EOF'
#!/bin/sh
PYTHONPATH=/opt/radio-certbot exec python3 -c 'from certbot.main import main; main()' "$@"
EOF
chmod 755 /usr/local/bin/radio-certbot
cat > /etc/nginx/sites-available/radio-https <<'EOF'
server {
  listen 80;
  server_name 185.198.244.241;
  server_tokens off;
  access_log off;
  location ^~ /.well-known/acme-challenge/ { root /var/www/radio-acme; }
  location / { return 404; }
}
EOF
ln -sfn /etc/nginx/sites-available/radio-https /etc/nginx/sites-enabled/radio-https
nginx -t
systemctl reload nginx
radio-certbot certonly --non-interactive --agree-tos --register-unsafely-without-email \
  --preferred-profile shortlived --webroot -w /var/www/radio-acme \
  --ip-address 185.198.244.241 --cert-name radio-ip
cat > /etc/nginx/snippets/radio-tls.conf <<'EOF'
ssl_certificate /etc/letsencrypt/live/radio-ip/fullchain.pem;
ssl_certificate_key /etc/letsencrypt/live/radio-ip/privkey.pem;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_session_cache shared:RADIO:1m;
EOF
cat >> /etc/nginx/sites-available/radio-https <<'EOF'
server {
  listen 443 ssl;
  server_name 185.198.244.241;
  include snippets/radio-tls.conf;
  server_tokens off;
  access_log off;
  add_header Cache-Control "no-store" always;
  location = /health { return 200 "TLS endpoint ready\n"; }
  location / { return 404; }
}
EOF
nginx -t
systemctl reload nginx
cat > /etc/systemd/system/radio-certificate-renew.service <<'EOF'
[Unit]
Description=Renew radio TLS certificate
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/radio-certbot renew --cert-name radio-ip --quiet --deploy-hook "/usr/sbin/nginx -t && /bin/systemctl reload nginx"
EOF
cat > /etc/systemd/system/radio-certificate-renew.timer <<'EOF'
[Unit]
Description=Check short-lived radio certificate twice daily
[Timer]
OnCalendar=*-*-* 00,12:00:00
RandomizedDelaySec=1800
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now radio-certificate-renew.timer
systemctl is-active icecast2 nginx radio-certificate-renew.timer
openssl x509 -in /etc/letsencrypt/live/radio-ip/fullchain.pem -noout -dates
