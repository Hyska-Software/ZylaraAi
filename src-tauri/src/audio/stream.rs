//! Motor de streaming puro (sem áudio real): VAD, LocalAgreement-2 e
//! finalização por silêncio / limite de fala.
//!
//! Entrada: amostras mono f32 a 16 kHz. Saída: atualizações
//! `{ committed, interim }`, onde `committed` é estável e `interim` é a cauda
//! ainda não confirmada (substituída ao vivo no textarea).
//!
//! LocalAgreement-2 (Macháček et al., arXiv:2307.14743): duas hipóteses
//! consecutivas concordam num prefixo de tokens normalizados; só esse prefixo
//! vira texto confirmado. A tokenização é script-aware: palavras para idiomas
//! com espaço e grafemas para escritas sem espaço (chinês, japonês etc.), para
//! que o acordo funcione também em idiomas não latinos.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use anyhow::Result;
use unicode_segmentation::UnicodeSegmentation;

/// Taxa de amostragem do Whisper e do motor.
pub const SAMPLE_RATE: usize = 16_000;
/// Bloco de avaliação do VAD (100 ms).
pub const GATE_HOP_MS: usize = 100;
pub const GATE_HOP_SAMPLES: usize = SAMPLE_RATE * GATE_HOP_MS / 1000;
/// Janela recente entregue ao VAD (800 ms): evita reativar fala antiga.
pub const GATE_WINDOW_MS: usize = 800;
pub const GATE_WINDOW_SAMPLES: usize = SAMPLE_RATE * GATE_WINDOW_MS / 1000;
/// Áudio pré-fala mantido para não cortar a primeira sílaba.
pub const PRE_ROLL_MS: usize = 300;
pub const PRE_ROLL_SAMPLES: usize = SAMPLE_RATE * PRE_ROLL_MS / 1000;
/// Cadência dos decodes parciais e mínimo de fala para o primeiro parcial.
pub const DECODE_INTERVAL_MS: usize = 600;
pub const DECODE_INTERVAL_SAMPLES: usize = SAMPLE_RATE * DECODE_INTERVAL_MS / 1000;
pub const MIN_DECODE_MS: usize = 1_000;
pub const MIN_DECODE_SAMPLES: usize = SAMPLE_RATE * MIN_DECODE_MS / 1000;
/// Silêncio que encerra a fala corrente.
pub const SILENCE_FINALIZE_MS: usize = 700;
/// Limite de uma fala contínua antes de forçar a finalização.
pub const MAX_UTTERANCE_MS: usize = 25_000;
pub const MAX_UTTERANCE_SAMPLES: usize = SAMPLE_RATE * MAX_UTTERANCE_MS / 1000;
/// Contexto máximo (caracteres) enviado como prompt ao Whisper.
pub const PROMPT_TAIL_CHARS: usize = 200;
/// Fator de backoff do próximo parcial em relação à duração do decode anterior.
pub const PARTIAL_BACKOFF_FACTOR: f64 = 2.0;

/// Intervalo mínimo de áudio novo antes do próximo parcial: nunca menos que
/// `DECODE_INTERVAL_SAMPLES` e pelo menos `2×` o tempo gasto no último decode,
/// limitando o duty cycle do Whisper em falas longas.
pub fn partial_interval_samples(decode_elapsed: Duration) -> usize {
    let backoff = (decode_elapsed.as_secs_f64() * SAMPLE_RATE as f64 * PARTIAL_BACKOFF_FACTOR) as usize;
    DECODE_INTERVAL_SAMPLES.max(backoff)
}

/// Agenda dos decodes parciais: guarda o tamanho mínimo da fala (em amostras)
/// para o próximo parcial. Depois de um decode lento, afasta o próximo parcial
/// em vez de emendar decodes em sequência.
#[derive(Debug, Clone, Copy)]
struct PartialPacer {
    next_len: usize,
}

impl PartialPacer {
    fn new() -> Self {
        Self {
            next_len: MIN_DECODE_SAMPLES,
        }
    }

    fn reset(&mut self) {
        self.next_len = MIN_DECODE_SAMPLES;
    }

    fn ready(&self, utterance_len: usize) -> bool {
        utterance_len >= self.next_len.max(MIN_DECODE_SAMPLES)
    }

