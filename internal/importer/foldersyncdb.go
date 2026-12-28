package importer

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"reflect"
	"strconv"
	"strings"

	"github.com/ncruces/go-sqlite3"
	"github.com/ncruces/go-sqlite3/driver"
	"github.com/ncruces/go-sqlite3/ext/serdes"
)

var (
	zipMagic    = []byte("PK\x03\x04")
	sqliteMagic = []byte("SQLite format 3\x00")
)

// FolderSync's Backup database zips its database as foldersync.db, or as
// foldersync.db.enc when the backup has a password.
const (
	fsDatabase  = "foldersync.db"
	fsEncrypted = "foldersync.db.enc"
)

// A zipped database may unpack to maxDatabase, since the history of every
// synced file lives in it too. Past plainDatabase it may only be maxPacked
// times its file's size, which no real history comes near.
const (
	maxDatabase   = 512 << 20
	plainDatabase = 64 << 20
	maxPacked     = 50
)

// maxValue bounds one value of the database and maxRows the rows of all the
// tables read, both in bytes. The rows hold accounts and folder pairs, not the
// history.
const (
	maxValue = 1 << 20
	maxRows  = 16 << 20
)

// ErrLarge is a backup that would unpack to more than a real one can hold.
var ErrLarge = errors.New("this FolderSync backup unpacks to far more than its size allows, so it was not read")

// readFolderSyncDatabase reads the backup FolderSync's Settings, Backup
// database writes, zipped or as the bare database, into the shape of its
// configuration export. Every edition can write this backup, while the
// export is the Business edition's alone.
func readFolderSyncDatabase(data []byte) (fsFile, error) {
	if bytes.HasPrefix(data, zipMagic) {
		var err error
		if data, err = unzipDatabase(data); err != nil {
			return fsFile{}, err
		}
	} else {
		data = bytes.Clone(data)
	}
	db, err := driver.Open(":memory:")
	if err != nil {
		return fsFile{}, err
	}
	defer db.Close()
	ctx := context.Background()
	// An in-memory database belongs to one connection, so everything below
	// runs on the one the backup was loaded into.
	conn, err := db.Conn(ctx)
	if err != nil {
		return fsFile{}, err
	}
	defer conn.Close()

	// The header bytes for the write and read versions say 2 in WAL mode,
	// which a database held in memory cannot open. 1 is the rollback journal.
	if len(data) > 19 && data[18] == 2 && data[19] == 2 {
		data[18], data[19] = 1, 1
	}
	err = conn.Raw(func(driverConn any) error {
		c := driverConn.(driver.Conn).Raw()
		// A column can be worked out while it is read, so the file's size
		// alone bounds nothing.
		c.Limit(sqlite3.LIMIT_LENGTH, maxValue)
		return serdes.Deserialize(c, "main", data)
	})
	if err != nil {
		return fsFile{}, fmt.Errorf("read the FolderSync database: %w", err)
	}

	r := fsReader{ctx: ctx, conn: conn, room: maxRows}
	accounts := r.table("accounts")
	if r.err == nil && accounts == nil {
		return fsFile{}, ErrUnknown
	}
	props := r.table("account_property")
	pairs := r.table("folderpairs")
	rules := r.table("syncrules")
	hooks := r.table("webhooks")
	pairsV2 := r.table("v2_folderpairs")
	filters := r.table("v2_folderpair_filters")
	schedules := r.table("v2_folderpair_schedules")
	hooksV2 := r.table("v2_webhooks")
	if r.err != nil {
		return fsFile{}, fmt.Errorf("read the FolderSync database: %w", r.err)
	}

	var f fsFile
	index := map[string]int{}
	for _, row := range accounts {
		var a fsAccount
		fill(&a, row)
		// The export points at an account by its import key, the database
		// by its id, which every account has.
		id := text(row["id"])
		a.ImportKey = id
		for _, prop := range props {
			if text(prop["account_id"]) == id {
				if a.Properties == nil {
					a.Properties = map[string]string{}
				}
				a.Properties[text(prop["key"])] = text(prop["value"])
			}
		}
		index[id] = len(f.Accounts)
		f.Accounts = append(f.Accounts, a)
	}

	for _, row := range pairs {
		i, ok := index[text(row["account_id"])]
		if !ok {
			continue
		}
		var pair fsPair
		fill(&pair, row)
		id := text(row["id"])
		for _, rule := range rules {
			if text(rule["folderPair_id"]) == id {
				var r fsRule
				fill(&r, rule)
				pair.SyncRules = append(pair.SyncRules, r)
			}
		}
		pair.Webhooks = hooksOf(hooks, "folderpair_id", id)
		f.Accounts[i].FolderPairs = append(f.Accounts[i].FolderPairs, pair)
	}

	for _, row := range pairsV2 {
		var pair fsPairV2
		fill(&pair, row)
		pair.AccountLeftKey = text(row["leftAccountId"])
		pair.AccountRightKey = text(row["rightAccountId"])
		id := text(row["id"])
		for _, filter := range filters {
			if text(filter["folderPairId"]) == id {
				var r fsRule
				fill(&r, filter)
				pair.Filters = append(pair.Filters, r)
			}
		}
		for _, schedule := range schedules {
			if text(schedule["folderPairId"]) == id {
				var s fsSchedule
				fill(&s, schedule)
				pair.Schedules = append(pair.Schedules, s)
			}
		}
		pair.Webhooks = hooksOf(hooksV2, "folderPairId", id)
		f.FolderPairsV2 = append(f.FolderPairsV2, pair)
	}
	return f, nil
}

