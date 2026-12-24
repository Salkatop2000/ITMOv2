#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p evidence
if [[ -x .venv/bin/python ]]; then export PYTHON=.venv/bin/python; else export PYTHON=python3; fi
"$PYTHON" -m unittest discover -s tests -v 2>&1 | tee evidence/api.txt
if [[ ! -d node_modules/puppeteer ]]; then
  for package in "$HOME"/.npm/_npx/*/node_modules/puppeteer; do
    if [[ -f "$package/package.json" ]] && grep -q '"version": "25.16.0"' "$package/package.json"; then
      export NODE_PATH="$(dirname "$package")"
      break
    fi
  done
fi
node tests/browser.cjs 2>&1 | tee evidence/client.txt
