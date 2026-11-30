// End-to-end checks of the command bodies against a real on-disk database: the
// scanner and query pieces are tested on their own, these prove the commands wire
// them together (transaction, stats, guards) the way the app relies on.

use std::path::{Path, PathBuf};

use super::catalog::remove_entries;
use super::scan::{create_catalog, update_catalog};
use crate::db::{self, Database};

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("kathaloq-cmd-{tag}-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        TempDir { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

fn write(root: &Path, rel: &str, content: &[u8]) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}

/// A drive folder plus an app database in a separate folder, like the real app.
fn setup(tag: &str) -> (TempDir, TempDir, Database) {
    let drive = TempDir::new(&format!("{tag}-drive"));
    let app = TempDir::new(&format!("{tag}-app"));
    let database = Database::new(app.path.clone()).unwrap();
    (drive, app, database)
}

fn catalogs(database: &Database) -> Vec<crate::models::Catalog> {
    database.with_read_conn(db::list_catalogs).unwrap()
}

fn entry_names(database: &Database, catalog_id: i64) -> Vec<String> {
    let mut names: Vec<String> = database
        .with_read_conn(|c| db::get_all_entries(c, catalog_id))
        .unwrap()
        .into_iter()
        .map(|e| e.path)
        .collect();
    names.sort();
    names
}

#[test]
fn a_new_catalog_holds_the_drive_tree_and_its_totals() {
    let (drive, _app, database) = setup("create");
    write(&drive.path, "Music/a.mp3", b"aaaa");
    write(&drive.path, "notes.txt", b"nn");

    let id = create_catalog(&database, &drive.path, "Drive", 1_767_225_600)
        .unwrap()
        .catalog_id;

    let all = catalogs(&database);
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].name, "Drive");
    assert_eq!(all[0].total_files, 2);
    assert_eq!(all[0].total_size, 6);
    assert_eq!(
        entry_names(&database, id),
        ["Music", "Music/a.mp3", "notes.txt"]
    );
    let root = database
        .with_read_conn(|c| db::get_children(c, id, None))
        .unwrap();
    let music = root.iter().find(|e| e.name == "Music").unwrap();
    assert_eq!(music.size, 4, "folder size is filled in by the first scan");
}

#[test]
fn a_scan_that_fails_midway_leaves_no_half_written_catalog() {
    let (drive, _app, database) = setup("rollback");
    write(&drive.path, "a.txt", b"a");
    write(&drive.path, "boom.txt", b"b");
    database
        .with_conn(|c| {
            c.execute_batch(
                "CREATE TRIGGER fail_scan BEFORE INSERT ON file_entries
                 WHEN NEW.name = 'boom.txt' BEGIN SELECT RAISE(ABORT, 'disk hiccup'); END;",
            )
        })
        .unwrap();

    let err = create_catalog(&database, &drive.path, "Drive", 1_767_225_600).unwrap_err();

    assert!(err.contains("disk hiccup"), "got: {err}");
    assert!(
        catalogs(&database).is_empty(),
        "a failed scan must not leave a catalog behind"
    );
    let rows: i64 = database
        .with_read_conn(|c| c.query_row("SELECT COUNT(*) FROM file_entries", [], |r| r.get(0)))
        .unwrap();
    assert_eq!(rows, 0, "nor any of its entries");
}

#[test]
fn removing_a_folder_drops_its_contents_and_updates_the_totals() {
    let (drive, _app, database) = setup("remove");
    write(&drive.path, "Old/one.mp3", b"1111");
    write(&drive.path, "Old/Deep/two.mp3", b"22");
    write(&drive.path, "keep.txt", b"k");
    let id = create_catalog(&database, &drive.path, "Drive", 1_767_225_600)
        .unwrap()
        .catalog_id;
    let old = database
        .with_read_conn(|c| db::get_all_entries(c, id))
        .unwrap()
        .into_iter()
        .find(|e| e.path == "Old")
        .unwrap();

    remove_entries(&database, id, &[old.id]).unwrap();

    assert_eq!(entry_names(&database, id), ["keep.txt"]);
    let catalog = &catalogs(&database)[0];
    assert_eq!(catalog.total_files, 1, "totals must follow the removal");
    assert_eq!(catalog.total_size, 1);
}

#[test]
fn updating_with_the_drive_unplugged_refuses_and_keeps_the_catalog() {
    let (drive, _app, database) = setup("unplugged");
    write(&drive.path, "Music/a.mp3", b"aaaa");
    let id = create_catalog(&database, &drive.path, "Drive", 1_767_225_600)
        .unwrap()
        .catalog_id;
    let before = entry_names(&database, id);

    std::fs::remove_dir_all(&drive.path).unwrap();
    let err = update_catalog(&database, id).unwrap_err();

    assert!(err.contains("Path not available"), "got: {err}");
    assert_eq!(entry_names(&database, id), before);
    assert_eq!(catalogs(&database)[0].total_files, 1);
}

#[test]
fn updating_picks_up_changes_on_the_drive() {
    let (drive, _app, database) = setup("update");
    write(&drive.path, "a.txt", b"a");
    let id = create_catalog(&database, &drive.path, "Drive", 1_767_225_600)
        .unwrap()
        .catalog_id;

    write(&drive.path, "b.txt", b"bbb");
    let result = update_catalog(&database, id).unwrap();

    assert_eq!(result.added, 1);
    assert_eq!(entry_names(&database, id), ["a.txt", "b.txt"]);
    let catalog = &catalogs(&database)[0];
    assert_eq!(catalog.total_files, 2);
    assert_eq!(catalog.total_size, 4);
    assert_ne!(catalog.scanned_at, 1_767_225_600, "scan date moves");
}
