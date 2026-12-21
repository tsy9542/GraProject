"""SQLite 資料層：題庫、面試紀錄與每題作答都存在同一個檔案。"""
import json
import sqlite3
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

DATA_FILE = Path(__file__).with_name("data") / "questions.json"

SCHEMA = """
CREATE TABLE IF NOT EXISTS questions (
    id        INTEGER PRIMARY KEY,
    kind      TEXT NOT NULL CHECK (kind IN ('hr', 'concept', 'tech')),
    question  TEXT NOT NULL UNIQUE,
    tags      TEXT NOT NULL DEFAULT '[]',
    keypoints TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS interviews (
    id         TEXT PRIMARY KEY,
    owner      TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    job        TEXT NOT NULL,
    mode       TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'active',
    overall    INTEGER,
    summary    TEXT,
    scoring_at TEXT
);
CREATE TABLE IF NOT EXISTS items (
    id           INTEGER PRIMARY KEY,
    interview_id TEXT NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
    position     INTEGER NOT NULL,
    kind         TEXT NOT NULL,
    question     TEXT NOT NULL,
    keypoints    TEXT NOT NULL DEFAULT '[]',
    answer       TEXT,
    followup_q   TEXT,
    followup_a   TEXT,
    evaluation   TEXT,
    problem_id   TEXT,
    language     TEXT,
    passed       INTEGER,
    total        INTEGER,
    UNIQUE (interview_id, position)
);
CREATE INDEX IF NOT EXISTS idx_items_interview ON items(interview_id);
CREATE INDEX IF NOT EXISTS idx_interviews_owner ON interviews(owner, created_at);
"""


@lru_cache(maxsize=1)
def load_bank():
    with DATA_FILE.open(encoding="utf-8") as fh:
        return json.load(fh)


@lru_cache(maxsize=1)
def load_coding():
    """程式題由 build_coding.py 依參考解答產生，題目與測資都放在 coding.json。"""
    with DATA_FILE.with_name("coding.json").open(encoding="utf-8") as fh:
        data = json.load(fh)
    data["by_id"] = {p["id"]: p for p in data["problems"]}
    return data


@contextmanager
def connect(path):
    # FastAPI 可能在不同的執行緒建立與使用同一個請求的連線；每個請求各自一條連線、依序使用，
    # 所以關閉同執行緒檢查是安全的。timeout 讓同時寫入時等待鎖，而不是立刻報錯。
    db = sqlite3.connect(path, check_same_thread=False, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def init_db(path):
    """建立資料表，並把 repo 內的題庫同步進去（只新增，不覆蓋）。"""
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bank = load_bank()
    with connect(path) as db:
        db.execute("PRAGMA journal_mode = WAL")
        # 題庫表完全由 questions.json 產生；舊版只允許 hr/tech，直接重建即可（面試紀錄另存在 items）
        old = db.execute("SELECT sql FROM sqlite_master WHERE name = 'questions'").fetchone()
        if old and "'concept'" not in old["sql"]:
            db.execute("DROP TABLE questions")
        db.executescript(SCHEMA)
        columns = {r["name"] for r in db.execute("PRAGMA table_info(interviews)")}
        if "scoring_at" not in columns:  # 舊資料庫升級
            db.execute("ALTER TABLE interviews ADD COLUMN scoring_at TEXT")
        item_columns = {r["name"] for r in db.execute("PRAGMA table_info(items)")}
        for name, kind in (("problem_id", "TEXT"), ("language", "TEXT"), ("passed", "INTEGER"), ("total", "INTEGER")):
            if name not in item_columns:
                db.execute(f"ALTER TABLE items ADD COLUMN {name} {kind}")
        rows = [("hr", q["q"], "[]", json.dumps(q["keypoints"], ensure_ascii=False)) for q in bank["hr"]]
        rows += [
            (kind, q["q"], json.dumps(q["tags"], ensure_ascii=False), json.dumps(q["keypoints"], ensure_ascii=False))
            for kind in ("concept", "tech") for q in bank[kind]
        ]
        db.executemany(
            "INSERT OR IGNORE INTO questions (kind, question, tags, keypoints) VALUES (?, ?, ?, ?)", rows
        )
