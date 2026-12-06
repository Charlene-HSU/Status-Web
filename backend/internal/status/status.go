package status

import (
	"context"
	"time"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

func ServiceStatus(service config.Service, snapshot model.Snapshot) model.Status {
	statuses := []model.Status{}
	for _, w := range service.Workloads {
		value := model.Unknown
		for _, actual := range snapshot.Workloads {
			if actual.Kind == w.Kind && actual.Namespace == w.Namespace && actual.Name == w.Name {
				value = model.K8sStatus(actual.State)
			}
		}
		statuses = append(statuses, value)
	}
	for _, c := range service.Checks {
		value := model.Unknown
		for _, actual := range snapshot.Checks {
			if actual.ID == c.ID {
				value = actual.Status
				if actual.CheckedAt == nil || snapshot.GeneratedAt.Sub(*actual.CheckedAt) > time.Duration(c.IntervalSeconds*2)*time.Second {
					value = model.Unknown
				}
			}
		}
		statuses = append(statuses, value)
	}
	return model.Worst(statuses...)
}

// Effective is services.yaml plus the services the collector discovered from
// workload annotations. Discovered services are validated again here.
func Effective(ctx context.Context, db *store.Store, base config.Config) (config.Config, error) {
	discovered, err := db.Discovered(ctx)
	if err != nil {
		return base, err
	}
	c, _ := base.Merge(discovered)
	return c, nil
}
func PublicIncident(i model.InternalIncident, c config.Config) (model.Incident, bool) {
	if !i.Published {
		return model.Incident{}, false
	}
	out := i.Incident
	out.AffectedServiceIDs = []string{}
	for _, id := range i.AffectedServiceIDs {
		for _, s := range c.Services {
			if s.ID == id && s.Public {
				out.AffectedServiceIDs = append(out.AffectedServiceIDs, id)
			}
		}
	}
	return out, len(out.AffectedServiceIDs) > 0
}
func Summary(ctx context.Context, db *store.Store, c config.Config, now time.Time) (model.Summary, error) {
	snap, err := db.Snapshot(ctx)
	if err != nil {
		return model.Summary{}, err
	}
	incidents, err := db.Incidents(ctx)
	if err != nil {
		return model.Summary{}, err
	}
	out := model.Summary{GeneratedAt: snap.GeneratedAt, Overall: model.Unknown, Groups: []model.Group{}, ActiveIncidents: []model.Incident{}, Maintenance: []model.Incident{}}
	for _, i := range incidents {
		p, ok := PublicIncident(i, c)
		if !ok || i.Closed() {
			continue
		}
		if p.Impact == "maintenance" {
			out.Maintenance = append(out.Maintenance, p)
		} else {
			out.ActiveIncidents = append(out.ActiveIncidents, p)
		}
	}
	statuses := []model.Status{}
	for _, g := range c.Groups {
		group := model.Group{ID: g.ID, Name: g.Name, Services: []model.Service{}}
		for _, s := range c.Services {
			if !s.Public || s.Group != g.ID {
				continue
			}
			days, uptime, e := db.Days(ctx, "service:"+s.ID, now)
			if e != nil {
				return out, e
			}
			state := ServiceStatus(s, snap)
			for _, internal := range incidents {
				incident, ok := PublicIncident(internal, c)
				if !ok {
					continue
				}
				affects := false
				for _, id := range incident.AffectedServiceIDs {
					if id == s.ID {
						affects = true
					}
				}
				if !affects {
					continue
				}
				if !incident.Closed() {
					switch incident.Impact {
					case "critical":
						state = model.Worst(state, model.Major)
					case "major":
						state = model.Worst(state, model.Partial)
					case "minor":
						state = model.Worst(state, model.Degraded)
					case "maintenance":
						if incident.State == "in_progress" {
							state = model.Worst(state, model.Maintenance)
						}
					}
				}
				for j := range days {
					start, _ := time.ParseInLocation("2006-01-02", days[j].Date, time.FixedZone("Asia/Taipei", 8*3600))
					end := start.Add(24 * time.Hour)
					incidentStart := incident.StartedAt
					incidentEnd := incident.ResolvedAt
					if incident.ScheduledFor != nil {
						incidentStart = incident.ScheduledFor.Start
						incidentEnd = &incident.ScheduledFor.End
					}
					if incidentStart.Before(end) && (incidentEnd == nil || incidentEnd.After(start)) {
						days[j].IncidentIDs = append(days[j].IncidentIDs, incident.ID)
					}
				}
			}
			group.Services = append(group.Services, model.Service{ID: s.ID, Name: s.Name, Description: s.Description, URL: s.URL, Status: state, Uptime90d: uptime, Days: days})
			statuses = append(statuses, state)
		}
		if len(group.Services) > 0 {
			out.Groups = append(out.Groups, group)
		}
	}
	out.Overall = model.Worst(statuses...)
	return out, nil
}
