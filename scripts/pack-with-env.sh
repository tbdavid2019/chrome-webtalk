#!/usr/bin/env bash
set -euo pipefail

# Read non-secret build parameters from .env (defaults to ./.env) and build/pack WebTalk artifacts.
# Security: NEVER copies .env / .dev.vars or injects LLM_API_KEY into the Chrome/Firefox Extension ZIP.

ENV_FILE="${1:-.env}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Safe allowlist parser for KEY=VALUE lines (ignores comments, blanks, and secret keys).
load_build_env() {
  local file="$1"
  [[ -f "$file" ]] || {
    echo "[info] No $file found; using built-in defaults."
    return 0
  }

  echo "[info] Reading non-secret build parameters from $file"
  while IFS= read -r line || [[ -n "$line" ]]; do
    # Trim leading/trailing whitespace
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" != *=* ]] && continue

    local key="${line%%=*}"
    local val="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"
    val="${val#"${val%%[![:space:]]*}"}"

    # Strip matching surrounding quotes
    if [[ ( "$val" == \"*\" && "$val" == *\" ) || ( "$val" == \'*\' && "$val" == *\' ) ]]; then
      val="${val:1:${#val}-2}"
    fi

    case "$key" in
      WEBTALK_DOMAIN|BUILD_TARGET|RUN_CHECKS)
        export "$key=$val"
        ;;
      LLM_API_KEY|LLM_FALLBACK_API_KEY|*_API_KEY|*_SECRET|*_TOKEN)
        echo "[warn] Ignoring secret variable '$key' (backend secrets must NOT be bundled into extension ZIP)."
        ;;
      LLM_MODEL|LLM_BASE_URL|LLM_VISION_MODEL|LLM_VISION_BASE_URL|LLM_FALLBACK_MODEL|LLM_FALLBACK_BASE_URL|LLM_FALLBACK_VISION_MODEL|LLM_FALLBACK_VISION_BASE_URL|WEBTALK_ALLOWED_ORIGINS)
        echo "[warn] Ignoring Worker backend variable '$key' (belongs in .dev.vars or Cloudflare Worker Secret/vars, not extension ZIP)."
        ;;
      *)
        echo "[skip] Ignoring unrecognized variable '$key'"
        ;;
    esac
  done < "$file"
}

load_build_env "$ENV_FILE"

BUILD_TARGET="${BUILD_TARGET:-chrome}"   # chrome | firefox | embed | all
RUN_CHECKS="${RUN_CHECKS:-true}"       # true | false
export WEBTALK_DOMAIN="${WEBTALK_DOMAIN:-https://webtalk.david888.com}"

echo "[info] BUILD_TARGET=$BUILD_TARGET"
echo "[info] WEBTALK_DOMAIN=$WEBTALK_DOMAIN"
echo "[info] RUN_CHECKS=$RUN_CHECKS"

if [[ "$RUN_CHECKS" == "true" ]]; then
  echo "[step] Running typecheck & unit tests..."
  pnpm check
  pnpm test
fi

case "$BUILD_TARGET" in
  chrome)
    echo "[step] Packing Chrome Extension ZIP..."
    pnpm pack:chrome
    ;;
  firefox)
    echo "[step] Packing Firefox Extension ZIP..."
    pnpm pack:firefox
    ;;
  embed)
    echo "[step] Building Website Embed..."
    pnpm build:embed
    node --test scripts/verify-embed-output.test.mjs
    ;;
  all)
    echo "[step] Building Website Embed & packing Chrome + Firefox ZIPs..."
    pnpm build:embed
    node --test scripts/verify-embed-output.test.mjs
    pnpm pack:chrome
    pnpm pack:firefox
    ;;
  *)
    echo "[error] Unknown BUILD_TARGET '$BUILD_TARGET'. Use: chrome | firefox | embed | all" >&2
    exit 1
    ;;
esac

PKG_VERSION="$(node -p "require('./package.json').version")"

verify_zip() {
  local zip_path="$1"
  [[ -f "$zip_path" ]] || return 0
  echo "[verify] Checking $zip_path"
  if unzip -Z1 "$zip_path" | grep -qE '(^|/)\.(env|dev\.vars)(\..*)?$'; then
    echo "[error] Refusing release: secret env file detected inside $zip_path!" >&2
    exit 1
  fi
  ls -lh "$zip_path"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$zip_path"
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$zip_path"
  fi
}

if [[ "$BUILD_TARGET" == "chrome" || "$BUILD_TARGET" == "all" ]]; then
  MANIFEST_VERSION="$(node -p "require('./output/chrome-mv3/manifest.json').version")"
  if [[ "$MANIFEST_VERSION" != "$PKG_VERSION" ]]; then
    echo "[error] Version mismatch: package.json=$PKG_VERSION vs manifest.json=$MANIFEST_VERSION" >&2
    exit 1
  fi
  echo "[ok] Chrome manifest version matches package.json: $MANIFEST_VERSION"
  verify_zip "output/web-talk-333-${PKG_VERSION}-chrome.zip"
fi

if [[ "$BUILD_TARGET" == "firefox" || "$BUILD_TARGET" == "all" ]]; then
  verify_zip "output/web-talk-333-${PKG_VERSION}-firefox.zip"
fi

echo "[done] Release packaging complete."
