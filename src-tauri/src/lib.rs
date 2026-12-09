//! The native shell of the app (development plan §3.7).
//!
//! The web content gets as little native capability as possible. The scaffold has one
//! command, `ping`, for the proof that a call works through the isolation pattern (spike S2).

use std::io::Write;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::Manager;

/// Where the shell keeps what it is handed, one entry per line: in its cache folder, which is
/// `Library/Caches` of the app on iOS. `ios-sim.sh --report` prints the latest entries.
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
/// The checks of spike S2 have no other way out of a simulator: they hand their report to
/// this command.
///
/// The argument is not called `payload`: with the isolation pattern, the frame that forwards
/// a call drops any call whose only argument is, because it takes that for an answer
/// (src/platform/tauri.ts names the rule).
#[tauri::command]
fn ping(app: tauri::AppHandle, text: String) -> String {
    log_text(&app, &text);
    text
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            log_text(app.handle(), "shell started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![ping])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
