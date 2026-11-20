#!/usr/bin/env bash
set -euo pipefail
systemctl is-active nginx icecast2 radio-gateway@8100 radio-certificate-renew.timer
ps -p "$(pgrep -x icecast2)" -o etime=
radio-certbot renew --cert-name radio-ip --dry-run --run-deploy-hooks
