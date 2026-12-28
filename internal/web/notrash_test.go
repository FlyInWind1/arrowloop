package web_test

import "testing"

func TestTheJobListSaysWhichJobKeepsNoTrash(t *testing.T) {
	h := engineFor(t, `{"jobs":[
		{"name":"bare","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/bare.db","noTrash":true},
		{"name":"safe","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/safe.db"}]}`)
	var jobs []struct {
		Name    string
		NoTrash bool
	}
	h.get(t, "/api/jobs", &jobs)
	if len(jobs) != 2 || !jobs[0].NoTrash || jobs[1].NoTrash {
		t.Fatalf("the list says %+v, want only the first without a trash", jobs)
	}
}
