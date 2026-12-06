// Package collector is the only role that constructs Kubernetes clients.
package collector

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"reflect"
	"sort"
	"strings"
	"sync"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/labels"
	"k8s.io/client-go/informers"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/cache"
	"k8s.io/client-go/tools/clientcmd"
	metrics "k8s.io/metrics/pkg/client/clientset/versioned"

	"github.com/Charlene-HSU/Status-Web/backend/internal/config"
	"github.com/Charlene-HSU/Status-Web/backend/internal/model"
	"github.com/Charlene-HSU/Status-Web/backend/internal/status"
	"github.com/Charlene-HSU/Status-Web/backend/internal/store"
)

type Collector struct {
	// Config is services.yaml; discovered services are merged into it on every collection.
	Config     config.Config
	DB         *store.Store
	mu         sync.Mutex
	checks     map[string]model.Check
	running    map[string]runningCheck
	skipped    string
	lastReport string
}
type runningCheck struct {
	config config.Check
	cancel context.CancelFunc
}

func (c *Collector) Run(ctx context.Context, kubeconfig string) error {
	var rc *rest.Config
	var err error
	if kubeconfig == "" {
		rc, err = rest.InClusterConfig()
	} else {
		rc, err = clientcmd.BuildConfigFromFlags("", kubeconfig)
	}
	if err != nil {
		return err
	}
	rc.Timeout = 20 * time.Second
	rc.UserAgent = "status-web-collector"
	client, err := kubernetes.NewForConfig(rc)
	if err != nil {
		return err
	}
	metricClient, err := metrics.NewForConfig(rc)
	if err != nil {
		return err
	}
	factory := informers.NewSharedInformerFactory(client, 5*time.Minute)
	nodes := factory.Core().V1().Nodes().Informer()
	pods := factory.Core().V1().Pods().Informer()
	events := factory.Core().V1().Events().Informer()
	deployments := factory.Apps().V1().Deployments().Informer()
	statefulsets := factory.Apps().V1().StatefulSets().Informer()
	daemonsets := factory.Apps().V1().DaemonSets().Informer()
	factory.Start(ctx.Done())
	if !cache.WaitForCacheSync(ctx.Done(), nodes.HasSynced, pods.HasSynced, events.HasSynced, deployments.HasSynced, statefulsets.HasSynced, daemonsets.HasSynced) {
		return fmt.Errorf("Kubernetes caches did not sync")
	}
	c.checks = map[string]model.Check{}
	c.running = map[string]runningCheck{}
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	collect := func() error {
		// A cached informer store alone is not evidence that the API is reachable.
		// If this probe fails, preserve the old heartbeat and let clients show stale data.
		version, err := client.Discovery().ServerVersion()
		if err != nil {
			return err
		}
		snap := model.EmptySnapshot()
		snap.GeneratedAt = time.Now().UTC()
		snap.Heartbeat = snap.GeneratedAt
		snap.K3sVersion = version.GitVersion
		discovered := []config.Service{}
		discover := func(kind string, objects []interface{}) {
			for _, obj := range objects {
				meta, ok := obj.(metav1.Object)
				if !ok {
					continue
				}
				s, enabled, e := config.Discover(kind, meta.GetNamespace(), meta.GetName(), meta.GetLabels(), meta.GetAnnotations())
				if e != nil {
					c.report(e)
				} else if enabled {
					discovered = append(discovered, s)
				}
			}
		}
		discover("Deployment", deployments.GetStore().List())
		discover("StatefulSet", statefulsets.GetStore().List())
		discover("DaemonSet", daemonsets.GetStore().List())
		services, skipped := c.Config.Merge(discovered)
		for _, e := range skipped {
			c.report(e)
		}
		c.flushReports()
		c.syncChecks(ctx, services)
		allPods := []*corev1.Pod{}
		for _, obj := range pods.GetStore().List() {
			allPods = append(allPods, obj.(*corev1.Pod))
		}
		for _, obj := range events.GetStore().List() {
			e := obj.(*corev1.Event)
			at := e.LastTimestamp.Time
			if at.IsZero() {
				at = e.EventTime.Time
			}
			if at.IsZero() {
				at = e.CreationTimestamp.Time
			}
			if e.Series != nil && !e.Series.LastObservedTime.IsZero() {
				at = e.Series.LastObservedTime.Time
			}
			snap.Events = append(snap.Events, model.Event{ID: string(e.UID), Type: e.Type, Namespace: e.Namespace, Reason: e.Reason, Message: e.Message, Involved: e.InvolvedObject.Name, At: at, Count: e.Count})
		}
		for _, obj := range nodes.GetStore().List() {
			n := obj.(*corev1.Node)
			node := model.Node{Name: n.Name, State: "Unknown", Roles: []string{}, KubeletVersion: n.Status.NodeInfo.KubeletVersion, CPUCapacity: n.Status.Allocatable.Cpu().MilliValue(), MemoryCapacity: n.Status.Allocatable.Memory().Value(), Conditions: []model.Condition{}, Pods: []model.Pod{}}
			for key := range n.Labels {
				if role, ok := strings.CutPrefix(key, "node-role.kubernetes.io/"); ok {
					node.Roles = append(node.Roles, role)
				}
			}
			sort.Strings(node.Roles)
			for _, condition := range n.Status.Conditions {
				node.Conditions = append(node.Conditions, model.Condition{Type: string(condition.Type), Status: string(condition.Status), Reason: condition.Reason})
				if condition.Type == corev1.NodeReady {
					if condition.Status == corev1.ConditionTrue {
						node.State = "Ready"
					} else if condition.Status == corev1.ConditionFalse {
						node.State = "NotReady"
					}
				}
			}
			for _, p := range allPods {
				if p.Spec.NodeName == n.Name {
					node.Pods = append(node.Pods, projectPod(p))
				}
			}
			snap.Nodes = append(snap.Nodes, node)
		}
		appendWorkload := func(kind, namespace, name string, desired, ready, available int32, selector *metav1.LabelSelector, template corev1.PodTemplateSpec, conditions []model.Condition) {
			w := model.Workload{Kind: kind, Namespace: namespace, Name: name, Desired: desired, Ready: ready, Available: available, Images: []string{}, State: "Unknown", Conditions: conditions, Pods: []model.Pod{}, Events: []model.Event{}, ServiceIDs: []string{}}
			if desired > 0 {
				if available == 0 {
					w.State = "Unavailable"
				} else if ready < desired || available < desired {
					w.State = "Progressing"
				} else {
					w.State = "Available"
				}
			}
			sel, err := metav1.LabelSelectorAsSelector(selector)
			if err == nil {
				for _, p := range allPods {
					if p.Namespace == namespace && sel.Matches(labels.Set(p.Labels)) {
						pod := projectPod(p)
						w.Pods = append(w.Pods, pod)
						w.Restarts += pod.Restarts
						if pod.Reason == "CrashLoopBackOff" || pod.Phase == "Failed" {
							w.State = "CrashLoopBackOff"
						}
					}
				}
			}
			for _, container := range template.Spec.Containers {
				w.Images = append(w.Images, container.Image)
			}
			for _, e := range snap.Events {
				if e.Namespace != namespace {
					continue
				}
				matches := e.Involved == name
				for _, p := range w.Pods {
					if e.Involved == p.Name {
						matches = true
					}
				}
				if matches {
					w.Events = append(w.Events, e)
				}
			}
			for _, s := range services.Services {
				for _, component := range s.Workloads {
					if component.Kind == kind && component.Namespace == namespace && component.Name == name {
						w.ServiceIDs = append(w.ServiceIDs, s.ID)
					}
				}
			}
			snap.Workloads = append(snap.Workloads, w)
		}
		for _, obj := range deployments.GetStore().List() {
			d := obj.(*appsv1.Deployment)
			desired := int32(1)
			if d.Spec.Replicas != nil {
				desired = *d.Spec.Replicas
			}
			conditions := []model.Condition{}
			for _, v := range d.Status.Conditions {
				conditions = append(conditions, model.Condition{Type: string(v.Type), Status: string(v.Status), Reason: v.Reason})
			}
			appendWorkload("Deployment", d.Namespace, d.Name, desired, d.Status.ReadyReplicas, d.Status.AvailableReplicas, d.Spec.Selector, d.Spec.Template, conditions)
		}
		for _, obj := range statefulsets.GetStore().List() {
			d := obj.(*appsv1.StatefulSet)
			desired := int32(1)
			if d.Spec.Replicas != nil {
				desired = *d.Spec.Replicas
			}
			conditions := []model.Condition{}
			for _, v := range d.Status.Conditions {
				conditions = append(conditions, model.Condition{Type: string(v.Type), Status: string(v.Status), Reason: v.Reason})
			}
			appendWorkload("StatefulSet", d.Namespace, d.Name, desired, d.Status.ReadyReplicas, d.Status.AvailableReplicas, d.Spec.Selector, d.Spec.Template, conditions)
		}
		for _, obj := range daemonsets.GetStore().List() {
			d := obj.(*appsv1.DaemonSet)
			conditions := []model.Condition{}
			for _, v := range d.Status.Conditions {
				conditions = append(conditions, model.Condition{Type: string(v.Type), Status: string(v.Status), Reason: v.Reason})
			}
			appendWorkload("DaemonSet", d.Namespace, d.Name, d.Status.DesiredNumberScheduled, d.Status.NumberReady, d.Status.NumberAvailable, d.Spec.Selector, d.Spec.Template, conditions)
		}
		metricCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		nodeMetrics, metricErr := metricClient.MetricsV1beta1().NodeMetricses().List(metricCtx, metav1.ListOptions{})
		if metricErr == nil {
			for i := range snap.Nodes {
				for _, m := range nodeMetrics.Items {
					if m.Name == snap.Nodes[i].Name {
						cpu, memory := m.Usage.Cpu().MilliValue(), m.Usage.Memory().Value()
						snap.Nodes[i].CPUUsage = &cpu
						snap.Nodes[i].MemoryUsage = &memory
					}
				}
			}
		}
		c.mu.Lock()
		for _, ch := range c.checks {
			snap.Checks = append(snap.Checks, ch)
		}
		c.mu.Unlock()
		sort.Slice(snap.Nodes, func(i, j int) bool { return snap.Nodes[i].Name < snap.Nodes[j].Name })
		sort.Slice(snap.Workloads, func(i, j int) bool {
			return snap.Workloads[i].Namespace+snap.Workloads[i].Name < snap.Workloads[j].Namespace+snap.Workloads[j].Name
		})
		sort.Slice(snap.Checks, func(i, j int) bool { return snap.Checks[i].ID < snap.Checks[j].ID })
		samples := []store.Sample{}
		for _, s := range services.Services {
			samples = append(samples, store.Sample{Component: "service:" + s.ID, At: snap.GeneratedAt, Span: 15, Status: status.ServiceStatus(s, snap)})
		}
		for _, ch := range snap.Checks {
			if ch.CheckedAt != nil {
				samples = append(samples, store.Sample{Component: "check:" + ch.ID, At: *ch.CheckedAt, Span: ch.IntervalSeconds, Status: ch.Status})
			}
		}
		accepted := []config.Service{}
		for _, s := range services.Services {
			if s.Discovered {
				accepted = append(accepted, s)
			}
		}
		// Save the services before the samples that refer to them.
		if err := c.DB.SaveDiscovered(ctx, accepted); err != nil {
			return err
		}
		return c.DB.SaveSnapshot(ctx, snap, samples)
	}
	if err = collect(); err != nil {
		return err
	}
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
			if err = collect(); err != nil {
				fmt.Printf("collection delayed: %v\n", err)
			}
		}
	}
}

