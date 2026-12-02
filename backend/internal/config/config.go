package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"regexp"
	"strings"

	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"gopkg.in/yaml.v3"
)

type Workload struct {
	Kind      string `yaml:"kind"`
	Namespace string `yaml:"namespace"`
	Name      string `yaml:"name"`
}
type Check struct {
	ID              string          `yaml:"id"`
	Name            model.Localized `yaml:"name"`
	Type            string          `yaml:"type"`
	Target          string          `yaml:"target"`
	IntervalSeconds int             `yaml:"intervalSeconds"`
	TimeoutSeconds  int             `yaml:"timeoutSeconds"`
	ExpectedStatus  int             `yaml:"expectedStatus"`
}
type Service struct {
	ID          string          `yaml:"id"`
	Group       string          `yaml:"group"`
	Name        model.Localized `yaml:"name"`
	Description model.Localized `yaml:"description"`
	Public      bool            `yaml:"public"`
	Workloads   []Workload      `yaml:"workloads"`
	Checks      []Check         `yaml:"checks"`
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
	ids := map[string]bool{}
	checks := map[string]bool{}
	for _, g := range c.Groups {
		if !ID.MatchString(g.ID) || groups[g.ID] || !g.Name.Nonempty() {
			return c, fmt.Errorf("invalid or duplicate group")
		}
		groups[g.ID] = true
	}
	for i := range c.Services {
		s := &c.Services[i]
		if !ID.MatchString(s.ID) || ids[s.ID] || !groups[s.Group] || !s.Name.Nonempty() {
			return c, fmt.Errorf("invalid service %q", s.ID)
		}
		ids[s.ID] = true
		if len(s.Workloads)+len(s.Checks) == 0 {
			return c, fmt.Errorf("service %q needs components", s.ID)
		}
		for _, w := range s.Workloads {
			if w.Namespace == "" || w.Name == "" || (w.Kind != "Deployment" && w.Kind != "StatefulSet" && w.Kind != "DaemonSet") {
				return c, fmt.Errorf("invalid workload")
			}
		}
		for j := range s.Checks {
			ch := &s.Checks[j]
			if !ID.MatchString(ch.ID) || checks[ch.ID] || !ch.Name.Nonempty() {
				return c, fmt.Errorf("invalid check")
			}
			checks[ch.ID] = true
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
				return c, fmt.Errorf("invalid check interval or timeout")
			}
			switch ch.Type {
			case "http":
				u, e := url.Parse(ch.Target)
				if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
					return c, fmt.Errorf("invalid HTTP target")
				}
			case "tcp":
				if _, _, e := net.SplitHostPort(ch.Target); e != nil {
					return c, e
				}
			default:
				return c, fmt.Errorf("invalid check type")
			}
		}
	}
	return c, nil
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
