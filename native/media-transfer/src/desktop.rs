//! Tells the companion where the visible window edges are, so she can walk on them. Only rectangles leave this
//! process: no titles, no program names, no contents. It ends when its input closes.
use crate::RpcError;
use serde_json::{json, Value};
use std::{io::Read, mem::size_of, ptr::null_mut, thread, time::Duration};
use windows_sys::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
            Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        },
        UI::{
            HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2},
            WindowsAndMessaging::{EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT},
        },
    },
};

const NARROWEST: i32 = 120;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Window { id: usize, left: i32, top: i32, right: i32, bottom: i32 }

/// The parts of each window's top edge that no window in front of it covers. `windows` is ordered front to back.
fn edges(windows: &[Window]) -> Vec<(Window, usize)> {
    let mut found = Vec::new();
    for (depth, window) in windows.iter().enumerate() {
        let mut open = vec![(window.left, window.right)];
        for front in windows[..depth].iter().filter(|front| front.top <= window.top && front.bottom > window.top) {
            open = open.into_iter().flat_map(|(left, right)| [(left, right.min(front.left)), (left.max(front.right), right)]).filter(|(left, right)| right > left).collect();
        }
        open.sort_unstable();
        open.dedup();
        found.extend(open.into_iter().filter(|(left, right)| right - left >= NARROWEST).enumerate().map(|(part, (left, right))| (Window { left, right, ..*window }, part)));
    }
    found
}

fn class(window: HWND) -> String {
    let mut name = [0u16; 64];
    let length = unsafe { GetClassNameW(window, name.as_mut_ptr(), name.len() as i32) };
    String::from_utf16_lossy(&name[..length.max(0) as usize])
}
fn is_shell(window: HWND) -> bool { matches!(class(window).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") }
fn bounds(window: HWND) -> Option<RECT> {
    let mut frame = RECT::default();
    (unsafe { DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS as u32, (&raw mut frame).cast(), size_of::<RECT>() as u32) } == 0).then_some(frame)
}

unsafe extern "system" fn collect(window: HWND, list: LPARAM) -> BOOL {
    let list = unsafe { &mut *(list as *mut Vec<Window>) };
    let style = unsafe { GetWindowLongPtrW(window, GWL_EXSTYLE) } as u32;
    if unsafe { IsWindowVisible(window) } == 0 || unsafe { IsIconic(window) } != 0 || style & (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT) != 0 { return 1; }
    let mut cloaked = 0u32;
    unsafe { DwmGetWindowAttribute(window, DWMWA_CLOAKED as u32, (&raw mut cloaked).cast(), size_of::<u32>() as u32) };
    if cloaked != 0 || is_shell(window) { return 1; }
    if let Some(frame) = bounds(window).filter(|frame| frame.right - frame.left >= 160 && frame.bottom - frame.top >= 80) {
        list.push(Window { id: window as usize, left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom });
    }
    1
}

/// True while the window in use fills its whole monitor, as games and films do.
fn is_full_screen() -> bool {
    let window = unsafe { GetForegroundWindow() };
    if window == null_mut() || is_shell(window) { return false; }
    let mut monitor = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    let known = unsafe { GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &mut monitor) } != 0;
    let full = monitor.rcMonitor;
    known && bounds(window).is_some_and(|frame| frame.left <= full.left && frame.top <= full.top && frame.right >= full.right && frame.bottom >= full.bottom)
}

fn look() -> Value {
    let mut windows: Vec<Window> = Vec::new();
    unsafe { EnumWindows(Some(collect), (&raw mut windows) as LPARAM) };
    json!({ "full": is_full_screen(), "edges": edges(&windows).iter().map(|(window, part)| json!([window.id.to_string(), part, window.left, window.top, window.right, window.bottom])).collect::<Vec<_>>() })
}

pub fn run() -> Result<(), RpcError> {
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    thread::spawn(|| { let _ = std::io::stdin().read_to_end(&mut Vec::new()); std::process::exit(0) });
    let (mut last, mut calm) = (Value::Null, 0u32);
    loop {
        let now = look();
        if now != last { crate::publish(now.clone()); last = now; calm = 0; } else { calm = calm.saturating_add(1); }
        thread::sleep(Duration::from_millis(if calm < 30 { 33 } else { 160 })); // quick while something moves
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const fn window(id: usize, left: i32, top: i32, right: i32, bottom: i32) -> Window { Window { id, left, top, right, bottom } }

    #[test]
    fn only_uncovered_top_edges_can_be_walked_on() {
        let front = window(1, 400, 100, 800, 700);
        let behind = window(2, 100, 300, 1200, 900);
        let hidden = window(3, 450, 200, 750, 600);
        let parts: Vec<_> = edges(&[front, behind, hidden]).iter().map(|(edge, part)| (edge.id, *part, edge.left, edge.right)).collect();
        assert_eq!(parts, [(1, 0, 400, 800), (2, 0, 100, 400), (2, 1, 800, 1200)]);
    }
    #[test]
    fn narrow_leftovers_are_not_platforms() {
        assert_eq!(edges(&[window(1, 100, 0, 900, 500), window(2, 0, 50, 950, 400)]).len(), 1);
    }
    #[test]
    fn a_window_below_the_edge_covers_nothing() {
        assert_eq!(edges(&[window(1, 0, 400, 900, 800), window(2, 0, 50, 900, 700)]).len(), 2);
    }
}
