package importer_test

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"

	_ "github.com/ncruces/go-sqlite3/driver"

	"github.com/junkerderprovinz/arrowloop/internal/importer"
)

// The tables hold the columns FolderSync's ORMLite classes declare, as far as
// the import reads them, plus one it does not, so a column added in a later
// version cannot trip the reader.
var folderSyncSchema = []string{
	`CREATE TABLE accounts (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, accountType VARCHAR NOT NULL,
		importKey VARCHAR, loginName VARCHAR, password VARCHAR, accessKey VARCHAR, region VARCHAR, serverAddress VARCHAR,
		keyFileUrl VARCHAR, keyFilePassword VARCHAR, protocol VARCHAR, port INTEGER, domain VARCHAR,
		anonymous SMALLINT, sslThumbprint VARCHAR)`,
	`CREATE TABLE account_property (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, key VARCHAR, value VARCHAR)`,
	`CREATE TABLE folderpairs (id INTEGER PRIMARY KEY, account_id INTEGER, name VARCHAR NOT NULL,
		sdFolder VARCHAR NOT NULL, sdFolderReadable VARCHAR, remoteFolder VARCHAR NOT NULL, remoteFolderReadable VARCHAR,
		syncType VARCHAR, syncInterval VARCHAR, syncSubFolders SMALLINT, syncHiddenFiles SMALLINT,
		deleteFilesAfterSync SMALLINT, syncRuleConflict VARCHAR, instantSync SMALLINT, useBackupScheme SMALLINT,
		onlySyncWhileCharging SMALLINT, turnOnWifi SMALLINT, rescanMediaLibrary SMALLINT, notifyOnSync SMALLINT,
		notifyOnError SMALLINT, notifyOnSuccess SMALLINT, notifyOnChanges SMALLINT, notificationEmail VARCHAR,
		allowedNetworks VARCHAR, disallowedNetworks VARCHAR)`,
	`CREATE TABLE syncrules (id INTEGER PRIMARY KEY, folderPair_id INTEGER NOT NULL, syncRule VARCHAR NOT NULL,
		stringValue VARCHAR, longValue BIGINT, includeRule SMALLINT NOT NULL)`,
	`CREATE TABLE webhooks (id INTEGER PRIMARY KEY, folderpair_id INTEGER, name VARCHAR NOT NULL)`,
	`CREATE TABLE v2_folderpairs (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, leftAccountId INTEGER NOT NULL,
		leftFolderId VARCHAR NOT NULL, leftFolderDisplayPath VARCHAR NOT NULL, rightAccountId INTEGER NOT NULL,
		rightFolderId VARCHAR NOT NULL, rightFolderDisplayPath VARCHAR NOT NULL, syncDirection VARCHAR NOT NULL,
		syncDeletionEnabled SMALLINT NOT NULL, syncConflictRule VARCHAR NOT NULL, syncModeMoveFiles SMALLINT,
		syncModeBackup SMALLINT, syncMonitorDeviceFolder SMALLINT, encryptionMode VARCHAR)`,
	`CREATE TABLE v2_folderpair_filters (id INTEGER PRIMARY KEY, folderPairId INTEGER NOT NULL, syncRule VARCHAR NOT NULL,
		stringValue VARCHAR, longValue BIGINT, includeRule SMALLINT NOT NULL)`,
	`CREATE TABLE v2_folderpair_schedules (id INTEGER PRIMARY KEY, folderPairId INTEGER NOT NULL, name VARCHAR NOT NULL,
		cronString VARCHAR NOT NULL, enabled SMALLINT NOT NULL, requireCharging SMALLINT NOT NULL, requireVpn SMALLINT NOT NULL)`,
	`CREATE TABLE v2_webhooks (id INTEGER PRIMARY KEY, folderPairId INTEGER NOT NULL, name VARCHAR NOT NULL)`,
}

