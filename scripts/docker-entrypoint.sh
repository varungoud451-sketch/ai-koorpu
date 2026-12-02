#!/bin/sh
# Prepares the persistent volume, then runs the server as the unprivileged "koorpu" user.
set -e
DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR/jobs" "$DATA_DIR/.claude-home"
chown -R koorpu:koorpu "$DATA_DIR"
exec runuser -u koorpu -- env HOME=/home/koorpu node /app/server/index.js
