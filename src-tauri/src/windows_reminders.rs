
use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use std::{collections::HashMap, process::Command};
use std::{
    fs,
    path::PathBuf,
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

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, contents)
        .map_err(|error| error.to_string())?;

    fs::rename(&tmp_path, path)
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
const MANAGE_SCRIPT: &str = r#"param(
    [string]$Mode,
    [string]$TaskName,
    [string]$ToastScript,
    [string]$DataFile,
    [string]$TaskId,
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

$actionArgs = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ToastScript`" -DataFile `"$DataFile`" -TaskId `"$TaskId`" -TaskName `"$TaskName`""
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs
$trigger = New-ScheduledTaskTrigger -Once -At $at

$principal = New-ScheduledTaskPrincipal `
    -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
    -LogonType Interactive

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -WakeToRun `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Force | Out-Null
"#;

#[cfg(target_os = "windows")]
const TOAST_SCRIPT: &str = r#"param(
    [string]$DataFile,
    [string]$TaskId,
    [string]$TaskName
)

$ErrorActionPreference = 'Stop'
$logPath = Join-Path (Split-Path -Parent $DataFile) 'reminder-toast.log'

function Write-Log([string]$Message) {
    try {
        $ts = (Get-Date).ToString('o')
        Add-Content -LiteralPath $logPath -Value "$ts [$TaskId] $Message" -Encoding UTF8
    } catch {
    }
}

try {
    if (-not (Test-Path -LiteralPath $DataFile)) {
        Write-Log "DataFile not found: $DataFile"
        exit 0
    }

    $raw = Get-Content -LiteralPath $DataFile -Raw -Encoding UTF8
    if ([string]::IsNullOrWhiteSpace($raw)) {
        Write-Log 'DataFile is empty'
        exit 0
    }

    $parsed = $raw | ConvertFrom-Json
    $match = $null
    foreach ($item in $parsed) {
        if ($null -ne $item -and $item.taskId -eq $TaskId) {
            $match = $item
            break
        }
    }

    if ($null -eq $match) {
        Write-Log 'TaskId missing from DataFile'
        if (-not [string]::IsNullOrWhiteSpace($TaskName)) {
            Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
        }
        exit 0
    }

    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ([long]$match.scheduledAt -gt ($nowMs + 120000)) {
        Write-Log "Skipping early trigger (scheduledAt=$($match.scheduledAt), nowMs=$nowMs)"
        exit 0
    }

    $titleText = [string]$match.title
    if ([string]::IsNullOrWhiteSpace($titleText)) {
        $titleText = 'Reminder'
    }
    $escapedTitle = [System.Security.SecurityElement]::Escape($titleText)

    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null

    $appId = 'com.bobo.checkspot'
    $reg = "HKCU:\Software\Classes\AppUserModelId\$appId"
    if (-not (Test-Path $reg)) { New-Item -Path $reg -Force | Out-Null }
    New-ItemProperty -Path $reg -Name 'DisplayName' -Value 'Check Spot' -PropertyType String -Force | Out-Null
    New-ItemProperty -Path $reg -Name 'ShowInSettings' -Value 1 -PropertyType DWord -Force | Out-Null
    $icon = Join-Path (Split-Path -Parent $DataFile) 'check-spot-icon.png'
    if (Test-Path -LiteralPath $icon) {
        New-ItemProperty -Path $reg -Name 'IconUri' -Value $icon -PropertyType String -Force | Out-Null
    }

    $toastXmlString = '<toast scenario="alarm" duration="long">' +
        '<visual><binding template="ToastGeneric">' +
        "<text>$escapedTitle</text>" +
        '<text>Reminder due</text>' +
        '</binding></visual>' +
        '<audio src="ms-winsoundevent:Notification.Looping.Alarm" loop="true" />' +
        '<actions>' +
        '<action activationType="system" arguments="snooze" content="" />' +
        '<action activationType="system" arguments="dismiss" content="" />' +
        '</actions></toast>'

    $xmlDoc = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xmlDoc.LoadXml($toastXmlString)
    $toast = [Windows.UI.Notifications.ToastNotification]::new($xmlDoc)
    $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId)
    $notifier.Show($toast)

    Write-Log "Toast shown for title=$titleText"

    if (-not [string]::IsNullOrWhiteSpace($TaskName)) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
        Write-Log "Unregistered task $TaskName"
    }
} catch {
    Write-Log "Toast error: $($_.Exception.Message)"
    if (-not [string]::IsNullOrWhiteSpace($TaskName)) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    }
    exit 1
}
"#;

#[cfg(target_os = "windows")]
const ICON_BYTES: &[u8] = include_bytes!("../icons/128x128.png");

#[cfg(target_os = "windows")]
fn write_if_changed(path: &PathBuf, contents: &str) -> Result<(), String> {
    if let Ok(existing) = fs::read_to_string(path) {
        if existing == contents {
            return Ok(());
        }
    }

    fs::write(path, contents).map_err(|error| error.to_string())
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
    let manage_script_path = directory.join("manage-reminder-task.ps1");
    let toast_script_path = directory.join("show-reminder-toast.ps1");
    let icon_path = directory.join("check-spot-icon.png");

    write_if_changed(&manage_script_path, MANAGE_SCRIPT)?;
    write_if_changed(&toast_script_path, TOAST_SCRIPT)?;
    if !icon_path.exists() {
        let _ = fs::write(&icon_path, ICON_BYTES);
    }

    let data_file = registry_path(app)?;

    let mut command = Command::new("powershell.exe");

    command
        .creation_flags(CREATE_NO_WINDOW)
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(&manage_script_path)
        .arg("-Mode")
        .arg(mode)
        .arg("-TaskName")
        .arg(task_name(task_id))
        .arg("-ToastScript")
        .arg(&toast_script_path)
        .arg("-DataFile")
        .arg(&data_file)
        .arg("-TaskId")
        .arg(task_id);

    if let Some(reminder) = reminder {
        command
            .arg("-Timestamp")
            .arg(reminder.scheduled_at.to_string());
    }

    let output = command.output().map_err(|error| error.to_string())?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(if stderr.is_empty() { stdout } else { stderr });
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn synchronize_scheduled_tasks(
    app: &AppHandle,
    reminders: &[NativeReminder],
) -> Result<(), String> {
    let path = scheduled_registry_path(app)?;
    let previous = read_registry(&path).unwrap_or_default();

    let old: HashMap<String, NativeReminder> = previous
        .into_iter()
        .map(|reminder| (reminder.task_id.clone(), reminder))
        .collect();

    let new: HashMap<String, NativeReminder> = reminders
        .iter()
        .cloned()
        .map(|reminder| (reminder.task_id.clone(), reminder))
        .collect();

    let mut first_error: Option<String> = None;

    for (id, previous_reminder) in &old {
        let unchanged = new
            .get(id)
            .map(|current| current.scheduled_at == previous_reminder.scheduled_at)
            .unwrap_or(false);

        if !unchanged {
            if let Err(error) = run_task_script(app, "Delete", None, id) {
                if first_error.is_none() {
                    first_error = Some(error);
                }
            }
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

        let unchanged = old
            .get(&reminder.task_id)
            .map(|previous_reminder| previous_reminder.scheduled_at == reminder.scheduled_at)
            .unwrap_or(false);

        if unchanged {
            scheduled.push(reminder.clone());
            continue;
        }

        match run_task_script(
            app,
            "Register",
            Some(reminder),
            &reminder.task_id,
        ) {
            Ok(()) => scheduled.push(reminder.clone()),
            Err(error) => {
                if first_error.is_none() {
                    first_error = Some(error);
                }
            }
        }
    }

    write_registry(&path, &scheduled)?;

    if let Some(error) = first_error {
        return Err(error);
    }

    Ok(())
}

#[tauri::command(async)]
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
