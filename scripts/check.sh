#!/bin/sh
# Builds, then runs the unit tests and the browser tests side by side.
# `sh scripts/check.sh reader` runs one browser part. Logs and screenshots go to $OUT.
cd "$(dirname "$0")/.." || exit 1
OUT=${OUT:-test/out}
PARTS=${*:-feed reader map}
failed=0

mkdir -p "$OUT"
rm -f "$OUT"/*.failed
npm run -s build || exit 1

(npm test > "$OUT/unit.log" 2>&1 || touch "$OUT/unit.failed") &
for part in $PARTS; do
  (
    SHOTS="$OUT/shots" node test/browser.mjs "$part" > "$OUT/$part.log" 2>&1 || touch "$OUT/$part.failed"
    rm -f "web-ext-artifacts/$part.zip"
  ) &
done
wait

echo "== unit"
grep -E "^not ok|^# (pass|fail)|error:" "$OUT/unit.log"
for part in $PARTS; do
  echo "== $part"
  grep -v INFO "$OUT/$part.log" | head -30
done
for part in unit $PARTS; do
  [ -e "$OUT/$part.failed" ] && echo "FAILED: $part (see $OUT/$part.log)" && failed=1
done
exit $failed
