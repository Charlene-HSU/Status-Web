package config

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
)

// Prefix is the label and annotation namespace a workload uses to register itself
// as a logical service. The collector reads no other annotations.
const Prefix = "status.wowkfccc.link/"

// EnabledLabel opts a Deployment, StatefulSet or DaemonSet in to discovery.
const EnabledLabel = Prefix + "enabled"

var annotationKeys = map[string]bool{
	"id": true, "name": true, "name-zh-tw": true, "description": true, "description-zh-tw": true,
	"group": true, "public": true, "url": true, "check": true, "check-interval": true,
}

// Discover turns a workload's status.wowkfccc.link/ labels and annotations into a
// service definition. ok is false when the workload has not opted in. The result
// still has to pass Config.Merge, which checks groups, ids and targets.
func Discover(kind, namespace, name string, labels, annotations map[string]string) (s Service, ok bool, err error) {
	if labels[EnabledLabel] != "true" {
		return Service{}, false, nil
	}
	a := map[string]string{}
	for key, value := range annotations {
		if short, found := strings.CutPrefix(key, Prefix); found {
			if !annotationKeys[short] {
				return Service{}, true, fmt.Errorf("%s/%s/%s: unknown annotation %q", kind, namespace, name, key)
			}
			a[short] = strings.TrimSpace(value)
		}
	}
	where := kind + "/" + namespace + "/" + name
	s = Service{ID: name, Group: a["group"], Public: true, URL: a["url"], Discovered: true, Workloads: []Workload{{Kind: kind, Namespace: namespace, Name: name}}}
	if a["id"] != "" {
		s.ID = a["id"]
	}
	if a["name"] == "" {
		return s, true, fmt.Errorf("%s: the %sname annotation is required", where, Prefix)
	}
	if s.Group == "" {
		return s, true, fmt.Errorf("%s: the %sgroup annotation is required", where, Prefix)
	}
	if s.Name, err = localized(a["name"], a["name-zh-tw"]); err != nil {
		return s, true, err
	}
	if a["description"] != "" {
		if s.Description, err = localized(a["description"], a["description-zh-tw"]); err != nil {
			return s, true, err
		}
	}
	if v, found := a["public"]; found {
		if s.Public, err = strconv.ParseBool(v); err != nil {
			return s, true, fmt.Errorf("%s: %spublic must be true or false", where, Prefix)
		}
	}
	if target := a["check"]; target != "" {
		check := Check{ID: s.ID + "-check", Target: target, Type: "tcp"}
		if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
			check.Type = "http"
		}
		zh := ""
		if a["name-zh-tw"] != "" {
			zh = a["name-zh-tw"] + " 檢查"
		}
		if check.Name, err = localized(a["name"]+" check", zh); err != nil {
			return s, true, err
		}
		if v := a["check-interval"]; v != "" {
			if check.IntervalSeconds, err = strconv.Atoi(v); err != nil {
				return s, true, fmt.Errorf("%s: %scheck-interval must be a number of seconds", where, Prefix)
			}
		}
		s.Checks = []Check{check}
	}
	return s, true, nil
}

func localized(en, zh string) (model.Localized, error) {
	var b []byte
	if zh == "" {
		b, _ = json.Marshal(en)
	} else {
		b, _ = json.Marshal(map[string]string{"en": en, "zh-TW": zh})
	}
	var l model.Localized
	err := l.UnmarshalJSON(b)
	return l, err
}
