//! 104 職缺爬蟲服務。
//!
//! 104 的職缺頁由前端 JavaScript 產生，直接抓 HTML 拿不到欄位，
//! 所以這裡改讀職缺頁背後的 JSON，再整理成固定格式交給 API。
//! 2026-12 實測：職缺頁改打 `/api/jobs/{id}`，舊的 `/job/ajax/content/{id}` 仍保留為備援；
//! 兩者都在 Cloudflare 機器人防護後面，伺服器端請求可能拿到 403。
//! 本服務不嘗試繞過防護，403 時由前端引導使用者改貼職缺內容。
//! 同一個職缺十分鐘內只抓一次，避免重複請求 104。

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const CACHE_TTL: Duration = Duration::from_secs(600);
const CACHE_LIMIT: usize = 500;
const MAX_TEXT: usize = 6000;
/// 依序嘗試的 104 JSON 端點。
const ENDPOINTS: [&str; 2] = ["/api/jobs/{id}", "/job/ajax/content/{id}"];
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                          (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/// 交給 API 的統一職缺格式。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Job {
    pub id: String,
    pub url: String,
    pub title: String,
    pub company: String,
    pub description: String,
    pub categories: Vec<String>,
    pub tools: Vec<String>,
    pub skills: Vec<String>,
}

#[derive(Debug, PartialEq)]
pub enum CrawlError {
    InvalidId,
    Closed,
    Upstream(u16),
    Unreachable,
    Format,
}

impl CrawlError {
    fn status(&self) -> StatusCode {
        match self {
            CrawlError::InvalidId => StatusCode::BAD_REQUEST,
            CrawlError::Closed => StatusCode::NOT_FOUND,
            CrawlError::Upstream(_) | CrawlError::Format => StatusCode::BAD_GATEWAY,
            CrawlError::Unreachable => StatusCode::GATEWAY_TIMEOUT,
        }
    }

    pub fn message(&self) -> String {
        match self {
            CrawlError::InvalidId => "職缺代碼格式不對，請確認網址是 104 的職缺頁。".into(),
            CrawlError::Closed => "104 找不到這個職缺，可能已經關閉。".into(),
            CrawlError::Upstream(code) => {
                format!("104 拒絕了這次讀取（狀態碼 {code}）。請改用「貼上職缺內容」。")
            }
            CrawlError::Unreachable => "暫時連不到 104。你可以把職缺內容直接貼上來繼續。".into(),
            CrawlError::Format => "104 回傳的格式看不懂，可能改版了。請改用「貼上職缺內容」。".into(),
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

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().trim().to_string()
}

fn descriptions(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.get("description").or_else(|| item.get("name")))
                .map(text)
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn truncate(s: String, max_chars: usize) -> String {
    match s.char_indices().nth(max_chars) {
        Some((idx, _)) => s[..idx].to_string(),
        None => s,
    }
}

/// 把 104 的原始 JSON 轉成 [`Job`]。純函式，方便用固定資料測試。
pub fn parse_job(id: &str, payload: &Value) -> Result<Job, CrawlError> {
    let data = payload.get("data").ok_or(CrawlError::Format)?;
    let header = data.get("header").filter(|h| h.is_object()).ok_or(CrawlError::Closed)?;
    let title = text(&header["jobName"]);
    if title.is_empty() {
        return Err(CrawlError::Closed);
    }
    let detail = &data["jobDetail"];
    let condition = &data["condition"];
    let description = [text(&detail["jobDescription"]), text(&condition["other"])]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n");
    Ok(Job {
        id: id.to_string(),
        url: format!("https://www.104.com.tw/job/{id}"),
        title,
        company: text(&header["custName"]),
        description: truncate(description, MAX_TEXT),
        categories: descriptions(&detail["jobCategory"]),
        tools: descriptions(&condition["specialty"]),
        skills: descriptions(&condition["skill"]),
    })
}

/// 取得職缺原始 JSON 的來源。正式環境連 104，測試時換成固定資料。
pub trait Source: Send + Sync + 'static {
    fn fetch(&self, id: &str) -> impl std::future::Future<Output = Result<Value, CrawlError>> + Send;
}

pub struct Http104 {
    client: reqwest::Client,
    base: String,
}

impl Http104 {
    pub fn new(base: impl Into<String>) -> Self {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("HTTP client configuration is valid");
        Self { client, base: base.into() }
    }
}

impl Http104 {
    async fn fetch_path(&self, path: &str, id: &str) -> Result<Value, CrawlError> {
        let response = self
            .client
            .get(format!("{}{}", self.base, path.replace("{id}", id)))
            .header("Referer", format!("https://www.104.com.tw/job/{id}"))
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|_| CrawlError::Unreachable)?;
        let status = response.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            return Err(CrawlError::Closed);
        }
        if !status.is_success() {
            return Err(CrawlError::Upstream(status.as_u16()));
        }
        response.json().await.map_err(|_| CrawlError::Format)
    }
}

impl Source for Http104 {
    async fn fetch(&self, id: &str) -> Result<Value, CrawlError> {
        let mut last = CrawlError::Format;
        for path in ENDPOINTS {
            match self.fetch_path(path, id).await {
                Ok(value) if value.pointer("/data/header").is_some() => return Ok(value),
                Ok(_) => last = CrawlError::Format,
                Err(CrawlError::Unreachable) => return Err(CrawlError::Unreachable),
                Err(err) => last = err,
            }
        }
        Err(last)
    }
}

pub struct AppState<S> {
    source: S,
    cache: Mutex<HashMap<String, (Instant, Job)>>,
}

impl<S: Source> AppState<S> {
    pub fn new(source: S) -> Arc<Self> {
        Arc::new(Self { source, cache: Mutex::new(HashMap::new()) })
    }

    fn cached(&self, id: &str) -> Option<Job> {
        let cache = self.cache.lock().ok()?;
        cache.get(id).filter(|(at, _)| at.elapsed() < CACHE_TTL).map(|(_, job)| job.clone())
    }

    fn remember(&self, job: &Job) {
        if let Ok(mut cache) = self.cache.lock() {
            cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
            if cache.len() < CACHE_LIMIT {
                cache.insert(job.id.clone(), (Instant::now(), job.clone()));
            }
        }
    }

    pub async fn job(&self, id: &str) -> Result<Job, CrawlError> {
        if !valid_id(id) {
            return Err(CrawlError::InvalidId);
        }
        if let Some(job) = self.cached(id) {
            return Ok(job);
        }
        let payload = self.source.fetch(id).await?;
        let job = parse_job(id, &payload)?;
        self.remember(&job);
        Ok(job)
    }
}

async fn job_handler<S: Source>(
    State(state): State<Arc<AppState<S>>>,
    Path(id): Path<String>,
) -> Result<Json<Job>, CrawlError> {
    let result = state.job(&id).await;
    match &result {
        Ok(_) => tracing::info!(job = %id, "fetched"),
        Err(err) => tracing::warn!(job = %id, ?err, "fetch failed"),
    }
    result.map(Json)
}

pub fn router<S: Source>(state: Arc<AppState<S>>) -> Router {
    Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/jobs/104/{id}", get(job_handler::<S>))
        .with_state(state)
}
