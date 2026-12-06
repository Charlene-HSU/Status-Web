package store

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
)

func TestPragmasApplyToEveryConnection(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "status.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.DB.Close()
	for round := range 2 {
		var timeout int
		var mode string
		if err := s.DB.QueryRow("PRAGMA busy_timeout").Scan(&timeout); err != nil {
			t.Fatal(err)
		}
		if err := s.DB.QueryRow("PRAGMA journal_mode").Scan(&mode); err != nil {
			t.Fatal(err)
		}
		if timeout != 5000 || mode != "wal" {
			t.Fatalf("round %d: busy_timeout=%d journal_mode=%s", round, timeout, mode)
		}
		// Drop the pooled connection so the next round runs on a fresh one.
		s.DB.SetMaxIdleConns(0)
		s.DB.SetMaxIdleConns(2)
	}
}

func TestDiscoveredRoundTrip(t *testing.T) {
	s, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.DB.Close()
	ctx := context.Background()
	if got, err := s.Discovered(ctx); err != nil || len(got) != 0 {
		t.Fatalf("empty: %v %v", got, err)
	}
	in := []config.Service{{ID: "blog", Group: "web", Name: model.Localized(`{"en":"Blog","zh-TW":"部落格"}`), Public: true, URL: "https://blog.example.com", Discovered: true,
		Workloads: []config.Workload{{Kind: "Deployment", Namespace: "web", Name: "blog"}}}}
	if err = s.SaveDiscovered(ctx, in); err != nil {
		t.Fatal(err)
	}
	got, err := s.Discovered(ctx)
	if err != nil || len(got) != 1 || got[0].URL != in[0].URL || string(got[0].Name) != string(in[0].Name) || !got[0].Discovered || got[0].Workloads[0] != in[0].Workloads[0] {
		t.Fatalf("round trip: %+v %v", got, err)
	}
	if err = s.SaveDiscovered(ctx, nil); err != nil {
		t.Fatal(err)
	}
	if got, _ = s.Discovered(ctx); len(got) != 0 {
		t.Fatalf("services that disappear must be removed: %+v", got)
	}
}
