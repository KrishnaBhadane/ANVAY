#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== Running Backend Unit & Acceptance Tests (pytest) ==="
(
  cd "$ROOT_DIR/backend"
  .venv/bin/python -m pytest -v "$ROOT_DIR/tests"
)

echo "=== Running Frontend Tests, Lint & Build ==="
(
  cd "$ROOT_DIR/frontend"
  npx vitest run --environment jsdom src/App.test.tsx
  npm run lint
  npm run build
)

echo "=== All ANVAY automated checks passed ==="
