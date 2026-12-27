# ai-trading-war-room 索引

AI 代理操盤員戰情室（Public Repo）：TradingView 級別暗黑加密貨幣交易監控網頁，整合九維多理論共振評分引擎、布林通道、BTC/ETH 現貨與貝萊德現貨 ETF（IBIT / ETHA）資金流、模擬盤績效追蹤，以及機器可讀 `/status.json` 與 Webhook 主動推播。

- **線上網頁版**：https://xixirouxuan.github.io/ai-trading-war-room/
- **機器可讀狀態出口**：https://xixirouxuan.github.io/ai-trading-war-room/status.json

## 專案狀態總覽（2026-12-27）

| 欄位 | 內容 |
|---|---|
| **狀態** | **進行中**（已上線自動維運中） |
| **最後進度** | ・主程式功能已完成（commit [`f348949`](https://github.com/xixirouxuan/ai-trading-war-room/commit/f348949)，2026-12-10），零模擬假數據（Binance 優先、OKX 備援）。<br>・2026-12-12 合併 PR #1（commit [`b95bc54`](https://github.com/xixirouxuan/ai-trading-war-room/commit/b95bc54)）修復 `gh-pages` 排程衝突並升級 Actions 至 `@v7`。<br>・`gh-pages` 排程工作流持續正常自動更新 `status.json`（最新自動提交：`2026-12-27`）。 |
| **下一步** | 1. 持續維持 GitHub Pages 與 `status.json` 自動更新維運。<br>2. 如需串接 Discord/Telegram/LINE Webhook 推播、調整九維評分策略，或欲關閉定時排程節省 GitHub Actions 額度，再依 Zeng 指示辦理。 |
| **等誰裁決** | **無阻擋（維持自動維運；若有新功能或停用排程需求由 Zeng 裁決）** |

## 文件與程式索引

- [`README.md`](README.md) — 九維共振規則、進場／SL／TP 算法、真實數據口徑、模擬盤預設參數與外部 AI（藸寶）免 Key 整合方式
- `src/` — Vite + React + TypeScript 前端介面與共振評分引擎
- `scripts/generate-status.mjs` — 抓取真實行情與 ETF 資金流並產出 `public/status.json` 與觸發 Webhook 之腳本
- `public/` — 靜態資源、`key-levels.json` 與 `status.json`
- `.github/workflows/` — GitHub Pages 部署與定時更新 `status.json` 工作流

## Issue / PR 狀態

- **Issue**：0 筆開啟。
- **PR #1（Merged & Closed）**：`fix(ci): fix update-status workflow checkout conflict on gh-pages`（已合併至 `main`，commit `b95bc54`）。
