//! Pipelines: ordered HTTP steps that pass values to each other.
//! Port of `flutter/lib/modules/pipelines`. Slice 7a holds the pure parts (references, value
//! resolution, assertions); the runner follows in 7b.

pub mod assertions;
pub mod authoring;
pub mod diagnostics;
pub mod duplicate;
pub mod editor;
pub mod expression;
pub mod model;
pub mod overrides;
pub mod preflight;
pub mod prepare;
pub mod redactor;
pub mod runner;
pub mod sensitivity;
pub mod summaries;
pub mod values;

#[cfg(test)]
mod tests {
    use super::assertions::{evaluate, is_valid};
    use super::expression::{
        PathPart, Reference, Responses, extract_references, parse_expression,
        parse_reference_value, parse_template, resolve_reference,
    };
    use super::values::{
        SensitivePath, ValueResolver, format_sensitive_paths, parse_sensitive_paths,
    };
    use serde_json::{Value, json};
    use std::collections::{HashMap, HashSet};

    fn prepare_fixtures() -> Value {
        let text = include_str!("../../../../../migration/fixtures/pipeline_7b_prepare.json");
        serde_json::from_str(text).expect("fixtures")
    }

    fn fixtures() -> Value {
        let text = include_str!("../../../../../migration/fixtures/pipeline_7a.json");
        serde_json::from_str(text).expect("fixtures")
    }

    fn part_json(part: &PathPart) -> Value {
        match part {
            PathPart::Key(k) => json!(k),
            PathPart::Index(i) => json!(i),
        }
    }

    fn ref_json(reference: &Reference) -> Value {
        match reference {
            Reference::Environment(key) => json!({ "env": key }),
            Reference::Step {
                step_id,
                field,
                path,
            } => json!({
                "stepId": step_id,
                "field": field,
                "path": path.iter().map(part_json).collect::<Vec<_>>(),
            }),
        }
    }

    fn outcome<T>(
        result: Result<T, super::expression::FormatError>,
        f: impl Fn(T) -> Value,
    ) -> Value {
        match result {
            Ok(value) => json!({ "ok": f(value) }),
            Err(_) => json!({ "error": true }),
        }
    }

    fn check(group: &str, actual: impl Fn(&Value) -> Value) {
        let fixtures = fixtures();
        let mut wrong = Vec::new();
        for case in fixtures[group].as_array().expect(group) {
            let mut expected = case.clone();
            expected.as_object_mut().unwrap().remove("input");
            let got = actual(&case["input"]);
            if got != expected {
                wrong.push(format!(
                    "{}\n  want {expected}\n  got  {got}",
                    case["input"]
                ));
            }
        }
        assert!(
            wrong.is_empty(),
            "{group}: {} differ\n{}",
            wrong.len(),
            wrong.iter().take(8).cloned().collect::<Vec<_>>().join("\n")
        );
    }

    #[test]
    fn expressions_match_dart() {
        check("expressions", |input| {
            outcome(parse_expression(input.as_str().unwrap()), |r| ref_json(&r))
        });
    }

    #[test]
    fn reference_objects_match_dart() {
        check("referenceObjects", |input| {
            outcome(parse_reference_value(input.as_object().unwrap()), |r| {
                ref_json(&r)
            })
        });
    }

    #[test]
    fn templates_match_dart() {
        check("templates", |input| {
            let text = input.as_str().unwrap();
            outcome(parse_template(text), |bindings| {
                Value::Array(
                    bindings
                        .iter()
                        .map(|b| json!({ "text": &text[b.start..b.end], "ref": ref_json(&b.reference) }))
                        .collect(),
                )
            })
        });
    }

    #[test]
    fn extracted_references_match_dart() {
        check("extract", |input| {
            outcome(extract_references(input.as_array().unwrap()), |refs| {
                Value::Array(refs.iter().map(ref_json).collect())
            })
        });
    }

