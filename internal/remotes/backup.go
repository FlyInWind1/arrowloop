package remotes

import (
	"encoding/json"
	"fmt"
	"maps"

	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/fspath"
	"github.com/unknwon/goconfig"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// The descriptions of the targets the phone app links to its own loopback
// servers on every start.
const (
	AndroidDataMarker   = "Android/data on this phone, set up by ArrowLoop"
	RootMarker          = "The whole file system of this phone, read only, set up by ArrowLoop"
	SharedFoldersMarker = "Folders other apps share with ArrowLoop on this phone"
)

// linked reports whether a target with this description is one of those linked
// on every start. Their port and password end with the engine that drew them,
// so a backup neither keeps nor restores them.
func linked(description string) bool {
	switch description {
	case AndroidDataMarker, RootMarker, SharedFoldersMarker:
		return true
	}
	return false
}

// Sections returns every target as rclone keeps it, for a backup. Secrets stay
// obscured where rclone obscures them, which hides them from a glance only.
func Sections() map[string]map[string]string {
	data := config.LoadedData()
	out := map[string]map[string]string{}
	for _, name := range data.GetSectionList() {
		section := map[string]string{}
		for _, key := range data.GetKeyList(name) {
			section[key], _ = data.GetValue(name, key)
		}
		if !linked(section["description"]) {
			out[name] = section
		}
	}
	return out
}

// PutSections writes the targets TakeFromBackup opened. Each replaces a
// target of the same name whole, so a key the backup lacks does not linger,
// and a target the backup does not name stays as it is. A command the target
// does not have here already is left out.
func PutSections(sections map[string]map[string]string) error {
	editing.Lock()
	defer editing.Unlock()
	data := config.LoadedData()
	for name, section := range sections {
		kept := maps.Clone(section)
		maps.DeleteFunc(kept, func(key, value string) bool {
			return checkCommands(name, map[string]string{key: value}) != nil
		})
		// A command elsewhere may refer to a key the backup lacks.
		if checkEdit(func(conf *goconfig.ConfigFile) {
			conf.DeleteSection(name)
			for key, value := range kept {
				conf.SetValue(name, key, value)
			}
		}) != nil {
			continue
		}
		data.DeleteSection(name)
		for key, value := range kept {
			data.SetValue(name, key, value)
		}
	}
	if err := saveConfig(data); err != nil {
		return fmt.Errorf("write rclone's configuration: %w", err)
	}
	return nil
}

// AddToBackup puts every target into a backup's doc, locked with password
// unless that is empty. A machine without targets leaves the doc as it is.
func AddToBackup(doc []byte, password string) ([]byte, error) {
	sections := Sections()
	if len(sections) == 0 {
		return doc, nil
	}
	targets, err := json.Marshal(sections)
	if err != nil {
		return nil, err
	}
	return security.AddBackupTargets(doc, targets, password)
}

// TakeFromBackup splits the targets off a backup's doc, opening them with
// password, and returns the rest with the targets for PutSections. It checks
// them here, so a restore can refuse the backup before it replaces anything.
// A name passes when either the app or rclone accepts it: older targets kept
// the name they were given as their ID, and a desktop that adopted an
// rclone.conf kept its names as they were.
func TakeFromBackup(doc []byte, password string) ([]byte, map[string]map[string]string, error) {
	doc, raw, err := security.TakeBackupTargets(doc, password)
	if err != nil || raw == nil {
		return doc, nil, err
	}
	var sections map[string]map[string]string
	if err := json.Unmarshal(raw, &sections); err != nil {
		return nil, nil, fmt.Errorf("the targets in the backup are damaged: %w", err)
	}
	for name, section := range sections {
		if linked(section["description"]) {
			delete(sections, name)
			continue
		}
		if validName(name) != nil && fspath.CheckConfigName(name) != nil {
			return nil, nil, fmt.Errorf("the target %q in the backup has a name that cannot be used", name)
		}
		if section["type"] == "" {
			return nil, nil, fmt.Errorf("the target %s in the backup has no type", name)
		}
	}
	return doc, sections, nil
}
