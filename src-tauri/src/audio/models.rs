//! Catálogo local dos modelos de ditado (Whisper multilíngue + VAD Silero).
//!
//! Os arquivos ficam em `<data_dir>/audio/models` e `<data_dir>/audio/vad`.
//! Tamanho e SHA-256 são fixados no código; o downloader só promove o arquivo
//! final depois de conferir os dois. `installed` usa o tamanho como checagem
//! barata (o hash é conferido no download).

use std::path::{Path, PathBuf};

use serde::Serialize;

/// Modelo padrão: rápido e multilíngue (todos os 20 idiomas do catálogo).
pub const DEFAULT_MODEL_ID: &str = "base-q5_1";
/// Arquivo VAD (Silero v5.1.2 convertido para ggml pelo whisper.cpp).
pub const VAD_FILE_NAME: &str = "ggml-silero-v5.1.2.bin";
/// Teto defensivo de download (modelo + VAD).
pub const MAX_MODEL_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AudioModelSpec {
    pub id: &'static str,
    pub file_name: &'static str,
    pub url: &'static str,
    pub size_bytes: u64,
    pub sha256: &'static str,
}

/// Modelos multilíngues (nunca `.en`). O VAD é compartilhado por todos.
pub const AUDIO_MODELS: &[AudioModelSpec] = &[
    AudioModelSpec {
        id: "base-q5_1",
        file_name: "ggml-base-q5_1.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin",
        size_bytes: 59_707_625,
        sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
    },
    AudioModelSpec {
        id: "small-q5_1",
        file_name: "ggml-small-q5_1.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
        size_bytes: 190_085_487,
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
    },
];

pub const VAD_MODEL: AudioModelSpec = AudioModelSpec {
    id: "silero-v5.1.2",
    file_name: VAD_FILE_NAME,
    url: "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin",
    size_bytes: 885_098,
    sha256: "29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf",
};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioModelInfo {
    pub id: &'static str,
    pub file_name: &'static str,
    pub size_bytes: u64,
    pub installed: bool,
}

/// Resolve um id do catálogo (trim + minúsculas). `None` se desconhecido.
pub fn model_spec(id: &str) -> Option<&'static AudioModelSpec> {
    let trimmed = id.trim().to_ascii_lowercase();
    AUDIO_MODELS.iter().find(|spec| spec.id == trimmed)
}

/// Id canônico do catálogo ou `None`.
pub fn normalize_model_id(value: &str) -> Option<String> {
    model_spec(value).map(|spec| spec.id.to_string())
}

pub fn audio_root(data_dir: &Path) -> PathBuf {
    data_dir.join("audio")
}

pub fn models_dir(data_dir: &Path) -> PathBuf {
    audio_root(data_dir).join("models")
}

pub fn vad_dir(data_dir: &Path) -> PathBuf {
    audio_root(data_dir).join("vad")
}

pub fn model_path(data_dir: &Path, spec: &AudioModelSpec) -> PathBuf {
    models_dir(data_dir).join(spec.file_name)
}

pub fn vad_path(data_dir: &Path) -> PathBuf {
    vad_dir(data_dir).join(VAD_MODEL.file_name)
}

fn file_matches(path: &Path, spec: &AudioModelSpec) -> bool {
    std::fs::metadata(path)
        .map(|metadata| metadata.is_file() && metadata.len() == spec.size_bytes)
        .unwrap_or(false)
}

pub fn model_installed(data_dir: &Path, spec: &AudioModelSpec) -> bool {
    file_matches(&model_path(data_dir, spec), spec)
}

pub fn vad_installed(data_dir: &Path) -> bool {
    file_matches(&vad_path(data_dir), &VAD_MODEL)
}

/// Infos dos modelos na ordem do catálogo (usado pelo status IPC).
pub fn model_infos(data_dir: &Path) -> Vec<AudioModelInfo> {
    AUDIO_MODELS
        .iter()
        .map(|spec| AudioModelInfo {
            id: spec.id,
            file_name: spec.file_name,
            size_bytes: spec.size_bytes,
            installed: model_installed(data_dir, spec),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_pins_sizes_and_hashes() {
        assert_eq!(AUDIO_MODELS.len(), 2);
        for spec in AUDIO_MODELS {
            assert!(!spec.file_name.ends_with(".en.bin"), "modelo deve ser multilíngue");
            assert_eq!(spec.sha256.len(), 64, "sha256 deve ter 64 hex");
            assert!(spec.sha256.chars().all(|ch| ch.is_ascii_hexdigit()));
            assert!(spec.size_bytes > 0 && spec.size_bytes < MAX_MODEL_BYTES);
            assert!(spec.url.starts_with("https://"));
        }
        assert_eq!(VAD_MODEL.sha256.len(), 64);
        assert!(VAD_MODEL.size_bytes > 0);
    }

    #[test]
    fn resolves_valid_model_ids_and_rejects_unknown() {
        assert_eq!(model_spec("base-q5_1").map(|s| s.id), Some("base-q5_1"));
        assert_eq!(model_spec(" SMALL-Q5_1 ").map(|s| s.id), Some("small-q5_1"));
        assert_eq!(normalize_model_id(DEFAULT_MODEL_ID).as_deref(), Some(DEFAULT_MODEL_ID));
        assert_eq!(normalize_model_id("large-v3"), None);
        assert_eq!(normalize_model_id(""), None);
        assert_eq!(normalize_model_id("Small-Q5_1").as_deref(), Some("small-q5_1"));
        assert_eq!(normalize_model_id("nope"), None);
    }

    #[test]
    fn installed_checks_size_in_the_audio_tree() {
        let dir = tempfile::tempdir().expect("temp dir");
        let data = dir.path();
        let base = model_spec("base-q5_1").expect("base");
        assert!(!model_installed(data, base));
        assert!(!vad_installed(data));

        std::fs::create_dir_all(models_dir(data)).expect("models dir");
        std::fs::write(model_path(data, base), vec![0u8; base.size_bytes as usize]).expect("write");
        assert!(model_installed(data, base));

        // Tamanho divergente não conta como instalado.
        std::fs::write(model_path(data, base), b"curto").expect("write short");
        assert!(!model_installed(data, base));

        let infos = model_infos(data);
        assert_eq!(infos.len(), 2);
        assert!(!infos[0].installed);
        assert!(!infos[1].installed);
    }
}
