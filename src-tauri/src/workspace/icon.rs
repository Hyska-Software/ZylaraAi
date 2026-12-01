//! Detection and normalization of per-workspace sidebar icons.
//!
//! Icons are stored as bounded `data:image/...` URLs: the renderer never needs
//! to load a path outside its sandbox, and the icon survives a moved project.
//! SVG input is reduced to a small safe subset before it is stored.

use std::io::Cursor;
use std::path::Path;

use base64::Engine as _;
use quick_xml::events::{BytesEnd, BytesStart, Event};
use quick_xml::reader::Reader;
use quick_xml::Writer;

const MAX_ICON_SOURCE_BYTES: usize = 256 * 1024;
const MAX_ICON_URL_CHARS: usize = 384 * 1024;

/// Deterministic priority: the most conventional names win. Only the project
/// root and its common web asset folders are checked; no recursive walking.
const CANDIDATES: &[&str] = &[
    "icon.svg",
    "icon.png",
    "icon.jpg",
    "icon.jpeg",
    "icon.webp",
    "app-icon.svg",
    "app-icon.png",
    "favicon.svg",
    "favicon.png",
    "favicon.ico",
    "logo.svg",
    "logo.png",
    "public/icon.svg",
    "public/icon.png",
    "public/favicon.svg",
    "public/favicon.png",
    "assets/icon.svg",
    "assets/icon.png",
    "assets/logo.svg",
    "assets/logo.png",
];

const ALLOWED_MIMES: &[&str] = &[
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/svg+xml",
];

const SVG_ELEMENTS: &[&str] = &[
    "svg",
    "g",
    "path",
    "circle",
    "ellipse",
    "rect",
    "line",
    "polyline",
    "polygon",
    "defs",
    "title",
    "desc",
    "symbol",
    "use",
    "linearGradient",
    "radialGradient",
    "stop",
    "clipPath",
    "mask",
    "pattern",
];

const SVG_ATTRS: &[&str] = &[
    "xmlns",
    "xmlns:xlink",
    "viewBox",
    "width",
    "height",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "d",
    "points",
    "fill",
    "fill-opacity",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-opacity",
    "opacity",
    "transform",
    "id",
    "class",
    "clip-path",
    "mask",
    "gradientUnits",
    "gradientTransform",
    "offset",
    "stop-color",
    "stop-opacity",
    "preserveAspectRatio",
];

fn invalid() -> String {
    crate::i18n::t("workspace.errors.iconInvalid")
}

fn too_large() -> String {
    crate::i18n::t("workspace.errors.iconTooLarge")
}

fn unsupported() -> String {
    crate::i18n::t("workspace.errors.iconUnsupported")
}

fn encode_url(mime: &str, bytes: &[u8]) -> Result<String, String> {
    let url = format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    );
    if url.len() > MAX_ICON_URL_CHARS {
        return Err(too_large());
    }
    Ok(url)
}

fn clean_start(start: &BytesStart<'_>, is_root: bool) -> Result<BytesStart<'static>, String> {
    let qname = start.name();
    let name = qname.as_ref();
    let mut clean = BytesStart::new(name.to_string());
    let mut has_namespace = false;
    for attribute in start.attributes() {
        let attribute = attribute.map_err(|_| invalid())?;
        let key = attribute.key.as_ref();
        if !SVG_ATTRS.contains(&key) {
            continue;
        }
        let value = attribute.value.as_ref();
        if key == "xmlns" {
            has_namespace = true;
        }
        clean.push_attribute((key, value));
    }
    if is_root && !has_namespace {
        clean.push_attribute(("xmlns", "http://www.w3.org/2000/svg"));
    }
    Ok(clean)
}

/// Keeps only static drawing elements and safe presentation attributes. Scripts,
/// event handlers, external references, embedded text and unknown tags are
/// dropped together with their children.
fn sanitize_svg(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut reader = Reader::from_reader(bytes);
    let mut writer = Writer::new(Vec::new());
    let mut skip_depth = 0usize;
    let mut root_seen = false;
    loop {
        let event = reader.read_event().map_err(|_| invalid())?;
        match event {
            Event::Start(element) => {
                let qname = element.name();
                let name = qname.as_ref();
                if skip_depth > 0 {
                    skip_depth += 1;
                    continue;
                }
                if !SVG_ELEMENTS.contains(&name) {
                    skip_depth = 1;
                    continue;
                }
                if !root_seen {
                    if name != "svg" {
                        return Err(invalid());
                    }
                    root_seen = true;
                }
                let clean = clean_start(&element, false)?;
                writer.write_event(Event::Start(clean)).map_err(|_| invalid())?;
            }
            Event::Empty(element) => {
                let qname = element.name();
                let name = qname.as_ref();
                if skip_depth > 0 || !SVG_ELEMENTS.contains(&name) {
                    continue;
                }
                if !root_seen {
                    if name != "svg" {
                        return Err(invalid());
                    }
                    root_seen = true;
                }
                let clean = clean_start(&element, true)?;
                writer.write_event(Event::Empty(clean)).map_err(|_| invalid())?;
            }
            Event::End(element) => {
                if skip_depth > 0 {
                    skip_depth -= 1;
                    continue;
                }
                let qname = element.name();
                let name = qname.as_ref();
                if !root_seen || !SVG_ELEMENTS.contains(&name) {
                    continue;
                }
                writer
                    .write_event(Event::End(BytesEnd::new(name)))
                    .map_err(|_| invalid())?;
            }
            Event::Eof => break,
            // Text, comments, declarations and processing instructions carry no
            // drawing information for a sidebar glyph and are intentionally dropped.
            _ => {}
        }
    }
    if !root_seen {
        return Err(invalid());
    }
    let cleaned = writer.into_inner();
    if cleaned.len() > MAX_ICON_SOURCE_BYTES {
        return Err(too_large());
    }
    Ok(cleaned)
}

/// Converts a user-selected file into a bounded data URL suitable for storage.
pub fn normalize_icon(bytes: &[u8], extension: Option<&str>) -> Result<String, String> {
    if bytes.is_empty() {
        return Err(invalid());
    }
    if bytes.len() > MAX_ICON_SOURCE_BYTES {
        return Err(too_large());
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(256)]);
    let looks_like_svg = extension == Some("svg")
        || head.contains("<svg")
        || head.trim_start().starts_with("<?xml");
    if looks_like_svg {
        let cleaned = sanitize_svg(bytes)?;
        return encode_url("image/svg+xml", &cleaned);
    }
    let mime = infer::get(bytes).map(|kind| kind.mime_type());
    match mime {
        Some("image/png") => encode_url("image/png", bytes),
        Some("image/jpeg") => encode_url("image/jpeg", bytes),
        Some("image/gif") => encode_url("image/gif", bytes),
        Some("image/webp") => encode_url("image/webp", bytes),
        Some("image/vnd.microsoft.icon") | Some("image/x-icon") => {
            let image = image::load_from_memory_with_format(bytes, image::ImageFormat::Ico)
                .map_err(|_| unsupported())?;
            let mut png = Cursor::new(Vec::new());
            image
                .write_to(&mut png, image::ImageFormat::Png)
                .map_err(|_| unsupported())?;
            encode_url("image/png", &png.into_inner())
        }
        _ => Err(unsupported()),
    }
}

