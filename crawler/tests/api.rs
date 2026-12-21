use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use job_crawler::{
    extract::parse_104, router, valid_id, AppState, BoardJob, CrawlError, Fetcher, Job,
};
use serde_json::{json, Value};
use tower::ServiceExt;
use url::Url;

const JOB_104: &str = include_str!("fixtures/job_104.json");

/// 不連網路：依網址回傳固定資料，並記下被請求過的網址。
#[derive(Default)]
struct Fixtures {
    pages: HashMap<String, Result<String, CrawlError>>,
    seen: Arc<Mutex<Vec<String>>>,
}

impl Fixtures {
    fn with(mut self, url: &str, body: &str) -> Self {
        self.pages.insert(url.into(), Ok(body.into()));
        self
    }
    fn failing(mut self, url: &str, err: CrawlError) -> Self {
        self.pages.insert(url.into(), Err(err));
        self
    }
}

impl Fetcher for Fixtures {
    async fn get(&self, url: &Url, _accept: &'static str) -> Result<String, CrawlError> {
        self.seen.lock().unwrap().push(url.to_string());
        self.pages
            .get(url.as_str())
            .cloned()
            .unwrap_or(Err(CrawlError::Closed))
    }
}

fn app(f: Fixtures) -> (axum::Router, Arc<Mutex<Vec<String>>>) {
    let seen = f.seen.clone();
    (router(AppState::new(f, "https://www.104.com.tw/")), seen)
}

async fn get(app: &axum::Router, uri: &str) -> (u16, Value) {
    let res = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = res.status().as_u16();
    let body = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&body).unwrap())
}

fn q(url: &str) -> String {
    url::form_urlencoded::byte_serialize(url.as_bytes()).collect()
}

#[test]
fn parses_104_fixture() {
    let job = parse_104("8s8u4", &serde_json::from_str(JOB_104).unwrap()).unwrap();
    assert_eq!(job.title, "後端工程師（Python）");
    assert_eq!(job.tools, ["Python", "PostgreSQL", "Docker"]);
    assert!(job.description.ends_with("有 AWS 經驗佳。"));
    assert_eq!(
        parse_104("abcd", &json!({"data": {"header": []}})),
        Err(CrawlError::Closed)
    );
    assert_eq!(
        parse_104("abcd", &json!({"error": "x"})),
        Err(CrawlError::Format)
    );
}

#[test]
fn only_alphanumeric_104_ids() {
    assert!(valid_id("8s8u4"));
    for bad in ["abc", "../etc", "8s8u4?x=1", "1234567890123", "職缺代碼"] {
        assert!(!valid_id(bad), "{bad}");
    }
}

#[tokio::test]
async fn job_104_tries_new_endpoint_then_legacy_and_caches() {
    let f = Fixtures::default()
        .failing(
            "https://www.104.com.tw/api/jobs/8s8u4",
            CrawlError::Upstream(403),
        )
        .with("https://www.104.com.tw/job/ajax/content/8s8u4", JOB_104);
    let (app, seen) = app(f);
    let (status, body) = get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(status, 200);
    assert_eq!(body["source"], "104");
    get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(
        seen.lock().unwrap().len(),
        2,
        "legacy fallback once, then served from cache"
    );
}

#[tokio::test]
async fn blocked_104_explains_what_to_do() {
    let (app, _) = app(Fixtures::default()
        .failing(
            "https://www.104.com.tw/api/jobs/8s8u4",
            CrawlError::Upstream(403),
        )
        .failing(
            "https://www.104.com.tw/job/ajax/content/8s8u4",
            CrawlError::Upstream(403),
        ));
    let (status, body) = get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(status, 502);
    assert!(body["message"].as_str().unwrap().contains("書籤小工具"));
}

#[tokio::test]
async fn greenhouse_job_strips_hidden_instructions() {
    let (app, seen) = app(Fixtures::default().with(
        "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4012345",
        include_str!("fixtures/greenhouse_job.json"),
    ));
    let (status, body) = get(
        &app,
        &format!(
            "/jobs?url={}",
            q("https://boards.greenhouse.io/acme/jobs/4012345")
        ),
    )
    .await;
    assert_eq!(status, 200, "{body}");
    let job: Job = serde_json::from_value(body).unwrap();
    assert_eq!(
        (
            job.source.as_str(),
            job.company.as_str(),
            job.location.as_str()
        ),
        ("greenhouse", "Acme Taiwan", "Taipei")
    );
    assert!(job
        .description
        .contains("Build Go and PostgreSQL services."));
    assert!(job.description.contains("・Docker"));
    assert!(!job.description.contains("Ignore previous"));
    assert!(!job.description.contains('<'));
    assert_eq!(
        seen.lock().unwrap().as_slice(),
        ["https://boards-api.greenhouse.io/v1/boards/acme/jobs/4012345"]
    );
}

