
mod windows_reminders;

use tauri::{Manager, RunEvent};
use std::{thread, time::{SystemTime, UNIX_EPOCH, Duration}};
use tauri_plugin_notification::NotificationExt;
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};

static FRONTEND_DIAG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn append_frontend_diagnostic(path: &std::path::Path, entry: &str) -> Result<(), String> {
    let _guard = FRONTEND_DIAG_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut entries: Vec<Value> = if path.exists() {
        let contents = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
        serde_json::from_str(&contents).map_err(|error| error.to_string())?
    } else {
        Vec::new()
    };
    entries.push(json!({ "ts": timestamp_ms(), "entry": entry }));
    let contents = serde_json::to_vec_pretty(&entries).map_err(|error| error.to_string())?;
    std::fs::write(path, contents).map_err(|error| error.to_string())
}

#[tauri::command]
fn write_reminder_frontend_diag(app: tauri::AppHandle, entry: String) -> Result<(), String> {
    let directory = app.path().app_data_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    append_frontend_diagnostic(&directory.join("reminder-frontend-diag.json"), &entry)
}

fn send_native_notification<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    title: &str,
    body: &str,
) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|error| error.to_string())
}

fn timestamp_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

fn write_background_event(app: &tauri::AppHandle, fields: &[(&str, String)]) {
    let _ = (|| -> Result<(), String> {
        let directory = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        let _ = std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
        let path = directory.join("reminder-background.log");
        let mut line = String::from("[");
        line.push_str(&timestamp_ms().to_string());
        line.push_str("] ");
        for (key, value) in fields {
            line.push_str(key);
            line.push_str("=");
            line.push_str(&value);
            line.push(' ');
        }
        line.push('\n');
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|error| error.to_string())?;
        std::io::Write::write_all(&mut file, line.as_bytes())
            .map_err(|error| error.to_string())?;
        Ok(())
    })();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            windows_reminders::sync_native_reminders,
            windows_reminders::get_native_reminders,
            write_reminder_frontend_diag
        ])
        .setup(|app| {
            #[cfg(target_os = "windows")]
            {
                let background_id = std::env::args().find_map(|argument| {
                    argument
                        .strip_prefix("--check-spot-reminder=")
                        .map(str::to_string)
                });

                if let Some(task_id) = background_id {
                    let executable = std::env::current_exe()
                        .map(|path| path.to_string_lossy().to_string())
                        .unwrap_or_else(|_| String::from("unknown"));
                    let arguments = std::env::args().collect::<Vec<_>>().join(" ");

                    let _ = write_background_event(app.handle(), &[
                        ("ts", timestamp_ms().to_string()),
                        ("event", "background_start".to_string()),
                        ("executable", executable.clone()),
                        ("arguments", arguments.clone()),
                    ]);

                    let lock_result =
                        windows_reminders::acquire_instance_lock(app.handle());
                    let lock_acquired = lock_result.is_ok();
                    if let Ok(lock) = lock_result {
                        app.manage(lock);
                    }

                    let _ = write_background_event(app.handle(), &[
                        ("ts", timestamp_ms().to_string()),
                        ("event", "lock_result".to_string()),
                        ("lock_acquired", lock_acquired.to_string()),
                    ]);

                    if lock_acquired {
                        match windows_reminders::find_due_reminder(
                            app.handle(),
                            &task_id,
                        ) {
                            Ok(Some(reminder)) => {
                                let _ = write_background_event(app.handle(), &[
                                    ("ts", timestamp_ms().to_string()),
                                    ("event", "reminder_found".to_string()),
                                    ("task_id", reminder.task_id.clone()),
                                    ("title", reminder.title.clone()),
                                ]);

                                let notification_result = send_native_notification(
                                    app.handle(),
                                    "Check Spot reminder",
                                    &reminder.title,
                                );

                                let diagnostic_path = app
                                    .path()
                                    .app_data_dir()
                                    .map(|path| path.join("notification-debug.txt"));

                                if let Ok(path) = diagnostic_path {
                                    let result_text = match &notification_result {
                                        Ok(()) => {
                                            "Notification API returned success".to_string()
                                        }
                                        Err(error) => {
                                            format!("Notification API failed: {error}")
                                        }
                                    };
                                    let _ = std::fs::write(path, result_text);
                                }

                                let notification_error = notification_result
                                    .as_ref()
                                    .err()
                                    .map(|error| error.as_str())
                                    .unwrap_or("");

                                let _ = write_background_event(app.handle(), &[
                                    ("ts", timestamp_ms().to_string()),
                                    ("event", "notification_result".to_string()),
                                    ("success", notification_result.is_ok().to_string()),
                                    ("error", notification_error.to_string()),
                                ]);

                                if notification_result.is_ok() {
                                    if let Err(error) =
                                        windows_reminders::remove_reminder(
                                            app.handle(),
                                            &task_id,
                                        )
                                    {
                                        log::error!("Failed to consume reminder: {error}");
                                    } else {
                                        let _ = write_background_event(app.handle(), &[
                                            ("ts", timestamp_ms().to_string()),
                                            ("event", "reminder_consumed".to_string()),
                                            ("task_id", task_id.clone()),
                                        ]);
                                    }
                                } else if let Err(error) = notification_result {
                                    log::error!(
                                        "Reminder notification failed: {error}; reminder preserved."
                                    );
                                }

                                // notify-rust dispatches Windows toasts on a spawned background
                                // task; stay alive briefly so the toast is handed to Windows
                                // before the process exits.
                                thread::sleep(Duration::from_secs(2));
                            }
                            Ok(None) => {
                                let _ = write_background_event(app.handle(), &[
                                    ("ts", timestamp_ms().to_string()),
                                    ("event", "reminder_not_found".to_string()),
                                    ("task_id", task_id.clone()),
                                ]);
                            }
                            Err(error) => {
                                let _ = write_background_event(app.handle(), &[
                                    ("ts", timestamp_ms().to_string()),
                                    ("event", "reminder_validation_failed".to_string()),
                                    ("task_id", task_id.clone()),
                                    ("error", error.clone()),
                                ]);
                                log::error!("Reminder validation failed: {error}");
                            }
                        }
                    }

                    app.handle().exit(0);
                    return Ok(());
                }

                if let Ok(lock) =
                    windows_reminders::acquire_instance_lock(app.handle())
                {
                    app.manage(lock);
                }

                if let Some(window) = app.get_webview_window("main") {
                    window.show()?;
                }
            }

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            Ok(())
        });

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, event| {
        if let RunEvent::Exit = event {
            // The registered Windows tasks remain active after the app exits.
        }
    });
}

#[cfg(test)]
mod frontend_diagnostic_tests {
    use super::append_frontend_diagnostic;
    use serde_json::Value;

    #[test]
    fn appends_timestamped_entries_without_clearing_existing_diagnostics() {
        let path = std::env::temp_dir().join(format!(
            "check-spot-diag-test-{}-{}.json",
            std::process::id(),
            super::timestamp_ms()
        ));
        std::fs::write(&path, r#"[{"ts":1,"entry":"previous"}]"#).unwrap();

        append_frontend_diagnostic(&path, "current").unwrap();
        let entries: Vec<Value> = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0]["entry"], "previous");
        assert_eq!(entries[1]["entry"], "current");
        assert!(entries[1]["ts"].as_u64().is_some());
        std::fs::remove_file(path).unwrap();
    }
}
