package web

import "testing"

func TestTheFolderOfThePhoneAppIsKnownByEveryPath(t *testing.T) {
	const file = "/data/user/0/arrowloop.halleluja.design/files/engine/rclone.conf"
	for dir, want := range map[string]struct{ in, above bool }{
		"/data/data/arrowloop.halleluja.design/shared_prefs": {in: true},
		"/data/user/0/arrowloop.halleluja.design":            {in: true},
		"/data/user_de/0/arrowloop.halleluja.design":         {in: true},
		"/data_mirror/data_ce/null/0":                        {in: true},
		"/proc/1/root/data":                                  {in: true},
		"/":                                                  {above: true},
		"/data":                                              {above: true},
		"/data/data/":                                        {above: true},
		"/data/user/0":                                       {above: true},
		"/data/data/org.example.notes":                       {},
		"/data/media/0/DCIM":                                 {},
		"/storage/emulated/0/Android/data/arrowloop.halleluja.design": {},
	} {
		if in, above := inPhoneApp(file, dir), abovePhoneApp(file, dir); in != want.in || above != want.above {
			t.Errorf("%s: in %t, above %t", dir, in, above)
		}
	}
	if inPhoneApp("/config/rclone.conf", "/proc") || abovePhoneApp("/config/rclone.conf", "/") {
		t.Error("a server's folders count as a phone's")
	}
}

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
