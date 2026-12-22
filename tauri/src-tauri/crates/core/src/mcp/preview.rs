//! What the UI shows for a piece of resource content. Ports
//! `prepareMcpResourcePreview`. Only content the user opens is decoded.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use ts_rs::TS;

use super::error::McpError;
use super::tools::ResourceContents;
use crate::json_format::pretty_print_json;

const IMAGE_LIMIT: usize = 8 * 1024 * 1024;
const IMAGES: [&str; 5] = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
];

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResourcePreview")]
pub struct ResourcePreview {
    pub text: Option<String>,
    pub json: bool,
    #[ts(type = "number | null")]
    pub byte_length: Option<u64>,
    pub notice: Option<String>,
    /// The webview may draw the blob as an image.
    pub image: bool,
}

/// Dart's `base64Decode`: either alphabet, canonical padding required, nothing else.
pub(super) fn decode_blob(blob: &str) -> Option<Vec<u8>> {
    let normalized: String = blob
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            other => other,
        })
        .collect();
    STANDARD.decode(normalized).ok()
}

pub fn prepare(contents: &ResourceContents) -> Result<ResourcePreview, McpError> {
    let mime = contents
        .mime_type
        .as_deref()
        .map(|m| m.split(';').next().unwrap_or("").trim().to_lowercase());
    if let Some(text) = &contents.text {
        if mime
            .as_deref()
            .is_some_and(|m| m == "application/json" || m.ends_with("+json"))
        {
            return Ok(match pretty_print_json(text) {
                Some(pretty) => ResourcePreview {
                    text: Some(pretty),
                    json: true,
                    ..Default::default()
                },
                None => ResourcePreview {
                    text: Some(text.clone()),
                    notice: Some("Invalid JSON. Showing the original text.".into()),
                    ..Default::default()
                },
            });
        }
        return Ok(ResourcePreview {
            text: Some(text.clone()),
            ..Default::default()
        });
    }
    let Some(blob) = &contents.blob else {
        return Err(McpError::invalid("Could not prepare this resource."));
    };
    let Some(bytes) = decode_blob(blob) else {
        return Ok(ResourcePreview {
            notice: Some("The resource contains invalid base64 data.".into()),
            ..Default::default()
        });
    };
    let mime = mime.unwrap_or_default();
    let image = IMAGES.contains(&mime.as_str());
    let fits = bytes.len() <= IMAGE_LIMIT;
    let notice = if image && !fits {
        Some("Image preview is limited to 8 MiB. Save the resource to view it.")
    } else if !image && mime.starts_with("image/") {
        Some("Inline preview is unavailable for this image type. Save the resource to view it.")
    } else {
        None
    };
    Ok(ResourcePreview {
        byte_length: Some(bytes.len() as u64),
        image: image && fits,
        notice: notice.map(str::to_owned),
        ..Default::default()
    })
}
