//! Project document storage in the app data SQLite database.
//!
//! One row holds the current project snapshot as JSON. Storing it here keeps
//! large projects off the webview's localStorage quota while the artifact
//! cache in `cache.rs` shares the same database file.

use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const LAST_PROJECT_ID: &str = "last";

fn open(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let db = Connection::open(db_path).map_err(|error| error.to_string())?;
    db.pragma_update(None, "journal_mode", "WAL")
        .map_err(|error| error.to_string())?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS projects (
            id       TEXT PRIMARY KEY,
            snapshot TEXT NOT NULL,
            saved_at INTEGER NOT NULL
        );",
    )
    .map_err(|error| error.to_string())?;
    Ok(db)
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

pub fn save(db_path: &Path, snapshot: &str) -> Result<(), String> {
    let db = open(db_path)?;
    db.execute(
        "INSERT OR REPLACE INTO projects (id, snapshot, saved_at) VALUES (?1, ?2, ?3)",
        params![LAST_PROJECT_ID, snapshot, now_seconds()],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn load(db_path: &Path) -> Result<Option<String>, String> {
    let db = open(db_path)?;
    db.query_row(
        "SELECT snapshot FROM projects WHERE id = ?1",
        params![LAST_PROJECT_ID],
        |row| row.get(0),
    )
    .optional()
    .map_err(|error| error.to_string())
}

pub fn clear(db_path: &Path) -> Result<(), String> {
    let db = open(db_path)?;
    db.execute(
        "DELETE FROM projects WHERE id = ?1",
        params![LAST_PROJECT_ID],
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> std::path::PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("cutcube-projects-{stamp}"));
        fs::create_dir_all(&dir).unwrap();
        dir.join("cutcube.db")
    }

    #[test]
    fn saves_loads_and_clears_the_document() {
        let db = temp_db();
        assert_eq!(load(&db).unwrap(), None);

        save(&db, r#"{"version":2}"#).unwrap();
        assert_eq!(load(&db).unwrap(), Some(r#"{"version":2}"#.to_string()));

        save(&db, r#"{"version":2,"scenes":[]}"#).unwrap();
        assert_eq!(
            load(&db).unwrap(),
            Some(r#"{"version":2,"scenes":[]}"#.to_string())
        );

        clear(&db).unwrap();
        assert_eq!(load(&db).unwrap(), None);

        fs::remove_dir_all(db.parent().unwrap()).unwrap();
    }
}
