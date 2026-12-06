package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/auth"
	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"github.com/Charlene-HSU/Status-Web/backend/internal/status"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

type API struct {
	DB     *store.Store
	Config config.Config
	Origin string
}

func jsonResponse(w http.ResponseWriter, code int, value interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, code int, reason string) {
	if code >= 400 {
		w.Header().Set("Cache-Control", "no-store")
	}
	jsonResponse(w, code, map[string]string{"error": reason})
}

// config returns services.yaml merged with the discovered services.
func (a *API) config(ctx context.Context) (config.Config, error) {
	return status.Effective(ctx, a.DB, a.Config)
}
func (a *API) Public() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/summary", func(w http.ResponseWriter, r *http.Request) {
		c, err := a.config(r.Context())
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		summary, err := status.Summary(r.Context(), a.DB, c, time.Now())
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if summary.GeneratedAt.IsZero() {
			fail(w, 503, "awaiting_collector")
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=30")
		jsonResponse(w, 200, summary)
	})
	mux.HandleFunc("GET /api/v1/incidents", func(w http.ResponseWriter, r *http.Request) {
		items, err := a.publicIncidents(r.Context())
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		closed := []model.Incident{}
		for _, i := range items {
			if i.Closed() {
				closed = append(closed, i)
			}
		}
		before := r.URL.Query().Get("before")
		start := 0
		if before != "" {
			found := false
			for i, item := range closed {
				if item.ID == before {
					start = i + 1
					found = true
					break
				}
			}
			if !found {
				fail(w, 400, "invalid_cursor")
				return
			}
		}
		end := min(start+20, len(closed))
		var next *string
		if end < len(closed) {
			id := closed[end-1].ID
			next = &id
		}
		w.Header().Set("Cache-Control", "public, max-age=60")
		jsonResponse(w, 200, map[string]interface{}{"items": closed[start:end], "next": next})
	})
	mux.HandleFunc("GET /api/v1/incidents/{id}", func(w http.ResponseWriter, r *http.Request) {
		i, err := a.DB.Incident(r.Context(), r.PathValue("id"))
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 404, "not_found")
			return
		}
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		c, err := a.config(r.Context())
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		p, ok := status.PublicIncident(i, c)
		if !ok {
			fail(w, 404, "not_found")
			return
		}
		if p.Closed() {
			w.Header().Set("Cache-Control", "public, max-age=300")
		} else {
			w.Header().Set("Cache-Control", "public, max-age=30")
		}
		jsonResponse(w, 200, p)
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if a.DB.Ping(r.Context()) != nil {
			fail(w, 503, "unavailable")
			return
		}
		jsonResponse(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "not_found") })
	return mux
}
func (a *API) publicIncidents(ctx context.Context) ([]model.Incident, error) {
	internal, err := a.DB.Incidents(ctx)
	if err != nil {
		return nil, err
	}
	c, err := a.config(ctx)
	if err != nil {
		return nil, err
	}
	items := []model.Incident{}
	for _, i := range internal {
		if p, ok := status.PublicIncident(i, c); ok {
			items = append(items, p)
		}
	}
	return items, nil
}
func (a *API) Internal(verifier *auth.Verifier) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/me", func(w http.ResponseWriter, r *http.Request) {
		jsonResponse(w, 200, map[string]string{"email": auth.User(r.Context()).Email})
	})
	mux.HandleFunc("GET /api/v1/overview", a.overview)
	for _, topic := range []string{"nodes", "workloads", "checks"} {
		mux.HandleFunc("GET /api/v1/"+topic, func(w http.ResponseWriter, r *http.Request) { a.resources(w, r, topic, false) })
		if topic == "workloads" {
			mux.HandleFunc("GET /api/v1/workloads/{kind}/{namespace}/{name}", func(w http.ResponseWriter, r *http.Request) { a.resources(w, r, topic, true) })
		} else {
			mux.HandleFunc("GET /api/v1/"+topic+"/{name}", func(w http.ResponseWriter, r *http.Request) { a.resources(w, r, topic, true) })
		}
	}
	mux.HandleFunc("GET /api/v1/events", a.events)
	mux.HandleFunc("GET /api/v1/services", a.services)
	mux.HandleFunc("GET /api/v1/incidents", func(w http.ResponseWriter, r *http.Request) {
		items, err := a.DB.Incidents(r.Context())
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		jsonResponse(w, 200, map[string]interface{}{"items": items, "next": nil})
	})
	mux.HandleFunc("GET /api/v1/incidents/{id}", func(w http.ResponseWriter, r *http.Request) {
		i, err := a.DB.Incident(r.Context(), r.PathValue("id"))
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 404, "not_found")
			return
		}
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		jsonResponse(w, 200, i)
	})
	mux.HandleFunc("POST /api/v1/incidents", a.writeIncident)
	mux.HandleFunc("PATCH /api/v1/incidents/{id}", a.writeIncident)
	mux.HandleFunc("POST /api/v1/incidents/{id}/updates", a.writeUpdate)
	mux.HandleFunc("GET /api/v1/stream", a.stream)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "not_found") })
	return verifier.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			if r.Header.Get("Origin") != a.Origin || !strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "application/json") {
				fail(w, 403, "origin_or_content_type")
				return
			}
		}
		mux.ServeHTTP(w, r)
	}))
}
func (a *API) overview(w http.ResponseWriter, r *http.Request) {
	snap, err := a.DB.Snapshot(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	out := map[string]interface{}{"generatedAt": nil, "heartbeat": nil, "k3sVersion": nil, "nodesReady": nil, "nodesTotal": nil, "workloadsHealthy": nil, "workloadsTotal": nil, "failingChecks": nil, "warningEvents": nil}
	if !snap.GeneratedAt.IsZero() {
		ready, healthy, failing, warnings := 0, 0, 0, 0
		for _, n := range snap.Nodes {
			if n.State == "Ready" {
				ready++
			}
		}
		for _, w := range snap.Workloads {
			if w.State == "Available" {
				healthy++
			}
		}
		for _, c := range snap.Checks {
			if c.Status != model.Operational {
				failing++
			}
		}
		for _, e := range snap.Events {
			if e.Type == "Warning" && e.At.After(time.Now().Add(-time.Hour)) {
				warnings++
			}
		}
		out = map[string]interface{}{"generatedAt": snap.GeneratedAt, "heartbeat": snap.Heartbeat, "k3sVersion": snap.K3sVersion, "nodesReady": ready, "nodesTotal": len(snap.Nodes), "workloadsHealthy": healthy, "workloadsTotal": len(snap.Workloads), "failingChecks": failing, "warningEvents": warnings}
	}
	jsonResponse(w, 200, out)
}
func (a *API) resources(w http.ResponseWriter, r *http.Request, topic string, detail bool) {
	snap, err := a.DB.Snapshot(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	name := r.PathValue("name")
	switch topic {
	case "nodes":
		if !detail {
			jsonResponse(w, 200, snap.Nodes)
			return
		}
		for _, n := range snap.Nodes {
			if n.Name == name {
				jsonResponse(w, 200, n)
				return
			}
		}
	case "workloads":
		items := []model.Workload{}
		for _, v := range snap.Workloads {
			if detail && v.Kind == r.PathValue("kind") && v.Namespace == r.PathValue("namespace") && v.Name == name {
				jsonResponse(w, 200, v)
				return
			}
			q := r.URL.Query()
			if (q.Get("namespace") == "" || q.Get("namespace") == v.Namespace) && (q.Get("kind") == "" || q.Get("kind") == v.Kind) && (q.Get("state") == "" || q.Get("state") == v.State) {
				items = append(items, v)
			}
		}
		if !detail {
			jsonResponse(w, 200, items)
			return
		}
	case "checks":
		items := []model.Check{}
		for _, v := range snap.Checks {
			if detail && v.ID != name {
				continue
			}
			v.History, err = a.DB.CheckHistory(r.Context(), v.ID)
			if err != nil {
				fail(w, 503, "unavailable")
				return
			}
			v.Days, _, err = a.DB.Days(r.Context(), "check:"+v.ID, time.Now())
			if err != nil {
				fail(w, 503, "unavailable")
				return
			}
			if detail {
				jsonResponse(w, 200, v)
				return
			}
			items = append(items, v)
		}
		if !detail {
			jsonResponse(w, 200, items)
			return
		}
	}
	fail(w, 404, "not_found")
}
func (a *API) events(w http.ResponseWriter, r *http.Request) {
	snap, err := a.DB.Snapshot(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	q := r.URL.Query()
	duration := time.Hour
	switch q.Get("since") {
	case "24h":
		duration = 24 * time.Hour
	case "7d":
		duration = 7 * 24 * time.Hour
	case "", "1h":
	default:
		fail(w, 400, "invalid_since")
		return
	}
	items := []model.Event{}
	for _, e := range snap.Events {
		if (q.Get("namespace") == "" || e.Namespace == q.Get("namespace")) && (q.Get("type") == "" || e.Type == q.Get("type")) && e.At.After(time.Now().Add(-duration)) {
			items = append(items, e)
		}
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].At.Equal(items[j].At) {
			return items[i].ID > items[j].ID
		}
		return items[i].At.After(items[j].At)
	})
	start := 0
	if before := q.Get("before"); before != "" {
		found := false
		for i, e := range items {
			if e.ID == before {
				start = i + 1
				found = true
				break
			}
		}
		if !found {
			fail(w, 400, "invalid_cursor")
			return
		}
	}
	end := min(start+100, len(items))
	var next *string
	if end < len(items) {
		v := items[end-1].ID
		next = &v
	}
	jsonResponse(w, 200, map[string]interface{}{"items": items[start:end], "next": next})
}
func (a *API) services(w http.ResponseWriter, r *http.Request) {
	c, err := a.config(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	summary, err := status.Summary(r.Context(), a.DB, c, time.Now())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	snap, err := a.DB.Snapshot(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	items := []interface{}{}
	for _, s := range c.Services {
		components := []string{}
		for _, w := range s.Workloads {
			components = append(components, w.Kind+"/"+w.Namespace+"/"+w.Name)
		}
		for _, c := range s.Checks {
			components = append(components, c.ID)
		}
		item := map[string]interface{}{"id": s.ID, "name": s.Name, "public": s.Public, "discovered": s.Discovered, "status": status.ServiceStatus(s, snap), "components": components}
		if s.URL != "" {
			item["url"] = s.URL
		}
		items = append(items, item)
	}
	jsonResponse(w, 200, map[string]interface{}{"summary": summary, "items": items})
}

type incidentInput struct {
	Title     model.Localized `json:"title"`
	Impact    string          `json:"impact"`
	Affected  []string        `json:"affectedServiceIds"`
	Schedule  *model.Schedule `json:"scheduledFor"`
	Published bool            `json:"published"`
	Revision  int             `json:"revision"`
}

func decode(w http.ResponseWriter, r *http.Request, out interface{}) error {
	r.Body = http.MaxBytesReader(w, r.Body, 100000)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return err
	}
	if d.Decode(&struct{}{}) != io.EOF {
		return errors.New("trailing JSON")
	}
	return nil
}
func (a *API) writeIncident(w http.ResponseWriter, r *http.Request) {
	var input incidentInput
	if decode(w, r, &input) != nil || !input.Title.Nonempty() || len(input.Title) > 4096 || len(input.Affected) == 0 || len(input.Affected) > 100 {
		fail(w, 400, "invalid_incident")
		return
	}
	switch input.Impact {
	case "minor", "major", "critical":
		if input.Schedule != nil {
			fail(w, 400, "invalid_schedule")
			return
		}
	case "maintenance":
		if input.Schedule == nil || input.Schedule.Start.IsZero() || !input.Schedule.End.After(input.Schedule.Start) {
			fail(w, 400, "invalid_schedule")
			return
		}
	default:
		fail(w, 400, "invalid_impact")
		return
	}
	c, err := a.config(r.Context())
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	for _, id := range input.Affected {
		if !c.HasService(id) {
			fail(w, 400, "invalid_service")
			return
		}
	}
	var i model.InternalIncident
	expected := 0
	code := 201
	if r.Method == "PATCH" {
		current, err := a.DB.Incident(r.Context(), r.PathValue("id"))
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 404, "not_found")
			return
		}
		if err != nil {
			fail(w, 503, "unavailable")
			return
		}
		if current.Revision != input.Revision {
			fail(w, 409, "revision_conflict")
			return
		}
		if (current.Impact == "maintenance") != (input.Impact == "maintenance") {
			fail(w, 400, "cannot_change_incident_type")
			return
		}
		i = current
		expected = current.Revision
		code = 200
	} else {
		if input.Published {
			fail(w, 400, "draft_required")
			return
		}
		var b [16]byte
		if _, err := rand.Read(b[:]); err != nil {
			fail(w, 500, "unavailable")
			return
		}
		i.ID = hex.EncodeToString(b[:])
		i.StartedAt = time.Now().UTC()
		i.Updates = []model.Update{}
		i.State = "investigating"
		if input.Impact == "maintenance" {
			i.State = "scheduled"
		}
	}
	i.Title = input.Title
	i.Impact = input.Impact
	i.AffectedServiceIDs = input.Affected
	i.ScheduledFor = input.Schedule
	i.Published = input.Published
	i.Revision = expected + 1
	if err := a.DB.PutIncident(r.Context(), i, expected); err != nil {
		if errors.Is(err, store.ErrConflict) {
			fail(w, 409, "revision_conflict")
		} else {
			fail(w, 503, "unavailable")
		}
		return
	}
	jsonResponse(w, code, i)
}
func (a *API) writeUpdate(w http.ResponseWriter, r *http.Request) {
	var input struct {
		State    string          `json:"state"`
		Body     model.Localized `json:"body"`
		Revision int             `json:"revision"`
	}
	if decode(w, r, &input) != nil || !input.Body.Nonempty() || len(input.Body) > 64000 {
		fail(w, 400, "invalid_update")
		return
	}
	i, err := a.DB.Incident(r.Context(), r.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "not_found")
		return
	}
	if err != nil {
		fail(w, 503, "unavailable")
		return
	}
	if input.Revision != i.Revision {
		fail(w, 409, "revision_conflict")
		return
	}
	allowed := map[string]bool{"investigating": true, "identified": true, "monitoring": true, "resolved": true}
	if i.Impact == "maintenance" {
		allowed = map[string]bool{"scheduled": true, "in_progress": true, "completed": true}
	}
	if !allowed[input.State] {
		fail(w, 400, "invalid_state")
		return
	}
	expected := i.Revision
	now := time.Now().UTC()
	i.State = input.State
	i.ResolvedAt = nil
	if i.Closed() {
		i.ResolvedAt = &now
	}
	i.Updates = append(i.Updates, model.Update{At: now, State: input.State, Body: input.Body})
	i.Revision++
	if err = a.DB.PutIncident(r.Context(), i, expected); err != nil {
		if errors.Is(err, store.ErrConflict) {
			fail(w, 409, "revision_conflict")
		} else {
			fail(w, 503, "unavailable")
		}
		return
	}
	jsonResponse(w, 200, i)
}