    fn responses(fixtures: &Value) -> Responses {
        // The Dart exporter's shared responses, rebuilt from the same literals.
        let _ = fixtures;
        let all = json!({
            "s1": {
                "status": 200,
                "headers": {"Content-Type": "application/json", "Set-Cookie": "a=b", "X-Trace": "t-1"},
                "body": {"token": "abc", "items": [{"id": 1}, {"id": 2.5}], "n": null,
                         "nested": {"a": {"b": true}}, "weird key": "w", "ünï": "u"},
                "text": "raw text"
            },
            "s2": {"status": 404, "headers": {"X-Id": "7", "Accept": "x"}, "body": [1, 2, 3], "text": "x"},
            "s3": {"status": 204, "headers": {}, "body": null, "text": ""}
        });
        all.as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), v.as_object().unwrap().clone()))
            .collect()
    }

    fn environment() -> HashMap<String, String> {
        [
            ("A", "1"),
            ("baseUrl", "http://x"),
            ("secret", "shh"),
            ("with space", "v"),
            ("a.b", "dotted"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect()
    }

    #[test]
    fn reference_lookup_matches_dart() {
        let f = fixtures();
        let responses = responses(&f);
        check("resolveReferences", |input| {
            let reference = parse_expression(input.as_str().unwrap()).unwrap();
            let found = resolve_reference(&reference, &environment(), &responses);
            json!({ "found": found.is_some(), "value": found })
        });
    }

    fn path_of(value: &Value) -> SensitivePath {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|p| match p {
                Value::String(s) => PathPart::Key(s.clone()),
                other => PathPart::Index(other.as_i64().unwrap()),
            })
            .collect()
    }

    #[test]
    fn value_resolution_matches_dart() {
        let f = fixtures();
        let responses = responses(&f);
        let environment = environment();
        let contexts = f["valueContexts"].as_array().unwrap();
        let mut wrong = Vec::new();
        for case in f["values"].as_array().unwrap() {
            for (index, ctx) in contexts.iter().enumerate() {
                let secrets: HashSet<String> = ctx["secretKeys"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|s| s.as_str().unwrap().to_owned())
                    .collect();
                let paths: HashMap<String, Vec<SensitivePath>> = ctx["sensitivePaths"]
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(k, v)| {
                        (
                            k.clone(),
                            v.as_array().unwrap().iter().map(path_of).collect(),
                        )
                    })
                    .collect();
                let resolver = ValueResolver {
                    environment: &environment,
                    responses: &responses,
                    secret_environment_keys: &secrets,
                    sensitive_response_paths: &paths,
                };
                let got = match resolver.resolve_tracked(&case["input"]) {
                    Ok(r) => json!({ "value": r.value, "sensitive": r.sensitive }),
                    Err(e) => json!({ "message": e.0 }),
                };
                let want = &case["results"][index];
                if &got != want {
                    wrong.push(format!(
                        "{} ctx{index}\n  want {want}\n  got  {got}",
                        case["input"]
                    ));
                }
            }
        }
        assert!(
            wrong.is_empty(),
            "{} differ\n{}",
            wrong.len(),
            wrong.iter().take(8).cloned().collect::<Vec<_>>().join("\n")
        );
    }

    #[test]
    fn sensitive_paths_match_dart() {
        check("sensitivePaths", |input| {
            match parse_sensitive_paths(input.as_str().unwrap()) {
                Ok(paths) => json!({
                    "paths": paths.iter().map(|p| Value::Array(p.iter().map(part_json).collect())).collect::<Vec<_>>(),
                    "formatted": format_sensitive_paths(&paths),
                }),
                Err(message) => json!({ "message": message }),
            }
        });
    }

    #[test]
    fn assertions_match_dart() {
        let f = fixtures();
        let mut wrong = Vec::new();
        for case in f["assertions"].as_array().unwrap() {
            let defs = case["assertions"].as_array().unwrap();
            let results = evaluate(
                defs,
                case["status"].as_i64().unwrap(),
                case["body"].as_str().unwrap(),
                case["validUtf8"].as_bool().unwrap(),
            );
            let got: Vec<Value> = results
                .iter()
                .map(|r| {
                    json!({
                        "id": r.id, "status": serde_json::to_value(r.status).unwrap(),
                        "expected": r.expected, "actual": r.actual,
                    })
                })
                .collect();
            if Value::Array(got.clone()) != case["results"] {
                wrong.push(format!(
                    "{} status {} body {}\n  want {}\n  got  {}",
                    case["assertions"],
                    case["status"],
                    case["body"],
                    case["results"],
                    Value::Array(got)
                ));
            }
        }
        assert!(
            wrong.is_empty(),
            "{} differ\n{}",
            wrong.len(),
            wrong.iter().take(6).cloned().collect::<Vec<_>>().join("\n")
        );
    }

    #[test]
    fn assertion_validity_matches_dart() {
        for case in fixtures()["assertionValidity"].as_array().unwrap() {
            assert_eq!(
                is_valid(&case["input"]),
                case["valid"].as_bool().unwrap(),
                "{}",
                case["input"]
            );
        }
    }

    fn draft_from(json: &Value) -> crate::request::HttpRequestDraft {
        serde_json::from_value(json.clone()).expect("draft")
    }

    #[test]
    fn step_requests_match_dart() {
        use super::prepare::prepare_step_request;
        let f = prepare_fixtures();
        let shared = fixtures();
        let responses = responses(&shared);
        let environment: HashMap<String, String> = [
            ("baseUrl", "https://api.test"),
            ("token", "tok en"),
            ("A", "1"),
            ("path", "/v1/items"),
            ("nested", "{{A}}-x"),
            ("full", "https://full.test/a?b=1"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect();
        // Dart answers the same shared responses, but its 7b set differs from 7a's.
        let responses = {
            let mut r = responses;
            let all = json!({
                "s1": {"status": 200, "headers": {"Content-Type": "application/json", "X-Trace": "t-1"},
                    "body": {"token": "abc", "items": [{"id": 1}, {"id": 2.5}], "n": null, "big": 1e21,
                        "tiny": 1.5e-7, "whole": 3.0, "text": "line\nbreak \"q\" \u{e9} \u{2028}",
                        "nested": {"a": 1, "b": [true, null]}}, "text": "raw text"},
                "s2": {"status": 404, "headers": {"X-Id": "7"}, "body": [1, 2, 3], "text": "x"}
            });
            r.clear();
            for (k, v) in all.as_object().unwrap() {
                r.insert(k.clone(), v.as_object().unwrap().clone());
            }
            r
        };
        let (secrets, paths) = (HashSet::new(), HashMap::new());
        let resolver = ValueResolver {
            environment: &environment,
            responses: &responses,
            secret_environment_keys: &secrets,
            sensitive_response_paths: &paths,
        };
        let mut wrong = Vec::new();
        let mut kept_fragments = 0;
        for case in f["prepare"].as_array().unwrap() {
            let overrides = case["overrides"].as_array().unwrap();
            let got = prepare_step_request(&draft_from(&case["draft"]), overrides, &resolver);
            let label = format!("{} / {}", case["draft"]["url"], case["overrideName"]);
            if case.get("crash").is_some() {
                if got.is_ok() {
                    wrong.push(format!("{label}: Dart crashed, Rust succeeded"));
                }
                continue;
            }
            match (got, case.get("ok")) {
                (Ok(request), Some(want)) => {
                    let mut dart_url = url::Url::parse(want["url"].as_str().unwrap()).unwrap();
                    // Dart cut the fragment at its `?` when no query was left (BUGS.md B19).
                    if dart_url.as_str() == "https://api.test/#frag" {
                        dart_url.set_fragment(Some("frag?a=1"));
                        kept_fragments += 1;
                    }
                    let headers: Vec<Value> =
                        request.headers.iter().map(|(k, v)| json!([k, v])).collect();
                    let multipart = request
                        .multipart
                        .as_ref()
                        .map(|m| Value::Array(m.iter().map(|(k, v)| json!([k, v])).collect()))
                        .unwrap_or(Value::Null);
                    let same = request.method.as_str() == want["method"].as_str().unwrap()
                        && request.url == dart_url
                        && Value::Array(headers.clone()) == want["headers"]
                        && json!(request.body) == want["body"]
                        && multipart == want["multipart"];
                    if !same {
                        wrong.push(format!(
                            "{label}\n  want {want}\n  got  {} {} {headers:?} {:?}",
                            request.method.as_str(),
                            request.url,
                            request.body
                        ));
                    }
                }
                (Err(failure), None) => {
                    if failure.message() != case["message"].as_str().unwrap() {
                        wrong.push(format!(
                            "{label}: want '{}' got '{}'",
                            case["message"],
                            failure.message()
                        ));
                    }
                }
                (got, want) => wrong.push(format!("{label}: want {want:?} got {got:?}")),
            }
        }
        assert_eq!(kept_fragments, 3);
        assert!(
            wrong.is_empty(),
            "{} differ\n{}",
            wrong.len(),
            wrong
                .iter()
                .take(10)
                .cloned()
                .collect::<Vec<_>>()
                .join("\n")
        );
    }

    #[test]
    fn inherited_urls_match_dart() {
        use super::prepare::filter_inherited_url;
        let f = prepare_fixtures();
        let environment: HashMap<String, String> = [("baseUrl", "https://api.test"), ("A", "1")]
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v.to_owned()))
            .collect();
        let variables = crate::variables::VariableResolver::new(&environment);
        for case in f["filter"].as_array().unwrap() {
            let overrides: Vec<Value> = case["keys"]
                .as_array()
                .unwrap()
                .iter()
                .map(|k| json!({"target": {"kind": "query", "key": k}, "operation": "remove"}))
                .collect();
            let got = filter_inherited_url(case["url"].as_str().unwrap(), &overrides, &variables);
            match case["result"].as_str() {
                Some(want) => assert_eq!(got.as_deref().ok(), Some(want), "{}", case["url"]),
                None => assert!(got.is_err(), "Dart crashed on {}", case["url"]),
            }
        }
    }
}

