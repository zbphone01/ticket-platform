#!/bin/bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

VERSION="$(node -p 'require("./package.json").version')"
VERSION_LABEL="v${VERSION}-local"
ARCHIVE_PATH="releases/ticket-platform-${VERSION_LABEL}.tar.gz"
DEPLOY_SCRIPT_PATH="releases/deploy-update-optimized-${VERSION_LABEL}.sh"
SNAPSHOT_PATH="docs/VERSION_SNAPSHOT_${VERSION_LABEL}.md"
DEPLOY_DOC_PATH="docs/DEPLOY_${VERSION_LABEL}.md"

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "无效的 package.json 版本号：$VERSION" >&2
  exit 1
fi

for required_source in \
  package.json \
  package-lock.json \
  deploy-update-optimized.sh \
  "$SNAPSHOT_PATH" \
  "$DEPLOY_DOC_PATH" \
  scripts/runtime-lock-fingerprint.mjs \
  scripts/validate-release-archive.mjs; do
  if [ ! -s "$required_source" ]; then
    echo "缺少发版必需文件：$required_source" >&2
    exit 1
  fi
done

LOCK_VERSION="$(node -p 'require("./package-lock.json").version')"
ROOT_LOCK_VERSION="$(node -p 'require("./package-lock.json").packages[""].version')"
if [ "$LOCK_VERSION" != "$VERSION" ] || [ "$ROOT_LOCK_VERSION" != "$VERSION" ]; then
  echo "package.json 与 package-lock.json 版本号不一致" >&2
  exit 1
fi

npm run check
npm test
npm run build
node --check dist/ticketBoot.js
git diff --check
git diff --cached --check
bash -n deploy-update-optimized.sh

mkdir -p releases
cp deploy-update-optimized.sh "$DEPLOY_SCRIPT_PATH"
chmod 755 "$DEPLOY_SCRIPT_PATH"

shopt -s nullglob
MIGRATION_FILES=(migrate-v*.sql)
shopt -u nullglob
VERSION_MIGRATION_RUNNER="scripts/migrate-v${VERSION}.mjs"
EXTRA_REQUIRED_ENTRIES=("${MIGRATION_FILES[@]}")
if [ -e "$VERSION_MIGRATION_RUNNER" ]; then
  EXTRA_REQUIRED_ENTRIES+=("$VERSION_MIGRATION_RUNNER")
fi

PACKAGE_ENTRIES=(
  .gitignore
  README.md
  api
  db
  deploy-update-optimized.sh
  dist
  docs
  ecosystem.config.cjs
  index.html
  package.json
  package-lock.json
  postcss.config.js
  scripts
  src
  tailwind.config.cjs
  tsconfig.json
  vite.config.ts
  "${MIGRATION_FILES[@]}"
)

COPYFILE_DISABLE=1 tar -czf "$ARCHIVE_PATH" \
  --exclude='.DS_Store' \
  --exclude='*/.DS_Store' \
  --exclude='._*' \
  --exclude='*/._*' \
  "${PACKAGE_ENTRIES[@]}"

node scripts/validate-release-archive.mjs \
  "$ARCHIVE_PATH" \
  "$VERSION" \
  "${EXTRA_REQUIRED_ENTRIES[@]}"

if [ ! -s "$DEPLOY_SCRIPT_PATH" ] || [ ! -x "$DEPLOY_SCRIPT_PATH" ]; then
  echo "独立部署脚本为空或不可执行" >&2
  exit 1
fi
bash -n "$DEPLOY_SCRIPT_PATH"
cmp -s deploy-update-optimized.sh "$DEPLOY_SCRIPT_PATH"

for migration_file in "${MIGRATION_FILES[@]}"; do
  cmp -s "$migration_file" <(tar -xOf "$ARCHIVE_PATH" "$migration_file")
done
if [ -e "$VERSION_MIGRATION_RUNNER" ]; then
  cmp -s "$VERSION_MIGRATION_RUNNER" \
    <(tar -xOf "$ARCHIVE_PATH" "$VERSION_MIGRATION_RUNNER")
fi

echo ""
echo "发版产物生成并验证通过："
echo "  发布包：$ARCHIVE_PATH"
echo "  部署脚本：$DEPLOY_SCRIPT_PATH"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$ARCHIVE_PATH" "$DEPLOY_SCRIPT_PATH"
else
  shasum -a 256 "$ARCHIVE_PATH" "$DEPLOY_SCRIPT_PATH"
fi
