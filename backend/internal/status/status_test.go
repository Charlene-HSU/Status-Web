package status

import (
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

var now = time.Date(2026, 6, 1, 4, 0, 0, 0, time.UTC) // 12:00 in Taipei

func cfg() config.Config {
	return config.Config{
		Groups: []config.Group{
			{ID: "core", Name: model.Localized(`"Core"`)},
			{ID: "hidden", Name: model.Localized(`"Hidden"`)},
		},
		Services: []config.Service{
			{
				ID: "website", Group: "core", Name: model.Localized(`"Website"`), Public: true,
				Workloads: []config.Workload{{Kind: "Deployment", Namespace: "demo", Name: "website"}},
				Checks:    []config.Check{{ID: "website-http", IntervalSeconds: 30}},
			},
			{ID: "storage", Group: "core", Name: model.Localized(`"Storage"`), Public: true,
				Workloads: []config.Workload{{Kind: "StatefulSet", Namespace: "demo", Name: "minio"}}},
			{ID: "admin", Group: "hidden", Name: model.Localized(`"Admin"`), Public: false,
				Workloads: []config.Workload{{Kind: "Deployment", Namespace: "ops", Name: "admin"}}},
		},
	}
}

func snapshot(websiteState string, checkStatus model.Status, checkedAgo time.Duration) model.Snapshot {
	checked := now.Add(-checkedAgo)
	s := model.EmptySnapshot()
	s.GeneratedAt = now
	s.Heartbeat = now
	s.Workloads = []model.Workload{
		{Kind: "Deployment", Namespace: "demo", Name: "website", State: websiteState},
		{Kind: "StatefulSet", Namespace: "demo", Name: "minio", State: "Available"},
		{Kind: "Deployment", Namespace: "ops", Name: "admin", State: "CrashLoopBackOff"},
	}
	s.Checks = []model.Check{{ID: "website-http", Status: checkStatus, CheckedAt: &checked}}
	return s
}

func TestServiceStatusIsTheWorstComponent(t *testing.T) {
	website := cfg().Services[0]
	cases := []struct {
		name   string
		snap   model.Snapshot
		expect model.Status
	}{
		{"all healthy", snapshot("Available", model.Operational, 10*time.Second), model.Operational},
		{"workload progressing", snapshot("Progressing", model.Operational, 10*time.Second), model.Degraded},
		{"check failing", snapshot("Available", model.Major, 10*time.Second), model.Major},
		{"check older than two intervals", snapshot("Available", model.Operational, 61*time.Second), model.Unknown},
		{"workload missing", func() model.Snapshot {
			s := snapshot("Available", model.Operational, 0)
			s.Workloads = nil
			return s
		}(), model.Unknown},
		{"check never ran", func() model.Snapshot {
			s := snapshot("Available", model.Operational, 0)
			s.Checks[0].CheckedAt = nil
			return s
		}(), model.Unknown},
	}
	for _, c := range cases {
		if got := ServiceStatus(website, c.snap); got != c.expect {
			t.Errorf("%s: got %s, want %s", c.name, got, c.expect)
		}
	}
}

func incident(id, impact, state string, published bool, affected ...string) model.InternalIncident {
	i := model.InternalIncident{
		Incident: model.Incident{
			ID: id, Title: model.Localized(`"Title"`), Impact: impact, State: state,
			AffectedServiceIDs: affected, StartedAt: now.Add(-2 * time.Hour), Updates: []model.Update{},
		},
		Published: published,
		Revision:  1,
	}
	if i.Closed() {
		resolved := now.Add(-time.Hour)
		i.ResolvedAt = &resolved
	}
	return i
}

func TestPublicIncidentHidesDraftsAndPrivateServices(t *testing.T) {
	c := cfg()
	if _, ok := PublicIncident(incident("a", "minor", "investigating", false, "website"), c); ok {
		t.Fatal("drafts must never be public")
	}
	if _, ok := PublicIncident(incident("b", "minor", "investigating", true, "admin"), c); ok {
		t.Fatal("an incident affecting only private services must not be public")
	}
	out, ok := PublicIncident(incident("c", "minor", "investigating", true, "admin", "website", "gone"), c)
	if !ok || !slices.Equal(out.AffectedServiceIDs, []string{"website"}) {
		t.Fatalf("got %v, %v", out.AffectedServiceIDs, ok)
	}
}

func open(t *testing.T, snap model.Snapshot, incidents ...model.InternalIncident) *store.Store {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "status.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.DB.Close() })
	ctx := context.Background()
	if err = db.SaveSnapshot(ctx, snap, nil); err != nil {
		t.Fatal(err)
	}
	for _, i := range incidents {
		if err = db.PutIncident(ctx, i, 0); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func summary(t *testing.T, db *store.Store) model.Summary {
	t.Helper()
	out, err := Summary(context.Background(), db, cfg(), now)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestSummaryShowsOnlyPublicServicesAndGroups(t *testing.T) {
	out := summary(t, open(t, snapshot("Available", model.Operational, 0)))
	if len(out.Groups) != 1 || out.Groups[0].ID != "core" {
		t.Fatalf("groups: %+v", out.Groups)
	}
	ids := []string{}
	for _, s := range out.Groups[0].Services {
		ids = append(ids, s.ID)
		if len(s.Days) != 90 {
			t.Fatalf("%s has %d days", s.ID, len(s.Days))
		}
	}
	if !slices.Equal(ids, []string{"website", "storage"}) {
		t.Fatalf("services: %v", ids)
	}
	// The private service is crashing; it must not affect the public overall status.
	if out.Overall != model.Operational {
		t.Fatalf("overall: %s", out.Overall)
	}
	raw, _ := json.Marshal(out)
	for _, leak := range []string{"demo", "minio", "ops", "admin", "website-http"} {
		if strings.Contains(string(raw), `"`+leak+`"`) {
			t.Fatalf("public summary leaks %q: %s", leak, raw)
		}
	}
}

func TestSummaryOverallIsTheWorstPublicService(t *testing.T) {
	out := summary(t, open(t, snapshot("Available", model.Major, 0)))
	if out.Overall != model.Major || out.Groups[0].Services[1].Status != model.Operational {
		t.Fatalf("overall %s, storage %s", out.Overall, out.Groups[0].Services[1].Status)
	}
}

func TestSummaryIsUnknownWithoutPublicServices(t *testing.T) {
	db := open(t, snapshot("Available", model.Operational, 0))
	c := cfg()
	for i := range c.Services {
		c.Services[i].Public = false
	}
	out, err := Summary(context.Background(), db, c, now)
	if err != nil {
		t.Fatal(err)
	}
	if out.Overall != model.Unknown || len(out.Groups) != 0 {
		t.Fatalf("got %s with %d groups", out.Overall, len(out.Groups))
	}
}

func TestSummaryIncidents(t *testing.T) {
	maintenance := incident("maint", "maintenance", "scheduled", true, "storage")
	maintenance.ScheduledFor = &model.Schedule{Start: now.Add(24 * time.Hour), End: now.Add(26 * time.Hour)}
	db := open(t, snapshot("Available", model.Operational, 0),
		incident("draft", "critical", "investigating", false, "website"),
		incident("private", "critical", "investigating", true, "admin"),
		incident("resolved", "critical", "resolved", true, "website"),
		incident("open", "major", "identified", true, "website"),
		maintenance,
	)
	out := summary(t, db)
	if len(out.ActiveIncidents) != 1 || out.ActiveIncidents[0].ID != "open" {
		t.Fatalf("active: %+v", out.ActiveIncidents)
	}
	if len(out.Maintenance) != 1 || out.Maintenance[0].ID != "maint" {
		t.Fatalf("maintenance: %+v", out.Maintenance)
	}
	website, storage := out.Groups[0].Services[0], out.Groups[0].Services[1]
	if website.Status != model.Partial {
		t.Fatalf("an open major incident should make the service a partial outage, got %s", website.Status)
	}
	if storage.Status != model.Operational {
		t.Fatalf("scheduled maintenance must not change the status yet, got %s", storage.Status)
	}
	if out.Overall != model.Partial {
		t.Fatalf("overall: %s", out.Overall)
	}
	today := website.Days[89]
	if !slices.Contains(today.IncidentIDs, "open") || !slices.Contains(today.IncidentIDs, "resolved") {
		t.Fatalf("today's incidents: %v", today.IncidentIDs)
	}
	if slices.Contains(today.IncidentIDs, "draft") || slices.Contains(website.Days[88].IncidentIDs, "open") {
		t.Fatalf("incidents on the wrong days: %v / %v", today.IncidentIDs, website.Days[88].IncidentIDs)
	}
}

func TestImpactRaisesTheServiceStatus(t *testing.T) {
	cases := map[string]model.Status{"critical": model.Major, "major": model.Partial, "minor": model.Degraded}
	for impact, want := range cases {
		out := summary(t, open(t, snapshot("Available", model.Operational, 0), incident("x", impact, "monitoring", true, "website")))
		if got := out.Groups[0].Services[0].Status; got != want {
			t.Errorf("%s: got %s, want %s", impact, got, want)
		}
	}
	running := incident("m", "maintenance", "in_progress", true, "storage")
	running.ScheduledFor = &model.Schedule{Start: now.Add(-time.Hour), End: now.Add(time.Hour)}
	out := summary(t, open(t, snapshot("Available", model.Operational, 0), running))
	if got := out.Groups[0].Services[1].Status; got != model.Maintenance {
		t.Fatalf("maintenance in progress: got %s", got)
	}
	if out.Overall != model.Maintenance {
		t.Fatalf("overall: %s", out.Overall)
	}
}
