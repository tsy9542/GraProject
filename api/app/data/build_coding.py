"""產生程式題題庫 coding.json。

每題都附一份參考解答，測資的預期輸出由參考解答實際執行算出，避免手算出錯。
題目採「讀標準輸入、輸出到標準輸出」格式，所以同一題可以用任何語言作答，
在瀏覽器（Python / JavaScript）或 JDoodle（更多語言）上都能執行。

修改題目後執行：python app/data/build_coding.py
"""
import json
import math
from collections import Counter
from pathlib import Path

PROBLEMS = []


def problem(**meta):
    def wrap(fn):
        PROBLEMS.append({**meta, "solve": fn})
        return fn
    return wrap


def lines(s):
    return s.strip("\n").split("\n")


def nums(line):
    return [int(x) for x in line.split()] if line.strip() else []


@problem(id="two-sum", title="兩數之和", difficulty="簡單", tags=["陣列", "雜湊表"],
         description="給一個整數陣列和目標值，找出兩個相加等於目標值的數字，輸出它們的索引（從 0 開始，小的在前）。保證恰好有一組解，同一個元素不能用兩次。",
         input_format="第一行：以空白分隔的整數陣列\n第二行：目標值",
         output_format="兩個索引，以空白分隔",
         keypoints=["用雜湊表記錄看過的數字", "時間 O(n)", "處理重複數字"],
         tests=["2 7 11 15\n9", "3 2 4\n6", "3 3\n6", "-1 -2 -3 -4 -5\n-8", "0 4 3 0\n0", "1 5 9 13 2\n15"],
         examples=2)
def _(s):
    a, t = lines(s)
    arr, target, seen = nums(a), int(t), {}
    for i, x in enumerate(arr):
        if target - x in seen:
            return f"{seen[target - x]} {i}"
        seen.setdefault(x, i)


@problem(id="valid-parentheses", title="有效的括號", difficulty="簡單", tags=["堆疊", "字串"],
         description="給一個只包含 ()[]{} 的字串，判斷括號是否正確配對與巢狀。空字串視為有效。",
         input_format="一行字串（可能是空行）", output_format="true 或 false",
         keypoints=["用堆疊配對", "結束時堆疊要是空的", "提早遇到右括號"],
         tests=["()[]{}", "(]", "([)]", "{[]}", "", "((", "]"], examples=2)
def _(s):
    text = s.strip("\n")
    pair, stack = {")": "(", "]": "[", "}": "{"}, []
    for c in text:
        if c in pair:
            if not stack or stack.pop() != pair[c]:
                return "false"
        else:
            stack.append(c)
    return "true" if not stack else "false"


@problem(id="reverse-words", title="反轉單字順序", difficulty="簡單", tags=["字串"],
         description="把句子裡的單字順序反過來。單字之間可能有多個空白，輸出時只用一個空白分隔，前後不留空白。",
         input_format="一行英文句子", output_format="反轉後的句子",
         keypoints=["切割時忽略多餘空白", "反轉後以單一空白連接"],
         tests=["the sky is blue", "  hello world  ", "a good   example", "single"], examples=2)
def _(s):
    return " ".join(reversed(s.split()))


@problem(id="valid-palindrome", title="迴文判斷", difficulty="簡單", tags=["字串", "雙指標"],
         description="只考慮英文字母和數字並忽略大小寫，判斷字串是不是迴文。",
         input_format="一行字串", output_format="true 或 false",
         keypoints=["過濾非英數字元", "雙指標或反轉比較", "大小寫"],
         tests=["A man, a plan, a canal: Panama", "race a car", " ", "0P", "Was it a car or a cat I saw?"], examples=2)
def _(s):
    t = [c.lower() for c in s if c.isalnum()]
    return "true" if t == t[::-1] else "false"


