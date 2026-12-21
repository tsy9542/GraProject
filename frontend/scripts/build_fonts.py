"""把源泉圓體（GenSenRounded2 TW，SIL OFL 1.1）裁切成網頁用的 woff2。

完整字型每個約 16 MB，直接放上網頁太大，所以分成兩包：
- core：介面文字、題庫與程式題用到的字，加上英數與標點，首頁一定會用到
- ext：Big5 常用字（約 5,400 字）中其餘的字，只在畫面出現這些字（例如使用者貼上的職缺）時才下載

@font-face 用 unicode-range 標示每包涵蓋的字，瀏覽器會自動決定要不要下載；
兩包都沒有的字，退回 Noto Sans TC 等系統字型。

用法（字型檔下載自 https://github.com/ButTaiwan/gensen-font 的 otf/TW 資料夾）：
  pip install fonttools brotli
  python scripts/build_fonts.py <GenSenRounded2TW-R.otf> <GenSenRounded2TW-M.otf> <GenSenRounded2TW-B.otf>
題庫或介面文字有新增字時重新執行一次。
"""
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent.parent
REPO = HERE.parent
OUT = HERE / "public" / "fonts"
CSS = HERE / "src" / "fonts.css"
WEIGHTS = (400, 500, 700)


def used_chars():
    files = [*HERE.glob("src/**/*.ts"), *HERE.glob("src/**/*.tsx"), *HERE.glob("src/**/*.css"), HERE / "index.html",
             *(REPO / "api" / "app" / "data").glob("*.json")]
    text = "".join(p.read_text(encoding="utf-8") for p in files if p.name != "fonts.css")
    chars = {c for c in text if ord(c) > 0x7F}
    chars |= {chr(c) for c in range(0x20, 0x7F)}                       # 英數與符號
    chars |= {chr(c) for c in range(0x3000, 0x3040)}                   # 中文標點
    chars |= {chr(c) for c in range(0xFF01, 0xFF5F)}                   # 全形符號
    chars |= set("‘’“”…—–·•→←↗×")
    return chars


def big5_common():
    out = set()
    for hi in range(0xA4, 0xC7):
        for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            if hi == 0xC6 and lo > 0x7E:
                break
            try:
                out.add(bytes([hi, lo]).decode("big5"))
            except UnicodeDecodeError:
                pass
    return out


def ranges(codepoints):
    cps = sorted(codepoints)
    parts, start = [], cps[0]
    prev = start
    for c in cps[1:] + [None]:
        if c is not None and c == prev + 1:
            prev = c
            continue
        parts.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
        if c is not None:
            start = prev = c
    return ", ".join(parts)


def build(sources):
    OUT.mkdir(parents=True, exist_ok=True)
    cmap = TTFont(sources[0], lazy=True).getBestCmap()
    core = {ord(c) for c in used_chars()} & set(cmap)
    ext = ({ord(c) for c in big5_common()} & set(cmap)) - core
    css = ["/* 源泉圓體 GenSenRounded2 TW（SIL Open Font License 1.1），由 scripts/build_fonts.py 產生 */"]
    for weight, src in zip(WEIGHTS, sources):
        for name, cps in (("core", core), ("ext", ext)):
            target = OUT / f"gensen-rounded-{name}-{weight}.woff2"
            opts = subset.Options()
            opts.flavor = "woff2"
            opts.layout_features = ["*"]
            opts.name_IDs = ["*"]
            opts.notdef_outline = True
            font = subset.load_font(src, opts)
            sub = subset.Subsetter(opts)
            sub.populate(unicodes=cps)
            sub.subset(font)
            subset.save_font(font, str(target), opts)
            print(f"{target.name}: {len(cps)} 字，{target.stat().st_size / 1024:.0f} KB")
            css.append(
                "@font-face {\n  font-family: \"GenSen Rounded\";\n"
                f"  src: url(\"/fonts/{target.name}\") format(\"woff2\");\n"
                f"  font-weight: {weight};\n  font-style: normal;\n  font-display: swap;\n"
                f"  unicode-range: {ranges(cps)};\n}}"
            )
    CSS.write_text("\n".join(css) + "\n", encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    build(sys.argv[1:])
