"""職缺資料：透過 Rust 爬蟲服務讀取 104 職缺、解析貼上的內容，並整理成技能標籤。"""
import re
from dataclasses import asdict, dataclass, field

import httpx

from .db import load_bank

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


def from_text(text, title="", company="", url=""):
    text = (text or "").strip()[:MAX_TEXT]
    if len(text) < 20 and not title:
        raise JobError("職缺內容太短了。請貼上完整的工作內容與條件，或改選一個職位範本。")
    url = url.strip()
    return Job(title=title.strip()[:80] or "自訂職缺", company=company.strip()[:80], description=text,
               tags=extract_tags(f"{title}\n{text}"), source="manual",
               url=url[:500] if url.startswith(("https://", "http://")) else "")


def from_role(role_id):
    for role in load_bank()["roles"]:
        if role["id"] == role_id:
            return Job(title=role["title"], description=role["summary"], tags=list(role["tags"]), source="role")
    raise JobError("找不到這個職位範本，請重新選擇。")


SOURCES = {"104", "greenhouse", "lever", "ashby", "jsonld"}


def from_crawler(payload, url=""):
    """Rust 爬蟲已經把各來源整理成固定格式並轉成純文字，這裡只負責轉成技能標籤。"""
    categories = [str(c) for c in payload.get("categories") or []][:8]
    tools = [str(t) for t in payload.get("tools") or []]
    skills = [str(t) for t in payload.get("skills") or []]
    text = str(payload.get("description") or "").strip()[:MAX_TEXT]
    tags = normalize_tags(tools + skills + extract_tags(" ".join(categories) + "\n" + text))
    link = str(payload.get("url") or url)
    source = str(payload.get("source") or "104")
    return Job(title=str(payload.get("title") or "").strip()[:80], company=str(payload.get("company") or "").strip()[:80],
               description=text, categories=categories, tags=tags,
               source=source if source in SOURCES else "jsonld",
               url=link if link.startswith(("https://", "http://")) else "")


def _crawler_get(crawler_url, path, params, client):
    http = client or httpx.Client(timeout=httpx.Timeout(20.0, connect=3.0))
    try:
        response = http.get(f"{crawler_url.rstrip('/')}{path}", params=params)
    except httpx.HTTPError:
        raise JobError("職缺爬蟲服務沒有回應。你可以把職缺內容直接貼上來繼續。") from None
    finally:
        if client is None:
            http.close()
    try:
        data = response.json()
    except ValueError:
        data = None
    if response.status_code != 200:
        message = data.get("message") if isinstance(data, dict) else None
        raise JobError(str(message)[:200] if message else "讀不到這個職缺，請改用「貼上職缺內容」。")
    return data


def check_user_url(url):
    url = (url or "").strip()
    if not url or len(url) > 2000:
        raise JobError("請貼上完整的職缺網址。")
    if "://" in url and not url.lower().startswith(("https://", "http://")):
        raise JobError("只接受 http 或 https 開頭的網址。")
    return url


def fetch_url(url, crawler_url, client=None):
    """任何職缺網址（104、Greenhouse、Lever、Ashby、公司官網）都交給 Rust 爬蟲判斷與讀取。"""
    payload = _crawler_get(crawler_url, "/jobs", {"url": check_user_url(url)}, client)
    if not isinstance(payload, dict):
        raise JobError("爬蟲回傳的資料格式不正確。")
    return from_crawler(payload)


def list_board(url, crawler_url, client=None):
    rows = _crawler_get(crawler_url, "/boards", {"url": check_user_url(url)}, client)
    if not isinstance(rows, list):
        raise JobError("爬蟲回傳的資料格式不正確。")
    out = []
    for r in rows[:200]:
        link = str(r.get("url", "")) if isinstance(r, dict) else ""
        if link.startswith("https://"):
            out.append({"title": str(r.get("title", ""))[:120], "url": link[:500],
                        "location": str(r.get("location", ""))[:60]})
    return out