@problem(id="max-subarray", title="最大子陣列和", difficulty="中等", tags=["陣列", "動態規劃"],
         description="找出陣列中總和最大的連續子陣列（至少包含一個元素），輸出最大總和。",
         input_format="一行以空白分隔的整數", output_format="最大總和",
         keypoints=["Kadane 演算法", "時間 O(n)", "全部為負數的情況"],
         tests=["-2 1 -3 4 -1 2 1 -5 4", "1", "5 4 -1 7 8", "-3 -2 -5", "0 0 0", "2 -1 2 -1 2"], examples=2)
def _(s):
    best = cur = None
    for x in nums(s):
        cur = x if cur is None else max(x, cur + x)
        best = cur if best is None else max(best, cur)
    return str(best)


@problem(id="merge-intervals", title="合併區間", difficulty="中等", tags=["排序", "陣列"],
         description="給多個閉區間，合併所有重疊（含端點相接）的區間，依起點由小到大輸出。",
         input_format="第一行：區間數量 n\n接下來 n 行：每行兩個整數 start end",
         output_format="每行一個合併後的區間：start end",
         keypoints=["先依起點排序", "比較目前區間的結尾", "時間 O(n log n)"],
         tests=["4\n1 3\n2 6\n8 10\n15 18", "2\n1 4\n4 5", "1\n5 7", "3\n1 4\n0 4\n2 3", "3\n6 8\n1 9\n2 4"], examples=2)
def _(s):
    rows = lines(s)
    iv = sorted(tuple(nums(r)) for r in rows[1:1 + int(rows[0])])
    out = []
    for a, b in iv:
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return "\n".join(f"{a} {b}" for a, b in out)


@problem(id="binary-search", title="二分搜尋", difficulty="簡單", tags=["二分搜尋"],
         description="在遞增排序、元素不重複的陣列中找目標值，找到輸出索引，找不到輸出 -1。請用 O(log n) 的方法。",
         input_format="第一行：遞增排序的整數陣列\n第二行：目標值", output_format="索引或 -1",
         keypoints=["左右邊界更新", "避免無窮迴圈", "時間 O(log n)"],
         tests=["-1 0 3 5 9 12\n9", "-1 0 3 5 9 12\n2", "5\n5", "5\n-5", "1 3 5 7 9 11 13\n1", "1 3 5 7 9 11 13\n13"], examples=2)
def _(s):
    a, t = lines(s)
    arr, target = nums(a), int(t)
    lo, hi = 0, len(arr) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if arr[mid] == target:
            return str(mid)
        lo, hi = (mid + 1, hi) if arr[mid] < target else (lo, mid - 1)
    return "-1"


@problem(id="climbing-stairs", title="爬樓梯", difficulty="簡單", tags=["動態規劃"],
         description="每次可以爬 1 階或 2 階，爬到第 n 階（1 ≤ n ≤ 90）共有幾種不同的方法？",
         input_format="一個整數 n", output_format="方法數",
         keypoints=["遞推關係 f(n)=f(n-1)+f(n-2)", "避免重複計算", "大數不溢位"],
         tests=["2", "3", "1", "10", "45", "90"], examples=2)
def _(s):
    a, b = 1, 1
    for _ in range(int(s)):
        a, b = b, a + b
    return str(a)


@problem(id="stock-profit", title="買賣股票的最佳時機", difficulty="簡單", tags=["陣列", "貪婪"],
         description="給每天的股價，只能買一次再賣一次（必須先買後賣），輸出最大利潤；無法獲利時輸出 0。",
         input_format="一行以空白分隔的每日股價", output_format="最大利潤",
         keypoints=["記錄目前最低價", "一次走訪", "沒有利潤時回傳 0"],
         tests=["7 1 5 3 6 4", "7 6 4 3 1", "1 2", "2 4 1", "3 3 5 0 0 3 1 4"], examples=2)
def _(s):
    low, best = math.inf, 0
    for p in nums(s):
        low, best = min(low, p), max(best, p - low)
    return str(best)


