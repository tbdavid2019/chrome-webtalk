# Cloudflare Worker 部署指南

Cloudflare Worker 提供正式網域 **`https://webtalk.david888.com`** 的 Embed 靜態檔、站長指南與 `/api/webtalk/ai` LLM 代理服務。

## 自動部署（GitHub Actions CI/CD）

專案已配置 `.github/workflows/deploy-worker.yml`。每次推送至 `main` 分支時，會依序執行：
1. `pnpm install --frozen-lockfile --ignore-scripts`
2. `pnpm wxt prepare`
3. `pnpm check`（TypeScript 型別檢查）
4. `pnpm test`（單元測試）
5. `pnpm run deploy:worker:preview`（建置 Embed 並部署 Worker）

### 必要的 Secrets
- `CLOUDFLARE_API_TOKEN`：Cloudflare API Token（具備 Workers 編輯權限）。
- `CLOUDFLARE_ACCOUNT_ID`：Cloudflare Account ID。
- Worker Secret：`LLM_API_KEY`（透過 `wrangler secret put LLM_API_KEY` 設定；未設定時 `/api/webtalk/ai` 會直接回傳 `503 AI_NOT_CONFIGURED`）。
- 選用 Worker 環境變數：`WEBTALK_ALLOWED_ORIGINS`（逗號分隔白名單）、`LLM_MODEL`、`LLM_BASE_URL`、`LLM_VISION_MODEL`、`LLM_VISION_BASE_URL`。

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
