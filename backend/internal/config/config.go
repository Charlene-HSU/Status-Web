package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strings"

	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"gopkg.in/yaml.v3"
)

type Workload struct {
	Kind      string `yaml:"kind" json:"kind"`
	Namespace string `yaml:"namespace" json:"namespace"`
	Name      string `yaml:"name" json:"name"`
}
type Check struct {
	ID              string          `yaml:"id" json:"id"`
	Name            model.Localized `yaml:"name" json:"name"`
	Type            string          `yaml:"type" json:"type"`
	Target          string          `yaml:"target" json:"target"`
	IntervalSeconds int             `yaml:"intervalSeconds" json:"intervalSeconds"`
	TimeoutSeconds  int             `yaml:"timeoutSeconds" json:"timeoutSeconds"`
	ExpectedStatus  int             `yaml:"expectedStatus" json:"expectedStatus"`
}
type Service struct {
	ID          string          `yaml:"id" json:"id"`
	Group       string          `yaml:"group" json:"group"`
	Name        model.Localized `yaml:"name" json:"name"`
	Description model.Localized `yaml:"description" json:"description,omitempty"`
	Public      bool            `yaml:"public" json:"public"`
	// URL is the service's public website, shown as a link on the status page.
	URL       string     `yaml:"url" json:"url,omitempty"`
	Workloads []Workload `yaml:"workloads" json:"workloads"`
	Checks    []Check    `yaml:"checks" json:"checks"`
	// Discovered marks a service registered by workload annotations rather than
	// services.yaml. It is never read from YAML.
	Discovered bool `yaml:"-" json:"discovered"`
}
type Group struct {
	ID   string          `yaml:"id"`
	Name model.Localized `yaml:"name"`
}
type Config struct {
	Groups   []Group   `yaml:"groups"`
	Services []Service `yaml:"services"`
}

var ID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`)

func Load(path string) (Config, error) {
	f, err := os.Open(path)
	if err != nil {
		return Config{}, err
	}
	defer f.Close()
	var c Config
	d := yaml.NewDecoder(f)
	d.KnownFields(true)
	if err = d.Decode(&c); err != nil {
		return c, err
	}
	groups := map[string]bool{}
	for _, g := range c.Groups {
		if !ID.MatchString(g.ID) || groups[g.ID] || !g.Name.Nonempty() {
			return c, fmt.Errorf("invalid or duplicate group")
		}
		groups[g.ID] = true
	}
	ids := map[string]bool{}
	checks := map[string]bool{}
	for i := range c.Services {
		if err = c.validateService(&c.Services[i], ids, checks); err != nil {
			return c, err
		}
	}
	return c, nil
}

// validateService checks one service against the groups of c and the service and
// check ids already taken, fills check defaults, and records the new ids.
func (c Config) validateService(s *Service, ids, checks map[string]bool) error {
	if !ID.MatchString(s.ID) || ids[s.ID] || !c.hasGroup(s.Group) || !s.Name.Nonempty() {
		return fmt.Errorf("invalid service %q", s.ID)
	}
	if len(s.Workloads)+len(s.Checks) == 0 {
		return fmt.Errorf("service %q needs components", s.ID)
	}
	if s.URL != "" && !PublicURL(s.URL) {
		return fmt.Errorf("service %q: url must be an https:// address", s.ID)
	}
	for _, w := range s.Workloads {
		if w.Namespace == "" || w.Name == "" || (w.Kind != "Deployment" && w.Kind != "StatefulSet" && w.Kind != "DaemonSet") {
			return fmt.Errorf("invalid workload")
		}
	}
	seen := map[string]bool{}
	for j := range s.Checks {
		ch := &s.Checks[j]
		if !ID.MatchString(ch.ID) || checks[ch.ID] || seen[ch.ID] || !ch.Name.Nonempty() {
			return fmt.Errorf("invalid check")
		}
		seen[ch.ID] = true
		if ch.IntervalSeconds == 0 {
			ch.IntervalSeconds = 30
		}
		if ch.TimeoutSeconds == 0 {
			ch.TimeoutSeconds = 5
		}
		if ch.ExpectedStatus == 0 {
			ch.ExpectedStatus = 200
		}
		if ch.IntervalSeconds < 5 || ch.TimeoutSeconds < 1 || ch.TimeoutSeconds > 30 || ch.TimeoutSeconds > ch.IntervalSeconds {
			return fmt.Errorf("invalid check interval or timeout")
		}
		switch ch.Type {
		case "http":
			u, e := url.Parse(ch.Target)
			if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
				return fmt.Errorf("invalid HTTP target")
			}
		case "tcp":
			if _, _, e := net.SplitHostPort(ch.Target); e != nil {
				return e
			}
		default:
			return fmt.Errorf("invalid check type")
		}
	}
	ids[s.ID] = true
	for id := range seen {
		checks[id] = true
	}
	return nil
}
func (c Config) hasGroup(id string) bool {
	for _, g := range c.Groups {
		if g.ID == id {
			return true
		}
	}
	return false
}

// PublicURL reports whether v is safe to publish as a link: an absolute https://
// address with a host and no credentials.
func PublicURL(v string) bool {
	u, err := url.Parse(v)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && len(v) <= 2048
}

// Merge returns c with the discovered services appended. services.yaml always
// wins: a discovered service whose id or check ids are already taken, or that
// fails validation, is skipped and reported in the returned errors.
func (c Config) Merge(discovered []Service) (Config, []error) {
	out := Config{Groups: c.Groups, Services: append([]Service{}, c.Services...)}
	ids := map[string]bool{}
	checks := map[string]bool{}
	for _, s := range c.Services {
		ids[s.ID] = true
		for _, ch := range s.Checks {
			checks[ch.ID] = true
		}
	}
	sorted := append([]Service{}, discovered...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].ID < sorted[j].ID })
	var errs []error
	for _, s := range sorted {
		s.Workloads = append([]Workload{}, s.Workloads...)
		s.Checks = append([]Check{}, s.Checks...)
		s.Discovered = true
		if err := out.validateService(&s, ids, checks); err != nil {
			errs = append(errs, fmt.Errorf("discovered service %q skipped: %w", s.ID, err))
			continue
		}
		out.Services = append(out.Services, s)
	}
	return out, errs
}
func (c Config) HasService(id string) bool {
	for _, s := range c.Services {
		if s.ID == id {
			return true
		}
	}
	return false
}
func TeamDomain(v string) (string, error) {
	v = strings.TrimSuffix(strings.TrimSpace(v), "/")
	if !strings.HasPrefix(v, "https://") {
		v = "https://" + v
	}
	u, e := url.Parse(v)
	if e != nil || u.Hostname() == "" || !strings.HasSuffix(u.Hostname(), ".cloudflareaccess.com") || u.Port() != "" || u.Path != "" || u.RawQuery != "" || u.User != nil || u.Fragment != "" {
		return "", fmt.Errorf("invalid CF_ACCESS_TEAM_DOMAIN")
	}
	return u.Scheme + "://" + u.Host, nil
}
