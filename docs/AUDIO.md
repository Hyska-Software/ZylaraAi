# Local voice dictation (audio input)

Zylara's composer has a microphone button next to the model/thinking selector.
Speech is captured and transcribed **on the user's computer**: no audio leaves
the machine and no recording is written to disk. The only network use is the
one-time download of the local model files (verified with SHA-256).

## Components

| Layer | Files | Responsibility |
| --- | --- | --- |
| Catalog | `src-tauri/src/audio/languages.rs` | 20 most-spoken languages (native endonyms) + `auto`; single source for settings normalization and the UI picker. |
| Models | `src-tauri/src/audio/models.rs` | Multilingual Whisper q5_1 models + Silero VAD, sizes, SHA-256, `<app-data>/audio/{models,vad}` paths. |
| Download | `src-tauri/src/audio/download.rs` | Cancellable download with `.partial`, incremental SHA-256, size checks and atomic rename; progress through a Tauri `Channel`. |
| Capture | `src-tauri/src/audio/capture.rs` | `cpal` default input device (WASAPI/CoreAudio/ALSA); converts f32/i16/u16/i32/f64 to mono f32 and sends blocks through a bounded channel. |
| DSP | `src-tauri/src/audio/dsp.rs` | Mono downmix, streaming resampling to 16 kHz (`rubato::Fft`) and the logarithmic RMS level meter that feeds the composer waveform. |
| Streaming | `src-tauri/src/audio/stream.rs` | Pure state machine: VAD gating, script-aware **LocalAgreement-2**, finalization on silence/25 s/stop. |
| Transcription | `src-tauri/src/audio/transcriber.rs` | `whisper-rs` (whisper.cpp) greedy decoder and Silero VAD (`WhisperVadContext`). |
| Runtime | `src-tauri/src/audio/mod.rs`, `src-tauri/src/commands/audio.rs` | Single active session, `Channel` events (including live audio levels), download lock, shutdown/cancel, Tauri commands. |
| UI | `src/components/composer/{AudioDictationButton.tsx,AudioDictationBar.tsx,useAudioDictation.ts,dictationDraft.ts}`, `src/components/settings/VoiceTab.tsx`, `src/lib/store/audioStore.ts` | Mic button + first-use popover, active voice bar (elapsed timer, reactive waveform bars, stop button), live insertion into the draft, Settings → Voice tab. |

### IPC

- `get_audio_dictation_status` → models, VAD state, language catalog, default input device.
- `download_audio_model { modelId, onEvent: Channel<AudioModelDownloadEvent> }` / `cancel_audio_model_download` / `delete_audio_model`.
- `start_audio_dictation { request: { modelId, language }, onEvent: Channel<AudioDictationEvent> }` / `stop_audio_dictation` / `cancel_audio_dictation`.
- Events: `status { phase }`, `level { level }` (0..1000, see below), `transcript { committed, interim }`, `done { text, cancelled }`, `error { code, message }`.

## Languages

`auto` detects the language on the first utterance and pins it for the session,
covering every multilingual Whisper language. Explicit options (20):

`en` English · `zh` 中文（普通话） · `hi` हिन्दी · `es` Español · `fr` Français ·
`ar` العربية · `bn` বাংলা · `pt` Português · `ru` Русский · `ur` اردو ·
`id` Bahasa Indonesia · `de` Deutsch · `ja` 日本語 · `mr` मराठी · `te` తెలుగు ·
`tr` Türkçe · `ta` தமிழ் · `yue` 粵語 · `vi` Tiếng Việt · `ko` 한국어.

The tokenizer for LocalAgreement-2 is script-aware: words for spaced scripts,
graphemes for unspaced scripts (Han/Kana, Thai, Lao, Khmer, Myanmar). Draft
insertion uses the same boundary rules, so CJK text is inserted without spaces
while Latin/Indic/RTL words get a single separating space.

## Models

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `ggml-base-q5_1.bin` (default) | 59,707,625 | `422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898` |
| `ggml-small-q5_1.bin` | 190,085,487 | `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb` |
| `ggml-silero-v5.1.2.bin` (VAD) | 885,098 | `29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf` |

Source: `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/<file>` and
`https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin`.
Files live under `<app-data>/audio/models` and `<app-data>/audio/vad`. The VAD
is shared by both models and is downloaded with the first model. Downloads are
serialized; `delete_audio_model` refuses a model in use by an active session.

## Streaming parameters

- Sample rate 16 kHz mono; pre-roll 300 ms; VAD window 800 ms, threshold 0.5,
  min speech 250 ms, min silence 700 ms.
