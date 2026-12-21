use std::net::SocketAddr;

use job_crawler::{router, AppState, SafeFetcher};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let base = std::env::var("JOB_SOURCE_URL").unwrap_or_else(|_| "https://www.104.com.tw/".into());
    let allow_private = std::env::var("CRAWLER_ALLOW_PRIVATE").is_ok_and(|v| v == "1");
    let addr: SocketAddr = std::env::var("CRAWLER_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8081".into())
        .parse()
        .expect("CRAWLER_ADDR must look like 127.0.0.1:8081");

    let app = router(AppState::new(SafeFetcher::new(allow_private), &base));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("port is free");
    tracing::info!(%addr, "job crawler listening");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("server runs");
}
