package web

import (
	"context"
	"maps"
	"net"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// reportFiles is how many lines of the file log are searched for names.
const reportFiles = 20000

// aboutAFile are the log lines about a file whose name need not be in the file
// log.
var aboutAFile = regexp.MustCompile(`(?m)(: reading ).+( to its end for a checksum)|(: ).+( changed since the preview and)`)

// withoutFiles writes the name of every file a run failed on or left alone as
// "<file>". Those are the ones a log or an error speaks of, the log of rclone
// included. A name that is part of a job's name stays, or the lines would no
// longer say which job they belong to.
func (s *Server) withoutFiles(ctx context.Context, cfg *job.Config) func(string) string {
	touched, _ := s.History.Log(ctx, history.Filter{Kinds: []string{"skip", "error", "conflict"}, Limit: reportFiles})
	names := map[string]bool{}
	for _, t := range touched {
		inJobName := slices.ContainsFunc(cfg.Jobs, func(j job.Job) bool { return strings.Contains(j.Name, t.Path) })
		// A shorter name is part of too many words.
		if len(t.Path) < 4 || inJobName {
			continue
		}
		for _, name := range []string{t.Path, strings.ReplaceAll(t.Path, "/", `\`)} {
			quoted := strconv.Quote(name)
			names[name], names[quoted[1:len(quoted)-1]] = true, true
		}
	}
	// At one place in a text the replacer takes the first name that fits.
	longest := slices.SortedFunc(maps.Keys(names), func(a, b string) int { return len(b) - len(a) })
	pairs := make([]string, 0, 2*len(longest))
	for _, name := range longest {
		pairs = append(pairs, name, "<file>")
	}
	known := strings.NewReplacer(pairs...)
	return func(text string) string {
		return aboutAFile.ReplaceAllString(known.Replace(text), "$1$3<file>$2$4")
	}
}

// vpnServer finds the server in what the VPN says about a connection.
var vpnServer = regexp.MustCompile(`(?:connected through|no handshake with|vpn: reconnecting to|vpn: resolve) ([^\s,]+)`)

// withoutVPNServers writes the server of each VPN as "<vpn>", which for a VPN
// of one's own is an address at home.
func withoutVPNServers(text string) string {
	var pairs []string
	for _, m := range vpnServer.FindAllStringSubmatch(text, -1) {
		server := strings.TrimSuffix(m[1], ":")
		if host, _, err := net.SplitHostPort(server); err == nil {
			server = host
		}
		pairs = append(pairs, server, "<vpn>")
	}
	return strings.NewReplacer(pairs...).Replace(text)
}
