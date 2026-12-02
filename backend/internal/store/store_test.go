package store

import (
	"path/filepath"
	"testing"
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
