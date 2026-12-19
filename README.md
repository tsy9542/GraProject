# GraProject 面試練習系統

從 104 職缺整理面試條件，搭配 DynamoDB 題庫練習人資與技術題。D-ID 影片可以不啟用。

## 啟動設定

安裝 Flask、beautifulsoup4、requests 和 boto3。AWS 由 boto3 使用本機設定檔或執行環境的角色取得權限。題庫需要可讀取的 DynamoDB 資料表。

- `FLASK_SECRET_KEY` 用來簽署工作階段 Cookie。請使用至少 32 個隨機位元組產生長字串，缺少設定或長度不足時程式會停止啟動。
- `DID_API_KEY` 可省略。需要影片時才從 [D-ID Studio](https://studio.d-id.com/) 取得新金鑰，交由部署平台的機密管理功能注入環境變數。依 [D-ID 文件](https://docs.d-id.com/docs/api-keys) 填入完整金鑰，不含 Basic 前綴。未設定時顯示文字題目。
- 所有執行個體須使用相同的 Flask 金鑰。輪替時請同步更新並重啟，舊工作階段會失效。正式部署請使用 HTTPS 並設定安全 Cookie，不要開啟偵錯模式。公開提供付費影片前，應另外限制使用者和請求額度。

本機暫時練習可在已啟用虛擬環境的 PowerShell 執行以下指令。每次重新產生金鑰都會使之前的工作階段失效。

```powershell
python -m pip install Flask beautifulsoup4 requests boto3
$env:FLASK_SECRET_KEY = python -c "import secrets; print(secrets.token_hex(32))"
python app.py
```

## 開發檢查

每個工作副本可啟用本機提交前檢查。若已有其他 Git hooks，請先整合現有設定。

```sh
git config --local core.hooksPath .githooks
python -m unittest discover -s tests -v
```

檢查主要針對環境檔、直接寫入的金鑰和常見授權字串。提交前仍需檢視變更。測試會模擬外部服務，不需要真實金鑰。

若憑證曾公開，先在服務端撤銷或輪替，再更新部署設定。刪除程式中的值無法使舊憑證失效，也無法移除既有複本。請依 [GitHub 敏感資料處理指引](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) 處理。