    fn on_decode(&mut self, utterance_len: usize, elapsed: Duration) {
        self.next_len = utterance_len.saturating_add(partial_interval_samples(elapsed));
    }
}

/// Atualização de transcrição emitida pelo motor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TranscriptUpdate {
    pub committed: String,
    pub interim: String,
}

/// Detector de fala: recebe a janela recente (até 800 ms) e diz se há fala.
pub trait SpeechGate {
    fn is_speech(&mut self, window: &[f32]) -> bool;
}

/// Transcritor de uma fala (áudio 16 kHz mono). `prompt` é a cauda do texto já
/// confirmado, para continuidade de nomes/termos.
pub trait StreamingTranscriber {
    fn transcribe(&mut self, audio: &[f32], prompt: Option<&str>) -> Result<String>;
}

/// Máquina de estados do ditado em tempo real.
pub struct StreamEngine {
    transcriber: Box<dyn StreamingTranscriber>,
    gate: Box<dyn SpeechGate>,
    pre_roll: VecDeque<f32>,
    gate_window: Vec<f32>,
    pending_gate: Vec<f32>,
    utterance: Vec<f32>,
    speaking: bool,
    silence_ms: usize,
    pacer: PartialPacer,
    session_committed: String,
    utterance_committed: String,
    previous_tail: String,
    last_emitted: Option<(String, String)>,
    partials_enabled: bool,
    finished: bool,
}

impl StreamEngine {
    pub fn new(transcriber: Box<dyn StreamingTranscriber>, gate: Box<dyn SpeechGate>) -> Self {
        Self {
            transcriber,
            gate,
            pre_roll: VecDeque::with_capacity(PRE_ROLL_SAMPLES),
            gate_window: Vec::with_capacity(GATE_WINDOW_SAMPLES),
            pending_gate: Vec::with_capacity(GATE_HOP_SAMPLES * 2),
            utterance: Vec::with_capacity(MAX_UTTERANCE_SAMPLES),
            speaking: false,
            silence_ms: 0,
            pacer: PartialPacer::new(),
            session_committed: String::new(),
            utterance_committed: String::new(),
            previous_tail: String::new(),
            last_emitted: None,
            partials_enabled: true,
            finished: false,
        }
    }

    /// Desliga os decodes parciais (usado ao drenar o áudio já capturado no
    /// `stop`): o áudio continua sendo acumulado e o decode final confirma tudo.
    pub fn pause_partials(&mut self) {
        self.partials_enabled = false;
    }

    /// Texto estável confirmado até agora (inclui a fala corrente confirmada).
    pub fn committed_text(&self) -> String {
        join_text(&self.session_committed, &self.utterance_committed)
    }

    /// Texto visível agora (confirmado + cauda interina). Usado nos testes do motor.
    #[cfg(test)]
    pub fn visible_text(&self) -> String {
        join_text(&self.committed_text(), &self.previous_tail)
    }

    /// Recebe amostras 16 kHz mono em qualquer tamanho de bloco.
    pub fn feed(&mut self, samples: &[f32], out: &mut Vec<TranscriptUpdate>) -> Result<()> {
        if self.finished || samples.is_empty() {
            return Ok(());
        }
        self.pending_gate.extend_from_slice(samples);
        while self.pending_gate.len() >= GATE_HOP_SAMPLES {
            if self.finished {
                break;
            }
            let block: Vec<f32> = self.pending_gate.drain(..GATE_HOP_SAMPLES).collect();
            self.process_block(&block, out)?;
        }
        Ok(())
    }

    /// Encerra a sessão (stop): finaliza a fala corrente, se houver fala
    /// detectada. Sem fala (silêncio/ruído sem VAD) nenhum decode é feito.
    pub fn finish(&mut self, out: &mut Vec<TranscriptUpdate>) -> Result<()> {
        if self.finished {
            return Ok(());
        }
        self.finished = true;
        if !self.pending_gate.is_empty() {
            let leftover = std::mem::take(&mut self.pending_gate);
            if self.speaking {
                self.utterance.extend_from_slice(&leftover);
            } else {
                self.push_pre_roll(&leftover);
            }
        }
        if self.speaking && !self.utterance.is_empty() {
            self.finalize(out)?;
        }
        Ok(())
    }

