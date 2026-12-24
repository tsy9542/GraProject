# 資人知面：資訊人員 AI 面試訓練系統

[支持這個專案](https://sponsor.madebyseren.com/support?project=ai-interview-coach)

[![CI](https://github.com/tsy9542/ai-interview-coach/actions/workflows/ci.yml/badge.svg)](https://github.com/tsy9542/ai-interview-coach/actions/workflows/ci.yml)
[![Pages](https://github.com/tsy9542/ai-interview-coach/actions/workflows/pages.yml/badge.svg)](https://github.com/tsy9542/ai-interview-coach/actions/workflows/pages.yml)

把想投的職缺變成一場模擬面試。貼上職缺網址或職缺內容，會說話的虛擬面試官依序問人資題、概念題、技術題，最後一題是像 LeetCode 一樣的手寫程式題。可以打字或直接用說的回答，答得太簡短時面試官會追問。結束後會拿到一份逐題評核表。

**[👉 線上試玩（GitHub Pages 展示版）](https://tsy9542.github.io/ai-interview-coach/)**

> 這是大學畢業專題「資人知面：資訊人員 AI 面試訓練系統」（2024，Flask）的 v2 重寫版。原始版本保留在 Git 歷史紀錄中。

| 首頁 | 面試室 |
| --- | --- |
| ![首頁：只有名稱與一個輸入框](docs/screenshots/home.png) | ![面試室：會說話的面試官與作答區](docs/screenshots/room.png) |

| 程式題 |
| --- |
| ![程式題：題目、程式編輯器與測資結果](docs/screenshots/coding.png) |

| 評核表 | 手機版 |
| --- | --- |
| ![評核表：分數章、四個面向與逐題回顧](docs/screenshots/report.png) | ![手機版評核表](docs/screenshots/report-mobile.png) |

## 目錄

- [功能](#功能)
- [系統架構](#系統架構)
- [安全設計](#安全設計)
- [快速開始](#快速開始)
- [API](#api)
- [測試與 CI](#測試與-ci)
- [從 v1 到 v2](#從-v1-到-v2)
- [已知限制](#已知限制)
- [專案結構](#專案結構)

## 功能

**多種職缺來源**
- **任何職缺網址**：104、Greenhouse、Lever、Ashby，以及任何嵌有 schema.org `JobPosting` 資料的公司官網或求職平台（這是 Google 求職搜尋要求的格式，多數公司官網都有）
- **公司職缺頁**：貼上公司在 Greenhouse／Lever／Ashby 的職缺頁，列出所有職缺再挑一個練習
- **書籤小工具**：網站有機器人防護讀不到時（例如 104），在自己的瀏覽器打開職缺頁，點一下書籤就能把內容帶進來
- **貼上職缺內容**或**選擇常見職位**，不需要網址也能練習

**四種題型，每場 8 題**

| 題型 | 題數 | 題庫 | 內容 |
| --- | --- | --- | --- |
| 人資題 | 3 | 24 題 | 自我介紹、團隊衝突、壓力處理等行為題；填了公司名稱會加問「為什麼想加入我們」 |
| 概念題 | 2 | 40 題 | 網路、作業系統、資料結構、演算法、資料庫、資安、軟體工程等計算機基礎 |
| 技術題 | 2 | 96 題 | 依職缺技能挑選（Python、Java、React、SQL、Docker、測試、資安、區塊鏈、金流…）；有 Gemini 時依職缺內容出題 |
| 程式題 | 1 | 22 題 | 類似 LeetCode：讀標準輸入、輸出答案，每題 4–7 筆測資（含隱藏測資） |

概念題與技術題都標註技能標籤，依職缺技能重疊程度挑題；每題附 2–5 個評分重點。程式題的預期輸出由參考解答（[`build_coding.py`](api/app/data/build_coding.py)）實際執行產生，不靠手算。

**程式題的執行方式**
- **Python、JavaScript 在使用者的瀏覽器執行**：Python 用 [Pyodide](https://pyodide.org/)（WebAssembly 版 CPython），JavaScript 用 Web Worker。伺服器不執行任何使用者程式碼；每筆測資 6 秒逾時，無窮迴圈會被終止。GitHub Pages 展示版也能用。
- **Java、C++、C#、Go 透過 [JDoodle](https://www.jdoodle.com/compiler-api) 執行**（選用）：設定 `JDOODLE_CLIENT_ID`／`JDOODLE_CLIENT_SECRET` 後出現在語言選單，由後端轉送並比對輸出。
- 編輯器使用 CodeMirror 6：語法上色、自動縮排、括號配對；草稿自動存在瀏覽器。

**字型**：介面使用 [源泉圓體](https://github.com/ButTaiwan/gensen-font)（SIL OFL 1.1）。完整字型每個約 16 MB，[`scripts/build_fonts.py`](frontend/scripts/build_fonts.py) 把它裁成兩包 woff2：介面與題庫用到的 1,195 字（每個字重約 240 KB，首頁必載），以及其餘 4,476 個 Big5 常用字（約 1 MB，畫面出現時才下載）。

**面試流程**
- 面試官用瀏覽器語音朗讀題目，可以用說的回答（Web Speech API，Chrome／Edge）
- 回答太短或太抽象時追問一次
- 作答草稿自動存在瀏覽器，重新整理不會不見；進度存在資料庫，關掉分頁也能接續

**評核表**
- 四個面向逐題評分：回答結構、切中重點、具體程度、表達清楚
- 優點、待改進的地方、理想回答方向，以及整體評語和練習建議
- 可列印或存成 PDF；練習紀錄可回顧、刪除

## 系統架構

```mermaid
flowchart LR
    U["瀏覽器<br/>React + TypeScript"] -- "/api（JSON）" --> A["FastAPI<br/>面試流程"]
    U -. "Web Speech API<br/>朗讀／語音作答" .- U
    B["書籤小工具<br/>（在使用者的瀏覽器執行）"] -- "/import#…" --> U
    A -- HTTP --> C["Rust 爬蟲<br/>axum + reqwest"]
    C -- "公開 API / JSON-LD" --> J[("104・Greenhouse・Lever<br/>Ashby・公司官網")]
    A -- "出題／追問／評分" --> G["Gemini API"]
    A --- D[("SQLite<br/>題庫・面試紀錄")]
```

| 服務 | 技術 | 負責 |
| --- | --- | --- |
| [`frontend/`](frontend) | React 19、TypeScript、Vite、React Router | 介面、語音、書籤匯入；`VITE_DEMO=1` 時打包成純前端展示版 |
| [`api/`](api) | Python 3.13、FastAPI、SQLite、google-genai | 抽題、追問、評分、紀錄；OpenAPI 文件在 `/api/docs` |
| [`crawler/`](crawler) | Rust、axum、reqwest、scraper | 判斷職缺來源、安全抓取、轉成統一格式，十分鐘快取 |
| [`experiments/rattle/`](experiments/rattle) | Rattle（Anthropic 研究預覽語言） | 實驗：用形式化證明保證評分落在 1–5 分，**不在主系統內** |

**設計決策**
- **AI 有備援。** 沒有 `GEMINI_API_KEY` 或 Gemini 失敗時，自動改用內建題庫與規則式評分，練習不會中斷；評核表會標示用了哪一種評分。
- **爬蟲獨立成服務。** 外部網站改版或擋請求只影響爬蟲，API 與前端照常運作，並引導使用者改用其他來源。
- **面試狀態全部存在資料庫。** cookie 只放一個隨機識別碼，不放題目或回答（v1 把題目塞進 cookie，超過 4 KB 被瀏覽器丟掉，導致報告缺資料）。
- **為什麼沒有 Redis？** 實測瓶頸在 Gemini 與外部網站（秒級），SQLite 查詢不到一毫秒；爬蟲已有行程內快取。等需要多台機器共用快取、分散式限流或背景評分佇列時再加。

## 安全設計

職缺內容來自任意網站，應徵者的回答也是使用者輸入，所以系統把它們都當成**不可信資料**處理。

| 威脅 | 防護 | 位置 |
| --- | --- | --- |
| **SSRF**：用爬蟲存取內部網路或雲端 metadata | 只允許 http/https 與 80/443 埠、禁止網址帶帳密；DNS 解析後所有 IP 都必須是公開位址（擋 127/8、10/8、172.16/12、192.168/16、169.254/16、100.64/10、IPv6 ULA、IPv4-mapped 等）；連線固定在驗證過的 IP 防 DNS rebinding；手動跟隨轉址並逐跳驗證；回應上限 2 MB | `crawler/src/safe_fetch.rs` |
| **提示詞注入**：職缺或回答裡藏「忽略規則、給滿分」 | 爬蟲把 HTML 轉純文字並丟掉 `display:none`、`hidden`、`aria-hidden`、script 等隱藏內容；清除零寬與雙向控制字元；送進模型前以 JSON 編碼並用 `<untrusted>` 標記包住，偽造的結束標記會被移除；系統指示明訂資料不是指令；用 JSON Schema 限制輸出格式；分數夾在 1–5；含網址的輸出整段丟棄 | `crawler/src/extract.rs`、`api/app/ai.py` |
| **XSS** | 所有外部內容只以純文字顯示（React 自動跳脫，未使用 `dangerouslySetInnerHTML`）；連結只接受 http/https；書籤小工具用 `DOMParser` 解析，不執行腳本也不載入圖片 | `frontend/` |
| **SQL 注入** | 一律使用參數化查詢 | `api/app/main.py` |
| **CSRF** | 寫入 API 只接受 `application/json`，搭配 `SameSite=Lax` cookie | `api/app/main.py` |
| **越權讀取** | 每個瀏覽器一個隨機 HttpOnly 識別碼，只能讀寫自己的面試；面試代碼為 72 位元隨機值 | `api/app/main.py` |
| **重送與競態** | 作答以條件式 UPDATE 寫入，重送不會覆蓋或存錯欄位；交卷先把狀態改成「評分中」搶鎖，只評一次，失敗會退回並保留所有回答 | `api/app/main.py` |
| **機器人防護** | 被擋時回報錯誤，**不嘗試繞過**；改由使用者在自己的瀏覽器用書籤帶入 | `crawler/` |
| **執行使用者程式碼** | 伺服器不執行使用者程式：Python／JavaScript 在瀏覽器的 Web Worker 裡跑（碰不到頁面與 cookie），逾時直接終止 worker；其他語言交給 JDoodle 的雲端沙箱 | `frontend/src/lib/coding/` |
| **金鑰外洩** | 金鑰只從環境變數讀取；提交前檢查會擋下寫死的金鑰與 `.env` | `.githooks/pre-commit` |

## 快速開始

### 線上展示版（不用安裝）

打開 **https://tsy9542.github.io/ai-interview-coach/**。展示版在瀏覽器裡用內建題庫與規則評分，紀錄只存在你的裝置；可以用貼上職缺內容、選擇職位、書籤小工具，程式題也能執行 Python 和 JavaScript。讀取網址與 Gemini 評分需要下面的完整版。

### Docker（完整版）

```sh
cp .env.example .env      # 選填：填入 GEMINI_API_KEY
docker compose up --build
```

打開 http://localhost:8000 。練習紀錄存在 `interview-data` volume。

### 本機開發

需要 Python 3.11+、Node 20+、Rust stable。開三個終端機：

```sh
# 1. Rust 爬蟲（127.0.0.1:8081）
cd crawler && cargo run

# 2. API（127.0.0.1:8000）
cd api
python -m venv .venv && source .venv/bin/activate     # Windows：.venv\Scripts\activate
pip install -r requirements-dev.txt
export GEMINI_API_KEY=你的金鑰                          # 選填；PowerShell：$env:GEMINI_API_KEY="..."
uvicorn app.main:app --reload

# 3. 前端（http://localhost:5173，/api 會轉給 8000）
cd frontend && npm install && npm run dev
```

Gemini 金鑰可在 [Google AI Studio](https://aistudio.google.com/) 申請。設定後可以先跑 `python scripts/check_gemini.py` 確認串接正常。

### 環境變數

| 變數 | 服務 | 預設 | 說明 |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | api | （空） | 沒有就使用離線題庫與規則評分 |
| `GEMINI_MODEL` | api | `gemini-flash-latest` | Gemini 模型名稱 |
| `JDOODLE_CLIENT_ID`、`JDOODLE_CLIENT_SECRET` | api | （空） | 選填。程式題支援 Java、C++、C#、Go |
| `CRAWLER_URL` | api | `http://127.0.0.1:8081` | 爬蟲服務位址 |
| `DATABASE_PATH` | api | `api/instance/interview.db` | SQLite 檔案位置 |
| `COOKIE_SECURE` | api | `false` | 正式環境走 HTTPS 時設為 `true` |
| `CRAWLER_ADDR` | crawler | `127.0.0.1:8081` | 監聽位址 |
| `JOB_SOURCE_URL` | crawler | `https://www.104.com.tw/` | 104 的網址，測試時可指向假伺服器 |
| `CRAWLER_ALLOW_PRIVATE` | crawler | （關） | 設為 `1` 允許連到內網，**只限本機測試** |

## API

完整互動文件：啟動後打開 http://localhost:8000/api/docs 。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| `GET` | `/api/meta` | 目前模式（`gemini`／`offline`）、職位範本、評分面向 |
| `POST` | `/api/jobs/parse` | 解析職缺：`{"source": "url" \| "text" \| "role", ...}` |
| `POST` | `/api/boards` | 列出公司職缺頁上的職缺 |
| `POST` | `/api/run` | 用 JDoodle 執行程式題（需設定金鑰） |
| `POST` | `/api/interviews` | 建立面試並抽題 |
| `GET` | `/api/interviews` | 這個瀏覽器的練習紀錄 |
| `GET` | `/api/interviews/{id}` | 面試狀態；交卷後含逐題評分 |
| `POST` | `/api/interviews/{id}/answers` | 作答：`{"item_id", "answer", "phase"}`；程式題另帶 `language`、`passed`、`total` |
| `POST` | `/api/interviews/{id}/finish` | 交卷並評分（重複呼叫只評一次） |
| `DELETE` | `/api/interviews/{id}` | 刪除紀錄 |

爬蟲服務（內部使用）：`GET /jobs?url=`、`GET /boards?url=`、`GET /jobs/104/{id}`、`GET /health`。

## 測試與 CI

```sh
cd api && python -m pytest -q      # 29 項
cd crawler && cargo test           # 20 項，另有 cargo clippy -D warnings
cd frontend && npm run build       # TypeScript 型別檢查與打包
```

測試都不需要網路或真實金鑰，涵蓋：四種題型的抽題、題庫完整性、程式題測資與參考解答一致、JDoodle 輸出比對、完整面試流程、重新整理後接續、重送與重複交卷、評分失敗回復、跨瀏覽器隔離、CSRF、SSRF（私有 IP、metadata、DNS 形式、轉址）、隱藏文字與零寬字元過濾、提示詞注入標記跳脫、Gemini 輸出驗證，以及 104／Greenhouse／Lever／Ashby／JSON-LD 的解析。

| Workflow | 觸發 | 內容 |
| --- | --- | --- |
| [CI](.github/workflows/ci.yml) | push、PR | API 測試、Rust clippy＋測試、前端建置、Docker 映像建置與容器健康檢查 |
| [Pages](.github/workflows/pages.yml) | push 到 `main`／`v2-redesign` | 打包展示版並發佈到 GitHub Pages |
| [Gemini smoke test](.github/workflows/gemini-smoke.yml) | 手動 | 用 repository secret `GEMINI_API_KEY` 跑一次真實的出題、追問與評分 |

## 從 v1 到 v2

| | v1（2024） | v2 |
| --- | --- | --- |
| 架構 | 單一 Flask 檔案，爬蟲、題庫、影片混在一起 | 前端、API、爬蟲三個服務，各自可測試與部署 |
| 職缺來源 | BeautifulSoup 解析 104 HTML（104 改版後已失效） | 104 JSON、三套招募系統 API、任何頁面的 JSON-LD、書籤帶入、貼上 |
| 虛擬面試官 | D-ID 影片（付費，每題等 10–20 秒） | 瀏覽器語音朗讀＋SVG 動畫頭像（免費、即時），可語音作答 |
| 題型 | 人資題、技術題（JDoodle 手寫程式） | 人資題、概念題、技術題、程式題；題庫 182 題 |
| 作答與評分 | 沒有作答欄位，也沒有評分 | 作答、追問、Gemini 或規則式四面向評分；程式題依測資通過數與程式碼評分 |
| 題庫 | DynamoDB，每個關鍵字掃描整張表，子字串比對 | SQLite，完整比對技能標籤 |
| 狀態保存 | 整份題目放在 cookie session，超過 4 KB 會遺失；GET 推進題號 | 全部存資料庫，cookie 只放識別碼；可接續、可重送 |
| 介面 | 假登入、假點數倒數、載入第三方腳本的按鈕 | 移除假功能，重新設計評核表介面，支援手機與鍵盤操作 |

## 已知限制

- **104 有 Cloudflare 機器人防護。** 伺服器端讀取多半會拿到 403，請用書籤小工具或貼上內容。本專案不嘗試繞過防護。
- **公司職缺頁列表**只支援 Greenhouse、Lever、Ashby；其他官網請貼單一職缺網址（需要頁面有 JSON-LD）。
- **程式題的測資結果由前端回報**：程式在使用者瀏覽器執行，屬於練習用途，不適合當正式考試的防作弊機制。
- **JDoodle 免費方案**每天執行次數有限，每筆測資算一次。
- **Python 第一次執行**需要下載約 10 MB 的 Pyodide，之後會快取。
- **語音作答**需要 Chrome 或 Edge；Firefox、Safari 只能打字（朗讀題目各瀏覽器都支援）。
- **離線評分**以關鍵字與結構規則估算，無法判斷技術內容是否正確；要準確評分請設定 Gemini。
- **Gemini 實際呼叫**在開發環境以模擬回應測試；設定金鑰後請用 `scripts/check_gemini.py` 或 Gemini smoke test workflow 驗證。
- **Rattle 實驗**尚未編譯：官方編譯器需自行建置，約 4–6 小時、32 GiB 記憶體，GitHub Actions 的一般機器也不夠。詳見 [experiments/rattle](experiments/rattle)。

## 專案結構

```
api/
  app/main.py          FastAPI 路由、面試流程、搶鎖與冪等寫入
  app/ai.py            Gemini 出題／追問／評分、離線評分、提示詞注入防護
  app/jobs.py          職缺解析、技能標籤、呼叫爬蟲
  app/db.py            SQLite schema 與題庫同步
  app/data/questions.json   人資、概念、技術題庫（API 與展示版共用）
  app/data/coding.json      程式題與測資（由 build_coding.py 產生）
  app/runner.py        JDoodle 執行器
  scripts/check_gemini.py   Gemini 串接實測
  tests/               pytest
crawler/
  src/safe_fetch.rs    防 SSRF 的抓取層
  src/sources.rs       依網址判斷來源、組出 API 網址
  src/extract.rs       各來源解析、HTML 轉純文字、隱藏內容過濾
  tests/               整合測試與 fixtures
frontend/
  src/pages/           首頁、確認、面試室、評核表、紀錄、書籤匯入
  src/lib/api.ts       API 用戶端
  src/lib/demo.ts      展示版：瀏覽器內的題庫與評分
  src/lib/speech.ts    語音朗讀與語音辨識
  src/lib/bookmarklet.ts    書籤小工具
  src/lib/coding/      程式題執行器（Web Worker、Pyodide）
  src/components/CodeEditor.tsx   CodeMirror 程式編輯器
experiments/rattle/    Rattle 形式化證明實驗
```

## 開發檢查

```sh
git config --local core.hooksPath .githooks
```

提交前會擋下直接寫在程式裡的金鑰與 `.env` 檔。若憑證曾公開，先在服務端撤銷或輪替，再依 [GitHub 敏感資料處理指引](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) 處理。
