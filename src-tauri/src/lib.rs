//! The native shell of the app (TD-004_spec.md).
//!
//! The web content gets as little native capability as possible. The shell has one command,
//! `ping`, for the proof that a call works through the isolation pattern (spike S2), and it keeps
//! the window from going anywhere outside the app.

use std::io::Write;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::Manager;

/// Where the shell keeps what it is handed, one entry per line: in its cache folder, the one the
/// system gives the app. The README of the app says where that is on each desktop system.
const LOG_FILE: &str = "shell.log";

fn log_text(app: &tauri::AppHandle, text: &str) {
    let Ok(dir) = app.path().app_cache_dir() else {
        return;
    };
    let _ = std::fs::create_dir_all(&dir);
    let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(LOG_FILE))
    else {
        return;
    };
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|passed| passed.as_millis())
        .unwrap_or(0);
    let _ = writeln!(file, "[{millis}] {text}");
}

/// Answers with the text it is given, and writes it to the shell's log.
///
/// The diagnostics of the app hand their report to this command: the log file is the record of
/// a run, whether or not anyone is at the screen.
///
/// The argument is not called `payload`: with the isolation pattern, the frame that forwards
/// a call drops any call whose only argument is, because it takes that for an answer
/// (src/platform/tauri.ts names the rule).
#[tauri::command]
fn ping(app: tauri::AppHandle, text: String) -> String {
    log_text(&app, &text);
    text
}

/// Whether the window may go to an address.
///
/// The app runs downloaded code in its own origin, and its pages carry links that lead out of it,
/// to the website and to GitHub. The window stays on what is the app's own: a document of the
/// app (`tauri:`), a document made on the computer (`blob:`, `data:`, `about:`), and, on Windows,
/// the two addresses the library of the shell serves the app from, `http://tauri.localhost` and
/// `http://ipc.localhost`: without them no page of the app loads there. Every other `http:` and
/// `https:` address is denied, in the top frame and in any frame. The one exception is the
/// loopback of the computer while the app is developed, which is where `tauri dev` loads the
/// page from: an embedded build has nothing to fetch from it, and every local web page would
/// otherwise be a page of the window. The frame that alone talks to the shell is allowed before
/// this is asked (TD-004_spec.md, the native capability boundary).
fn navigation_allowed(url: &tauri::Url) -> bool {
    if matches!(url.scheme(), "tauri" | "ipc" | "blob" | "data" | "about") {
        return true;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    if url.scheme() == "http" && matches!(host, "tauri.localhost" | "ipc.localhost") {
        return true;
    }
    tauri::is_dev()
        && matches!(url.scheme(), "http" | "https")
        && matches!(host, "localhost" | "127.0.0.1" | "[::1]")
}

/// The one plugin of the shell. It has no command and is granted no permission: it only answers
/// the shell's question whether the window may go to an address, and writes what it denied to
/// the log.
fn navigation_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("slx-navigation")
        .on_navigation(|webview: &tauri::Webview<tauri::Wry>, url: &tauri::Url| {
            if navigation_allowed(url) {
                true
            } else {
                log_text(webview.app_handle(), &format!("navigation denied: {url}"));
                false
            }
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(navigation_plugin())
        .setup(|app| {
            log_text(app.handle(), "shell started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![ping])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
