#!/usr/bin/env bash
#
# Probes a list of guessed CLIP v2 resource-type names against a Hue bridge, one at a time.
# Anything that doesn't answer 404 is logged with its full body.
#
# Usage:
#   BRIDGE_IP=192.168.1.10 APP_KEY=your-hue-application-key ./probe-clip-v2-candidates.sh

set -euo pipefail

: "${BRIDGE_IP:?Set BRIDGE_IP, e.g. BRIDGE_IP=192.168.1.10}"
: "${APP_KEY:?Set APP_KEY to your paired hue-application-key}"

DELAY_SECONDS="${DELAY_SECONDS:-2}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANDIDATE_FILE="$SCRIPT_DIR/.clip-v2-candidate-endpoints.json"
OUT_LOG="$SCRIPT_DIR/.clip-v2-probe-results.log"

if [ ! -f "$CANDIDATE_FILE" ]; then
  echo "Candidate file not found: $CANDIDATE_FILE" >&2
  exit 1
fi

mapfile -t names < <(
  jq -r '(.candidates[].name), (.confirmed_real_but_uninvestigated_2026_09_28[].name)' "$CANDIDATE_FILE"
)

: > "$OUT_LOG"
total=${#names[@]}
interesting=0

for i in "${!names[@]}"; do
  name="${names[$i]}"
  response=$(curl -sk --max-time 5 -w '\n%{http_code}' \
    -H "hue-application-key: $APP_KEY" \
    "https://$BRIDGE_IP/clip/v2/resource/$name" || echo $'\nCURL_FAILED')
  status="${response##*$'\n'}"
  body="${response%$'\n'*}"

  printf '[%3d/%3d] %-40s -> %s\n' "$((i + 1))" "$total" "$name" "$status"

  if [ "$status" != "404" ]; then
    interesting=$((interesting + 1))
    {
      printf '=== %s (%s) ===\n%s\n\n' "$name" "$status" "$body"
    } >> "$OUT_LOG"
    echo "         ^ not a plain 404 -- logged to $(basename "$OUT_LOG")"
  fi

  sleep "$DELAY_SECONDS"
done

echo
echo "Done: $total names checked, $interesting interesting response(s) logged in $OUT_LOG"
