#!/data/data/com.termux/files/usr/bin/sh
# MyReels — cobalt auto-start script for Termux:Boot.
#
# Install:
#   mkdir -p ~/.termux/boot
#   cp start-cobalt.sh ~/.termux/boot/start-cobalt.sh
#   chmod +x ~/.termux/boot/start-cobalt.sh
#
# The script runs as Termux starts (after boot / app restart). It keeps the
# CPU awake and launches the cobalt API server in the background; logs go to
# ~/cobalt-server.log.

COBALT_DIR="$HOME/cobalt"
LOG="$HOME/cobalt-server.log"

# Prevent Android from freezing the process while the screen is off.
termux-wake-lock

if [ ! -d "$COBALT_DIR" ]; then
  echo "$(date): $COBALT_DIR not found — install cobalt first (see deploy/termux/README.md)" >> "$LOG"
  exit 1
fi

# Already running? Keep exactly one instance.
if pgrep -f "cobalt" >/dev/null 2>&1; then
  echo "$(date): cobalt already running, skipping" >> "$LOG"
  exit 0
fi

cd "$COBALT_DIR" || exit 1
export API_URL="http://127.0.0.1:9000/"
echo "$(date): starting cobalt on 127.0.0.1:9000" >> "$LOG"
nohup pnpm --filter @imput/cobalt-api start >> "$LOG" 2>&1 &
