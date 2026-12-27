package wifi_test

import (
	"context"
	"errors"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

type fake struct {
	state wifi.State
	err   error
}

func (f fake) Read() (wifi.State, error) { return f.state, f.err }
func (f fake) Ask() error                { return nil }

func TestAJobRunsOnlyOnTheWifisItNames(t *testing.T) {
	home := job.Job{Left: "/photos", Right: "nas:photos", Wifis: []string{"Home", "Cabin"}}
	local := home
	local.Right = "/backup"
	anywhere := home
	anywhere.Wifis = nil

	for _, c := range []struct {
		name string
		on   fake
		job  job.Job
		want error
	}{
		{"on a named wifi", fake{state: wifi.State{Name: "Cabin"}}, home, nil},
		{"on another wifi", fake{state: wifi.State{Name: "Airport"}}, home, job.HeldOtherWifi},
		{"on a cable", fake{}, home, job.HeldOtherWifi},
		{"with the name kept back", fake{state: wifi.State{Denied: true}}, home, job.HeldUnknownWifi},
		{"with the question failing", fake{err: errors.New("no answer")}, home, job.HeldUnknownWifi},
		{"between two folders", fake{}, local, nil},
		{"with no wifis named", fake{}, anywhere, nil},
	} {
		if err := wifi.Condition(c.on)(context.Background(), c.job); !errors.Is(err, c.want) {
			t.Errorf("%s the job came to %v, want %v", c.name, err, c.want)
		}
	}
}
