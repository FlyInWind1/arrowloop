// Package failure reads the kind of failure out of the text a run ended with,
// so the interface can say it in the reader's language. A run's error is kept
// as text, which is also all a run recorded by an older version has, so the
// kind is worked out from that text whenever it is shown.
package failure

import (
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Failure is a known kind of failure and the figures its sentence needs. It is
// read from the text it is shown beside, so a scrubbed text gives a scrubbed
// failure.
type Failure struct {
	Code   string            `json:"code"`
	Params map[string]string `json:"params,omitempty"`
	// Twice is what a LeftTwice failure names, which only the run that found
	// it knows: the text has the reasons in English alone.
	Twice *Twice `json:"twice,omitempty"`
}

// Twice is the first few files a run left for later in two runs in a row,
// and how many more there were.
type Twice struct {
	Files []Left `json:"files"`
	More  int    `json:"more,omitempty"`
	// Denied says some of them were left because ArrowLoop may not access
	// them, which the job's option to ignore such files lets pass.
	Denied bool `json:"denied,omitempty"`
}

// Left is one file left for later, with its reason as a code and values for
// an interface to word, and in English.
type Left struct {
	Path string            `json:"path"`
	Code string            `json:"code"`
	Vars map[string]string `json:"vars,omitempty"`
	Text string            `json:"text"`
}

// The codes the interface has a sentence for.
const (
	NotEnoughSpace       = "notEnoughSpace"
	VolumeMissing        = "volumeMissing"
	Unreachable          = "unreachable"
	SignInFailed         = "signInFailed"
	NoCredentials        = "noCredentials"
	SignInAgain          = "signInAgain"
	SignInNotRenewed     = "signInNotRenewed"
	TwoFactorRefused     = "twoFactorRefused"
	PermissionDenied     = "permissionDenied"
	NoFileAccess         = "noFileAccess"
	NotFound             = "notFound"
	QuotaExceeded        = "quotaExceeded"
	RateLimited          = "rateLimited"
	Stopped              = "stopped"
	BeforeFailed         = "beforeFailed"
	AfterFailed          = "afterFailed"
	HostKeyChanged       = "hostKeyChanged"
	TooManyLogins        = "tooManyLogins"
	LeftTwice            = "leftTwice"
	CertificateUntrusted = "certificateUntrusted"
	VPNDown              = "vpnDown"
	VPNUnreached         = "vpnUnreached"
	VPNRefused           = "vpnRefused"
	NoVPN                = "noVpn"
	TrashRefused         = "trashRefused"
	NoBridges            = "noBridges"
	RelayLimit           = "relayLimit"
	OlderPeer            = "olderPeer"
	FolderLocked         = "folderLocked"
	LeftWifi             = "leftWifi"
	TwinDrives           = "twinDrives"
	SameFolder           = "sameFolder"
	ValueUnquoted        = "valueUnquoted"
	ValueReplaced        = "valueReplaced"
	OnlyThere            = "onlyThere"
	TypeAgain            = "typeAgain"
	TypeInFull           = "typeInFull"
)

// The sentences the engine composes itself, in internal/daemon, internal/engine,
// internal/apply, internal/precheck, internal/peerfs, internal/appdocs and the trash listing of
// internal/web.
// Their tests build them from there, so a change to one of them fails a test
// instead of turning its failures back into English. Each may follow a job's
// name or a finding's own words, as in a notification.
var (
	space  = regexp.MustCompile(`not enough room on the destination: the (left|right) side reports (\d+) bytes free and this job would write at least (\d+)`)
	volume = regexp.MustCompile(`the volume this job points at is not attached: (?:the )?(left|right) side|the drive the (left|right) side lives on is not attached`)
	side   = regexp.MustCompile(`(?:^|: )(?:the )?(left|right) side (?:"(?:[^"\\]|\\.)*"|could not be (?:opened|listed|reached)): `)
	hook   = regexp.MustCompile(`(?:^|: )the command (before|after) the run failed(?:, so the run did not start)?: `)
	twice  = regexp.MustCompile(`(?:^|: )left for later in two runs in a row: `)
	vpn    = regexp.MustCompile(`(?:^|: )the VPN did not come up, so the run did not start: `)
	away   = regexp.MustCompile(`(?:^|: )the VPN did not come up, so the job's sides could not be reached: `)
	unfit  = regexp.MustCompile(`(?:^|: )this job goes through the VPN, but one of its sides cannot: the (left|right) side: `)
	novpn  = regexp.MustCompile(`(?:^|: )this job goes through the VPN, and ArrowLoop has no built-in VPN here`)
	binned = regexp.MustCompile(`(?:^|: )the trash cannot be kept on the (left|right) side: `)
	bridge = regexp.MustCompile(`(?:^|: )the relay of this group is too old to carry files`)
	older  = regexp.MustCompile(`(?:^|: )the paired device runs an older ArrowLoop that shares no folders`)
	relay  = regexp.MustCompile(`(?:^|: )the relay has carried all it allows for this group today or for everyone this month`)
	// After SFTP's quote rather than a colon, since the sentence reaches the
	// engine as the status of the shared folders' server.
	locked  = regexp.MustCompile(`the shared folder (.+?) is locked in the app that shares it`)
	wifi    = regexp.MustCompile(`(?:^|: )the device left the wifi that lets this job go without its VPN`)
	twins   = regexp.MustCompile(`two attached drives carry the identity of ("(?:[^"\\]|\\.)*"): (.+) and (.+); detach one of them`)
	same    = regexp.MustCompile(`(?:^|: )both sides turned out to be the same folder, seen in |has both sides pointing at .+, so it would be a snake`)
	quotes  = regexp.MustCompile(`(?:^|: )(ARROWLOOP_\w+) holds one of \S+, so it has to stand in quotes in the command`)
	percent = regexp.MustCompile(`(?:^|: )(ARROWLOOP_\w+) holds %(.+), which Windows can replace inside a command`)
	below   = regexp.MustCompile(`^(?:remote|upstreams) changes the settings of a saved target, and only the instance itself can do that`)
	again   = regexp.MustCompile(`(?:^|: )this target is being changed from another device, which cannot take over a saved login`)
	hidden  = regexp.MustCompile(`(?:^|: )(\w+): \*+ stands for a saved value that is not shown`)
	// The remote's name without the hash rclone adds for settings of its own,
	// and the folder on it.
	absent = regexp.MustCompile(`(?:^|: )this job has nothing to work with: ([^:{]*)(?:\{[^}]*\})?:(.*) does not exist; `)
	// another starts the second folder when both sides are missing.
	another = regexp.MustCompile(` and [^:/\\]*:`)
)

// refused is the provider's own code for a renewal it refused, as rclone's
// lib/oauthutil keeps it. It tells a client the provider does not know from a
// token made with another client, which the sentence alone cannot.
var refused = regexp.MustCompile(`couldn't fetch token: ([a-z_]+): `)

// fileOp finds the path in Go's error for a file operation.
const fileOp = `(?:^|: )(?:open|stat|lstat|opendir|readdirent|mkdir|CreateFile|GetFileAttributesEx|FindFirstFile) (.+?): `

var (
	// missing finds the path in the system's error for one that is not
	// there, as Go words it on Linux, Android and Windows.
	missing = regexp.MustCompile(fileOp + `(?i:no such file or directory|the system cannot find the (?:path|file) specified)`)
	// opened finds it after the English words Reason puts in front of an
	// error the system worded in another language.
	opened = regexp.MustCompile(fileOp)
)

// unreached is the engine's sentence for a server out of reach.
const unreached = "the server could not be reached"

// inEnglish are the words Reason puts in front of a system's own for a kind
// of failure that only its error number told.
var inEnglish = map[string]string{
	Unreachable:      unreached,
	SignInFailed:     "the user name or password is incorrect",
	PermissionDenied: "access is denied",
	NotFound:         "the system cannot find the path specified",
}

// rule is a family of messages from rclone, the network or the system, matched
// on lower-cased text. Each names the same trouble on every platform: Windows
// words its socket and file errors differently from Linux.
type rule struct {
	code  string
	marks []string
}

// rules are checked in order, so sign-in comes before the network: an SSH
// handshake that is refused is a credential problem, not a dead host.
var rules = []rule{
	{Stopped, []string{"context canceled"}},
	// rclone's words for a server that shows another key than the pinned one
	// go on to say it could not connect.
	{HostKeyChanged, []string{"host key mismatch"}},
	// Go's words for a refused certificate, and internal/certpin's for one
	// other than the trusted one.
	{CertificateUntrusted, []string{"failed to verify certificate", "certificate changed, sha-256"}},
	// An FTP server's cap on logins at once, which ProFTPD answers with the
	// code of a wrong password, and Samba's on connections to a share.
	{TooManyLogins, []string{
		"insufficient system resources exist to complete the api",
		"login limit", "too many connect", "too many users", "too many sessions",
		"connections as the same user", "(the maximum) are already logged in",
		"maximum number of clients", "maximum number of allowed clients",
		"maximum number of hosts", "maximum number of connections",
	}},
	// A sign-in rclone cannot make by itself, such as one that wants a
	// two-factor code, and a code the provider refused.
	{SignInAgain, []string{"please run: rclone config reconnect"}},
	{TwoFactorRefused, []string{"wrong 2-factor auth code"}},
	// rclone asks an SSH agent only when an SFTP target has neither a
	// password nor a key, and there is no agent beside a service or a phone.
	{NoCredentials, []string{"couldn't connect to ssh-agent"}},
	// An OAuth provider refusing to renew a token, in the advice rclone adds
	// only when a refresh is refused. It speaks of an expired token, which
	// would read as a wrong password.
	{SignInNotRenewed, []string{
		"properly set up following the docs", "maybe token expired? - try refreshing",
		"(can't decode error info)", "there's no refresh token",
	}},
	{SignInFailed, []string{
		"unable to authenticate", "authentication failed", "auth failed", "invalid credentials",
		"ssh-agent", "permission denied (publickey", "logon failure", "401 unauthorized",
		"invalid_grant", "token expired", "signaturedoesnotmatch", "invalidaccesskeyid",
		"wrong login credentials", "the user name or password is incorrect",
	}},
	{QuotaExceeded, []string{"quota exceeded", "over quota", "storage quota", "insufficient storage", "quotaexceeded"}},
	{RateLimited, []string{"rate limit", "too many requests", "slowdown", "ratelimitexceeded"}},
	{Unreachable, []string{
		"connection refused", "actively refused", "no such host", "network is unreachable",
		"host is unreachable", "no route to host", "i/o timeout", "connection timed out",
		"connection reset", "did not properly respond", "couldn't connect", "could not connect",
		"no answer within", unreached,
		// internal/apply's words for a connection that was lost while a run
		// went, and for a transfer whose bytes stopped moving.
		"the connection was lost", "the connection stalled",
	}},
	// Any other renewal that failed, after the network: a phone offline when
	// its token runs out fails the same way.
	{SignInNotRenewed, []string{"couldn't fetch token"}},
	// daemon.ErrNoFileAccess, which is about the app rather than an account.
	{NoFileAccess, []string{"may not read the files on this phone"}},
	{PermissionDenied, []string{"permission denied", "access is denied", "operation not permitted", "403 forbidden", "accessdenied"}},
	{NotFound, []string{
		"directory not found", "no such file or directory", "cannot find the path",
		"cannot find the file", "object not found", "nosuchbucket", "bucket not found",
	}},
}

// OfError is Of for an error at hand. It also finds the kind of failure in the
// system's error underneath, whatever language the system words it in. What the
// files are called says nothing about the failure, so the paths in the system's
// error are passed over, and names are those the caller worked on.
func OfError(err error, names ...string) *Failure { return of(err.Error(), err, names...) }

// Reason is the text a run keeps for err. Where only the system's error
// underneath tells the kind of failure, English words for it go first, so Of
// names the run from its text when it is read back.
func Reason(err error) string {
	text := err.Error()
	f := OfError(err)
	if f == nil {
		return text
	}
	if g := Of(text); g != nil && g.Code == f.Code {
		return text
	}
	return inEnglish[f.Code] + ": " + text
}

// Of names the failure in a run's error text, or returns nil for one the
// interface has no sentence for, which then shows the text as it is.
func Of(text string) *Failure { return of(text, nil) }

func of(text string, err error, names ...string) *Failure {
	if text == "" {
		return nil
	}
	// Ahead of the rules, since the reasons it lists use their words.
	if m := twice.FindStringIndex(text); m != nil {
		return &Failure{Code: LeftTwice, Params: map[string]string{"output": text[m[1]:]}}
	}
	if m := space.FindStringSubmatch(text); m != nil {
		return &Failure{Code: NotEnoughSpace, Params: map[string]string{"side": m[1], "free": m[2], "needed": m[3]}}
	}
	if m := volume.FindStringSubmatch(text); m != nil {
		return &Failure{Code: VolumeMissing, Params: map[string]string{"side": m[1] + m[2]}}
	}
	// Ahead of the rules too: the provider's reason after them may read like
	// a network failure, when the trouble is the VPN's.
	if m := vpn.FindStringIndex(text); m != nil {
		return &Failure{Code: VPNDown, Params: map[string]string{"output": text[m[1]:]}}
	}
	if m := away.FindStringIndex(text); m != nil {
		return &Failure{Code: VPNUnreached, Params: map[string]string{"output": text[m[1]:]}}
	}
	if m := unfit.FindStringSubmatchIndex(text); m != nil {
		return &Failure{Code: VPNRefused, Params: map[string]string{"side": text[m[2]:m[3]], "output": text[m[1]:]}}
	}
	if novpn.MatchString(text) {
		return &Failure{Code: NoVPN}
	}
	if bridge.MatchString(text) {
		return &Failure{Code: NoBridges}
	}
	if relay.MatchString(text) {
		return &Failure{Code: RelayLimit}
	}
	if older.MatchString(text) {
		return &Failure{Code: OlderPeer}
	}
	if m := locked.FindStringSubmatch(text); m != nil {
		return &Failure{Code: FolderLocked, Params: map[string]string{"folder": m[1]}}
	}
	if wifi.MatchString(text) {
		return &Failure{Code: LeftWifi}
	}
	if m := twins.FindStringSubmatch(text); m != nil {
		drive, _ := strconv.Unquote(m[1])
		return &Failure{Code: TwinDrives, Params: map[string]string{"drive": drive, "one": m[2], "other": m[3]}}
	}
	if same.MatchString(text) {
		return &Failure{Code: SameFolder}
	}
	// Ahead of the failed command, which these keep from starting.
	if m := quotes.FindStringSubmatch(text); m != nil {
		return &Failure{Code: ValueUnquoted, Params: map[string]string{"name": m[1]}}
	}
	if m := percent.FindStringSubmatch(text); m != nil {
		return &Failure{Code: ValueReplaced, Params: map[string]string{"name": m[1], "text": "%" + m[2]}}
	}
	if below.MatchString(text) {
		return &Failure{Code: OnlyThere}
	}
	if again.MatchString(text) {
		return &Failure{Code: TypeAgain}
	}
	if m := hidden.FindStringSubmatch(text); m != nil {
		return &Failure{Code: TypeInFull, Params: map[string]string{"field": m[1]}}
	}
	if m := absent.FindStringSubmatch(text); m != nil {
		return &Failure{Code: NotFound, Params: absentPath(m[1], m[2])}
	}
	// Ahead of the rules, since the backend's reason after it is a refusal.
	if m := binned.FindStringSubmatch(text); m != nil {
		return &Failure{Code: TrashRefused, Params: map[string]string{"side": m[1]}}
	}
	if m := hook.FindStringSubmatchIndex(text); m != nil {
		code := BeforeFailed
		if text[m[2]:m[3]] == "after" {
			code = AfterFailed
		}
		// What the command printed is its own, and is shown below the sentence.
		return &Failure{Code: code, Params: map[string]string{"output": text[m[1]:]}}
	}

	var params map[string]string
	if m := side.FindStringSubmatch(text); m != nil {
		params = map[string]string{"side": m[1]}
	}
	lower := strings.ToLower(withoutNames(text, err, names))
	for _, r := range rules {
		if !slices.ContainsFunc(errnos[r.code], func(e error) bool { return errors.Is(err, e) }) &&
			!slices.ContainsFunc(r.marks, func(mark string) bool { return strings.Contains(lower, mark) }) {
			continue
		}
		// "A folder does not exist" alone leaves the reader guessing which.
		if path := missingPath(text, err); r.code == NotFound && path != "" {
			if params == nil {
				params = map[string]string{}
			}
			params["path"] = strings.TrimPrefix(path, `\\?\`)
		}
		if m := refused.FindStringSubmatch(text); r.code == SignInNotRenewed && m != nil {
			if params == nil {
				params = map[string]string{}
			}
			params["output"] = m[1]
		}
		return &Failure{Code: r.code, Params: params}
	}
	return nil
}

// withoutNames takes out of text the names of files that hold words of the
// rules. Anybody who can put a file into a synced folder picks its name, and it
// would otherwise decide what kind of failure this is.
func withoutNames(text string, err error, names []string) string {
	var op *fs.PathError
	if errors.As(err, &op) {
		names = append(names, op.Path)
	}
	var link *os.LinkError
	if errors.As(err, &link) {
		names = append(names, link.Old, link.New)
	}
	for _, name := range names {
		for _, n := range []string{name, path.Base(filepath.ToSlash(name))} {
			if !marked(n) {
				continue
			}
			quoted := strconv.Quote(n)
			text = strings.NewReplacer(n, "", quoted[1:len(quoted)-1], "").Replace(text)
		}
	}
	return text
}

// marked reports whether one of the rules would match name.
func marked(name string) bool {
	name = strings.ToLower(name)
	return slices.ContainsFunc(rules, func(r rule) bool {
		return slices.ContainsFunc(r.marks, func(mark string) bool { return strings.Contains(name, mark) })
	})
}

// absentPath names the folder a job has nothing to work with for. Two of them,
// or a remote set up on the fly, whose name is its settings, go unnamed.
func absentPath(remote, folder string) map[string]string {
	if remote == "" || another.MatchString(folder) {
		return nil
	}
	if remote == "local" {
		return map[string]string{"path": strings.TrimPrefix(folder, "//?/")}
	}
	return map[string]string{"path": remote + ":" + folder}
}

// missingPath is the path the system's error names as not being there.
func missingPath(text string, err error) string {
	if m := missing.FindStringSubmatch(text); m != nil {
		return m[1]
	}
	if _, rest, ok := strings.Cut(text, inEnglish[NotFound]+": "); ok {
		if m := opened.FindStringSubmatch(rest); m != nil {
			return m[1]
		}
	}
	var pathErr *fs.PathError
	if errors.As(err, &pathErr) {
		return pathErr.Path
	}
	return ""
}