// streamTopics is the order hints are sent in; it matches the internal stream schema.
var streamTopics = []string{"overview", "nodes", "workloads", "checks", "events", "incidents"}

// fingerprints hashes the data behind each stream topic so the stream only sends
// an invalidation hint when that topic's data has actually changed.
func (a *API) fingerprints(ctx context.Context) (map[string][32]byte, error) {
	snap, err := a.DB.Snapshot(ctx)
	if err != nil {
		return nil, err
	}
	incidents, err := a.DB.Incidents(ctx)
	if err != nil {
		return nil, err
	}
	parts := map[string]interface{}{"overview": snap, "nodes": snap.Nodes, "workloads": snap.Workloads, "checks": snap.Checks, "events": snap.Events, "incidents": incidents}
	out := map[string][32]byte{}
	for topic, part := range parts {
		b, err := json.Marshal(part)
		if err != nil {
			return nil, err
		}
		out[topic] = sha256.Sum256(b)
	}
	return out, nil
}

// streamPoll is how often the stream compares fingerprints; a variable for tests.
var streamPoll = 5 * time.Second

func (a *API) stream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		fail(w, 500, "stream_unavailable")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("Cache-Control", "no-store")
	// The connection is re-verified by reconnecting; end it before the Access
	// assertion expires and at least once a minute.
	deadline := time.Now().Add(60 * time.Second)
	identity := auth.User(r.Context())
	if identity.Expires.Before(deadline) {
		deadline = identity.Expires
	}
	ticker := time.NewTicker(streamPoll)
	defer ticker.Stop()
	timer := time.NewTimer(time.Until(deadline))
	defer timer.Stop()
	write := func(frames string) bool {
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(5 * time.Second))
		if _, err := io.WriteString(w, frames); err != nil {
			return false
		}
		flusher.Flush()
		return true
	}
	// The client loads (or reloads) everything when it connects, so the first
	// fingerprints are a baseline, not a change. A comment confirms the connection.
	previous, _ := a.fingerprints(r.Context())
	if !write(": connected\n\n") {
		return
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case <-timer.C:
			// A planned close: the client reconnects at once without treating it as an outage.
			write("event: reconnect\ndata: {}\n\n")
			return
		case <-ticker.C:
			current, err := a.fingerprints(r.Context())
			if err != nil {
				continue
			}
			var frames strings.Builder
			for _, topic := range streamTopics {
				if previous == nil || current[topic] != previous[topic] {
					fmt.Fprintf(&frames, "data: {\"topic\":%s}\n\n", strconv.Quote(topic))
				}
			}
			previous = current
			if frames.Len() > 0 && !write(frames.String()) {
				return
			}
		}
	}
}
