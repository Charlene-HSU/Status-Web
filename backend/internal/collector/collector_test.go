package collector

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
)

func httpCheck(target string) config.Check {
	return config.Check{ID: "web", Type: "http", Target: target, IntervalSeconds: 5, TimeoutSeconds: 1, ExpectedStatus: 200}
}

func TestProbeHTTP(t *testing.T) {
	var agent string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		agent = r.UserAgent()
		switch r.URL.Path {
		case "/ok":
		case "/redirect":
			http.Redirect(w, r, "/ok", http.StatusFound)
		case "/slow":
			time.Sleep(1500 * time.Millisecond)
		default:
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	defer server.Close()

	latency, err := Probe(context.Background(), httpCheck(server.URL+"/ok"))
	if err != nil || latency == nil || *latency < 0 {
		t.Fatalf("ok: %v, %v", latency, err)
	}
	if agent != "status-web-check" {
		t.Fatalf("user agent %q", agent)
	}
	if _, err = Probe(context.Background(), httpCheck(server.URL+"/fail")); err == nil || !strings.Contains(err.Error(), "500") {
		t.Fatalf("500 should fail with the status, got %v", err)
	}
	if _, err = Probe(context.Background(), httpCheck(server.URL+"/redirect")); err == nil || !strings.Contains(err.Error(), "302") {
		t.Fatalf("redirects must not be followed, got %v", err)
	}
	redirect := httpCheck(server.URL + "/redirect")
	redirect.ExpectedStatus = http.StatusFound
	if _, err = Probe(context.Background(), redirect); err != nil {
		t.Fatalf("an expected redirect status should pass: %v", err)
	}
	if latency, err = Probe(context.Background(), httpCheck(server.URL+"/slow")); err == nil || latency != nil {
		t.Fatalf("the timeout should fail the probe, got %v", err)
	}
}

func TestProbeTCP(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		for {
			c, e := listener.Accept()
			if e != nil {
				return
			}
			c.Close()
		}
	}()
	address := listener.Addr().String()
	check := config.Check{Type: "tcp", Target: address, TimeoutSeconds: 1}
	if _, err = Probe(context.Background(), check); err != nil {
		t.Fatalf("open port: %v", err)
	}
	listener.Close()
	if _, err = Probe(context.Background(), check); err == nil {
		t.Fatal("a closed port should fail")
	}
}

func TestRunCheckRecordsResults(t *testing.T) {
	healthy := true
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if !healthy {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	defer server.Close()
	run := func() model.Check {
		c := &Collector{checks: map[string]model.Check{"web": {ID: "web", Status: model.Unknown}}}
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() {
			c.runCheck(ctx, httpCheck(server.URL))
			close(done)
		}()
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			c.mu.Lock()
			checked := c.checks["web"].CheckedAt != nil
			c.mu.Unlock()
			if checked {
				break
			}
			time.Sleep(10 * time.Millisecond)
		}
		cancel()
		<-done
		return c.checks["web"]
	}
	ok := run()
	if ok.Status != model.Operational || ok.Error != "" || ok.LatencyMS == nil || ok.CheckedAt == nil {
		t.Fatalf("healthy: %+v", ok)
	}
	healthy = false
	failed := run()
	if failed.Status != model.Major || !strings.Contains(failed.Error, "503") || failed.LatencyMS != nil {
		t.Fatalf("failing: %+v", failed)
	}
}

func TestProjectPodReportsRestartsAndTheReason(t *testing.T) {
	pod := &corev1.Pod{
		ObjectMeta: metav1.ObjectMeta{Name: "website-1", Namespace: "demo"},
		Spec:       corev1.PodSpec{NodeName: "worker-1"},
		Status: corev1.PodStatus{
			Phase: corev1.PodRunning,
			InitContainerStatuses: []corev1.ContainerStatus{
				{RestartCount: 1},
			},
			ContainerStatuses: []corev1.ContainerStatus{
				{RestartCount: 3, State: corev1.ContainerState{Waiting: &corev1.ContainerStateWaiting{Reason: "CrashLoopBackOff"}}},
			},
		},
	}
	got := projectPod(pod)
	want := model.Pod{Name: "website-1", Namespace: "demo", Node: "worker-1", Phase: "Running", Restarts: 4, Reason: "CrashLoopBackOff"}
	if got != want {
		t.Fatalf("got %+v", got)
	}

	pod.Status.ContainerStatuses = []corev1.ContainerStatus{{
		LastTerminationState: corev1.ContainerState{Terminated: &corev1.ContainerStateTerminated{Reason: "OOMKilled"}},
	}}
	if reason := projectPod(pod).Reason; reason != "OOMKilled" {
		t.Fatalf("last termination reason: %q", reason)
	}
}

func TestSyncChecksFollowsDiscoveredServices(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer server.Close()
	c := &Collector{checks: map[string]model.Check{}, running: map[string]runningCheck{}}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	service := func(checks ...config.Check) config.Config {
		return config.Config{Services: []config.Service{{ID: "blog", Checks: checks}}}
	}
	ids := func() string {
		c.mu.Lock()
		defer c.mu.Unlock()
		out := []string{}
		for id := range c.checks {
			if _, ok := c.running[id]; !ok {
				t.Fatalf("check %s has no runner", id)
			}
			out = append(out, id)
		}
		return strings.Join(out, ",")
	}
	first := httpCheck(server.URL)
	c.syncChecks(ctx, service(first))
	if ids() != "web" {
		t.Fatalf("after add: %q", ids())
	}
	oldCancel := c.running["web"].cancel
	c.syncChecks(ctx, service(first))
	c.mu.Lock()
	same := fmt.Sprintf("%p", c.running["web"].cancel) == fmt.Sprintf("%p", oldCancel)
	c.mu.Unlock()
	if !same {
		t.Fatal("an unchanged check must keep running, not restart")
	}
	changed := first
	changed.Target = server.URL + "/other"
	c.syncChecks(ctx, service(changed))
	c.mu.Lock()
	target := c.running["web"].config.Target
	c.mu.Unlock()
	if target != changed.Target {
		t.Fatalf("a changed check must restart with the new target, got %s", target)
	}
	c.syncChecks(ctx, service())
	if ids() != "" {
		t.Fatalf("after removal: %q", ids())
	}
	// A stopped runner must not write its result back.
	time.Sleep(200 * time.Millisecond)
	if ids() != "" {
		t.Fatal("a removed check came back")
	}
}
