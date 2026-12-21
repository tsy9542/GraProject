//! 依網址判斷職缺來源，並組出對應的公開 API 網址。
//! 所有從網址取出的代碼都要通過白名單字元檢查，才會拼進 API 網址。

use url::Url;

use crate::{valid_id, CrawlError};

#[derive(Debug, Clone, PartialEq)]
pub enum Posting {
    Job104(String),
    Greenhouse { token: String, id: String },
    Lever { company: String, id: String },
    Ashby { org: String, id: String },
    Page(Url),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Board {
    Greenhouse(String),
    Lever(String),
    Ashby(String),
}

fn slug(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn uuid_like(s: &str) -> bool {
    (8..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

/// 使用者貼的網址：去掉空白、補上 https://，只接受 http/https。其餘安全檢查由 Fetcher::check 負責。
pub fn parse_user_url(raw: &str) -> Result<Url, CrawlError> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 2000 {
        return Err(CrawlError::InvalidUrl);
    }
    let with_scheme = if raw.contains("://") {
        raw.to_string()
    } else {
        format!("https://{raw}")
    };
    let mut url = Url::parse(&with_scheme).map_err(|_| CrawlError::InvalidUrl)?;
    url.set_fragment(None);
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(CrawlError::Blocked);
    }
    Ok(url)
}

fn segments(url: &Url) -> Vec<String> {
    url.path_segments()
        .map(|s| s.filter(|p| !p.is_empty()).map(str::to_string).collect())
        .unwrap_or_default()
}

fn host(url: &Url) -> String {
    url.host_str().unwrap_or_default().to_ascii_lowercase()
}

pub fn detect_posting(url: &Url) -> Posting {
    let host = host(url);
    let seg = segments(url);
    let s = |i: usize| seg.get(i).map(String::as_str).unwrap_or_default();

    if matches!(
        host.as_str(),
        "www.104.com.tw" | "m.104.com.tw" | "104.com.tw"
    ) && s(0) == "job"
        && valid_id(s(1))
    {
        return Posting::Job104(s(1).to_string());
    }
    if matches!(
        host.as_str(),
        "boards.greenhouse.io" | "job-boards.greenhouse.io"
    ) && s(1) == "jobs"
        && slug(s(0))
        && !s(2).is_empty()
        && s(2).bytes().all(|b| b.is_ascii_digit())
        && s(2).len() <= 20
    {
        return Posting::Greenhouse {
            token: s(0).into(),
            id: s(2).into(),
        };
    }
    if host == "jobs.lever.co" && slug(s(0)) && uuid_like(s(1)) {
        return Posting::Lever {
            company: s(0).into(),
            id: s(1).into(),
        };
    }
    if host == "jobs.ashbyhq.com" && slug(s(0)) && uuid_like(s(1)) {
        return Posting::Ashby {
            org: s(0).into(),
            id: s(1).into(),
        };
    }
    Posting::Page(url.clone())
}

pub fn detect_board(url: &Url) -> Option<Board> {
    let host = host(url);
    let seg = segments(url);
    let first = seg.first().filter(|s| slug(s))?.clone();
    match host.as_str() {
        "boards.greenhouse.io" | "job-boards.greenhouse.io" => Some(Board::Greenhouse(first)),
        "jobs.lever.co" => Some(Board::Lever(first)),
        "jobs.ashbyhq.com" => Some(Board::Ashby(first)),
        _ => None,
    }
}

fn api(s: String) -> Url {
    Url::parse(&s).expect("API URL built from validated parts")
}

pub fn greenhouse_job_api(token: &str, id: &str) -> Url {
    api(format!(
        "https://boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}"
    ))
}
pub fn greenhouse_board_api(token: &str) -> Url {
    api(format!(
        "https://boards-api.greenhouse.io/v1/boards/{token}/jobs"
    ))
}
pub fn lever_job_api(company: &str, id: &str) -> Url {
    api(format!("https://api.lever.co/v0/postings/{company}/{id}"))
}
pub fn lever_board_api(company: &str) -> Url {
    api(format!(
        "https://api.lever.co/v0/postings/{company}?mode=json"
    ))
}
pub fn ashby_board_api(org: &str) -> Url {
    api(format!(
        "https://api.ashbyhq.com/posting-api/job-board/{org}"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(u: &str) -> Posting {
        detect_posting(&parse_user_url(u).unwrap())
    }

    #[test]
    fn detects_each_source() {
        assert_eq!(
            p("https://www.104.com.tw/job/8s8u4?jobsource=x"),
            Posting::Job104("8s8u4".into())
        );
        assert_eq!(
            p("boards.greenhouse.io/acme/jobs/4012345"),
            Posting::Greenhouse {
                token: "acme".into(),
                id: "4012345".into()
            }
        );
        assert_eq!(
            p("https://jobs.lever.co/acme/0f6a6c2e-1b1e-4a8e-9d6f-1234567890ab"),
            Posting::Lever {
                company: "acme".into(),
                id: "0f6a6c2e-1b1e-4a8e-9d6f-1234567890ab".into()
            }
        );
        assert_eq!(
            p("https://jobs.ashbyhq.com/acme/3d6f2b1a-aaaa-bbbb-cccc-1234567890ab"),
            Posting::Ashby {
                org: "acme".into(),
                id: "3d6f2b1a-aaaa-bbbb-cccc-1234567890ab".into()
            }
        );
        assert!(matches!(
            p("https://careers.example.com/jobs/backend"),
            Posting::Page(_)
        ));
    }

    #[test]
    fn crafted_paths_fall_back_to_page_parsing() {
        // 代碼不合規格時不拼進 API 網址
        assert!(matches!(
            p("https://boards.greenhouse.io/acme/jobs/1%2F..%2Fadmin"),
            Posting::Page(_)
        ));
        assert!(matches!(
            p("https://jobs.lever.co/acme/..%2F..%2Fsecret"),
            Posting::Page(_)
        ));
    }

    #[test]
    fn boards() {
        let b = |u: &str| detect_board(&parse_user_url(u).unwrap());
        assert_eq!(
            b("https://boards.greenhouse.io/acme"),
            Some(Board::Greenhouse("acme".into()))
        );
        assert_eq!(
            b("https://jobs.lever.co/acme"),
            Some(Board::Lever("acme".into()))
        );
        assert_eq!(
            b("https://jobs.ashbyhq.com/acme"),
            Some(Board::Ashby("acme".into()))
        );
        assert_eq!(b("https://careers.example.com/"), None);
    }

    #[test]
    fn rejects_unsafe_user_urls() {
        for u in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,x",
            "",
        ] {
            assert!(parse_user_url(u).is_err(), "{u}");
        }
        for u in [
            "http://localhost:8000/api",
            "http://10.0.0.5/",
            "http://169.254.169.254/",
        ] {
            let url = parse_user_url(u).unwrap();
            assert!(crate::safe_fetch::check_url_shape(&url).is_err(), "{u}");
        }
    }
}
