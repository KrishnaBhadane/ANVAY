#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_DIR="$ROOT_DIR/.pids"
mkdir -p "$PID_DIR"

echo "Starting ANVAY FastAPI backend on 127.0.0.1:8000..."
(
  cd "$ROOT_DIR/backend"
  nohup .venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 > "$PID_DIR/backend.log" 2>&1 &
  echo $! > "$PID_DIR/backend.pid"
)

echo "Starting ANVAY Vite frontend on 127.0.0.1:5173..."
(
  cd "$ROOT_DIR/frontend"
  nohup npm run dev > "$PID_DIR/frontend.log" 2>&1 &
  echo $! > "$PID_DIR/frontend.pid"
)

echo "Waiting for /api/v1/health..."
for _ in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8000/api/v1/health >/dev/null 2>&1; then
    echo "ANVAY backend ready at http://127.0.0.1:8000"
    echo "ANVAY frontend running at http://localhost:5173"
    exit 0
  fi
  sleep 1
done

echo "Backend healthcheck did not respond in time; inspect $PID_DIR/backend.log"
exit 1
