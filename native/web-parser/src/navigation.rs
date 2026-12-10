use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use url::{form_urlencoded, Url};

const EPISODE_KEYS: [&str; 3] = ["ep", "episode", "e"];
const CATALOGUE_SEGMENTS: [&str; 8] = [
    "search",
    "browse",
    "catalogue",
    "catalog",
    "filter",
    "schedule",
    "az-list",
    "a-z-list",
];

#[derive(Serialize)]
pub(crate) struct Route<'a> {
    key: String,
    episode: Option<u16>,
    slug: Option<String>,
    catalogue: bool,
    #[serde(skip)]
    url: Option<Url>,
    #[serde(skip)]
    original: &'a str,
}

pub(crate) fn route(value: &str) -> Route<'_> {
    let url = Url::parse(value).ok();
    let Some(url) = url else {
        return Route {
            key: value.into(),
            episode: None,
            slug: None,
            catalogue: false,
            url: None,
            original: value,
        };
    };
    let path = url.path();
    let lower_path = path.to_ascii_lowercase();
    let episode = episode_query(&url).or_else(|| {
        marked_episode(&lower_path, None)
            .or_else(|| watch_episode(&lower_path))
            .map(|(_, number)| number)
    });
    let markerless_path = title_path(path, &lower_path);
    let host = &url[url::Position::BeforeHost..url::Position::AfterPort];
    let query: String = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(url.query_pairs().filter(|(name, _)| {
            !matches!(name.as_ref(), "ep" | "episode" | "e" | "lang" | "server")
        }))
        .finish();
    let key = format!(
        "{}{markerless_path}?{query}",
        host.strip_prefix("www.").unwrap_or(host)
    );

    let mut segments = path.split('/').filter(|part| !part.is_empty());
    let first = segments.next();
    let slug = segments
        .find(|segment| {
            !segment.bytes().all(|byte| byte.is_ascii_digit()) && !episode_segment(segment)
        })
        .or(first)
        .filter(|segment| segment.encode_utf16().count() >= 4)
        .map(str::to_owned);
    let fragment = url
        .fragment()
        .unwrap_or_default()
        .split('?')
        .next()
        .unwrap_or_default();
    let catalogue = path.split('/').chain(fragment.split('/')).any(|segment| {
        CATALOGUE_SEGMENTS
            .iter()
            .any(|name| segment.eq_ignore_ascii_case(name))
    }) || (path == "/"
        && url
            .query_pairs()
            .any(|(name, _)| matches!(name.as_ref(), "q" | "search")));
    Route {
        key,
        episode,
        slug,
        catalogue,
        url: Some(url),
        original: value,
    }
}

fn numeric_episode(value: &str) -> Option<u16> {
    (value.len() <= 4 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
}

fn episode_query(url: &Url) -> Option<u16> {
    EPISODE_KEYS
        .iter()
        .find_map(|key| numeric_episode(&url.query_pairs().find(|(name, _)| name == key)?.1))
}

fn marked_episode(path: &str, expected: Option<u16>) -> Option<(usize, u16)> {
    path.match_indices("ep").find_map(|(offset, _)| {
        let suffix = &path[offset + 2..];
        let suffix = suffix.strip_prefix("isode").unwrap_or(suffix);
        let suffix = suffix.strip_prefix(['-', '_', '/']).unwrap_or(suffix);
        let number = suffix.split(['/', '-', '.']).next()?;
        let number = numeric_episode(number)?;
        expected
            .is_none_or(|expected| expected == number)
            .then_some((path.len() - suffix.len(), number))
    })
}

fn watch_episode(path: &str) -> Option<(usize, u16)> {
    let bare = path.strip_suffix('/').unwrap_or(path);
    let (parent, number) = bare.rsplit_once('/')?;
    let (prefix, slug) = parent.rsplit_once('/')?;
    if slug.is_empty() || !prefix.ends_with("/watch") {
        return None;
    }
    Some((parent.len() + 1, numeric_episode(number)?))
}

fn episode_segment(segment: &str) -> bool {
    let value = segment.to_ascii_lowercase();
    let Some(suffix) = value
        .strip_prefix("episode")
        .or_else(|| value.strip_prefix("ep"))
    else {
        return false;
    };
    let suffix = suffix.strip_prefix(['-', '_']).unwrap_or(suffix);
    !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit())
}

fn title_path<'a>(path: &'a str, lower: &str) -> &'a str {
    let title = strip_title_marker(strip_title_marker(lower, &['/']), &['-', '_']);
    let length = watch_episode(title).map_or(title.len(), |(start, _)| start - 1);
    path[..length].trim_end_matches('/')
}

fn strip_title_marker<'a>(path: &'a str, separators: &[char]) -> &'a str {
    let bare = path.strip_suffix('/').unwrap_or(path);
    let end = bare.trim_end_matches(|ch: char| ch.is_ascii_digit()).len();
    if numeric_episode(&bare[end..]).is_none() {
        return path;
    }
    let prefix = &bare[..end];
    let marker = prefix.strip_suffix(['-', '_']).unwrap_or(prefix);
    marker
        .strip_suffix("episode")
        .or_else(|| marker.strip_suffix("ep"))
        .and_then(|parent| parent.strip_suffix(separators))
        .unwrap_or(path)
}

