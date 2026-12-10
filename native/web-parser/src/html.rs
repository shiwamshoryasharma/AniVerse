use html5ever::tokenizer::{
    states::RawKind, BufferQueue, EndTag, StartTag, Tag, TagToken, Token, TokenSink,
    TokenSinkResult, Tokenizer,
};
use serde::Serialize;
use std::cell::RefCell;
use url::Url;

const MAX_FIELD: usize = 4096;
const QUERY_MARKER: &str = "__QUERY__";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Discovery {
    open_search: Option<String>,
    template: Option<String>,
    via: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Channel {
    channel_id: String,
    title: Option<String>,
}

#[derive(Default)]
struct Form {
    action: String,
    query: Option<(String, bool)>,
    hidden: Vec<(String, String)>,
}

impl Form {
    fn input(&mut self, tag: &Tag) {
        let kind = attr(tag, "type").unwrap_or("text");
        let Some(name) = attr(tag, "name").filter(|name| !name.is_empty()) else {
            return;
        };
        let search = kind.eq_ignore_ascii_case("search");
        if self.query.is_none()
            && (search
                || (kind.eq_ignore_ascii_case("text") || kind.is_empty()) && query_name(name))
        {
            self.query = Some((name.into(), search));
        } else if kind.eq_ignore_ascii_case("hidden") && self.hidden.len() < 256 {
            self.hidden
                .push((name.into(), attr(tag, "value").unwrap_or("").into()));
        }
    }

    fn template(self, base: &Url) -> Option<(u8, String)> {
        let (query, explicit) = self.query?;
        let mut action = resolve(base, &self.action)?;
        let path = action.path().to_ascii_lowercase();
        let score = u8::from(explicit) * 2
            + u8::from(
                ["search", "filter", "browse"]
                    .iter()
                    .any(|part| path.contains(part)),
            );
        let mut pairs: Vec<(String, String)> = action.query_pairs().into_owned().collect();
        for (name, value) in self.hidden {
            set_query(&mut pairs, name, value);
        }
        set_query(&mut pairs, query, QUERY_MARKER.into());
        action.query_pairs_mut().clear().extend_pairs(pairs);
        let template = action.as_str().replacen(QUERY_MARKER, "{query}", 1);
        (template.len() <= MAX_FIELD).then_some((score, template))
    }
}

fn set_query(pairs: &mut Vec<(String, String)>, name: String, value: String) {
    let mut replaced = false;
    pairs.retain_mut(|(key, entry)| {
        if key != &name {
            return true;
        }
        if replaced {
            return false;
        }
        entry.clone_from(&value);
        replaced = true;
        true
    });
    if !replaced {
        pairs.push((name, value));
    }
}

struct Metadata {
    base: Option<Url>,
    is_channel: bool,
    template_depth: usize,
    form: Option<Form>,
    best_form: Option<(u8, String)>,
    open_search: Option<String>,
    canonical_channel: Option<String>,
    channel_identifier: Option<String>,
    channel_title: Option<String>,
}

impl Metadata {
    fn new(base: Option<Url>, is_channel: bool) -> Self {
        Self {
            base,
            is_channel,
            template_depth: 0,
            form: None,
            best_form: None,
            open_search: None,
            canonical_channel: None,
            channel_identifier: None,
            channel_title: None,
        }
    }

    fn finish_form(&mut self) {
        let candidate = self
            .form
            .take()
            .and_then(|form| form.template(self.base.as_ref()?));
        if let Some(candidate) = candidate {
            if self
                .best_form
                .as_ref()
                .is_none_or(|(score, _)| candidate.0 > *score)
            {
                self.best_form = Some(candidate);
            }
        }
    }

    fn scan_tag(&mut self, tag: &Tag) {
        let name = tag.name.as_ref();
        if name == "template" {
            self.template_depth = match tag.kind {
                StartTag => self.template_depth + 1,
                EndTag => self.template_depth.saturating_sub(1),
            };
            return;
        }
        if self.template_depth != 0 {
            return;
        }
        if self.is_channel {
            if tag.kind == StartTag {
                self.channel_tag(tag);
            }
            return;
        }
        match (tag.kind, name) {
            (StartTag, "link")
                if self.open_search.is_none()
                    && attr(tag, "type").is_some_and(|mime| {
                        mime.eq_ignore_ascii_case("application/opensearchdescription+xml")
                    }) =>
            {
                self.open_search = self
                    .base
                    .as_ref()
                    .and_then(|base| {
                        resolve(base, attr(tag, "href").filter(|value| !value.is_empty())?)
                    })
                    .map(Into::into);
            }
            (StartTag, "form")
                if self.form.is_none()
                    && attr(tag, "method")
                        .unwrap_or("get")
                        .eq_ignore_ascii_case("get") =>
            {
                self.form = Some(Form {
                    action: attr(tag, "action").unwrap_or("").into(),
                    ..Form::default()
                });
            }
            (EndTag, "form") => self.finish_form(),
            (StartTag, "input") => {
                if let Some(form) = self.form.as_mut() {
                    form.input(tag);
                }
            }
            _ => {}
        }
    }

    fn channel_tag(&mut self, tag: &Tag) {
        if &*tag.name == "link"
            && self.canonical_channel.is_none()
            && attr(tag, "rel").is_some_and(|rel| {
                rel.split_ascii_whitespace()
                    .any(|part| part.eq_ignore_ascii_case("canonical"))
            })
        {
            self.canonical_channel = attr(tag, "href")
                .and_then(|value| Url::parse(value).ok())
                .filter(|url| {
                    url.scheme() == "https"
                        && matches!(url.host_str(), Some("www.youtube.com" | "youtube.com"))
                })
                .and_then(|url| {
                    url.path()
                        .strip_prefix("/channel/")
                        .filter(|id| valid_channel(id))
                        .map(str::to_owned)
                });
        }
        if &*tag.name == "meta" {
            let content = attr(tag, "content");
            if self.channel_identifier.is_none() && attr(tag, "itemprop") == Some("identifier") {
                self.channel_identifier = content.filter(|id| valid_channel(id)).map(str::to_owned);
            }
            if self.channel_title.is_none() && attr(tag, "property") == Some("og:title") {
                self.channel_title = content.map(str::to_owned);
            }
        }
    }
}

struct Sink(RefCell<Metadata>);

impl TokenSink for Sink {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let TagToken(tag) = token else {
            return TokenSinkResult::Continue;
        };
        self.0.borrow_mut().scan_tag(&tag);
        if tag.kind != StartTag {
            return TokenSinkResult::Continue;
        }
        match tag.name.as_ref() {
            "script" => TokenSinkResult::RawData(RawKind::ScriptData),
            "title" | "textarea" => TokenSinkResult::RawData(RawKind::Rcdata),
            "style" | "iframe" | "xmp" | "noframes" | "noembed" => {
                TokenSinkResult::RawData(RawKind::Rawtext)
            }
            "plaintext" => TokenSinkResult::Plaintext,
            _ => TokenSinkResult::Continue,
        }
    }
}

