//! Video-title matching, comment markup and file-name parsing for untrusted text.
use icu_normalizer::ComposingNormalizerBorrowed;
use icu_properties::{props::{GeneralCategory, GeneralCategoryGroup}, CodePointMapData};
use regex_lite::{Captures, Regex};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, sync::LazyLock};

// JavaScript's \s: sites and APIs use non-breaking and ideographic spaces.
const SPACE: &str = r"\t-\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}";

/// `\s` is a JavaScript whitespace class; `~s` is the same set inside a bracketed class.
macro_rules! re {
    ($pattern:expr) => {{
        static RE: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(&$pattern.replace("~s", SPACE).replace(r"\s", &format!("[{SPACE}]"))).unwrap()
        });
        &*RE
    }};
}

fn is_space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

pub(crate) fn normalize(text: &str) -> String {
    let categories = CodePointMapData::<GeneralCategory>::new();
    let mut spaced = String::with_capacity(text.len());
    for c in ComposingNormalizerBorrowed::new_nfkc().normalize(text).to_lowercase().chars() {
        let category = categories.get(c);
        match c {
            '’' | '\'' | '`' => {}
            '&' => spaced.push_str(" and "),
            _ if GeneralCategoryGroup::Letter.contains(category) || GeneralCategoryGroup::Number.contains(category) => spaced.push(c),
            _ => spaced.push(' '),
        }
    }
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Dice coefficient over word tokens, 0..1.
fn similarity(a: &str, b: &str) -> f64 {
    let tokens = |text: &str| -> HashSet<String> {
        text.split(' ').filter(|t| units(t) >= 2 || t.bytes().any(|b| b.is_ascii_digit())).map(str::to_owned).collect()
    };
    let (a, b) = (tokens(a), tokens(b));
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    2.0 * a.intersection(&b).count() as f64 / (a.len() + b.len()) as f64
}

/// Containing a full title scores 1; otherwise the best token similarity.
fn title_score(candidate: &str, titles: &[String]) -> f64 {
    let candidate = normalize(candidate);
    let mut best = 0.0f64;
    for title in titles.iter().map(|title| normalize(title)).filter(|title| !title.is_empty()) {
        if units(&title) >= 4 && format!(" {candidate} ").contains(&format!(" {title} ")) {
            return 1.0;
        }
        best = best.max(similarity(&candidate, &title));
    }
    best
}

fn number(found: Option<Captures>) -> Option<u32> {
    found?.get(1)?.as_str().parse().ok()
}

/// Episode number of a video title, or None for trailers and clips.
fn episode(title: &str) -> Option<u32> {
    if re!(r"(?i)\b(pv|trailer|teaser|preview|promo|creditless|non[- ]?credit|cm\d*|announcement|commercial)\b").is_match(title) {
        return None;
    }
    // A number may not continue past four digits, so read all digits and check the length.
    let whole = |pattern: &Regex| {
        pattern.captures_iter(title).map(|m| m[1].to_owned()).find(|n| n.len() <= 4).and_then(|n| n.parse().ok())
    };
    // Season-relative codes first: channels print absolute numbers next to them ("Episode 15 (S2E03)").
    [
        number(re!(r"(?i)\bS\d{1,2}\s*E(\d{1,4})\b").captures(title)),
        whole(re!(r"(?i)\b(?:episode|episodio|[éÉ]pisode|folge|ep|eps|epi)\.?\s*#?\s*(\d+)")),
        number(re!(r"第\s*(\d{1,4})\s*[話话集回]").captures(title)),
        whole(re!(r"#\s*(\d+)")),
        number(re!(r"\[(\d{1,4})\]").captures(title)),
        number(re!(r"\s[-–|]\s*(\d{1,4})(?:\s|$|\[|\(|v\d)").captures(title)),
    ]
    .into_iter()
    .flatten()
    .find(|n| (1..5000).contains(n))
}

fn season(text: &str) -> Option<u32> {
    number(re!(r"(?i)\bseason\s*(\d{1,2})\b").captures(text))
        .or_else(|| number(re!(r"(?i)\b(\d{1,2})(?:st|nd|rd|th)\s+season\b").captures(text)))
        .or_else(|| number(re!(r"(?i)\bS(\d{1,2})\s*E\d{1,4}\b").captures(text)))
        .or_else(|| number(re!(r"\bS(\d{1,2})\b").captures(text)))
}

/// Strips episode markers, language tags and brackets, keeping the season.
fn clean_title(title: &str) -> String {
    let text = re!(r"[\[【(（][^\]】)）]*[\]】)）]").replace_all(title, " ");
    let text = re!(r"[《》「」『』]").replace_all(&text, " ");
    let text = re!(r"(?is)\b(?:episode|episodio|ep|eps)\.?\s*#?\s*\d{1,4}\b.*$").replace(&text, " ");
    let text = re!(r"(?s)第\s*\d{1,4}\s*[話话集回].*$").replace(&text, " ");
    let text = re!(r"\s+").replace_all(&text, " ");
    let mut text = trim(text.trim_end_matches(|c| is_space(c) || matches!(c, '-' | '–' | '|' | ':'))).to_owned();
    if let Some(n) = season(title).filter(|n| *n > 1 && season(&text).is_none()) {
        text += &format!(" Season {n}");
    }
    text
}

#[derive(Deserialize)]
pub(crate) struct Videos {
    titles: Vec<String>,
    videos: Vec<String>,
}

#[derive(Serialize)]
pub(crate) struct Video {
    title: String,
    score: f64,
    episode: Option<u32>,
}

/// Whether channel videos belong to a media entry: title and season must both agree (AniList has one entry per season).
pub(crate) fn videos(input: Videos) -> Vec<Video> {
    let wanted = input.titles.iter().map(|title| season(title).unwrap_or(1)).max().unwrap_or(1).max(1);
    input.videos.iter().map(|raw| {
        let title = decode(raw);
        let cleaned = clean_title(&title);
        let score = if season(&cleaned).unwrap_or(1) == wanted { title_score(&cleaned, &input.titles) } else { 0.0 };
        Video { score, episode: episode(&title), title }
    }).collect()
}

#[derive(Deserialize)]
pub(crate) struct Threads {
    episode: u32,
    threads: Vec<String>,
    /// When given, the thread must also name one of these titles.
    titles: Option<Vec<String>>,
}

/// Index of the first "Title - Episode 5 Discussion" style thread for one episode.
pub(crate) fn thread(input: Threads) -> Option<usize> {
    let wanted = Regex::new(&format!(r"(?i)\bepisode[{SPACE}]*0*{}\b", input.episode)).ok()?;
    input.threads.iter().position(|title| {
        wanted.is_match(title)
            && !re!(r"(?i)\bepisodes?\s*\d+\s*[-–]\s*\d+").is_match(title)
            && input.titles.as_ref().is_none_or(|titles| title_score(&re!(r"(?i)episode.*$").replace(title, ""), titles) >= 0.5)
    })
}

fn entity(code: &str) -> Option<&'static str> {
    Some(match code {
        "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\u{22}", "apos" => "'", "nbsp" => "\u{20}", "#39" => "'",
        "lsquo" => "\u{2018}", "rsquo" => "\u{2019}", "sbquo" => "\u{201a}", "ldquo" => "\u{201c}",
        "rdquo" => "\u{201d}", "bdquo" => "\u{201e}", "laquo" => "\u{ab}", "raquo" => "\u{bb}",
        "lsaquo" => "\u{2039}", "rsaquo" => "\u{203a}", "hellip" => "\u{2026}", "mdash" => "\u{2014}",
        "ndash" => "\u{2013}", "minus" => "\u{2212}", "bull" => "\u{2022}", "middot" => "\u{b7}",
        "prime" => "\u{2032}", "times" => "\u{d7}", "divide" => "\u{f7}", "deg" => "\u{b0}", "copy" => "\u{a9}",
        "reg" => "\u{ae}", "trade" => "\u{2122}", "hearts" => "\u{2665}", "star" => "\u{2606}", "larr" => "\u{2190}",
        "rarr" => "\u{2192}", "uarr" => "\u{2191}", "darr" => "\u{2193}", "harr" => "\u{2194}", "iexcl" => "\u{a1}",
        "iquest" => "\u{bf}", "shy" => "", "zwj" => "\u{200d}", "zwnj" => "\u{200c}",
        _ => return None,
    })
}

