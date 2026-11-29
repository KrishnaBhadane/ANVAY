#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_DIR="$ROOT_DIR/.pids"

for svc in backend frontend; do
  if [[ -f "$PID_DIR/$svc.pid" ]]; then
    pid="$(cat "$PID_DIR/$svc.pid")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" || true
      echo "Stopped $svc (PID $pid)"
    fi
    rm -f "$PID_DIR/$svc.pid"
  fi
done
