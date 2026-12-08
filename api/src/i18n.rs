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
        Value::Object(map) => map.values_mut().for_each(|x| localize(x, lang)),
        Value::Array(items) => items.iter_mut().for_each(|x| localize(x, lang)),
        _ => {}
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
    fn unknown_language_is_russian() {
        assert_eq!(pick(Some("de")), "ru");
        assert_eq!(pick(Some("en")), "en");
        assert_eq!(pick(None), "ru");
    }
}
