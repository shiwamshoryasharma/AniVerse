use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Response {
    status: u16,
    mitigated: Option<String>,
    server: Option<String>,
    has_ray: bool,
    prefix: String,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Disposition {
    Ok,
    Challenge,
    NotFound,
    Network,
}

pub(crate) fn response(response: Response) -> Disposition {
    if response.mitigated.as_deref() == Some("challenge") {
        return Disposition::Challenge;
    }
    let from_cloudflare = response.has_ray
        || response
            .server
            .is_some_and(|server| server.to_ascii_lowercase().contains("cloudflare"));
    if from_cloudflare
        && matches!(response.status, 403 | 429 | 503)
        && challenge_marker(&response.prefix)
    {
        return Disposition::Challenge;
    }
    match response.status {
        404 => Disposition::NotFound,
        400.. => Disposition::Network,
        _ => Disposition::Ok,
    }
}

fn challenge_marker(prefix: &str) -> bool {
    let prefix = prefix.to_ascii_lowercase();
    [
        "challenge-platform",
        "cf_chl_opt",
        "cf-chl-",
        "cf-turnstile",
        "attention required! | cloudflare",
        "__cf_chl_",
    ]
    .iter()
    .any(|marker| prefix.contains(marker))
        || prefix.match_indices("<title>").any(|(index, _)| {
            prefix[index + "<title>".len()..]
                .trim_start_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}')
                .starts_with("just a moment")
        })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "operation")]
pub(crate) enum SessionRequest {
    Issue {
        lease: String,
        #[serde(rename = "sourceId")]
        source_id: String,
    },
    Resolve {
        requested: String,
        issued: bool,
        incognito: bool,
        #[serde(rename = "incognitoPartition")]
        incognito_partition: Option<String>,
    },
}

pub(crate) fn partition(request: SessionRequest) -> Option<String> {
    match request {
        SessionRequest::Issue { lease, source_id }
            if !lease.is_empty() && !source_id.is_empty() =>
        {
            Some(format!("private-{lease}-{source_id}"))
        }
        SessionRequest::Resolve {
            requested,
            incognito,
            incognito_partition,
            ..
        } if requested.starts_with("persist:src-") => {
            if incognito {
                incognito_partition.filter(|partition| partition.starts_with("private-"))
            } else {
                Some(requested)
            }
        }
        SessionRequest::Resolve {
            requested,
            issued: true,
            ..
        } if requested.starts_with("private-") => Some(requested),
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Cookie {
    name: String,
    http_only: bool,
    expiration_date: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Login {
    cookies: Vec<Cookie>,
    now_ms: f64,
}

pub(crate) fn signed_in(login: Login) -> bool {
    login.cookies.iter().any(|cookie| {
        if !cookie.http_only
            || cookie.name.starts_with("__cf")
            || cookie.name.starts_with("cf_")
            || cookie.expiration_date.unwrap_or_default() * 1000.0 - login.now_ms <= 86_400_000.0
        {
            return false;
        }
        let name = cookie.name.to_ascii_lowercase();
        [
            "remember", "auth", "token", "jwt", "logged", "login", "userid", "user_id", "uid",
            "sid_", "account",
        ]
        .iter()
        .any(|marker| name.contains(marker))
    })
}
