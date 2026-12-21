"""面試練習 API。

流程：解析職缺 → 建立面試（抽題）→ 逐題作答（可能追問一次）→ 結束並評分 → 查看評核表。
每個瀏覽器有一個隨機的 owner cookie，只看得到自己的練習紀錄。
"""
import json
import os
import random
import secrets
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import ai, jobs, runner
from .db import connect, init_db, load_bank, load_coding

OWNER_COOKIE = "gp_owner"
MAX_ANSWER = 4000
MAX_CODE = 20_000
CODE_LANGUAGES = ("python", "javascript", "java", "cpp", "csharp", "go")


class Settings:
    def __init__(self):
        root = Path(__file__).resolve().parent.parent
        self.database = os.environ.get("DATABASE_PATH", str(root / "instance" / "interview.db"))
        self.crawler_url = os.environ.get("CRAWLER_URL", "http://127.0.0.1:8081")
        self.frontend_dist = os.environ.get("FRONTEND_DIST", str(root.parent / "frontend" / "dist"))
        self.cookie_secure = os.environ.get("COOKIE_SECURE", "").lower() in ("1", "true")
        self.hr_count = 3
        self.concept_count = 2
        self.tech_count = 2
        self.coding_count = 1


# ---------------------------------------------------------------- 資料模型

class JobIn(BaseModel):
    title: str = Field("", max_length=80)
    company: str = Field("", max_length=80)
    description: str = Field("", max_length=jobs.MAX_TEXT)
    categories: list[str] = Field(default_factory=list, max_length=12)
    tags: list[str] = Field(default_factory=list, max_length=40)
    source: Literal["104", "greenhouse", "lever", "ashby", "jsonld", "manual", "role"] = "manual"
    url: str = Field("", max_length=500)


class ParseIn(BaseModel):
    source: Literal["url", "text", "role"]
    url: str = Field("", max_length=300)
    text: str = Field("", max_length=jobs.MAX_TEXT)
    title: str = Field("", max_length=200)
    company: str = Field("", max_length=200)
    role: str = Field("", max_length=40)


class BoardIn(BaseModel):
    url: str = Field(..., max_length=2000)


class AnswerIn(BaseModel):
    item_id: int
    # 客戶端以為自己在回答哪個階段。重送或連點時，階段對不上就不寫入，避免回答被存到錯的欄位。
    phase: Literal["answer", "followup"] = "answer"
    answer: str = Field("", max_length=MAX_CODE)
    # 程式題：語言與測試結果。程式在使用者的瀏覽器執行，結果由前端回報（練習用途）。
    language: Literal["python", "javascript", "java", "cpp", "csharp", "go"] | None = None
    passed: int | None = Field(None, ge=0, le=100)
    total: int | None = Field(None, ge=0, le=100)


class RunIn(BaseModel):
    problem_id: str = Field(..., max_length=60)
    language: Literal["python", "javascript", "java", "cpp", "csharp", "go"]
    code: str = Field(..., max_length=MAX_CODE)


class CreateIn(BaseModel):
    job: JobIn


# ---------------------------------------------------------------- 共用

def interviewer_for_request():
    return ai.get_interviewer()


def owner(request: Request) -> str:
    return request.state.owner


def require_json(request: Request):
    """跨站表單無法送出 application/json，搭配 SameSite cookie 擋掉 CSRF。"""
    if request.method in ("POST", "DELETE") and "application/json" not in request.headers.get("content-type", ""):
        raise HTTPException(415, "請用 JSON 格式送出資料。")


def item_rows(db, interview_id):
    items = []
    for r in db.execute("SELECT * FROM items WHERE interview_id = ? ORDER BY position", (interview_id,)):
        item = dict(r)
        item["keypoints"] = json.loads(item["keypoints"])
        item["evaluation"] = json.loads(item["evaluation"]) if item["evaluation"] else None
        items.append(item)
    return items


def get_interview(db, interview_id, who):
    row = db.execute("SELECT * FROM interviews WHERE id = ?", (interview_id,)).fetchone()
    if row is None or not secrets.compare_digest(row["owner"], who):
        raise HTTPException(404, "找不到這場面試。")
    return row


def bank_rows(db, kind):
    return [(r["question"], set(json.loads(r["tags"])), json.loads(r["keypoints"]))
            for r in db.execute("SELECT question, tags, keypoints FROM questions WHERE kind = ?", (kind,))]


