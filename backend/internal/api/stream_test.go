package api

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/auth"
	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

func TestStreamSendsOnlyChangedTopics(t *testing.T) {
	streamPoll = 20 * time.Millisecond
	defer func() { streamPoll = 5 * time.Second }()
	cfg, err := config.Load("../../../deploy/dev/services.yaml")
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Close()
	app := API{DB: db, Config: cfg}
	server := httptest.NewServer(app.Internal(&auth.Verifier{Dev: true}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/api/v1/stream", nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	lines := bufio.NewScanner(res.Body)
	next := func() string {
		for lines.Scan() {
			if line := lines.Text(); line != "" {
				return line
			}
		}
		t.Fatalf("stream ended: %v", lines.Err())
		return ""
	}
	if line := next(); line != ": connected" {
		t.Fatalf("first frame %q", line)
	}
	// Unchanged data produces no hints; the first hint must be the incident change.
	time.Sleep(100 * time.Millisecond)
	incident := model.InternalIncident{Incident: model.Incident{ID: "abc", Title: model.Localized(`"Outage"`), Impact: "minor", State: "investigating", AffectedServiceIDs: []string{"website"}, StartedAt: time.Now().UTC(), Updates: []model.Update{}}, Revision: 1}
	if err := db.PutIncident(ctx, incident, 0); err != nil {
		t.Fatal(err)
	}
	if line := next(); !strings.Contains(line, `"incidents"`) {
		t.Fatalf("expected incidents hint, got %q", line)
	}
}
