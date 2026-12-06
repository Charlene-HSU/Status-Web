package api

import (
	"context"
	"encoding/json"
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

func TestPublicBoundary(t *testing.T) {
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
	public := app.Public()
	request := func(path string) *httptest.ResponseRecorder {
		r := httptest.NewRecorder()
		public.ServeHTTP(r, httptest.NewRequest("GET", path, nil))
		return r
	}
	if r := request("/api/v1/summary"); r.Code != 503 {
		t.Fatalf("empty snapshot: %d", r.Code)
	}
	now := time.Now().UTC()
	snap := model.EmptySnapshot()
	snap.GeneratedAt = now
	snap.Heartbeat = now
	snap.Nodes = []model.Node{{Name: "private-node"}}
	if err = db.SaveSnapshot(context.Background(), snap, nil); err != nil {
		t.Fatal(err)
	}
	if r := request("/api/v1/summary"); r.Code != 200 || !strings.Contains(r.Body.String(), `"overall":"unknown"`) || strings.Contains(r.Body.String(), "private-node") || strings.Contains(r.Body.String(), "example-web") {
		t.Fatalf("unexpected projection: %s", r.Body.String())
	}
	draft := model.InternalIncident{Incident: model.Incident{ID: "draft", AffectedServiceIDs: []string{"website"}}, Revision: 1}
	if err = db.PutIncident(context.Background(), draft, 0); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/v1/nodes", "/api/v1/incidents/draft"} {
		if r := request(path); r.Code != 404 {
			t.Errorf("%s: %d", path, r.Code)
		}
	}
	w := httptest.NewRecorder()
	app.Internal(&auth.Verifier{}).ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/nodes", nil))
	if w.Code != 401 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("internal request did not fail closed")
	}
}

func TestIncidentPublication(t *testing.T) {
	cfg, err := config.Load("../../../deploy/dev/services.yaml")
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Close()
	app := API{DB: db, Config: cfg, Origin: "http://127.0.0.1:5174"}
	internal := app.Internal(&auth.Verifier{Dev: true})
	call := func(handler http.Handler, method, path, body, origin string, code int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/"+path, strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != code {
			t.Fatalf("%s %s got %d: %s", method, path, res.Code, res.Body.String())
		}
		return res.Body.Bytes()
	}
	draft := `{"title":"Delivery delays","impact":"minor","affectedServiceIds":["website"],"published":false}`
	call(internal, "POST", "incidents", draft, "", 403)
	var created model.InternalIncident
	if err = json.Unmarshal(call(internal, "POST", "incidents", draft, app.Origin, 201), &created); err != nil {
		t.Fatal(err)
	}
	path := "incidents/" + created.ID
	call(app.Public(), "GET", path, "", "", 404)
	publish := strings.Replace(draft, `"published":false`, `"published":true,"revision":1`, 1)
	call(internal, "PATCH", path, publish, app.Origin, 200)
	call(internal, "PATCH", path, publish, app.Origin, 409)
	call(internal, "POST", path+"/updates", `{"body":"Recovered","state":"resolved","revision":2}`, app.Origin, 200)
	data := string(call(app.Public(), "GET", "incidents", "", "", 200))
	if !strings.Contains(data, "Recovered") || strings.Contains(data, "revision") || strings.Contains(data, "published") {
		t.Fatalf("unexpected history %s", data)
	}
}

func TestDiscoveredServicesReachThePublicSummary(t *testing.T) {
	cfg, err := config.Load("../../../deploy/dev/services.yaml")
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Close()
	ctx := context.Background()
	discover := func(name string, a map[string]string) config.Service {
		annotations := map[string]string{config.Prefix + "name": name, config.Prefix + "group": "web"}
		for k, v := range a {
			annotations[config.Prefix+k] = v
		}
		s, _, e := config.Discover("Deployment", "private-ns", strings.ToLower(name), map[string]string{config.EnabledLabel: "true"}, annotations)
		if e != nil {
			t.Fatal(e)
		}
		return s
	}
	if err = db.SaveDiscovered(ctx, []config.Service{
		discover("Blog", map[string]string{"url": "https://blog.example.com", "check": "http://blog.private-ns.svc.cluster.local"}),
		discover("Hidden", map[string]string{"public": "false"}),
		// A stored row that bypassed validation is still dropped on read.
		{ID: "evil", Group: "web", Name: model.Localized(`"Evil"`), Public: true, URL: "javascript:alert(1)", Workloads: []config.Workload{{Kind: "Deployment", Namespace: "x", Name: "y"}}},
	}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	snap := model.EmptySnapshot()
	snap.GeneratedAt, snap.Heartbeat = now, now
	if err = db.SaveSnapshot(ctx, snap, nil); err != nil {
		t.Fatal(err)
	}
	app := API{DB: db, Config: cfg, Origin: "http://127.0.0.1:5174"}
	r := httptest.NewRecorder()
	app.Public().ServeHTTP(r, httptest.NewRequest("GET", "/api/v1/summary", nil))
	body := r.Body.String()
	if r.Code != 200 || !strings.Contains(body, `"id":"blog"`) || !strings.Contains(body, `"url":"https://blog.example.com"`) {
		t.Fatalf("discovered service missing: %s", body)
	}
	for _, leak := range []string{"hidden", "evil", "javascript", "private-ns", "blog-check", "svc.cluster.local"} {
		if strings.Contains(body, leak) {
			t.Errorf("public summary contains %q: %s", leak, body)
		}
	}
	// Incidents may name discovered services.
	req := httptest.NewRequest("POST", "/api/v1/incidents", strings.NewReader(`{"title":"Slow","impact":"minor","affectedServiceIds":["blog"],"published":false}`))
	req.Header.Set("Origin", app.Origin)
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	app.Internal(&auth.Verifier{Dev: true}).ServeHTTP(w, req)
	if w.Code != 201 {
		t.Fatalf("incident on a discovered service: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	app.Internal(&auth.Verifier{Dev: true}).ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/services", nil))
	if !strings.Contains(w.Body.String(), `"discovered":true`) || !strings.Contains(w.Body.String(), `"id":"hidden"`) {
		t.Fatalf("internal services: %s", w.Body.String())
	}
}