fn metadata(document: &str, base: Option<Url>, is_channel: bool) -> Metadata {
    let tokens = Tokenizer::new(
        Sink(RefCell::new(Metadata::new(base, is_channel))),
        Default::default(),
    );
    let input = BufferQueue::default();
    input.push_back(document.into());
    let _ = tokens.feed(&input);
    tokens.end();
    let mut result = tokens.sink.0.into_inner();
    result.finish_form();
    result
}

fn attr<'a>(tag: &'a Tag, name: &str) -> Option<&'a str> {
    tag.attrs
        .iter()
        .find(|attr| &*attr.name.local == name)
        .map(|attr| attr.value.as_ref())
        .filter(|value| value.len() <= MAX_FIELD)
}

fn query_name(name: &str) -> bool {
    [
        "q", "query", "keyword", "keywords", "search", "s", "k", "term", "title", "name",
    ]
    .iter()
    .any(|choice| name.eq_ignore_ascii_case(choice))
}

fn resolve(base: &Url, value: &str) -> Option<Url> {
    let url = if value.is_empty() {
        base.clone()
    } else {
        base.join(value).ok()?
    };
    (matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

fn json_string(document: &str, field: &str, accept: impl Fn(&str) -> bool) -> Option<String> {
    document.match_indices(field).find_map(|(index, _)| {
        let candidate = document[index + field.len()..]
            .trim_start()
            .strip_prefix(':')?
            .trim_start();
        if !candidate.starts_with('"') {
            return None;
        }
        let value = serde_json::Deserializer::from_str(candidate)
            .into_iter::<String>()
            .next()?
            .ok()?;
        (value.len() <= MAX_FIELD && accept(&value)).then_some(value)
    })
}

pub(crate) fn discover(document: &str, base: &str) -> Discovery {
    let base = Url::parse(base).ok();
    let data = metadata(document, base.clone(), false);
    let (template, via) = if let Some((_, template)) = data.best_form {
        (Some(template), Some("form"))
    } else {
        let template = base.and_then(|base| {
            let value = json_string(document, "\"urlTemplate\"", |value| {
                value.contains("{search_term_string}")
            })?;
            let url = resolve(
                &base,
                &value.replacen("{search_term_string}", QUERY_MARKER, 1),
            )?;
            Some(url.as_str().replacen(QUERY_MARKER, "{query}", 1))
        });
        let via = template.as_ref().map(|_| "jsonld");
        (template, via)
    };
    Discovery {
        open_search: data.open_search,
        template,
        via,
    }
}

fn valid_channel(value: &str) -> bool {
    value.starts_with("UC") && crate::valid_id(value, 24)
}

pub(crate) fn channel(document: &str) -> Option<Channel> {
    let result = metadata(document, None, true);
    let channel_id = result
        .canonical_channel
        .or_else(|| json_string(document, "\"externalId\"", valid_channel))
        .or(result.channel_identifier)?;
    Some(Channel {
        channel_id,
        title: result.channel_title,
    })
}
