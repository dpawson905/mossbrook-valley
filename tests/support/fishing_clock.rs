use laravel::time::Timestamp;
use serde_json::{Value, json};

pub fn bite_time(line: &Value) -> Timestamp {
    Timestamp::from_millisecond(line["bite_at_ms"].as_i64().unwrap()).unwrap()
}

pub fn current_fishing(fishing: &Value) -> Value {
    let mut expected = fishing.clone();
    expected["server_time_ms"] = json!(laravel::now().timestamp().as_millisecond());
    expected
}

pub fn after_bite(fishing: &Value) -> Value {
    assert_eq!(fishing["cast"]["outcome"], "waiting");
    let mut expected = current_fishing(fishing);
    expected["cast"]["outcome"] = json!("bite");
    expected
}
