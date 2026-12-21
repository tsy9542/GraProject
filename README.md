# 面試練習室：資訊職缺 AI 模擬面試

貼上 104 職缺網址（或直接貼職缺內容），會說話的虛擬面試官先問三題人資題，再依職缺需要的技能問三題技術題。可以打字或用說的回答；回答太簡短時面試官會追問一次。結束後會拿到一份逐題評核表，分四個面向評分，並附上改進建議。

> 這是大學畢業專題「資訊人員 AI 面試訓練系統」的 v2 重寫版。原始版本保留在 `main` 分支的歷史紀錄中。

## 系統架構

```mermaid
flowchart LR
    U[瀏覽器<br/>React + TypeScript] -- /api JSON --> A[FastAPI<br/>面試流程]
    U -. Web Speech API<br/>朗讀題目／語音作答 .- U
    A -- HTTP --> C[Rust 爬蟲<br/>axum + reqwest]
    C -- JSON --> J[(104 人力銀行)]
    A -- 出題／追問／評分 --> G[Gemini API]
    A --- D[(SQLite<br/>題庫・面試紀錄)]
```

| 服務 | 技術 | 負責 |
| --- | --- | --- |
| `frontend/` | React 19、TypeScript、Vite、React Router | 職缺輸入、面試室（語音朗讀與語音作答）、評核表、練習紀錄 |
| `api/` | Python 3.13、FastAPI、SQLite、google-genai | 抽題、追問、評分、紀錄；自動產生 OpenAPI 文件（`/api/docs`） |
| `crawler/` | Rust、axum、reqwest、tokio | 讀取 104 職缺並整理成固定格式；十分鐘快取、職缺代碼白名單驗證 |
| `experiments/rattle/` | Rattle（Anthropic 研究預覽語言） | 實驗：用形式化證明保證評分落在 1–5 分，**不在主系統內** |

### 設計重點

- **AI 有備援。** 設定 `GEMINI_API_KEY` 後由 Gemini 依職缺出技術題、判斷是否追問、逐題評分。沒有金鑰或 Gemini 失敗時，自動改用內建題庫與規則式評分，練習不會中斷，評核表也會標示是哪一種評分。
- **爬蟲獨立成服務。** 104 改版或擋下請求時只影響爬蟲，前端會引導使用者改貼職缺內容。
- **練習紀錄互相隔離。** 每個瀏覽器有一個隨機的 HttpOnly cookie，只看得到、也只能刪除自己的紀錄。
- **防 CSRF。** 所有寫入 API 只接受 `application/json`，搭配 `SameSite=Lax` cookie，跨站表單無法送出。
- **職缺內容視為不可信資料。** 送給 Gemini 的提示詞要求忽略職缺或回答中任何改變角色、評分的指示；回傳的分數一律夾在 1–5 分。

## API 盤點：v1 → v2

| 用途 | v1（2024） | v2 | 為什麼換 |
| --- | --- | --- | --- |
| 虛擬面試官 | D-ID Talks API 產生影片 | 瀏覽器 Web Speech API 朗讀 + SVG 動畫頭像 | D-ID 要付費，每題要等 10–20 秒生成影片；瀏覽器朗讀免費、即時，還能用語音作答 |
| 出題與評分 | 無（只抽題，沒有作答與回饋） | Google Gemini（`google-genai` SDK，模型可用 `GEMINI_MODEL` 調整） | 補上最核心的作答、追問與評分 |
| 題庫 | AWS DynamoDB，每個關鍵字掃描整張表 | SQLite（隨 repo 附 54 題題庫） | 免架設、可離線演示；完整比對技能標籤，避免「C」命中所有題目 |
| 職缺來源 | BeautifulSoup 解析 104 HTML | Rust 服務讀取 104 背後的 JSON；另可貼上內容或選職位範本 | 104 職缺頁改由前端產生，HTML 已抓不到欄位 |

### 關於 104 的限制

2026 年 12 月實測，104 職缺頁改打 `/api/jobs/{id}`，並且放在 Cloudflare 機器人防護後面，伺服器端的請求可能拿到 403。爬蟲會依序嘗試新舊兩個端點，但**不會嘗試繞過防護**。讀不到時，前端會引導使用者改用「貼上職缺內容」，一樣能完整練習。演示時建議準備一段職缺內容備用。

## 本機開發

需要 Python 3.11+、Node 20+、Rust（stable）。三個終端機分別啟動：

```sh
# 1. Rust 爬蟲（127.0.0.1:8081）
cd crawler && cargo run

# 2. API（127.0.0.1:8000）
cd api
python -m venv .venv && source .venv/bin/activate   # Windows：.venv\Scripts\activate
pip install -r requirements-dev.txt
export GEMINI_API_KEY=你的金鑰                        # 選填；PowerShell：$env:GEMINI_API_KEY="..."
uvicorn app.main:app --reload

# 3. 前端（http://localhost:5173，/api 會轉給 8000）
cd frontend && npm install && npm run dev
```

Gemini 金鑰可在 [Google AI Studio](https://aistudio.google.com/) 免費申請。語音作答需要 Chrome 或 Edge，並允許麥克風。

## 用 Docker 一鍵啟動

```sh
cp .env.example .env      # 選填：填入 GEMINI_API_KEY
docker compose up --build
```

打開 http://localhost:8000 。前端打包後由 FastAPI 一起提供，練習紀錄存在名為 `interview-data` 的 volume。

## 測試

```sh
cd api && python -m pytest -q          # 12 項：流程、隔離、CSRF、Gemini 失敗備援
cd crawler && cargo test               # 8 項：104 JSON 解析、代碼驗證、快取、錯誤訊息
cd frontend && npm run build           # TypeScript 型別檢查與打包
```

測試都不需要真實金鑰或網路。GitHub Actions 會在每次 PR 跑這三組檢查。

## 環境變數

| 變數 | 服務 | 說明 |
| --- | --- | --- |
| `GEMINI_API_KEY` | api | 選填。沒有就使用離線題庫與規則評分 |
| `GEMINI_MODEL` | api | 預設 `gemini-flash-latest` |
| `CRAWLER_URL` | api | 預設 `http://127.0.0.1:8081` |
| `DATABASE_PATH` | api | 預設 `api/instance/interview.db` |
| `COOKIE_SECURE` | api | 正式環境走 HTTPS 時設為 `true` |
| `CRAWLER_ADDR` | crawler | 預設 `127.0.0.1:8081` |
| `JOB_SOURCE_URL` | crawler | 預設 `https://www.104.com.tw`，測試時可指向假伺服器 |

## 開發檢查

```sh
git config --local core.hooksPath .githooks
```

提交前檢查會擋下直接寫在程式裡的金鑰和 `.env` 檔。若憑證曾公開，先在服務端撤銷或輪替，再依 [GitHub 敏感資料處理指引](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) 處理。