#[cfg(test)]
mod check_tests {
    use super::diagnostics::describe;
    use super::expression::PathPart;
    use super::model::{Step, parse_definition};
    use super::preflight::{Context, validate};
    use super::redactor::{Rules, redact, redact_expected_values};
    use super::sensitivity::{contains_secrets, secret_keys};
    use super::values::{SensitivePath, ValueResolver};
    use crate::request::{HttpMethod, HttpRequestDraft, PreparedRequest};
    use serde_json::{Value, json};
    use std::collections::{HashMap, HashSet};

    fn fixtures() -> Value {
        let text = include_str!("../../../../../migration/fixtures/pipeline_7b_checks.json");
        serde_json::from_str(text).expect("fixtures")
    }

    fn strings(value: &Value) -> Vec<String> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s.as_str().unwrap().to_owned())
            .collect()
    }

    fn paths(value: &Value) -> Vec<SensitivePath> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|path| {
                path.as_array()
                    .unwrap()
                    .iter()
                    .map(|p| match p.as_str() {
                        Some(s) => PathPart::Key(s.into()),
                        None => PathPart::Index(p.as_i64().unwrap()),
                    })
                    .collect()
            })
            .collect()
    }

    fn headers(value: &Value) -> Vec<(String, Vec<String>)> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|h| (h[0].as_str().unwrap().to_owned(), strings(&h[1])))
            .collect()
    }

    fn report(name: &str, wrong: &[String]) {
        assert!(
            wrong.is_empty(),
            "{name}: {} differ\n{}",
            wrong.len(),
            wrong.iter().take(8).cloned().collect::<Vec<_>>().join("\n")
        );
    }

    #[test]
    fn previews_match_dart() {
        let f = fixtures();
        let mut wrong = Vec::new();
        for case in f["redact"].as_array().unwrap() {
            let (secrets, marked) = (strings(&case["secrets"]), paths(&case["paths"]));
            let rules = Rules {
                sensitive: case["sensitive"].as_bool().unwrap(),
                sensitive_paths: &marked,
                secret_values: &secrets,
            };
            let got = redact(
                case["body"].as_str().unwrap(),
                case["valid"].as_bool().unwrap(),
                &headers(&case["headers"]),
                &rules,
                case["max"].as_u64().unwrap() as usize,
            );
            if got.text != case["text"].as_str().unwrap()
                || got.truncated != case["truncated"].as_bool().unwrap()
                || got.contains_sensitive_data != case["contains"].as_bool().unwrap()
            {
                wrong.push(format!("{case}\n  got {got:?}"));
            }
        }
        report("redact", &wrong);
    }

    #[test]
    fn expected_values_match_dart() {
        let f = fixtures();
        let definitions = f["expectedAssertions"].as_array().unwrap();
        let response_headers = vec![
            (
                "content-type".to_owned(),
                vec!["application/json".to_owned()],
            ),
            (
                "set-cookie".to_owned(),
                vec!["sid=9".to_owned(), "z9".to_owned()],
            ),
        ];
        let mut wrong = Vec::new();
        for case in f["expected"].as_array().unwrap() {
            let (secrets, marked) = (strings(&case["secrets"]), paths(&case["paths"]));
            let rules = Rules {
                sensitive: false,
                sensitive_paths: &marked,
                secret_values: &secrets,
            };
            let got = redact_expected_values(
                case["body"].as_str().unwrap(),
                true,
                &response_headers,
                &rules,
                definitions,
            );
            if json!(got) != case["result"] {
                wrong.push(format!(
                    "{} {} {}\n  want {}\n  got {}",
                    case["body"],
                    case["secrets"],
                    case["paths"],
                    case["result"],
                    json!(got)
                ));
            }
        }
        report("expected", &wrong);
    }

    #[test]
    fn input_sensitivity_matches_dart() {
        let f = fixtures();
        let environment: HashMap<String, String> = [
            ("plain", "p"),
            ("secretOne", "shh"),
            ("viaSecret", "x{{secretOne}}"),
            ("viaVia", "{{viaSecret}}"),
            ("jsonBits", "{\"password\":1}"),
            ("loopA", "{{loopB}}"),
            ("loopB", "{{loopA}}"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect();
        let secrets = secret_keys(&environment, &HashSet::from(["secretOne".to_owned()]));
        let mut sorted: Vec<&String> = secrets.iter().collect();
        sorted.sort();
        assert_eq!(json!(sorted), f["secretKeys"]);
        let (responses, marked) = (HashMap::new(), HashMap::new());
        let resolver = ValueResolver {
            environment: &environment,
            responses: &responses,
            secret_environment_keys: &secrets,
            sensitive_response_paths: &marked,
        };
        let mut wrong = Vec::new();
        for case in f["sensitivity"].as_array().unwrap() {
            let draft: HttpRequestDraft = serde_json::from_value(case["draft"].clone()).unwrap();
            let step = Step {
                id: "s".into(),
                name: "n".into(),
                request_id: "r".into(),
                enabled: true,
                timeout_ms: None,
                overrides: case["overrides"].as_array().unwrap().clone(),
                assertions: Vec::new(),
                sensitive_paths: Vec::new(),
            };
            let got = contains_secrets(&step, &draft, &resolver);
            // Where Dart throws, the safe answer is "secret" or "not": only note real answers.
            if let Some(want) = case["result"].as_bool()
                && got != want
            {
                wrong.push(format!(
                    "{} {}: want {want}",
                    case["draft"], case["overrides"]
                ));
            }
        }
        report("sensitivity", &wrong);
    }

    #[test]
    fn definitions_match_dart() {
        let f = fixtures();
        let mut wrong = Vec::new();
        for case in f["definitions"].as_array().unwrap() {
            let got = match parse_definition(case["version"].as_i64().unwrap(), &case["definition"])
            {
                Ok(steps) => json!({ "steps": steps.iter().map(|s| json!({
                    "id": s.id, "enabled": s.enabled, "timeoutMs": s.timeout_ms,
                    "paths": s.sensitive_paths.len()
                })).collect::<Vec<_>>() }),
                Err(e) => json!({ "format": e.0 }),
            };
            if got != case["result"] {
                wrong.push(format!(
                    "{}\n  want {}\n  got {got}",
                    case["definition"], case["result"]
                ));
            }
        }
        report("definitions", &wrong);
    }

    #[test]
    fn preflight_matches_dart() {
        let f = fixtures();
        let drafts: HashMap<String, HttpRequestDraft> = f["preflightDrafts"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), serde_json::from_value(v.clone()).unwrap()))
            .collect();
        let environment: HashMap<String, String> = [
            ("host", "https://h.test"),
            ("bad", "ftp://x"),
            ("nested", "{{deeper}}/x"),
            ("kn", "key"),
            ("hk", "hdr"),
            ("q", "1"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect();
        let mut wrong = Vec::new();
        for case in f["preflight"].as_array().unwrap() {
            let full = case["mode"] == "full";
            let steps = parse_definition(1, &case["definition"]).expect("definition");
            let context = Context {
                available_request_ids: drafts.keys().cloned().collect(),
                environment_keys: environment.keys().cloned().collect(),
                request_drafts: full.then_some(&drafts),
                environment_values: full.then_some(&environment),
                missing_device_secrets: ["secretK", "tok"].map(str::to_owned).into(),
            };
            let got = json!(validate(&steps, &context));
            // The order of two missing names found in one field is the resolver's.
            if got != case["issues"] {
                wrong.push(format!(
                    "{} {}\n  want {}\n  got  {got}",
                    case["name"], case["mode"], case["issues"]
                ));
            }
        }
        report("preflight", &wrong);
    }

    #[test]
    fn diagnostics_match_dart() {
        let f = fixtures();
        let secrets = vec!["s3cr3t".to_owned()];
        let mut wrong = Vec::new();
        for case in f["diagnostics"].as_array().unwrap() {
            let pairs: Vec<(String, String)> = case["headers"]
                .as_array()
                .unwrap()
                .iter()
                .map(|h| (h[0].as_str().unwrap().into(), h[1].as_str().unwrap().into()))
                .collect();
            let request = PreparedRequest {
                method: HttpMethod::Post,
                url: url::Url::parse(case["url"].as_str().unwrap()).unwrap(),
                headers: pairs,
                body: case["body"].as_str().map(str::to_owned),
                multipart: case["multipart"]
                    .as_bool()
                    .unwrap()
                    .then(|| vec![("a".into(), "b".into())]),
            };
            let got = json!(describe(
                &request,
                case["sensitive"].as_bool().unwrap(),
                &secrets
            ));
            if got != case["result"] {
                wrong.push(format!(
                    "{:.200}\n  want {:.400}\n  got  {:.400}",
                    case["url"].to_string(),
                    case["result"].to_string(),
                    got.to_string()
                ));
            }
        }
        report("diagnostics", &wrong);
    }
}
