package job

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

func TestAOneWayJobCanSendEachFileOnce(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[
		{"name":"phone","left":"/a","right":"/b","state":"a.db","direction":"leftToRight","mode":"once"},
		{"name":"both","left":"/c","right":"/d","state":"b.db","mode":"once"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	phone, _ := cfg.Find("phone")
	opt, err := phone.Options()
	if err != nil {
		t.Fatal(err)
	}
	if opt.Compare.Mode != plan.ModeOnce {
		t.Errorf("the job runs as %v", opt.Compare.Mode)
	}
	if both, _ := cfg.Find("both"); both.Refused() == nil {
		t.Error("a two-way job took a mode that needs a source")
	}
}
