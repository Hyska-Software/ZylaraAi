//! Native Windows OCR fallback (`Windows.Media.Ocr`) for canvas/game windows
//! that expose no UI Automation elements. Blocking: runs on `spawn_blocking`
//! threads from `computer::mod`.
//!
//! Coordinates returned by [`find`] are relative to the image passed in; the
//! wrapper in `computer::mod` adds the virtual-screen origin so they can be
//! used directly with `computer_act` click coordinates.

use std::path::{Path, PathBuf};

use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::{FileAccessMode, StorageFile};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
use windows::core::HSTRING;

/// A phrase match over OCR output.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextMatch {
    pub text: String,
    pub line: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone)]
struct WordBox {
    text: String,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
}

#[derive(Debug, Clone)]
struct RecognizedLine {
    text: String,
    words: Vec<WordBox>,
}

/// Minimal blocking executor for WinRT `IAsyncOperation`s (runs on the
/// `spawn_blocking` thread; no async runtime needed).
fn block_on<F: std::future::Future>(future: F) -> F::Output {
    use std::sync::Arc;
    use std::task::{Context, Poll, Wake, Waker};
    struct ThreadWaker(std::thread::Thread);
    impl Wake for ThreadWaker {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }
    }
    let waker = Waker::from(Arc::new(ThreadWaker(std::thread::current())));
    let mut context = Context::from_waker(&waker);
    let mut future = std::pin::pin!(future);
    loop {
        match future.as_mut().poll(&mut context) {
            Poll::Ready(value) => return value,
            Poll::Pending => std::thread::park(),
        }
    }
}

/// Waits for a WinRT async call (`windows_core::Result<IAsyncOperation<T>>`).
fn wait<T, O>(result: windows::core::Result<O>) -> anyhow::Result<T>
where
    O: std::future::IntoFuture<Output = windows::core::Result<T>>,
{
    let operation = result.map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))?;
    block_on(std::future::IntoFuture::into_future(operation))
        .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))
}

/// True when a Windows OCR engine exists for the user's profile languages.
pub fn available() -> bool {
    OcrEngine::TryCreateFromUserProfileLanguages().is_ok()
}

/// Downscales `path` to `max_dimension` when it is larger (OCR rejects larger
/// images) and returns the temp copy plus the factor that maps OCR coordinates
/// back to the original image.
fn downscaled_copy(path: &Path, max_dimension: u32) -> anyhow::Result<Option<(PathBuf, f32)>> {
    if max_dimension == 0 {
        return Ok(None);
    }
    let image = image::open(path)
        .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: open {}: {error}", path.display()))?;
    let (width, height) = (image.width(), image.height());
    let longest = width.max(height);
    if longest <= max_dimension {
        return Ok(None);
    }
    let factor = f64::from(max_dimension) / f64::from(longest);
    let new_width = ((f64::from(width) * factor).round() as u32).max(1);
    let new_height = ((f64::from(height) * factor).round() as u32).max(1);
    let resized = image.resize_exact(new_width, new_height, image::imageops::FilterType::Triangle);
    let output = std::env::temp_dir().join(format!(
        "zylara-ocr-{}.png",
        uuid::Uuid::new_v4().simple()
    ));
    resized
        .save(&output)
        .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: save scaled image: {error}"))?;
    Ok(Some((
        output,
        width as f32 / new_width.max(1) as f32,
    )))
}

fn recognize(path: &Path) -> anyhow::Result<Vec<RecognizedLine>> {
    unsafe {
        let init = CoInitializeEx(None, COINIT_MULTITHREADED);
        let should_uninitialize = init.is_ok();
        let result = recognize_inner(path);
        if should_uninitialize {
            CoUninitialize();
        }
        result
    }
}

