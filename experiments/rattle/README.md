# Rattle 小實驗：證明評分不會超出範圍

> ⚠️ 這是實驗性質的草稿，**沒有被主系統使用，也還沒有實際編譯驗證**。
> Rattle 是 Anthropic 在 2026 年 12 月開源的研究預覽版語言，官方說明它尚未經過資安稽核，不建議用在正式產品。

## 想證明什麼

面試評分時，Gemini 有時會回傳 0 分、9 分甚至空值。API 用 `clamp_score`（[`api/app/ai.py`](../../api/app/ai.py)）把分數夾在 1 到 5 分之間，目前靠單元測試檢查幾個例子。

Rattle 可以在函式上寫契約（contract），由工具證明所有輸入都成立，而不是只測幾個例子：

```rattle
#[total]                                        // 不會 panic、一定會結束
pub fn clamp_score(raw: u8) -> u8
    ensures { result ≡ specs.clamp 1 5 raw }    // 回傳值一定等於數學上的 clamp
```

`specs/Lib.antt` 用 AnTT（Rattle 的證明語言）定義數學上的 `clamp`。編譯成功就代表：對全部 256 個 `u8` 輸入，程式行為都符合定義，而且這個保證一路延伸到 x86 執行檔。

## 為什麼不放進主系統

- 官方標示為研究預覽，不維護、未經資安稽核。
- Rattle 鎖定作業系統核心、驅動程式這類系統程式；網頁爬蟲和 API 需要的網路、JSON 套件生態系，Rust 成熟得多。
- 建置需求很高：官方說明要先自行編譯編譯器，約需 4 到 6 小時、32 GiB 記憶體。

## 如何驗證

依照 [Rattle README](https://github.com/anthropics/rattle/blob/main/rattle/README.md) 建好編譯器後，參考它的 `tests/outside` 範例把這個資料夾設成 Bazel 模組再建置。語法參考自官方 Guide 的 `max` 範例，實際編譯時可能需要依當時版本微調。