/// Validates a stored/icon draft URL before it reaches SQLite or the renderer.
pub fn validate_icon_data_url(value: &str) -> Result<(), String> {
    if value.len() > MAX_ICON_URL_CHARS {
        return Err(too_large());
    }
    let (header, payload) = value.split_once(',').ok_or_else(invalid)?;
    let mime = header
        .strip_prefix("data:")
        .and_then(|rest| rest.strip_suffix(";base64"))
        .ok_or_else(invalid)?;
    if !ALLOWED_MIMES.contains(&mime) {
        return Err(unsupported());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| invalid())?;
    if bytes.is_empty() || bytes.len() > MAX_ICON_SOURCE_BYTES {
        return Err(too_large());
    }
    if mime == "image/svg+xml" && sanitize_svg(&bytes)? != bytes {
        return Err(invalid());
    }
    Ok(())
}

/// Returns the first conventional icon file found in a project root.
pub fn detect_icon(root: &Path) -> Option<String> {
    for candidate in CANDIDATES {
        let path = root.join(candidate);
        let Ok(metadata) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !metadata.is_file() || metadata.len() as usize > MAX_ICON_SOURCE_BYTES {
            continue;
        }
        let Ok(bytes) = std::fs::read(&path) else {
            continue;
        };
        let extension = path.extension().and_then(|value| value.to_str());
        if let Ok(url) = normalize_icon(&bytes, extension) {
            return Some(url);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const TINY_PNG_BASE64: &str =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==";

    fn tiny_png() -> Vec<u8> {
        base64::engine::general_purpose::STANDARD
            .decode(TINY_PNG_BASE64)
            .expect("fixture PNG")
    }

    #[test]
    fn detects_icon_files_by_priority() {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path();
        std::fs::create_dir_all(root.join("public")).expect("public dir");
        std::fs::write(root.join("favicon.png"), tiny_png()).expect("favicon");
        std::fs::write(root.join("public/icon.png"), tiny_png()).expect("public icon");
        let png = detect_icon(root).expect("favicon is detected");
        assert!(png.starts_with("data:image/png;base64,"));

        std::fs::write(
            root.join("icon.svg"),
            b"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><circle cx='0' cy='0' r='1' fill='red'/></svg>",
        )
        .expect("svg icon");
        let detected = detect_icon(root).expect("detected icon");
        assert!(detected.starts_with("data:image/svg+xml;base64,"));
        assert!(validate_icon_data_url(&detected).is_ok());
    }

    #[test]
    fn sanitizes_svg_and_rejects_unsafe_input() {
        let raw = b"<svg xmlns='http://www.w3.org/2000/svg' onload='evil()'><script>evil()</script><circle cx='1' cy='1' r='1' fill='blue'/></svg>";
        let url = normalize_icon(raw, Some("svg")).expect("normalized svg");
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(url.split_once(',').expect("comma").1)
            .expect("base64");
        let text = String::from_utf8(bytes).expect("utf8");
        assert!(!text.contains("script"));
        assert!(!text.contains("onload"));
        assert!(text.contains("<circle"));
        assert!(validate_icon_data_url(&url).is_ok());
        assert!(validate_icon_data_url("javascript:alert(1)").is_err());
        assert!(validate_icon_data_url("data:text/html;base64,YQ==").is_err());
    }

    #[test]
    fn rejects_empty_oversized_and_unknown_images() {
        assert!(normalize_icon(&[], Some("png")).is_err());
        assert!(normalize_icon(&vec![0u8; MAX_ICON_SOURCE_BYTES + 1], Some("png")).is_err());
        assert!(normalize_icon(b"not an image", Some("png")).is_err());
        assert!(normalize_icon(&tiny_png(), Some("png"))
            .expect("png")
            .starts_with("data:image/png;base64,"));
    }
}
