package model

import (
	"encoding/json"
	"testing"

	"gopkg.in/yaml.v3"
)

func TestLocalizedAcceptsAStringOrTheLanguagePair(t *testing.T) {
	for _, raw := range []string{`"Website"`, `{"en":"Website","zh-TW":"網站"}`, `{"en":"","zh-TW":"網站"}`} {
		var l Localized
		if err := json.Unmarshal([]byte(raw), &l); err != nil {
			t.Fatalf("%s: %v", raw, err)
		}
		out, _ := json.Marshal(l)
		if string(out) != raw {
			t.Fatalf("round trip %s became %s", raw, out)
		}
	}
}

func TestLocalizedRejectsOtherShapes(t *testing.T) {
	for _, raw := range []string{
		`{"en":"Website"}`,
		`{"en":"a","zh-TW":"b","ja":"c"}`,
		`{"en":"a","fr":"b"}`,
		`{"zh-TW":"b","de":"c"}`,
		`{"en":1,"zh-TW":"b"}`,
		`42`,
		`["en"]`,
	} {
		var l Localized
		if err := json.Unmarshal([]byte(raw), &l); err == nil {
			t.Fatalf("%s should be rejected", raw)
		}
	}
}

func TestLocalizedFromYAML(t *testing.T) {
	var v struct {
		A Localized `yaml:"a"`
		B Localized `yaml:"b"`
	}
	if err := yaml.Unmarshal([]byte("a: Website\nb: { en: Website, zh-TW: 網站 }\n"), &v); err != nil {
		t.Fatal(err)
	}
	if string(v.A) != `"Website"` || string(v.B) != `{"en":"Website","zh-TW":"網站"}` {
		t.Fatalf("got %s and %s", v.A, v.B)
	}
	if err := yaml.Unmarshal([]byte("a: { en: Website }\n"), &v); err == nil {
		t.Fatal("a single language map should be rejected")
	}
}

func TestLocalizedEmptyMarshalsAsEmptyString(t *testing.T) {
	out, err := json.Marshal(struct{ L Localized }{})
	if err != nil || string(out) != `{"L":""}` {
		t.Fatalf("got %s, %v", out, err)
	}
}

func TestNonempty(t *testing.T) {
	cases := map[string]bool{
		`"Website"`:                   true,
		`"  "`:                        false,
		`{"en":"","zh-TW":"網站"}`:      true,
		`{"en":" ","zh-TW":"\t"}`:     false,
		`{"en":"Website","zh-TW":""}`: true,
	}
	for raw, want := range cases {
		if got := Localized(raw).Nonempty(); got != want {
			t.Errorf("%s: got %v", raw, got)
		}
	}
}

func TestWorstFollowsTheSeverityOrder(t *testing.T) {
	cases := []struct {
		in   []Status
		want Status
	}{
		{nil, Unknown},
		{[]Status{Operational}, Operational},
		{[]Status{Operational, Maintenance}, Maintenance},
		{[]Status{Maintenance, Unknown}, Unknown},
		{[]Status{Unknown, Degraded}, Degraded},
		{[]Status{Degraded, Partial, Operational}, Partial},
		{[]Status{Partial, Major}, Major},
		{[]Status{Operational, "bogus"}, "bogus"},
	}
	for _, c := range cases {
		if got := Worst(c.in...); got != c.want {
			t.Errorf("Worst(%v) = %s, want %s", c.in, got, c.want)
		}
	}
	if Rank("bogus") != Rank(Unknown) {
		t.Error("an unrecognized status must rank like unknown")
	}
}

func TestK8sStatusMatchesTheSharedMapping(t *testing.T) {
	cases := map[string]Status{
		"Ready": Operational, "Running": Operational, "Available": Operational,
		"Progressing": Degraded, "Pending": Degraded, "Degraded": Degraded,
		"NotReady": Major, "CrashLoopBackOff": Major, "Failed": Major, "Unavailable": Major,
		"Unknown": Unknown, "": Unknown, "Succeeded": Unknown,
	}
	for state, want := range cases {
		if got := K8sStatus(state); got != want {
			t.Errorf("K8sStatus(%q) = %s, want %s", state, got, want)
		}
	}
}

func TestClosed(t *testing.T) {
	for state, want := range map[string]bool{"resolved": true, "completed": true, "monitoring": false, "scheduled": false, "in_progress": false} {
		if got := (Incident{State: state}).Closed(); got != want {
			t.Errorf("%s: got %v", state, got)
		}
	}
}