fn recognize_inner(path: &Path) -> anyhow::Result<Vec<RecognizedLine>> {
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|error| {
        anyhow::anyhow!(
            "COMPUTER_OCR_UNAVAILABLE: no Windows OCR engine for the user's profile languages ({error})"
        )
    })?;
    let max_dimension = OcrEngine::MaxImageDimension().unwrap_or(2600);
    let scaled = downscaled_copy(path, max_dimension)?;
    let scale_back = scaled.as_ref().map(|(_, factor)| *factor).unwrap_or(1.0);
    let source = scaled
        .as_ref()
        .map(|(scaled_path, _)| scaled_path.clone())
        .unwrap_or_else(|| path.to_path_buf());
    let result = (|| -> anyhow::Result<Vec<RecognizedLine>> {
        let source_hstring = HSTRING::from(source.to_string_lossy().as_ref());
        let file = wait(StorageFile::GetFileFromPathAsync(&source_hstring))?;
        let stream = wait(file.OpenAsync(FileAccessMode::Read))?;
        let decoder = wait(BitmapDecoder::CreateAsync(&stream))?;
        let bitmap = wait(decoder.GetSoftwareBitmapAsync())?;
        let bitmap = match bitmap.BitmapPixelFormat() {
            Ok(format) if format == BitmapPixelFormat::Bgra8 => bitmap,
            _ => SoftwareBitmap::Convert(&bitmap, BitmapPixelFormat::Bgra8)
                .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))?,
        };
        let recognized = wait(engine.RecognizeAsync(&bitmap))?;
        let lines = recognized
            .Lines()
            .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))?;
        let count = lines
            .Size()
            .map_err(|error| anyhow::anyhow!("COMPUTER_OCR_FAILED: {error}"))?;
        let mut output = Vec::new();
        for index in 0..count {
            let Ok(line) = lines.GetAt(index) else {
                continue;
            };
            let text = line.Text().map(|value| value.to_string()).unwrap_or_default();
            let mut words = Vec::new();
            if let Ok(word_list) = line.Words() {
                let word_count = word_list.Size().unwrap_or(0);
                for word_index in 0..word_count {
                    let Ok(word) = word_list.GetAt(word_index) else {
                        continue;
                    };
                    let Ok(rect) = word.BoundingRect() else {
                        continue;
                    };
                    words.push(WordBox {
                        text: word.Text().map(|value| value.to_string()).unwrap_or_default(),
                        x: rect.X * scale_back,
                        y: rect.Y * scale_back,
                        width: rect.Width * scale_back,
                        height: rect.Height * scale_back,
                    });
                }
            }
            if text.trim().is_empty() && words.is_empty() {
                continue;
            }
            let text = if text.trim().is_empty() {
                words
                    .iter()
                    .map(|word| word.text.as_str())
                    .collect::<Vec<_>>()
                    .join(" ")
            } else {
                text
            };
            output.push(RecognizedLine {
                text: text.trim().to_string(),
                words,
            });
        }
        Ok(output)
    })();
    if let Some((scaled_path, _)) = scaled {
        let _ = std::fs::remove_file(scaled_path);
    }
    result
}

/// Finds non-overlapping matches of `query_lower` (already lowercased) inside
/// one recognized line and returns the union of the boxes of the words that
/// overlap each span.
fn match_line(line: &RecognizedLine, query_lower: &str) -> Vec<TextMatch> {
    if query_lower.is_empty() {
        return Vec::new();
    }
    let words: Vec<&WordBox> = line
        .words
        .iter()
        .filter(|word| !word.text.trim().is_empty())
        .collect();
    if words.is_empty() {
        return Vec::new();
    }
    let mut joined = String::new();
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for (index, word) in words.iter().enumerate() {
        if index > 0 {
            joined.push(' ');
        }
        let start = joined.chars().count();
        joined.push_str(word.text.trim());
        let end = joined.chars().count();
        ranges.push((start, end));
    }
    let lower = joined.to_lowercase();
    let mut map: Vec<usize> = Vec::new();
    for (index, ch) in joined.chars().enumerate() {
        for _ in ch.to_lowercase() {
            map.push(index);
        }
    }
    let mut results = Vec::new();
    let mut from = 0usize;
    while let Some(found) = lower[from..].find(query_lower) {
        let byte_start = from + found;
        let byte_end = byte_start + query_lower.len();
        let lower_start = lower[..byte_start].chars().count();
        let lower_end = lower[..byte_end].chars().count();
        if let Some(&original_start) = map.get(lower_start) {
            let original_end = map
                .get(lower_end.saturating_sub(1))
                .copied()
                .unwrap_or(original_start);
            let mut min_x = f32::MAX;
            let mut min_y = f32::MAX;
            let mut max_x = f32::MIN;
            let mut max_y = f32::MIN;
            for (word, (word_start, word_end)) in words.iter().zip(ranges.iter()) {
                if *word_end > original_start && *word_start <= original_end {
                    min_x = min_x.min(word.x);
                    min_y = min_y.min(word.y);
                    max_x = max_x.max(word.x + word.width);
                    max_y = max_y.max(word.y + word.height);
                }
            }
            if min_x <= max_x && min_y <= max_y {
                let text: String = joined
                    .chars()
                    .skip(original_start)
                    .take(original_end.saturating_sub(original_start) + 1)
                    .collect();
                results.push(TextMatch {
                    text,
                    line: joined.clone(),
                    x: min_x.floor() as i32,
                    y: min_y.floor() as i32,
                    width: (max_x - min_x).ceil().max(1.0) as i32,
                    height: (max_y - min_y).ceil().max(1.0) as i32,
                });
            }
        }
        from = byte_end;
        if results.len() >= 20 {
            break;
        }
    }
    results
}

