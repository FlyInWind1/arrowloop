package job

import (
	"encoding/json"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// Starting holds the values a new job begins with: what the engine runs a job
// with that leaves them out, apart from the brakes, which a new job switches on
// by asking for them. A nil FoldCase asks the two sides.
type Starting struct {
	Direction         string `json:"direction"`
	Mode              string `json:"mode"`
	Schedule          string `json:"schedule"`
	Watch             bool   `json:"watch"`
	WatchSettle       string `json:"watchSettle"`
	RunAtStart        bool   `json:"runAtStart"`
	MinAgeDays        int    `json:"minAgeDays"`
	QuietPeriod       string `json:"quietPeriod"`
	ModWindow         string `json:"modWindow"`
	CompareBy         string `json:"compareBy"`
	Transfers         int    `json:"transfers"`
	EmptyDirs         bool   `json:"emptyDirs"`
	Metadata          bool   `json:"metadata"`
	Links             bool   `json:"links"`
	KeepVersions      int    `json:"keepVersions"`
	ReportOnly        bool   `json:"reportOnly"`
	NoTrash           bool   `json:"noTrash"`
	NewerWins         bool   `json:"newerWins"`
	IgnoreDenied      bool   `json:"ignoreDenied"`
	CheckAfterRun     bool   `json:"checkAfterRun"`
	NoDefaultExcludes bool   `json:"noDefaultExcludes"`
	BrakePercent      int    `json:"brakePercent"`
	ChangePercent     int    `json:"changePercent"`
	BrakeFloor        int    `json:"brakeFloor"`
	EmptyGuard        bool   `json:"emptyGuard"`
	ConfirmDeletes    bool   `json:"confirmDeletes"`
	ReconnectTries    int    `json:"reconnectTries"`
	ReconnectPause    string `json:"reconnectPause"`
	FoldCase          *bool  `json:"foldCase"`
}

// StartingValues returns the values a new job begins with.
func StartingValues() Starting {
	o := plan.DefaultOptions()
	return Starting{
		Direction:      "both",
		Mode:           "sync",
		WatchSettle:    defaultWatchSettle.String(),
		QuietPeriod:    o.QuietPeriod.String(),
		ModWindow:      o.ModWindow.String(),
		CompareBy:      "auto",
		Transfers:      o.Transfers,
		BrakeFloor:     o.BrakeFloor,
		ReconnectTries: o.ReconnectTries,
		ReconnectPause: o.ReconnectPause.String(),
	}
}

// unsetBrakes is what a job in the file runs with where it leaves a brake out.
func unsetBrakes() map[string]any {
	o := plan.DefaultOptions()
	return map[string]any{
		"brakePercent": o.BrakePercent, "changePercent": o.ChangePercent,
		"brakeFloor": o.BrakeFloor, "emptyGuard": true,
	}
}

// giveBrakes writes each of brakes that j leaves out into it.
func giveBrakes(j, brakes map[string]any) {
	for key, v := range brakes {
		if lookup(j, key) == nil {
			put(j, key, v)
		}
	}
}

// startBrakes gives each job in doc that neither c nor the file on disk held
// before the brakes a new job starts with. Left out, they would read as those
// of an older job.
func (c *Config) startBrakes(doc map[string]any, onDisk *Config) {
	start := StartingValues()
	for _, j := range docJobs(doc) {
		_, had := c.Find(idOf(j))
		_, has := onDisk.Find(idOf(j))
		if had || has {
			continue
		}
		giveBrakes(j, map[string]any{
			"brakePercent": start.BrakePercent, "changePercent": start.ChangePercent,
			"brakeFloor": start.BrakeFloor, "emptyGuard": start.EmptyGuard,
		})
	}
}

// Files from before every job carried its own values have a defaults block,
// whose values filled in what a job left unset. For most settings a zero on
// the job counted as unset. The schedule, the switches and the brakes kept a
// zero the job wrote, since "" runs only when asked and false or 0 switches
// something off.
var (
	zeroInherits = []string{"modWindow", "quietPeriod", "transfers", "keepVersions"}
	nilInherits  = []string{"schedule", "emptyDirs", "metadata", "brakePercent", "changePercent", "brakeFloor", "foldCase"}
)

// withoutDefaults writes the defaults block of a raw configuration into its
// jobs and drops it, and reports whether there was one. An unparseable
// document comes back untouched, so the decoder reports the real error.
func withoutDefaults(data []byte) ([]byte, bool) {
	var doc map[string]any
	if err := json.Unmarshal(data, &doc); err != nil || !inheritDefaults(doc) {
		return data, false
	}
	out, err := json.Marshal(doc)
	if err != nil {
		return data, false
	}
	return out, true
}

// inheritDefaults writes the defaults block of doc into its jobs, removes it
// and reports whether there was one.
func inheritDefaults(doc map[string]any) bool {
	found := false
	for key, block := range doc {
		if !strings.EqualFold(key, "defaults") {
			continue
		}
		found = true
		delete(doc, key)
		defaults, _ := block.(map[string]any)
		for _, j := range docJobs(doc) {
			inherit(j, defaults)
		}
	}
	return found
}

// inherit gives j each value of defaults it leaves unset, so the job runs as
// it did while the block was read on every load.
func inherit(j, defaults map[string]any) {
	give := func(key string) {
		if v := lookup(defaults, key); v != nil && v != "" {
			put(j, key, v)
		}
	}
	// Direction and mode are one setting. Taken one by one, a default mirror
	// would reach a job that chose its own direction.
	if direction := lookup(j, "direction"); isBlank(direction) {
		if mode := lookup(j, "mode"); isBlank(mode) {
			give("direction")
			give("mode")
		}
	}
	for _, key := range zeroInherits {
		if v := lookup(j, key); isBlank(v) {
			give(key)
		}
	}
	for _, key := range nilInherits {
		if v := lookup(j, key); v == nil {
			give(key)
		}
	}
}

// lookup is the value m holds under key in any case, as Load reads it.
func lookup(m map[string]any, key string) any {
	for k, v := range m {
		if strings.EqualFold(k, key) {
			return v
		}
	}
	return nil
}

// put writes v under the one spelling of key.
func put(m map[string]any, key string, v any) {
	drop(m, key)
	m[key] = v
}

// drop deletes key from m in every spelling Load would read.
func drop(m map[string]any, key string) {
	for k := range m {
		if strings.EqualFold(k, key) {
			delete(m, k)
		}
	}
}
