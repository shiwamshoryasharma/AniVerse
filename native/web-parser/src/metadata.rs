use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub(crate) fn cards(input: Vec<Value>) -> Vec<Value> {
    input.iter().map(card).collect()
}

fn card(raw: &Value) -> Value {
    json!({
        "id": raw["id"], "idMal": raw["idMal"], "title": raw["title"],
        "cover": raw["coverImage"]["extraLarge"].as_str().or_else(|| raw["coverImage"]["large"].as_str()).unwrap_or(""),
        "coverColor": raw["coverImage"]["color"], "banner": raw["bannerImage"],
        "format": raw["format"], "status": raw["status"], "episodes": raw["episodes"],
        "duration": raw["duration"], "score": raw["averageScore"], "season": raw["season"],
        "seasonYear": raw["seasonYear"], "genres": array(&raw["genres"]), "isAdult": raw["isAdult"],
        "nextAiring": raw["nextAiringEpisode"], "startDate": raw["startDate"], "description": raw["description"]
    })
}

fn array(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

pub(crate) fn details(raw: Value) -> Value {
    let mut result = card(&raw);
    let fields = result.as_object_mut().unwrap();
    for key in [
        "source",
        "countryOfOrigin",
        "endDate",
        "popularity",
        "favourites",
        "trailer",
        "siteUrl",
    ] {
        fields.insert(key.into(), raw[key].clone());
    }
    for key in ["synonyms", "streamingEpisodes", "externalLinks"] {
        fields.insert(key.into(), json!(array(&raw[key])));
    }
    fields.insert(
        "studios".into(),
        array(&raw["studios"]["nodes"])
            .iter()
            .map(|node| node["name"].clone())
            .collect(),
    );
    fields.insert("tags".into(), array(&raw["tags"]).iter().map(|tag| {
        json!({"name": tag["name"], "rank": tag["rank"], "isSpoiler": tag["isMediaSpoiler"]})
    }).collect());
    fields.insert(
        "relations".into(),
        array(&raw["relations"]["edges"])
            .iter()
            .filter(|edge| edge["node"]["type"] == "ANIME")
            .map(|edge| json!({"relationType": edge["relationType"], "media": card(&edge["node"])}))
            .collect(),
    );
    fields.insert(
        "recommendations".into(),
        array(&raw["recommendations"]["nodes"])
            .iter()
            .filter_map(|node| {
                node.get("mediaRecommendation")
                    .filter(|node| !node.is_null())
            })
            .map(card)
            .collect(),
    );
    fields.insert("characters".into(), array(&raw["characters"]["edges"]).iter().map(|edge| {
        let voice = array(&edge["voiceActors"]).first().map(|actor| {
            json!({"name": actor["name"]["userPreferred"], "image": actor["image"]["medium"]})
        });
        json!({"name": edge["node"]["name"]["userPreferred"], "image": edge["node"]["image"]["medium"], "role": edge["role"], "voiceActor": voice})
    }).collect());
    result
}

#[derive(Deserialize)]
pub(crate) struct Search {
    query: String,
    candidates: Vec<Vec<String>>,
}

#[derive(Serialize)]
pub(crate) struct SearchResult<'a> {
    broader: Option<&'a str>,
    scores: Vec<f64>,
    order: Vec<usize>,
}

pub(crate) fn search(input: Search) -> Value {
    let words: Vec<&str> = input.query.split_whitespace().collect();
    let mut broad = words.iter().copied().filter(|word| {
        word.encode_utf16().count() >= 3 && !matches!(*word, "the" | "and" | "season" | "part")
    });
    let first = broad.next();
    let broader = broad.next().and(first);
    let scores: Vec<f64> = input
        .candidates
        .iter()
        .map(|aliases| {
            if words.is_empty() {
                return 0.0;
            }
            aliases
                .iter()
                .map(|title| {
                    if title == &input.query {
                        return 2.0;
                    }
                    if title.contains(&input.query) {
                        return 1.5;
                    }
                    words
                        .iter()
                        .map(|word| {
                            title
                                .split_whitespace()
                                .map(|candidate| word_score(word, candidate))
                                .fold(0.0, f64::max)
                        })
                        .sum::<f64>()
                        / words.len() as f64
                })
                .fold(0.0, f64::max)
        })
        .collect();
    let mut order: Vec<_> = (0..scores.len()).collect();
    order.sort_by(|&a, &b| scores[b].total_cmp(&scores[a]));
    json!(SearchResult {
        broader,
        scores,
        order
    })
}