var folderSyncRows = []string{
	`INSERT INTO accounts (id, name, accountType, loginName, password, serverAddress, port) VALUES
		(1, 'Home NAS', 'SFTP', 'reeve', 'kept-secret', 'nas.example.lan', 2222),
		(2, 'Device', 'LocalStorage', NULL, NULL, NULL, 0),
		(3, 'Cloud', 'Nextcloud', 'reeve', 'kept-secret', 'https://cloud.example.org/remote.php/dav/files/reeve', 0),
		(4, 'Bucket', 'S3Compatible', 'KEYID', NULL, 'https://s3.example.org', 0)`,
	`INSERT INTO account_property (account_id, key, value) VALUES (4, 'pathStyleAccess', 'true')`,
	`INSERT INTO folderpairs (id, account_id, name, sdFolder, sdFolderReadable, remoteFolder, syncType, syncInterval,
		syncSubFolders, syncHiddenFiles, instantSync, notifyOnError) VALUES
		(1, 1, 'Camera', 'content://com.android.externalstorage.documents/tree/primary%3ADCIM', '/storage/emulated/0/DCIM',
		'/srv/photos', 'ToRemoteFolder', 'Daily', 1, 1, 1, 1)`,
	`INSERT INTO syncrules (folderPair_id, syncRule, stringValue, longValue, includeRule) VALUES
		(1, 'FileType', 'tmp', 0, 0)`,
	`INSERT INTO v2_folderpairs (id, name, leftAccountId, leftFolderId, leftFolderDisplayPath, rightAccountId,
		rightFolderId, rightFolderDisplayPath, syncDirection, syncDeletionEnabled, syncConflictRule,
		syncModeMoveFiles, syncModeBackup, syncMonitorDeviceFolder) VALUES
		(1, 'Notes', 2, '/storage/emulated/0/Notes', '/storage/emulated/0/Notes', 3, '/Notes/', '/Notes/',
		'TwoWay', 1, 'OverwriteOldest', 0, 0, 1),
		(2, 'Scans', 2, '/storage/emulated/0/Scans', '/storage/emulated/0/Scans', 4, '/scans', '/scans',
		'ToRightFolder', 1, 'Rename', 0, 0, 0)`,
	`INSERT INTO v2_folderpair_filters (folderPairId, syncRule, stringValue, longValue, includeRule) VALUES
		(1, 'FolderNameEquals', '.cache', 0, 0)`,
	`INSERT INTO v2_folderpair_schedules (folderPairId, name, cronString, enabled, requireCharging, requireVpn) VALUES
		(1, 'Hourly', '0 * * * *', 1, 0, 0),
		(2, 'Nightly', '0 3 * * *', 1, 1, 0)`,
	`INSERT INTO v2_webhooks (folderPairId, name) VALUES (2, 'Ping')`,
}

