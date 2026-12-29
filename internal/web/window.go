package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"

	"github.com/junkerderprovinz/arrowloop/internal/autostart"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/flatpak"
	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

// capabilities says what this build can do, so the interface can leave out
// what does not apply instead of probing routes and reading a 404.
func (s *Server) capabilities(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		// Only the desktop shell has window settings.
		"window": s.Window != nil,
		// Whether this is a phone, which reports its battery and its network.
		"device": s.Deployment == "phone",
		// Whether this machine can tell which wifi it is on.
		"wifi": s.Wifi != nil,
		// Whether anyone can sign in here. The desktop window has no sign-in,
		// since nobody else reaches it.
		"security": s.SignIn != nil,
		// Whether ARROWLOOP_PASSWORD_HASH sets the password, which the
		// interface then neither changes nor resets.
		"passwordFromEnv": s.SignIn != nil && os.Getenv(PasswordHashEnv) != "",
		// Whether the app has a password without a sign-in.
		"ownPassword": s.Box != nil && s.ownPassword(),
		// Whether this instance can be paired with others.
		"pairing": s.Pairing != nil,
		// Whether jobs can go through the built-in VPN.
		"vpn":     s.VPN != nil,
		"version": boot.Version,
	})
}

// windowView is the window settings plus StartWithSystem, which is read from
// the operating system on every request rather than kept in window.json, so it
// cannot disagree with an entry removed elsewhere.
type windowView struct {
	deskset.Settings
	StartWithSystem bool `json:"startWithSystem"`

	// CanStartWithSystem says whether this system has an autostart mechanism
	// at all.
	CanStartWithSystem bool `json:"canStartWithSystem"`

	// UpdatesFromStore says the software centre keeps this copy current, as it
	// does a Flatpak, so the app leaves updating to it.
	UpdatesFromStore bool `json:"updatesFromStore"`

	// Zoom is the size of the main window's interface. Only writeZoom changes
	// it, so a settings page loaded before a Ctrl+Plus cannot undo it.
	Zoom float64 `json:"zoom"`

	// ShadowAlways lets the app copy files another program holds open without
	// asking for administrator rights each run. CanShadowAlways says whether
	// this copy offers it.
	ShadowAlways    bool `json:"shadowAlways"`
	CanShadowAlways bool `json:"canShadowAlways"`

	// CanHoldOnPower says whether NotOnBattery and NotOnMetered do anything on
	// this system.
	CanHoldOnPower bool `json:"canHoldOnPower"`
}

// ShadowSwitch is a setting the operating system keeps, which only an
// administrator may change, so Set asks Windows first and returns
// shadow.ErrDeclined when the person at the computer says no.
type ShadowSwitch interface {
	Enabled() (bool, error)
	Set(on bool) error
}

// shadowDeclined is the code a save answers with when Windows was refused
// the rights to change ShadowAlways.
const shadowDeclined = "shadow-declined"

// shadowOpenFolder is the code for a copy of the app that lies where others
// could swap it.
const shadowOpenFolder = "shadow-open-folder"

// autostartUnavailable is the code a save answers with when the desktop
// offers no way to change StartWithSystem.
const autostartUnavailable = "autostart-unavailable"

func (s *Server) view() (windowView, error) {
	on, err := autostart.Enabled()
	if err != nil {
		return windowView{}, fmt.Errorf("read the autostart entry: %w", err)
	}
	v := windowView{
		Settings:           s.Window.Get(),
		StartWithSystem:    on,
		CanStartWithSystem: autostart.Supported(),
		UpdatesFromStore:   flatpak.ID() != "",
		Zoom:               s.Window.Zoom(),
		CanHoldOnPower:     s.HoldsOnPower,
	}
	if s.Shadow != nil {
		v.CanShadowAlways = true
		if v.ShadowAlways, err = s.Shadow.Enabled(); err != nil {
			return windowView{}, fmt.Errorf("read the shadow copy setting: %w", err)
		}
	}
	return v, nil
}