    fn process_block(&mut self, block: &[f32], out: &mut Vec<TranscriptUpdate>) -> Result<()> {
        self.gate_window.extend_from_slice(block);
        if self.gate_window.len() > GATE_WINDOW_SAMPLES {
            let overflow = self.gate_window.len() - GATE_WINDOW_SAMPLES;
            self.gate_window.drain(..overflow);
        }
        let is_speech = self.gate.is_speech(&self.gate_window);

        if !self.speaking {
            self.push_pre_roll(block);
            if !is_speech {
                return Ok(());
            }
            // Início de fala: a fala começa com o pré-roll (que já inclui o
            // bloco atual) para não cortar a primeira sílaba.
            self.speaking = true;
            self.silence_ms = 0;
            self.pacer.reset();
            self.utterance.clear();
            self.utterance.extend(self.pre_roll.iter().copied());
            self.utterance_committed.clear();
            self.previous_tail.clear();
            self.try_partial(out)?;
            return Ok(());
        }

        self.utterance.extend_from_slice(block);
        if is_speech {
            self.silence_ms = 0;
        } else {
            self.silence_ms += GATE_HOP_MS;
        }

        if self.utterance.len() >= MAX_UTTERANCE_SAMPLES {
            // Fala contínua longa: confirma o que houver e recomeça a próxima
            // fala no bloco seguinte, sem sobrepor áudio (evita repetir a
            // fronteira no texto final).
            self.finalize(out)?;
            self.pre_roll.clear();
            return Ok(());
        }

        if self.silence_ms >= SILENCE_FINALIZE_MS {
            self.finalize(out)?;
            self.pre_roll.clear();
            return Ok(());
        }

        if is_speech {
            self.try_partial(out)?;
        }
        Ok(())
    }

    fn push_pre_roll(&mut self, samples: &[f32]) {
        self.pre_roll.extend(samples.iter().copied());
        while self.pre_roll.len() > PRE_ROLL_SAMPLES {
            self.pre_roll.pop_front();
        }
    }

    fn try_partial(&mut self, out: &mut Vec<TranscriptUpdate>) -> Result<()> {
        if !self.partials_enabled {
            return Ok(());
        }
        let len = self.utterance.len();
        if !self.pacer.ready(len) {
            return Ok(());
        }

        let prompt = self.prompt();
        let started = Instant::now();
        let raw = self.transcriber.transcribe(&self.utterance, prompt.as_deref())?;
        self.pacer.on_decode(len, started.elapsed());
        let hypothesis = sanitize_hypothesis(&raw);
        let tail = strip_committed_prefix(&hypothesis, &self.utterance_committed);

        let agreement = agreement_prefix(&self.previous_tail, &tail);
        if agreement > 0 {
            let prefix = tail[..agreement].trim().to_string();
            let rest = tail[agreement..].trim_start().to_string();
            self.utterance_committed = join_text(&self.utterance_committed, &prefix);
            self.previous_tail = rest;
        } else {
            self.previous_tail = tail;
        }
        self.emit(out);
        Ok(())
    }

    fn finalize(&mut self, out: &mut Vec<TranscriptUpdate>) -> Result<()> {
        // O decode final usa só o texto confirmado das falas anteriores como
        // prompt: o prefixo parcial desta fala pode ter errado e não deve
        // enviesar a hipótese final. A hipótese final substitui o texto
        // provisório desta fala (o frontend troca o trecho visível).
        let prompt = self.session_prompt();
        let raw = self.transcriber.transcribe(&self.utterance, prompt.as_deref())?;
        let hypothesis = sanitize_hypothesis(&raw);
        let final_text = if hypothesis.is_empty() {
            join_text(&self.utterance_committed, &self.previous_tail)
        } else {
            hypothesis
        };
        self.session_committed = join_text(&self.session_committed, &final_text);
        // A fala já foi absorvida pelo texto da sessão: zera os campos da fala
        // antes de emitir para `committed_text()` não duplicar o texto.
        self.utterance_committed.clear();
        self.previous_tail.clear();
        self.emit(out);
        self.reset_utterance();
        Ok(())
    }

    fn emit(&mut self, out: &mut Vec<TranscriptUpdate>) {
        let committed = self.committed_text();
        let interim = self.previous_tail.clone();
        let next = (committed, interim);
        if self.last_emitted.as_ref() != Some(&next) {
            out.push(TranscriptUpdate {
                committed: next.0.clone(),
                interim: next.1.clone(),
            });
            self.last_emitted = Some(next);
        }
    }

