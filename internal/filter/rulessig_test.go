package filter

import (
	"testing"
)

// The signature depends on the rule set, not on the order the patterns were
// written in. Two sets with the same rules in a different order must compare
// equal as strings, so an unchanged rule set never forces a rescan.
func TestRulesSigSortsPatternsForDeterminism(t *testing.T) {
	a, err := New([]string{"*.tmp", "*.part"})
	if err != nil {
		t.Fatal(err)
	}
	a, err = a.Only([]string{"*.jpg", "*.png"})
	if err != nil {
		t.Fatal(err)
	}

	b, err := New([]string{"*.part", "*.tmp"})
	if err != nil {
		t.Fatal(err)
	}
	b, err = b.Only([]string{"*.png", "*.jpg"})
	if err != nil {
		t.Fatal(err)
	}

	if got, want := a.RulesSig("DCIM"), b.RulesSig("DCIM"); got != want {
		t.Fatalf("same rules in a different order gave %q and %q", got, want)
	}
}

// A rooted include that cannot reach a directory is left out of that
// directory's signature, so editing it does not invalidate an unrelated tree.
func TestRulesSigFiltersPatternsByReach(t *testing.T) {
	s, err := New(nil)
	if err != nil {
		t.Fatal(err)
	}
	s, err = s.Only([]string{"/DCIM/**"})
	if err != nil {
		t.Fatal(err)
	}

	sigDCIM := s.RulesSig("DCIM")
	sigPictures := s.RulesSig("Pictures")
	if sigDCIM == sigPictures {
		t.Fatalf("a rooted include reached both DCIM and Pictures: %q", sigDCIM)
	}
	if want := `{"include":["/DCIM/**"],"exclude":[]}`; sigDCIM != want {
		t.Fatalf("DCIM signature = %q, want %q", sigDCIM, want)
	}
	if want := `{"include":[],"exclude":[]}`; sigPictures != want {
		t.Fatalf("Pictures signature = %q, want %q", sigPictures, want)
	}
}

// Widening an include changes the signature even though no exclude did, which
// is what lets a newly included file be discovered under an unchanged etag.
func TestRulesSigChangesWhenIncludeChanges(t *testing.T) {
	jpg, err := New(nil)
	if err != nil {
		t.Fatal(err)
	}
	jpg, err = jpg.Only([]string{"*.jpg"})
	if err != nil {
		t.Fatal(err)
	}
	png, err := New(nil)
	if err != nil {
		t.Fatal(err)
	}
	png, err = png.Only([]string{"*.png"})
	if err != nil {
		t.Fatal(err)
	}

	if jpg.RulesSig("DCIM") == png.RulesSig("DCIM") {
		t.Fatalf("changing include from *.jpg to *.png left the signature unchanged")
	}
}

// With no rules at all the two arrays are empty, still encoded as [] so the
// signature stays byte-stable across runs.
func TestRulesSigEmptyIsStable(t *testing.T) {
	s, err := New(nil)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := s.RulesSig("DCIM"), `{"include":[],"exclude":[]}`; got != want {
		t.Fatalf("empty signature = %q, want %q", got, want)
	}
}
