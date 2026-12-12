//! DaggerSpire desktop: Tauri commands over the local store, file dialogs, deep links and automatic backups.

mod store;

use serde_json::Value;
use std::sync::Arc;
use std::time::Duration;
use store::{BackupMeta, Campaign, FileMeta, Record, Store};
use tauri::{Emitter, Manager, State};

type S<'a> = State<'a, Arc<Store>>;
type R<T> = Result<T, String>;

#[tauri::command]
fn store_info(s: S) -> Value {
    serde_json::json!({
        "dataDir": s.dir.to_string_lossy(),
        "backupsDir": s.dir.join("backups").to_string_lossy(),
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
    })
}

#[tauri::command]
fn campaigns_list(s: S) -> R<Vec<Campaign>> {
    s.campaigns()
}
#[tauri::command]
fn campaign_get(s: S, id: String) -> R<Option<Campaign>> {
    s.campaign(&id)
}
#[tauri::command]
fn campaign_put(s: S, campaign: Campaign) -> R<Campaign> {
    s.put_campaign(campaign)
}
/// Deletes a local campaign after checking the typed name, with a database snapshot first.
#[tauri::command]
fn campaign_delete(s: S, id: String, confirm_name: String) -> R<BackupMeta> {
    let c = s.campaign(&id)?.ok_or("Campaign not found.")?;
    if c.name != confirm_name {
        return Err("Type the campaign name exactly to confirm.".into());
    }
    let snap = s.snapshot("before-delete")?;
    s.delete_campaign(&id)?;
    Ok(snap)
}

#[tauri::command]
fn records_list(s: S, campaign_id: Option<String>, kind: Option<String>) -> R<Vec<Record>> {
    s.records(campaign_id.as_deref(), kind.as_deref())
}
#[tauri::command]
fn record_get(s: S, id: String) -> R<Option<Record>> {
    s.record(&id)
}
#[tauri::command]
fn record_put(s: S, record: Record) -> R<Record> {
    s.put_record(record)
}
#[tauri::command]
fn record_delete(s: S, id: String) -> R<()> {
    s.delete_record(&id)
}
#[tauri::command]
fn record_undelete(s: S, id: String) -> R<Record> {
    s.undelete_record(&id)
}
#[tauri::command]
fn record_purge(s: S, id: String) -> R<()> {
    s.purge_record(&id)
}
#[tauri::command]
fn record_versions(s: S, id: String) -> R<Vec<Value>> {
    s.versions(&id)
}
#[tauri::command]
fn record_restore(s: S, id: String, rev: i64) -> R<Record> {
    s.restore_version(&id, rev)
}
#[tauri::command]
fn trash_list(s: S, campaign_id: Option<String>) -> R<Vec<Record>> {
    s.trash(campaign_id.as_deref())
}

#[tauri::command]
fn rolls_list(s: S, campaign_id: String) -> R<Vec<Value>> {
    s.rolls(&campaign_id)
}
#[tauri::command]
fn roll_add(s: S, roll: Value) -> R<()> {
    s.add_roll(&roll)
}
#[tauri::command]
fn rolls_clear(s: S, campaign_id: String) -> R<()> {
    s.clear_rolls(&campaign_id)
}

#[tauri::command]
fn file_put(s: S, name: String, mime: String, data: String, id: Option<String>) -> R<FileMeta> {
    s.put_file(&name, &mime, &data, id)
}
#[tauri::command]
fn file_get(s: S, id: String) -> R<String> {
    s.get_file(&id)
}
#[tauri::command]
fn file_meta(s: S, id: String) -> R<Option<FileMeta>> {
    s.file_meta(&id)
}
#[tauri::command]
fn files_list(s: S) -> R<Vec<FileMeta>> {
    s.files()
}
#[tauri::command]
fn file_delete(s: S, id: String) -> R<()> {
    s.delete_file(&id)
}

