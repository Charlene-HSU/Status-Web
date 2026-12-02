package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const valid = `
groups:
  - id: core
    name: { en: Core, zh-TW: 核心 }
services:
  - id: website
    group: core
    name: Website
    public: true
    workloads:
      - { kind: Deployment, namespace: demo, name: website }
    checks:
      - id: website-http
        name: Website HTTP
        type: http
        target: http://website.demo.svc.cluster.local
  - id: db
    group: core
    name: Database
    checks:
      - { id: db-tcp, name: Database TCP, type: tcp, target: "db.demo:5432", intervalSeconds: 60, timeoutSeconds: 10 }
`

func write(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "services.yaml")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestLoadAppliesCheckDefaults(t *testing.T) {
	c, err := Load(write(t, valid))
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Groups) != 1 || len(c.Services) != 2 {
		t.Fatalf("got %d groups, %d services", len(c.Groups), len(c.Services))
	}
	http := c.Services[0].Checks[0]
	if http.IntervalSeconds != 30 || http.TimeoutSeconds != 5 || http.ExpectedStatus != 200 {
		t.Fatalf("defaults not applied: %+v", http)
	}
	tcp := c.Services[1].Checks[0]
	if tcp.IntervalSeconds != 60 || tcp.TimeoutSeconds != 10 {
		t.Fatalf("explicit values overwritten: %+v", tcp)
	}
	if c.Services[1].Public {
		t.Fatal("services are private unless marked public")
	}
	if !c.HasService("db") || c.HasService("missing") {
		t.Fatal("HasService is wrong")
	}
}

func TestTheDevelopmentExampleLoads(t *testing.T) {
	if _, err := Load(filepath.Join("..", "..", "..", "deploy", "dev", "services.yaml")); err != nil {
		t.Fatal(err)
	}
}

func TestLoadRejectsInvalidConfiguration(t *testing.T) {
	cases := map[string][2]string{
		"unknown field":         {"public: true\n    workloads:", "public: true\n    secret: x\n    workloads:"},
		"bad group id":          {"- id: core\n", "- id: -core\n"},
		"duplicate service id":  {"- id: db\n", "- id: website\n"},
		"unknown group":         {"group: core\n    name: Database", "group: other\n    name: Database"},
		"empty name":            {"name: Website\n", "name: \"  \"\n"},
		"no components":         {"    checks:\n      - { id: db-tcp, name: Database TCP, type: tcp, target: \"db.demo:5432\", intervalSeconds: 60, timeoutSeconds: 10 }\n", ""},
		"bad workload kind":     {"kind: Deployment", "kind: Pod"},
		"missing namespace":     {"namespace: demo, ", "namespace: \"\", "},
		"duplicate check id":    {"id: db-tcp", "id: website-http"},
		"bad check type":        {"type: tcp", "type: icmp"},
		"interval too short":    {"intervalSeconds: 60", "intervalSeconds: 4"},
		"timeout over interval": {"timeoutSeconds: 10", "timeoutSeconds: 61"},
		"timeout too long":      {"intervalSeconds: 60, timeoutSeconds: 10", "intervalSeconds: 60, timeoutSeconds: 31"},
		"http target scheme":    {"http://website.demo", "ftp://website.demo"},
		"http target user":      {"http://website.demo", "http://user:pw@website.demo"},
		"http target host":      {"http://website.demo.svc.cluster.local", "/health"},
		"tcp target port":       {`"db.demo:5432"`, `"db.demo"`},
	}
	for name, edit := range cases {
		t.Run(name, func(t *testing.T) {
			if !strings.Contains(valid, edit[0]) {
				t.Fatalf("fixture does not contain %q", edit[0])
			}
			if _, err := Load(write(t, strings.Replace(valid, edit[0], edit[1], 1))); err == nil {
				t.Fatal("expected an error")
			}
		})
	}
}

func TestLoadReportsAMissingFile(t *testing.T) {
	if _, err := Load(filepath.Join(t.TempDir(), "missing.yaml")); err == nil {
		t.Fatal("expected an error")
	}
}

func TestTeamDomain(t *testing.T) {
	ok := map[string]string{
		"team.cloudflareaccess.com":           "https://team.cloudflareaccess.com",
		" https://team.cloudflareaccess.com/": "https://team.cloudflareaccess.com",
	}
	for in, want := range ok {
		if got, err := TeamDomain(in); err != nil || got != want {
			t.Errorf("TeamDomain(%q) = %q, %v", in, got, err)
		}
	}
	for _, in := range []string{
		"",
		"example.com",
		"team.cloudflareaccess.com.evil.example",
		"http://team.cloudflareaccess.com",
		"https://team.cloudflareaccess.com:8443",
		"https://team.cloudflareaccess.com/path",
		"https://team.cloudflareaccess.com?x=1",
		"https://user@team.cloudflareaccess.com",
		"https://team.cloudflareaccess.com#frag",
	} {
		if got, err := TeamDomain(in); err == nil {
			t.Errorf("TeamDomain(%q) = %q, want an error", in, got)
		}
	}
}
