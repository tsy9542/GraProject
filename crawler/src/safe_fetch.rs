//! 安全抓取層：使用者可以貼任何網址，所以這裡要確保爬蟲不會被拿來打內部網路（SSRF）。
//!
//! - 只接受 http/https、預設埠（80/443），網址不能帶帳號密碼
//! - 先解析 DNS，所有 IP 都必須是公開位址；再把連線固定在驗證過的 IP，避免 DNS rebinding
//! - 不自動跟隨轉址，改成手動跟隨，每一跳都重新驗證，最多 3 次
//! - 回應最大 2 MB，連線 4 秒、整體 10 秒逾時

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use url::{Host, Url};

use crate::CrawlError;

pub const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_REDIRECTS: usize = 3;
pub const USER_AGENT: &str =
    "GraProjectInterviewBot/2.0 (+https://github.com/tsy9542/GraProject; reads one job posting per user request)";

/// 取得網頁或 JSON 的來源。正式環境是 [`SafeFetcher`]，測試時換成固定資料。
pub trait Fetcher: Send + Sync + 'static {
    /// 使用者貼的網址在送出請求前先檢查一次，不合規定就不碰網路。
    fn check(&self, url: &Url) -> Result<(), CrawlError> {
        check_url_shape(url)
    }
    fn get(
        &self,
        url: &Url,
        accept: &'static str,
    ) -> impl std::future::Future<Output = Result<String, CrawlError>> + Send;
}

pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public_v4(v4);
            }
            let seg = v6.segments();
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (seg[0] & 0xfe00) == 0xfc00 // 唯一本地位址 fc00::/7
                || (seg[0] & 0xffc0) == 0xfe80 // 鏈路本地 fe80::/10
                || (seg[0] == 0x2001 && seg[1] == 0x0db8) // 文件範例 2001:db8::/32
                || (seg[0] == 0x0064 && seg[1] == 0xff9b) // NAT64，可能轉到內網 IPv4
                || seg[..6] == [0, 0, 0, 0, 0, 0]) // IPv4 相容位址 ::a.b.c.d
        }
    }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local() // 169.254.0.0/16，包含雲端的 metadata 服務
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (o[1] & 0xc0) == 64) // 電信級 NAT 100.64.0.0/10
        || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24
        || (o[0] == 198 && (o[1] & 0xfe) == 18) // 效能測試 198.18.0.0/15
        || o[0] >= 240) // 保留位址
}

/// 不需要連線就能判斷的檢查：協定、埠、帳密、主機名稱。
pub fn check_url_shape(url: &Url) -> Result<(), CrawlError> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err(CrawlError::Blocked);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(CrawlError::Blocked);
    }
    if url.port().is_some_and(|p| p != 80 && p != 443) {
        return Err(CrawlError::Blocked);
    }
    match url.host() {
        None => Err(CrawlError::Blocked),
        Some(Host::Ipv4(ip)) if !is_public_v4(ip) => Err(CrawlError::Blocked),
        Some(Host::Ipv6(ip)) if !is_public_ip(IpAddr::V6(ip)) => Err(CrawlError::Blocked),
        Some(Host::Domain(d)) => {
            let d = d.trim_end_matches('.').to_ascii_lowercase();
            let internal = d == "localhost"
                || [".localhost", ".local", ".internal", ".lan", ".home.arpa"]
                    .iter()
                    .any(|s| d.ends_with(s))
                || !d.contains('.');
            if internal {
                Err(CrawlError::Blocked)
            } else {
                Ok(())
            }
        }
        Some(_) => Ok(()),
    }
}

pub struct SafeFetcher {
    /// 只給本機開發與端對端測試使用，讓爬蟲可以連到 127.0.0.1 的假伺服器。
    allow_private: bool,
}

impl SafeFetcher {
    pub fn new(allow_private: bool) -> Self {
        if allow_private {
            tracing::warn!("CRAWLER_ALLOW_PRIVATE is on: private addresses can be fetched. Never use this in production.");
        }
        Self { allow_private }
    }