#[tauri::command]
fn cache_put(s: S, origin: String, key: String, value: Value) -> R<()> {
    s.cache_put(&origin, &key, &value)
}
#[tauri::command]
fn cache_get(s: S, origin: String, key: String) -> R<Option<Value>> {
    s.cache_get(&origin, &key)
}
#[tauri::command]
fn outbox_add(s: S, origin: String, method: String, path: String, body: Value) -> R<i64> {
    s.outbox_add(&origin, &method, &path, &body)
}
#[tauri::command]
fn outbox_list(s: S, origin: String) -> R<Vec<Value>> {
    s.outbox(&origin)
}
#[tauri::command]
fn outbox_remove(s: S, id: i64) -> R<()> {
    s.outbox_remove(id)
}

#[tauri::command]
fn backup_snapshot(s: S, reason: String) -> R<BackupMeta> {
    s.snapshot(&reason)
}
#[tauri::command]
fn backups_list(s: S) -> R<Vec<BackupMeta>> {
    s.backups()
}
#[tauri::command]
fn backup_write_bundle(s: S, reason: String, contents: String) -> R<BackupMeta> {
    s.write_bundle_backup(&reason, &contents)
}
#[tauri::command]
fn backup_read(s: S, name: String) -> R<String> {
    s.read_backup(&name)
}
#[tauri::command]
fn backup_delete(s: S, name: String) -> R<()> {
    s.delete_backup(&name)
}
#[tauri::command]
fn backup_restore_snapshot(s: S, name: String) -> R<BackupMeta> {
    s.restore_snapshot(&name)
}

/// Writes a file the user picked in a save dialog (exports).
#[tauri::command]
fn write_text_file(path: String, contents: String) -> R<()> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}
/// Reads a file the user picked in an open dialog (imports). Capped at 200 MB.
#[tauri::command]
fn read_text_file(path: String) -> R<String> {
    let md = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if md.len() > 200 * 1024 * 1024 {
        return Err("That file is too large to import (max 200 MB).".into());
    }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}
#[tauri::command]
fn read_binary_file(path: String) -> R<String> {
    use base64::Engine;
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > store::MAX_FILE_BYTES {
        return Err("Files can be up to 50 MB.".into());
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}
#[tauri::command]
fn write_binary_file(path: String, data: String) -> R<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // A second launch (e.g. clicking a daggerspire://join/CODE link) focuses the running window and hands it the link.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_focus();
        }
        if let Some(link) = argv.iter().find(|a| a.starts_with("daggerspire://")) {
            let _ = app.emit("deep-link", link.clone());
        }
    }));
    // Desktop auto-update from GitHub Releases (phones update through their app store / a new APK).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build()).plugin(tauri_plugin_process::init());
    builder
        .plugin(tauri_plugin_deep_link::init())
        // Phones hand back content:// (Android) or sandboxed URLs (iOS) from file pickers; plugin-fs reads/writes those.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir().expect("no app data folder");
            let store = Arc::new(Store::open(&dir).map_err(|e| format!("Could not open the local database in {}: {e}", dir.display()))?);
            // Startup snapshot, then every 15 minutes if anything changed.
            let _ = store.snapshot("automatic");
            let bg = store.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(15 * 60));
                if let Err(e) = bg.snapshot_if_dirty() {
                    eprintln!("automatic backup failed: {e}");
                }
            });
            app.manage(store);
            #[cfg(any(windows, target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store_info, campaigns_list, campaign_get, campaign_put, campaign_delete,
            records_list, record_get, record_put, record_delete, record_undelete, record_purge, record_versions, record_restore, trash_list,
            rolls_list, roll_add, rolls_clear,
            file_put, file_get, file_meta, files_list, file_delete,
            cache_put, cache_get, outbox_add, outbox_list, outbox_remove,
            backup_snapshot, backups_list, backup_write_bundle, backup_read, backup_delete, backup_restore_snapshot,
            write_text_file, read_text_file, read_binary_file, write_binary_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running DaggerSpire");
}
