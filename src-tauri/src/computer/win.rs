//! Native Windows desktop backend.
//!
//! Uses `SendInput`, GDI, UI Automation and Win32 window APIs directly instead
//! of spawning PowerShell per action. All functions here are blocking and run
//! on `spawn_blocking` threads from the async wrappers in `computer::mod`.

use std::ffi::c_void;
use std::path::Path;
use std::sync::Once;

use serde_json::{json, Value};
use windows::core::{Interface, BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
    SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC, SRCCOPY,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::System::Variant::{
    VariantClear, VARIANT, VT_BOOL, VT_BSTR, VT_I2, VT_I4,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationCacheRequest, IUIAutomationElement,
    IUIAutomationTextPattern, TreeScope_Descendants, UIA_AutomationIdPropertyId,
    UIA_ButtonControlTypeId, UIA_CheckBoxControlTypeId, UIA_ComboBoxControlTypeId,
    UIA_ControlTypePropertyId, UIA_DataItemControlTypeId, UIA_DocumentControlTypeId,
    UIA_EditControlTypeId, UIA_HyperlinkControlTypeId, UIA_IsEnabledPropertyId,
    UIA_IsOffscreenPropertyId, UIA_IsPasswordPropertyId, UIA_ListItemControlTypeId,
    UIA_MenuItemControlTypeId, UIA_NamePropertyId, UIA_PROPERTY_ID,
    UIA_RadioButtonControlTypeId, UIA_SliderControlTypeId, UIA_SpinnerControlTypeId,
    UIA_SplitButtonControlTypeId, UIA_TabItemControlTypeId, UIA_TextControlTypeId,
    UIA_TextPatternId, UIA_TreeItemControlTypeId,
};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, VkKeyScanW, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT,
    KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_LEFTDOWN,
    MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_RIGHTDOWN,
    MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY, VK_BACK, VK_CONTROL,
    VK_DELETE, VK_DOWN, VK_ESCAPE, VK_F1, VK_HOME, VK_INSERT, VK_LEFT, VK_LWIN, VK_MENU,
    VK_NEXT, VK_PRIOR, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetForegroundWindow, GetLastActivePopup, GetSystemMetrics,
    GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, IsZoomed, SetCursorPos, SetForegroundWindow, ShowWindow, ShowWindowAsync,
    SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SW_MAXIMIZE,
    SW_MINIMIZE, SW_RESTORE,
};

use crate::domain::{now_ms, Settings};

use super::{ComputerScreenshot, ComputerWindow};

const MAX_UIA_ELEMENTS: usize = 400;
/// Hard cap for the text-name fallback of `extract_text`.
const MAX_UIA_TEXT_NODES: usize = 400;

static DPI_AWARE: Once = Once::new();

fn ensure_dpi_awareness() {
    DPI_AWARE.call_once(|| unsafe {
        // Fails harmlessly if the host already set a DPI context (Tauri does).
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    });
}

fn wide_to_string(buffer: &[u16]) -> String {
    let len = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..len])
}

fn process_name(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            Default::default(),
            PWSTR(buffer.as_mut_ptr()),
            &mut size,
        );
        let _ = CloseHandle(handle);
        result.ok()?;
        let path = String::from_utf16_lossy(&buffer[..size as usize]);
        Path::new(&path)
            .file_stem()
            .map(|stem| stem.to_string_lossy().to_string())
    }
}

fn foreground_title() -> String {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return String::new();
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; len as usize + 1];
        let copied = GetWindowTextW(hwnd, &mut buffer);
        if copied <= 0 {
            return String::new();
        }
        wide_to_string(&buffer[..copied as usize])
    }
}

fn foreground_pid() -> u32 {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return 0;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        pid
    }
}

pub fn active_window_title() -> String {
    foreground_title()
}

pub fn active_window_app() -> String {
    process_name(foreground_pid()).unwrap_or_default()
}

struct WindowList {
    hwnds: Vec<(HWND, u32)>,
    items: Vec<ComputerWindow>,
}

unsafe extern "system" fn enum_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return BOOL(1);
    }
    let mut buffer = vec![0u16; len as usize + 1];
    let copied = GetWindowTextW(hwnd, &mut buffer);
    if copied <= 0 {
        return BOOL(1);
    }
    let title = wide_to_string(&buffer[..copied as usize]);
    if title.trim().is_empty() {
        return BOOL(1);
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let app = process_name(pid).unwrap_or_default();
    let listing = &mut *(lparam.0 as *mut WindowList);
    listing.hwnds.push((hwnd, pid));
    listing.items.push(ComputerWindow {
        id: (hwnd.0 as usize).to_string(),
        title,
        app,
        minimized: IsIconic(hwnd).as_bool(),
        active: GetForegroundWindow() == hwnd,
    });
    BOOL(1)
}

fn list_windows() -> WindowList {
    let mut listing = WindowList {
        hwnds: Vec::new(),
        items: Vec::new(),
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_window),
            LPARAM(&mut listing as *mut WindowList as isize),
        );
    }
    listing
}

pub fn windows() -> Vec<ComputerWindow> {
    list_windows().items
}

/// Title and application of the foreground window in one snapshot.
pub fn active_window() -> (String, String) {
    let pid = foreground_pid();
    (foreground_title(), process_name(pid).unwrap_or_default())
}

