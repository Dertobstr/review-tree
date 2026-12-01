#!/bin/bash
# Repaints the backgrounds: make-backgrounds.sh [scene:seed ...]
# Needs a headless Chromium (CHROME=/path/to/chrome or chrome-headless-shell from the Playwright cache).
set -euo pipefail
DIR="$(cd "$(dirname "$0")/../assets/backgrounds" && pwd)"
CHROME="${CHROME:-$(ls -d ~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell 2>/dev/null | tail -1)}"
[ -x "$CHROME" ] || { echo "Kein Headless-Chromium gefunden. CHROME=/pfad setzen." >&2; exit 1; }
SCENES=("$@")
[ ${#SCENES[@]} -gt 0 ] || SCENES=(morgen:3 sommer:7 abend:5 nacht:2 nebel:4)
for scene in "${SCENES[@]}"; do
    name="${scene%%:*}"
    "$CHROME" --no-sandbox --disable-gpu --virtual-time-budget=60000 --dump-dom "file://$DIR/generator.html#$scene" 2>/dev/null \
        | python3 -c "
import sys, re, base64
m = re.search(r'data:image/jpeg;base64,([A-Za-z0-9+/=]+)', sys.stdin.read())
if not m: sys.exit('Kein Bild für $scene erzeugt.')
open('$DIR/$name.jpg', 'wb').write(base64.b64decode(m.group(1)))
"
    echo "$name.jpg $(du -h "$DIR/$name.jpg" | cut -f1)"
done
