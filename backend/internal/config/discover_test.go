package config

import (
	"strings"
	"testing"
)

func enabled() map[string]string { return map[string]string{EnabledLabel: "true"} }

func TestDiscoverIgnoresWorkloadsThatDidNotOptIn(t *testing.T) {
	for _, labels := range []map[string]string{nil, {EnabledLabel: "false"}, {"app": "blog"}} {
		_, ok, err := Discover("Deployment", "web", "blog", labels, map[string]string{Prefix + "name": "Blog", Prefix + "group": "core"})
		if ok || err != nil {
			t.Fatalf("labels %v: ok=%v err=%v", labels, ok, err)
		}
	}
}

func TestDiscoverBuildsAService(t *testing.T) {
	s, ok, err := Discover("Deployment", "web", "blog", enabled(), map[string]string{
		Prefix + "name":              "Blog",
		Prefix + "name-zh-tw":        "部落格",
		Prefix + "description":       "Writing.",
		Prefix + "description-zh-tw": "文章。",
		Prefix + "group":             "core",
		Prefix + "url":               "https://blog.example.com",
		Prefix + "check":             "http://blog.web.svc/healthz",
		Prefix + "check-interval":    "60",
		"kubectl.kubernetes.io/last-applied-configuration": "{\"secret\":\"ignored\"}",
	})
	if !ok || err != nil {
		t.Fatalf("ok=%v err=%v", ok, err)
	}
	if s.ID != "blog" || s.Group != "core" || !s.Public || !s.Discovered || s.URL != "https://blog.example.com" {
		t.Fatalf("service: %+v", s)
	}
	if string(s.Name) != `{"en":"Blog","zh-TW":"部落格"}` || string(s.Description) != `{"en":"Writing.","zh-TW":"文章。"}` {
		t.Fatalf("names: %s %s", s.Name, s.Description)
	}
	if len(s.Workloads) != 1 || s.Workloads[0] != (Workload{Kind: "Deployment", Namespace: "web", Name: "blog"}) {
		t.Fatalf("workloads: %+v", s.Workloads)
	}
	if len(s.Checks) != 1 || s.Checks[0].ID != "blog-check" || s.Checks[0].Type != "http" || s.Checks[0].IntervalSeconds != 60 {
		t.Fatalf("checks: %+v", s.Checks)
	}
}

func TestDiscoverOptions(t *testing.T) {
	s, _, err := Discover("StatefulSet", "data", "db", enabled(), map[string]string{
		Prefix + "id": "database", Prefix + "name": "Database", Prefix + "group": "core",
		Prefix + "public": "false", Prefix + "check": "db.data:5432",
	})
	if err != nil {
		t.Fatal(err)
	}
	if s.ID != "database" || s.Public || string(s.Name) != `"Database"` || s.Checks[0].Type != "tcp" || s.Checks[0].ID != "database-check" {
		t.Fatalf("service: %+v", s)
	}
}

func TestDiscoverRejectsBadAnnotations(t *testing.T) {
	base := map[string]string{Prefix + "name": "Blog", Prefix + "group": "core", Prefix + "check": "blog:80"}
	cases := map[string][2]string{
		"missing name":   {"name", ""},
		"missing group":  {"group", ""},
		"bad public":     {"public", "yes please"},
		"bad interval":   {"check-interval", "soon"},
		"unknown option": {"secret", "x"},
	}
	for name, edit := range cases {
		t.Run(name, func(t *testing.T) {
			a := map[string]string{}
			for k, v := range base {
				a[k] = v
			}
			if edit[1] == "" {
				delete(a, Prefix+edit[0])
			} else {
				a[Prefix+edit[0]] = edit[1]
			}
			if _, ok, err := Discover("Deployment", "web", "blog", enabled(), a); !ok || err == nil {
				t.Fatalf("ok=%v err=%v", ok, err)
			}
		})
	}
}

func TestMergeKeepsServicesYAMLAuthoritative(t *testing.T) {
	c, err := Load(write(t, valid))
	if err != nil {
		t.Fatal(err)
	}
	discover := func(name string, extra map[string]string) Service {
		a := map[string]string{Prefix + "name": name, Prefix + "group": "core"}
		for k, v := range extra {
			a[Prefix+k] = v
		}
		s, _, e := Discover("Deployment", "web", name, enabled(), a)
		if e != nil {
			t.Fatal(e)
		}
		return s
	}
	merged, errs := c.Merge([]Service{
		discover("blog", map[string]string{"url": "https://blog.example.com", "check": "http://blog.web.svc"}),
		discover("website", nil), // id taken by services.yaml
		discover("shop", map[string]string{"id": "x", "group": "nope"}), // unknown group
		discover("wiki", map[string]string{"url": "http://wiki.example.com"}),
		discover("api", map[string]string{"id": "db-tcp", "check": "api:80"}), // ok: service ids and check ids differ
		discover("api2", map[string]string{"id": "db", "check": "api:80"}),
		discover("bad", map[string]string{"check": "http://user:pw@bad"}),
	})
	got := []string{}
	for _, s := range merged.Services {
		got = append(got, s.ID)
	}
	if strings.Join(got, ",") != "website,db,blog,db-tcp" {
		t.Fatalf("services: %v", got)
	}
	if len(errs) != 5 {
		t.Fatalf("errors: %v", errs)
	}
	if merged.Services[0].Discovered || !merged.Services[2].Discovered || merged.Services[2].Checks[0].TimeoutSeconds != 5 {
		t.Fatalf("flags or defaults: %+v", merged.Services[2])
	}
	if len(c.Services) != 2 {
		t.Fatal("Merge must not modify the base configuration")
	}
}

func TestServiceURL(t *testing.T) {
	for _, u := range []string{"https://wowkfccc.link", "https://blog.example.com/path"} {
		if !PublicURL(u) {
			t.Errorf("%s should be allowed", u)
		}
	}
	for _, u := range []string{"", "http://example.com", "javascript:alert(1)", "https://user@example.com", "//example.com", "https://"} {
		if PublicURL(u) {
			t.Errorf("%s should be rejected", u)
		}
	}
	if _, err := Load(write(t, strings.Replace(valid, "public: true\n", "public: true\n    url: http://example.com\n", 1))); err == nil {
		t.Fatal("a non-https url should fail to load")
	}
	c, err := Load(write(t, strings.Replace(valid, "public: true\n", "public: true\n    url: https://example.com\n", 1)))
	if err != nil || c.Services[0].URL != "https://example.com" {
		t.Fatalf("url: %v %+v", err, c.Services)
	}
}