/// Visible window matching `window_id` (HWND id from `windows()`; legacy
/// process ids are accepted when they unambiguously match a window owner).
pub fn window_info(window_id: &str) -> Option<ComputerWindow> {
    let trimmed = window_id.trim();
    if trimmed.is_empty() {
        return None;
    }
    let listing = list_windows();
    let position = resolve_position(&listing, trimmed)?;
    listing.items.get(position).cloned()
}

/// Info for the current foreground window, when it is in the visible listing.
pub fn active_window_info() -> Option<ComputerWindow> {
    list_windows().items.into_iter().find(|item| item.active)
}

fn resolve_position(listing: &WindowList, window_id: &str) -> Option<usize> {
    if let Some(position) = listing.items.iter().position(|item| item.id == window_id) {
        return Some(position);
    }
    if let Ok(raw) = window_id.parse::<usize>() {
        let hwnd = HWND(raw as *mut c_void);
        if let Some(position) = listing.hwnds.iter().position(|(handle, _)| *handle == hwnd) {
            return Some(position);
        }
        if let Ok(pid) = window_id.parse::<u32>() {
            return listing.hwnds.iter().position(|(_, owner)| *owner == pid);
        }
    }
    None
}

/// Origin of the virtual screen in physical pixels (negative on multi-monitor
/// setups where a display sits to the left/top of the primary monitor).
pub fn virtual_screen_origin() -> (i32, i32) {
    ensure_dpi_awareness();
    unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
        )
    }
}

/// Size of the virtual screen in physical pixels, without capturing pixels.
pub fn virtual_screen_size() -> (u32, u32) {
    ensure_dpi_awareness();
    unsafe {
        let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if width > 0 && height > 0 {
            (width as u32, height as u32)
        } else {
            (0, 0)
        }
    }
}

fn activate(hwnd: HWND) -> anyhow::Result<()> {
    unsafe {
        if GetForegroundWindow() == hwnd {
            return Ok(());
        }
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        if SetForegroundWindow(hwnd).as_bool() && GetForegroundWindow() == hwnd {
            return Ok(());
        }
        // Windows only lets a background process take the foreground when it
        // received the last input event. A harmless Alt tap unlocks the retry.
        let _ = send_inputs(&[
            key_input(VK_MENU, 0, KEYBD_EVENT_FLAGS(0)),
            key_input(VK_MENU, 0, KEYEVENTF_KEYUP),
        ]);
        let _ = ShowWindowAsync(hwnd, SW_RESTORE);
        let _ = BringWindowToTop(hwnd);
        if SetForegroundWindow(hwnd).as_bool() && GetForegroundWindow() == hwnd {
            return Ok(());
        }
    }
    anyhow::bail!(
        "COMPUTER_FOCUS_FAILED: the Windows foreground lock refused to activate the window"
    )
}

pub fn focus(window_id: &str) -> anyhow::Result<()> {
    window_action(window_id, "focus").map(|_| ())
}

/// Focus, minimize, maximize or restore a visible window and verify the result
/// against the real window state before returning.
pub fn window_action(window_id: &str, action: &str) -> anyhow::Result<ComputerWindow> {
    ensure_dpi_awareness();
    let trimmed = window_id.trim();
    if trimmed.is_empty() {
        anyhow::bail!("COMPUTER_WINDOW_INVALID: empty window id");
    }
    let listing = list_windows();
    let position = resolve_position(&listing, trimmed)
        .ok_or_else(|| anyhow::anyhow!("COMPUTER_WINDOW_NOT_FOUND: `{trimmed}`"))?;
    let (hwnd, _) = listing.hwnds[position];
    unsafe {
        match action {
            "focus" => activate(hwnd)?,
            "minimize" => {
                let _ = ShowWindow(hwnd, SW_MINIMIZE);
                if !IsIconic(hwnd).as_bool() {
                    anyhow::bail!("COMPUTER_WINDOW_FAILED: the window did not minimize");
                }
            }
            "maximize" => {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                activate(hwnd)?;
                let _ = ShowWindow(hwnd, SW_MAXIMIZE);
                if !IsZoomed(hwnd).as_bool() {
                    anyhow::bail!("COMPUTER_WINDOW_FAILED: the window did not maximize");
                }
            }
            "restore" => {
                if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                activate(hwnd)?;
                if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
                    anyhow::bail!(
                        "COMPUTER_WINDOW_FAILED: the window is still minimized or maximized"
                    );
                }
            }
            other => anyhow::bail!("COMPUTER_OP_UNSUPPORTED: `{other}`"),
        }
    }
    window_info(&(hwnd.0 as usize).to_string())
        .ok_or_else(|| anyhow::anyhow!("COMPUTER_WINDOW_NOT_FOUND: `{trimmed}`"))
}

pub fn focus_pid(pid: u32) -> anyhow::Result<()> {
    let listing = list_windows();
    if let Some((hwnd, _)) = listing.hwnds.iter().find(|(_, owner)| *owner == pid) {
        return activate(*hwnd);
    }
    anyhow::bail!("COMPUTER_WINDOW_NOT_FOUND: pid {pid}")
}

/* ----------------------------- capture ----------------------------- */

pub(crate) struct RawCapture {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) rgba: Vec<u8>,
}

/// One native GDI capture of the virtual screen for tools that annotate and
/// encode the frame themselves (no intermediate PNG on disk).
pub(crate) fn capture_raw() -> anyhow::Result<RawCapture> {
    capture_virtual_screen()
}