    async fn resolve(&self, url: &Url) -> Result<SocketAddr, CrawlError> {
        if !self.allow_private {
            check_url_shape(url)?;
        }
        let host = url
            .host_str()
            .ok_or(CrawlError::Blocked)?
            .trim_matches(['[', ']'])
            .to_string();
        let port = url.port_or_known_default().ok_or(CrawlError::Blocked)?;
        let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
            .await
            .map_err(|_| CrawlError::Unreachable)?
            .collect();
        if addrs.is_empty() {
            return Err(CrawlError::Unreachable);
        }
        // 只要有一個位址是內網就拒絕，避免同時回傳公開與私有 IP 的網域
        if !self.allow_private && addrs.iter().any(|a| !is_public_ip(a.ip())) {
            return Err(CrawlError::Blocked);
        }
        Ok(addrs[0])
    }

    async fn get_once(
        &self,
        url: &Url,
        accept: &'static str,
    ) -> Result<reqwest::Response, CrawlError> {
        let addr = self.resolve(url).await?;
        let host = url.host_str().ok_or(CrawlError::Blocked)?;
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .resolve(host, addr)
            .build()
            .map_err(|_| CrawlError::Unreachable)?;
        client
            .get(url.clone())
            .header("Accept", accept)
            .header("Accept-Language", "zh-TW,zh;q=0.9,en;q=0.8")
            .send()
            .await
            .map_err(|_| CrawlError::Unreachable)
    }
}

impl Fetcher for SafeFetcher {
    fn check(&self, url: &Url) -> Result<(), CrawlError> {
        if self.allow_private {
            Ok(())
        } else {
            check_url_shape(url)
        }
    }

    async fn get(&self, url: &Url, accept: &'static str) -> Result<String, CrawlError> {
        let mut current = url.clone();
        for _ in 0..=MAX_REDIRECTS {
            let mut response = self.get_once(&current, accept).await?;
            let status = response.status();
            if status.is_redirection() {
                let location = response
                    .headers()
                    .get(reqwest::header::LOCATION)
                    .and_then(|v| v.to_str().ok())
                    .ok_or(CrawlError::Upstream(status.as_u16()))?;
                current = current.join(location).map_err(|_| CrawlError::Blocked)?;
                continue;
            }
            if status == reqwest::StatusCode::NOT_FOUND || status == reqwest::StatusCode::GONE {
                return Err(CrawlError::Closed);
            }
            if !status.is_success() {
                return Err(CrawlError::Upstream(status.as_u16()));
            }
            if response
                .content_length()
                .is_some_and(|n| n as usize > MAX_BODY)
            {
                return Err(CrawlError::TooLarge);
            }
            let mut body = Vec::new();
            while let Some(chunk) = response
                .chunk()
                .await
                .map_err(|_| CrawlError::Unreachable)?
            {
                if body.len() + chunk.len() > MAX_BODY {
                    return Err(CrawlError::TooLarge);
                }
                body.extend_from_slice(&chunk);
            }
            return Ok(String::from_utf8_lossy(&body).into_owned());
        }
        Err(CrawlError::Upstream(310))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_and_special_addresses_are_blocked() {
        for ip in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "0.0.0.0",
            "100.64.0.1",
            "198.18.0.1",
            "255.255.255.255",
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
            "64:ff9b::a9fe:a9fe",
            "::127.0.0.1",
        ] {
            assert!(!is_public_ip(ip.parse().unwrap()), "{ip} should be blocked");
        }
        for ip in ["8.8.8.8", "203.69.1.1", "2606:4700::1111"] {
            assert!(is_public_ip(ip.parse().unwrap()), "{ip} should be allowed");
        }
    }

    #[test]
    fn url_shape_rules() {
        let ok = [
            "https://careers.example.com/jobs/1",
            "http://example.com:80/x",
            "https://example.com:443/",
        ];
        for u in ok {
            assert!(check_url_shape(&Url::parse(u).unwrap()).is_ok(), "{u}");
        }
        let bad = [
            "file:///etc/passwd",
            "ftp://example.com/",
            "gopher://example.com/",
            "https://user:pw@example.com/",
            "https://example.com:8080/",
            "http://localhost/",
            "http://LOCALHOST./",
            "http://intranet/",
            "http://printer.local/",
            "http://db.internal/",
            "http://127.0.0.1/",
            "http://[::1]/",
            "http://169.254.169.254/latest/meta-data/",
            "http://2130706433/",
            "http://0x7f.1/",
        ];
        for u in bad {
            let parsed = Url::parse(u).unwrap();
            assert_eq!(check_url_shape(&parsed), Err(CrawlError::Blocked), "{u}");
        }
    }
}