@problem(id="valid-anagram", title="有效的字母異位詞", difficulty="簡單", tags=["雜湊表", "字串"],
         description="判斷第二個字串是否是第一個字串重新排列字母而成。",
         input_format="第一行：字串 s\n第二行：字串 t", output_format="true 或 false",
         keypoints=["計算字元次數", "長度不同直接不成立", "時間 O(n)"],
         tests=["anagram\nnagaram", "rat\ncar", "a\nab", "listen\nsilent", "aacc\nccac"], examples=2)
def _(s):
    a, b = lines(s)
    return "true" if Counter(a) == Counter(b) else "false"


@problem(id="longest-unique-substring", title="無重複字元的最長子字串", difficulty="中等", tags=["滑動視窗", "雜湊表"],
         description="找出字串中不含重複字元的最長連續子字串，輸出它的長度。",
         input_format="一行字串（可能是空行）", output_format="長度",
         keypoints=["滑動視窗", "記錄字元最後出現位置", "時間 O(n)"],
         tests=["abcabcbb", "bbbbb", "pwwkew", "", "dvdf", "abba"], examples=3)
def _(s):
    text = s.strip("\n")
    last, start, best = {}, 0, 0
    for i, c in enumerate(text):
        if last.get(c, -1) >= start:
            start = last[c] + 1
        last[c] = i
        best = max(best, i - start + 1)
    return str(best)


@problem(id="majority-element", title="多數元素", difficulty="簡單", tags=["陣列", "投票法"],
         description="找出出現次數超過陣列長度一半的元素。保證一定存在。",
         input_format="一行以空白分隔的整數", output_format="多數元素",
         keypoints=["Boyer-Moore 投票法", "或雜湊表計數", "空間 O(1) 的做法"],
         tests=["3 2 3", "2 2 1 1 1 2 2", "1", "-1 -1 2"], examples=2)
def _(s):
    return str(Counter(nums(s)).most_common(1)[0][0])


@problem(id="move-zeroes", title="移動零", difficulty="簡單", tags=["陣列", "雙指標"],
         description="把陣列中所有 0 移到最後，其他元素保持原本的相對順序。",
         input_format="一行以空白分隔的整數", output_format="移動後的陣列，以空白分隔",
         keypoints=["雙指標", "保持相對順序", "原地操作"],
         tests=["0 1 0 3 12", "0", "1 2 3", "0 0 1", "4 0 5 0 0 6"], examples=2)
def _(s):
    a = nums(s)
    return " ".join(map(str, [x for x in a if x] + [0] * a.count(0)))


@problem(id="product-except-self", title="除了自己以外的乘積", difficulty="中等", tags=["陣列", "前綴積"],
         description="輸出新陣列，每個位置是原陣列中除了自己以外所有數的乘積。不要使用除法。",
         input_format="一行以空白分隔的整數", output_format="結果陣列，以空白分隔",
         keypoints=["前綴積與後綴積", "不用除法", "時間 O(n)"],
         tests=["1 2 3 4", "-1 1 0 -3 3", "2 3", "0 0 2", "5 1 1 1"], examples=2)
def _(s):
    a = nums(s)
    out, pre = [1] * len(a), 1
    for i, x in enumerate(a):
        out[i], pre = pre, pre * x
    suf = 1
    for i in range(len(a) - 1, -1, -1):
        out[i], suf = out[i] * suf, suf * a[i]
    return " ".join(map(str, out))


@problem(id="top-k-frequent-words", title="出現最多次的 k 個單字", difficulty="中等", tags=["雜湊表", "排序", "堆積"],
         description="輸出出現次數最多的 k 個單字。次數多的在前；次數相同時依字典序由小到大。",
         input_format="第一行：以空白分隔的單字\n第二行：k", output_format="k 個單字，以空白分隔",
         keypoints=["計數", "排序規則：次數再字典序", "可用堆積優化"],
         tests=["i love leetcode i love coding\n2", "the day is sunny the the the sunny is is\n4", "a b c\n2", "b a b a c\n1"], examples=2)
