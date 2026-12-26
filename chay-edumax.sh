#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Chưa cài Node.js. Hãy tải bản LTS tại https://nodejs.org"; exit 1; }
exec node --disable-warning=ExperimentalWarning server/index.mjs
