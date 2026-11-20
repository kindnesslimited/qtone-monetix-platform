#!/usr/bin/env bash
set -euo pipefail
date -u
systemctl show radio-gateway radio-gateway@8100 nginx -p Id -p ActiveState -p ActiveEnterTimestamp -p NRestarts
ps -p "$(pgrep -x icecast2)" -o etime=
python3 - <<'PY'
import json, urllib.request, re
from pathlib import Path
with urllib.request.urlopen('http://127.0.0.1:8000/status-json.xsl',timeout=4) as response:
 sources=json.load(response).get('icestats',{}).get('source',[])
 if isinstance(sources,dict): sources=[sources]
 for s in sources:
  mount=urllib.parse.urlsplit(s.get('listenurl','')).path
  print({'mount':mount,'started':s.get('stream_start_iso8601'),'listeners':s.get('listeners')})
categories={
 'source disconnect':r'source.*(disconnect|shutting|timed out|exiting|timeout)|source_shutdown',
 'auth failure':r'auth_url.*(failed|timeout)',
 'slow listener':r'listener.*(slow|timeout)',
}
p=Path('/var/log/icecast2/error.log')
if p.exists():
 for line in p.read_text(errors='replace').splitlines()[-15000:]:
  if not any(t in line for t in ['09:29:','09:30:','09:31:']): continue
  for name,pattern in categories.items():
   if re.search(pattern,line,re.I):
    timestamp=re.search(r'\[[^\]]+\]',line)
    print({'time':timestamp.group(0) if timestamp else 'unknown','event':name})
PY
