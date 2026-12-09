//! Localized text lives in the database as `{"ru": ..., "en": ...}`. The public API returns one language.

use serde_json::{Map, Value};

pub const LOCALES: &[&str] = &["ru", "en"];
pub const DEFAULT: &str = "ru";

/// The language of a request: `?lang=en`, anything else is Russian.
pub fn pick(raw: Option<&str>) -> &'static str {
    LOCALES.iter().copied().find(|l| Some(*l) == raw).unwrap_or(DEFAULT)
}

/// An object whose keys are all locale codes is a localized value.
fn is_localized(map: &Map<String, Value>) -> bool {
    !map.is_empty() && map.keys().all(|k| LOCALES.contains(&k.as_str()))
}

fn is_blank(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.trim().is_empty(),
        Value::Array(a) => a.is_empty(),
        _ => false,
    }
}

/// Replaces every localized value inside `v` with its `lang` version.
/// An empty translation falls back to the default language, so a page never shows a hole.
pub fn localize(v: &mut Value, lang: &str) {
    match v {
        Value::Object(map) if is_localized(map) => {
            let mut chosen = [lang, DEFAULT]
                .iter()
                .find_map(|l| map.get(*l).filter(|x| !is_blank(x)))
                .or_else(|| map.get(lang))
                .or_else(|| map.get(DEFAULT))
                .cloned()
                .unwrap_or(Value::Null);
            localize(&mut chosen, lang);
            *v = chosen;
        }
        Value::Object(map) => map.iter_mut().for_each(|(key, x)| {
            // A course's subtitle is its name in the reader's language (on the Russian site, the Russian name of an
            // English-titled course). Shown in another language it would be a stray line of Russian, so it has no fallback.
            let untranslated =
                key == "subtitle" && lang != DEFAULT && x.as_object().is_some_and(|m| is_localized(m) && m.get(lang).is_none_or(is_blank));
            if untranslated {
                *x = Value::String(String::new());
                return;
            }
            if key == "program"
                && let Value::Array(items) = x
            {
                program_for(items, lang);
            }
            localize(x, lang)
        }),
        Value::Array(items) => items.iter_mut().for_each(|x| localize(x, lang)),
        _ => {}
    }
}

/// A course programme may be longer in one language than in the other: the two were written separately.
/// So an item belongs to a language when it has a title in it, and its topics are that language's own.
/// A programme with no translation at all is shown in the default language.
fn program_for(items: &mut Vec<Value>, lang: &str) {
    let has = |m: &Value, l: &str| m.get("title").and_then(|t| t.get(l)).is_some_and(|x| !is_blank(x));
    let own = if items.iter().any(|m| has(m, lang)) { lang } else { DEFAULT };
    if !items.iter().any(|m| has(m, own)) {
        return;
    }
    items.retain(|m| has(m, own));
    if own == DEFAULT {
        return;
    }
    for m in items.iter_mut() {
        let Some(topics) = m.get("topics").and_then(Value::as_object).filter(|t| is_localized(t)) else { continue };
        let picked = topics.get(own).cloned().unwrap_or_else(|| Value::Array(vec![]));
        m["topics"] = picked;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_language_and_falls_back() {
        let mut v = json!({
            "title": { "ru": "Курс", "en": "Course" },
            "sub": { "ru": "Только по-русски", "en": "" },
            "topics": { "ru": ["а", "б"], "en": [] },
            "program": [{ "title": { "ru": "Модуль", "en": "Module" }, "n": 1 }],
            "plain": { "id": 7 }
        });
        localize(&mut v, "en");
        assert_eq!(
            v,
            json!({ "title": "Course", "sub": "Только по-русски", "topics": ["а", "б"], "program": [{ "title": "Module", "n": 1 }], "plain": { "id": 7 } })
        );
    }

    #[test]
    fn a_subtitle_is_not_borrowed_from_russian() {
        let mut v = json!([{ "title": { "ru": "CCNA" }, "subtitle": { "ru": "Сетевые решения Cisco" } }, { "subtitle": { "ru": "Основы", "en": "Basics" } }]);
        let mut ru = v.clone();
        localize(&mut v, "en");
        assert_eq!(v, json!([{ "title": "CCNA", "subtitle": "" }, { "subtitle": "Basics" }]));
        localize(&mut ru, "ru");
        assert_eq!(ru[0]["subtitle"], "Сетевые решения Cisco");
    }

    #[test]
    fn each_language_has_its_own_programme() {
        let course = json!({ "program": [
            { "title": { "ru": "Сети", "en": "Networks" }, "topics": { "ru": ["IP", "TCP"], "en": [] } },
            { "title": { "ru": "Безопасность" }, "topics": { "ru": ["ACL"] } },
            { "title": { "ru": "", "en": "Automation" }, "topics": { "ru": [], "en": ["APIs"] } }
        ]});
        let (mut ru, mut en) = (course.clone(), course);
        localize(&mut ru, "ru");
        assert_eq!(ru["program"], json!([{ "title": "Сети", "topics": ["IP", "TCP"] }, { "title": "Безопасность", "topics": ["ACL"] }]));
        localize(&mut en, "en");
        assert_eq!(en["program"], json!([{ "title": "Networks", "topics": [] }, { "title": "Automation", "topics": ["APIs"] }]));

        // not translated at all: the Russian programme is shown as it is
        let mut plain = json!({ "program": [{ "title": { "ru": "Сети" }, "topics": { "ru": ["IP"] } }] });
        localize(&mut plain, "en");
        assert_eq!(plain["program"], json!([{ "title": "Сети", "topics": ["IP"] }]));
    }

    #[test]
    fn unknown_language_is_russian() {
        assert_eq!(pick(Some("de")), "ru");
        assert_eq!(pick(Some("en")), "en");
        assert_eq!(pick(None), "ru");
    }
}