fn capture_virtual_screen() -> anyhow::Result<RawCapture> {
    ensure_dpi_awareness();
    unsafe {
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let width = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let height = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if width <= 0 || height <= 0 {
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: tela virtual vazia");
        }
        let screen_dc = GetDC(None);
        if screen_dc.0.is_null() {
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: GetDC falhou");
        }
        struct DcGuard(HDC, HDC, HBITMAP);
        impl Drop for DcGuard {
            fn drop(&mut self) {
                unsafe {
                    if !self.2.0.is_null() {
                        let _ = DeleteObject(self.2.into());
                    }
                    if !self.1.0.is_null() {
                        let _ = DeleteDC(self.1);
                    }
                    if !self.0.0.is_null() {
                        ReleaseDC(None, self.0);
                    }
                }
            }
        }
        let mem_dc = CreateCompatibleDC(Some(screen_dc));
        if mem_dc.0.is_null() {
            ReleaseDC(None, screen_dc);
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: CreateCompatibleDC falhou");
        }
        let bitmap_info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let bitmap = match CreateDIBSection(
            Some(screen_dc),
            &bitmap_info,
            DIB_RGB_COLORS,
            &mut bits,
            None,
            0,
        ) {
            Ok(bitmap) => bitmap,
            Err(error) => {
                let _ = DeleteDC(mem_dc);
                ReleaseDC(None, screen_dc);
                anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: CreateDIBSection: {error}");
            }
        };
        let guard = DcGuard(screen_dc, mem_dc, bitmap);
        if bits.is_null() {
            drop(guard);
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: buffer DIB nulo");
        }
        let old = SelectObject(guard.1, bitmap.into());
        if old.0.is_null() {
            drop(guard);
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: SelectObject falhou");
        }
        let copied = BitBlt(guard.1, 0, 0, width, height, Some(screen_dc), x, y, SRCCOPY);
        let _ = SelectObject(guard.1, old);
        if let Err(error) = copied {
            drop(guard);
            anyhow::bail!("COMPUTER_SCREENSHOT_FAILED: BitBlt: {error}");
        }
        let byte_len = width as usize * height as usize * 4;
        let bgra = std::slice::from_raw_parts(bits as *const u8, byte_len);
        let mut rgba = vec![0u8; byte_len];
        for pixel in bgra.chunks_exact(4).zip(rgba.chunks_exact_mut(4)) {
            pixel.1[0] = pixel.0[2];
            pixel.1[1] = pixel.0[1];
            pixel.1[2] = pixel.0[0];
            pixel.1[3] = 255;
        }
        Ok(RawCapture {
            width: width as u32,
            height: height as u32,
            rgba,
        })
    }
}

pub fn screenshot(path: &Path) -> anyhow::Result<(u32, u32)> {
    let captured = capture_virtual_screen()?;
    let image = image::RgbaImage::from_raw(captured.width, captured.height, captured.rgba)
        .ok_or_else(|| anyhow::anyhow!("COMPUTER_SCREENSHOT_FAILED: invalid RGBA buffer"))?;
    image
        .save(path)
        .map_err(|error| anyhow::anyhow!("COMPUTER_SCREENSHOT_FAILED: save PNG: {error}"))?;
    Ok((captured.width, captured.height))
}

/// JPEG frame for the live local stream (no temp files, no PowerShell).
pub fn capture_jpeg(quality: u8) -> anyhow::Result<(u32, u32, Vec<u8>)> {
    let captured = capture_virtual_screen()?;
    let image = image::RgbaImage::from_raw(captured.width, captured.height, captured.rgba)
        .ok_or_else(|| anyhow::anyhow!("COMPUTER_SCREENSHOT_FAILED: invalid RGBA buffer"))?;
    let mut bytes = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(
        &mut bytes,
        quality.clamp(30, 95),
    );
    encoder
        .encode_image(&image)
        .map_err(|error| anyhow::anyhow!("COMPUTER_STREAM_FRAME_FAILED: {error}"))?;
    Ok((captured.width, captured.height, bytes))
}

pub async fn screenshot_async(
    settings: &Settings,
    data_dir: &std::path::Path,
    conversation_id: &str,
) -> anyhow::Result<ComputerScreenshot> {
    if super::backend(settings) != super::ComputerBackend::Local {
        anyhow::bail!("COMPUTER_BACKEND_MISMATCH");
    }
    let dir = super::screenshot_dir(data_dir, conversation_id);
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("shot-{}.png", uuid::Uuid::new_v4()));
    let target = path.clone();
    let (width, height) = tokio::task::spawn_blocking(move || screenshot(&target))
        .await
        .map_err(|error| anyhow::anyhow!("COMPUTER_SCREENSHOT_FAILED: {error}"))??;
    Ok(ComputerScreenshot {
        path: path.to_string_lossy().to_string(),
        width,
        height,
        display: "primary".to_string(),
        captured_at: now_ms(),
    })
}

/* ------------------------------ input ------------------------------ */

fn send_inputs(inputs: &[INPUT]) -> anyhow::Result<()> {
    if inputs.is_empty() {
        return Ok(());
    }
    let inserted = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if inserted as usize != inputs.len() {
        anyhow::bail!(
            "COMPUTER_INPUT_FAILED: SendInput enviou {inserted} de {} eventos",
            inputs.len()
        );
    }
    Ok(())
}

