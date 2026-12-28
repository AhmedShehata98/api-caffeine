//! Checks a pipeline before it runs. Port of `pipeline_preflight.dart` and
//! `pipeline_inherited_variables.dart`, plus `pipeline_environment.dart`.

use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use ts_rs::TS;

use super::assertions::is_valid;
use super::expression::{Reference, extract_references};
use super::model::Step;
use super::prepare::filter_inherited_url;
use super::values::ValueResolver;
use crate::request::{ApiKeyLocation, BodyType, HttpRequestDraft, RequestAuth, parse_url};
use crate::variables::VariableResolver;

static HEADER_NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+\z").expect("header pattern is valid")
});

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum Target {
    Request,
    Timeout,
    Header,
    Query,
    Url,
    Body,
    Assertions,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct Issue {
    pub message: String,
    pub step_id: Option<String>,
    pub target: Option<Target>,
}

#[derive(Default)]
pub struct Context<'a> {
    pub available_request_ids: HashSet<String>,
    pub environment_keys: HashSet<String>,
    pub request_drafts: Option<&'a HashMap<String, HttpRequestDraft>>,
    pub environment_values: Option<&'a HashMap<String, String>>,
    pub missing_device_secrets: HashSet<String>,
}

/// The names a variable still lacks after expanding nested references.
pub fn unresolved_variable(values: &HashMap<String, String>, key: &str) -> Vec<String> {
    match values.get(key) {
        None => vec![key.to_owned()],
        Some(value) => VariableResolver::new(values).resolve(value).unresolved,
    }
}

