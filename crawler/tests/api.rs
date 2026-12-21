use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use job_crawler::{parse_job, router, valid_id, AppState, CrawlError, Job, Source};
use serde_json::{json, Value};
use tower::ServiceExt;

const FIXTURE: &str = include_str!("fixtures/job_104.json");

/// 不連網路的假資料來源，並記錄被呼叫幾次。
struct Fixture {
    reply: Result<Value, u16>,
    calls: Arc<AtomicUsize>,
}

impl Source for Fixture {
    async fn fetch(&self, _id: &str) -> Result<Value, CrawlError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.reply.clone().map_err(CrawlError::Upstream)
    }
}

fn app(reply: Result<Value, u16>) -> (axum::Router, Arc<AtomicUsize>) {
    let calls = Arc::new(AtomicUsize::new(0));
    (router(AppState::new(Fixture { reply, calls: calls.clone() })), calls)
}

async fn get(app: &axum::Router, uri: &str) -> (u16, Value) {
    let res = app.clone().oneshot(Request::get(uri).body(Body::empty()).unwrap()).await.unwrap();
    let status = res.status().as_u16();
    let body = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&body).unwrap())
}

#[test]
fn parses_fixture_into_normalized_job() {
    let job = parse_job("8s8u4", &serde_json::from_str(FIXTURE).unwrap()).unwrap();
    assert_eq!(job.title, "後端工程師（Python）");
    assert_eq!(job.company, "範例科技股份有限公司");
    assert_eq!(job.tools, ["Python", "PostgreSQL", "Docker"]);
    assert_eq!(job.categories, ["軟體工程師", "Internet程式設計師"]);
    assert!(job.description.ends_with("有 AWS 經驗佳。"));
    assert_eq!(job.url, "https://www.104.com.tw/job/8s8u4");
}

#[test]
fn closed_or_malformed_jobs_are_reported() {
    assert_eq!(parse_job("abcd", &json!({"data": {"header": []}})), Err(CrawlError::Closed));
    assert_eq!(parse_job("abcd", &json!({"error": "x"})), Err(CrawlError::Format));
    assert_eq!(parse_job("abcd", &json!({"data": {"header": {"jobName": ""}}})), Err(CrawlError::Closed));
}

#[test]
fn long_descriptions_are_cut_on_character_boundaries() {
    let long = "測".repeat(7000);
    let job = parse_job("abcd", &json!({"data": {"header": {"jobName": "x"}, "jobDetail": {"jobDescription": long}}}))
        .unwrap();
    assert_eq!(job.description.chars().count(), 6000);
}

#[test]
fn only_alphanumeric_ids_are_accepted() {
    assert!(valid_id("8s8u4"));
    for bad in ["abc", "../etc", "8s8u4?x=1", "1234567890123", "職缺代碼"] {
        assert!(!valid_id(bad), "{bad} should be rejected");
    }
}

#[tokio::test]
async fn serves_job_and_caches_repeat_requests() {
    let (app, calls) = app(Ok(serde_json::from_str(FIXTURE).unwrap()));
    let (status, body) = get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(status, 200);
    let job: Job = serde_json::from_value(body).unwrap();
    assert_eq!(job.id, "8s8u4");
    get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(calls.load(Ordering::SeqCst), 1, "second request should come from the cache");
}

#[tokio::test]
async fn invalid_id_never_reaches_104() {
    let (app, calls) = app(Ok(json!({})));
    let (status, body) = get(&app, "/jobs/104/a%2F..%2Fb").await;
    assert_eq!(status, 400);
    assert!(body["message"].as_str().unwrap().contains("職缺代碼"));
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn upstream_refusal_becomes_readable_message() {
    let (app, _) = app(Err(403));
    let (status, body) = get(&app, "/jobs/104/8s8u4").await;
    assert_eq!(status, 502);
    assert!(body["message"].as_str().unwrap().contains("403"));
}

#[tokio::test]
async fn health_check() {
    let (app, _) = app(Ok(json!({})));
    assert_eq!(get(&app, "/health").await, (200, json!({"ok": true})));
}