def _(s):
    words, k = lines(s)
    ranked = sorted(Counter(words.split()).items(), key=lambda x: (-x[1], x[0]))
    return " ".join(w for w, _ in ranked[:int(k)])


@problem(id="number-of-islands", title="島嶼數量", difficulty="中等", tags=["圖", "BFS", "DFS"],
         description="由 1（陸地）和 0（水）組成的網格，上下左右相連的陸地算同一座島，輸出島嶼數量。",
         input_format="第一行：列數 r\n接下來 r 行：每行一串 0 與 1（不含空白）", output_format="島嶼數量",
         keypoints=["BFS 或 DFS 走訪", "標記已走過", "時間 O(r×c)"],
         tests=["4\n11110\n11010\n11000\n00000", "4\n11000\n11000\n00100\n00011", "1\n0", "3\n101\n010\n101", "2\n11\n11"], examples=2)
def _(s):
    rows = lines(s)
    g = [list(r) for r in rows[1:1 + int(rows[0])]]
    count = 0
    for i in range(len(g)):
        for j in range(len(g[0])):
            if g[i][j] == "1":
                count += 1
                stack = [(i, j)]
                g[i][j] = "0"
                while stack:
                    x, y = stack.pop()
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                        if 0 <= nx < len(g) and 0 <= ny < len(g[0]) and g[nx][ny] == "1":
                            g[nx][ny] = "0"
                            stack.append((nx, ny))
    return str(count)


@problem(id="roman-to-integer", title="羅馬數字轉整數", difficulty="簡單", tags=["字串", "雜湊表"],
         description="把羅馬數字（1 到 3999）轉成整數。IV=4、IX=9、XL=40、XC=90、CD=400、CM=900。",
         input_format="一行羅馬數字", output_format="整數",
         keypoints=["對照表", "小數字在大數字前要相減", "由右往左或比較下一位"],
         tests=["III", "LVIII", "MCMXCIV", "IV", "MMMCMXCIX", "XLII"], examples=3)
def _(s):
    v = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}
    t = s.strip()
    total = 0
    for i, c in enumerate(t):
        total += -v[c] if i + 1 < len(t) and v[c] < v[t[i + 1]] else v[c]
    return str(total)


@problem(id="longest-common-prefix", title="最長共同前綴", difficulty="簡單", tags=["字串"],
         description="找出所有單字的最長共同前綴。沒有共同前綴時輸出一個空行。",
         input_format="一行以空白分隔的單字", output_format="共同前綴",
         keypoints=["以最短字串為上限", "逐字比較", "沒有共同前綴的情況"],
         tests=["flower flow flight", "dog racecar car", "interview internet interval", "alone", "ab a"], examples=2)
def _(s):
    words = s.split()
    prefix = words[0]
    for w in words[1:]:
        while not w.startswith(prefix):
            prefix = prefix[:-1]
    return prefix


@problem(id="rotate-array", title="旋轉陣列", difficulty="中等", tags=["陣列"],
         description="把陣列向右旋轉 k 步（k 可能大於陣列長度）。",
         input_format="第一行：以空白分隔的整數陣列\n第二行：k", output_format="旋轉後的陣列，以空白分隔",
         keypoints=["k 先對長度取餘數", "三次反轉法", "原地 O(1) 空間"],
         tests=["1 2 3 4 5 6 7\n3", "-1 -100 3 99\n2", "1 2\n5", "1\n0", "1 2 3\n3"], examples=2)
def _(s):
    a, k = lines(s)
    arr = nums(a)
    k = int(k) % len(arr)
    return " ".join(map(str, arr[-k:] + arr[:-k] if k else arr))


