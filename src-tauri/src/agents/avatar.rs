//! Agent avatar contract: built-in mascot, uploaded image or legacy emoji.
//!
//! Images are normalized to a small data URL so `list_agents` stays bounded;
//! small animated GIF/WebP files keep their original bytes.

use std::io::Cursor;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use image::{ImageEncoder as _, ImageReader};
use serde::{Deserialize, Serialize};

use crate::documents::image::{sniff_format, ImageFormat};

const MAX_AVATAR_SOURCE_BYTES: usize = 10 * 1024 * 1024;
const MAX_ANIMATED_BYTES: usize = 512 * 1024;
const MAX_AVATAR_DATA_URL_CHARS: usize = 2_000_000;
const MAX_AVATAR_SIDE: u32 = 8_192;
const AVATAR_SIDE: u32 = 256;
const MAX_EMOJI_BYTES: usize = 64;

const IMAGE_PREFIXES: [&str; 4] = [
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/gif;base64,",
    "data:image/webp;base64,",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentAvatarShape {
    Mascot,
    Circle,
    Rounded,
    Square,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AgentAvatarFace {
    #[default]
    White,
    Black,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentAvatarBody {
    Mascot,
    Circle,
    Bubble,
    Rounded,
    Square,
    Drop,
    Blob,
    Hex,
    Diamond,
    Star,
    Heart,
    Cloud,
    Paw,
    Shield,
    Leaf,
    Flame,
    Bolt,
    Capsule,
    Sun,
    Comet,
    Crown,
    Ghost,
    Rocket,
    Planet,
    Flower,
    Cat,
    Robot,
    Mushroom,
    Fish,
    Cactus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentAvatarExpression {
    Neutral,
    Happy,
    Grin,
    Wink,
    Surprised,
    Angry,
    Sad,
    Sleepy,
    Smug,
    Dizzy,
    Excited,
    Curious,
    Laughing,
    Confused,
    Worried,
    Crying,
    Skeptical,
    Determined,
    Love,
    Tongue,
    Cool,
    Starstruck,
    Shy,
    Kiss,
    Angel,
    Imp,
    Pirate,
    Queasy,
    Goofy,
    Cyclops,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentAvatarColor {
    Green,
    Blue,
    Red,
    Orange,
    Purple,
    Teal,
    Pink,
    Yellow,
    Emerald,
    Coral,
    Gray,
    Silver,
    Indigo,
    Lavender,
    Magenta,
    Crimson,
    Rose,
    Amber,
    Lime,
    Mint,
    Sky,
    Navy,
    Brown,
    Slate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AgentAvatarSource {
    Mascot {
        body: AgentAvatarBody,
        expression: AgentAvatarExpression,
        color: AgentAvatarColor,
        #[serde(
            rename = "colorCustom",
            default,
            skip_serializing_if = "Option::is_none"
        )]
        color_custom: Option<String>,
        #[serde(
            rename = "faceColor",
            default,
            skip_serializing_if = "Option::is_none"
        )]
        face_color: Option<String>,
        #[serde(default)]
        face: AgentAvatarFace,
    },
    Image {
        #[serde(rename = "dataUrl")]
        data_url: String,
    },
    Emoji {
        value: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentAvatar {
    #[serde(flatten)]
    pub source: AgentAvatarSource,
    pub shape: AgentAvatarShape,
}

impl Default for AgentAvatar {
    fn default() -> Self {
        Self {
            source: AgentAvatarSource::Mascot {
                body: AgentAvatarBody::Mascot,
                expression: AgentAvatarExpression::Neutral,
                color: AgentAvatarColor::Blue,
                color_custom: None,
                face_color: None,
                face: AgentAvatarFace::White,
            },
            shape: AgentAvatarShape::Mascot,
        }
    }
}

impl AgentAvatar {
    /// Legacy emoji avatars keep the old rounded tile look.
    pub fn emoji(value: impl Into<String>) -> Self {
        let value = value.into();
        let value = value.trim();
        Self {
            source: AgentAvatarSource::Emoji {
                value: if value.is_empty() {
                    "🤖".to_string()
                } else {
                    value.to_string()
                },
            },
            shape: AgentAvatarShape::Rounded,
        }
    }

    pub fn image(data_url: impl Into<String>) -> Self {
        Self {
            source: AgentAvatarSource::Image {
                data_url: data_url.into(),
            },
            shape: AgentAvatarShape::Circle,
        }
    }

    /// Random built-in mascot for model-created personas. Never an emoji.
    pub fn random_mascot() -> Self {
        let mut seed = [0u8; 8];
        // Entropy failure leaves zeros; the caller still gets a valid mascot.
        let _ = getrandom::getrandom(&mut seed);
        mascot_from_seed(seed)
    }

    /// Compact form for model-facing JSON: an image never leaks its data URL.
    pub fn summary(&self) -> serde_json::Value {
        match &self.source {
            AgentAvatarSource::Image { .. } => {
                serde_json::json!({ "kind": "image", "shape": self.shape })
            }
            _ => serde_json::to_value(self).unwrap_or(serde_json::Value::Null),
        }
    }
}

fn mascot_from_seed(seed: [u8; 8]) -> AgentAvatar {
    const BODIES: [AgentAvatarBody; 30] = [
        AgentAvatarBody::Mascot,
        AgentAvatarBody::Circle,
        AgentAvatarBody::Bubble,
        AgentAvatarBody::Rounded,
        AgentAvatarBody::Square,
        AgentAvatarBody::Drop,
        AgentAvatarBody::Blob,
        AgentAvatarBody::Hex,
        AgentAvatarBody::Diamond,
        AgentAvatarBody::Star,
        AgentAvatarBody::Heart,
        AgentAvatarBody::Cloud,
        AgentAvatarBody::Paw,
        AgentAvatarBody::Shield,
        AgentAvatarBody::Leaf,
        AgentAvatarBody::Flame,
        AgentAvatarBody::Bolt,
        AgentAvatarBody::Capsule,
        AgentAvatarBody::Sun,
        AgentAvatarBody::Comet,
        AgentAvatarBody::Crown,
        AgentAvatarBody::Ghost,
        AgentAvatarBody::Rocket,
        AgentAvatarBody::Planet,
        AgentAvatarBody::Flower,
        AgentAvatarBody::Cat,
        AgentAvatarBody::Robot,
        AgentAvatarBody::Mushroom,
        AgentAvatarBody::Fish,
        AgentAvatarBody::Cactus,
    ];
    const EXPRESSIONS: [AgentAvatarExpression; 30] = [
        AgentAvatarExpression::Neutral,
        AgentAvatarExpression::Happy,
        AgentAvatarExpression::Grin,
        AgentAvatarExpression::Wink,
        AgentAvatarExpression::Surprised,
        AgentAvatarExpression::Angry,
        AgentAvatarExpression::Sad,
        AgentAvatarExpression::Sleepy,
        AgentAvatarExpression::Smug,
        AgentAvatarExpression::Dizzy,
        AgentAvatarExpression::Excited,
        AgentAvatarExpression::Curious,
        AgentAvatarExpression::Laughing,
        AgentAvatarExpression::Confused,
        AgentAvatarExpression::Worried,
        AgentAvatarExpression::Crying,
        AgentAvatarExpression::Skeptical,
        AgentAvatarExpression::Determined,
        AgentAvatarExpression::Love,
        AgentAvatarExpression::Tongue,
        AgentAvatarExpression::Cool,
        AgentAvatarExpression::Starstruck,
        AgentAvatarExpression::Shy,
        AgentAvatarExpression::Kiss,
        AgentAvatarExpression::Angel,
        AgentAvatarExpression::Imp,
        AgentAvatarExpression::Pirate,
        AgentAvatarExpression::Queasy,
        AgentAvatarExpression::Goofy,
        AgentAvatarExpression::Cyclops,
    ];
    const COLORS: [AgentAvatarColor; 24] = [
        AgentAvatarColor::Green,
        AgentAvatarColor::Blue,
        AgentAvatarColor::Red,
        AgentAvatarColor::Orange,
        AgentAvatarColor::Purple,
        AgentAvatarColor::Teal,
        AgentAvatarColor::Pink,
        AgentAvatarColor::Yellow,
        AgentAvatarColor::Emerald,
        AgentAvatarColor::Coral,
        AgentAvatarColor::Gray,
        AgentAvatarColor::Silver,
        AgentAvatarColor::Indigo,
        AgentAvatarColor::Lavender,
        AgentAvatarColor::Magenta,
        AgentAvatarColor::Crimson,
        AgentAvatarColor::Rose,
        AgentAvatarColor::Amber,
        AgentAvatarColor::Lime,
        AgentAvatarColor::Mint,
        AgentAvatarColor::Sky,
        AgentAvatarColor::Navy,
        AgentAvatarColor::Brown,
        AgentAvatarColor::Slate,
    ];
    const FACES: [AgentAvatarFace; 2] = [AgentAvatarFace::White, AgentAvatarFace::Black];
    let index = |offset: usize, len: usize| -> usize {
        (u16::from_le_bytes([seed[offset], seed[offset + 1]]) as usize) % len
    };
    AgentAvatar {
        source: AgentAvatarSource::Mascot {
            body: BODIES[index(0, BODIES.len())],
            expression: EXPRESSIONS[index(2, EXPRESSIONS.len())],
            color: COLORS[index(4, COLORS.len())],
            color_custom: None,
            face_color: None,
            face: FACES[index(6, FACES.len())],
        },
        shape: AgentAvatarShape::Mascot,
    }
}

fn normalize_hex_color(value: &str) -> Option<String> {
    let digits = value.trim().strip_prefix('#')?;
    if !digits.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return None;
    }
    let expanded: String = match digits.len() {
        3 => digits.chars().flat_map(|ch| [ch, ch]).collect(),
        6 => digits.to_string(),
        _ => return None,
    };
    Some(format!("#{}", expanded.to_ascii_lowercase()))
}

fn normalize_optional_hex(value: Option<&str>) -> Result<Option<String>, String> {
    match value {
        None => Ok(None),
        Some(raw) if raw.trim().is_empty() => Ok(None),
        Some(raw) => normalize_hex_color(raw)
            .map(Some)
            .ok_or_else(|| crate::i18n::t("agents.avatar.invalidColor")),
    }
}

/// Validates ids/limits and trims the emoji. Enums already reject unknown
/// mascot ids at deserialization time.
pub fn normalize_avatar(mut avatar: AgentAvatar) -> Result<AgentAvatar, String> {
    match &mut avatar.source {
        AgentAvatarSource::Emoji { value } => {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                *value = "🤖".to_string();
            } else if trimmed.len() > MAX_EMOJI_BYTES {
                return Err(crate::i18n::t("agents.avatar.emojiTooLarge"));
            } else {
                *value = trimmed;
            }
        }
        AgentAvatarSource::Image { data_url } => {
            let Some(prefix) = IMAGE_PREFIXES
                .iter()
                .find(|prefix| data_url.starts_with(**prefix))
            else {
                return Err(crate::i18n::t("agents.avatar.invalidFormat"));
            };
            if data_url.len() > MAX_AVATAR_DATA_URL_CHARS {
                return Err(crate::i18n::t("agents.avatar.tooLarge"));
            }
            if data_url.len() <= prefix.len() {
                return Err(crate::i18n::t("agents.avatar.empty"));
            }
        }
        AgentAvatarSource::Mascot {
            color_custom,
            face_color,
            ..
        } => {
            *color_custom = normalize_optional_hex(color_custom.as_deref())?;
            *face_color = normalize_optional_hex(face_color.as_deref())?;
        }
    }
    Ok(avatar)
}

fn decode_limits() -> image::Limits {
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_AVATAR_SIDE);
    limits.max_image_height = Some(MAX_AVATAR_SIDE);
    limits.max_alloc = Some(256 * 1024 * 1024);
    limits
}

fn read_dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|error| {
            crate::i18n::t_args(
                "agents.avatar.identifyFailed",
                &[("error", &error.to_string())],
            )
        })?;
    reader.limits(decode_limits());
    reader
        .into_dimensions()
        .map_err(|error| {
            crate::i18n::t_args(
                "agents.avatar.readFailed",
                &[("error", &error.to_string())],
            )
        })
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", BASE64_STANDARD.encode(bytes))
}