def pick_by_tags(rows, wanted, count, taken):
    """技能重疊越多越優先，同分隨機；不足時用通用題補齊，再不足就隨機抽。"""
    matched = sorted(((len(tags & wanted) + random.random(), q, k) for q, tags, k in rows if tags & wanted),
                     reverse=True)
    general = [(0, q, k) for q, tags, k in rows if "通用" in tags]
    rest = [(0, q, k) for q, tags, k in rows]
    random.shuffle(general)
    random.shuffle(rest)
    out = []
    for _, question, keypoints in matched + general + rest:
        if len(out) >= count:
            break
        if question not in taken:
            taken.add(question)
            out.append({"question": question, "keypoints": keypoints})
    return out


def pick_questions(db, job, interviewer, hr_count, concept_count, tech_count, coding_count=0):
    """人資題 → 概念題（計算機基礎）→ 技術題（職缺技能）→ 程式題（手寫程式）。"""
    hr_pool = [dict(r) for r in db.execute("SELECT question, keypoints FROM questions WHERE kind = 'hr'")]
    hr = [{"kind": "hr", "question": q["question"], "keypoints": json.loads(q["keypoints"])}
          for q in random.sample(hr_pool, min(hr_count, len(hr_pool)))]
    if job.get("company") and hr:
        hr[-1] = {"kind": "hr", "question": f"你為什麼想加入{job['company']}？你對我們有哪些了解？",
                  "keypoints": ["對公司產品的認識", "與自身經歷的連結", "想貢獻的地方"]}

    wanted = {t.lower() for t in job.get("tags") or []}
    taken = {q["question"] for q in hr}
    concept = [{"kind": "concept", **q} for q in pick_by_tags(bank_rows(db, "concept"), wanted, concept_count, taken)]

    tech = [{"kind": "tech", **q} for q in (interviewer.tailor_questions(job, tech_count) or [])]
    taken |= {q["question"] for q in tech}
    tech += [{"kind": "tech", **q} for q in pick_by_tags(bank_rows(db, "tech"), wanted, tech_count - len(tech), taken)]
    problems = load_coding()["problems"]
    coding = [{"kind": "coding", "question": p["title"], "keypoints": p["keypoints"], "problem_id": p["id"]}
              for p in random.sample(problems, min(coding_count, len(problems)))]
    return hr + concept + tech + coding


def public_problem(problem_id):
    coding = load_coding()
    p = coding["by_id"].get(problem_id)
    if not p:
        return None
    return {k: p[k] for k in ("id", "title", "difficulty", "tags", "description", "input_format", "output_format",
                              "examples", "tests")} | {"starters": coding["starters"]}


def public_item(item, with_eval=False):
    out = {"id": item["id"], "kind": item["kind"], "question": item["question"],
           "answered": item["answer"] is not None,
           "followup": item["followup_q"] if item["followup_q"] and item["followup_a"] is None else None}
    if item["kind"] == "coding":
        out["problem"] = public_problem(item.get("problem_id"))
    if with_eval:
        out.update(keypoints=item["keypoints"], answer=item["answer"], followup_q=item["followup_q"],
                   followup_a=item["followup_a"], evaluation=item["evaluation"],
                   language=item.get("language"), passed=item.get("passed"), total=item.get("total"))
    return out


# ---------------------------------------------------------------- 應用程式

