//! Idiomas disponíveis para o ditado por voz.
//!
//! Fonte única (backend → IPC → UI): os 20 idiomas mais falados do mundo,
//! conforme a lista consolidada baseada em Ethnologue 2026
//! (<https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers>).
//! Todos os códigos são códigos de idioma aceitos pelo Whisper nos modelos
//! multilíngues. `auto` continua aceito e cobre os demais idiomas do modelo
//! (detectado na primeira fala e fixado na sessão).

use serde::Serialize;

/// Valor persistido para "detectar automaticamente".
pub const AUTO_LANGUAGE: &str = "auto";

/// Idioma explícito do catálogo: código Whisper + nome nativo (sem tradução,
/// para que o falante reconheça o próprio idioma em qualquer locale da UI).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLanguageInfo {
    pub code: &'static str,
    pub label: &'static str,
}

/// Os 20 idiomas mais falados do mundo (códigos de whisper.cpp).
pub const DICTATION_LANGUAGES: &[AudioLanguageInfo] = &[
    AudioLanguageInfo { code: "en", label: "English" },
    AudioLanguageInfo { code: "zh", label: "中文（普通话）" },
    AudioLanguageInfo { code: "hi", label: "हिन्दी" },
    AudioLanguageInfo { code: "es", label: "Español" },
    AudioLanguageInfo { code: "fr", label: "Français" },
    AudioLanguageInfo { code: "ar", label: "العربية" },
    AudioLanguageInfo { code: "bn", label: "বাংলা" },
    AudioLanguageInfo { code: "pt", label: "Português" },
    AudioLanguageInfo { code: "ru", label: "Русский" },
    AudioLanguageInfo { code: "ur", label: "اردو" },
    AudioLanguageInfo { code: "id", label: "Bahasa Indonesia" },
    AudioLanguageInfo { code: "de", label: "Deutsch" },
    AudioLanguageInfo { code: "ja", label: "日本語" },
    AudioLanguageInfo { code: "mr", label: "मराठी" },
    AudioLanguageInfo { code: "te", label: "తెలుగు" },
    AudioLanguageInfo { code: "tr", label: "Türkçe" },
    AudioLanguageInfo { code: "ta", label: "தமிழ்" },
    AudioLanguageInfo { code: "yue", label: "粵語" },
    AudioLanguageInfo { code: "vi", label: "Tiếng Việt" },
    AudioLanguageInfo { code: "ko", label: "한국어" },
];

/// Lista pronta para o IPC (`get_audio_dictation_status`).
pub fn dictation_languages() -> Vec<AudioLanguageInfo> {
    DICTATION_LANGUAGES.to_vec()
}

/// Normaliza um código vindo do disco/renderer: `trim` + minúsculas.
/// Retorna `None` quando não é `auto` nem um dos 20 idiomas do catálogo.
pub fn normalize_dictation_language(value: &str) -> Option<String> {
    let trimmed = value.trim().to_ascii_lowercase();
    if trimmed == AUTO_LANGUAGE {
        return Some(AUTO_LANGUAGE.to_string());
    }
    DICTATION_LANGUAGES
        .iter()
        .find(|language| language.code == trimmed)
        .map(|language| language.code.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Códigos de idioma do whisper.cpp usados pelo catálogo. Mantidos aqui
    /// para garantir que o catálogo não inclua um código que o modelo não
    /// reconhece (o teste não depende do modelo carregado).
    const WHISPER_CODES: &[&str] = &[
        "en", "zh", "hi", "es", "fr", "ar", "bn", "pt", "ru", "ur", "id", "de", "ja", "mr",
        "te", "tr", "ta", "yue", "vi", "ko",
    ];

    #[test]
    fn catalog_has_the_twenty_most_spoken_languages() {
        assert_eq!(DICTATION_LANGUAGES.len(), 20);

        let mut codes: Vec<&str> = DICTATION_LANGUAGES.iter().map(|l| l.code).collect();
        codes.sort_unstable();
        codes.dedup();
        assert_eq!(codes.len(), 20, "códigos duplicados no catálogo");

        for language in DICTATION_LANGUAGES {
            assert!(
                WHISPER_CODES.contains(&language.code),
                "código fora da lista do Whisper: {}",
                language.code
            );
            assert!(!language.label.trim().is_empty());
        }
        // Português, inglês, espanhol e os principais idiomas não latinos.
        for code in ["pt", "en", "es", "zh", "ja", "ar", "hi", "fr", "ko"] {
            assert!(normalize_dictation_language(code).is_some(), "falta {code}");
        }
    }

    #[test]
    fn every_catalog_language_normalizes_and_invalid_falls_back_to_auto() {
        for language in DICTATION_LANGUAGES {
            assert_eq!(
                normalize_dictation_language(language.code).as_deref(),
                Some(language.code)
            );
            assert_eq!(
                normalize_dictation_language(&format!("  {}  ", language.code.to_uppercase()))
                    .as_deref(),
                Some(language.code)
            );
        }
        assert_eq!(normalize_dictation_language("auto").as_deref(), Some("auto"));
        assert_eq!(normalize_dictation_language("AUTO").as_deref(), Some("auto"));
        assert_eq!(normalize_dictation_language(""), None);
        assert_eq!(normalize_dictation_language("pt-BR"), None);
        assert_eq!(normalize_dictation_language("klingon"), None);
    }
}
