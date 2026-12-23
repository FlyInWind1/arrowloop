package job

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/hostname"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
)

const allowedHostsKey = "allowedHosts"

// cleanHosts spells every name as the requests for it do, each once.
func cleanHosts(names []string) ([]string, error) {
	var out []string
	for _, typed := range names {
		name, err := hostname.Clean(typed)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", allowedHostsKey, err)
		}
		if !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	return out, nil
}

// AllowHost adds a host name to AllowedHosts in the file.
func (c *Config) AllowHost(name string) (*Config, error) {
	return c.editHosts(func(names []string) []string {
		if slices.Contains(names, name) {
			return names
		}
		return append(names, name)
	})
}

// DropHost takes a host name out of AllowedHosts in the file.
func (c *Config) DropHost(name string) (*Config, error) {
	return c.editHosts(func(names []string) []string {
		return slices.DeleteFunc(names, func(n string) bool { return n == name })
	})
}

func (c *Config) editHosts(edit func([]string) []string) (*Config, error) {
	names, err := HostsIn(c.path)
	if err != nil {
		return nil, err
	}
	names = edit(names)
	return c.save(func(doc map[string]any) {
		for k := range doc {
			if strings.EqualFold(k, allowedHostsKey) {
				delete(doc, k)
			}
		}
		if len(names) > 0 {
			doc[allowedHostsKey] = names
		}
	})
}

// HostsIn reads AllowedHosts alone from the configuration file at path, which
// another process may have changed since it was loaded.
func HostsIn(path string) ([]string, error) {
	data, err := sealed.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var file struct {
		AllowedHosts []string `json:"allowedHosts"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		return nil, err
	}
	return cleanHosts(file.AllowedHosts)
}
