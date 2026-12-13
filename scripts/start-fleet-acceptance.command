#!/bin/bash
set -euo pipefail

FLEET_VOLUME="$(cd "$(dirname "$0")" && pwd)"
FLEET_RUNTIME="$FLEET_VOLUME/PiPiBot.app/Contents/Resources/runtime"
export PATH="$FLEET_RUNTIME/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
exec "$FLEET_RUNTIME/bin/node" --disable-warning=ExperimentalWarning --experimental-strip-types \
  "$FLEET_RUNTIME/scripts/fleet-acceptance.ts" "$@"