fn mouse_input(flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS, data: u32) -> INPUT {
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: data,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn key_input(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn move_cursor(x: i32, y: i32) -> anyhow::Result<()> {
    unsafe { SetCursorPos(x, y) }
        .map_err(|error| anyhow::anyhow!("COMPUTER_MOVE_FAILED: SetCursorPos({x}, {y}): {error}"))
}

fn button_flags(button: &str) -> (windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS, windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS) {
    match button {
        "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    }
}

pub fn click(x: i32, y: i32, button: &str, clicks: u8) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    move_cursor(x, y)?;
    let (down, up) = button_flags(button);
    let repeats = clicks.clamp(1, 3);
    for index in 0..repeats {
        send_inputs(&[mouse_input(down, 0), mouse_input(up, 0)])?;
        if index + 1 < repeats {
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
    }
    Ok(())
}

pub fn move_pointer(x: i32, y: i32) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    move_cursor(x, y)
}

pub fn drag(from_x: i32, from_y: i32, to_x: i32, to_y: i32, button: &str) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    move_cursor(from_x, from_y)?;
    let (down, up) = button_flags(button);
    send_inputs(&[mouse_input(down, 0)])?;
    let steps = 16i32;
    for step in 1..=steps {
        let x = from_x + (to_x - from_x) * step / steps;
        let y = from_y + (to_y - from_y) * step / steps;
        let _ = unsafe { SetCursorPos(x, y) };
        std::thread::sleep(std::time::Duration::from_millis(8));
    }
    send_inputs(&[mouse_input(up, 0)])?;
    Ok(())
}

pub fn scroll(x: i32, y: i32, delta: i32) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    if delta == 0 {
        return Ok(());
    }
    move_cursor(x, y)?;
    send_inputs(&[mouse_input(MOUSEEVENTF_WHEEL, delta as u32)])?;
    Ok(())
}

fn is_modifier(name: &str) -> bool {
    matches!(
        name,
        "ctrl" | "control" | "alt" | "shift" | "win" | "meta" | "cmd" | "super"
    )
}

fn modifier_vk(name: &str) -> Option<VIRTUAL_KEY> {
    match name {
        "ctrl" | "control" => Some(VK_CONTROL),
        "alt" => Some(VK_MENU),
        "shift" => Some(VK_SHIFT),
        "win" | "meta" | "cmd" | "super" => Some(VK_LWIN),
        _ => None,
    }
}

fn named_key(name: &str) -> Option<VIRTUAL_KEY> {
    Some(match name {
        "enter" | "return" => VK_RETURN,
        "tab" => VK_TAB,
        "esc" | "escape" => VK_ESCAPE,
        "space" => VK_SPACE,
        "backspace" | "bksp" => VK_BACK,
        "delete" | "del" => VK_DELETE,
        "insert" | "ins" => VK_INSERT,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "home" => VK_HOME,
        "end" => windows::Win32::UI::Input::KeyboardAndMouse::VK_END,
        "pageup" | "pgup" => VK_PRIOR,
        "pagedown" | "pgdn" => VK_NEXT,
        "f1" => VK_F1,
        "f2" => VIRTUAL_KEY(VK_F1.0 + 1),
        "f3" => VIRTUAL_KEY(VK_F1.0 + 2),
        "f4" => VIRTUAL_KEY(VK_F1.0 + 3),
        "f5" => VIRTUAL_KEY(VK_F1.0 + 4),
        "f6" => VIRTUAL_KEY(VK_F1.0 + 5),
        "f7" => VIRTUAL_KEY(VK_F1.0 + 6),
        "f8" => VIRTUAL_KEY(VK_F1.0 + 7),
        "f9" => VIRTUAL_KEY(VK_F1.0 + 8),
        "f10" => VIRTUAL_KEY(VK_F1.0 + 9),
        "f11" => VIRTUAL_KEY(VK_F1.0 + 10),
        "f12" => VIRTUAL_KEY(VK_F1.0 + 11),
        _ => return None,
    })
}

/// Parses a key combination into modifiers + one key. Pure so it can be
/// unit-tested without injecting input.
pub(crate) fn key_combo_plan(combo: &str) -> Result<(Vec<VIRTUAL_KEY>, VIRTUAL_KEY, u16), String> {
    let mut modifiers = Vec::new();
    let parts: Vec<&str> = combo
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() {
        return Err(crate::i18n::t("computer.errors.keyCombo"));
    }
    for part in &parts[..parts.len() - 1] {
        let lower = part.to_ascii_lowercase();
        let vk = modifier_vk(&lower)
            .ok_or_else(|| crate::i18n::t_args("computer.errors.keyUnsupported", &[("key", part)]))?;
        if !modifiers.contains(&vk) {
            modifiers.push(vk);
        }
    }
    let last = parts[parts.len() - 1];
    if is_modifier(&last.to_ascii_lowercase()) {
        // A lone modifier/combo ending in a modifier is accepted as that key.
        let vk = modifier_vk(&last.to_ascii_lowercase())
            .ok_or_else(|| crate::i18n::t("computer.errors.keyCombo"))?;
        return Ok((modifiers, vk, 0));
    }
    if let Some(vk) = named_key(&last.to_ascii_lowercase()) {
        return Ok((modifiers, vk, 0));
    }
    let mut chars = last.chars();
    let Some(ch) = chars.next() else {
        return Err(crate::i18n::t("computer.errors.keyCombo"));
    };
    if chars.next().is_some() || !ch.is_ascii() {
        return Err(crate::i18n::t_args(
            "computer.errors.keyUnsupported",
            &[("key", last)],
        ));
    }
    let scan = unsafe { VkKeyScanW(ch as u16) };
    if scan == -1 {
        return Err(crate::i18n::t_args(
            "computer.errors.keyUnsupported",
            &[("key", last)],
        ));
    }
    let vk = VIRTUAL_KEY((scan & 0xFF) as u16);
    // Letters/digits in a shortcut are virtual keys, not characters: "WIN+R"
    // must not synthesize Shift just because the model wrote an uppercase R.
    // Shift is only inferred for punctuation that requires it on the layout.
    let shift = if ch.is_ascii_alphanumeric() { 0 } else { (scan >> 8) & 1 };
    if shift != 0 && !modifiers.contains(&VK_SHIFT) {
        modifiers.push(VK_SHIFT);
    }
    Ok((modifiers, vk, 0))
}