fn word_score(a: &str, b: &str) -> f64 {
    if a == b {
        return 1.0;
    }
    let al = a.encode_utf16().count();
    if al >= 3 && b.starts_with(a) {
        return 0.95;
    }
    let bl = b.encode_utf16().count();
    if al.min(bl) < 4 || al.max(bl) > 128 || al.abs_diff(bl) > 2 {
        return 0.0;
    }
    let b: Vec<_> = b.encode_utf16().collect();
    let mut row: Vec<usize> = (0..=bl).collect();
    for (i, ch) in a.encode_utf16().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, right) in b.iter().enumerate() {
            let previous = row[j + 1];
            row[j + 1] = (row[j] + 1)
                .min(previous + 1)
                .min(diagonal + usize::from(ch != *right));
            diagonal = previous;
        }
    }
    let size = al.max(bl);
    if row[bl] <= (size / 5).max(1) {
        1.0 - row[bl] as f64 / size as f64
    } else {
        0.0
    }
}

const DAY: i64 = 86400;
const WEEK: i64 = 7 * DAY;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Slot {
    episode: u32,
    airing_at: i64,
}

#[derive(Deserialize)]
pub(crate) struct ForecastInput {
    next: Slot,
    total: Option<u32>,
    recent: Vec<Slot>,
    upcoming: Vec<Slot>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ForecastSlot {
    episode: u32,
    airing_at: i64,
    exact: bool,
}

pub(crate) fn forecast(input: ForecastInput) -> Vec<ForecastSlot> {
    let next = input.next;
    if next.episode == 0 || next.airing_at <= 0 || next.airing_at > i64::from(i32::MAX) {
        return Vec::new();
    }
    let exact: BTreeMap<_, _> = input
        .upcoming
        .into_iter()
        .filter(|slot| {
            slot.episode > next.episode
                && slot.airing_at >= next.airing_at
                && slot.airing_at <= i64::from(i32::MAX)
        })
        .chain(std::iter::once(next))
        .map(|slot| (slot.episode, slot.airing_at))
        .collect();
    let end = input
        .total
        .unwrap_or(next.episode.saturating_add(12))
        .max(next.episode)
        .min(next.episode.saturating_add(96));
    let step = cadence(&input.recent, next);
    let mut anchor = next;
    (next.episode..=end)
        .map(|episode| {
            let known_at = exact.get(&episode).copied();
            if let Some(airing_at) = known_at {
                anchor = Slot { episode, airing_at };
            }
            // When an intervening episode has no entry, keep its estimate at or before
            // the next confirmed broadcast, even if the usual interval is longer.
            let estimate = || {
                let projected = anchor.airing_at + i64::from(episode - anchor.episode) * step;
                exact
                    .range(episode..)
                    .next()
                    .map_or(projected, |(_, at)| projected.min(*at))
            };
            ForecastSlot {
                episode,
                airing_at: known_at.unwrap_or_else(estimate),
                exact: known_at.is_some(),
            }
        })
        .collect()
}

fn cadence(recent: &[Slot], next: Slot) -> i64 {
    let mut known: BTreeMap<_, _> = recent
        .iter()
        .filter(|slot| {
            slot.episode > 0
                && slot.episode < next.episode
                && slot.airing_at > 0
                && slot.airing_at <= next.airing_at
        })
        .map(|slot| (slot.episode, slot.airing_at))
        .collect();
    known.insert(next.episode, next.airing_at);
    let mut deltas: Vec<_> = known
        .iter()
        .zip(known.iter().skip(1))
        .rev()
        .take(8)
        .filter_map(|((left_episode, left), (right_episode, right))| {
            let difference = right - left;
            (right_episode - left_episode == 1 && (DAY / 2..=3 * WEEK).contains(&difference))
                .then_some(difference)
        })
        .collect();
    if deltas.len() < 2 {
        return WEEK;
    }
    deltas.sort_unstable();
    let median = deltas[(deltas.len() - 1) / 2];
    if deltas
        .iter()
        .filter(|delta| (*delta - median).abs() <= 3600)
        .count()
        >= 2
    {
        median
    } else {
        WEEK
    }
}
