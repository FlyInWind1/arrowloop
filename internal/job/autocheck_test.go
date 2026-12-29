package job_test

import "testing"

func TestTheMonthlyCheckIsOnUntilSwitchedOff(t *testing.T) {
	if !write(t, `{"jobs":[]}`).AutoCheck.On() {
		t.Error("the check is off in a file that says nothing")
	}
	if write(t, `{"jobs":[],"autoCheck":{"off":true}}`).AutoCheck.On() {
		t.Error("switching the check off did not")
	}
}
