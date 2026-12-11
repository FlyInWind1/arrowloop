//go:build !windows

package cli

import "testing"

func TestTheUmaskComesFromArrowLoopsVariableBeforeTheStandardOne(t *testing.T) {
	cases := []struct {
		own, std       string
		wantName, want string
	}{
		{"", "", "", ""},
		{"", "002", "UMASK", "002"},
		{"022", "002", "ARROWLOOP_UMASK", "022"},
		{"022", "", "ARROWLOOP_UMASK", "022"},
	}
	for _, c := range cases {
		t.Setenv("ARROWLOOP_UMASK", c.own)
		t.Setenv("UMASK", c.std)
		name, got := umaskSetting()
		if name != c.wantName || got != c.want {
			t.Errorf("ARROWLOOP_UMASK=%q UMASK=%q: got %s=%q, want %s=%q", c.own, c.std, name, got, c.wantName, c.want)
		}
	}
}

func TestAMaskThatIsNotOctalNamesTheVariableItCameFrom(t *testing.T) {
	err := applyUmask("UMASK", "rw-r--r--")
	if err == nil || err.Error() != `UMASK="rw-r--r--" is not an octal mask such as 000 or 022` {
		t.Fatalf("got %v", err)
	}
}
