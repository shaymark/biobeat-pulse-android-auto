#!/bin/sh
# Refresh the hub copy bundled in the APK (app/src/main/assets/hub) from a checkout of the car hub.
#   usage: tools/sync-hub.sh /path/to/biobeat-car-hub
# Runs the hub's manifest generator first, then copies exactly the files listed in offline-manifest.json.
set -e
HUB="${1:?path to biobeat-car-hub}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/app/src/main/assets/hub"
(cd "$HUB" && python3 tools/gen-offline-manifest.py)
rm -rf "$OUT"; mkdir -p "$OUT"
python3 - "$HUB" "$OUT" << 'PY'
import json, shutil, os, sys
hub, out = sys.argv[1:3]
m = json.load(open(os.path.join(hub, 'offline-manifest.json')))
for f in m['files']:
    d = os.path.join(out, f['p']); os.makedirs(os.path.dirname(d), exist_ok=True); shutil.copyfile(os.path.join(hub, f['p']), d)
shutil.copyfile(os.path.join(hub, 'offline-manifest.json'), os.path.join(out, 'offline-manifest.json'))
print('bundled', len(m['files']), 'files, version', m['v'])
PY