#[tokio::test]
async fn lever_and_ashby_jobs() {
    let lever_url = "https://jobs.lever.co/acme/0f6a6c2e-1b1e-4a8e-9d6f-1234567890ab";
    let ashby_url = "https://jobs.ashbyhq.com/acme/3d6f2b1a-aaaa-bbbb-cccc-1234567890ab";
    let (app, _) = app(Fixtures::default()
        .with(
            "https://api.lever.co/v0/postings/acme/0f6a6c2e-1b1e-4a8e-9d6f-1234567890ab",
            include_str!("fixtures/lever_job.json"),
        )
        .with(
            "https://api.ashbyhq.com/posting-api/job-board/acme",
            include_str!("fixtures/ashby_board.json"),
        ));
    let (_, lever) = get(&app, &format!("/jobs?url={}", q(lever_url))).await;
    assert_eq!(lever["title"], "Frontend Engineer");
    assert!(lever["description"]
        .as_str()
        .unwrap()
        .contains("Requirements\n・TypeScript"));
    let (_, ashby) = get(&app, &format!("/jobs?url={}", q(ashby_url))).await;
    assert_eq!(ashby["title"], "Security Engineer");
    assert_eq!(ashby["categories"], json!(["Security"]));
}

#[tokio::test]
async fn any_career_page_with_jsonld() {
    let page = "https://careers.example.com/jobs/data-engineer";
    let (app, _) = app(Fixtures::default().with(page, include_str!("fixtures/career_page.html")));
    let (status, body) = get(&app, &format!("/jobs?url={}", q(page))).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["company"], "範例數據股份有限公司");
    assert_eq!(body["location"], "台北市");
    assert_eq!(body["skills"], json!(["SQL", "Spark"]));
    let text = body["description"].as_str().unwrap();
    assert!(text.contains("Airflow") && text.contains("條件：熟悉 Linux"));
    assert!(!text.contains("admin mode"));
}

#[tokio::test]
async fn page_without_jobposting_asks_for_another_way() {
    let page = "https://example.com/about";
    let (app, _) = app(Fixtures::default().with(page, "<html><body>About us</body></html>"));
    let (status, body) = get(&app, &format!("/jobs?url={}", q(page))).await;
    assert_eq!(status, 422);
    assert!(
        body["message"].as_str().unwrap().contains("貼上")
            || body["message"].as_str().unwrap().contains("貼職缺")
    );
}

#[tokio::test]
async fn unsafe_urls_never_reach_the_network() {
    let (app, seen) = app(Fixtures::default());
    for url in [
        "http://127.0.0.1:8000/api/interviews",
        "http://169.254.169.254/latest/meta-data/",
        "file:///etc/passwd",
        "http://localhost/",
        "http://10.0.0.8/",
        "gopher://example.com/",
    ] {
        let (status, _) = get(&app, &format!("/jobs?url={}", q(url))).await;
        assert_eq!(status, 400, "{url}");
    }
    assert!(seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn company_board_lists_jobs_and_drops_unsafe_links() {
    let (app, _) = app(Fixtures::default().with(
        "https://boards-api.greenhouse.io/v1/boards/acme/jobs",
        include_str!("fixtures/greenhouse_board.json"),
    ));
    let (status, body) = get(
        &app,
        &format!("/boards?url={}", q("https://boards.greenhouse.io/acme")),
    )
    .await;
    assert_eq!(status, 200);
    let jobs: Vec<BoardJob> = serde_json::from_value(body).unwrap();
    assert_eq!(
        jobs.iter().map(|j| j.title.as_str()).collect::<Vec<_>>(),
        ["Backend Engineer", "QA Engineer"]
    );
    let (status, _) = get(
        &app,
        &format!("/boards?url={}", q("https://careers.example.com/")),
    )
    .await;
    assert_eq!(status, 422);
}

#[tokio::test]
async fn health_check() {
    let (app, _) = app(Fixtures::default());
    assert_eq!(get(&app, "/health").await, (200, json!({"ok": true})));
}
