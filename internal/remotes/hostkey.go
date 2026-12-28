package remotes

import (
	"cmp"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/lib/proxy"
	"golang.org/x/crypto/ssh"

	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// hostKeysKey is rclone's sftp setting that pins the server's host key.
// Without a pin or a known_hosts_file rclone connects to whichever server
// answers.
const hostKeysKey = "host_keys"

const sshPort = "22"

// HostKey is the key an SSH server proves itself with.
type HostKey struct {
	// Pin is the key as host_keys takes it.
	Pin string
	// Fingerprint is the SHA256 fingerprint providers publish and ssh prints.
	Fingerprint string
}

var errGotHostKey = errors.New("host key read")

// dialServer connects to addr the way rclone's SFTP backend would with ctx:
// through the target's SOCKS proxy, or through the run's VPN proxy when it has
// one. A name goes to the SOCKS proxy unresolved, so an onion address works.
func dialServer(ctx context.Context, addr, socks string) (net.Conn, error) {
	d := &net.Dialer{}
	if deadline, ok := ctx.Deadline(); ok {
		d.Deadline = deadline
	}
	if socks != "" {
		return proxy.SOCKS5Dial("tcp", addr, socks, d)
	}
	via := vpnconn.ProxyOf(ctx)
	if via == "" {
		return d.DialContext(ctx, "tcp", addr)
	}
	u, err := url.Parse(via)
	if err != nil {
		return nil, err
	}
	return proxy.HTTPConnectDial("tcp", addr, u, d)
}

// readHostKey asks an SSH server for its host key and hangs up before signing
// in. rclone negotiates only the algorithms of the keys pinned, so the one
// key read here is all a target needs. Certificates are not asked for, since
// rclone cannot pin one.
func readHostKey(ctx context.Context, get func(string) string) (HostKey, error) {
	host, port := strings.Trim(get("host"), "[]"), cmp.Or(get("port"), sshPort)
	ctx, cancel := context.WithTimeout(ctx, CheckWait)
	defer cancel()
	addr := net.JoinHostPort(host, port)
	conn, err := dialServer(ctx, addr, get("socks_proxy"))
	if err != nil {
		return HostKey{}, fmt.Errorf("read the host key of %s: %w", addr, err)
	}
	defer conn.Close()
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}
	var got ssh.PublicKey
	_, _, _, err = ssh.NewClientConn(conn, addr, &ssh.ClientConfig{
		User: "arrowloop",
		HostKeyAlgorithms: []string{
			ssh.KeyAlgoED25519, ssh.KeyAlgoECDSA256, ssh.KeyAlgoECDSA384, ssh.KeyAlgoECDSA521,
			ssh.KeyAlgoRSASHA512, ssh.KeyAlgoRSASHA256,
		},
		HostKeyCallback: func(_ string, _ net.Addr, key ssh.PublicKey) error {
			got = key
			return errGotHostKey
		},
	})
	if got == nil {
		return HostKey{}, fmt.Errorf("read the host key of %s: %w", addr, err)
	}
	return HostKey{
		Pin:         got.Type() + " " + base64.StdEncoding.EncodeToString(got.Marshal()),
		Fingerprint: ssh.FingerprintSHA256(got),
	}, nil
}

// pinnedKey is the first key of a host_keys setting, for its fingerprint.
func pinnedKey(pins string) (HostKey, bool) {
	first, _, _ := strings.Cut(pins, ",")
	_, encoded, ok := strings.Cut(strings.TrimSpace(first), " ")
	if !ok {
		return HostKey{}, false
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return HostKey{}, false
	}
	key, err := ssh.ParsePublicKey(raw)
	if err != nil {
		return HostKey{}, false
	}
	return HostKey{Pin: strings.TrimSpace(first), Fingerprint: ssh.FingerprintSHA256(key)}, true
}

// checksHostKey reports whether sftp settings already say how to check the
// server: a pin, a known_hosts file (or none, said on purpose), or an ssh
// command that checks for itself.
func checksHostKey(get func(string) string) bool {
	return get(hostKeysKey) != "" || get("known_hosts_file") != "" || get("ssh") != ""
}

func init() {
	wrap("sftp", func(next newFs) newFs {
		return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			if err := pinSaved(ctx, name, m); err != nil {
				return nil, err
			}
			return next(ctx, name, root, m)
		}
	})
}

// pinSaved pins a saved sftp target that does not say how to check its server
// to the key the server shows now, the first time anything opens it. A target
// opened with a host or port other than its own is left alone, since the key
// would be another server's.
func pinSaved(ctx context.Context, name string, m configmap.Mapper) error {
	get := func(key string) string {
		v, _ := m.Get(key)
		return strings.TrimSpace(v)
	}
	data := config.LoadedData()
	if !data.HasSection(name) {
		// rclone marks a name opened with parameters by their hash in braces.
		name, _, _ = strings.Cut(name, "{")
	}
	if !data.HasSection(name) || get("host") == "" || checksHostKey(get) {
		return nil
	}
	saved := func(key string) string {
		v, _ := data.GetValue(name, key)
		return strings.TrimSpace(v)
	}
	host, port := saved("host"), saved("port")
	if get("host") != host || cmp.Or(get("port"), sshPort) != cmp.Or(port, sshPort) {
		return nil
	}
	key, err := readHostKey(ctx, get)
	if err != nil {
		return err
	}
	editing.Lock()
	defer editing.Unlock()
	if !data.HasSection(name) {
		return noTarget(name)
	}
	if checksHostKey(saved) || saved("host") != host || saved("port") != port {
		// The target was edited while its server took its time to answer, and
		// rclone connects with what the target says since.
		return nil
	}
	data.SetValue(name, hostKeysKey, key.Pin)
	if err := saveConfig(data); err != nil {
		// The pin holds until the program ends, and the next start reads the
		// key again.
		rclonefs.Errorf(nil, "sftp: the host key of %s could not be saved: %v", name, err)
	}
	return nil
}