fn sibling_url(known: Route<'_>, episode: u32) -> Option<String> {
    let known_episode = known.episode?;
    let mut url = known.url?;
    let number = episode.to_string();
    let source_number = known_episode.to_string();
    if let Some(key) = EPISODE_KEYS.iter().find(|key| {
        url.query_pairs()
            .find(|(name, _)| name == **key)
            .is_some_and(|(_, value)| value == source_number)
    }) {
        let pairs: Vec<_> = url.query_pairs().into_owned().collect();
        let mut replaced = false;
        let pairs = pairs.into_iter().filter_map(|(name, value)| {
            if name != *key {
                Some((name, value))
            } else if replaced {
                None
            } else {
                replaced = true;
                Some((name, number.clone()))
            }
        });
        url.query_pairs_mut().clear().extend_pairs(pairs);
    } else {
        let path = url.path();
        let lower = path.to_ascii_lowercase();
        let (start, _) = marked_episode(&lower, Some(known_episode))
            .or_else(|| watch_episode(&lower).filter(|(_, number)| *number == known_episode))?;
        let end = start + path[start..].bytes().take_while(u8::is_ascii_digit).count();
        let path = format!("{}{number}{}", &path[..start], &path[end..]);
        url.set_path(&path);
    }
    Some(url.into())
}

#[derive(Deserialize)]
pub(crate) struct PlanRequest<'a> {
    #[serde(borrow)]
    current: &'a str,
    episode: u32,
    links: BTreeMap<u32, String>,
}

#[derive(Serialize)]
pub(crate) struct Plan {
    current: bool,
    cached: Option<String>,
    derived: Option<String>,
}

pub(crate) fn plan(request: PlanRequest<'_>) -> Plan {
    let PlanRequest {
        current,
        episode,
        links,
    } = request;
    let current = route(current);
    let cached = links.get(&episode).filter(|url| !url.is_empty()).cloned();
    let mut derived = None;
    let mut known_current = cached.as_deref() == Some(current.original);
    if !known_current {
        for (number, url) in links.iter().filter(|(number, _)| **number != 0) {
            let known = route(url);
            if current.episode.map(u32::from) == Some(episode) && known.key == current.key {
                known_current = true;
                break;
            }
            if cached.is_none()
                && derived.is_none()
                && *number != episode
                && known.episode.map(u32::from) == Some(*number)
            {
                derived = sibling_url(known, episode);
            }
            if derived.is_some() && current.episode.map(u32::from) != Some(episode) {
                break;
            }
        }
    }
    Plan {
        current: known_current,
        cached,
        derived,
    }
}

#[derive(Deserialize)]
pub(crate) struct SearchRequest {
    titles: Vec<String>,
    seasonless: Option<String>,
}

pub(crate) fn search_queries(request: SearchRequest) -> Vec<String> {
    let clean = |value: &str| -> String {
        value
            .chars()
            .filter_map(|ch| match ch {
                '’' | '\'' | '\x60' | '´' => None,
                '“' | '”' | '"' | '!' | '?' | '.' | ',' | ';' | ':' | '(' | ')' | '[' | ']'
                | '{' | '}' | '~' | '|' | '/' | '\\' | '-' => Some(' '),
                _ => Some(ch),
            })
            .collect::<String>()
            .split(js_space)
            .filter(|word| !word.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
    };
    let mut queries = Vec::<String>::new();
    let mut add = |query: String| {
        if query.encode_utf16().count() >= 3
            && !queries
                .iter()
                .any(|existing| existing.to_lowercase() == query.to_lowercase())
        {
            queries.push(query);
        }
    };
    if let Some(lead) = request.titles.first().filter(|title| !title.is_empty()) {
        add(clean(lead));
        if let Some(seasonless) = request.seasonless {
            add(seasonless
                .replace(['’', '´'], "'")
                .trim_matches(js_space)
                .to_owned());
            add(clean(&seasonless));
        }
        for title in request.titles.iter().skip(1).take(4) {
            add(clean(title));
        }
        let head = lead
            .split_once([':', '–', '—'])
            .map_or(lead.as_str(), |(head, _)| head);
        let head_end = head
            .char_indices()
            .find_map(|(index, ch)| {
                (ch == '-'
                    && head[..index].ends_with(js_space)
                    && head[index + 1..].starts_with(js_space))
                .then_some(index)
            })
            .unwrap_or(head.len());
        let head = head[..head_end].trim_end_matches(js_space);
        if head.encode_utf16().count() >= 4 {
            add(clean(head));
        }
    } else {
        for title in request.titles.iter().skip(1).take(4) {
            add(clean(title));
        }
    }
    queries.truncate(6);
    queries
}

fn js_space(ch: char) -> bool {
    matches!(ch, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
        | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}
