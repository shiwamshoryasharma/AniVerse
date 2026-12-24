//! List reconciliation between AniVerse and connected services, and the watch planner.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Clone, Deserialize, Serialize)]
struct Entry {
    status: String,
    progress: f64,
    score: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Local {
    state: Option<Entry>,
    updated_at: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Remote {
    state: Entry,
    updated_at: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Merge {
    local: Local,
    remotes: HashMap<String, Remote>,
    targets: Vec<String>,
    last_sync_at: HashMap<String, Option<f64>>,
    pending_local: bool,
}

/// MyAnimeList keeps whole-number scores. A missing local score never clears a service's score.
fn same(want: &Entry, have: &Entry, provider: &str) -> bool {
    if want.status != have.status || want.progress != have.progress {
        return false;
    }
    let steps = if provider == "mal" { 1.0 } else { 10.0 };
    match (want.score, have.score) {
        (None, _) => true,
        (Some(_), None) => false,
        (Some(want), Some(have)) => (want * steps).round() == (have * steps).round(),
    }
}

/// Two-way merge for one title. The newest edit wins; ties keep AniVerse's version, which is usually
/// the same edit. A title missing from a service is only pushed there if it changed after that
/// service's last sync, so a removal made on the service isn't undone.
pub(crate) fn reconcile(input: Merge) -> Value {
    let local = &input.local;
    let mut winner: Option<(&String, &Remote)> = None;
    let mut newest = local.updated_at;
    for provider in &input.targets {
        if let Some(remote) = input.remotes.get(provider).filter(|remote| remote.updated_at > newest) {
            newest = remote.updated_at;
            winner = Some((provider, remote));
        }
    }
    let mut apply = None;
    let mut last = local.state.clone();
    if let Some((from, remote)) = winner {
        // A service without a score keeps AniVerse's score rather than erasing it.
        let score = remote.state.score.or(local.state.as_ref().and_then(|state| state.score));
        let state = Entry { score, ..remote.state.clone() };
        if !local.state.as_ref().is_some_and(|have| same(&state, have, from) && have.score == score) {
            apply = Some(json!({"from": from, "state": state, "updatedAt": newest}));
        }
        last = Some(state);
    }
    let from = winner.map(|(provider, _)| provider);
    let push: Vec<_> = input.targets.iter().filter(|provider| Some(*provider) != from).filter(|provider| {
        match (&last, input.remotes.get(*provider)) {
            (None, remote) => remote.is_some(), // removed in AniVerse after the service's last edit
            (Some(want), Some(remote)) => !same(want, &remote.state, provider),
            (Some(_), None) => input.last_sync_at.get(*provider).copied().flatten().is_none_or(|at| newest > at),
        }
    }).collect();
    json!({"conflict": input.pending_local && apply.is_some(), "apply": apply, "push": push, "drop": Vec::from_iter(from)})
}

#[derive(Deserialize)]
struct Candidate {
    media: Value,
    progress: i64,
    available: i64,
    minutes: f64,
    estimated: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Plan {
    candidates: Vec<Candidate>,
    budget: f64,
    start_date: String,
}

/// Seven days of episodes, taking titles in turn while they fit the daily budget.
pub(crate) fn plan(input: Plan) -> Value {
    if !(5.0..=360.0).contains(&input.budget) {
        return json!({"error": "Choose a daily budget from 5 to 360 minutes."});
    }
    let Some(start) = day_number(&input.start_date) else {
        return json!({"error": "Choose a valid start date."});
    };
    let mut queue = input.candidates;
    let mut cursor = 0;
    let days: Vec<_> = (0..7).map(|day| {
        let (mut items, mut minutes) = (Vec::new(), 0.0);
        let mut misses = 0;
        while misses < queue.len() {
            let index = cursor % queue.len();
            cursor += 1;
            let entry = &mut queue[index];
            if entry.progress < entry.available && entry.minutes > 0.0 && minutes + entry.minutes <= input.budget {
                entry.progress += 1;
                minutes += entry.minutes;
                items.push(json!({"media": entry.media, "episode": entry.progress, "minutes": entry.minutes, "estimated": entry.estimated}));
                misses = 0;
            } else {
                misses += 1;
            }
        }
        json!({"date": date(start + day), "minutes": minutes, "items": items})
    }).collect();
    let unscheduled: i64 = queue.iter().map(|entry| (entry.available - entry.progress).max(0)).sum();
    json!({"budget": input.budget, "days": days, "unscheduled": unscheduled})
}

/// Days since 1970-01-01 of a real YYYY-MM-DD date (Howard Hinnant's days_from_civil).
fn day_number(text: &str) -> Option<i64> {
    let shape = text.len() == 10 && text.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
    if !shape {
        return None;
    }
    let (year, month, day): (i64, i64, i64) = (text[..4].parse().ok()?, text[5..7].parse().ok()?, text[8..].parse().ok()?);
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let of_era = y - era * 400;
    let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468;
    (date(days) == text).then_some(days) // rejects 31 February and month 13
}

fn date(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let of_era = z - era * 146_097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * of_year + 2) / 153;
    let month = shifted + if shifted < 10 { 3 } else { -9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{:02}", of_year - (153 * shifted + 2) / 5 + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_round_trip_and_impossible_ones_are_rejected() {
        for text in ["1970-01-01", "2024-02-29", "2026-12-31", "2000-03-01"] {
            assert_eq!(date(day_number(text).unwrap()), text);
        }
        assert_eq!(day_number("1970-01-02"), Some(1));
        for text in ["2026-02-29", "2026-13-01", "2026-1-01", "2026-04-31"] {
            assert_eq!(day_number(text), None);
        }
    }
}
