
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeReminder {
    pub task_id: String,
    pub title: String,
    pub reminder_at: i64,
    pub scheduled_at: i64,
}

fn app_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;

    fs::create_dir_all(&directory)
        .map_err(|error| error.to_string())?;

    Ok(directory)
}

fn registry_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_directory(app)?.join("native-reminders.json"))
}

fn scheduled_registry_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_directory(app)?.join("scheduled-reminders.json"))
}

fn read_registry(path: &PathBuf) -> Result<Vec<NativeReminder>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }

    let contents = fs::read_to_string(path)
        .map_err(|error| error.to_string())?;

    serde_json::from_str(&contents)
        .map_err(|error| error.to_string())
}

fn write_registry(
    path: &PathBuf,
    reminders: &[NativeReminder],
) -> Result<(), String> {
    let contents = serde_json::to_vec_pretty(reminders)
        .map_err(|error| error.to_string())?;

    fs::write(path, contents)
        .map_err(|error| error.to_string())
}

fn task_name(task_id: &str) -> String {
    let safe_id: String = task_id
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' {
                character
            } else {
                '_'
            }
        })
        .collect();

    format!("CheckSpot-Reminder-{safe_id}")
}

#[cfg(target_os = "windows")]
fn run_task_script(
    app: &AppHandle,
    mode: &str,
    reminder: Option<&NativeReminder>,
    task_id: &str,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let directory = app_directory(app)?;
    let script_path = directory.join("manage-reminder-task.ps1");

    let script = r#"
param(
    [string]$Mode,
    [string]$TaskName,
    [string]$Executable,
    [string]$Argument,
    [long]$Timestamp
)

$ErrorActionPreference = 'Stop'

if ($Mode -eq 'Delete') {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    exit 0
}

$at = [DateTimeOffset]::FromUnixTimeMilliseconds($Timestamp).LocalDateTime

if ($at -le (Get-Date).AddSeconds(5)) {
    exit 0
}

$action = New-ScheduledTaskAction -Execute $Executable -Argument $Argument
$trigger = New-ScheduledTaskTrigger -Once -At $at

$principal = New-ScheduledTaskPrincipal `
    -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
    -LogonType Interactive

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Force | Out-Null
"#;

    if !script_path.exists() {
        fs::write(&script_path, script)
            .map_err(|error| error.to_string())?;
    }

    let executable = std::env::current_exe()
        .map_err(|error| error.to_string())?;

    let mut command = Command::new("powershell.exe");

    command
        .creation_flags(CREATE_NO_WINDOW)
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(&script_path)
        .arg("-Mode")
        .arg(mode)
        .arg("-TaskName")
        .arg(task_name(task_id));

    if let Some(reminder) = reminder {
        command
            .arg("-Executable")
            .arg(executable)
            .arg("-Argument")
            .arg(format!("--check-spot-reminder={}", reminder.task_id))
            .arg("-Timestamp")
            .arg(reminder.scheduled_at.to_string());
    }

    let output = command.output().map_err(|error| error.to_string())?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn synchronize_scheduled_tasks(
    app: &AppHandle,
    reminders: &[NativeReminder],
) -> Result<(), String> {
    let path = scheduled_registry_path(app)?;
    let previous = read_registry(&path)?;

    let old: HashMap<String, NativeReminder> = previous
        .into_iter()
        .map(|reminder| (reminder.task_id.clone(), reminder))
        .collect();

    let new: HashMap<String, NativeReminder> = reminders
        .iter()
        .cloned()
        .map(|reminder| (reminder.task_id.clone(), reminder))
        .collect();

    for (id, previous_reminder) in &old {
        let unchanged = new
            .get(id)
            .map(|current| current.scheduled_at == previous_reminder.scheduled_at)
            .unwrap_or(false);

        if !unchanged {
            run_task_script(app, "Delete", None, id)?;
        }
    }

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis() as i64;

    let mut scheduled = Vec::new();

    for reminder in reminders {
        if reminder.scheduled_at <= now {
            continue;
        }

        run_task_script(
            app,
            "Register",
            Some(reminder),
            &reminder.task_id,
        )?;

        scheduled.push(reminder.clone());
    }

    write_registry(&path, &scheduled)
}

#[tauri::command]
pub fn sync_native_reminders(
    app: AppHandle,
    reminders: Vec<NativeReminder>,
) -> Result<(), String> {
    let path = registry_path(&app)?;

    write_registry(&path, &reminders)?;

    #[cfg(target_os = "windows")]
    synchronize_scheduled_tasks(&app, &reminders)?;

    Ok(())
}

#[tauri::command]
pub fn get_native_reminders(
    app: AppHandle,
) -> Result<Vec<NativeReminder>, String> {
    read_registry(&registry_path(&app)?)
}

pub fn find_due_reminder(
    app: &AppHandle,
    task_id: &str,
) -> Result<Option<NativeReminder>, String> {
    let path = registry_path(app)?;
    let reminders = read_registry(&path)?;

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis() as i64;

    let reminder = reminders
        .iter()
        .find(|reminder| reminder.task_id == task_id && reminder.scheduled_at <= now)
        .cloned();

    Ok(reminder)
}

pub fn remove_reminder(app: &AppHandle, task_id: &str) -> Result<(), String> {
    let path = registry_path(app)?;
    let mut reminders = read_registry(&path)?;
    reminders.retain(|item| item.task_id != task_id);
    write_registry(&path, &reminders)?;

    let scheduled_path = scheduled_registry_path(app)?;
    let mut scheduled = read_registry(&scheduled_path)?;
    scheduled.retain(|item| item.task_id != task_id);
    write_registry(&scheduled_path, &scheduled)?;

    Ok(())
}

#[cfg(target_os = "windows")]
pub fn acquire_instance_lock(app: &AppHandle) -> Result<std::fs::File, String> {
    use std::os::windows::fs::OpenOptionsExt;

    let path = app_directory(app)?.join("instance.lock");

    std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .share_mode(0)
        .open(path)
        .map_err(|error| error.to_string())
}