pub fn key(combo: &str) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    let (modifiers, vk, scan) = key_combo_plan(combo).map_err(|error| anyhow::anyhow!(error))?;
    let mut inputs = Vec::with_capacity(modifiers.len() * 2 + 2);
    for modifier in &modifiers {
        inputs.push(key_input(*modifier, 0, KEYBD_EVENT_FLAGS(0)));
    }
    inputs.push(key_input(vk, scan, KEYBD_EVENT_FLAGS(0)));
    inputs.push(key_input(vk, scan, KEYEVENTF_KEYUP));
    for modifier in modifiers.iter().rev() {
        inputs.push(key_input(*modifier, 0, KEYEVENTF_KEYUP));
    }
    send_inputs(&inputs)
}

fn enter_inputs() -> [INPUT; 2] {
    [
        key_input(VK_RETURN, 0, KEYBD_EVENT_FLAGS(0)),
        key_input(VK_RETURN, 0, KEYEVENTF_KEYUP),
    ]
}

pub fn type_text(text: &str) -> anyhow::Result<()> {
    ensure_dpi_awareness();
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut inputs: Vec<INPUT> = Vec::new();
    let flush = |inputs: &mut Vec<INPUT>| -> anyhow::Result<()> {
        if inputs.is_empty() {
            return Ok(());
        }
        let result = send_inputs(inputs);
        inputs.clear();
        result
    };
    for ch in normalized.chars() {
        match ch {
            '\n' => {
                inputs.extend(enter_inputs());
            }
            '\t' => {
                inputs.push(key_input(VK_TAB, 0, KEYBD_EVENT_FLAGS(0)));
                inputs.push(key_input(VK_TAB, 0, KEYEVENTF_KEYUP));
            }
            _ => {
                let mut units = [0u16; 2];
                for unit in ch.encode_utf16(&mut units) {
                    inputs.push(key_input(
                        VIRTUAL_KEY(0),
                        *unit,
                        KEYEVENTF_UNICODE,
                    ));
                    inputs.push(key_input(
                        VIRTUAL_KEY(0),
                        *unit,
                        KEYEVENTF_KEYUP | KEYEVENTF_UNICODE,
                    ));
                }
            }
        }
        if inputs.len() >= 128 {
            flush(&mut inputs)?;
        }
    }
    flush(&mut inputs)
}

/* ----------------------------- clipboard ----------------------------- */

fn arboard_error(code: &str, error: impl std::fmt::Display) -> anyhow::Error {
    anyhow::anyhow!("{code}: {error}")
}

pub fn clipboard_read() -> anyhow::Result<String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|error| arboard_error("COMPUTER_CLIPBOARD_FAILED", error))?;
    match clipboard.get_text() {
        Ok(text) => Ok(text),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(error) => Err(arboard_error("COMPUTER_CLIPBOARD_FAILED", error)),
    }
}

pub fn clipboard_write(text: &str) -> anyhow::Result<()> {
    let mut clipboard = arboard::Clipboard::new().map_err(|error| arboard_error("COMPUTER_CLIPBOARD_FAILED", error))?;
    clipboard
        .set_text(text.to_string())
        .map_err(|error| arboard_error("COMPUTER_CLIPBOARD_FAILED", error))
}

/* -------------------------- UI Automation -------------------------- */

fn control_type_role(control_type: i32) -> Option<&'static str> {
    let id = control_type;
    if id == UIA_ButtonControlTypeId.0 {
        Some("button")
    } else if id == UIA_EditControlTypeId.0 {
        Some("edit")
    } else if id == UIA_ComboBoxControlTypeId.0 {
        Some("combobox")
    } else if id == UIA_CheckBoxControlTypeId.0 {
        Some("checkbox")
    } else if id == UIA_RadioButtonControlTypeId.0 {
        Some("radio")
    } else if id == UIA_HyperlinkControlTypeId.0 {
        Some("link")
    } else if id == UIA_ListItemControlTypeId.0 {
        Some("listitem")
    } else if id == UIA_MenuItemControlTypeId.0 {
        Some("menuitem")
    } else if id == UIA_TabItemControlTypeId.0 {
        Some("tab")
    } else if id == UIA_TreeItemControlTypeId.0 {
        Some("treeitem")
    } else if id == UIA_DataItemControlTypeId.0 {
        Some("dataitem")
    } else if id == UIA_SliderControlTypeId.0 {
        Some("slider")
    } else if id == UIA_SpinnerControlTypeId.0 {
        Some("spinner")
    } else if id == UIA_SplitButtonControlTypeId.0 {
        Some("splitbutton")
    } else {
        None
    }
}

