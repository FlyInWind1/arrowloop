package cli

import (
	"cmp"
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/junkerderprovinz/arrowloop/internal/hostname"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// containerConfig is where the image keeps the configuration. A command run in
// the container starts in another folder, so its own default finds nothing.
const containerConfig = "/config/arrowloop.json"

// cmdAllowHost lets the interface answer under one more host name, for an
// install people reach through a proxy alone and so under no name that works
// by itself. A running engine reads the list again when the file changed.
func (o Options) cmdAllowHost(args []string) error {
	fset := flag.NewFlagSet("allow-host", flag.ExitOnError)
	configPath := fset.String("config", "", "the configuration file of the install, "+o.Config+" here or "+containerConfig+" when it is not given")
	fset.Usage = func() {
		fmt.Fprintln(fset.Output(), "usage: arrowloop allow-host [-config file] <name>, such as files.example.com")
		fset.PrintDefaults()
	}
	if err := fset.Parse(args); err != nil {
		return err
	}
	if fset.NArg() != 1 {
		return errors.New("name exactly one host, such as files.example.com")
	}
	name, err := hostname.Clean(fset.Arg(0))
	if err != nil {
		return err
	}
	if hostname.AtThisMachine(name) {
		_, err := fmt.Fprintf(o.Stdout, "%s works without being allowed\n", name)
		return err
	}
	path := cmp.Or(*configPath, o.Config)
	if _, err := os.Stat(path); err != nil && *configPath == "" {
		path = containerConfig
	}
	// Opens the key, since the file is encrypted while a password is set.
	if _, err := o.box(path); err != nil {
		return err
	}
	cfg, err := job.Load(path)
	if err != nil {
		return err
	}
	if _, err := cfg.AllowHost(name); err != nil {
		return err
	}
	_, err = fmt.Fprintf(o.Stdout, "ArrowLoop answers under %s\n", name)
	return err
}
