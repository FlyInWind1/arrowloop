package web

import "testing"

func TestWhatIsNoJobStaysOutOfAnotherInstancesList(t *testing.T) {
	jobs, err := readJobs([]byte(`[{"name":"photos"},null,7,"x",{},{"name":{"a":1}},{"name":"music","recent":[{"id":1}]}]`))
	if err != nil {
		t.Fatal(err)
	}
	if len(jobs) != 2 || jobs[0].Name != "photos" || jobs[1].Name != "music" || len(jobs[1].Recent) != 1 {
		t.Fatalf("the list reads as %+v", jobs)
	}
	if jobs[0].Recent == nil {
		t.Error("a job without runs has no list of them")
	}
	if jobs, err := readJobs([]byte(`null`)); err != nil || jobs == nil {
		t.Errorf("no list reads as %v, %v", jobs, err)
	}
	if _, err := readJobs([]byte(`{"name":"photos"}`)); err == nil {
		t.Error("an object reads as a list")
	}
}