// report collects a discovery problem; flushReports logs them only when the set
// changes, so a bad annotation is logged once rather than every 15 seconds.
func (c *Collector) report(err error) {
	c.skipped += err.Error() + "\n"
}
func (c *Collector) flushReports() {
	current := c.skipped
	c.skipped = ""
	if current == c.lastReport {
		return
	}
	c.lastReport = current
	if current != "" {
		fmt.Print("service discovery: " + strings.ReplaceAll(strings.TrimSuffix(current, "\n"), "\n", "\nservice discovery: ") + "\n")
	}
}

// syncChecks starts the checks of services that appeared, and stops those of
// services that disappeared or whose check definition changed.
func (c *Collector) syncChecks(ctx context.Context, services config.Config) {
	want := map[string]config.Check{}
	for _, s := range services.Services {
		for _, ch := range s.Checks {
			want[ch.ID] = ch
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for id, r := range c.running {
		if ch, ok := want[id]; !ok || !reflect.DeepEqual(ch, r.config) {
			r.cancel()
			delete(c.running, id)
			delete(c.checks, id)
		}
	}
	for id, ch := range want {
		if _, ok := c.running[id]; ok {
			continue
		}
		child, cancel := context.WithCancel(ctx)
		c.running[id] = runningCheck{config: ch, cancel: cancel}
		c.checks[id] = model.Check{ID: ch.ID, Name: ch.Name, Target: ch.Target, IntervalSeconds: ch.IntervalSeconds, Status: model.Unknown, History: []model.CheckPoint{}, Days: []model.Day{}}
		go c.runCheck(child, ch)
	}
}
func projectPod(p *corev1.Pod) model.Pod {
	out := model.Pod{Name: p.Name, Namespace: p.Namespace, Node: p.Spec.NodeName, Phase: string(p.Status.Phase), Reason: p.Status.Reason}
	for _, s := range append(append([]corev1.ContainerStatus{}, p.Status.InitContainerStatuses...), p.Status.ContainerStatuses...) {
		out.Restarts += s.RestartCount
		if s.State.Waiting != nil {
			out.Reason = s.State.Waiting.Reason
		}
		if s.LastTerminationState.Terminated != nil && out.Reason == "" {
			out.Reason = s.LastTerminationState.Terminated.Reason
		}
	}
	return out
}
func (c *Collector) runCheck(ctx context.Context, ch config.Check) {
	ticker := time.NewTicker(time.Duration(ch.IntervalSeconds) * time.Second)
	defer ticker.Stop()
	for {
		at := time.Now().UTC()
		latency, err := Probe(ctx, ch)
		c.mu.Lock()
		if ctx.Err() != nil {
			// The check was stopped while probing; do not resurrect it.
			c.mu.Unlock()
			return
		}
		previous := c.checks[ch.ID]
		previous.CheckedAt = &at
		previous.LatencyMS = latency
		previous.Error = ""
		previous.Status = model.Operational
		if err != nil {
			previous.Status = model.Major
			previous.Error = err.Error()
		}
		c.checks[ch.ID] = previous
		c.mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func Probe(parent context.Context, ch config.Check) (*float64, error) {
	ctx, cancel := context.WithTimeout(parent, time.Duration(ch.TimeoutSeconds)*time.Second)
	defer cancel()
	start := time.Now()
	var err error
	if ch.Type == "tcp" {
		var connection net.Conn
		connection, err = (&net.Dialer{}).DialContext(ctx, "tcp", ch.Target)
		if connection != nil {
			connection.Close()
		}
	} else {
		client := &http.Client{CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
		var req *http.Request
		req, err = http.NewRequestWithContext(ctx, "GET", ch.Target, nil)
		if err == nil {
			req.Header.Set("User-Agent", "status-web-check")
			var response *http.Response
			response, err = client.Do(req)
			if response != nil {
				response.Body.Close()
				if response.StatusCode != ch.ExpectedStatus {
					err = fmt.Errorf("unexpected HTTP status %d", response.StatusCode)
				}
			}
		}
	}
	if err != nil {
		return nil, err
	}
	ms := float64(time.Since(start).Microseconds()) / 1000
	return &ms, nil
}
