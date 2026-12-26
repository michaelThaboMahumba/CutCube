//! SQLite index plus an on-disk object store for regenerable media artifacts.
//!
//! The index answers "do I already have this for this file at this mtime?" and
//! points at an immutable object. Deleting the whole cache is always safe:
//! everything in it can be regenerated from the source media.

use rusqlite::{params, Connection, OptionalExtension};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct ArtifactCache {
    db: Connection,
    objects_dir: PathBuf,
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

fn object_hash(source: &str, mtime: u64, variant: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    source.hash(&mut hasher);
    mtime.hash(&mut hasher);
    variant.hash(&mut hasher);
    hasher.finish()
}

impl ArtifactCache {
    pub fn open(db_path: &Path, objects_dir: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        fs::create_dir_all(objects_dir).map_err(|error| error.to_string())?;

        let db = Connection::open(db_path).map_err(|error| error.to_string())?;
        db.pragma_update(None, "journal_mode", "WAL")
            .map_err(|error| error.to_string())?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS artifacts (
                kind       TEXT NOT NULL,
                source     TEXT NOT NULL,
                mtime      INTEGER NOT NULL,
                variant    TEXT NOT NULL,
                object_key TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                PRIMARY KEY (kind, source, mtime, variant)
            );",
        )
        .map_err(|error| error.to_string())?;

        Ok(Self {
            db,
            objects_dir: objects_dir.to_path_buf(),
        })
    }

    /// Returns the cached object for this source revision, if it still exists.
    pub fn get(
        &self,
        kind: &str,
        source: &str,
        mtime: u64,
        variant: &str,
    ) -> Result<Option<PathBuf>, String> {
        let key: Option<String> = self
            .db
            .query_row(
                "SELECT object_key FROM artifacts
                 WHERE kind = ?1 AND source = ?2 AND mtime = ?3 AND variant = ?4",
                params![kind, source, mtime as i64, variant],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;

        Ok(key
            .map(|key| self.objects_dir.join(key))
            .filter(|path| path.is_file()))
    }

    /// Stores bytes as an immutable object and points the index at them.
    pub fn put(
        &self,
        kind: &str,
        source: &str,
        mtime: u64,
        variant: &str,
        extension: &str,
        bytes: &[u8],
    ) -> Result<PathBuf, String> {
        let object_key = format!(
            "{kind}/{:016x}.{extension}",
            object_hash(source, mtime, variant)
        );
        let path = self.objects_dir.join(&object_key);

        if !path.is_file() {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let temp = path.with_extension("tmp");
            fs::write(&temp, bytes).map_err(|error| error.to_string())?;
            fs::rename(&temp, &path).map_err(|error| error.to_string())?;
        }

        self.db
            .execute(
                "INSERT OR REPLACE INTO artifacts
                 (kind, source, mtime, variant, object_key, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    kind,
                    source,
                    mtime as i64,
                    variant,
                    object_key,
                    now_seconds()
                ],
            )
            .map_err(|error| error.to_string())?;

        Ok(path)
    }

    /// Deletes unreferenced or expired objects and their index rows.
    pub fn sweep(&self, max_age: Duration) -> Result<usize, String> {
        let mut removed = 0;

        if let Ok(kind_dirs) = fs::read_dir(&self.objects_dir) {
            for kind_entry in kind_dirs.flatten() {
                let kind_dir = kind_entry.path();
                if !kind_dir.is_dir() {
                    continue;
                }
                if let Ok(entries) = fs::read_dir(&kind_dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        let expired = entry
                            .metadata()
                            .ok()
                            .and_then(|metadata| metadata.modified().ok())
                            .and_then(|modified| SystemTime::now().duration_since(modified).ok())
                            .map(|age| age > max_age)
                            .unwrap_or(false);
                        if expired && fs::remove_file(&path).is_ok() {
                            removed += 1;
                        }
                    }
                }
            }
        }

        // Drop index rows whose object no longer exists.
        let mut statement = self
            .db
            .prepare("SELECT kind, source, mtime, variant, object_key FROM artifacts")
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        drop(statement);

        for (kind, source, mtime, variant, object_key) in rows {
            if self.objects_dir.join(&object_key).is_file() {
                continue;
            }
            self.db
                .execute(
                    "DELETE FROM artifacts
                     WHERE kind = ?1 AND source = ?2 AND mtime = ?3 AND variant = ?4",
                    params![kind, source, mtime as i64, variant],
                )
                .map_err(|error| error.to_string())?;
            removed += 1;
        }

        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("cutcube-cache-{label}-{stamp}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn open_cache(dir: &Path) -> ArtifactCache {
        ArtifactCache::open(&dir.join("cutcube.db"), &dir.join("objects")).unwrap()
    }

    #[test]
    fn stores_and_finds_an_artifact() {
        let dir = temp_dir("roundtrip");
        let cache = open_cache(&dir);

        assert_eq!(cache.get("thumbnails", "/m/a.mp4", 10, "s1").unwrap(), None);
        let path = cache
            .put("thumbnails", "/m/a.mp4", 10, "s1", "jpg", b"jpeg-bytes")
            .unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"jpeg-bytes");
        assert_eq!(
            cache.get("thumbnails", "/m/a.mp4", 10, "s1").unwrap(),
            Some(path)
        );

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_new_source_revision_misses_the_cache() {
        let dir = temp_dir("mtime");
        let cache = open_cache(&dir);
        cache
            .put("thumbnails", "/m/a.mp4", 10, "s1", "jpg", b"one")
            .unwrap();

        assert_eq!(cache.get("thumbnails", "/m/a.mp4", 11, "s1").unwrap(), None);
        assert_eq!(cache.get("thumbnails", "/m/b.mp4", 10, "s1").unwrap(), None);

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sweep_drops_objects_that_disappeared() {
        let dir = temp_dir("sweep");
        let cache = open_cache(&dir);
        let gone = cache
            .put("thumbnails", "/m/a.mp4", 10, "s1", "jpg", b"one")
            .unwrap();
        let kept = cache
            .put("thumbnails", "/m/a.mp4", 10, "s2", "jpg", b"two")
            .unwrap();
        fs::remove_file(&gone).unwrap();

        assert_eq!(cache.sweep(Duration::from_secs(3600)).unwrap(), 1);
        assert_eq!(cache.get("thumbnails", "/m/a.mp4", 10, "s1").unwrap(), None);
        assert_eq!(
            cache.get("thumbnails", "/m/a.mp4", 10, "s2").unwrap(),
            Some(kept)
        );

        fs::remove_dir_all(&dir).unwrap();
    }
}
