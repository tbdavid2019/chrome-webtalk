# Cloudflare Worker 部署指南

Cloudflare Worker 提供正式網域 **`https://webtalk.david888.com`** 的 Embed 靜態檔、站長指南與 `/api/webtalk/ai` LLM 代理服務。

## 自動部署（GitHub Actions CI/CD）

專案已配置 `.github/workflows/deploy-worker.yml`。每次推送至 `main` 分支時，會依序執行：
1. `pnpm install --frozen-lockfile --ignore-scripts`
2. `pnpm wxt prepare`
3. `pnpm check`（TypeScript 型別檢查）
4. `pnpm test`（單元測試）
5. `pnpm run deploy:worker:preview`（建置 Embed 並部署 Worker）

### 必要的 Secrets 與環境變數
- GitHub Actions Secrets：
  - `CLOUDFLARE_API_TOKEN`：Cloudflare API Token（具備 Workers 編輯權限）。
  - `CLOUDFLARE_ACCOUNT_ID`：Cloudflare Account ID。
- Cloudflare Worker Secrets / Vars（本機開發請複製 `.dev.vars.example` 為 `.dev.vars`；打包擴充套件 `.env.example` **不含**這些後端變數）：
  - `LLM_API_KEY`（透過 `wrangler secret put LLM_API_KEY` 設定；若主/備援金鑰皆未設定，`/api/webtalk/ai` 會回傳 `503 AI_NOT_CONFIGURED`）。
  - 選用主要參數：`LLM_MODEL`、`LLM_BASE_URL`、`LLM_VISION_MODEL`、`LLM_VISION_BASE_URL`。
  - 選用備援 Failover 參數：`LLM_FALLBACK_API_KEY`（建議用 `wrangler secret put LLM_FALLBACK_API_KEY`）、`LLM_FALLBACK_MODEL`、`LLM_FALLBACK_BASE_URL`、`LLM_FALLBACK_VISION_MODEL`、`LLM_FALLBACK_VISION_BASE_URL`、`LLM_PREFER_FALLBACK`（設為 `"true"` 時優先走 `LLM_FALLBACK_*`，失敗才退回 `LLM_API_KEY`）。當優先目標回傳 `402` / `429` / `5xx`、逾時或網路錯誤時會自動切換（單次逾時收斂為 20 秒以符合前端 45 秒上限；自訂 `LLM_FALLBACK_BASE_URL` 時必須同時設定 `LLM_FALLBACK_MODEL`）。
  - 選用 CORS 白名單：`WEBTALK_ALLOWED_ORIGINS`（逗號分隔，支援 `https://*.david888.com` 等子網域萬用字元）。未設定時預設允許同源、`https://webtalk.david888.com` 與瀏覽器擴充套件來源；**手動設定時務必包含正式 Chrome Web Store ID**：`chrome-extension://hhhdloelamldfadfobnhdhpfmbbdppdb`。目前的 `wrangler.jsonc` `vars` 已明確白名單開放 `https://david888.com`、`https://*.david888.com`、WebTalk 及小濃縮擴充套件。
  - 選用頻率限制：`RATE_LIMIT_PER_MINUTE`（預設 `10`）與 `RATE_LIMIT_PER_DAY`（預設 `50`），採記憶體 + Cloudflare Edge Cache 混合計數（零額外綁定）。

## 環境設定檔職責分工

| 用途 | 檔案 / 位置 | 參數 |
| --- | --- | --- |
| 打包 Chrome / Firefox ZIP & Embed 網站（`./scripts/pack-with-env.sh`） | `.env`（範本 `.env.example`） | 僅非機密：`WEBTALK_DOMAIN`、`BUILD_TARGET`、`RUN_CHECKS` |
| Cloudflare Worker 本機開發（`wrangler dev`） | `.dev.vars`（範本 `.dev.vars.example`） | `LLM_API_KEY`、`LLM_MODEL`、`LLM_BASE_URL`、`LLM_VISION_*`、`LLM_FALLBACK_*`、`WEBTALK_ALLOWED_ORIGINS` |
| Cloudflare Worker 正式站 | `wrangler secret put`（非機密可放 `wrangler.jsonc` `vars`） | `LLM_API_KEY`（必填）及選填 `LLM_FALLBACK_API_KEY` 與上述參數 |

## 本機手動部署

```bash
pnpm exec wrangler login
pnpm deploy:worker:preview
```

> 為保留既有 Secrets 與自訂網域綁定，`wrangler.jsonc` 中的 Worker 名稱維持 `webtalk-embed-preview`，並已設定 `"workers_dev": false` 避免次要公開端點暴露。

## 路徑說明

| 路徑 | 用途 |
| --- | --- |
| `/` | 繁體中文站長指南 |
| `/en.html` | English integration guide |
| `/webtalk.js` | 聊天與 AI Embed |
| `/webtalk-chat.js` | 純聊天 Embed |
| `/api/webtalk/ai` | 受 Origin 白名單、大小上限、模型鎖定與限流保護的 AI API 代理 |