unsafe fn variant_string(value: &VARIANT) -> String {
    let inner = &value.Anonymous.Anonymous;
    if inner.vt == VT_BSTR {
        let bstr: &windows::core::BSTR = &inner.Anonymous.bstrVal;
        bstr.to_string()
    } else {
        String::new()
    }
}

unsafe fn cached_string(element: &IUIAutomationElement, property: UIA_PROPERTY_ID) -> String {
    let Ok(mut value) = element.GetCachedPropertyValue(property) else {
        return String::new();
    };
    let text = variant_string(&value);
    let _ = VariantClear(&mut value);
    text
}

unsafe fn cached_i32(element: &IUIAutomationElement, property: UIA_PROPERTY_ID) -> Option<i32> {
    let mut value = element.GetCachedPropertyValue(property).ok()?;
    let inner = &value.Anonymous.Anonymous;
    let result = if inner.vt == VT_I4 {
        Some(inner.Anonymous.lVal)
    } else if inner.vt == VT_I2 {
        Some(i32::from(inner.Anonymous.iVal))
    } else {
        None
    };
    let _ = VariantClear(&mut value);
    result
}

unsafe fn cached_bool(element: &IUIAutomationElement, property: UIA_PROPERTY_ID) -> Option<bool> {
    let mut value = element.GetCachedPropertyValue(property).ok()?;
    let inner = &value.Anonymous.Anonymous;
    let result = if inner.vt == VT_BOOL {
        Some(inner.Anonymous.boolVal.0 != 0)
    } else {
        None
    };
    let _ = VariantClear(&mut value);
    result
}

unsafe fn build_uia_cache_request(
    automation: &IUIAutomation,
) -> Result<IUIAutomationCacheRequest, String> {
    let cache = automation
        .CreateCacheRequest()
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    cache
        .SetTreeScope(TreeScope_Descendants)
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    for property in [
        UIA_ControlTypePropertyId,
        UIA_NamePropertyId,
        UIA_IsOffscreenPropertyId,
        UIA_IsPasswordPropertyId,
        UIA_IsEnabledPropertyId,
        UIA_AutomationIdPropertyId,
    ] {
        cache
            .AddProperty(property)
            .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    }
    Ok(cache)
}

/// Reads the element properties from the UIA cache filled by
/// `FindAllBuildCache`, avoiding one cross-process call per property. The
/// bounding rectangle stays a current property (a cached VARIANT array would
/// need a SafeArray round-trip of its own).
unsafe fn collect_element_cached(element: &IUIAutomationElement, output: &mut Vec<Value>) {
    let Some(role) = cached_i32(element, UIA_ControlTypePropertyId)
        .and_then(control_type_role)
    else {
        return;
    };
    if cached_bool(element, UIA_IsOffscreenPropertyId).unwrap_or(true) {
        return;
    }
    let Ok(rect) = element.CurrentBoundingRectangle() else {
        return;
    };
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    if width <= 0 || height <= 0 {
        return;
    }
    let name = cached_string(element, UIA_NamePropertyId);
    let automation_id = cached_string(element, UIA_AutomationIdPropertyId);
    let password = cached_bool(element, UIA_IsPasswordPropertyId).unwrap_or(false);
    let enabled = cached_bool(element, UIA_IsEnabledPropertyId).unwrap_or(true);
    if name.trim().is_empty() && automation_id.trim().is_empty() && !password {
        return;
    }
    output.push(json!({
        "name": name.chars().take(160).collect::<String>(),
        "type": role,
        "x": rect.left,
        "y": rect.top,
        "width": width,
        "height": height,
        "id": automation_id,
        "password": password,
        "enabled": enabled,
    }));
}

unsafe fn collect_uia_from_cached(
    automation: &IUIAutomation,
    root: &IUIAutomationElement,
    cache: &IUIAutomationCacheRequest,
    output: &mut Vec<Value>,
) -> Result<(), String> {
    let condition = automation
        .CreateTrueCondition()
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    let elements = match root.FindAllBuildCache(TreeScope_Descendants, &condition, cache) {
        Ok(elements) => elements,
        Err(_) => {
            // Some providers reject cached traversals; fall back to the
            // uncached collector instead of returning an empty tree.
            return collect_uia_from(automation, root, output);
        }
    };
    let length = elements
        .Length()
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    for index in 0..length {
        if output.len() >= MAX_UIA_ELEMENTS {
            break;
        }
        let Ok(element) = elements.GetElement(index) else {
            continue;
        };
        collect_element_cached(&element, output);
    }
    Ok(())
}

unsafe fn collect_uia_from(
    automation: &IUIAutomation,
    root: &IUIAutomationElement,
    output: &mut Vec<Value>,
) -> Result<(), String> {
    let condition = automation
        .CreateTrueCondition()
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    let elements = root
        .FindAll(TreeScope_Descendants, &condition)
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    let length = elements.Length().map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    for index in 0..length {
        if output.len() >= MAX_UIA_ELEMENTS {
            break;
        }
        let Ok(element) = elements.GetElement(index) else {
            continue;
        };
        collect_element(&element, output);
    }
    Ok(())
}

