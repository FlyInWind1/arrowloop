package web_test

import (
	"net/http"
	"net/http/cookiejar"
	"testing"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// Every check before the routes goes by the cleaned path, so a name that
// climbs out of its own segment would show them another address than the mux.
func TestANameThatClimbsReachesNoRoute(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	climbs := []string{
		"/%61pi/lists/x%2F..%2F..%2F..%2F..%2Fy",
		"/%61pi/remotes/nas%2F..%2F..%2F..%2F..%2Fy/about",
		"/api/lists/x%2F%2E%2E%2Fy",
	}
	c := h.srv.Client()
	for _, path := range climbs {
		if code, body := sendKey(t, c, h.srv, http.MethodGet, path, ""); code != http.StatusUnauthorized && code != http.StatusBadRequest {
			t.Errorf("%s answered %d %s before anyone signed in", path, code, body)
		}
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	c.Jar = jar
	if code, body := sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`, "Sec-Fetch-Site", "same-origin"); code != http.StatusOK {
		t.Fatalf("signing in answered %d %s", code, body)
	}
	for _, path := range climbs {
		if code, body := sendKey(t, c, h.srv, http.MethodGet, path, ""); code != http.StatusBadRequest {
			t.Errorf("%s answered %d %s", path, code, body)
		}
	}
	if code, body := sendKey(t, c, h.srv, http.MethodGet, "/api/lists/movies%2F..old", ""); code == http.StatusBadRequest {
		t.Errorf("a name with dots of its own answered %d %s", code, body)
	}
}

func TestAProgramsTokenOpensNoRouteThroughANameThatClimbs(t *testing.T) {
	t.Setenv(web.APITokenEnv, "a-token-for-other-programs")
	h := keyServer(t, keyPassword, testKey)
	code, body := sendKey(t, h.srv.Client(), h.srv, http.MethodGet, "/api/lists/x%2F..%2F..%2Fjobs", "", "X-ArrowLoop-Token", "a-token-for-other-programs")
	if code != http.StatusBadRequest {
		t.Errorf("the token opened another route with %d %s", code, body)
	}
}
