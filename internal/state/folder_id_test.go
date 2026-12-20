package state

import (
	"context"
	"reflect"
	"testing"
)

// A full replace leaves exactly the rows it was given, so a directory dropped
// from the run cannot survive from an earlier table.
func TestFolderIDReplaceLeavesNoStaleRows(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()

	first := []FolderID{
		{Path: "Pictures", LeftID: "etag-a", RightID: "etag-a", RulesSig: `{"include":[],"exclude":[]}`},
		{Path: "Pictures/old", LeftID: "etag-b", RightID: "etag-b", RulesSig: `{"include":[],"exclude":[]}`},
	}
	if err := db.ReplaceFolderIDs(ctx, first); err != nil {
		t.Fatalf("first replace: %v", err)
	}

	second := []FolderID{
		{Path: "Pictures", LeftID: "etag-c", RightID: "etag-c", RulesSig: `{"include":["*.png"],"exclude":[]}`},
	}
	if err := db.ReplaceFolderIDs(ctx, second); err != nil {
		t.Fatalf("second replace: %v", err)
	}

	got, err := db.AllFolderIDs(ctx)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	want := map[string]FolderID{"Pictures": second[0]}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("after replace got %v, want %v", got, want)
	}
}

// Replacing with no rows clears the table, which is how a none-includes run
// resets the records a normal run left behind.
func TestFolderIDReplaceWithNothingClearsTheTable(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()

	if err := db.ReplaceFolderIDs(ctx, []FolderID{{Path: "DCIM", LeftID: "x", RightID: "x"}}); err != nil {
		t.Fatalf("seed: %v", err)
	}
	if err := db.ReplaceFolderIDs(ctx, nil); err != nil {
		t.Fatalf("clear: %v", err)
	}
	got, err := db.AllFolderIDs(ctx)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("after clear got %d rows, want 0", len(got))
	}
}