    fn reset_utterance(&mut self) {
        self.utterance.clear();
        self.utterance_committed.clear();
        self.previous_tail.clear();
        self.speaking = false;
        self.silence_ms = 0;
        self.pacer.reset();
    }

    fn prompt(&self) -> Option<String> {
        tail_chars(&self.committed_text())
    }

    /// Prompt do decode final: apenas o texto das falas já encerradas.
    fn session_prompt(&self) -> Option<String> {
        tail_chars(&self.session_committed)
    }
}

fn tail_chars(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let chars: Vec<char> = trimmed.chars().collect();
    let start = chars.len().saturating_sub(PROMPT_TAIL_CHARS);
    Some(chars[start..].iter().collect())
}

/* ------------------------------------------------------------------ */
/* Texto: tokens, acordo e junção                                      */
/* ------------------------------------------------------------------ */

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub raw: String,
    pub norm: String,
    pub start: usize,
    pub end: usize,
}

/// Escritas sem espaço entre palavras (ou com pontuação própria de largura
/// total): cada grafema vira um token para o LocalAgreement-2.
pub fn is_unspaced_char(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3040..=0x30FF // hiragana + katakana
            | 0x31F0..=0x31FF // katakana fonética
            | 0x3400..=0x4DBF // CJK Ext A
            | 0x4E00..=0x9FFF // CJK unificado
            | 0xF900..=0xFAFF // CJK compatibilidade
            | 0x20000..=0x2A6DF // CJK Ext B
            | 0x0E00..=0x0E7F // tailandês
            | 0x0E80..=0x0EFF // lao
            | 0x1000..=0x109F // birmanês
            | 0x1780..=0x17FF // khmer
    )
}

/// Pontuação/símbolo que não participa da comparação normalizada.
pub fn is_punctuation_like(ch: char) -> bool {
    if ch.is_ascii_punctuation() {
        return true;
    }
    matches!(
        ch as u32,
        0x00A1 | 0x00AB..=0x00BB | 0x00BF
            | 0x060C | 0x061B | 0x061F | 0x06D4
            | 0x0964..=0x0965
            | 0x2000..=0x206F
            | 0x2E00..=0x2E7F
            | 0x3000..=0x303F
            | 0xFE10..=0xFE1F
            | 0xFE30..=0xFE6F
            | 0xFF01..=0xFF0F
            | 0xFF1A..=0xFF20
            | 0xFF3B..=0xFF40
            | 0xFF5B..=0xFF65
    )
}

fn is_open_punctuation(ch: char) -> bool {
    matches!(ch, '(' | '[' | '{' | '"' | '\'' | '«' | '“' | '‘' | '¡' | '¿')
}

/// Normaliza um token para comparação: minúsculas e sem pontuação/símbolos.
pub fn normalize_token(raw: &str) -> String {
    raw.chars()
        .flat_map(char::to_lowercase)
        .filter(|ch| !ch.is_whitespace() && !is_punctuation_like(*ch))
        .collect()
}

fn push_pending(tokens: &mut Vec<Token>, pending: &mut Option<(usize, usize, String)>) {
    if let Some((start, end, raw)) = pending.take() {
        let norm = normalize_token(&raw);
        tokens.push(Token {
            raw,
            norm,
            start,
            end,
        });
    }
}

/// Divide o texto em tokens com offsets de byte que cobrem todos os grafemas
/// não-brancos (preservando o texto original para reconstruir o prefixo).
pub fn tokenize(text: &str) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut pending: Option<(usize, usize, String)> = None;
    for (index, grapheme) in text.grapheme_indices(true) {
        let Some(first) = grapheme.chars().next() else {
            continue;
        };
        if grapheme.chars().all(char::is_whitespace) {
            push_pending(&mut tokens, &mut pending);
            continue;
        }
        if is_unspaced_char(first) {
            push_pending(&mut tokens, &mut pending);
            let end = index + grapheme.len();
            tokens.push(Token {
                raw: grapheme.to_string(),
                norm: normalize_token(grapheme),
                start: index,
                end,
            });
        } else {
            let end = index + grapheme.len();
            match &mut pending {
                Some((_, pending_end, raw)) => {
                    raw.push_str(grapheme);
                    *pending_end = end;
                }
                None => pending = Some((index, end, grapheme.to_string())),
            }
        }
    }
    push_pending(&mut tokens, &mut pending);
    tokens
}

