#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
  echo '请先安装 Node.js 24 或更新版本。' >&2
  exit 1
fi
if [ ! -e .env ] && [ -z "${ADMIN_PASSWORD:-}" ]; then
  node --input-type=module <<'JS'
import {randomBytes} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
writeFileSync('.env', readFileSync('.env.example', 'utf8').replace('ADMIN_PASSWORD=', 'ADMIN_PASSWORD='+randomBytes(32).toString('hex')), {mode:0o600, flag:'wx'})
JS
  echo '已生成本地 .env，请从该文件读取管理密码。'
fi
npm ci --include=dev --no-audit --no-fund
npm run build
exec node --env-file-if-exists=.env dist/server.cjs