def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    init_db(settings.database)
    app = FastAPI(title="GraProject 面試練習 API", version="2.0.0", docs_url="/api/docs",
                  openapi_url="/api/openapi.json", redoc_url=None)
    app.state.settings = settings

    def database():
        with connect(settings.database) as db:
            yield db

    @app.middleware("http")
    async def owner_cookie(request: Request, call_next):
        value = request.cookies.get(OWNER_COOKIE, "")
        fresh = not (16 <= len(value) <= 64 and value.replace("-", "").replace("_", "").isalnum())
        request.state.owner = secrets.token_urlsafe(18) if fresh else value
        response = await call_next(request)
        if fresh:
            response.set_cookie(OWNER_COOKIE, request.state.owner, max_age=60 * 60 * 24 * 180, httponly=True,
                                samesite="lax", secure=settings.cookie_secure, path="/")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        return response

    deps = [Depends(require_json)]

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/api/meta")
    def meta(interviewer=Depends(interviewer_for_request)):
        return {"mode": interviewer.name, "roles": load_bank()["roles"], "dimensions": ai.DIMENSIONS,
                "jdoodle": runner.configured()}

    @app.post("/api/run", dependencies=deps)
    def run_code(body: RunIn):
        problem = load_coding()["by_id"].get(body.problem_id)
        if problem is None:
            raise HTTPException(404, "找不到這道程式題。")
        try:
            return {"results": runner.run_tests(body.language, body.code, problem["tests"])}
        except runner.RunError as exc:
            raise HTTPException(422, str(exc)) from None

    @app.post("/api/jobs/parse", dependencies=deps)
    def parse_job(body: ParseIn):
        try:
            if body.source == "url":
                job = jobs.fetch_url(body.url, settings.crawler_url)
            elif body.source == "text":
                job = jobs.from_text(body.text, body.title, body.company, body.url)
            else:
                job = jobs.from_role(body.role)
        except jobs.JobError as exc:
            raise HTTPException(422, str(exc)) from None
        return job.to_dict()

    @app.post("/api/boards", dependencies=deps)
    def list_board(body: BoardIn):
        try:
            return {"jobs": jobs.list_board(body.url, settings.crawler_url)}
        except jobs.JobError as exc:
            raise HTTPException(422, str(exc)) from None

    @app.post("/api/interviews", status_code=201, dependencies=deps)
    def create_interview(body: CreateIn, who: str = Depends(owner), db=Depends(database),
                         interviewer=Depends(interviewer_for_request)):
        data = body.job
        job = jobs.Job(
            title=data.title.strip() or "資訊職缺", company=data.company.strip(),
            description=data.description.strip(), categories=data.categories[:8],
            tags=jobs.normalize_tags(data.tags), source=data.source,
            url=data.url if data.url.startswith(("https://", "http://")) else "",
        ).to_dict()
        questions = pick_questions(db, job, interviewer, settings.hr_count, settings.concept_count,
                                   settings.tech_count, settings.coding_count)
        interview_id = secrets.token_urlsafe(9)
        db.execute("INSERT INTO interviews (id, owner, job, mode) VALUES (?, ?, ?, ?)",
                   (interview_id, who, json.dumps(job, ensure_ascii=False), interviewer.name))
        db.executemany(
            "INSERT INTO items (interview_id, position, kind, question, keypoints, problem_id) VALUES (?, ?, ?, ?, ?, ?)",
            [(interview_id, i, q["kind"], q["question"], json.dumps(q["keypoints"], ensure_ascii=False),
              q.get("problem_id")) for i, q in enumerate(questions)],
        )
        return {"id": interview_id}

    @app.get("/api/interviews")
    def list_interviews(who: str = Depends(owner), db=Depends(database)):
        rows = db.execute("SELECT id, created_at, job, status, overall, mode FROM interviews WHERE owner = ? "
                          "ORDER BY created_at DESC LIMIT 50", (who,)).fetchall()
        return [{**dict(r), "job": json.loads(r["job"])} for r in rows]

    @app.get("/api/interviews/{interview_id}")
    def interview_detail(interview_id: str, who: str = Depends(owner), db=Depends(database)):
        row = get_interview(db, interview_id, who)
        done = row["status"] == "done"
        out = {"id": row["id"], "created_at": row["created_at"], "status": row["status"], "mode": row["mode"],
               "job": json.loads(row["job"]),
               "items": [public_item(it, with_eval=done) for it in item_rows(db, interview_id)]}
        if done:
            out.update(overall=row["overall"], summary=json.loads(row["summary"]))
        return out

    @app.post("/api/interviews/{interview_id}/answers", dependencies=deps)
    def answer(interview_id: str, body: AnswerIn, who: str = Depends(owner), db=Depends(database),
               interviewer=Depends(interviewer_for_request)):
        row = get_interview(db, interview_id, who)
        if row["status"] != "active":
            raise HTTPException(409, "這場面試已經交卷了。")
        item = db.execute("SELECT * FROM items WHERE id = ? AND interview_id = ?",
                          (body.item_id, interview_id)).fetchone()
        if item is None:
            raise HTTPException(404, "找不到這一題。")
        if item["kind"] == "coding":
            if item["answer"] is not None:
                return {"followup": None, "duplicate": True}
            problem = load_coding()["by_id"].get(item["problem_id"]) or {"tests": []}
            total = min(body.total or 0, len(problem["tests"]))
            passed = min(body.passed or 0, total)
            db.execute("UPDATE items SET answer = ?, language = ?, passed = ?, total = ? WHERE id = ? AND answer IS NULL",
                       (body.answer[:MAX_CODE], body.language, passed, total, item["id"]))
            return {"followup": None}
        text = body.answer.strip()[:MAX_ANSWER]
        # 條件式更新：只有欄位還是空的才寫入，同一份回答重送也只會存一次
        if body.phase == "answer":
            if item["answer"] is not None:
                return {"followup": item["followup_q"] if item["followup_a"] is None else None, "duplicate": True}
            follow = interviewer.follow_up(item["question"], text, json.loads(row["job"])) if text else None
            cur = db.execute("UPDATE items SET answer = ?, followup_q = ? WHERE id = ? AND answer IS NULL",
                             (text, follow, item["id"]))
            if cur.rowcount == 0:  # 另一個請求剛好先寫入
                latest = db.execute("SELECT followup_q FROM items WHERE id = ?", (item["id"],)).fetchone()
                return {"followup": latest["followup_q"], "duplicate": True}
            return {"followup": follow}
        if not item["followup_q"] or item["followup_a"] is not None:
            return {"followup": None, "duplicate": True}
        db.execute("UPDATE items SET followup_a = ? WHERE id = ? AND followup_a IS NULL", (text, item["id"]))
        return {"followup": None}

    @app.post("/api/interviews/{interview_id}/finish", dependencies=deps)
    def finish(interview_id: str, who: str = Depends(owner), db=Depends(database),
               interviewer=Depends(interviewer_for_request)):
        row = get_interview(db, interview_id, who)
        if row["status"] == "done":
            return {"id": interview_id, "status": "done"}
        # 搶鎖：只有把狀態從 active 改成 scoring 的那個請求負責評分，重複交卷不會評兩次。
        # 若評分途中服務當掉，兩分鐘後允許重新搶鎖，避免永遠卡在評分中。
        claimed = db.execute(
            "UPDATE interviews SET status = 'scoring', scoring_at = datetime('now') WHERE id = ? AND "
            "(status = 'active' OR (status = 'scoring' AND scoring_at < datetime('now', '-2 minutes')))",
            (interview_id,)).rowcount
        db.commit()
        if not claimed:
            raise HTTPException(409, "評分進行中，請稍候幾秒再重新整理。")
        try:
            items = item_rows(db, interview_id)
            result = interviewer.evaluate(json.loads(row["job"]), items)
            if len(result["items"]) != len(items):
                raise ValueError("evaluation is missing items")
        except Exception:
            db.execute("UPDATE interviews SET status = 'active' WHERE id = ?", (interview_id,))
            db.commit()
            raise HTTPException(503, "評分失敗了，你的回答都還在。請再按一次「重新評分」。") from None
        mode = "offline" if result.get("degraded") else interviewer.name
        summary = {"summary": result["summary"], "next_steps": result["next_steps"],
                   "degraded": bool(result.get("degraded"))}
        for item, evaluation in zip(items, result["items"]):
            db.execute("UPDATE items SET evaluation = ? WHERE id = ?",
                       (json.dumps(evaluation, ensure_ascii=False), item["id"]))
        db.execute("UPDATE interviews SET status = 'done', overall = ?, summary = ?, mode = ? WHERE id = ?",
                   (result["overall"], json.dumps(summary, ensure_ascii=False), mode, interview_id))
        return {"id": interview_id, "status": "done"}

    @app.delete("/api/interviews/{interview_id}", status_code=204, dependencies=deps)
    def delete(interview_id: str, who: str = Depends(owner), db=Depends(database)):
        get_interview(db, interview_id, who)
        db.execute("DELETE FROM interviews WHERE id = ?", (interview_id,))
        return Response(status_code=204)

    @app.exception_handler(HTTPException)
    async def http_error(_request, exc: HTTPException):
        return JSONResponse({"message": exc.detail}, status_code=exc.status_code)

    # 前端打包後的檔案（正式環境由同一個服務提供）
    dist = Path(settings.frontend_dist)
    if (dist / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/"):
                raise HTTPException(404, "找不到這個 API。")
            target = (dist / path).resolve()
            if path and target.is_file() and dist.resolve() in target.parents:
                return FileResponse(target)
            return FileResponse(dist / "index.html")

    return app


app = create_app()