@problem(id="count-primes", title="計算質數個數", difficulty="中等", tags=["數學", "篩法"],
         description="輸出小於 n 的質數個數（0 ≤ n ≤ 5,000,000）。",
         input_format="一個整數 n", output_format="質數個數",
         keypoints=["埃拉托斯特尼篩法", "只需篩到 √n", "時間 O(n log log n)"],
         tests=["10", "0", "1", "2", "100", "5000000"], examples=2)
def _(s):
    n = int(s)
    if n < 3:
        return "0"
    sieve = bytearray([1]) * n
    sieve[0] = sieve[1] = 0
    for i in range(2, int(n ** 0.5) + 1):
        if sieve[i]:
            sieve[i * i::i] = bytearray(len(range(i * i, n, i)))
    return str(sum(sieve))


@problem(id="coin-change", title="零錢兌換", difficulty="中等", tags=["動態規劃"],
         description="給不同面額的硬幣（每種數量無限）和總金額，輸出湊成總金額所需的最少硬幣數；湊不出來輸出 -1。",
         input_format="第一行：以空白分隔的硬幣面額\n第二行：總金額", output_format="最少硬幣數或 -1",
         keypoints=["動態規劃 dp[金額]", "初始化為無限大", "湊不出來回傳 -1"],
         tests=["1 2 5\n11", "2\n3", "1\n0", "1 3 4\n6", "186 419 83 408\n6249", "5 10\n3"], examples=2)
def _(s):
    a, t = lines(s)
    coins, amount = nums(a), int(t)
    dp = [0] + [math.inf] * amount
    for x in range(1, amount + 1):
        for c in coins:
            if c <= x and dp[x - c] + 1 < dp[x]:
                dp[x] = dp[x - c] + 1
    return str(dp[amount]) if dp[amount] != math.inf else "-1"


@problem(id="fizz-buzz", title="FizzBuzz", difficulty="簡單", tags=["基礎"],
         description="輸出 1 到 n 每個數字：3 的倍數輸出 Fizz，5 的倍數輸出 Buzz，同時是 3 和 5 的倍數輸出 FizzBuzz，其餘輸出數字本身。",
         input_format="一個整數 n", output_format="每行一個結果",
         keypoints=["先判斷 15 的倍數", "迴圈範圍", "輸出格式"],
         tests=["5", "15", "1", "3"], examples=1)
def _(s):
    out = []
    for i in range(1, int(s) + 1):
        out.append("FizzBuzz" if i % 15 == 0 else "Fizz" if i % 3 == 0 else "Buzz" if i % 5 == 0 else str(i))
    return "\n".join(out)


STARTERS = {
    "python": 'import sys\n\n\ndef main():\n    lines = sys.stdin.read().split("\\n")\n    # 在這裡寫你的解法，用 print() 輸出答案\n\n\nmain()\n',
    "javascript": '// 用 readLines() 取得所有輸入行，用 console.log() 輸出答案\nconst lines = readLines()\n\n',
    "java": 'import java.util.*;\nimport java.io.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));\n        // 在這裡寫你的解法\n    }\n}\n',
    "cpp": '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // 在這裡寫你的解法\n    return 0;\n}\n',
}


def build():
    out = []
    for p in PROBLEMS:
        tests = [{"input": t, "output": p["solve"](t + "\n")} for t in p["tests"]]
        for t in tests:
            assert t["output"] is not None, (p["id"], t["input"])
        out.append({
            "id": p["id"], "title": p["title"], "difficulty": p["difficulty"], "tags": p["tags"],
            "description": p["description"], "input_format": p["input_format"], "output_format": p["output_format"],
            "keypoints": p["keypoints"], "examples": tests[:p["examples"]], "tests": tests,
        })
    data = {"starters": STARTERS, "problems": out}
    path = Path(__file__).with_name("coding.json")
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return out


if __name__ == "__main__":
    problems = build()
    print(f"已產生 {len(problems)} 題，共 {sum(len(p['tests']) for p in problems)} 筆測資")