/// Roots of a scoped observation: the foreground window plus its active popup
/// (menus and dropdowns live in separate top-level windows).
unsafe fn foreground_roots(automation: &IUIAutomation) -> Vec<IUIAutomationElement> {
    let foreground = GetForegroundWindow();
    if foreground.0.is_null() {
        return Vec::new();
    }
    let mut roots = Vec::new();
    if let Ok(element) = automation.ElementFromHandle(foreground) {
        roots.push(element);
    }
    let popup = GetLastActivePopup(foreground);
    if !popup.0.is_null() && popup != foreground && IsWindowVisible(popup).as_bool() {
        if let Ok(element) = automation.ElementFromHandle(popup) {
            roots.push(element);
        }
    }
    roots
}

unsafe fn collect_scoped(
    automation: &IUIAutomation,
    active_only: bool,
) -> Result<Vec<Value>, String> {
    let mut output = Vec::new();
    let cache = build_uia_cache_request(automation).ok();
    let scoped = if active_only {
        foreground_roots(automation)
    } else {
        Vec::new()
    };
    let collect = |root: &IUIAutomationElement, output: &mut Vec<Value>| -> Result<(), String> {
        if let Some(cache) = cache.as_ref() {
            collect_uia_from_cached(automation, root, cache, output)
        } else {
            collect_uia_from(automation, root, output)
        }
    };
    if !scoped.is_empty() {
        for root in scoped {
            collect(&root, &mut output)?;
            if output.len() >= MAX_UIA_ELEMENTS {
                break;
            }
        }
        return Ok(output);
    }
    let root = automation
        .GetRootElement()
        .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
    collect(&root, &mut output)?;
    Ok(output)
}

fn run_uia<T>(body: impl FnOnce(&IUIAutomation) -> Result<T, String>) -> anyhow::Result<T> {
    unsafe {
        let init = CoInitializeEx(None, COINIT_MULTITHREADED);
        let should_uninitialize = init.is_ok();
        let result = (|| -> Result<T, String> {
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| format!("COMPUTER_TREE_FAILED: UIAutomation unavailable: {error}"))?;
            body(&automation)
        })();
        if should_uninitialize {
            CoUninitialize();
        }
        result.map_err(|error| anyhow::anyhow!(error))
    }
}

pub fn ui_tree() -> anyhow::Result<Value> {
    Ok(Value::Array(run_uia(|automation| unsafe {
        collect_scoped(automation, false)
    })?))
}

/// UIA tree scoped to the foreground window (and its active popup); the whole
/// desktop is used only when there is no foreground window.
pub fn ui_tree_scoped(active_only: bool) -> anyhow::Result<Value> {
    Ok(Value::Array(run_uia(|automation| unsafe {
        collect_scoped(automation, active_only)
    })?))
}

