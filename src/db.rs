use rusqlite::{Connection, OpenFlags};
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

const READ_POOL_SIZE: usize = 4;

pub struct DbPool {
    readers: Vec<Mutex<Connection>>,
    writer: Mutex<Connection>,
    next_reader: AtomicUsize,
    path: String,
}

impl DbPool {
    pub fn open(path: &str) -> Result<Self, String> {
        if path.trim().is_empty() {
            return Err("Database path is empty".to_string());
        }
        let db_path = Path::new(path);
        if let Some(parent) = db_path.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create db directory: {e}"))?;
            }
        }

        let write_flags = OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let writer = Connection::open_with_flags(db_path, write_flags)
            .map_err(|e| format!("Failed to open sqlite write connection: {e}"))?;
        apply_writer_pragmas(&writer)?;

        let read_flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let mut readers = Vec::with_capacity(READ_POOL_SIZE);
        for i in 0..READ_POOL_SIZE {
            let conn = Connection::open_with_flags(db_path, read_flags)
                .map_err(|e| format!("Failed to open sqlite read connection #{i}: {e}"))?;
            apply_reader_pragmas(&conn)?;
            readers.push(Mutex::new(conn));
        }

        let pool = Self {
            readers,
            writer: Mutex::new(writer),
            next_reader: AtomicUsize::new(0),
            path: path.to_string(),
        };

        let _ = pool.ensure_indexes();
        Ok(pool)
    }

    pub fn path(&self) -> &str {
        &self.path
    }

    pub fn with_read<T, F>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Connection) -> rusqlite::Result<T>,
    {
        let len = self.readers.len();
        if len == 0 {
            return Err("Read pool is empty".to_string());
        }
        let start = self.next_reader.fetch_add(1, Ordering::Relaxed) % len;

        // Prefer an uncontended reader slot so slow reads do not block fast ones.
        for offset in 0..len {
            let idx = (start + offset) % len;
            match self.readers[idx].try_lock() {
                Ok(guard) => return f(&guard).map_err(|e| e.to_string()),
                Err(std::sync::TryLockError::Poisoned(poisoned)) => {
                    let guard = poisoned.into_inner();
                    return f(&guard).map_err(|e| e.to_string());
                }
                Err(std::sync::TryLockError::WouldBlock) => continue,
            }
        }

        let guard = self.readers[start]
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        f(&guard).map_err(|e| e.to_string())
    }

    pub fn with_write<T, F>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Connection) -> rusqlite::Result<T>,
    {
        let guard = self.writer.lock().unwrap_or_else(|e| e.into_inner());
        f(&guard).map_err(|e| e.to_string())
    }

    pub fn ensure_indexes(&self) -> Result<(), String> {
        self.with_write(|conn| {
            let mut stmt = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")?;
            let tables: HashSet<String> = stmt
                .query_map([], |row| row.get::<_, String>(0))?
                .filter_map(|r| r.ok())
                .collect();

            let has_col = |table: &str, col: &str| -> bool {
                if !tables.contains(table) {
                    return false;
                }
                let sql = format!("PRAGMA table_info({table})");
                let Ok(mut s) = conn.prepare(&sql) else {
                    return false;
                };
                let Ok(rows) = s.query_map([], |r| r.get::<_, String>(1)) else {
                    return false;
                };
                let found = rows.filter_map(|r| r.ok()).any(|name| name == col);
                found
            };

            let specs: &[(&str, &[&str], &str)] = &[
                (
                    "task_logs",
                    &["task_id", "day"],
                    "CREATE INDEX IF NOT EXISTS idx_task_logs_task ON task_logs(task_id, day)",
                ),
                (
                    "tg_messages",
                    &["processed"],
                    "CREATE INDEX IF NOT EXISTS idx_tg_messages_processed ON tg_messages(processed)",
                ),
                (
                    "tg_messages",
                    &["chat", "date"],
                    "CREATE INDEX IF NOT EXISTS idx_tg_messages_chat_date ON tg_messages(chat, date)",
                ),
                (
                    "opportunities",
                    &["status", "created_at"],
                    "CREATE INDEX IF NOT EXISTS idx_opportunities_status ON opportunities(status, created_at)",
                ),
                (
                    "opportunities",
                    &["created_at", "status"],
                    "CREATE INDEX IF NOT EXISTS idx_opportunities_created_status ON opportunities(created_at, status)",
                ),
                (
                    "opportunities",
                    &["project_id"],
                    "CREATE INDEX IF NOT EXISTS idx_opportunities_project ON opportunities(project_id)",
                ),
                (
                    "projects",
                    &["parent_id"],
                    "CREATE INDEX IF NOT EXISTS idx_projects_parent ON projects(parent_id)",
                ),
                (
                    "projects",
                    &["workspace_id", "status"],
                    "CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id, status)",
                ),
                (
                    "news_items",
                    &["day"],
                    "CREATE INDEX IF NOT EXISTS idx_news_items_day ON news_items(day)",
                ),
                (
                    "news_items",
                    &["project_id"],
                    "CREATE INDEX IF NOT EXISTS idx_news_items_project ON news_items(project_id)",
                ),
                (
                    "tasks",
                    &["project_id"],
                    "CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id)",
                ),
                (
                    "wallets",
                    &["workspace_id"],
                    "CREATE INDEX IF NOT EXISTS idx_wallets_workspace ON wallets(workspace_id)",
                ),
                (
                    "tge_events",
                    &["workspace_id", "status"],
                    "CREATE INDEX IF NOT EXISTS idx_tge_workspace ON tge_events(workspace_id, status)",
                ),
                (
                    "sessions",
                    &["workspace_id"],
                    "CREATE INDEX IF NOT EXISTS idx_sessions_workspace ON sessions(workspace_id)",
                ),
                (
                    "auth_nonces",
                    &["code", "purpose"],
                    "CREATE INDEX IF NOT EXISTS idx_auth_nonces_code ON auth_nonces(code, purpose)",
                ),
                (
                    "workspace_opps",
                    &["workspace_id", "status"],
                    "CREATE INDEX IF NOT EXISTS idx_workspace_opps_ws ON workspace_opps(workspace_id, status)",
                ),
            ];

            for (table, cols, ddl) in specs {
                if cols.iter().all(|c| has_col(table, c)) {
                    conn.execute_batch(ddl)?;
                }
            }
            Ok(())
        })
    }

    pub fn backup_to(&self, dest_path: &str) -> Result<(), String> {
        if dest_path.trim().is_empty() || dest_path.contains('\0') {
            return Err("Invalid backup destination path".to_string());
        }
        let dest = Path::new(dest_path);
        if let Some(parent) = dest.parent() {
            if !parent.as_os_str().is_empty() && !parent.exists() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create backup directory: {e}"))?;
            }
        }

        let tmp_name = format!("{dest_path}.tmp.{}", std::process::id());
        let tmp_path = Path::new(&tmp_name);
        if tmp_path.exists() {
            let _ = std::fs::remove_file(tmp_path);
        }

        let vacuum_res = self.with_write(|conn| {
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);");
            conn.execute("VACUUM INTO ?1", [&tmp_name])
        });

        if let Err(err) = vacuum_res {
            let _ = std::fs::remove_file(tmp_path);
            return Err(format!("Backup VACUUM INTO failed: {err}"));
        }

        if let Err(e) = std::fs::rename(tmp_path, dest) {
            // Windows rename may fail when destination already exists.
            if dest.exists() {
                let _ = std::fs::remove_file(dest);
                if let Err(e2) = std::fs::rename(tmp_path, dest) {
                    let _ = std::fs::remove_file(tmp_path);
                    return Err(format!("Failed to finalize backup file: {e2}"));
                }
            } else {
                let _ = std::fs::remove_file(tmp_path);
                return Err(format!("Failed to finalize backup file: {e}"));
            }
        }
        Ok(())
    }

    pub fn health_check(&self) -> bool {
        self.with_read(|conn| conn.query_row("SELECT 1", [], |r| r.get::<_, i64>(0)))
            .map(|v| v == 1)
            .unwrap_or(false)
    }
}

fn apply_writer_pragmas(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -16000;
         PRAGMA foreign_keys = ON;",
    )
    .map_err(|e| format!("Failed to apply sqlite writer pragmas: {e}"))
}

fn apply_reader_pragmas(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA busy_timeout = 5000;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -16000;
         PRAGMA foreign_keys = ON;
         PRAGMA query_only = ON;",
    )
    .map_err(|e| format!("Failed to apply sqlite reader pragmas: {e}"))
}
