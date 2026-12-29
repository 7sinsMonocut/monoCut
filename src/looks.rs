//! Copying effects from one item to another, as plain values.
use serde_json::{json, Value};

/// An empty look is the same as none, so it never becomes an undo step.
pub fn plain(look: Value) -> Value {
    match look.as_object() {
        Some(map) if map.is_empty() => Value::Null,
        _ => look,
    }
}

/// A look that keeps the label color of another one: the color marks an item, it is no effect.
pub fn labelled(mut look: Value, owner: &Value) -> Value {
    let label = owner["s"]["label"].as_str().unwrap_or_default();
    if let Some(s) = look.get_mut("s").and_then(Value::as_object_mut) {
        s.remove("label");
    }
    if !label.is_empty() {
        if !look.is_object() {
            look = json!({});
        }
        look["s"]["label"] = label.into();
    }
    plain(look)
}

/// Copied effects for another item. What an item shows is not an effect: its words, its drawing and its nest stay.
pub fn pasted(copied: &Value, owner: &Value) -> Value {
    let mut look = labelled(copied.clone(), owner);
    if !look.is_object() {
        look = json!({});
    }
    fn keep(to: &mut Value, from: &Value, name: &str) {
        if from[name].is_null() {
            if let Some(map) = to.as_object_mut() {
                map.remove(name);
            }
        } else {
            to[name] = from[name].clone();
        }
    }
    let shows = !owner["d"].is_null() || !owner["f"].is_null() || !owner["s"]["nest"].is_null();
    for name in ["d", "f"] {
        keep(&mut look, owner, name);
    }
    // The points of a drawn shape, or else of a copied mask.
    if !owner["p"].is_null() {
        look["p"] = owner["p"].clone();
    }
    for name in ["words", "nest", "sfx"] {
        if !look["s"].is_null() || !owner["s"][name].is_null() {
            keep(&mut look["s"], &owner["s"], name);
        }
    }
    if shows && (!look["v"].is_null() || !owner["v"]["ratio"].is_null()) {
        keep(&mut look["v"], &owner["v"], "ratio");
    }
    plain(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pasted_effects_leave_what_an_item_shows() {
        let copied = json!({"v": {"brightness": 80, "ratio": 20}, "s": {"words": "Other", "fx": "rim", "label": "rose"}, "f": {"fps": 24}});
        let drawing = json!({"v": {"ratio": 56}, "s": {"label": "mango"}, "f": {"fps": 12}});
        assert_eq!(
            pasted(&copied, &drawing),
            json!({"v": {"brightness": 80, "ratio": 56}, "s": {"fx": "rim", "label": "mango"}, "f": {"fps": 12}})
        );
        let text = pasted(&copied, &json!({"s": {"words": "Mine"}}));
        assert_eq!((&text["s"]["words"], &text["f"]), (&json!("Mine"), &Value::Null));
        // Nothing was copied: the effects go, the nest and the shape stay.
        assert_eq!(pasted(&Value::Null, &json!({"v": {"blur": 4}, "s": {"nest": "n1"}})), json!({"s": {"nest": "n1"}}));
        assert_eq!(pasted(&Value::Null, &json!({"p": [[0, 0]]})), json!({"p": [[0, 0]]}));
        assert_eq!(pasted(&Value::Null, &Value::Null), Value::Null);
    }
}