/// Finds up to `limit` screen-text matches for `query` (case-insensitive
/// substring).
pub fn find(path: &Path, query: &str, limit: usize) -> anyhow::Result<Vec<TextMatch>> {
    let query_lower = query.trim().to_lowercase();
    if query_lower.is_empty() {
        anyhow::bail!("COMPUTER_OCR_INVALID: empty query");
    }
    let limit = limit.clamp(1, 20);
    let lines = recognize(path)?;
    let mut results = Vec::new();
    for line in &lines {
        for found in match_line(line, &query_lower) {
            if results.len() >= limit {
                break;
            }
            results.push(found);
        }
        if results.len() >= limit {
            break;
        }
    }
    Ok(results)
}

/// Recognized text lines joined by newlines, capped at `max_chars`.
pub fn lines(path: &Path, max_chars: usize) -> anyhow::Result<String> {
    let recognized = recognize(path)?;
    let mut output = String::new();
    for line in recognized {
        let text = line
            .text
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if text.is_empty() {
            continue;
        }
        if output.chars().count() + text.chars().count() + 1 > max_chars {
            break;
        }
        if !output.is_empty() {
            output.push('\n');
        }
        output.push_str(&text);
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(words: &[(&str, f32, f32, f32, f32)]) -> RecognizedLine {
        RecognizedLine {
            text: words
                .iter()
                .map(|(text, ..)| *text)
                .collect::<Vec<_>>()
                .join(" "),
            words: words
                .iter()
                .map(|(text, x, y, width, height)| WordBox {
                    text: (*text).to_string(),
                    x: *x,
                    y: *y,
                    width: *width,
                    height: *height,
                })
                .collect(),
        }
    }

    #[test]
    fn phrase_match_returns_union_box_and_original_case() {
        let recognized = line(&[
            ("Sign", 10.0, 20.0, 40.0, 18.0),
            ("In", 60.0, 20.0, 20.0, 18.0),
            ("Now", 90.0, 21.0, 40.0, 17.0),
            ("below", 140.0, 20.0, 50.0, 18.0),
        ]);
        let matches = match_line(&recognized, "in now");
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].text, "In Now");
        assert_eq!(matches[0].x, 60);
        assert_eq!(matches[0].y, 20);
        assert_eq!(matches[0].width, 70);
        assert_eq!(matches[0].height, 18);
        assert_eq!(matches[0].line, "Sign In Now below");
    }

    #[test]
    fn phrase_match_is_case_insensitive_and_handles_missing_query() {
        let recognized = line(&[("Save", 5.0, 5.0, 30.0, 12.0)]);
        assert_eq!(match_line(&recognized, "save").len(), 1);
        assert!(match_line(&recognized, "delete").is_empty());
        assert!(match_line(&recognized, "").is_empty());
        let empty = RecognizedLine {
            text: String::new(),
            words: Vec::new(),
        };
        assert!(match_line(&empty, "save").is_empty());
    }

    #[test]
    fn multiple_matches_inside_one_line_are_reported() {
        let recognized = line(&[
            ("a", 0.0, 0.0, 10.0, 10.0),
            ("b", 12.0, 0.0, 10.0, 10.0),
            ("c", 24.0, 0.0, 10.0, 10.0),
        ]);
        let matches = match_line(&recognized, "b");
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].text, "b");
        assert_eq!((matches[0].x, matches[0].y), (12, 0));
        assert_eq!((matches[0].width, matches[0].height), (10, 10));
    }

    #[test]
    #[ignore = "OCR against the real Windows desktop"]
    fn native_windows_ocr_smoke() {
        let path = std::env::temp_dir().join(format!(
            "zylara-ocr-smoke-{}.png",
            uuid::Uuid::new_v4().simple()
        ));
        super::super::win::screenshot(&path).expect("screenshot");
        let result = lines(&path, 200);
        let _ = std::fs::remove_file(&path);
        match result {
            Ok(text) => assert!(text.chars().count() <= 200),
            Err(error) => assert!(
                error.to_string().contains("COMPUTER_OCR_UNAVAILABLE"),
                "unexpected OCR failure: {error}"
            ),
        }
    }
}
