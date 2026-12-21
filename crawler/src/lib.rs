//! 職缺爬蟲服務：把各種來源的職缺整理成同一種格式交給面試 API。
//!
//! | 來源 | 讀法 |
//! | --- | --- |
//! | 104 人力銀行 | 職缺頁背後的 JSON（`/api/jobs/{id}`，舊版 `/job/ajax/content/{id}` 為備援） |
//! | Greenhouse / Lever / Ashby | 各招募系統公開的職缺 API |
//! | 其他公司官網、求職平台 | 頁面裡的 schema.org `JobPosting`（JSON-LD，Google 求職搜尋使用的格式） |
//!
//! 所有對外請求都經過 [`safe_fetch`]，防止爬蟲被拿來存取內部網路（SSRF）。
//! 104 等網站的機器人防護擋下請求時，本服務不會嘗試繞過，而是回報錯誤讓使用者改用其他方式。

pub mod extract;
pub mod safe_fetch;
pub mod sources;

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

pub use safe_fetch::{Fetcher, SafeFetcher};
use sources::{Board, Posting};

const CACHE_TTL: Duration = Duration::from_secs(600);
const CACHE_LIMIT: usize = 500;

/// 交給 API 的統一職缺格式。所有文字欄位都已轉成純文字並清除隱藏字元。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Job {
    pub id: String,
    pub url: String,
    pub source: String,
    pub title: String,
    pub company: String,
    pub location: String,
    pub description: String,
    pub categories: Vec<String>,
    pub tools: Vec<String>,
    pub skills: Vec<String>,
}

/// 公司職缺板上的一筆職缺。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BoardJob {
    pub title: String,
    pub url: String,
    pub location: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum CrawlError {
    InvalidId,
    InvalidUrl,
    Blocked,
    Closed,
    NoJobData,
    UnsupportedBoard,
    TooLarge,
    Upstream(u16),
    Unreachable,
    Format,
}

impl CrawlError {
    fn status(&self) -> StatusCode {
        match self {
            CrawlError::InvalidId | CrawlError::InvalidUrl | CrawlError::Blocked => {
                StatusCode::BAD_REQUEST
            }
            CrawlError::Closed => StatusCode::NOT_FOUND,
            CrawlError::NoJobData | CrawlError::UnsupportedBoard => {
                StatusCode::UNPROCESSABLE_ENTITY
            }
            CrawlError::TooLarge | CrawlError::Upstream(_) | CrawlError::Format => {
                StatusCode::BAD_GATEWAY
            }
            CrawlError::Unreachable => StatusCode::GATEWAY_TIMEOUT,
        }
    }

    pub fn message(&self) -> String {
        match self {
            CrawlError::InvalidId => "職缺代碼格式不對，請確認網址是 104 的職缺頁。".into(),
            CrawlError::InvalidUrl => "網址格式不正確，請貼上完整的職缺網址（https:// 開頭）。".into(),
            CrawlError::Blocked => "這個網址不能讀取。只接受公開網站的 http 或 https 網址。".into(),
            CrawlError::Closed => "找不到這個職缺，可能已經關閉。".into(),
            CrawlError::NoJobData => "這個頁面沒有標準化的職缺資料。請用書籤小工具從瀏覽器帶入，或改貼職缺內容。".into(),
            CrawlError::UnsupportedBoard => "目前只能列出 Greenhouse、Lever、Ashby 的職缺板。其他公司請直接貼單一職缺網址。".into(),
            CrawlError::TooLarge => "這個頁面太大了，無法讀取。".into(),
            CrawlError::Upstream(code) => format!(
                "對方網站拒絕了這次讀取（狀態碼 {code}），可能有機器人防護。請用書籤小工具從瀏覽器帶入，或貼上職缺內容。"
            ),
            CrawlError::Unreachable => "暫時連不到這個網站。你可以把職缺內容直接貼上來繼續。".into(),
            CrawlError::Format => "對方回傳的資料格式看不懂，可能改版了。請改貼職缺內容。".into(),
        }
    }
}

impl IntoResponse for CrawlError {
    fn into_response(self) -> Response {
        (self.status(), Json(json!({ "message": self.message() }))).into_response()
    }
}