fn significant_tokens(tokens: &[Token]) -> Vec<&Token> {
    tokens.iter().filter(|token| !token.norm.is_empty()).collect()
}

/// Normaliza espaços de uma hipótese do Whisper (trim + espaços simples).
pub fn sanitize_hypothesis(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Fim (em bytes) do prefixo de `current` cujos tokens significativos formam
/// o maior prefixo comum com `previous`. Zero quando não há acordo inicial.
pub fn agreement_prefix(previous: &str, current: &str) -> usize {
    let previous_tokens = tokenize(previous);
    let current_tokens = tokenize(current);
    let previous_sig = significant_tokens(&previous_tokens);
    let current_sig = significant_tokens(&current_tokens);
    let common = previous_sig
        .iter()
        .zip(current_sig.iter())
        .take_while(|(left, right)| left.norm == right.norm)
        .count();
    if common == 0 {
        return 0;
    }
    current_sig[common - 1].end
}

/// Remove de `hypothesis` o prefixo já confirmado em `committed` (comparação
/// por tokens normalizados; o texto original é preservado).
pub fn strip_committed_prefix(hypothesis: &str, committed: &str) -> String {
    let hypothesis = sanitize_hypothesis(hypothesis);
    let committed_tokens = tokenize(committed);
    let committed_sig = significant_tokens(&committed_tokens);
    if committed_sig.is_empty() {
        return hypothesis;
    }
    let hypothesis_tokens = tokenize(&hypothesis);
    let hypothesis_sig = significant_tokens(&hypothesis_tokens);
    let matched = committed_sig
        .iter()
        .zip(hypothesis_sig.iter())
        .take_while(|(left, right)| left.norm == right.norm)
        .count();
    if matched == 0 {
        return hypothesis;
    }
    let end = hypothesis_sig[matched - 1].end;
    hypothesis[end..].trim_start().to_string()
}

/// Junta dois trechos de transcrição com espaço apenas quando o par de
/// escritas exige (palavras latinas etc.). CJK e pontuação colam sem espaço.
pub fn join_text(left: &str, right: &str) -> String {
    let left = left.trim_end();
    let right = right.trim_start();
    if left.is_empty() {
        return right.to_string();
    }
    if right.is_empty() {
        return left.to_string();
    }
    let Some(last) = left.chars().last() else {
        return right.to_string();
    };
    let Some(first) = right.chars().next() else {
        return left.to_string();
    };
    if last.is_whitespace()
        || first.is_whitespace()
        || is_unspaced_char(last)
        || is_unspaced_char(first)
        || is_punctuation_like(first)
        || is_open_punctuation(last)
    {
        format!("{left}{right}")
    } else {
        format!("{left} {right}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct SilentGate;
    impl SpeechGate for SilentGate {
        fn is_speech(&mut self, _window: &[f32]) -> bool {
            false
        }
    }

    /// VAD falso: considera fala quando o bloco mais recente (100 ms) tem RMS
    /// acima de 0,1.
    struct RmsGate;
    impl SpeechGate for RmsGate {
        fn is_speech(&mut self, window: &[f32]) -> bool {
            let recent = &window[window.len().saturating_sub(GATE_HOP_SAMPLES)..];
            if recent.is_empty() {
                return false;
            }
            let rms = (recent.iter().map(|s| s * s).sum::<f32>() / recent.len() as f32).sqrt();
            rms > 0.1
        }
    }

    /// Transcritor falso que devolve respostas pré-programadas e registra as
    /// chamadas (tamanho do áudio e prompt).
    struct ScriptedTranscriber {
        replies: VecDeque<String>,
        calls: Vec<(usize, Option<String>)>,
    }
    impl ScriptedTranscriber {
        fn new(replies: &[&str]) -> Self {
            Self {
                replies: replies.iter().map(|s| s.to_string()).collect(),
                calls: Vec::new(),
            }
        }
    }
    impl StreamingTranscriber for ScriptedTranscriber {
        fn transcribe(&mut self, audio: &[f32], prompt: Option<&str>) -> Result<String> {
            self.calls.push((audio.len(), prompt.map(str::to_string)));
            Ok(self.replies.pop_front().unwrap_or_default())
        }
    }

    fn speech_blocks(count: usize) -> Vec<f32> {
        vec![0.5; count * GATE_HOP_SAMPLES]
    }

    fn silence_blocks(count: usize) -> Vec<f32> {
        vec![0.0; count * GATE_HOP_SAMPLES]
    }

    fn feed_blocks(engine: &mut StreamEngine, samples: &[f32], out: &mut Vec<TranscriptUpdate>) {
        for block in samples.chunks(GATE_HOP_SAMPLES) {
            engine.feed(block, out).expect("feed");
        }
    }

    fn latest(out: &[TranscriptUpdate]) -> &TranscriptUpdate {
        out.last().expect("uma atualização")
    }

    #[test]
    fn partial_interval_backs_off_after_slow_decodes() {
        assert_eq!(
            partial_interval_samples(Duration::ZERO),
            DECODE_INTERVAL_SAMPLES
        );
        assert_eq!(
            partial_interval_samples(Duration::from_millis(100)),
            DECODE_INTERVAL_SAMPLES
        );
        // 750 ms de decode → próximo parcial só depois de 1,5 s de áudio novo.
        assert_eq!(partial_interval_samples(Duration::from_millis(750)), 24_000);
        assert_eq!(partial_interval_samples(Duration::from_secs(1)), 32_000);

        let mut pacer = PartialPacer::new();
        assert!(!pacer.ready(MIN_DECODE_SAMPLES - 1));
        assert!(pacer.ready(MIN_DECODE_SAMPLES));

        // Decode lento (900 ms): backoff de 1,8 s impede emendar o próximo.
        pacer.on_decode(MIN_DECODE_SAMPLES, Duration::from_millis(900));
        assert!(!pacer.ready(MIN_DECODE_SAMPLES + 28_799));
        assert!(pacer.ready(MIN_DECODE_SAMPLES + 28_800));

        // Decode rápido: vale a cadência base de 600 ms.
        let next = MIN_DECODE_SAMPLES + 28_800;
        pacer.on_decode(next, Duration::from_millis(40));
        assert!(!pacer.ready(next + DECODE_INTERVAL_SAMPLES - 1));
        assert!(pacer.ready(next + DECODE_INTERVAL_SAMPLES));

        pacer.reset();
        assert!(pacer.ready(MIN_DECODE_SAMPLES));
        assert!(!pacer.ready(MIN_DECODE_SAMPLES - 1));
    }

    #[test]
    fn confirms_only_after_two_agreeing_hypotheses_and_finalizes_on_silence() {
        let transcriber = ScriptedTranscriber::new(&[
            "olá mundo",
            "olá mundo como vai",
            "olá mundo como vai você",
            "olá mundo como vai você",
        ]);
        let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(RmsGate));
        let mut out = Vec::new();

        // 1,0 s de fala (inclui 100 ms de pré-roll do primeiro bloco) → 1º parcial.
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(latest(&out).committed, "");
        assert_eq!(latest(&out).interim, "olá mundo");

        // +0,6 s → 2º parcial; "olá mundo" é confirmado pelo acordo.
        feed_blocks(&mut engine, &speech_blocks(6), &mut out);
        assert_eq!(latest(&out).committed, "olá mundo");
        assert_eq!(latest(&out).interim, "como vai");

        // +0,6 s → 3º parcial; "como vai" confirma.
        feed_blocks(&mut engine, &speech_blocks(6), &mut out);
        assert_eq!(latest(&out).committed, "olá mundo como vai");
        assert_eq!(latest(&out).interim, "você");

        // 700 ms de silêncio → decode final e confirmação total.
        feed_blocks(&mut engine, &silence_blocks(7), &mut out);
        assert_eq!(latest(&out).committed, "olá mundo como vai você");
        assert_eq!(latest(&out).interim, "");
        assert_eq!(engine.committed_text(), "olá mundo como vai você");
    }

    #[test]
    fn punctuation_and_case_differences_do_not_block_agreement() {
        let transcriber = ScriptedTranscriber::new(&[
            "Olá, mundo!",
            "olá mundo, como vai?",
            "olá mundo, como vai?",
        ]);
        let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(RmsGate));
        let mut out = Vec::new();
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        assert_eq!(latest(&out).interim, "Olá, mundo!");
        feed_blocks(&mut engine, &speech_blocks(6), &mut out);
        // O prefixo confirmado preserva o texto original da hipótese atual.
        assert_eq!(latest(&out).committed, "olá mundo,");
        assert_eq!(latest(&out).interim, "como vai?");
        feed_blocks(&mut engine, &silence_blocks(7), &mut out);
        assert_eq!(engine.committed_text(), "olá mundo, como vai?");
    }

    #[test]
    fn works_for_unspaced_scripts_with_character_agreement() {
        let transcriber = ScriptedTranscriber::new(&[
            "你好世",
            "你好世界",
            // Decode final da 1ª fala (silêncio): repete a fala inteira.
            "你好世界",
            // 1º parcial da 2ª fala.
            "欢迎",
        ]);
        let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(RmsGate));
        let mut out = Vec::new();
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        assert_eq!(latest(&out).interim, "你好世");
        feed_blocks(&mut engine, &speech_blocks(6), &mut out);
        assert_eq!(latest(&out).committed, "你好世");
        assert_eq!(latest(&out).interim, "界");
        // Finaliza a primeira fala pelo silêncio.
        feed_blocks(&mut engine, &silence_blocks(7), &mut out);
        assert_eq!(engine.committed_text(), "你好世界");
        // Próxima fala: o texto novo entra colado (sem espaços) no já confirmado.
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        let visible = engine.visible_text();
        assert_eq!(visible, "你好世界欢迎");
        assert!(!visible.contains(' '));
    }

    #[test]
    fn silence_never_triggers_decoding_or_hallucination() {
        // Contador via Arc prova zero chamadas ao transcriber.
        struct CountingTranscriber(std::sync::Arc<std::sync::atomic::AtomicUsize>);
        impl StreamingTranscriber for CountingTranscriber {
            fn transcribe(&mut self, _audio: &[f32], _prompt: Option<&str>) -> Result<String> {
                self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                Ok("alucinação".into())
            }
        }
        let calls = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let mut engine = StreamEngine::new(
            Box::new(CountingTranscriber(calls.clone())),
            Box::new(RmsGate),
        );
        let mut out = Vec::new();
        feed_blocks(&mut engine, &silence_blocks(50), &mut out);
        engine.finish(&mut out).expect("finish");
        assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 0);
        assert!(out.is_empty());
        assert_eq!(engine.committed_text(), "");
    }

    #[test]
    fn finish_finalizes_current_utterance_without_waiting_for_silence() {
        let transcriber = ScriptedTranscriber::new(&["olá", "olá mundo"]);
        let mut engine = StreamEngine::new(Box::new(transcriber), Box::new(RmsGate));
        let mut out = Vec::new();
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        assert_eq!(latest(&out).interim, "olá");
        engine.finish(&mut out).expect("finish");
        assert_eq!(latest(&out).committed, "olá mundo");
        assert_eq!(latest(&out).interim, "");
        assert_eq!(engine.committed_text(), "olá mundo");
    }

    #[test]
    fn long_continuous_speech_is_cut_at_the_limit_and_prompt_uses_committed_tail() {
        struct SharedEcho(std::sync::Arc<std::sync::Mutex<Vec<usize>>>);
        impl StreamingTranscriber for SharedEcho {
            fn transcribe(&mut self, audio: &[f32], _prompt: Option<&str>) -> Result<String> {
                let mut lens = self.0.lock().expect("lock");
                lens.push(audio.len());
                Ok(format!("palavra{}", lens.len()))
            }
        }
        let lens = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let mut engine = StreamEngine::new(Box::new(SharedEcho(lens.clone())), Box::new(RmsGate));
        let mut out = Vec::new();
        // 26 s de fala contínua (260 blocos de 100 ms) força pelo menos um corte.
        feed_blocks(&mut engine, &speech_blocks(260), &mut out);
        let observed = lens.lock().expect("lock").clone();
        assert!(observed.len() >= 2);
        assert!(
            observed.iter().all(|&len| len <= MAX_UTTERANCE_SAMPLES),
            "nenhuma fala pode passar de 25 s: {observed:?}"
        );
        assert!(observed.iter().any(|&len| len >= MAX_UTTERANCE_SAMPLES - GATE_HOP_SAMPLES));
    }

    #[test]
    fn prompt_is_limited_to_the_tail_of_committed_text() {
        struct CapturePrompt(std::sync::Arc<std::sync::Mutex<Vec<Option<String>>>>);
        impl StreamingTranscriber for CapturePrompt {
            fn transcribe(&mut self, _audio: &[f32], prompt: Option<&str>) -> Result<String> {
                self.0.lock().expect("lock").push(prompt.map(str::to_string));
                Ok("fim".into())
            }
        }
        let prompts = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let mut engine = StreamEngine::new(
            Box::new(CapturePrompt(prompts.clone())),
            Box::new(RmsGate),
        );
        let mut out = Vec::new();
        // 1ª fala: confirma e finaliza "primeira".
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        feed_blocks(&mut engine, &silence_blocks(7), &mut out);
        // 2ª fala: o prompt deve conter o texto confirmado da 1ª.
        feed_blocks(&mut engine, &speech_blocks(10), &mut out);
        let captured = prompts.lock().expect("lock").clone();
        assert!(captured[0].is_none());
        assert!(captured.iter().flatten().any(|p| p.contains("fim")));
    }

    #[test]
    fn tokenizer_handles_word_scripts_and_cjk() {
        let latin = tokenize("Olá, mundo! Tudo bem?");
        assert_eq!(
            latin.iter().map(|t| t.raw.as_str()).collect::<Vec<_>>(),
            vec!["Olá,", "mundo!", "Tudo", "bem?"]
        );
        assert_eq!(
            latin.iter().map(|t| t.norm.as_str()).collect::<Vec<_>>(),
            vec!["olá", "mundo", "tudo", "bem"]
        );

        let cjk = tokenize("你好，世界");
        assert_eq!(
            cjk.iter().map(|t| t.raw.as_str()).collect::<Vec<_>>(),
            vec!["你", "好", "，", "世", "界"]
        );
        assert_eq!(cjk[2].norm, "");

        // Hindi com marcas combinantes continua agrupado por palavra.
        let hindi = tokenize("नमस्ते दुनिया");
        assert_eq!(hindi.len(), 2);
        assert_eq!(hindi[0].norm, "नमस्ते");

        // Grafo com marcas: o token mantém o texto original.
        let joined = tokenize("café");
        assert_eq!(joined[0].raw, "café");
    }

    #[test]
    fn strip_prefix_and_agreement_use_normalized_tokens() {
        assert_eq!(strip_committed_prefix("Olá, mundo! Tudo bem?", "olá mundo"), "Tudo bem?");
        assert_eq!(strip_committed_prefix("你好世界", "你好"), "世界");
        assert_eq!(strip_committed_prefix("qualquer coisa", ""), "qualquer coisa");
        assert_eq!(agreement_prefix("olá mundo", "Olá, mundo! Como vai?"), "Olá, mundo!".len());
        assert_eq!(agreement_prefix("你好世", "你好世界"), "你好世".len());
        assert_eq!(agreement_prefix("olá", "mundo"), 0);
    }

    #[test]
    fn join_text_respects_scripts_and_punctuation() {
        assert_eq!(join_text("olá", "mundo"), "olá mundo");
        assert_eq!(join_text("olá", ", mundo"), "olá, mundo");
        assert_eq!(join_text("你好", "世界"), "你好世界");
        assert_eq!(join_text("你好", "，世界"), "你好，世界");
        assert_eq!(join_text("hello", "— world"), "hello— world");
        assert_eq!(join_text("", "olá"), "olá");
        assert_eq!(join_text("olá", ""), "olá");
        assert_eq!(join_text("olá ", "mundo"), "olá mundo");
    }

    #[test]
    fn sanitize_collapses_whitespace_and_trims() {
        assert_eq!(sanitize_hypothesis("  olá   mundo \n como vai  "), "olá mundo como vai");
        assert_eq!(sanitize_hypothesis("\n\t "), "");
    }

    // Mantém o import usado quando o teste de silêncio não precisa do scripted.
    #[test]
    fn silent_gate_declares_no_speech() {
        assert!(!SilentGate.is_speech(&[0.5; GATE_HOP_SAMPLES]));
    }
}