func (s *Server) readWindow(w http.ResponseWriter, r *http.Request) {
	v, err := s.view()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) writeWindow(w http.ResponseWriter, r *http.Request) {
	var next struct {
		windowView
		// A page that does not send it leaves it alone, since a change asks
		// Windows for administrator rights.
		ShadowAlways *bool `json:"shadowAlways"`
	}
	if err := json.NewDecoder(r.Body).Decode(&next); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	if s.Shadow != nil && next.ShadowAlways != nil {
		was, err := s.Shadow.Enabled()
		if err != nil {
			writeError(w, http.StatusInternalServerError, fmt.Errorf("read the shadow copy setting: %w", err))
			return
		}
		if was != *next.ShadowAlways {
			if err := s.Shadow.Set(*next.ShadowAlways); errors.Is(err, shadow.ErrDeclined) {
				writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "code": shadowDeclined})
				return
			} else if errors.Is(err, shadow.ErrOpenFolder) {
				writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error(), "code": shadowOpenFolder})
				return
			} else if err != nil {
				writeError(w, http.StatusInternalServerError, fmt.Errorf("change the shadow copy setting: %w", err))
				return
			}
		}
	}

	// The autostart entry goes first, since it can fail on something outside
	// this program, and a failure then leaves everything unchanged.
	if autostart.Supported() {
		was, err := autostart.Enabled()
		if err != nil {
			writeError(w, http.StatusInternalServerError, fmt.Errorf("read the autostart entry: %w", err))
			return
		}
		if was != next.StartWithSystem {
			if err := autostart.Set(next.StartWithSystem); errors.Is(err, autostart.ErrUnavailable) {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error(), "code": autostartUnavailable})
				return
			} else if err != nil {
				writeError(w, http.StatusInternalServerError, fmt.Errorf("change the autostart entry: %w", err))
				return
			}
		}
	}

	if err := s.Window.Set(next.Settings); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}

	// Answered from the store and the system rather than the request, since
	// both correct what they cannot honour.
	s.readWindow(w, r)
}

// writePaused is the tray window's pause button. The desktop shell follows the
// store and stops what is running.
func (s *Server) writePaused(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Paused bool `json:"paused"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	if err := s.Window.SetPaused(req.Paused); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	s.readWindow(w, r)
}

// writeZoom sets the size of the main window's interface, which the desktop
// shell follows from the store.
func (s *Server) writeZoom(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Zoom float64 `json:"zoom"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	if err := s.Window.SetZoom(req.Zoom); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]float64{"zoom": s.Window.Zoom()})
}

// writeWords takes the tray's lines in the language the interface shows.
func (s *Server) writeWords(w http.ResponseWriter, r *http.Request) {
	var words deskset.Words
	if err := json.NewDecoder(r.Body).Decode(&words); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	if err := s.Window.SetWords(words); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, s.Window.Words())
}

// readAccent answers the desktop's accent colour, empty where it has none.
func (s *Server) readAccent(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"accent": s.SystemAccent()})
}

// openWindow brings the main window forward, for the tray window's button.
func (s *Server) openWindow(w http.ResponseWriter, r *http.Request) {
	s.OpenWindow()
	writeJSON(w, http.StatusOK, map[string]bool{"opened": true})
}

// Updates is what the desktop app does about a new version of itself.
type Updates interface {
	Status() UpdateStatus
	// Start puts the newest release in place now and restarts the program
	// into it. It returns at once; Status follows the update.
	Start()
	// Restart ends the program and starts the version in place.
	Restart()
}

// UpdateUnsigned is the FailedCode of a release without a valid signature.
const UpdateUnsigned = "unsigned"

// UpdateStatus is where the desktop app's own update stands.
type UpdateStatus struct {
	// Ready is the version in place for the next start.
	Ready string `json:"ready,omitempty"`
	// Busy is true while an update started by hand runs.
	Busy bool `json:"busy"`
	// Percent is how much of the download is in, or -1 while that is unknown.
	Percent int `json:"percent"`
	// Failed says why the last update started by hand did not happen.
	Failed string `json:"failed,omitempty"`
	// FailedCode names a reason the page says in the reader's language, or "".
	FailedCode string `json:"failedCode,omitempty"`
	// Current is true when the last update started by hand found no newer
	// release.
	Current bool `json:"current,omitempty"`
}

func (s *Server) readUpdate(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.Updates.Status())
}

func (s *Server) startUpdate(w http.ResponseWriter, r *http.Request) {
	s.Updates.Start()
	writeJSON(w, http.StatusAccepted, s.Updates.Status())
}

// restart answers before it ends the program, so the page hears it.
func (s *Server) restart(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusAccepted, map[string]bool{"restarting": true})
	go s.Updates.Restart()
}
