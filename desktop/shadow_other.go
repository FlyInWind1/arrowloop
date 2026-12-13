//go:build !windows

package main

import (
	"errors"

	"github.com/junkerderprovinz/arrowloop/internal/shadow"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

var errNoShadowCopies = errors.New("shadow copies exist only on Windows")

func shadowTaker(func(string, ...any)) func() shadow.Taker { return nil }

func shadowSwitch(bool) web.ShadowSwitch { return nil }

func runShadowHelper(string, string) error { return errNoShadowCopies }

func setShadowAlways(string, string) error { return errNoShadowCopies }

func logBesideConfig(string) {}
