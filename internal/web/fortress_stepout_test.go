package web_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

type standing struct {
	Joined     bool `json:"joined"`
	SteppedOut bool `json:"steppedOut"`
	Members    []struct {
		ID  string `json:"id"`
		App string `json:"app"`
	} `json:"members"`
}

func (n *node) standing(t *testing.T) standing {
	t.Helper()
	var v standing
	n.get(t, "/api/fortress", &v)
	return v
}

func lists(v standing, id string) bool {
	return slices.ContainsFunc(v.Members, func(m struct {
		ID  string `json:"id"`
		App string `json:"app"`
	}) bool {
		return m.ID == id && m.App == "arrowloop"
	})
}

func (n *node) post(t *testing.T, path string) standing {
	t.Helper()
	status, body := n.send(t, http.MethodPost, path, "{}")
	if status != http.StatusOK {
		t.Fatalf("%s = %d %s", path, status, body)
	}
	var v standing
	if err := json.Unmarshal(body, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestPairedInstancesAreInTheFortressFromTheStart(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	_, bID := pair(t, a, b)

	eventually(t, "the paired instances to meet in the fortress", func() bool {
		v := a.standing(t)
		return v.Joined && lists(v, bID)
	})
}

func TestAnInstanceThatStepsOutStaysPairedAndLeavesTheList(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	aID, bID := pair(t, a, b)
	eventually(t, "the paired instances to meet in the fortress", func() bool { return lists(b.standing(t), aID) })

	if v := a.post(t, "/api/fortress/step-out"); v.Joined || !v.SteppedOut {
		t.Fatalf("after stepping out = %+v, want out and stepped out", v)
	}
	eventually(t, "the other instance to stop listing it", func() bool { return !lists(b.standing(t), aID) })
	eventually(t, "the pairing to go on on both sides", func() bool { return a.approvedIn(t, bID) && b.approvedIn(t, aID) })

	a.server.StopPairing()
	a.server.StartPairing()
	if v := a.standing(t); v.Joined || !v.SteppedOut {
		t.Errorf("after a restart = %+v, want still stepped out", v)
	}
}

func TestAnInstanceThatRejoinsIsListedAgain(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	aID, _ := pair(t, a, b)
	eventually(t, "the paired instances to meet in the fortress", func() bool { return lists(b.standing(t), aID) })
	a.post(t, "/api/fortress/step-out")
	eventually(t, "the other instance to stop listing it", func() bool { return !lists(b.standing(t), aID) })

	if v := a.post(t, "/api/fortress/rejoin"); !v.Joined || v.SteppedOut {
		t.Fatalf("after rejoining = %+v, want in", v)
	}
	eventually(t, "the other instance to list it again", func() bool { return lists(b.standing(t), aID) })

	a.server.StopPairing()
	a.server.StartPairing()
	if v := a.standing(t); !v.Joined || v.SteppedOut {
		t.Errorf("after a restart = %+v, want still in", v)
	}
}