func unzipDatabase(data []byte) ([]byte, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, ErrUnknown
	}
	for _, file := range z.File {
		switch file.Name {
		case fsEncrypted:
			return nil, ErrEncryptedBackup
		case fsDatabase:
			rc, err := file.Open()
			if err != nil {
				return nil, fmt.Errorf("unzip the FolderSync backup: %w", err)
			}
			defer rc.Close()
			start := make([]byte, len(sqliteMagic))
			if _, err := io.ReadFull(rc, start); err != nil || !bytes.Equal(start, sqliteMagic) {
				return nil, ErrUnknown
			}
			limit := min(maxDatabase, max(plainDatabase, maxPacked*len(data)))
			db, err := io.ReadAll(io.LimitReader(io.MultiReader(bytes.NewReader(start), rc), int64(limit)+1))
			if err != nil {
				return nil, fmt.Errorf("unzip the FolderSync backup: %w", err)
			}
			if len(db) > limit {
				return nil, ErrLarge
			}
			return db, nil
		}
	}
	return nil, ErrUnknown
}

// fsReader reads whole tables and keeps the first error, so the reads can
// follow one another without a check after each.
type fsReader struct {
	ctx  context.Context
	conn *sql.Conn
	// room is how many bytes of rows may still be read.
	room int
	err  error
}

// table returns every row of a table as column name to value, or nil when the
// table does not exist, as the newer ones do not in an older FolderSync's
// database.
func (r *fsReader) table(name string) []map[string]any {
	if r.err != nil {
		return nil
	}
	var found string
	err := r.conn.QueryRowContext(r.ctx, `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, name).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		r.err = err
		return nil
	}
	rows, err := r.conn.QueryContext(r.ctx, `SELECT * FROM "`+name+`"`)
	if err != nil {
		r.err = err
		return nil
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		r.err = err
		return nil
	}
	out := []map[string]any{}
	for rows.Next() {
		values := make([]any, len(columns))
		ptrs := make([]any, len(columns))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			r.err = err
			return nil
		}
		row := make(map[string]any, len(columns))
		for i, c := range columns {
			row[c] = values[i]
			// Every value takes its place in the map, an empty one too.
			r.room -= 64
			switch v := values[i].(type) {
			case string:
				r.room -= len(v)
			case []byte:
				r.room -= len(v)
			}
		}
		if r.room < 0 {
			r.err = ErrLarge
			return nil
		}
		out = append(out, row)
	}
	if err := rows.Err(); err != nil {
		r.err = err
	}
	return out
}

// fill sets the fields of the struct dst points at from the columns that
// carry their JSON names. FolderSync's database and its export share the
// names, the export having been written from the same classes.
func fill(dst any, row map[string]any) {
	v := reflect.ValueOf(dst).Elem()
	t := v.Type()
	for i := range t.NumField() {
		name, _, _ := strings.Cut(t.Field(i).Tag.Get("json"), ",")
		value, ok := row[name]
		if !ok || value == nil {
			continue
		}
		field := v.Field(i)
		switch field.Kind() {
		case reflect.String:
			field.SetString(text(value))
		case reflect.Int, reflect.Int64:
			n, _ := strconv.ParseInt(text(value), 10, 64)
			field.SetInt(n)
		case reflect.Bool:
			field.SetBool(truth(value))
		case reflect.Pointer:
			if field.Type().Elem().Kind() == reflect.Bool {
				b := truth(value)
				field.Set(reflect.ValueOf(&b))
			}
		}
	}
}

func text(v any) string {
	switch v := v.(type) {
	case nil:
		return ""
	case []byte:
		return string(v)
	case string:
		return v
	default:
		return fmt.Sprint(v)
	}
}

// truth reads a flag as ORMLite stores it on Android, as 0 or 1.
func truth(v any) bool {
	s := text(v)
	return s != "" && s != "0" && !strings.EqualFold(s, "false")
}

// hooksOf returns one entry per webhook of a pair. Only their number matters:
// any webhook is listed as left behind.
func hooksOf(rows []map[string]any, column, pair string) []any {
	var out []any
	for _, row := range rows {
		if text(row[column]) == pair {
			out = append(out, row["name"])
		}
	}
	return out
}