pub(crate) fn decode(text: &str) -> String {
    re!(r"(?i)&(#x[0-9a-f]+|#\d+|[a-z]+\d*);").replace_all(text, |m: &Captures| {
        let code = &m[1];
        if let Some(digits) = code.strip_prefix('#') {
            let parsed = match digits.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16),
                None => digits.parse(),
            };
            return parsed.ok().and_then(char::from_u32).map_or_else(|| m[0].to_owned(), String::from);
        }
        entity(code).or_else(|| entity(&code.to_ascii_lowercase())).map(str::to_owned)
            .or_else(|| accented(code)).unwrap_or_else(|| m[0].to_owned())
    }).into_owned()
}

/// Accented letters: &eacute; &Uuml; &ntilde; ...
fn accented(code: &str) -> Option<String> {
    let mark = match code.get(1..)?.to_ascii_lowercase().as_str() {
        "acute" => '\u{301}', "grave" => '\u{300}', "circ" => '\u{302}', "uml" => '\u{308}',
        "tilde" => '\u{303}', "cedil" => '\u{327}', "ring" => '\u{30a}',
        _ => return None,
    };
    Some(ComposingNormalizerBorrowed::new_nfc().normalize(&format!("{}{mark}", &code[..1])).into_owned())
}

/// HTML-ish descriptions as plain text with paragraph breaks.
pub(crate) fn plain(text: &str) -> String {
    let text = re!(r"(?i)<br\s*/?>").replace_all(text, "\n");
    let text = re!(r"(?i)</p>").replace_all(&text, "\n\n");
    let text = decode(&re!(r"<[^>]+>").replace_all(&text, "").replace('\r', ""));
    trim(&re!(r"\n{3,}").replace_all(&text, "\n\n")).to_owned()
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Markup {
    Html,
    Bbcode,
    Anilist,
}

#[derive(Deserialize)]
pub(crate) struct Comment {
    kind: Markup,
    text: String,
}

/// Every comment source becomes the small Markdown dialect that frontend/src/lib/richText.ts renders:
/// **bold** _italic_ ~~strike~~ `code` [text](https://...) ![image](https://...) ~!spoiler!~ "> quote" "- item".
/// Raw HTML never survives: tags are converted or dropped, entities decoded.
pub(crate) fn comment(input: Comment) -> String {
    match input.kind {
        Markup::Html => html(&input.text),
        Markup::Bbcode => bbcode(&input.text),
        Markup::Anilist => anilist(&input.text),
    }
}

fn safe_url(url: &str) -> Option<String> {
    let url = decode(url);
    let url = trim(&url);
    re!(r"(?i)^https?://").is_match(url).then(|| {
        url.chars().map(|c| {
            if !is_space(c) { return c.to_string(); }
            c.to_string().bytes().map(|b| format!("%{b:02X}")).collect()
        }).collect()
    })
}

fn link(text: &str, url: &str) -> String {
    safe_url(url).map_or_else(|| text.to_owned(), |url| format!("[{}]({url})", if trim(text).is_empty() { &url } else { trim(text) }))
}

fn image(url: &str) -> String {
    safe_url(url).map_or_else(String::new, |url| format!("![image]({url})"))
}

fn quote(body: &str, who: Option<&str>) -> String {
    let who = who.filter(|who| !who.is_empty()).map(|who| format!("> **{}** wrote:", trim(who)));
    let lines: Vec<_> = who.into_iter().chain(trim(body).split('\n').map(|line| format!("> {line}"))).collect();
    format!("\n{}\n", lines.join("\n"))
}

/// `<b>..</b>` or `<strong>..</strong>` wrapped in `mark`; the closing tag must be the one that was opened.
fn wrap(text: &str, open: &Regex, mark: &str) -> String {
    let lower = text.to_ascii_lowercase();
    let (mut out, mut last, mut from) = (String::with_capacity(text.len()), 0, 0);
    while let Some(tag) = open.find_at(text, from) {
        let close = lower[tag.start()..tag.end()].replacen('<', "</", 1);
        let Some(length) = lower[tag.end()..].find(&close) else {
            from = tag.end();
            continue;
        };
        let end = tag.end() + length;
        out += &text[last..tag.start()];
        out += &format!("{mark}{}{mark}", &text[tag.end()..end]);
        last = end + close.len();
        from = last;
    }
    out + &text[last..]
}

fn html(text: &str) -> String {
    let text = text.replace('\r', "");
    // The newline a source puts after <br /> is not a second break. Some sources escape the tag once more.
    let text = re!(r"(?i)<br\s*/?>\n?").replace_all(&text, "\n");
    let text = re!(r"(?i)&lt;br\s*/?&gt;\n?").replace_all(&text, "\n");
    let text = re!(r"(?i)</?(p|div)[^>]*>").replace_all(&text, "\n");
    let text = wrap(&text, re!(r"(?i)<(b|strong)>"), "**");
    let text = wrap(&text, re!(r"(?i)<(i|em)>"), "_");
    let text = wrap(&text, re!(r"(?i)<(s|del|strike)>"), "~~");
    let text = re!(r"(?is)<code>(.*?)</code>").replace_all(&text, "`$1`");
    let text = re!(r#"(?is)<a\s[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>"#)
        .replace_all(&text, |m: &Captures| link(&re!(r"<[^>]+>").replace_all(&m[2], ""), &m[1]));
    let text = re!(r#"(?i)<img\s[^>]*src=["']([^"']+)["'][^>]*>"#).replace_all(&text, |m: &Captures| image(&m[1]));
    let text = re!(r"(?is)<blockquote[^>]*>(.*?)</blockquote>").replace_all(&text, |m: &Captures| quote(&m[1], None));
    let text = re!(r#"(?is)<span class=["']?spoiler[^>]*>(.*?)</span>"#).replace_all(&text, "~!$1!~");
    let text = decode(&re!(r"(?i)</?[a-z][^>]*>").replace_all(&text, ""));
    let lines: Vec<_> = text.split('\n').map(|line| line.trim_end_matches([' ', '\t'])).collect();
    trim(&re!(r"\n{3,}").replace_all(&lines.join("\n"), "\n\n")).to_owned()
}

/// One pass over the innermost [quote] blocks.
fn quotes(text: &str) -> String {
    let lower = text.to_ascii_lowercase();
    let (mut out, mut last, mut from) = (String::with_capacity(text.len()), 0, 0);
    while let Some(m) = re!(r"(?i)\[quote(?:=([^\]]+))?\]").captures_at(text, from) {
        let tag = m.get(0).unwrap();
        from = tag.end();
        let Some(length) = lower[from..].find("[/quote]") else { break };
        if lower[from..from + length].contains("[quote") {
            continue;
        }
        let who = m.get(1).map(|who| re!(r"(?i)\s*message=\d+$").replace(who.as_str(), ""));
        out += &text[last..tag.start()];
        out += &quote(&text[from..from + length], who.as_deref());
        last = from + length + "[/quote]".len();
        from = last;
    }
    out + &text[last..]
}

/// MyAnimeList forum posts: BBCode with HTML line breaks and entities.
fn bbcode(text: &str) -> String {
    let text = text.replace('\r', "");
    let mut text = re!(r"(?i)<br\s*/?>\n?").replace_all(&text, "\n").into_owned();
    for _ in 0..5 {
        text = quotes(&text);
    }
    let text = re!(r"(?is)\[b\](.*?)\[/b\]").replace_all(&text, "**$1**");
    let text = re!(r"(?is)\[i\](.*?)\[/i\]").replace_all(&text, "_${1}_");
    let text = re!(r"(?is)\[s\](.*?)\[/s\]").replace_all(&text, "~~$1~~");
    let text = re!(r"(?is)\[spoiler(?:=[^\]]*)?\](.*?)\[/spoiler\]").replace_all(&text, "~!$1!~");
    let text = re!(r"(?is)\[url=([^\]]+)\](.*?)\[/url\]").replace_all(&text, |m: &Captures| link(&m[2], &m[1]));
    let text = re!(r"(?is)\[url\](.*?)\[/url\]").replace_all(&text, |m: &Captures| link(&m[1], &m[1]));
    let text = re!(r"(?is)\[img[^\]]*\](.*?)\[/img\]").replace_all(&text, |m: &Captures| image(&m[1]));
    let text = re!(r"(?i)\[yt\]([\w-]{6,})\[/yt\]").replace_all(&text, "[YouTube video](https://youtu.be/$1)");
    let text = text.replace("[*]", "\n- ");
    // Any other tag ([color], [size]) goes, but not the [text](url) links made above.
    let text = re!(r"(?i)\[/?[a-z]+(?:=[^\]]*)?\]").replace_all(&text, |m: &Captures| {
        let tag = m.get(0).unwrap();
        if text[tag.end()..].starts_with('(') { tag.as_str().to_owned() } else { String::new() }
    });
    html(&text)
}

/// AniList's Markdown flavour: img(), youtube(), webm(), ~~~centre~~~ and inline HTML.
fn anilist(text: &str) -> String {
    let text = re!(r"(?i)img\d*%?\((https?:[^)~s]+)\)").replace_all(text, |m: &Captures| image(&m[1]));
    let text = re!(r"(?i)youtube\(([^)~s]+)\)").replace_all(&text, |m: &Captures| {
        let id = &m[1];
        link("YouTube video", &if re!(r"(?i)^https?:").is_match(id) { id.to_owned() } else { format!("https://youtu.be/{id}") })
    });
    let text = re!(r"(?i)webm\((https?:[^)~s]+)\)").replace_all(&text, |m: &Captures| link("video", &m[1]));
    html(&re!(r"(?s)~~~(.*?)~~~").replace_all(&text, "$1"))
}

#[derive(Serialize)]
pub(crate) struct LocalFile {
    query: String,
    episode: Option<u32>,
}

/// Title and episode of a video file name such as "[Group] Title - 03 [1080p].mkv".
pub(crate) fn local_file(name: &str) -> LocalFile {
    let base = re!(r"\.[^.]+$").replace(name, "");
    let stem = re!(r"^\s*\[[^\]]+\]\s*").replace(&base, "");
    let stem = re!(r"\[[^\]]*\]").replace_all(&stem, " ").replace(['.', '_'], " ");
    let coded = re!(r"(?i)\bS(\d{1,2})E(\d{1,4})\b").captures(&stem);
    let found = coded.or_else(|| re!(r"(?i)\s+-\s+(\d{1,4})(?:\s|$)|\b(?:episode|ep)\s*(\d{1,4})\b").captures(&stem));
    let digits = |index: usize| found.as_ref()?.get(index)?.as_str().parse::<u32>().ok();
    let start = found.as_ref().map_or(stem.len(), |m| m.get(0).unwrap().start());
    let query = re!(r"(?i)\b(?:\d{3,4}p|x26[45]|h\s*26[45]|HEVC|WEB\s*DL|BluRay|AAC|FLAC)\b.*$").replace(&stem[..start], "");
    let mut query = trim(&re!(r"\s+").replace_all(&query, " ")).to_owned();
    // Only SxxEyy names fill both groups.
    let season = digits(1).filter(|n| *n > 1 && digits(2).is_some());
    if let Some(n) = season {
        query += &format!(" Season {n}");
    }
    LocalFile { query: if query.is_empty() { base.into_owned() } else { query }, episode: digits(2).or_else(|| digits(1)) }
}
