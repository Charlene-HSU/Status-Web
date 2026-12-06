package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	_ "modernc.org/sqlite"
)

var ErrConflict = errors.New("revision conflict")

type Store struct{ DB *sql.DB }

func Open(path string) (*Store, error) {
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return nil, err
		}
	}
	// Pragmas go in the DSN so every pooled connection gets them, not only the first.
	// busy_timeout matters because the collector and both APIs share one file.
	dsn := path
	if path != ":memory:" {
		dsn = "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{DB: db}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS samples (component TEXT NOT NULL, at INTEGER NOT NULL, span INTEGER NOT NULL, status TEXT NOT NULL, PRIMARY KEY(component,at));
 CREATE INDEX IF NOT EXISTS sample_time ON samples(at);
 CREATE TABLE IF NOT EXISTS incidents (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS check_history (id TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(id,at));
 CREATE TABLE IF NOT EXISTS discovered (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);`)
	if err != nil {
		db.Close()
		return nil, err
	}
	if path != ":memory:" {
		if err = os.Chmod(path, 0600); err != nil {
			db.Close()
			return nil, err
		}
	}
	return s, nil
}
func (s *Store) Snapshot(ctx context.Context) (model.Snapshot, error) {
	snap := model.EmptySnapshot()
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT body FROM snapshot WHERE id=1").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return snap, nil
	}
	if err != nil {
		return snap, err
	}
	err = json.Unmarshal(raw, &snap)
	return snap, err
}

// SaveDiscovered replaces the services the collector discovered from workload
// annotations, so the API roles (which have no Kubernetes access) can serve them.
func (s *Store) SaveDiscovered(ctx context.Context, services []config.Service) error {
	if services == nil {
		services = []config.Service{}
	}
	raw, err := json.Marshal(services)
	if err != nil {
		return err
	}
	_, err = s.DB.ExecContext(ctx, "INSERT INTO discovered(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body", raw)
	return err
}

// Discovered returns the services last saved by SaveDiscovered. They are
// unvalidated; callers pass them through config.Config.Merge.
func (s *Store) Discovered(ctx context.Context) ([]config.Service, error) {
	services := []config.Service{}
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT body FROM discovered WHERE id=1").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return services, nil
	}
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal(raw, &services)
	return services, err
}

type Sample struct {
	Component string
	At        time.Time
	Span      int
	Status    model.Status
}

func (s *Store) SaveSnapshot(ctx context.Context, snapshot model.Snapshot, samples []Sample) error {
	raw, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "INSERT INTO snapshot(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body", raw); err != nil {
		return err
	}
	for _, sample := range samples {
		if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO samples(component,at,span,status) VALUES(?,?,?,?)", sample.Component, sample.At.Unix(), sample.Span, sample.Status); err != nil {
			return err
		}
	}
	for _, check := range snapshot.Checks {
		if check.CheckedAt == nil {
			continue
		}
		point := model.CheckPoint{At: *check.CheckedAt, LatencyMS: check.LatencyMS, Error: check.Error}
		b, e := json.Marshal(point)
		if e != nil {
			return e
		}
		if _, e = tx.ExecContext(ctx, "INSERT OR IGNORE INTO check_history(id,at,body) VALUES(?,?,?)", check.ID, check.CheckedAt.Unix(), b); e != nil {
			return e
		}
	}
	cutoff := time.Now().AddDate(0, 0, -91).Unix()
	if _, err = tx.ExecContext(ctx, "DELETE FROM samples WHERE at < ?", cutoff); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM check_history WHERE at < ?", time.Now().Add(-24*time.Hour).Unix()); err != nil {
		return err
	}
	return tx.Commit()
}
func (s *Store) CheckHistory(ctx context.Context, id string) ([]model.CheckPoint, error) {
	result := []model.CheckPoint{}
	rows, err := s.DB.QueryContext(ctx, "SELECT body FROM check_history WHERE id=? ORDER BY at DESC LIMIT 120", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var p model.CheckPoint
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &p); err != nil {
			return nil, err
		}
		result = append(result, p)
	}
	for i, j := 0, len(result)-1; i < j; i, j = i+1, j-1 {
		result[i], result[j] = result[j], result[i]
	}
	return result, rows.Err()
}
func (s *Store) Incidents(ctx context.Context) ([]model.InternalIncident, error) {
	result := []model.InternalIncident{}
	rows, err := s.DB.QueryContext(ctx, "SELECT body FROM incidents ORDER BY started_at DESC, id DESC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var i model.InternalIncident
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &i); err != nil {
			return nil, err
		}
		result = append(result, i)
	}
	return result, rows.Err()
}
func (s *Store) Incident(ctx context.Context, id string) (model.InternalIncident, error) {
	var i model.InternalIncident
	var b []byte
	err := s.DB.QueryRowContext(ctx, "SELECT body FROM incidents WHERE id=?", id).Scan(&b)
	if err != nil {
		return i, err
	}
	err = json.Unmarshal(b, &i)
	return i, err
}
func (s *Store) PutIncident(ctx context.Context, i model.InternalIncident, expected int) error {
	raw, err := json.Marshal(i)
	if err != nil {
		return err
	}
	if expected == 0 {
		_, err = s.DB.ExecContext(ctx, "INSERT INTO incidents(id,started_at,revision,body) VALUES(?,?,?,?)", i.ID, i.StartedAt.Format(time.RFC3339Nano), i.Revision, raw)
		return err
	}
	r, err := s.DB.ExecContext(ctx, "UPDATE incidents SET revision=?,body=? WHERE id=? AND revision=?", i.Revision, raw, i.ID, expected)
	if err != nil {
		return err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrConflict
	}
	return nil
}

var taipei = time.FixedZone("Asia/Taipei", 8*3600)

func (s *Store) Days(ctx context.Context, component string, now time.Time) ([]model.Day, *float64, error) {
	today := now.In(taipei)
	midnight := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, taipei)
	first := midnight.AddDate(0, 0, -89)
	days := make([]model.Day, 90)
	total := make([]float64, 90)
	good := make([]float64, 90)
	for i := range days {
		days[i] = model.Day{Date: first.AddDate(0, 0, i).Format("2006-01-02"), IncidentIDs: []string{}}
	}
	rows, err := s.DB.QueryContext(ctx, "SELECT at,span,status FROM samples WHERE component=? AND at>=? ORDER BY at", component, first.Unix()-3600)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	type point struct {
		at     int64
		span   int
		status model.Status
	}
	points := []point{}
	for rows.Next() {
		var p point
		if err = rows.Scan(&p.at, &p.span, &p.status); err != nil {
			return nil, nil, err
		}
		points = append(points, p)
	}
	if err = rows.Err(); err != nil {
		return nil, nil, err
	}
	for j, p := range points {
		start := time.Unix(p.at, 0)
		end := start.Add(time.Duration(p.span) * time.Second)
		if j+1 < len(points) && points[j+1].at < end.Unix() {
			end = time.Unix(points[j+1].at, 0)
		}
		if end.After(now) {
			end = now
		}
		if start.Before(first) {
			start = first
		}
		for start.Before(end) {
			index := int(start.Sub(first) / (24 * time.Hour))
			if index < 0 || index >= 90 {
				break
			}
			boundary := first.AddDate(0, 0, index+1)
			stop := end
			if stop.After(boundary) {
				stop = boundary
			}
			span := stop.Sub(start).Seconds()
			total[index] += span
			if p.status == model.Operational || p.status == model.Maintenance {
				good[index] += span
			}
			if days[index].Worst == nil || model.Rank(p.status) < model.Rank(*days[index].Worst) {
				status := p.status
				days[index].Worst = &status
			}
			start = stop
		}
	}
	var t, g float64
	for i := range days {
		if total[i] > 0 {
			value := good[i] / total[i]
			days[i].Uptime = &value
			t += total[i]
			g += good[i]
		}
	}
	if t == 0 {
		return days, nil, nil
	}
	value := g / t
	return days, &value, nil
}
func (s *Store) Ping(ctx context.Context) error {
	if err := s.DB.PingContext(ctx); err != nil {
		return fmt.Errorf("database unavailable: %w", err)
	}
	return nil
}
