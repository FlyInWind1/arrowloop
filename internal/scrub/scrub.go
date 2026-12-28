// Package scrub takes out of a text what must not leave the machine: the
// parameters of an rclone connection string, which can hold a password or a
// key, a password written into an address, what a failed hook printed, and
// the name of the person in a home folder. A run's error goes through it on
// its way into a notification and into the bug report alike.
package scrub

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/hook"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// Text scrubs a text without knowing the jobs it may quote.
func Text(text string) string { return Home(withoutHookOutput(Secrets(text))) }

// Secrets takes out the parameters and passwords alone, for a text that stays
// on the machine.
func Secrets(text string) string {
	text = brokenAddress.ReplaceAllString(text, `$1"***"`)
	text = quotedText.ReplaceAllStringFunc(text, func(q string) string {
		plain, err := strconv.Unquote(q)
		if err != nil {
			return q
		}
		if shown := quotedUserinfo.ReplaceAllString(WithoutParameters(plain), "$1:***@"); shown != plain {
			return strconv.Quote(shown)
		}
		return q
	})
	// After the quoted ones, whose escaped quotes would read wrong here.
	text = withoutParametersIn(text)
	text = userinfo.ReplaceAllString(text, "$1:***@")
	text = secretValue.ReplaceAllString(text, "$1=***")
	text = secretField.ReplaceAllString(text, `$1"***"`)
	text = authorization.ReplaceAllString(text, "$1***")
	return bearer.ReplaceAllString(text, "$1***")
}

// secretValue is a secret given as a value in an address or a form, as a
// server's error may quote the request it turned away. A colon ends it only
// where a wrapped error goes on after it.
var secretValue = regexp.MustCompile(`(?i)\b((?:access_|refresh_|id_|auth_)?token|password|passwd|pass|secret|client_secret|api_?key|key|sig|signature)=(?:[^\s&;,"':]|:\S)+`)

// secretField is the same in a JSON answer, such as a failed token refresh.
var secretField = regexp.MustCompile(`(?i)("(?:(?:access_|refresh_|id_)?token|password|secret|client_secret|api_?key)"\s*:\s*)"(?:[^"\\]|\\.)*"`)

// authorization is a request's Authorization header, with its scheme kept.
var authorization = regexp.MustCompile(`(?i)(authorization:\s*(?:(?:bearer|basic|token)\s+)?)[^\s,;"']+`)

// bearer is a bearer token outside a header. A short word after "Bearer" is
// left alone, since it is prose rather than a token.
var bearer = regexp.MustCompile(`\b(Bearer\s+)[A-Za-z0-9._~+/-]{12,}=*`)

// Knowing returns a Text that also knows the sides of these jobs, so a side
// is shown as Side shows it wherever an error quotes it, however it is quoted.
func Knowing(jobs []job.Job) func(string) string {
	var pairs []string
	for _, j := range jobs {
		for _, side := range []string{j.Left, j.Right} {
			shown := Side(side)
			if shown == side {
				continue
			}
			pairs = append(pairs, side, shown, unquoted(strconv.Quote(side)), unquoted(strconv.Quote(shown)))
		}
	}
	known := strings.NewReplacer(pairs...)
	return func(text string) string { return Text(known.Replace(text)) }
}

// Side is a job's side without its connection parameters and home folder.
func Side(side string) string { return Home(WithoutParameters(side)) }

func unquoted(q string) string { return q[1 : len(q)-1] }

// quotedText is a Go-quoted string inside an error, which is how the engine
// names a side it could not open.
var quotedText = regexp.MustCompile(`"(?:[^"\\]|\\.)*"`)

// userinfo finds the password part of an address, as a remote's error may
// quote one. A password can hold an @ or a slash itself, so it ends at the
// last @ of the word.
var userinfo = regexp.MustCompile(`([a-zA-Z][a-zA-Z0-9+.-]*://[^/\s:"]*):(?:[^\s"]*|[^/\s@]*)@`)

// quotedUserinfo is the same in a quoted address, whose end is known, so the
// password can hold a space too.
var quotedUserinfo = regexp.MustCompile(`(?s)^([a-zA-Z][a-zA-Z0-9+.-]*://[^/\s:]*):.*@`)

// brokenAddress is Go's error for an address it cannot read. It repeats the
// part that broke, which for an address with a login may be the password.
var brokenAddress = regexp.MustCompile(`(parse "(?:[^"\\]|\\.)*@(?:[^"\\]|\\.)*": [^"\n]*)"(?:[^"\\]|\\.)*"`)

