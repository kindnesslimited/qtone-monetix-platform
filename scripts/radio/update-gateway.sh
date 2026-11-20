#!/usr/bin/env bash
# Use only before cutover or in an agreed maintenance window: restart drops listeners.
set -euo pipefail
if systemctl is-active --quiet radio-gateway@8100; then
  echo "The active gateway uses port 8100. Use a new slot for a graceful rollout."
  exit 1
fi
printf '%s' '{{GATEWAY_BASE64}}' | base64 -d > /opt/radio-gateway/gateway.py
python3 -m py_compile /opt/radio-gateway/gateway.py
systemctl restart radio-gateway
systemctl is-active radio-gateway