unsafe fn text_pattern_text(element: &IUIAutomationElement, max_chars: usize) -> Option<String> {
    let unknown = element.GetCurrentPattern(UIA_TextPatternId).ok()?;
    let pattern: IUIAutomationTextPattern = unknown.cast().ok()?;
    let range = pattern.DocumentRange().ok()?;
    let limit = i32::try_from(max_chars.saturating_add(1)).unwrap_or(i32::MAX);
    let text = range.GetText(limit).ok()?.to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

/// Visible text of the foreground window (or `window_id`). TextPattern covers
/// browsers/editors; when it is unavailable the names of Text/Document nodes
/// are collected instead. Sensitive fields marked as password are never
/// exposed by UIA, matching the screenshot policy.
pub fn extract_text(window_id: Option<&str>, max_chars: usize) -> anyhow::Result<String> {
    let max_chars = max_chars.clamp(200, 60_000);
    let hwnd = match window_id.map(str::trim).filter(|value| !value.is_empty()) {
        Some(id) => {
            let listing = list_windows();
            let position = resolve_position(&listing, id)
                .ok_or_else(|| anyhow::anyhow!("COMPUTER_WINDOW_NOT_FOUND: `{id}`"))?;
            listing.hwnds[position].0
        }
        None => unsafe { GetForegroundWindow() },
    };
    if hwnd.0.is_null() {
        anyhow::bail!("COMPUTER_WINDOW_NOT_FOUND: no foreground window");
    }
    run_uia(|automation| unsafe {
        let root = automation
            .ElementFromHandle(hwnd)
            .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
        let condition = automation
            .CreateTrueCondition()
            .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
        let elements = root
            .FindAll(TreeScope_Descendants, &condition)
            .map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
        let length = elements.Length().map_err(|error| format!("COMPUTER_TREE_FAILED: {error}"))?;
        let mut best = String::new();
        let mut candidates = 0usize;
        for index in 0..length {
            if candidates >= 8 {
                break;
            }
            let Ok(element) = elements.GetElement(index) else {
                continue;
            };
            let Ok(control_type) = element.CurrentControlType() else {
                continue;
            };
            let document_like = control_type.0 == UIA_DocumentControlTypeId.0
                || control_type.0 == UIA_EditControlTypeId.0
                || control_type.0 == UIA_TextControlTypeId.0;
            if !document_like {
                continue;
            }
            candidates += 1;
            if let Some(text) = text_pattern_text(&element, max_chars) {
                if text.chars().count() > best.chars().count() {
                    best = text;
                }
            }
        }
        if best.trim().is_empty() {
            let mut joined = String::new();
            let mut seen = std::collections::HashSet::new();
            let limit = length.min(MAX_UIA_TEXT_NODES as i32);
            for index in 0..limit {
                let Ok(element) = elements.GetElement(index) else {
                    continue;
                };
                let Ok(control_type) = element.CurrentControlType() else {
                    continue;
                };
                if control_type.0 != UIA_TextControlTypeId.0
                    && control_type.0 != UIA_DocumentControlTypeId.0
                {
                    continue;
                }
                if element
                    .CurrentIsOffscreen()
                    .map(|flag| flag.as_bool())
                    .unwrap_or(true)
                {
                    continue;
                }
                let name = element
                    .CurrentName()
                    .map(|value| value.to_string())
                    .unwrap_or_default();
                let name = name.trim();
                if name.is_empty() || !seen.insert(name.to_string()) {
                    continue;
                }
                if joined.chars().count() + name.chars().count() + 1 > max_chars {
                    break;
                }
                if !joined.is_empty() {
                    joined.push('\n');
                }
                joined.push_str(name);
            }
            best = joined;
        }
        Ok(best.chars().take(max_chars).collect::<String>())
    })
}

unsafe fn collect_element(element: &IUIAutomationElement, output: &mut Vec<Value>) {
    if element
        .CurrentIsOffscreen()
        .map(|flag| flag.as_bool())
        .unwrap_or(true)
    {
        return;
    }
    let Ok(control_type) = element.CurrentControlType() else {
        return;
    };
    let Some(role) = control_type_role(control_type.0) else {
        return;
    };
    let Ok(rect) = element.CurrentBoundingRectangle() else {
        return;
    };
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    if width <= 0 || height <= 0 {
        return;
    }
    let name = element
        .CurrentName()
        .map(|value| value.to_string())
        .unwrap_or_default();
    let automation_id = element
        .CurrentAutomationId()
        .map(|value| value.to_string())
        .unwrap_or_default();
    let password = element
        .CurrentIsPassword()
        .map(|flag| flag.as_bool())
        .unwrap_or(false);
    let enabled = element
        .CurrentIsEnabled()
        .map(|flag| flag.as_bool())
        .unwrap_or(true);
    if name.trim().is_empty() && automation_id.trim().is_empty() && !password {
        return;
    }
    output.push(json!({
        "name": name.chars().take(160).collect::<String>(),
        "type": role,
        "x": rect.left,
        "y": rect.top,
        "width": width,
        "height": height,
        "id": automation_id,
        "password": password,
        "enabled": enabled,
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_combo_parser_handles_modifiers_named_keys_and_shifted_chars() {
        let (modifiers, key, _) = key_combo_plan("CTRL+SHIFT+S").expect("combo");
        assert_eq!(modifiers, vec![VK_CONTROL, VK_SHIFT]);
        assert_eq!(key, VIRTUAL_KEY(0x53));
        let (modifiers, key, _) = key_combo_plan("ENTER").expect("enter");
        assert!(modifiers.is_empty());
        assert_eq!(key, VK_RETURN);
        let (modifiers, key, _) = key_combo_plan("WIN+R").expect("win combo");
        assert_eq!(modifiers, vec![VK_LWIN]);
        assert_eq!(key, VIRTUAL_KEY(0x52));
        let (modifiers, key, _) = key_combo_plan("SHIFT+TAB").expect("shift+tab");
        assert_eq!(modifiers, vec![VK_SHIFT]);
        assert_eq!(key, VK_TAB);
        assert!(key_combo_plan("CTRL+NOTAKEY").is_err());
        assert!(key_combo_plan("").is_err());
    }

    #[test]
    fn control_types_map_to_grounding_roles() {
        assert_eq!(control_type_role(UIA_ButtonControlTypeId.0), Some("button"));
        assert_eq!(control_type_role(UIA_EditControlTypeId.0), Some("edit"));
        assert_eq!(control_type_role(50020), None);
    }

    #[test]
    #[ignore = "captures and reads the real Windows desktop"]
    fn native_windows_capture_tree_and_windows_smoke() {
        let (width, height, bytes) = capture_jpeg(70).expect("native capture");
        assert!(width > 0 && height > 0);
        assert!(bytes.len() > 100);
        let tree = ui_tree().expect("uia tree");
        assert!(tree.is_array(), "ui_tree must always return an array");
        let scoped = ui_tree_scoped(true).expect("scoped uia tree");
        assert!(scoped.is_array(), "scoped tree must always return an array");
        let listing = windows();
        assert!(listing.iter().all(|window| !window.title.is_empty()));
        let active = active_window();
        assert!(!active.0.is_empty());
        let _ = active_window_info();
        if let Some(window) = listing.first() {
            assert!(window_info(&window.id).is_some());
            let excerpt = extract_text(Some(&window.id), 500).expect("extract text");
            assert!(excerpt.chars().count() <= 500);
        }
        let _ = active_window_title();
        let _ = active_window_app();
        let _ = virtual_screen_origin();
        let capture = capture_virtual_screen().expect("raw capture");
        assert_eq!(capture.rgba.len(), capture.width as usize * capture.height as usize * 4);
    }

    #[test]
    #[ignore = "moves focus and window state on the real Windows desktop"]
    fn native_windows_window_action_smoke() {
        let listing = windows();
        let Some(target) = listing.iter().find(|window| !window.minimized) else {
            return;
        };
        let restored = window_action(&target.id, "restore").expect("restore");
        assert!(!restored.minimized);
        let focused = window_action(&target.id, "focus").expect("focus");
        assert!(focused.active, "focus must verify the foreground window");
        let minimized = window_action(&target.id, "minimize").expect("minimize");
        assert!(minimized.minimized);
        let restored = window_action(&target.id, "restore").expect("restore after minimize");
        assert!(!restored.minimized);
    }
}
