"""職缺資料：透過 Rust 爬蟲服務讀取 104 職缺、解析貼上的內容，並整理成技能標籤。"""
import re
from dataclasses import asdict, dataclass, field

import httpx

from .db import load_bank

JOB_URL = re.compile(r"^https://(?:www\.|m\.)?104\.com\.tw/job/([A-Za-z0-9]{4,12})(?:[/?#].*)?$")
MAX_TEXT = 6000


class JobError(Exception):
    """可直接顯示給使用者的錯誤訊息。"""


@dataclass
class Job:
    title: str = ""
    company: str = ""
    description: str = ""
    categories: list = field(default_factory=list)
    tags: list = field(default_factory=list)
    source: str = "manual"
    url: str = ""

    def to_dict(self):
        return asdict(self)

    @classmethod
    def from_dict(cls, data):
        known = {k: data.get(k) for k in cls.__dataclass_fields__ if k in data}
        return cls(**known)


def _vocabulary():
    bank = load_bank()
    vocab = {t for q in bank["tech"] for t in q["tags"]}
    vocab |= {t for r in bank["roles"] for t in r["tags"]}
    vocab.discard("通用")
    return vocab, bank["aliases"]


def normalize_tag(raw):
    _, aliases = _vocabulary()
    tag = re.sub(r"\s+", " ", str(raw)).strip().lower()
    return aliases.get(tag, tag)


def normalize_tags(values):
    seen, out = set(), []
    for value in values:
        for part in re.split(r"[,，、/；;\n]+", str(value)):
            tag = normalize_tag(part)
            if tag and len(tag) <= 40 and tag not in seen:
                seen.add(tag)
                out.append(tag)
    return out[:30]


def extract_tags(text):
    """從自由文字找出題庫認得的技能。英文詞要完整比對，避免把 Java 認成 JavaScript。"""
    vocab, aliases = _vocabulary()
    lowered = text.lower()
    found = []
    terms = list(vocab) + list(aliases)
    for term in sorted(terms, key=len, reverse=True):
        if term.isascii():
            pattern = r"(?<![a-z0-9+#.])" + re.escape(term) + r"(?![a-z0-9+#])"
            hit = re.search(pattern, lowered)
        else:
            hit = term in lowered
        if hit:
            found.append(aliases.get(term, term))
    return normalize_tags(found)


def from_text(text, title="", company=""):
    text = (text or "").strip()[:MAX_TEXT]
    if len(text) < 20 and not title:
        raise JobError("職缺內容太短了。請貼上完整的工作內容與條件，或改選一個職位範本。")
    return Job(title=title.strip() or "自訂職缺", company=company.strip(), description=text,
               tags=extract_tags(f"{title}\n{text}"), source="manual")


def from_role(role_id):
    for role in load_bank()["roles"]:
        if role["id"] == role_id:
            return Job(title=role["title"], description=role["summary"], tags=list(role["tags"]), source="role")
    raise JobError("找不到這個職位範本，請重新選擇。")


def from_crawler(payload, url=""):
    """Rust 爬蟲已經把 104 的欄位整理成固定格式，這裡只負責轉成技能標籤。"""
    categories = [str(c) for c in payload.get("categories") or []][:8]
    tools = [str(t) for t in payload.get("tools") or []]
    skills = [str(t) for t in payload.get("skills") or []]
    text = str(payload.get("description") or "").strip()[:MAX_TEXT]
    tags = normalize_tags(tools + skills + extract_tags(" ".join(categories) + "\n" + text))
    return Job(title=str(payload.get("title") or "").strip(), company=str(payload.get("company") or "").strip(),
               description=text, categories=categories, tags=tags, source="104",
               url=str(payload.get("url") or url))


def fetch_104(url, crawler_url, client=None):
    match = JOB_URL.match((url or "").strip())
    if not match:
        raise JobError("請貼上 104 職缺網址，格式像 https://www.104.com.tw/job/8s8u4。")
    job_id = match.group(1)
    http = client or httpx.Client(timeout=httpx.Timeout(15.0, connect=3.0))
    try:
        response = http.get(f"{crawler_url.rstrip('/')}/jobs/104/{job_id}")
    except httpx.HTTPError:
        raise JobError("職缺爬蟲服務沒有回應。你可以把職缺內容直接貼上來繼續。") from None
    finally:
        if client is None:
            http.close()
    if response.status_code != 200:
        try:
            message = response.json().get("message")
        except ValueError:
            message = None
        raise JobError(message or "讀不到這個職缺，請改用「貼上職缺內容」。")
    return from_crawler(response.json(), url=f"https://www.104.com.tw/job/{job_id}")
