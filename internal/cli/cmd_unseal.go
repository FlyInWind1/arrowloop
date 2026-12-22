package cli

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

// cmdUnseal prints a file ArrowLoop keeps encrypted, the configuration unless
// another one is named. On a machine that does not open the key by itself it
// asks for the password.
func (o Options) cmdUnseal(args []string) error {
	fset := flag.NewFlagSet("unseal", flag.ExitOnError)
	configPath := fset.String("config", o.Config, "the configuration file of the install the file belongs to")
	fset.Usage = func() {
		fmt.Fprintln(fset.Output(), "usage: arrowloop unseal [-config file] [file], which prints the file as it reads without encryption")
		fset.PrintDefaults()
	}
	if err := fset.Parse(args); err != nil {
		return err
	}
	path := *configPath
	switch fset.NArg() {
	case 0:
	case 1:
		path = fset.Arg(0)
	default:
		return errors.New("name one file at a time")
	}
	if filepath.Ext(path) == ".db" {
		return fmt.Errorf("%s is a database, which has no text to print: arrowloop history shows what the runs did", path)
	}
	// Opening the key makes one where there is none.
	if _, err := os.Stat(*configPath); err != nil {
		return fmt.Errorf("read the configuration: %w", err)
	}

	box, err := o.openBox(*configPath)
	if err != nil {
		return err
	}
	if box.Locked() {
		secret, err := readSecret(os.Stdin, o.Stderr, "Password or recovery code: ")
		if err != nil {
			return err
		}
		err = box.Unlock(secret)
		if errors.Is(err, sealedkey.ErrWrong) {
			return errors.New("this is neither the password nor one of the recovery codes")
		}
		if err != nil {
			return err
		}
	}
	f, err := sealed.Open(path)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	_, err = io.Copy(o.Stdout, f)
	return err
}
