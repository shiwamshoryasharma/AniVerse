use quick_xml::{
    escape::unescape,
    events::{BytesStart, Event},
    Reader, XmlVersion,
};
use serde::Serialize;

const MAX_FIELD: usize = 4096;

pub(crate) fn open_search(document: &str) -> Option<String> {
    let mut reader = Reader::from_str(document);
    let mut fallback = None;
    loop {
        match reader.read_event() {
            Ok(Event::Start(tag) | Event::Empty(tag))
                if tag.local_name().as_ref().eq_ignore_ascii_case("url") =>
            {
                let mime = attribute(&tag, "type");
                let Some(template) = attribute(&tag, "template").filter(|value| !value.is_empty())
                else {
                    continue;
                };
                let template = normalize_template(&template);
                if mime.is_some_and(|value| value.eq_ignore_ascii_case("text/html")) {
                    return Some(template);
                }
                if fallback.is_none() {
                    fallback = Some(template);
                }
            }
            Ok(Event::Eof) | Err(_) => return fallback,
            _ => {}
        }
    }
}

fn attribute(tag: &BytesStart<'_>, name: &str) -> Option<String> {
    tag.attributes()
        .filter_map(Result::ok)
        .find(|item| item.key.local_name().as_ref().eq_ignore_ascii_case(name))
        .and_then(|item| {
            item.normalized_value(XmlVersion::Implicit1_0)
                .ok()
                .filter(|value| value.len() <= MAX_FIELD)
                .map(|value| value.into_owned())
        })
}

fn normalize_template(template: &str) -> String {
    let template = template.replace("{searchTerms}", "{query}");
    let (url, fragment) = template
        .split_once('#')
        .map_or((template.as_str(), ""), |(url, fragment)| (url, fragment));
    let Some((path, query)) = url.split_once('?') else {
        return template;
    };
    let fragment = if template.contains('#') {
        format!("#{fragment}")
    } else {
        String::new()
    };
    let mut kept = query
        .split('&')
        .filter(|field| !field.is_empty() && !optional_parameter(field))
        .peekable();
    if kept.peek().is_none() {
        return format!("{path}{fragment}");
    }
    format!("{path}?{}{fragment}", kept.collect::<Vec<_>>().join("&"))
}

fn optional_parameter(field: &str) -> bool {
    let Some((name, value)) = field.split_once('=') else {
        return false;
    };
    let Some(parameter) = value
        .strip_prefix('{')
        .and_then(|value| value.strip_suffix("?}"))
    else {
        return false;
    };
    !name.is_empty()
        && !parameter.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
        && parameter
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b':'))
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Video {
    video_id: String,
    title: String,
    thumbnail: Option<String>,
    published: Option<String>,
}

pub(crate) fn youtube_feed(document: &str) -> Vec<Video> {
    let mut reader = Reader::from_str(document);
    let mut videos = Vec::new();
    let mut current = None::<(usize, Video)>;
    let mut depth = 0usize;
    while videos.len() < 200 {
        match reader.read_event() {
            Ok(Event::Start(tag)) => {
                depth += 1;
                let name = tag.local_name();
                if name.as_ref() == "entry" && current.is_none() {
                    current = Some((depth, Video::default()));
                } else if let Some((entry_depth, entry)) = current.as_mut() {
                    if depth == *entry_depth + 1
                        && matches!(name.as_ref(), "title" | "videoId" | "published")
                    {
                        let Ok(text) = reader.read_text(tag.name()) else {
                            break;
                        };
                        depth -= 1;
                        let text = text.into_inner();
                        if text.len() <= MAX_FIELD {
                            let value = plain_text(&text);
                            match name.as_ref() {
                                "title" => entry.title = value,
                                "videoId" => entry.video_id = value.trim().to_owned(),
                                "published" => entry.published = Some(value),
                                _ => {}
                            }
                        }
                    } else if name.as_ref() == "thumbnail" && entry.thumbnail.is_none() {
                        entry.thumbnail = attribute(&tag, "url");
                    }
                }
            }
            Ok(Event::Empty(tag)) if tag.local_name().as_ref() == "thumbnail" => {
                if let Some((_, entry)) = current.as_mut() {
                    if entry.thumbnail.is_none() {
                        entry.thumbnail = attribute(&tag, "url");
                    }
                }
            }
            Ok(Event::End(tag)) => {
                if tag.local_name().as_ref() == "entry"
                    && current.as_ref().is_some_and(|(start, _)| *start == depth)
                {
                    let (_, entry) = current.take().unwrap();
                    if crate::valid_id(&entry.video_id, 11) {
                        videos.push(entry);
                    }
                }
                depth = depth.saturating_sub(1);
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    videos
}

fn plain_text(value: &str) -> String {
    if let Some(data) = value
        .strip_prefix("<![CDATA[")
        .and_then(|value| value.strip_suffix("]]>"))
    {
        data.to_owned()
    } else {
        unescape(value).map_or_else(|_| value.to_owned(), |value| value.into_owned())
    }
}
