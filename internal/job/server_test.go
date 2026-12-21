package job

import (
	"fmt"
	"testing"

	"github.com/rclone/rclone/fs/config/obscure"
)

// The same server is the same host and port, whatever the folder and the
// account on it.
func TestTwoFoldersOnOneHostAreOneServerAndAnotherPortIsAnother(t *testing.T) {
	a := Server(fmt.Sprintf(":sftp,host=nas.invalid,user=someone,pass=%s:photos", obscure.MustObscure("x")))
	b := Server(fmt.Sprintf(":sftp,host=NAS.invalid,user=other,pass=%s:music", obscure.MustObscure("x")))
	c := Server(fmt.Sprintf(":sftp,host=nas.invalid,port=2222,user=someone,pass=%s:photos", obscure.MustObscure("x")))
	if a == "" || a != b {
		t.Errorf("servers %q and %q, want one for two folders on one host", a, b)
	}
	if c == a {
		t.Errorf("another port gave the same server %q", c)
	}
	if local := Server(t.TempDir()); local != "" {
		t.Errorf("a folder on this machine has the server %q, want none", local)
	}
}