// hookStatus is the part of a failed command's error that says how it ended.
// What follows it is the command's own output.
var hookStatus = regexp.MustCompile(`^(exit status -?\d+|gave no answer within \S+)`)

// withoutHookOutput goes line by line, since a log holds the failures of many
// runs.
func withoutHookOutput(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = withoutOutput(line)
	}
	return strings.Join(lines, "\n")
}

func withoutOutput(text string) string {
	for _, failed := range []string{hook.BeforeFailed, hook.AfterFailed} {
		at := strings.Index(text, failed)
		if at < 0 {
			continue
		}
		end := at + len(failed)
		rest := strings.TrimPrefix(text[end:], ": ")
		status := hookStatus.FindString(rest)
		switch {
		case status == "":
			return text[:end]
		case len(status) < len(rest):
			return text[:end] + ": " + status + ": the output is left out"
		}
		return text[:end] + ": " + status
	}
	return text
}

// homeFolder is a user's own folder, which is usually named after the person.
// Windows allows spaces in the name, so it ends only at a separator, a quote,
// a colon or the end of a line.
var homeFolder = regexp.MustCompile(`(?i)(^|[\s"'(=:,])(?:[a-z]:)?[\\/]+(?:var[\\/]+)?(?:home|users)[\\/]+[^\\/"'\n:]+`)

// ownMedia is where a Linux desktop mounts the drives of the person at it.
var ownMedia = regexp.MustCompile(`(^|[\s"'(=,])/+(?:run/+)?media/+[^/"'\n:]+`)

// Home writes every home folder in s, and every folder for a person's own
// drives, as "~".
func Home(s string) string {
	return ownMedia.ReplaceAllString(homeFolder.ReplaceAllString(s, "${1}~"), "${1}~")
}

// WithoutParameters drops the parameters of an rclone connection string, such
// as ":s3,access_key_id=X,secret_access_key=Y:bucket", which can hold a key.
// A plain path or a named remote comes back as it was.
func WithoutParameters(side string) string {
	comma := strings.IndexByte(side, ',')
	if comma < 0 {
		return side
	}
	name := strings.TrimPrefix(side[:comma], ":")
	if name == "" || strings.ContainsAny(name, `/\: `) {
		return side
	}
	end, open := parametersEnd(side, comma)
	switch {
	case end >= 0:
		return side[:comma] + side[end:]
	case open:
		// A quote that never closes leaves no telling where the secret ends.
		return side[:comma]
	}
	return side
}

// parametersEnd finds the colon that ends the parameters after s[comma], or
// -1, and tells whether a quote was left open. rclone takes a value as quoted
// only when the quote opens it, and a quote doubled inside stands for itself.
// A quoted value may hold a colon, so the colon that ends the parameters is
// the first one outside quotes.
func parametersEnd(s string, comma int) (end int, open bool) {
	var quote byte
	for i := comma + 1; i < len(s); i++ {
		c := s[i]
		switch {
		case quote != 0:
			if c != quote {
				continue
			}
			if i+1 < len(s) && s[i+1] == quote {
				i++
				continue
			}
			quote = 0
		case (c == '"' || c == '\'') && s[i-1] == '=':
			quote = c
		case c == ':':
			return i, false
		}
	}
	return -1, quote != 0
}

// parametersAt is where a connection string's parameters start inside free
// text: a backend or remote name, a comma and the first key, as in
// "sftp,host=" or "nas,pass=".
var parametersAt = regexp.MustCompile(`:?[\w.-]+,\w+=`)

// withoutParametersIn drops the parameters of every connection string in a
// text that does not quote them. Ones that no colon closes run to the end of
// their line.
func withoutParametersIn(text string) string {
	var out strings.Builder
	for {
		at := parametersAt.FindStringIndex(text)
		if at == nil {
			out.WriteString(text)
			return out.String()
		}
		comma := at[0] + strings.IndexByte(text[at[0]:], ',')
		lineEnd := len(text)
		if nl := strings.IndexByte(text[comma:], '\n'); nl >= 0 {
			lineEnd = comma + nl
		}
		end, _ := parametersEnd(text[:lineEnd], comma)
		if end < 0 {
			end = lineEnd
		}
		out.WriteString(text[:comma])
		text = text[end:]
	}
}