/// The values of `keys` with nested references expanded; incomplete ones are left out.
pub fn expand_environment<'k>(
    values: &HashMap<String, String>,
    keys: impl IntoIterator<Item = &'k String>,
) -> HashMap<String, String> {
    let resolver = VariableResolver::new(values);
    keys.into_iter()
        .filter_map(|key| {
            let resolved = resolver.resolve(values.get(key)?);
            resolved
                .unresolved
                .is_empty()
                .then(|| (key.clone(), resolved.text))
        })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Source {
    Url,
    Header,
    Auth,
    Body,
}

/// Unresolved variables in the saved fields that will actually be sent.
pub(super) fn unresolved_by_source(
    step: &Step,
    draft: &HttpRequestDraft,
    environment: &HashMap<String, String>,
) -> Vec<(String, Vec<Source>)> {
    let resolver = VariableResolver::new(environment);
    let mut missing: Vec<(String, Vec<Source>)> = Vec::new();
    let mut check = |text: &str, source: Source| {
        for name in resolver.resolve(text).unresolved {
            match missing.iter_mut().find(|(n, _)| *n == name) {
                Some((_, sources)) if sources.contains(&source) => {}
                Some((_, sources)) => sources.push(source),
                None => missing.push((name, vec![source])),
            }
        }
    };
    let targets: Vec<&Value> = step
        .overrides
        .iter()
        .filter_map(|o| o.get("target").filter(|t| t.is_object()))
        .collect();
    let overridden = |kind: &str, key: Option<&str>| {
        targets.iter().any(|target| {
            if target.get("kind").and_then(Value::as_str) != Some(kind) {
                return false;
            }
            let Some(key) = key else { return true };
            let Some(target_key) = target.get("key").and_then(Value::as_str) else {
                return false;
            };
            if kind == "header" {
                target_key.to_lowercase() == key.to_lowercase()
            } else {
                target_key == key
            }
        })
    };
    if !overridden("url", None) {
        // A URL Dart would crash on (BUGS.md B18) reports nothing here; sending it fails.
        if let Ok(url) = filter_inherited_url(&draft.url, &step.overrides, &resolver) {
            check(&url, Source::Url);
        }
    }
    for header in draft.headers.iter().filter(|h| h.enabled) {
        check(&header.key, Source::Header);
        let key = resolver.apply(&header.key);
        let overwritten = match &draft.auth {
            RequestAuth::Bearer { .. } | RequestAuth::Basic { .. } => {
                key.to_lowercase() == "authorization"
            }
            RequestAuth::ApiKey { name, location, .. } => {
                let name = resolver.apply(name);
                *location == ApiKeyLocation::Header
                    && !name.is_empty()
                    && name.to_lowercase() == key.to_lowercase()
            }
            RequestAuth::None => false,
        };
        if !key.trim_matches(crate::request::is_dart_space).is_empty()
            && !overridden("header", Some(&key))
            && !overwritten
        {
            check(&header.value, Source::Header);
        }
    }
    match &draft.auth {
        RequestAuth::None => {}
        RequestAuth::Bearer { token } => {
            if !overridden("header", Some("Authorization")) {
                check(token, Source::Auth);
            }
        }
        RequestAuth::Basic { username, password } => {
            if !overridden("header", Some("Authorization")) {
                check(username, Source::Auth);
                check(password, Source::Auth);
            }
        }
        RequestAuth::ApiKey {
            name,
            value,
            location,
        } => {
            check(name, Source::Auth);
            let resolved = resolver.apply(name);
            let kind = if *location == ApiKeyLocation::Header {
                "header"
            } else {
                "query"
            };
            if !resolved.is_empty() && !overridden(kind, Some(&resolved)) {
                check(value, Source::Auth);
            }
        }
    }
    if !overridden("body", None) {
        match draft.body.kind {
            BodyType::Json | BodyType::Raw => check(&draft.body.text, Source::Body),
            BodyType::Graphql => {
                check(&draft.body.text, Source::Body);
                if let Some(graphql) = &draft.body.graphql {
                    check(&graphql.variables, Source::Body);
                }
            }
            BodyType::FormData | BodyType::UrlEncoded => {
                for field in draft.body.fields.iter().filter(|f| f.enabled) {
                    check(&field.key, Source::Body);
                    if !field
                        .key
                        .trim_matches(crate::request::is_dart_space)
                        .is_empty()
                    {
                        check(&field.value, Source::Body);
                    }
                }
            }
            BodyType::None => {}
        }
    }
    missing
}

fn override_target(item: &Value) -> Option<Target> {
    match item.get("target")?.get("kind")?.as_str()? {
        "header" => Some(Target::Header),
        "query" => Some(Target::Query),
        "url" => Some(Target::Url),
        "body" => Some(Target::Body),
        _ => None,
    }
}

fn valid_override(item: &Value) -> bool {
    let Some(target) = item.get("target").filter(|t| t.is_object()) else {
        return false;
    };
    let set = match item.get("operation").and_then(Value::as_str) {
        Some("set") => true,
        Some("remove") => false,
        _ => return false,
    };
    if set != item.get("value").is_some() {
        return false;
    }
    let key = target.get("key").and_then(Value::as_str);
    match target.get("kind").and_then(Value::as_str) {
        Some("url") => set,
        Some("body") => true,
        Some("header") => key.is_some_and(|k| HEADER_NAME.is_match(k)),
        Some("query") => key.is_some_and(|k| !k.is_empty()),
        _ => false,
    }
}

/// An override URL that is already known to be unusable. Step outputs exist only at run time.
fn invalid_destination(
    template: &Value,
    bindings: &[Reference],
    environment: Option<&HashMap<String, String>>,
) -> bool {
    let mut keys = Vec::new();
    for binding in bindings {
        match binding {
            Reference::Environment(key) => keys.push(key),
            Reference::Step { .. } => return false,
        }
    }
    if environment.is_none() && !bindings.is_empty() {
        return false;
    }
    let expanded = environment.map_or_else(HashMap::new, |env| expand_environment(env, keys));
    let (responses, secrets, paths) = (HashMap::new(), HashSet::new(), HashMap::new());
    let resolver = ValueResolver {
        environment: &expanded,
        responses: &responses,
        secret_environment_keys: &secrets,
        sensitive_response_paths: &paths,
    };
    match resolver.resolve(template) {
        Err(_) => false,
        Ok(Value::String(url)) => parse_url(&url).is_none(),
        Ok(_) => true,
    }
}

pub fn validate(steps: &[Step], context: &Context) -> Vec<Issue> {
    let missing_message = |key: &str| {
        if context.missing_device_secrets.contains(key) {
            format!("Set environment secret \"{key}\" on this device.")
        } else {
            format!("Environment variable \"{key}\" is not set.")
        }
    };
    let mut issues = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut sources: HashSet<&str> = HashSet::new();
    if !steps.iter().any(|s| s.enabled) {
        issues.push(Issue {
            message: "Add or enable a step.".into(),
            step_id: None,
            target: None,
        });
    }
    for step in steps {
        let mut add = |message: String, target: Option<Target>| {
            issues.push(Issue {
                message,
                step_id: Some(step.id.clone()),
                target,
            });
        };
        if !seen.insert(&step.id) {
            add("Step IDs must be unique.".into(), None);
        }
        if !step.enabled {
            continue;
        }
        if !context.available_request_ids.contains(&step.request_id) {
            add(
                "Request is missing or inaccessible.".into(),
                Some(Target::Request),
            );
        }
        let draft = context
            .request_drafts
            .and_then(|drafts| drafts.get(&step.request_id));
        if let (Some(draft), Some(environment)) = (draft, context.environment_values) {
            let missing = unresolved_by_source(step, draft, environment);
            let overrides_url = step
                .overrides
                .iter()
                .any(|o| override_target(o) == Some(Target::Url));
            if !overrides_url {
                let resolver = VariableResolver::new(environment);
                if let Ok(filtered) = filter_inherited_url(&draft.url, &step.overrides, &resolver) {
                    let resolved = resolver.resolve(&filtered);
                    if resolved.unresolved.is_empty() && parse_url(&resolved.text).is_none() {
                        add(
                            "The saved request URL is invalid.".into(),
                            Some(Target::Url),
                        );
                    }
                }
            }
            for (name, found_in) in missing {
                for source in found_in {
                    let target = match source {
                        Source::Url => Target::Url,
                        Source::Header => Target::Header,
                        Source::Auth => Target::Request,
                        Source::Body => Target::Body,
                    };
                    add(missing_message(&name), Some(target));
                }
            }
        }
        if step
            .timeout_ms
            .is_some_and(|ms| !(1000..=300_000).contains(&ms))
        {
            add(
                "Timeout must be between 1 and 300 seconds.".into(),
                Some(Target::Timeout),
            );
        }
        for item in &step.overrides {
            if !valid_override(item) {
                add("Invalid request override.".into(), override_target(item));
            }
            let replaces_body = override_target(item) == Some(Target::Body)
                && item.get("operation").and_then(Value::as_str) == Some("set");
            let Some(draft) = draft.filter(|_| replaces_body) else {
                continue;
            };
            let kind = draft.body.kind;
            if kind == BodyType::Graphql {
                add(
                    "Body replacement is not supported for GraphQL requests.".into(),
                    Some(Target::Body),
                );
            }
            if matches!(kind, BodyType::FormData | BodyType::UrlEncoded) {
                add(
                    "Body replacement is not supported for form-encoded requests.".into(),
                    Some(Target::Body),
                );
            }
            let format = item.get("bodyFormat").and_then(Value::as_str);
            if (format == Some("json") && kind != BodyType::Json)
                || (format == Some("raw") && !matches!(kind, BodyType::Raw | BodyType::None))
            {
                add(
                    "The saved request body type changed. Review this override.".into(),
                    Some(Target::Body),
                );
            }
        }
        for assertion in &step.assertions {
            if !is_valid(assertion) {
                add("Invalid assertion.".into(), Some(Target::Assertions));
            }
        }
        let mut references: Vec<(Reference, Option<Target>)> = Vec::new();
        for item in &step.overrides {
            let target = override_target(item);
            match extract_references(std::slice::from_ref(item)) {
                Ok(bindings) => {
                    if target == Some(Target::Url)
                        && valid_override(item)
                        && invalid_destination(
                            &item["value"],
                            &bindings,
                            context.environment_values,
                        )
                    {
                        add("The resolved URL override is invalid.".into(), target);
                    }
                    references.extend(bindings.into_iter().map(|r| (r, target)));
                }
                Err(_) => add("Invalid binding expression.".into(), target),
            }
        }
        for (reference, target) in references {
            match reference {
                Reference::Environment(key) => {
                    let unresolved = match context.environment_values {
                        Some(values) => unresolved_variable(values, &key),
                        None if context.environment_keys.contains(&key) => Vec::new(),
                        None => vec![key],
                    };
                    for name in unresolved {
                        add(missing_message(&name), target);
                    }
                }
                Reference::Step { step_id, .. } => {
                    if !sources.contains(step_id.as_str()) {
                        add(
                            "Binding source must be an earlier enabled step.".into(),
                            target,
                        );
                    }
                }
            }
        }
        sources.insert(&step.id);
    }
    issues
}
