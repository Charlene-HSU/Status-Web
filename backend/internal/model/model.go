package model

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// Localized is kept as JSON so the public projection can contain only a string or
// an explicitly validated language pair, never arbitrary configuration objects.
type Localized json.RawMessage

func (l Localized) MarshalJSON() ([]byte, error) {
	if len(l) == 0 {
		return []byte(`""`), nil
	}
	return l, nil
}
func (l *Localized) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		*l = append((*l)[:0], b...)
		return nil
	}
	var p map[string]string
	if err := json.Unmarshal(b, &p); err != nil {
		return err
	}
	if len(p) != 2 {
		return fmt.Errorf("expected en and zh-TW")
	}
	if _, ok := p["en"]; !ok {
		return fmt.Errorf("missing en")
	}
	if _, ok := p["zh-TW"]; !ok {
		return fmt.Errorf("missing zh-TW")
	}
	*l = append((*l)[:0], b...)
	return nil
}
func (l *Localized) UnmarshalYAML(unmarshal func(interface{}) error) error {
	var s string
	if unmarshal(&s) == nil {
		b, _ := json.Marshal(s)
		return l.UnmarshalJSON(b)
	}
	var p map[string]string
	if err := unmarshal(&p); err != nil {
		return err
	}
	b, err := json.Marshal(p)
	if err != nil {
		return err
	}
	return l.UnmarshalJSON(b)
}
func (l Localized) Nonempty() bool {
	var s string
	if json.Unmarshal(l, &s) == nil {
		return strings.TrimSpace(s) != ""
	}
	var p map[string]string
	_ = json.Unmarshal(l, &p)
	return strings.TrimSpace(p["en"]+p["zh-TW"]) != ""
}

type Status string

const (
	Operational Status = "operational"
	Degraded    Status = "degraded"
	Partial     Status = "partial_outage"
	Major       Status = "major_outage"
	Maintenance Status = "maintenance"
	Unknown     Status = "unknown"
)

var Order = []Status{Major, Partial, Degraded, Unknown, Maintenance, Operational}

func Rank(s Status) int {
	for i, v := range Order {
		if s == v {
			return i
		}
	}
	return 3
}
func Worst(values ...Status) Status {
	result := Operational
	if len(values) == 0 {
		return Unknown
	}
	for _, s := range values {
		if Rank(s) < Rank(result) {
			result = s
		}
	}
	return result
}
func K8sStatus(s string) Status {
	switch s {
	case "Ready", "Running", "Available":
		return Operational
	case "Progressing", "Pending", "Degraded":
		return Degraded
	case "NotReady", "CrashLoopBackOff", "Failed", "Unavailable":
		return Major
	default:
		return Unknown
	}
}

type Day struct {
	Date        string   `json:"date"`
	Uptime      *float64 `json:"uptime"`
	Worst       *Status  `json:"worst"`
	IncidentIDs []string `json:"incidentIds"`
}
type Service struct {
	ID          string    `json:"id"`
	Name        Localized `json:"name"`
	Description Localized `json:"description,omitempty"`
	URL         string    `json:"url,omitempty"`
	Status      Status    `json:"status"`
	Uptime90d   *float64  `json:"uptime90d"`
	Days        []Day     `json:"days"`
}
type Group struct {
	ID       string    `json:"id"`
	Name     Localized `json:"name"`
	Services []Service `json:"services"`
}
type Schedule struct {
	Start time.Time `json:"start"`
	End   time.Time `json:"end"`
}
type Update struct {
	At    time.Time `json:"at"`
	State string    `json:"state"`
	Body  Localized `json:"body"`
}
type Incident struct {
	ID                 string     `json:"id"`
	Title              Localized  `json:"title"`
	Impact             string     `json:"impact"`
	State              string     `json:"state"`
	AffectedServiceIDs []string   `json:"affectedServiceIds"`
	StartedAt          time.Time  `json:"startedAt"`
	ResolvedAt         *time.Time `json:"resolvedAt"`
	ScheduledFor       *Schedule  `json:"scheduledFor,omitempty"`
	Updates            []Update   `json:"updates"`
}
type InternalIncident struct {
	Incident
	Published bool `json:"published"`
	Revision  int  `json:"revision"`
}

func (i Incident) Closed() bool { return i.State == "resolved" || i.State == "completed" }

type Summary struct {
	GeneratedAt     time.Time  `json:"generatedAt"`
	Overall         Status     `json:"overall"`
	Groups          []Group    `json:"groups"`
	ActiveIncidents []Incident `json:"activeIncidents"`
	Maintenance     []Incident `json:"maintenance"`
}
type Condition struct {
	Type   string `json:"type"`
	Status string `json:"status"`
	Reason string `json:"reason"`
}
type Pod struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Node      string `json:"node"`
	Phase     string `json:"phase"`
	Restarts  int32  `json:"restarts"`
	Reason    string `json:"reason"`
}
type Node struct {
	Name           string      `json:"name"`
	State          string      `json:"state"`
	Roles          []string    `json:"roles"`
	KubeletVersion string      `json:"kubeletVersion"`
	CPUCapacity    int64       `json:"cpuCapacity"`
	MemoryCapacity int64       `json:"memoryCapacity"`
	CPUUsage       *int64      `json:"cpuUsage"`
	MemoryUsage    *int64      `json:"memoryUsage"`
	Conditions     []Condition `json:"conditions"`
	Pods           []Pod       `json:"pods"`
}
type Event struct {
	ID        string    `json:"id"`
	Type      string    `json:"type"`
	Namespace string    `json:"namespace"`
	Reason    string    `json:"reason"`
	Message   string    `json:"message"`
	Involved  string    `json:"involved"`
	At        time.Time `json:"at"`
	Count     int32     `json:"count"`
}
type Workload struct {
	Kind       string      `json:"kind"`
	Namespace  string      `json:"namespace"`
	Name       string      `json:"name"`
	Desired    int32       `json:"desired"`
	Ready      int32       `json:"ready"`
	Available  int32       `json:"available"`
	Restarts   int32       `json:"restarts"`
	Images     []string    `json:"images"`
	State      string      `json:"state"`
	Conditions []Condition `json:"conditions"`
	Pods       []Pod       `json:"pods"`
	Events     []Event     `json:"events"`
	ServiceIDs []string    `json:"serviceIds"`
}
type CheckPoint struct {
	At        time.Time `json:"at"`
	LatencyMS *float64  `json:"latencyMs"`
	Error     string    `json:"error"`
}
type Check struct {
	ID              string       `json:"id"`
	Name            Localized    `json:"name"`
	Target          string       `json:"target"`
	IntervalSeconds int          `json:"intervalSeconds"`
	Status          Status       `json:"status"`
	CheckedAt       *time.Time   `json:"checkedAt"`
	LatencyMS       *float64     `json:"latencyMs"`
	Error           string       `json:"error"`
	History         []CheckPoint `json:"history"`
	Days            []Day        `json:"days"`
}
type Snapshot struct {
	GeneratedAt time.Time  `json:"generatedAt"`
	Heartbeat   time.Time  `json:"heartbeat"`
	K3sVersion  string     `json:"k3sVersion"`
	Nodes       []Node     `json:"nodes"`
	Workloads   []Workload `json:"workloads"`
	Events      []Event    `json:"events"`
	Checks      []Check    `json:"checks"`
}

func EmptySnapshot() Snapshot {
	return Snapshot{Nodes: []Node{}, Workloads: []Workload{}, Events: []Event{}, Checks: []Check{}}
}