- Partial decodes at most every 600 ms (first after 1 s of utterance); a slow
  decode skips the next tick instead of queueing.
- LocalAgreement-2 commits only the prefix where two consecutive normalized
  hypotheses agree. Case/punctuation are preserved from the current hypothesis.
- Final decode when silence reaches 700 ms, when an utterance reaches 25 s, or
  on `stop` (once `stop` is requested, partial decodes are paused while queued
  audio is drained; a single final decode follows). `finish` with no detected
  speech never calls Whisper.
- The final decode uses only previously completed utterances as prompt and its
  hypothesis replaces the provisional LocalAgreement text of the current
  utterance, so early partial mistakes and duplicate boundaries are corrected
  before `done`.
- Whisper params: greedy `best_of=1`, `n_threads=min(4, CPUs)`, `no_context`,
  `no_timestamps`, `suppress_blank`, `suppress_nst`, temperature 0 with no
  fallback, short prompt from committed text, raw C abort callback bound to the
  cancel flag (whisper-rs 0.16's `set_abort_callback_safe` double-boxes the
  closure and aborts decoding with error -9). Model context is loaded per
  session and released on stop.
- Live visual level: `LevelMeter` folds the resampled 16 kHz PCM into 512-sample
  windows (~32 ms) and emits `level` events with the RMS mapped logarithmically
  from -55 dBFS to -5 dBFS into 0..1000. Levels are sent before each decode in
  the worker loop, so the composer waveform still reflects captured audio while
  a partial decode is running. The composer keeps the last ~56 levels in memory
  to animate its bars and discards them when the session ends; it is visual
  feedback only and never persisted.
- No GPU features are enabled; both models run on CPU.

## Privacy and lifecycle

- Audio exists only in memory; transcript/audio are never logged or persisted.
- `cancel` discards the pending tail and releases the microphone immediately;
  `stop` finalizes the current utterance first.
- Closing the window (including closing to tray), app exit, reset-app-data,
  conversation switch and Composer unmount all call `cancel`/`shutdown`.
- `reset_app_data` clears `<app-data>/audio` after cancelling any active session
  and download.
- One dictation session at a time; one model download at a time.

## Build requirements

- **All platforms:** CMake on `PATH` (compiles whisper.cpp via `whisper-rs-sys`)
  and LLVM/libclang for bindgen (`LIBCLANG_PATH` on Windows if LLVM is not in a
  default location). Rust ≥ 1.88 (workspace toolchain is newer).
- **Linux:** `libasound2-dev`, `pkg-config`, `cmake`, `libclang-dev` (in addition
  to the existing Tauri/WebKitGTK/GStreamer dependencies). Runtime needs the
  desktop's ALSA/PipeWire/PulseAudio stack.
- **macOS:** `src-tauri/Info.plist` adds `NSMicrophoneUsageDescription`;
  `src-tauri/Entitlements.plist` adds `com.apple.security.device.audio-input` and
  is referenced by `bundle.macOS.entitlements` in `tauri.macos.conf.json`.
- **Windows:** no manifest capability is needed for Win32/WASAPI capture; the OS
  microphone privacy setting still applies.

## Verification

```bash
cd src-tauri && cargo check && cargo test --lib audio:: && cargo test --lib config::tests::audio
pnpm typecheck
pnpm test
pnpm i18n:check
pnpm build
```

Automated tests use pure DSP/state-machine fakes and a local HTTP server for the
downloader; they never need a real microphone or model. The suite also contains
opt-in `#[ignore]` smoke tests that use real local files and hardware
(`cargo test --lib ... -- --ignored --nocapture`):

- `audio::transcriber::tests` with `ZYLARA_TEST_WHISPER_MODEL`,
  `ZYLARA_TEST_WHISPER_VAD`, `ZYLARA_TEST_WHISPER_WAV` and optional
  `ZYLARA_TEST_WHISPER_LANG` (`auto`, `en`, `pt`, ...) — real direct and
  streaming transcription, VAD speech/silence checks.
- `audio::capture::tests::opens_default_input_and_receives_audio_blocks` —
  opens the physical default microphone (transient WASAPI `Xrun`s are ignored).
- `audio::tests::runs_real_microphone_session_until_stop` with
  `ZYLARA_TEST_WHISPER_MODELS_DIR` — full worker session (`loading` →
  `listening` → `stopping` → `done`) with real models and microphone.

After downloading a model in the app, a manual check is still recommended:
dictate in Portuguese and in a non-Latin language (for example `ja` or `zh`),
confirm that the active voice bar shows the elapsed timer and bars moving with
your voice, that partials/commit on pause work, that Esc restores the draft and
that `Settings → Voice` lists all 20 languages.
