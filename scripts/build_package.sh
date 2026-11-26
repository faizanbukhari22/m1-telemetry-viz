#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/frontend"
npm ci
npm run build

rm -rf "$ROOT_DIR/backend/app/static"
cp -R "$ROOT_DIR/frontend/dist" "$ROOT_DIR/backend/app/static"

cd "$ROOT_DIR/backend"
uv build
echo "Built wheel in $ROOT_DIR/backend/dist"
