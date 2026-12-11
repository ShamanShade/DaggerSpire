//! The local campaign store: one SQLite database in the app's data folder, plus uploaded files on disk and
//! automatic snapshots in `backups/`. Everything the app does offline goes through here, and online
//! campaigns are cached here so they can still be read without a connection.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;
const AUTO_SNAPSHOTS_KEPT: usize = 20;

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

const MIGRATIONS: &[(i64, &str)] = &[(
    1,
    r#"
    CREATE TABLE campaigns (
      id TEXT PRIMARY KEY, origin TEXT NOT NULL DEFAULT 'local', name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      setting TEXT NOT NULL DEFAULT '', cover_file TEXT, house_rules TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL DEFAULT '{}',
      state TEXT NOT NULL DEFAULT '{}', gm_state TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE records (
      id TEXT PRIMARY KEY, origin TEXT NOT NULL DEFAULT 'local', campaign_id TEXT, kind TEXT NOT NULL, owner_id TEXT NOT NULL,
      visibility TEXT NOT NULL, shared_with TEXT NOT NULL DEFAULT '[]', data TEXT NOT NULL, gm TEXT,
      rev INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER
    );
    CREATE INDEX records_campaign ON records (origin, campaign_id, kind);
    CREATE TABLE record_versions (
      id INTEGER PRIMARY KEY, record_id TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL, gm TEXT,
      visibility TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX record_versions_record ON record_versions (record_id, rev);
    CREATE TABLE rolls (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, user_id TEXT NOT NULL, who TEXT NOT NULL, label TEXT NOT NULL,
      visibility TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX rolls_campaign ON rolls (campaign_id, created);
    CREATE TABLE files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE cache (origin TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (origin, key));
    CREATE TABLE outbox (id INTEGER PRIMARY KEY, origin TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
    "#,
)];

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: String,
    pub campaign_id: Option<String>,
    pub kind: String,
    pub owner_id: String,
    pub visibility: String,
    #[serde(default)]
    pub shared_with: Vec<String>,
    pub data: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gm: Option<Value>,
    #[serde(default)]
    pub rev: i64,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted_at: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Campaign {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub setting: String,
    #[serde(default)]
    pub cover_file_id: Option<String>,
    #[serde(default)]
    pub house_rules: String,
    #[serde(default = "empty_obj")]
    pub settings: Value,
    #[serde(default = "empty_obj")]
    pub state: Value,
    #[serde(default = "empty_obj")]
    pub gm_state: Value,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub updated: i64,
}
fn empty_obj() -> Value {
    json!({})
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: i64,
    pub created: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupMeta {
    pub name: String,
    pub kind: String,
    pub reason: String,
    pub size: u64,
    pub created: i64,
}

pub struct Store {
    conn: Mutex<Connection>,
    pub dir: PathBuf,
    dirty: AtomicBool,
}

type R<T> = Result<T, String>;
fn e<E: std::fmt::Display>(err: E) -> String {
    err.to_string()
}

fn row_record(r: &rusqlite::Row) -> rusqlite::Result<Record> {
    let data: String = r.get("data")?;
    let gm: Option<String> = r.get("gm")?;
    let shared: String = r.get("shared_with")?;
    Ok(Record {
        id: r.get("id")?,
        campaign_id: r.get("campaign_id")?,
        kind: r.get("kind")?,
        owner_id: r.get("owner_id")?,
        visibility: r.get("visibility")?,
        shared_with: serde_json::from_str(&shared).unwrap_or_default(),
        data: serde_json::from_str(&data).unwrap_or(Value::Null),
        gm: gm.and_then(|g| serde_json::from_str(&g).ok()),
        rev: r.get("rev")?,
        created_at: r.get("created")?,
        updated_at: r.get("updated")?,
        deleted_at: r.get("deleted")?,
    })
}

fn row_campaign(r: &rusqlite::Row) -> rusqlite::Result<Campaign> {
    let p = |s: String| serde_json::from_str(&s).unwrap_or_else(|_| json!({}));
    Ok(Campaign {
        id: r.get("id")?,
        name: r.get("name")?,
        description: r.get("description")?,
        setting: r.get("setting")?,
        cover_file_id: r.get("cover_file")?,
        house_rules: r.get("house_rules")?,
        settings: p(r.get("settings")?),
        state: p(r.get("state")?),
        gm_state: p(r.get("gm_state")?),
        archived: r.get::<_, i64>("archived")? != 0,
        created: r.get("created")?,
        updated: r.get("updated")?,
    })
}

fn safe_name(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.').collect()
}

impl Store {
    pub fn open(dir: &Path) -> R<Store> {
        fs::create_dir_all(dir.join("files")).map_err(e)?;
        fs::create_dir_all(dir.join("backups")).map_err(e)?;
        let conn = Connection::open(dir.join("daggerspire.sqlite")).map_err(e)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;").map_err(e)?;
        Self::migrate(&conn)?;
        Ok(Store { conn: Mutex::new(conn), dir: dir.to_path_buf(), dirty: AtomicBool::new(false) })
    }

    fn migrate(conn: &Connection) -> R<()> {
        conn.execute_batch("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, applied INTEGER NOT NULL)").map_err(e)?;
        for (id, sql) in MIGRATIONS {
            let done: Option<i64> = conn.query_row("SELECT id FROM schema_migrations WHERE id = ?", [id], |r| r.get(0)).optional().map_err(e)?;
            if done.is_some() {
                continue;
            }
            conn.execute_batch(&format!("BEGIN; {sql}; INSERT INTO schema_migrations VALUES ({id}, {}); COMMIT;", now_ms())).map_err(e)?;
        }
        Ok(())
    }

    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }
    fn touch(&self) {
        self.dirty.store(true, Ordering::Relaxed);
    }

    // ------------------------------------------------------------ campaigns
    pub fn campaigns(&self) -> R<Vec<Campaign>> {
        let c = self.c();
        let mut st = c.prepare("SELECT * FROM campaigns WHERE origin = 'local' ORDER BY archived, updated DESC").map_err(e)?;
        let rows = st.query_map([], row_campaign).map_err(e)?.collect::<Result<Vec<_>, _>>().map_err(e)?;
        Ok(rows)
    }
    pub fn campaign(&self, id: &str) -> R<Option<Campaign>> {
        self.c().query_row("SELECT * FROM campaigns WHERE id = ?", [id], row_campaign).optional().map_err(e)
    }
    pub fn put_campaign(&self, mut c: Campaign) -> R<Campaign> {
        let now = now_ms();
        if c.created == 0 {
            c.created = now;
        }
        c.updated = now;
        self.c()
            .execute(
                "INSERT INTO campaigns (id, name, description, setting, cover_file, house_rules, settings, state, gm_state, archived, created, updated)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                 ON CONFLICT (id) DO UPDATE SET name = ?2, description = ?3, setting = ?4, cover_file = ?5, house_rules = ?6, settings = ?7,
                   state = ?8, gm_state = ?9, archived = ?10, updated = ?12",
                params![c.id, c.name, c.description, c.setting, c.cover_file_id, c.house_rules, c.settings.to_string(), c.state.to_string(), c.gm_state.to_string(), c.archived as i64, c.created, c.updated],
            )
            .map_err(e)?;
        self.touch();
        Ok(c)
    }
    /// Deletes a campaign and its records and rolls. The caller snapshots first; the UI asks for the name.
    pub fn delete_campaign(&self, id: &str) -> R<()> {
        let mut c = self.c();
        let tx = c.transaction().map_err(e)?;
        tx.execute("DELETE FROM record_versions WHERE record_id IN (SELECT id FROM records WHERE campaign_id = ?)", [id]).map_err(e)?;
        tx.execute("DELETE FROM records WHERE campaign_id = ?", [id]).map_err(e)?;
        tx.execute("DELETE FROM rolls WHERE campaign_id = ?", [id]).map_err(e)?;
        tx.execute("DELETE FROM campaigns WHERE id = ?", [id]).map_err(e)?;
        tx.commit().map_err(e)?;
        self.touch();
        Ok(())
    }

    // ------------------------------------------------------------ records
    /// campaign_id None → library records (characters, homebrew, notes kept outside campaigns).
    pub fn records(&self, campaign_id: Option<&str>, kind: Option<&str>) -> R<Vec<Record>> {
        let c = self.c();
        let sql = format!(
            "SELECT * FROM records WHERE origin = 'local' AND deleted IS NULL AND {} {} ORDER BY updated DESC",
            if campaign_id.is_some() { "campaign_id = ?1" } else { "campaign_id IS NULL AND ?1 IS NULL" },
            if kind.is_some() { "AND kind = ?2" } else { "AND ?2 IS NULL" }
        );
        let mut st = c.prepare(&sql).map_err(e)?;
        let rows = st.query_map(params![campaign_id, kind], row_record).map_err(e)?.collect::<Result<Vec<_>, _>>().map_err(e)?;
        Ok(rows)
    }
    pub fn record(&self, id: &str) -> R<Option<Record>> {
        self.c().query_row("SELECT * FROM records WHERE id = ?", [id], row_record).optional().map_err(e)
    }
    /// Inserts or updates a record. Updates keep the previous content in record_versions (last 100).
    pub fn put_record(&self, mut r: Record) -> R<Record> {
        if r.id.is_empty() {
            r.id = uuid::Uuid::new_v4().to_string();
        }
        let now = now_ms();
        let mut c = self.c();
        let tx = c.transaction().map_err(e)?;
        let prev: Option<Record> = tx.query_row("SELECT * FROM records WHERE id = ?", [&r.id], row_record).optional().map_err(e)?;
        let gm = r.gm.as_ref().map(|g| g.to_string());
        match prev {
            Some(p) => {
                tx.execute(
                    "INSERT INTO record_versions (record_id, rev, data, gm, visibility, created) VALUES (?, ?, ?, ?, ?, ?)",
                    params![p.id, p.rev, p.data.to_string(), p.gm.as_ref().map(|g| g.to_string()), p.visibility, now],
                )
                .map_err(e)?;
                tx.execute(
                    "DELETE FROM record_versions WHERE record_id = ?1 AND id NOT IN (SELECT id FROM record_versions WHERE record_id = ?1 ORDER BY id DESC LIMIT 100)",
                    [&r.id],
                )
                .map_err(e)?;
                tx.execute(
                    "UPDATE records SET campaign_id = ?, visibility = ?, shared_with = ?, data = ?, gm = ?, rev = ?, updated = ?, deleted = ? WHERE id = ?",
                    params![r.campaign_id, r.visibility, serde_json::to_string(&r.shared_with).map_err(e)?, r.data.to_string(), gm, p.rev + 1, now, r.deleted_at, r.id],
                )
                .map_err(e)?;
            }
            None => {
                tx.execute(
                    "INSERT INTO records (id, campaign_id, kind, owner_id, visibility, shared_with, data, gm, rev, created, updated, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
                    params![r.id, r.campaign_id, r.kind, r.owner_id, r.visibility, serde_json::to_string(&r.shared_with).map_err(e)?, r.data.to_string(), gm, if r.created_at > 0 { r.created_at } else { now }, now, r.deleted_at],
                )
                .map_err(e)?;
            }
        }
        if let Some(cid) = &r.campaign_id {
            tx.execute("UPDATE campaigns SET updated = ? WHERE id = ?", params![now, cid]).map_err(e)?;
        }
        let saved = tx.query_row("SELECT * FROM records WHERE id = ?", [&r.id], row_record).map_err(e)?;
        tx.commit().map_err(e)?;
        drop(c);
        self.touch();
        Ok(saved)
    }
    /// Moves a record to the trash (restorable). Permanent removal is `purge_record`.
    pub fn delete_record(&self, id: &str) -> R<()> {
        let mut r = self.record(id)?.ok_or("Not found.")?;
        r.deleted_at = Some(now_ms());
        self.put_record(r).map(|_| ())
    }
    pub fn undelete_record(&self, id: &str) -> R<Record> {
        let mut r = self.record(id)?.ok_or("Not found.")?;
        r.deleted_at = None;
        self.put_record(r)
    }
    pub fn purge_record(&self, id: &str) -> R<()> {
        let c = self.c();
        c.execute("DELETE FROM record_versions WHERE record_id = ?", [id]).map_err(e)?;
        c.execute("DELETE FROM records WHERE id = ? AND deleted IS NOT NULL", [id]).map_err(e)?;
        drop(c);
        self.touch();
        Ok(())
    }
    pub fn trash(&self, campaign_id: Option<&str>) -> R<Vec<Record>> {
        let c = self.c();
        let mut st = c
            .prepare("SELECT * FROM records WHERE origin = 'local' AND deleted IS NOT NULL AND (campaign_id = ?1 OR (?1 IS NULL AND campaign_id IS NULL)) ORDER BY deleted DESC LIMIT 500")
            .map_err(e)?;
        let rows = st.query_map([campaign_id], row_record).map_err(e)?.collect::<Result<Vec<_>, _>>().map_err(e)?;
        Ok(rows)
    }
    pub fn versions(&self, id: &str) -> R<Vec<Value>> {
        let c = self.c();
        let mut st = c.prepare("SELECT rev, data, gm, visibility, created FROM record_versions WHERE record_id = ? ORDER BY rev DESC").map_err(e)?;
        let rows = st
            .query_map([id], |r| {
                let data: String = r.get(1)?;
                let gm: Option<String> = r.get(2)?;
                Ok(json!({
                    "rev": r.get::<_, i64>(0)?,
                    "data": serde_json::from_str::<Value>(&data).unwrap_or(Value::Null),
                    "gm": gm.and_then(|g| serde_json::from_str::<Value>(&g).ok()),
                    "visibility": r.get::<_, String>(3)?,
                    "created": r.get::<_, i64>(4)?,
                }))
            })
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        Ok(rows)
    }
    pub fn restore_version(&self, id: &str, rev: i64) -> R<Record> {
        let v = self.versions(id)?.into_iter().find(|v| v["rev"] == rev).ok_or("That version is gone.")?;
        let mut r = self.record(id)?.ok_or("Not found.")?;
        r.data = v["data"].clone();
        r.gm = if v["gm"].is_null() { None } else { Some(v["gm"].clone()) };
        self.put_record(r)
    }

    // ------------------------------------------------------------ rolls
    pub fn rolls(&self, campaign_id: &str) -> R<Vec<Value>> {
        let c = self.c();
        let mut st = c.prepare("SELECT * FROM rolls WHERE campaign_id = ? ORDER BY created DESC LIMIT 300").map_err(e)?;
        let rows = st
            .query_map([campaign_id], |r| {
                let data: String = r.get("data")?;
                Ok(json!({
                    "id": r.get::<_, String>("id")?, "campaignId": r.get::<_, String>("campaign_id")?, "userId": r.get::<_, String>("user_id")?,
                    "who": r.get::<_, String>("who")?, "label": r.get::<_, String>("label")?, "visibility": r.get::<_, String>("visibility")?,
                    "roll": serde_json::from_str::<Value>(&data).unwrap_or(Value::Null), "created": r.get::<_, i64>("created")?,
                }))
            })
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        Ok(rows)
    }
    pub fn add_roll(&self, roll: &Value) -> R<()> {
        let s = |k: &str| roll[k].as_str().unwrap_or("").to_string();
        self.c()
            .execute(
                "INSERT INTO rolls (id, campaign_id, user_id, who, label, visibility, data, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                params![s("id"), s("campaignId"), s("userId"), s("who"), s("label"), s("visibility"), roll["roll"].to_string(), roll["created"].as_i64().unwrap_or_else(now_ms)],
            )
            .map_err(e)?;
        self.touch();
        Ok(())
    }
    pub fn clear_rolls(&self, campaign_id: &str) -> R<()> {
        self.c().execute("DELETE FROM rolls WHERE campaign_id = ?", [campaign_id]).map_err(e)?;
        Ok(())
    }

    // ------------------------------------------------------------ files
    pub fn put_file(&self, name: &str, mime: &str, b64: &str, id: Option<String>) -> R<FileMeta> {
        let bytes = B64.decode(b64).map_err(e)?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err("Files can be up to 50 MB.".into());
        }
        let id = id.map(|s| safe_name(&s)).filter(|s| !s.is_empty()).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        fs::write(self.dir.join("files").join(&id), &bytes).map_err(e)?;
        let meta = FileMeta { id: id.clone(), name: name.chars().take(200).collect(), mime: mime.into(), size: bytes.len() as i64, created: now_ms() };
        self.c()
            .execute("INSERT OR REPLACE INTO files (id, name, mime, size, created) VALUES (?, ?, ?, ?, ?)", params![meta.id, meta.name, meta.mime, meta.size, meta.created])
            .map_err(e)?;
        self.touch();
        Ok(meta)
    }
    pub fn file_meta(&self, id: &str) -> R<Option<FileMeta>> {
        self.c()
            .query_row("SELECT * FROM files WHERE id = ?", [id], |r| {
                Ok(FileMeta { id: r.get("id")?, name: r.get("name")?, mime: r.get("mime")?, size: r.get("size")?, created: r.get("created")? })
            })
            .optional()
            .map_err(e)
    }
    pub fn get_file(&self, id: &str) -> R<String> {
        let bytes = fs::read(self.dir.join("files").join(safe_name(id))).map_err(|_| "File not found.".to_string())?;
        Ok(B64.encode(bytes))
    }
    pub fn files(&self) -> R<Vec<FileMeta>> {
        let c = self.c();
        let mut st = c.prepare("SELECT * FROM files ORDER BY created DESC").map_err(e)?;
        let rows = st
            .query_map([], |r| Ok(FileMeta { id: r.get("id")?, name: r.get("name")?, mime: r.get("mime")?, size: r.get("size")?, created: r.get("created")? }))
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        Ok(rows)
    }
    pub fn delete_file(&self, id: &str) -> R<()> {
        let _ = fs::remove_file(self.dir.join("files").join(safe_name(id)));
        self.c().execute("DELETE FROM files WHERE id = ?", [id]).map_err(e)?;
        Ok(())
    }

    // ------------------------------------------------------------ cache & outbox (online campaigns)
    pub fn cache_put(&self, origin: &str, key: &str, value: &Value) -> R<()> {
        self.c()
            .execute("INSERT OR REPLACE INTO cache (origin, key, value, updated) VALUES (?, ?, ?, ?)", params![origin, key, value.to_string(), now_ms()])
            .map_err(e)?;
        Ok(())
    }
    pub fn cache_get(&self, origin: &str, key: &str) -> R<Option<Value>> {
        let s: Option<String> = self.c().query_row("SELECT value FROM cache WHERE origin = ? AND key = ?", [origin, key], |r| r.get(0)).optional().map_err(e)?;
        Ok(s.and_then(|s| serde_json::from_str(&s).ok()))
    }
    pub fn outbox_add(&self, origin: &str, method: &str, path: &str, body: &Value) -> R<i64> {
        let c = self.c();
        c.execute("INSERT INTO outbox (origin, method, path, body, created) VALUES (?, ?, ?, ?, ?)", params![origin, method, path, body.to_string(), now_ms()]).map_err(e)?;
        Ok(c.last_insert_rowid())
    }
    pub fn outbox(&self, origin: &str) -> R<Vec<Value>> {
        let c = self.c();
        let mut st = c.prepare("SELECT id, method, path, body, created FROM outbox WHERE origin = ? ORDER BY id").map_err(e)?;
        let rows = st
            .query_map([origin], |r| {
                let body: String = r.get(3)?;
                Ok(json!({ "id": r.get::<_, i64>(0)?, "method": r.get::<_, String>(1)?, "path": r.get::<_, String>(2)?, "body": serde_json::from_str::<Value>(&body).unwrap_or(Value::Null), "created": r.get::<_, i64>(4)? }))
            })
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        Ok(rows)
    }
    pub fn outbox_remove(&self, id: i64) -> R<()> {
        self.c().execute("DELETE FROM outbox WHERE id = ?", [id]).map_err(e)?;
        Ok(())
    }

    // ------------------------------------------------------------ backups
    fn backups_dir(&self) -> PathBuf {
        self.dir.join("backups")
    }
    /// A consistent copy of the whole database (VACUUM INTO), e.g. "db-1733900000000-automatic.sqlite".
    pub fn snapshot(&self, reason: &str) -> R<BackupMeta> {
        let name = format!("db-{}-{}.sqlite", now_ms(), safe_name(reason));
        let path = self.backups_dir().join(&name);
        self.c().execute("VACUUM INTO ?", [path.to_string_lossy().to_string()]).map_err(e)?;
        self.dirty.store(false, Ordering::Relaxed);
        if reason == "automatic" {
            self.prune_auto()?;
        }
        self.backup_meta(&name)
    }
    /// Snapshot only if something changed since the last one (used by the background timer).
    pub fn snapshot_if_dirty(&self) -> R<Option<BackupMeta>> {
        if self.dirty.load(Ordering::Relaxed) {
            return self.snapshot("automatic").map(Some);
        }
        Ok(None)
    }
    fn prune_auto(&self) -> R<()> {
        let mut autos: Vec<BackupMeta> = self.backups()?.into_iter().filter(|b| b.reason == "automatic" && b.kind == "database").collect();
        autos.sort_by_key(|b| std::cmp::Reverse(b.created));
        for b in autos.into_iter().skip(AUTO_SNAPSHOTS_KEPT) {
            let _ = fs::remove_file(self.backups_dir().join(&b.name));
        }
        Ok(())
    }
    fn backup_meta(&self, name: &str) -> R<BackupMeta> {
        let md = fs::metadata(self.backups_dir().join(name)).map_err(e)?;
        let parts: Vec<&str> = name.splitn(3, '-').collect();
        let created = parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0);
        let reason = parts.get(2).map(|s| s.trim_end_matches(".sqlite").trim_end_matches(".dspire").to_string()).unwrap_or_default();
        let kind = if name.ends_with(".sqlite") { "database" } else { "campaign" };
        Ok(BackupMeta { name: name.into(), kind: kind.into(), reason, size: md.len(), created })
    }
    pub fn backups(&self) -> R<Vec<BackupMeta>> {
        let mut out = vec![];
        for entry in fs::read_dir(self.backups_dir()).map_err(e)? {
            let name = entry.map_err(e)?.file_name().to_string_lossy().to_string();
            if (name.starts_with("db-") && name.ends_with(".sqlite")) || (name.starts_with("campaign-") && name.ends_with(".dspire")) {
                out.push(self.backup_meta(&name)?);
            }
        }
        out.sort_by_key(|b| std::cmp::Reverse(b.created));
        Ok(out)
    }
    /// Saves a campaign export bundle (built by the app) as "campaign-<time>-<reason>.dspire".
    pub fn write_bundle_backup(&self, reason: &str, contents: &str) -> R<BackupMeta> {
        let name = format!("campaign-{}-{}.dspire", now_ms(), safe_name(reason));
        fs::write(self.backups_dir().join(&name), contents).map_err(e)?;
        self.backup_meta(&name)
    }
    pub fn read_backup(&self, name: &str) -> R<String> {
        let name = safe_name(name);
        if !name.ends_with(".dspire") {
            return Err("Only campaign backups can be read this way.".into());
        }
        fs::read_to_string(self.backups_dir().join(name)).map_err(e)
    }
    pub fn delete_backup(&self, name: &str) -> R<()> {
        fs::remove_file(self.backups_dir().join(safe_name(name))).map_err(e)
    }
    /// Replaces the whole local database with a snapshot. Takes a safety snapshot first.
    pub fn restore_snapshot(&self, name: &str) -> R<BackupMeta> {
        let name = safe_name(name);
        let src = self.backups_dir().join(&name);
        if !name.ends_with(".sqlite") || !src.exists() {
            return Err("Backup not found.".into());
        }
        // Check the snapshot opens and has our tables before touching anything.
        {
            let test = Connection::open(&src).map_err(e)?;
            test.query_row("SELECT COUNT(*) FROM records", [], |r| r.get::<_, i64>(0)).map_err(|_| "That backup is damaged.".to_string())?;
        }
        let safety = self.snapshot("before-restore")?;
        let c = self.c();
        c.execute("ATTACH DATABASE ? AS snap", [src.to_string_lossy().to_string()]).map_err(e)?;
        let res = c.execute_batch(
            "BEGIN;
             DELETE FROM main.campaigns; INSERT INTO main.campaigns SELECT * FROM snap.campaigns;
             DELETE FROM main.records; INSERT INTO main.records SELECT * FROM snap.records;
             DELETE FROM main.record_versions; INSERT INTO main.record_versions SELECT * FROM snap.record_versions;
             DELETE FROM main.rolls; INSERT INTO main.rolls SELECT * FROM snap.rolls;
             DELETE FROM main.files; INSERT INTO main.files SELECT * FROM snap.files;
             COMMIT;",
        );
        if res.is_err() {
            let _ = c.execute_batch("ROLLBACK;");
        }
        c.execute("DETACH DATABASE snap", []).map_err(e)?;
        res.map_err(e)?;
        Ok(safety)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(id: &str, campaign: Option<&str>, kind: &str) -> Record {
        Record {
            id: id.into(),
            campaign_id: campaign.map(String::from),
            kind: kind.into(),
            owner_id: "me".into(),
            visibility: "gm".into(),
            shared_with: vec![],
            data: json!({ "name": id }),
            gm: Some(json!({ "secret": "s" })),
            rev: 0,
            created_at: 0,
            updated_at: 0,
            deleted_at: None,
        }
    }

    #[test]
    fn records_version_trash_and_restore() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path()).unwrap();
        s.put_campaign(Campaign { id: "c".into(), name: "C".into(), description: "".into(), setting: "".into(), cover_file_id: None, house_rules: "".into(), settings: json!({}), state: json!({ "fear": 2 }), gm_state: json!({}), archived: false, created: 0, updated: 0 }).unwrap();
        let a = s.put_record(rec("a", Some("c"), "npc")).unwrap();
        assert_eq!(a.rev, 1);
        let mut b = a.clone();
        b.data = json!({ "name": "changed" });
        let b = s.put_record(b).unwrap();
        assert_eq!(b.rev, 2);
        assert_eq!(s.versions("a").unwrap().len(), 1);
        let r = s.restore_version("a", 1).unwrap();
        assert_eq!(r.data["name"], "a");
        assert_eq!(r.rev, 3);
        s.put_record(rec("lib", None, "character")).unwrap();
        assert_eq!(s.records(Some("c"), None).unwrap().len(), 1);
        assert_eq!(s.records(None, Some("character")).unwrap().len(), 1);
        s.delete_record("a").unwrap();
        assert_eq!(s.records(Some("c"), None).unwrap().len(), 0);
        assert_eq!(s.trash(Some("c")).unwrap().len(), 1);
        s.undelete_record("a").unwrap();
        assert_eq!(s.records(Some("c"), None).unwrap().len(), 1);
    }

    #[test]
    fn snapshots_restore_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path()).unwrap();
        s.put_record(rec("keep", Some("c"), "npc")).unwrap();
        let snap = s.snapshot("manual").unwrap();
        assert_eq!(snap.kind, "database");
        s.put_record(rec("later", Some("c"), "npc")).unwrap();
        assert_eq!(s.records(Some("c"), None).unwrap().len(), 2);
        let safety = s.restore_snapshot(&snap.name).unwrap();
        assert_eq!(safety.reason, "before-restore");
        let names: Vec<String> = s.records(Some("c"), None).unwrap().into_iter().map(|r| r.id).collect();
        assert_eq!(names, vec!["keep"]);
        assert!(s.backups().unwrap().len() >= 2);
        assert!(s.restore_snapshot("../../etc/passwd").is_err());
    }

    #[test]
    fn files_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path()).unwrap();
        let m = s.put_file("map.png", "image/png", &B64.encode(b"hello"), None).unwrap();
        assert_eq!(s.get_file(&m.id).unwrap(), B64.encode(b"hello"));
        assert_eq!(s.files().unwrap().len(), 1);
        s.delete_file(&m.id).unwrap();
        assert!(s.get_file(&m.id).is_err());
    }

    #[test]
    fn bundle_backups_and_outbox() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path()).unwrap();
        let b = s.write_bundle_backup("manual", "{\"format\":\"daggerspire-export\"}").unwrap();
        assert_eq!(b.kind, "campaign");
        assert!(s.read_backup(&b.name).unwrap().contains("daggerspire-export"));
        let id = s.outbox_add("https://x", "PUT", "/api/records/1", &json!({ "a": 1 })).unwrap();
        assert_eq!(s.outbox("https://x").unwrap().len(), 1);
        s.outbox_remove(id).unwrap();
        assert!(s.outbox("https://x").unwrap().is_empty());
        s.cache_put("https://x", "k", &json!([1, 2])).unwrap();
        assert_eq!(s.cache_get("https://x", "k").unwrap().unwrap(), json!([1, 2]));
    }
}
