"""程式題的後端執行器：JDoodle（選用）。

預設程式題在使用者的瀏覽器裡執行（Python 用 Pyodide、JavaScript 用 Web Worker），
伺服器不執行任何使用者程式。設定 JDOODLE_CLIENT_ID 與 JDOODLE_CLIENT_SECRET 後，
Java、C++、C#、Go 等語言改由 JDoodle 的雲端沙箱執行，伺服器只負責轉送並比對輸出。
注意：JDoodle 免費方案每天的執行次數有限，每筆測資算一次。
"""
import os

import httpx

JDOODLE_URL = "https://api.jdoodle.com/v1/execute"
# JDoodle 的語言代碼與版本（versionIndex 依 JDoodle 文件，可用環境變數覆寫）
LANGUAGES = {
    "python": ("python3", "4"),
    "javascript": ("nodejs", "4"),
    "java": ("java", "4"),
    "cpp": ("cpp17", "1"),
    "csharp": ("csharp", "4"),
    "go": ("go", "4"),
}
MAX_CODE = 20_000
MAX_TESTS = 8


class RunError(Exception):
    pass


def configured():
    return bool(os.environ.get("JDOODLE_CLIENT_ID") and os.environ.get("JDOODLE_CLIENT_SECRET"))


def normalize(output):
    """比對輸出時忽略每行結尾空白與最後的空行。"""
    return "\n".join(line.rstrip() for line in str(output).replace("\r\n", "\n").strip("\n").split("\n"))


def run_tests(language, code, tests, client=None):
    if not configured():
        raise RunError("伺服器沒有設定 JDoodle，這個語言無法執行。Python 和 JavaScript 可以直接在瀏覽器執行。")
    if language not in LANGUAGES:
        raise RunError("不支援這個語言。")
    if not code.strip() or len(code) > MAX_CODE:
        raise RunError("程式碼是空的或太長了。")
    lang, version = LANGUAGES[language]
    version = os.environ.get(f"JDOODLE_VERSION_{language.upper()}", version)
    http = client or httpx.Client(timeout=httpx.Timeout(30.0, connect=5.0))
    results = []
    try:
        for test in tests[:MAX_TESTS]:
            try:
                response = http.post(JDOODLE_URL, json={
                    "clientId": os.environ["JDOODLE_CLIENT_ID"], "clientSecret": os.environ["JDOODLE_CLIENT_SECRET"],
                    "script": code, "stdin": test["input"], "language": lang, "versionIndex": version,
                })
            except httpx.HTTPError:
                raise RunError("連不到 JDoodle，請稍後再試。") from None
            if response.status_code == 429:
                raise RunError("JDoodle 今天的執行次數用完了。可以改用 Python 或 JavaScript 在瀏覽器執行。")
            if response.status_code != 200:
                raise RunError(f"JDoodle 回應錯誤（狀態碼 {response.status_code}）。")
            data = response.json()
            output = str(data.get("output") or "")[:5000]
            results.append({"passed": normalize(output) == normalize(test["output"]), "output": output,
                            "time": data.get("cpuTime")})
    finally:
        if client is None:
            http.close()
    return results