// folderSyncDatabase builds a database the way FolderSync's own looks, from
// the given statements.
func folderSyncDatabase(t *testing.T, statements ...string) []byte {
	t.Helper()
	path := filepath.Join(t.TempDir(), "foldersync.db")
	db, err := sql.Open("sqlite3", "file:"+filepath.ToSlash(path))
	if err != nil {
		t.Fatal(err)
	}
	// FolderSync keeps its database in WAL mode, which the file's header
	// records even after the checkpoint its backup runs first.
	for _, s := range append([]string{"PRAGMA journal_mode=WAL"}, statements...) {
		if _, err := db.Exec(s); err != nil {
			t.Fatalf("%s: %v", s, err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

// zipped packs files the way FolderSync's Backup database does.
func zipped(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, data := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func folderSyncBackup(t *testing.T) []byte {
	t.Helper()
	db := folderSyncDatabase(t, append(folderSyncSchema, folderSyncRows...)...)
	return zipped(t, map[string][]byte{"foldersync.db": db})
}

func TestFolderSyncDatabaseBackupBecomesJobsAndTargets(t *testing.T) {
	p, err := importer.Read(folderSyncBackup(t))
	if err != nil {
		t.Fatal(err)
	}
	if p.Source != importer.FolderSync {
		t.Fatalf("read as %q", p.Source)
	}

	nas := target(t, p, "Home-NAS")
	if nas.Type != "sftp" || nas.Settings["host"] != "nas.example.lan" || nas.Settings["port"] != "2222" || nas.Settings["user"] != "reeve" {
		t.Errorf("the SFTP account became %+v", nas)
	}
	bucket := target(t, p, "Bucket")
	if bucket.Type != "s3" || bucket.Settings["endpoint"] != "https://s3.example.org" || bucket.Settings["force_path_style"] != "true" {
		t.Errorf("the S3 account and its property became %+v", bucket)
	}
	for _, tg := range p.Targets {
		for key, value := range tg.Settings {
			if value == "kept-secret" {
				t.Errorf("target %s carries the password in %s", tg.Name, key)
			}
		}
	}
	if !has(p.FillIn, "Home-NAS", importer.Password) || !has(p.FillIn, "Bucket", importer.SecretKey) {
		t.Errorf("the logins to type in again are missing: %+v", p.FillIn)
	}

	camera := job(t, p, "Camera")
	expect(t, camera, "left", "/storage/emulated/0/DCIM")
	expect(t, camera, "right", "Home-NAS:/srv/photos")
	expect(t, camera, "direction", "leftToRight")
	expect(t, camera, "schedule", "@daily")
	expect(t, camera, "watch", true)
	expect(t, camera, "exclude", []string{"*.tmp"})

	notes := job(t, p, "Notes")
	expect(t, notes, "left", "/storage/emulated/0/Notes")
	expect(t, notes, "right", "Cloud:Notes")
	expect(t, notes, "direction", "both")
	expect(t, notes, "schedule", "0 * * * *")
	expect(t, notes, "watch", true)
	expect(t, notes, "newerWins", true)
	expect(t, notes, "exclude", []string{".cache/**"})

	scans := job(t, p, "Scans")
	expect(t, scans, "right", "Bucket:scans")
	expect(t, scans, "mode", "mirror")
	expect(t, scans, "schedule", "0 3 * * *")

	for _, n := range []importer.Note{
		{Subject: "Camera", What: "notifyOnError"},
		{Subject: "Scans", What: "requireCharging"},
		{Subject: "Scans", What: "webhooks"},
	} {
		if !has(p.Skipped, n.Subject, n.What) {
			t.Errorf("%+v is not listed in %+v", n, p.Skipped)
		}
	}
	if len(p.Jobs) != 3 {
		t.Errorf("want three jobs, got %v", names(p))
	}
}

func TestFolderSyncDatabaseIsReadOutsideItsZip(t *testing.T) {
	db := folderSyncDatabase(t, append(folderSyncSchema, folderSyncRows...)...)
	p, err := importer.Read(db)
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Jobs) != 3 {
		t.Errorf("want three jobs, got %v", names(p))
	}
}

// A database from an older FolderSync may lack the newer tables and columns.
func TestFolderSyncDatabaseWithoutNewerTables(t *testing.T) {
	db := folderSyncDatabase(t,
		`CREATE TABLE accounts (id INTEGER PRIMARY KEY, name VARCHAR, accountType VARCHAR, serverAddress VARCHAR)`,
		`CREATE TABLE folderpairs (id INTEGER PRIMARY KEY, account_id INTEGER, name VARCHAR, sdFolder VARCHAR,
			remoteFolder VARCHAR, syncType VARCHAR)`,
		`INSERT INTO accounts VALUES (1, 'Box', 'FTP', 'ftp.example.lan')`,
		`INSERT INTO folderpairs VALUES (1, 1, 'Music', '/storage/emulated/0/Music', '/music', 'ToSdCard')`,
	)
	p, err := importer.Read(zipped(t, map[string][]byte{"foldersync.db": db}))
	if err != nil {
		t.Fatal(err)
	}
	music := job(t, p, "Music")
	expect(t, music, "right", "Box:/music")
	expect(t, music, "direction", "rightToLeft")
}

func TestFolderSyncBackupWithPasswordIsRefused(t *testing.T) {
	data := zipped(t, map[string][]byte{"foldersync.db.enc": []byte("not readable without the password")})
	if _, err := importer.Read(data); !errors.Is(err, importer.ErrEncryptedBackup) {
		t.Errorf("got %v, want ErrEncryptedBackup", err)
	}
}

func TestZipWithoutFolderSyncDatabaseIsUnknown(t *testing.T) {
	data := zipped(t, map[string][]byte{"notes.txt": []byte("hello")})
	if _, err := importer.Read(data); !errors.Is(err, importer.ErrUnknown) {
		t.Errorf("got %v, want ErrUnknown", err)
	}
}

func TestOtherSQLiteDatabaseIsUnknown(t *testing.T) {
	db := folderSyncDatabase(t, `CREATE TABLE photos (id INTEGER PRIMARY KEY, path VARCHAR)`)
	if _, err := importer.Read(db); !errors.Is(err, importer.ErrUnknown) {
		t.Errorf("got %v, want ErrUnknown", err)
	}
}

// A small file can claim far more than any backup holds, and a phone has no
// memory to spare for it.
func TestAFolderSyncBackupFarLargerThanItsFileIsRefused(t *testing.T) {
	account := `INSERT INTO accounts (id, name, accountType) VALUES (1, 'NAS', 'SFTP')`
	padded := append(folderSyncSchema, account, `CREATE TABLE history (data BLOB)`, `INSERT INTO history VALUES (zeroblob(70000000))`)
	many := append(folderSyncSchema, `INSERT INTO accounts (name, accountType)
		SELECT 'a', 'SFTP' FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 300000) SELECT i FROM n)`)
	computed := append(folderSyncSchema, account, `ALTER TABLE accounts ADD COLUMN extra AS (zeroblob(5000000))`)
	for name, data := range map[string][]byte{
		"zeros in place of a database": zipped(t, map[string][]byte{"foldersync.db": make([]byte, 1<<20)}),
		"a padded database":            zipped(t, map[string][]byte{"foldersync.db": folderSyncDatabase(t, padded...)}),
		"rows without end":             folderSyncDatabase(t, many...),
		"a column worked out on read":  folderSyncDatabase(t, computed...),
	} {
		_, err := importer.Read(data)
		if err == nil || name == "zeros in place of a database" && !errors.Is(err, importer.ErrUnknown) {
			t.Errorf("%s was answered with %v", name, err)
		}
	}
}
