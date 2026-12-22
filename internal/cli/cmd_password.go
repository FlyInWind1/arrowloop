package cli

import (
	"bufio"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"golang.org/x/term"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// cmdHashPassword prints the value ARROWLOOP_PASSWORD_HASH wants. The password
// comes from standard input rather than a flag, so it never lands in a shell
// history or a process list. The hash is peppered with the key of the install
// whose configuration -config names, so it is made where that install runs.
func (o Options) cmdHashPassword(args []string) error {
	fset := flag.NewFlagSet("hash-password", flag.ExitOnError)
	configPath := fset.String("config", o.Config, "the configuration file of the install the password is for")
	fset.Usage = func() {
		fmt.Fprintln(fset.Output(), "usage: arrowloop hash-password [-config file], then type the password, or pipe it in on one line")
	}
	if err := fset.Parse(args); err != nil {
		return err
	}
	// A key drawn beside a configuration that does not exist would make a hash
	// no install accepts.
	if _, err := os.Stat(*configPath); err != nil {
		return fmt.Errorf("no configuration at %s, so this would hash under the wrong key: pass -config with the configuration of the install the password is for, /config/arrowloop.json in the container", *configPath)
	}
	box, err := o.box(*configPath)
	if err != nil {
		return err
	}

	plain, err := readPassword(os.Stdin, os.Stderr)
	if err != nil {
		return err
	}
	if strings.TrimSpace(plain) == "" {
		return errors.New("an empty password is the same as no password, which is what leaving the hash unset already does")
	}
	hash, err := security.HashPassword(box.Key(), plain)
	if err != nil {
		return err
	}
	fmt.Println(hash)
	return nil
}

// readPassword asks twice at a terminal, since a typo nobody saw would lock its
// author out.
func readPassword(in *os.File, prompt io.Writer) (string, error) {
	first, err := readSecret(in, prompt, "Password: ")
	if err != nil || !term.IsTerminal(int(in.Fd())) {
		return first, err
	}
	second, err := readSecret(in, prompt, "Again: ")
	if err != nil {
		return "", err
	}
	if first != second {
		return "", errors.New("the two passwords differ")
	}
	return first, nil
}

// readSecret asks without echo at a terminal, and otherwise takes the first
// line of the input.
func readSecret(in *os.File, prompt io.Writer, label string) (string, error) {
	fd := int(in.Fd())
	if !term.IsTerminal(fd) {
		line, err := bufio.NewReader(in).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	fmt.Fprint(prompt, label)
	b, err := term.ReadPassword(fd)
	fmt.Fprintln(prompt)
	return string(b), err
}