/// 104 職缺代碼：4 到 12 個英數字。
pub fn valid_id(id: &str) -> bool {
    (4..=12).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub struct AppState<F> {
    fetcher: F,
    base_104: Url,
    cache: Mutex<HashMap<String, (Instant, Job)>>,
}

impl<F: Fetcher> AppState<F> {
    pub fn new(fetcher: F, base_104: &str) -> Arc<Self> {
        let base_104 = Url::parse(base_104).expect("104 base URL is valid");
        Arc::new(Self {
            fetcher,
            base_104,
            cache: Mutex::new(HashMap::new()),
        })
    }

    fn cached(&self, key: &str) -> Option<Job> {
        let cache = self.cache.lock().ok()?;
        cache
            .get(key)
            .filter(|(at, _)| at.elapsed() < CACHE_TTL)
            .map(|(_, job)| job.clone())
    }

    fn remember(&self, key: String, job: &Job) {
        if let Ok(mut cache) = self.cache.lock() {
            cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
            if cache.len() < CACHE_LIMIT {
                cache.insert(key, (Instant::now(), job.clone()));
            }
        }
    }

    async fn json(&self, url: &Url) -> Result<Value, CrawlError> {
        let body = self.fetcher.get(url, "application/json").await?;
        serde_json::from_str(&body).map_err(|_| CrawlError::Format)
    }

    async fn job_104(&self, id: &str) -> Result<Job, CrawlError> {
        let mut last = CrawlError::Format;
        for path in ["api/jobs/", "job/ajax/content/"] {
            let url = self
                .base_104
                .join(&format!("{path}{id}"))
                .map_err(|_| CrawlError::InvalidId)?;
            match self.json(&url).await {
                Ok(v) if v.pointer("/data/header").is_some() => return extract::parse_104(id, &v),
                Ok(_) => last = CrawlError::Format,
                Err(CrawlError::Unreachable) => return Err(CrawlError::Unreachable),
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    pub async fn job_by_id(&self, id: &str) -> Result<Job, CrawlError> {
        if !valid_id(id) {
            return Err(CrawlError::InvalidId);
        }
        let key = format!("104:{id}");
        if let Some(job) = self.cached(&key) {
            return Ok(job);
        }
        let job = self.job_104(id).await?;
        self.remember(key, &job);
        Ok(job)
    }

    pub async fn job_by_url(&self, raw: &str) -> Result<Job, CrawlError> {
        let url = sources::parse_user_url(raw)?;
        self.fetcher.check(&url)?;
        let posting = sources::detect_posting(&url);
        let key = format!("{posting:?}");
        if let Some(job) = self.cached(&key) {
            return Ok(job);
        }
        let mut job = match &posting {
            Posting::Job104(id) => self.job_104(id).await?,
            Posting::Greenhouse { token, id } => extract::parse_greenhouse(
                token,
                &self.json(&sources::greenhouse_job_api(token, id)).await?,
            )?,
            Posting::Lever { company, id } => extract::parse_lever(
                company,
                &self.json(&sources::lever_job_api(company, id)).await?,
            )?,
            Posting::Ashby { org, id } => {
                extract::parse_ashby(org, id, &self.json(&sources::ashby_board_api(org)).await?)?
            }
            Posting::Page(page) => {
                let html = self
                    .fetcher
                    .get(page, "text/html,application/xhtml+xml")
                    .await?;
                extract::parse_jsonld(&html, page)?
            }
        };
        let link_ok = Url::parse(&job.url).is_ok_and(|u| matches!(u.scheme(), "https" | "http"));
        if !link_ok {
            job.url = url.to_string();
        }
        self.remember(key, &job);
        Ok(job)
    }

    pub async fn board(&self, raw: &str) -> Result<Vec<BoardJob>, CrawlError> {
        let url = sources::parse_user_url(raw)?;
        self.fetcher.check(&url)?;
        match sources::detect_board(&url).ok_or(CrawlError::UnsupportedBoard)? {
            Board::Greenhouse(t) => {
                extract::board_greenhouse(&self.json(&sources::greenhouse_board_api(&t)).await?)
            }
            Board::Lever(c) => {
                extract::board_lever(&self.json(&sources::lever_board_api(&c)).await?)
            }
            Board::Ashby(o) => {
                extract::board_ashby(&self.json(&sources::ashby_board_api(&o)).await?)
            }
        }
    }
}

#[derive(Deserialize)]
struct UrlQuery {
    url: String,
}

fn log<T>(what: &str, result: &Result<T, CrawlError>) {
    match result {
        Ok(_) => tracing::info!(what, "ok"),
        Err(err) => tracing::warn!(what, ?err, "failed"),
    }
}

async fn job_104_handler<F: Fetcher>(
    State(s): State<Arc<AppState<F>>>,
    Path(id): Path<String>,
) -> Result<Json<Job>, CrawlError> {
    let result = s.job_by_id(&id).await;
    log("job_104", &result);
    result.map(Json)
}

async fn job_url_handler<F: Fetcher>(
    State(s): State<Arc<AppState<F>>>,
    Query(q): Query<UrlQuery>,
) -> Result<Json<Job>, CrawlError> {
    let result = s.job_by_url(&q.url).await;
    log("job_url", &result);
    result.map(Json)
}

async fn board_handler<F: Fetcher>(
    State(s): State<Arc<AppState<F>>>,
    Query(q): Query<UrlQuery>,
) -> Result<Json<Vec<BoardJob>>, CrawlError> {
    let result = s.board(&q.url).await;
    log("board", &result);
    result.map(Json)
}

pub fn router<F: Fetcher>(state: Arc<AppState<F>>) -> Router {
    Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/jobs/104/{id}", get(job_104_handler::<F>))
        .route("/jobs", get(job_url_handler::<F>))
        .route("/boards", get(board_handler::<F>))
        .with_state(state)
}