/// Reads an image from disk, validates it and returns a bounded data URL.
///
/// PNG/JPEG are center-cropped and resized to 256x256. Animated GIF/WebP up to
/// 512 KiB keep their original bytes (and animation); larger ones are flattened
/// to the first frame.
pub fn normalize_avatar_image(bytes: &[u8]) -> Result<String, String> {
    if bytes.is_empty() {
        return Err(crate::i18n::t("agents.avatar.imageEmpty"));
    }
    if bytes.len() > MAX_AVATAR_SOURCE_BYTES {
        return Err(crate::i18n::t("agents.avatar.imageTooLarge"));
    }
    let format = sniff_format(bytes);
    let mime = match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::Gif => "image/gif",
        ImageFormat::Webp => "image/webp",
        _ => {
            return Err(crate::i18n::t("agents.avatar.unsupportedFormat"))
        }
    };

    let (width, height) = read_dimensions(bytes)?;
    if width > MAX_AVATAR_SIDE || height > MAX_AVATAR_SIDE {
        return Err(crate::i18n::t("agents.avatar.dimensionsTooLarge"));
    }

    if matches!(format, ImageFormat::Gif | ImageFormat::Webp) && bytes.len() <= MAX_ANIMATED_BYTES {
        let url = data_url(mime, bytes);
        if url.len() > MAX_AVATAR_DATA_URL_CHARS {
            return Err(crate::i18n::t("agents.avatar.tooLarge"));
        }
        return Ok(url);
    }

    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|error| {
            crate::i18n::t_args(
                "agents.avatar.identifyFailed",
                &[("error", &error.to_string())],
            )
        })?;
    reader.limits(decode_limits());
    let decoded = reader
        .decode()
        .map_err(|error| {
            crate::i18n::t_args(
                "agents.avatar.decodeFailed",
                &[("error", &error.to_string())],
            )
        })?;
    let side = decoded.width().min(decoded.height());
    if side == 0 {
        return Err(crate::i18n::t("agents.avatar.invalidDimensions"));
    }
    let x = (decoded.width() - side) / 2;
    let y = (decoded.height() - side) / 2;
    let cropped = decoded.crop_imm(x, y, side, side);
    let resized = cropped.resize_exact(AVATAR_SIDE, AVATAR_SIDE, image::imageops::FilterType::Lanczos3);
    let rgba = resized.into_rgba8();
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            rgba.as_raw(),
            AVATAR_SIDE,
            AVATAR_SIDE,
            image::ExtendedColorType::Rgba8,
        )
        .map_err(|error| {
            crate::i18n::t_args(
                "agents.avatar.generateFailed",
                &[("error", &error.to_string())],
            )
        })?;
    let url = data_url("image/png", &png);
    if url.len() > MAX_AVATAR_DATA_URL_CHARS {
        return Err(crate::i18n::t("agents.avatar.tooLarge"));
    }
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbaImage::from_fn(width, height, |x, y| {
            image::Rgba([(x % 255) as u8, (y % 255) as u8, 120, 255])
        });
        let mut bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(
                image.as_raw(),
                width,
                height,
                image::ExtendedColorType::Rgba8,
            )
            .expect("png");
        bytes
    }

    const GIF_1X1: &[u8] = &[
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00,
        0x00, 0xFF, 0xFF, 0xFF, 0x21, 0xF9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2C, 0x00, 0x00,
        0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3B,
    ];

    #[test]
    fn legacy_mascot_without_face_defaults_to_white() {
        let json = r#"{"kind":"mascot","body":"mascot","expression":"neutral","color":"blue","shape":"mascot"}"#;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("legacy avatar");
        match avatar.source {
            AgentAvatarSource::Mascot { face, .. } => assert_eq!(face, AgentAvatarFace::White),
            other => panic!("unexpected source: {other:?}"),
        }
    }

    fn mascot_parts(
        avatar: &AgentAvatar,
    ) -> (AgentAvatarBody, AgentAvatarExpression, AgentAvatarColor, AgentAvatarFace) {
        match &avatar.source {
            AgentAvatarSource::Mascot {
                body,
                expression,
                color,
                face,
                ..
            } => (*body, *expression, *color, *face),
            other => panic!("unexpected source: {other:?}"),
        }
    }

    #[test]
    fn legacy_mascot_without_custom_colors_stays_none_and_is_omitted() {
        let json = r#"{"kind":"mascot","body":"mascot","expression":"neutral","color":"blue","shape":"mascot"}"#;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("legacy avatar");
        match &avatar.source {
            AgentAvatarSource::Mascot {
                color_custom,
                face_color,
                ..
            } => {
                assert_eq!(*color_custom, None);
                assert_eq!(*face_color, None);
            }
            other => panic!("unexpected source: {other:?}"),
        }
        let serialized = serde_json::to_string(&avatar).expect("json");
        assert!(!serialized.contains("colorCustom"));
        assert!(!serialized.contains("faceColor"));
    }

    #[test]
    fn custom_color_roundtrips_and_normalizes() {
        let json = r##"{"kind":"mascot","body":"star","expression":"happy","color":"blue","colorCustom":" #AB12CD ","face":"white","shape":"mascot"}"##;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("custom avatar");
        assert!(matches!(
            &avatar.source,
            AgentAvatarSource::Mascot {
                color_custom: Some(value),
                ..
            } if value == " #AB12CD "
        ));
        let normalized = normalize_avatar(avatar).expect("normalize");
        match &normalized.source {
            AgentAvatarSource::Mascot { color_custom, .. } => {
                assert_eq!(color_custom.as_deref(), Some("#ab12cd"));
            }
            other => panic!("unexpected source: {other:?}"),
        }
        let serialized = serde_json::to_string(&normalized).expect("json");
        assert!(serialized.contains(r##""colorCustom":"#ab12cd""##));

        let shorthand = r##"{"kind":"mascot","body":"mascot","expression":"neutral","color":"blue","colorCustom":"#F80","shape":"mascot"}"##;
        let shorthand: AgentAvatar = serde_json::from_str(shorthand).expect("shorthand");
        match normalize_avatar(shorthand).expect("normalize shorthand").source {
            AgentAvatarSource::Mascot { color_custom, .. } => {
                assert_eq!(color_custom.as_deref(), Some("#ff8800"));
            }
            other => panic!("unexpected source: {other:?}"),
        }

        let cleared = r##"{"kind":"mascot","body":"mascot","expression":"neutral","color":"blue","colorCustom":"   ","shape":"mascot"}"##;
        let cleared: AgentAvatar = serde_json::from_str(cleared).expect("cleared");
        match normalize_avatar(cleared).expect("normalize cleared").source {
            AgentAvatarSource::Mascot { color_custom, .. } => assert_eq!(color_custom, None),
            other => panic!("unexpected source: {other:?}"),
        }
    }

    #[test]
    fn face_color_roundtrips_normalizes_and_clears() {
        let json = r##"{"kind":"mascot","body":"star","expression":"happy","color":"blue","faceColor":" #0F8 ","shape":"mascot"}"##;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("face color avatar");
        let normalized = normalize_avatar(avatar).expect("normalize face color");
        match &normalized.source {
            AgentAvatarSource::Mascot { face_color, .. } => {
                assert_eq!(face_color.as_deref(), Some("#00ff88"));
            }
            other => panic!("unexpected source: {other:?}"),
        }
        let serialized = serde_json::to_string(&normalized).expect("json");
        assert!(serialized.contains(r##""faceColor":"#00ff88""##));

        let cleared = r##"{"kind":"mascot","body":"mascot","expression":"neutral","color":"blue","faceColor":"   ","shape":"mascot"}"##;
        let cleared: AgentAvatar = serde_json::from_str(cleared).expect("cleared face color");
        match normalize_avatar(cleared).expect("normalize cleared face color").source {
            AgentAvatarSource::Mascot { face_color, .. } => assert_eq!(face_color, None),
            other => panic!("unexpected source: {other:?}"),
        }
    }

    #[test]
    fn normalize_avatar_rejects_invalid_custom_colors() {
        let build = |color_custom: Option<String>, face_color: Option<String>| AgentAvatar {
            source: AgentAvatarSource::Mascot {
                body: AgentAvatarBody::Mascot,
                expression: AgentAvatarExpression::Neutral,
                color: AgentAvatarColor::Blue,
                color_custom,
                face_color,
                face: AgentAvatarFace::White,
            },
            shape: AgentAvatarShape::Mascot,
        };
        for bad in ["#12345", "5865F2", "#GGGGGG", "#ff88", "blue"] {
            for avatar in [
                build(Some(bad.to_string()), None),
                build(None, Some(bad.to_string())),
            ] {
                let error = normalize_avatar(avatar).expect_err(bad);
                assert!(error.contains("AGENT_AVATAR_INVALID"), "{bad}: {error}");
                assert!(error.contains("#RRGGBB"), "{bad}: {error}");
            }
        }
    }

    #[test]
    fn seeded_mascot_varies_each_component() {
        let base = mascot_from_seed([0; 8]);
        assert_eq!(base.shape, AgentAvatarShape::Mascot);
        assert_eq!(
            mascot_parts(&base),
            (
                AgentAvatarBody::Mascot,
                AgentAvatarExpression::Neutral,
                AgentAvatarColor::Green,
                AgentAvatarFace::White,
            )
        );

        let body = mascot_from_seed([1, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(mascot_parts(&body).0, AgentAvatarBody::Circle);
        let expression = mascot_from_seed([0, 0, 1, 0, 0, 0, 0, 0]);
        assert_eq!(mascot_parts(&expression).1, AgentAvatarExpression::Happy);
        let color = mascot_from_seed([0, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(mascot_parts(&color).2, AgentAvatarColor::Blue);
        let face = mascot_from_seed([0, 0, 0, 0, 0, 0, 1, 0]);
        assert_eq!(mascot_parts(&face).3, AgentAvatarFace::Black);
    }

    #[test]
    fn newly_added_mascot_options_roundtrip_and_are_seeded() {
        let json = r#"{"kind":"mascot","body":"comet","expression":"tongue","color":"blue","shape":"mascot"}"#;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("new mascot options");
        let (body, expression, _, _) = mascot_parts(&avatar);
        assert_eq!(body, AgentAvatarBody::Comet);
        assert_eq!(expression, AgentAvatarExpression::Tongue);

        let serialized = serde_json::to_string(&avatar).expect("serialize new options");
        let decoded: AgentAvatar = serde_json::from_str(&serialized).expect("roundtrip new options");
        assert_eq!(decoded, avatar);

        let last_body = mascot_from_seed([19, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(mascot_parts(&last_body).0, AgentAvatarBody::Comet);
        let last_expression = mascot_from_seed([0, 0, 19, 0, 0, 0, 0, 0]);
        assert_eq!(mascot_parts(&last_expression).1, AgentAvatarExpression::Tongue);
    }

    #[test]
    fn expanded_mascot_catalog_roundtrips_and_is_seeded() {
        let json = r#"{"kind":"mascot","body":"cactus","expression":"cyclops","color":"slate","shape":"mascot"}"#;
        let avatar: AgentAvatar = serde_json::from_str(json).expect("expanded mascot options");
        let (body, expression, color, _) = mascot_parts(&avatar);
        assert_eq!(body, AgentAvatarBody::Cactus);
        assert_eq!(expression, AgentAvatarExpression::Cyclops);
        assert_eq!(color, AgentAvatarColor::Slate);

        let serialized = serde_json::to_string(&avatar).expect("serialize expanded options");
        let decoded: AgentAvatar =
            serde_json::from_str(&serialized).expect("roundtrip expanded options");
        assert_eq!(decoded, avatar);

        let last_body = mascot_from_seed([29, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(mascot_parts(&last_body).0, AgentAvatarBody::Cactus);
        let last_expression = mascot_from_seed([0, 0, 29, 0, 0, 0, 0, 0]);
        assert_eq!(
            mascot_parts(&last_expression).1,
            AgentAvatarExpression::Cyclops
        );
        let last_color = mascot_from_seed([0, 0, 0, 0, 23, 0, 0, 0]);
        assert_eq!(mascot_parts(&last_color).2, AgentAvatarColor::Slate);
    }

    #[test]
    fn random_mascot_is_always_a_mascot_avatar() {
        let avatar = AgentAvatar::random_mascot();
        assert_eq!(avatar.shape, AgentAvatarShape::Mascot);
        assert!(matches!(
            avatar.source,
            AgentAvatarSource::Mascot { .. }
        ));
    }

    #[test]
    fn avatar_serde_roundtrip_keeps_data_url_field_name() {
        let avatar = AgentAvatar::image("data:image/png;base64,AAAA");
        let json = serde_json::to_string(&avatar).expect("json");
        assert!(json.contains("\"dataUrl\":"));
        assert!(json.contains("\"shape\":\"circle\""));
        let decoded: AgentAvatar = serde_json::from_str(&json).expect("decode");
        assert_eq!(decoded, avatar);
    }

    #[test]
    fn normalize_avatar_trims_emoji_and_rejects_bad_images() {
        let avatar = normalize_avatar(AgentAvatar::emoji("  🛠️  ")).expect("emoji");
        match avatar.source {
            AgentAvatarSource::Emoji { value } => assert_eq!(value, "🛠️"),
            other => panic!("unexpected source: {other:?}"),
        }
        assert!(normalize_avatar(AgentAvatar::image("data:text/html;base64,AAAA")).is_err());
        assert!(normalize_avatar(AgentAvatar::image("data:image/png;base64,")).is_err());
    }

    #[test]
    fn normalizes_png_to_a_square_256_png() {
        let url = normalize_avatar_image(&png(320, 200)).expect("normalize");
        assert!(url.starts_with("data:image/png;base64,"));
        let bytes = BASE64_STANDARD
            .decode(url.trim_start_matches("data:image/png;base64,"))
            .expect("base64");
        let decoded = image::load_from_memory(&bytes).expect("decode");
        assert_eq!((decoded.width(), decoded.height()), (AVATAR_SIDE, AVATAR_SIDE));
    }

    #[test]
    fn preserves_small_gif_animation() {
        let url = normalize_avatar_image(GIF_1X1).expect("gif");
        assert!(url.starts_with("data:image/gif;base64,"));
    }

    #[test]
    fn rejects_svg_and_oversized_input() {
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>"#;
        assert!(normalize_avatar_image(svg).expect_err("svg").contains("AGENT_AVATAR_UNSUPPORTED"));
        assert!(
            normalize_avatar_image(&vec![0u8; MAX_AVATAR_SOURCE_BYTES + 1])
                .expect_err("too large")
                .contains("AGENT_AVATAR_TOO_LARGE")
        );
    }

    #[test]
    fn image_summary_never_exposes_the_data_url() {
        let avatar = AgentAvatar::image("data:image/png;base64,AAAA");
        let summary = avatar.summary().to_string();
        assert!(summary.contains("\"kind\":\"image\""));
        assert!(!summary.contains("data:"));
    }
}
