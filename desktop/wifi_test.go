package main

import (
	"context"
	"errors"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func TestEachOfTheMachinesConditionsCanHoldARun(t *testing.T) {
	_, store, _ := sandbox(t)
	fine := func(context.Context, job.Job) error { return nil }
	away := func(context.Context, job.Job) error { return job.HeldOtherWifi }
	if err := pausable(store, nil, fine, away)(context.Background(), job.Job{}); !errors.Is(err, job.HeldOtherWifi) {
		t.Errorf("the last condition was not asked: %v", err)
	}
	if err := pausable(store, nil, fine)(context.Background(), job.Job{}); err != nil {
		t.Errorf("nothing holds the job, yet it came to %v", err)
	}
}

// A machine without an adapter has no reader; on any other the question has to
// be answered.
func TestTheSystemAnswersAboutItsWifi(t *testing.T) {
	on := systemWifi()
	if on == nil {
		t.Skip("this machine has no wifi adapter")
	}
	now, err := on.Read()
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if now.Denied && now.Name != "" {
		t.Errorf("the system keeps %q back and names it", now.Name)
	}
}
