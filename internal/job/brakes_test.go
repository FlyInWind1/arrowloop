package job_test

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func brakesOf(t *testing.T, j job.Job) [4]any {
	t.Helper()
	o, err := j.Options()
	if err != nil {
		t.Fatalf("options of %s: %v", j.Name, err)
	}
	c := o.Compare
	return [4]any{c.BrakePercent, c.ChangePercent, c.BrakeFloor, !c.AllowEmpty}
}

var (
	braked   = [4]any{50, 50, 10, true}
	unbraked = [4]any{0, 0, 10, false}
)

func TestANewJobStartsWithoutBrakes(t *testing.T) {
	cfg := write(t, `{"jobs":[{"name":"old",`+sides+`}]}`)
	next, err := cfg.AddJobs(map[string]any{"name": "new", "left": "/tmp/c", "right": "/tmp/d"})
	if err != nil {
		t.Fatalf("add: %v", err)
	}
	for name, want := range map[string][4]any{"old": braked, "new": unbraked} {
		j, _ := next.Find(name)
		if got := brakesOf(t, j); got != want {
			t.Errorf("%s runs with the brakes %v, want %v", name, got, want)
		}
	}
}

func TestANewJobKeepsTheBrakesItIsGiven(t *testing.T) {
	next, err := write(t, `{"jobs":[]}`).AddJobs(map[string]any{
		"name": "new", "left": "/tmp/c", "right": "/tmp/d", "brakePercent": 30, "emptyGuard": true,
	})
	if err != nil {
		t.Fatalf("add: %v", err)
	}
	if got, want := brakesOf(t, next.Jobs[0]), [4]any{30, 0, 10, true}; got != want {
		t.Errorf("the brakes are %v, want %v", got, want)
	}
}

func TestAnOlderJobIsEditedWithTheBrakesItRunsWith(t *testing.T) {
	cfg := write(t, `{"jobs":[{"name":"old","brakePercent":0,`+sides+`}]}`)
	jobs, err := cfg.JobsAsMaps()
	if err != nil {
		t.Fatal(err)
	}
	j := jobs[0]
	if j["brakePercent"] != float64(0) || j["changePercent"] != 50 || j["brakeFloor"] != 10 || j["emptyGuard"] != true {
		t.Fatalf("the job reads %v, want its own zero and the values it runs with", j)
	}

	j["name"] = "copy"
	delete(j, "id")
	delete(j, "state")
	next, err := cfg.AddJobs(j)
	if err != nil {
		t.Fatalf("add the copy: %v", err)
	}
	was, _ := cfg.Find("old")
	is, _ := next.Find("copy")
	if brakesOf(t, is) != brakesOf(t, was) {
		t.Errorf("the copy runs with %v, the original with %v", brakesOf(t, is), brakesOf(t, was))
	}
}

func TestAnOlderBackupBringsItsBrakesBack(t *testing.T) {
	cfg := write(t, `{"jobs":[]}`)
	next, err := cfg.Restore([]byte(`{"jobs":[{"name":"old",` + sides + `}]}`))
	if err != nil {
		t.Fatalf("restore: %v", err)
	}
	if got := brakesOf(t, next.Jobs[0]); got != braked {
		t.Errorf("the restored job runs with %v, want %v", got, braked)
	}
}

func TestAJobCanWaitForItsDeletionsToBeConfirmed(t *testing.T) {
	cfg := write(t, `{"jobs":[{"name":"x","confirmDeletes":true,`+sides+`}]}`)
	o, err := cfg.Jobs[0].Options()
	if err != nil {
		t.Fatal(err)
	}
	if !o.Compare.ConfirmDeletes {
		t.Error("the switch did not reach the engine")
	}
	if job.StartingValues().ConfirmDeletes {
		t.Error("a new job waits for confirmations without being asked to")
	}
}
